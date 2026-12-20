import * as THREE from 'three';
import {
  computeGearAndRpm,
  computeRacePosition,
  createInitialRivals,
  createInitialVehicleState,
  isDrivingWrongWay,
  stepPlayerVehicle,
  stepRivals,
} from '../game/physics';
import { CircuitData, TOTAL_LAPS, buildCircuitData, worldToMinimap } from '../game/trackMath';
import {
  BlenderModelMeta,
  CameraMode,
  CarMaterialConfig,
  ControlInput,
  DEFAULT_CAR_MATERIAL,
  DEFAULT_LIGHTING_CONFIG,
  GamePhase,
  HudSnapshot,
  LightingConfig,
  RaceResultSnapshot,
  RivalState,
  VehicleState,
} from '../game/types';
import { DrivingAudioEngine } from './audioEngine';
import {
  CarVisualRig,
  applyCarMaterialConfig,
  buildProceduralGTCar,
  exportObjectToGlb,
  loadBlenderCarFromBuffer,
} from './carBuilder';
import { LightingRig, createLightingRig } from './lightingRig';
import { PooledParticleSystem } from './particleSystem';
import { ProceduralTexturePack, createProceduralTextures } from './proceduralTextures';
import {
  TrackSceneBundle,
  buildProceduralTrackScene,
  loadBlenderTrackFromBuffer,
} from './trackBuilder';

const BEST_LAP_STORAGE_KEY = 'apex_gt_best_lap_ms_v1';

// Module-scope reusable scratch objects (Zero-GC render loop!)
const _camDesired = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDown = new THREE.Vector3(0, -1, 0);
const _raycaster = new THREE.Raycaster();

export interface GameEngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onPhaseChange: (phase: GamePhase) => void;
  onRaceFinish: (result: RaceResultSnapshot) => void;
  onMetaChange: (carMeta: BlenderModelMeta, trackMeta: BlenderModelMeta) => void;
}

export class DrivingGameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: GameEngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: ProceduralTexturePack;
  private readonly lighting: LightingRig;
  private readonly particles: PooledParticleSystem;
  private readonly audio: DrivingAudioEngine;

  public readonly circuit: CircuitData;
  private playerCar: CarVisualRig;
  private trackBundle: TrackSceneBundle;
  private rivalRigs: Array<{ state: RivalState; rig: CarVisualRig }> = [];

  private vehicleState: VehicleState;
  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'chase';
  private workshopOpen = false;
  private carMaterialConfig: CarMaterialConfig = { ...DEFAULT_CAR_MATERIAL };
  private lightingConfig: LightingConfig = { ...DEFAULT_LIGHTING_CONFIG };

  private readonly keysHeld = new Set<string>();
  private readonly touchInput: ControlInput = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false,
  };

  private frameId = 0;
  private disposed = false;
  private lastTickTime = performance.now();
  private elapsedTime = 0;
  private hudEmitAccum = 0;
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private particleEmitAccum = 0;
  private boostPadCooldown = 0;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private storedBestLapMs: number | null = null;
  private camCurrentLook = new THREE.Vector3();
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: GameEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = DrivingGameEngine.detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.lightingConfig.exposure;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.25, 950);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.lighting = createLightingRig(
      this.scene,
      this.renderer,
      this.isSoftwareGl,
      this.lightingConfig
    );

    this.circuit = buildCircuitData(240);
    this.trackBundle = buildProceduralTrackScene(this.circuit, this.textures);
    this.scene.add(this.trackBundle.root);

    this.vehicleState = createInitialVehicleState(this.circuit, TOTAL_LAPS);
    this.storedBestLapMs = this.loadBestLap();
    this.vehicleState.bestLapMs = this.storedBestLapMs;

    this.playerCar = buildProceduralGTCar(
      this.carMaterialConfig,
      this.textures,
      this.isSoftwareGl
    );
    this.scene.add(this.playerCar.root);

    this.buildRivalCars();

    this.particles = new PooledParticleSystem();
    this.scene.add(this.particles.mesh);

    this.audio = new DrivingAudioEngine();

    this.syncVisualTransforms();
    this.snapCameraForCurrentMode();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.callbacks.onMetaChange(this.playerCar.meta, this.trackBundle.meta);
    this.emitHudSnapshot();

    // Paint initial frame synchronously so Title Screen never flashes blank dark canvas
    this.lighting.updateShadowTarget(
      this.vehicleState.x,
      this.vehicleState.y,
      this.vehicleState.z
    );
    this.renderer.render(this.scene, this.camera);

    this.lastTickTime = performance.now();
    this.scheduleNextFrame();
  }

  private static detectSoftwareWebGL(): boolean {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  }

  private loadBestLap(): number | null {
    try {
      const raw = localStorage.getItem(BEST_LAP_STORAGE_KEY);
      if (!raw) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num > 1000 ? num : null;
    } catch {
      return null;
    }
  }

  private saveBestLap(ms: number): void {
    try {
      localStorage.setItem(BEST_LAP_STORAGE_KEY, String(Math.round(ms)));
    } catch {
      // Ignore storage quota errors
    }
  }

  private buildRivalCars(): void {
    for (const entry of this.rivalRigs) {
      this.scene.remove(entry.rig.root);
      entry.rig.dispose();
    }
    const rivalStates = createInitialRivals(this.circuit);
    this.rivalRigs = rivalStates.map((state) => {
      const matCfg: CarMaterialConfig = {
        ...DEFAULT_CAR_MATERIAL,
        paintColor: state.color,
        metalness: 0.65,
        roughness: 0.26,
        clearcoat: 0.85,
      };
      const rig = buildProceduralGTCar(matCfg, this.textures, this.isSoftwareGl, state.name);
      this.scene.add(rig.root);
      return { state, rig };
    });
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    ) {
      return;
    }
    this.keysHeld.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.keysHeld.clear();
    this.clearTouchInput();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.keysHeld.clear();
      this.clearTouchInput();
    }
  };

  public clearTouchInput(): void {
    this.touchInput.throttle = 0;
    this.touchInput.brake = 0;
    this.touchInput.steer = 0;
    this.touchInput.handbrake = false;
    this.touchInput.boost = false;
  }

  public setTouchControl(partial: Partial<ControlInput>): void {
    Object.assign(this.touchInput, partial);
  }

  public startRace(): void {
    this.audio.unlock();
    this.keysHeld.clear();
    this.clearTouchInput();
    this.workshopOpen = false;
    this.vehicleState = createInitialVehicleState(this.circuit, TOTAL_LAPS);
    this.vehicleState.bestLapMs = this.storedBestLapMs;
    this.buildRivalCars();
    this.hitstopTimer = 0;
    this.cameraTrauma = 0;
    this.showBanner('GO! 极速出发', 1.6);
    this.setPhase('playing');
    this.syncVisualTransforms();
    this.snapCameraForCurrentMode();
    this.emitHudSnapshot();
  }

  public resumeRace(): void {
    this.audio.unlock();
    this.keysHeld.clear();
    this.workshopOpen = false;
    this.setPhase('playing');
    this.emitHudSnapshot();
  }

  public pauseRace(): void {
    if (this.phase === 'playing') {
      this.keysHeld.clear();
      this.setPhase('paused');
      this.audio.updateContinuous(false, 0, false, false);
      this.emitHudSnapshot();
    }
  }

  public returnToTitle(): void {
    this.keysHeld.clear();
    this.clearTouchInput();
    this.workshopOpen = false;
    this.vehicleState = createInitialVehicleState(this.circuit, TOTAL_LAPS);
    this.vehicleState.bestLapMs = this.storedBestLapMs;
    this.buildRivalCars();
    this.setPhase('title');
    this.audio.updateContinuous(false, 0, false, false);
    this.syncVisualTransforms();
    this.emitHudSnapshot();
  }

  public setWorkshopOpen(open: boolean): void {
    this.workshopOpen = open;
    if (open) {
      this.keysHeld.clear();
      this.audio.updateContinuous(false, 0, false, false);
    }
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'hood', 'orbit'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    const labels: Record<CameraMode, string> = {
      chase: '第三人称追尾视角',
      hood: '车头极速视角',
      orbit: '环绕展示视角',
    };
    this.showBanner(labels[this.cameraMode], 1.2);
    this.emitHudSnapshot();
    return this.cameraMode;
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    return next;
  }

  public updateCarMaterial(config: CarMaterialConfig): void {
    this.carMaterialConfig = { ...config };
    applyCarMaterialConfig(this.playerCar, this.carMaterialConfig, this.textures);
  }

  public updateLighting(config: LightingConfig): void {
    this.lightingConfig = { ...config };
    this.lighting.applyConfig(this.lightingConfig, this.renderer, this.scene);
    this.applyWireframeMode(config.wireframe);
  }

  private applyWireframeMode(wireframe: boolean): void {
    const applyToObj = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.name !== 'Contact_Shadow') {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && 'wireframe' in m) {
              (m as THREE.MeshStandardMaterial).wireframe = wireframe;
            }
          }
        }
      });
    };
    applyToObj(this.playerCar.root);
    applyToObj(this.trackBundle.root);
  }

  public async importBlenderCar(buffer: ArrayBuffer, fileName: string): Promise<BlenderModelMeta> {
    const newRig = await loadBlenderCarFromBuffer(
      buffer,
      fileName,
      this.carMaterialConfig,
      this.textures
    );
    this.scene.remove(this.playerCar.root);
    this.playerCar.dispose();
    this.playerCar = newRig;
    this.scene.add(this.playerCar.root);
    this.applyWireframeMode(this.lightingConfig.wireframe);
    this.syncVisualTransforms();
    this.callbacks.onMetaChange(this.playerCar.meta, this.trackBundle.meta);
    this.showBanner(`已导入汽车模型: ${fileName}`, 2.4);
    return this.playerCar.meta;
  }

  public resetBuiltinCar(): BlenderModelMeta {
    const fresh = buildProceduralGTCar(
      this.carMaterialConfig,
      this.textures,
      this.isSoftwareGl
    );
    this.scene.remove(this.playerCar.root);
    this.playerCar.dispose();
    this.playerCar = fresh;
    this.scene.add(this.playerCar.root);
    this.applyWireframeMode(this.lightingConfig.wireframe);
    this.syncVisualTransforms();
    this.callbacks.onMetaChange(this.playerCar.meta, this.trackBundle.meta);
    return this.playerCar.meta;
  }

  public async importBlenderTrack(buffer: ArrayBuffer, fileName: string): Promise<BlenderModelMeta> {
    const newTrack = await loadBlenderTrackFromBuffer(buffer, fileName);
    this.scene.remove(this.trackBundle.root);
    this.trackBundle.dispose();
    this.trackBundle = newTrack;
    this.scene.add(this.trackBundle.root);
    this.applyWireframeMode(this.lightingConfig.wireframe);
    this.callbacks.onMetaChange(this.playerCar.meta, this.trackBundle.meta);
    this.showBanner(`已导入赛道场景: ${fileName}`, 2.4);
    return this.trackBundle.meta;
  }

  public resetBuiltinTrack(): BlenderModelMeta {
    const fresh = buildProceduralTrackScene(this.circuit, this.textures);
    this.scene.remove(this.trackBundle.root);
    this.trackBundle.dispose();
    this.trackBundle = fresh;
    this.scene.add(this.trackBundle.root);
    this.applyWireframeMode(this.lightingConfig.wireframe);
    this.callbacks.onMetaChange(this.playerCar.meta, this.trackBundle.meta);
    return this.trackBundle.meta;
  }

  public async exportCurrentCarGlb(): Promise<ArrayBuffer> {
    return exportObjectToGlb(this.playerCar.root);
  }

  public async exportCurrentTrackGlb(): Promise<ArrayBuffer> {
    return exportObjectToGlb(this.trackBundle.root);
  }

  private setPhase(phase: GamePhase): void {
    this.phase = phase;
    document.body.dataset.state = phase;
    this.callbacks.onPhaseChange(phase);
  }

  private showBanner(text: string, durationSec: number): void {
    this.bannerText = text;
    this.bannerTimer = durationSec;
  }

  private readControlInput(): ControlInput {
    const up = this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp');
    const down = this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown');
    const left = this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft');
    const right = this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight');
    const handbrake = this.keysHeld.has('Space') || this.touchInput.handbrake;
    const boost =
      this.keysHeld.has('ShiftLeft') ||
      this.keysHeld.has('ShiftRight') ||
      this.touchInput.boost;

    const steerKey = (left ? 1 : 0) - (right ? 1 : 0);
    return {
      throttle: up ? 1 : this.touchInput.throttle,
      brake: down ? 1 : this.touchInput.brake,
      steer: steerKey !== 0 ? steerKey : this.touchInput.steer,
      handbrake,
      boost,
    };
  }

  private sampleCustomTrackGroundY(x: number, z: number): number | undefined {
    if (this.trackBundle.meta.source !== 'custom' || this.trackBundle.roadMeshes.length === 0) {
      return undefined;
    }
    _rayOrigin.set(x, this.vehicleState.y + 18, z);
    _raycaster.set(_rayOrigin, _rayDown);
    const hits = _raycaster.intersectObjects(this.trackBundle.roadMeshes, false);
    if (hits.length > 0) {
      return hits[0].point.y;
    }
    return 0;
  }

  private handleResize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, rect.width || window.innerWidth);
    const h = Math.max(1, rect.height || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  /**
   * Software-WebGL pacing helper: waits for CPU WebGL flush to complete
   * via fenceSync before pausing 80ms so the main thread & UI stay responsive.
   */
  private afterDraw(cb: () => void): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTickTime) / 1000);
    this.lastTickTime = now;
    const dt = Math.min(rawDt, 0.05);
    this.elapsedTime += dt;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
      }
    }

    if (this.boostPadCooldown > 0) {
      this.boostPadCooldown -= dt;
    }

    // Pulse boost pad emissive subtly
    for (let i = 0; i < this.trackBundle.boostPadMaterials.length; i++) {
      this.trackBundle.boostPadMaterials[i].emissiveIntensity =
        1.5 + Math.sin(this.elapsedTime * 5.2 + i) * 0.45;
    }

    // Simulation step only during active playing state when workshop modal is closed
    if (this.phase === 'playing' && !this.workshopOpen) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        const input = this.readControlInput();
        const customGroundY = this.sampleCustomTrackGroundY(
          this.vehicleState.x,
          this.vehicleState.z
        );
        const stepRes = stepPlayerVehicle(
          this.vehicleState,
          input,
          this.circuit,
          dt,
          customGroundY
        );

        const rivalImpact = stepRivals(
          this.rivalRigs.map((r) => r.state),
          this.vehicleState,
          this.circuit,
          dt,
          this.elapsedTime
        );

        const totalImpact = Math.max(stepRes.impactIntensity, rivalImpact);
        if (totalImpact > 0.25) {
          this.cameraTrauma = Math.min(1, this.cameraTrauma + totalImpact * 0.72);
          if (totalImpact > 0.5) {
            this.hitstopTimer = 0.045;
          }
          this.audio.playImpact(totalImpact);
          this.particles.emitBurst(
            this.vehicleState.x,
            this.vehicleState.y + 0.65,
            this.vehicleState.z,
            14,
            0xfbbf24,
            9
          );
        }

        if (stepRes.hitBoostPad && this.boostPadCooldown <= 0) {
          this.boostPadCooldown = 0.6;
          this.audio.playBoostPad();
          this.showBanner('氮气充能 +32%', 0.9);
        }

        if (stepRes.lapEvent === 'checkpoint') {
          this.audio.playCheckpoint(false);
          this.showBanner(`检查点 ${this.vehicleState.nextCheckpoint}/3`, 0.9);
        } else if (stepRes.lapEvent === 'lap') {
          this.audio.playCheckpoint(true);
          this.showBanner(`第 ${this.vehicleState.lap}/${this.vehicleState.totalLaps} 圈`, 1.8);
          if (
            stepRes.completedLapMs &&
            (this.storedBestLapMs === null || stepRes.completedLapMs < this.storedBestLapMs)
          ) {
            this.storedBestLapMs = stepRes.completedLapMs;
            this.saveBestLap(stepRes.completedLapMs);
          }
        } else if (stepRes.lapEvent === 'finish') {
          this.audio.playCheckpoint(true);
          let isNewBest = false;
          if (
            stepRes.completedLapMs &&
            (this.storedBestLapMs === null || stepRes.completedLapMs < this.storedBestLapMs)
          ) {
            this.storedBestLapMs = stepRes.completedLapMs;
            this.saveBestLap(stepRes.completedLapMs);
            isNewBest = true;
          }
          const finalPos = computeRacePosition(
            this.vehicleState,
            this.rivalRigs.map((r) => r.state)
          );
          this.setPhase('gameover');
          this.audio.updateContinuous(false, 0, false, false);
          this.callbacks.onRaceFinish({
            position: finalPos,
            totalRacers: this.rivalRigs.length + 1,
            totalTimeMs: this.vehicleState.finishTimeMs ?? this.vehicleState.raceTimeMs,
            bestLapMs: this.vehicleState.bestLapMs,
            driftScore: this.vehicleState.totalDriftScore,
            isNewBestLap: isNewBest,
          });
        }

        // Update brake taillight intensity
        if (this.playerCar.taillightMaterial) {
          this.playerCar.taillightMaterial.emissiveIntensity =
            input.brake > 0.1 || input.handbrake ? 4.4 : 1.7;
        }

        // Emit drift tire smoke & nitro flames
        this.emitDrivingParticles(dt);

        // Update engine & tire audio
        const { rpmRatio } = computeGearAndRpm(this.vehicleState.speed);
        this.audio.updateContinuous(
          this.phase === 'playing',
          rpmRatio,
          this.vehicleState.isDrifting,
          this.vehicleState.isBoosting
        );
      }
    }

    this.particles.update(dt);
    this.syncVisualTransforms();
    this.updateCamera(dt);
    this.lighting.updateShadowTarget(
      this.vehicleState.x,
      this.vehicleState.y,
      this.vehicleState.z
    );

    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.08) {
      this.hudEmitAccum = 0;
      this.emitHudSnapshot();
    }

    this.scheduleNextFrame();
  }

  private emitDrivingParticles(dt: number): void {
    this.particleEmitAccum += dt;
    if (this.particleEmitAccum < 0.025) return;
    this.particleEmitAccum = 0;

    const v = this.vehicleState;
    const fwdX = Math.sin(v.heading);
    const fwdZ = Math.cos(v.heading);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    if (v.isDrifting || (v.offRoad && Math.abs(v.speed) > 10)) {
      const smokeCol = v.offRoad ? 0x8d7b62 : 0xdbe2ec;
      for (const side of [-0.95, 0.95]) {
        const px = v.x - fwdX * 1.45 + rightX * side;
        const pz = v.z - fwdZ * 1.45 + rightZ * side;
        this.particles.emit(
          px,
          v.y + 0.18,
          pz,
          (Math.random() - 0.5) * 1.6,
          0.9 + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.6,
          smokeCol,
          0.42,
          0.55,
          1.35
        );
      }
    }

    if (v.isBoosting) {
      for (const side of [-0.46, 0.46]) {
        const px = v.x - fwdX * 2.28 + rightX * side;
        const pz = v.z - fwdZ * 2.28 + rightZ * side;
        this.particles.emit(
          px,
          v.y + 0.3,
          pz,
          -fwdX * 8 + (Math.random() - 0.5) * 1.2,
          0.25,
          -fwdZ * 8 + (Math.random() - 0.5) * 1.2,
          0x38bdf8,
          0.18,
          0.52,
          0.08
        );
      }
    }
  }

  private syncVisualTransforms(): void {
    const v = this.vehicleState;
    this.playerCar.root.position.set(v.x, v.y, v.z);
    this.playerCar.root.rotation.set(0, v.heading, 0);
    this.playerCar.bodyPivot.rotation.set(v.bodyPitch, 0, v.bodyRoll);

    if (this.playerCar.wheelSteerPivots.FL) {
      this.playerCar.wheelSteerPivots.FL.rotation.y = v.steerAngle;
    }
    if (this.playerCar.wheelSteerPivots.FR) {
      this.playerCar.wheelSteerPivots.FR.rotation.y = v.steerAngle;
    }
    for (let i = 0; i < this.playerCar.wheelSpinNodes.length; i++) {
      this.playerCar.wheelSpinNodes[i].rotation.x = v.wheelSpin;
    }

    const showRivals = this.phase !== 'title' && !this.workshopOpen;
    for (let i = 0; i < this.rivalRigs.length; i++) {
      const { state, rig } = this.rivalRigs[i];
      rig.root.visible = showRivals;
      rig.root.position.set(state.x, state.y, state.z);
      rig.root.rotation.set(0, state.heading, 0);
      for (let w = 0; w < rig.wheelSpinNodes.length; w++) {
        rig.wheelSpinNodes[w].rotation.x = state.wheelSpin;
      }
    }
  }

  private snapCameraForCurrentMode(): void {
    const v = this.vehicleState;
    const fwdX = Math.sin(v.heading);
    const fwdZ = Math.cos(v.heading);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    if (this.phase === 'title') {
      // Hero 3/4 front-quarter angle framing car in the right 60% with gantry & road behind
      this.camera.position.set(v.x + fwdX * 5.6 + rightX * 4.6, v.y + 2.25, v.z + fwdZ * 5.6 + rightZ * 4.6);
      this.camCurrentLook.set(v.x + rightX * 1.4, v.y + 0.85, v.z + rightZ * 1.4);
      this.camera.lookAt(this.camCurrentLook);
      return;
    }
    this.camera.position.set(v.x - fwdX * 8.2, v.y + 3.6, v.z - fwdZ * 8.2);
    this.camCurrentLook.set(v.x + fwdX * 6, v.y + 1.2, v.z + fwdZ * 6);
    this.camera.lookAt(this.camCurrentLook);
  }

  private updateCamera(dt: number): void {
    const v = this.vehicleState;
    const fwdX = Math.sin(v.heading);
    const fwdZ = Math.cos(v.heading);
    const damp = 1 - Math.exp(-7.5 * dt);

    // Title screen or Workshop studio showroom orbit framing car cleanly in right two-thirds
    if (this.phase === 'title' || this.workshopOpen) {
      const angle = this.workshopOpen
        ? 0.58 + this.elapsedTime * 0.25
        : 0.68 + Math.sin(this.elapsedTime * 0.28) * 0.35;
      const radius = this.workshopOpen ? 7.4 : 7.2;
      const camOffX = Math.sin(v.heading + angle) * radius;
      const camOffZ = Math.cos(v.heading + angle) * radius;
      _camDesired.set(
        v.x + camOffX,
        v.y + (this.workshopOpen ? 2.2 : 2.3),
        v.z + camOffZ
      );

      // Shift look target toward camera-left so the hero car sits centered in the right 62% of viewport
      const viewDirX = -camOffX / radius;
      const viewDirZ = -camOffZ / radius;
      const camLeftX = viewDirZ;
      const camLeftZ = -viewDirX;
      const shift = this.workshopOpen ? 1.75 : 1.55;
      _camLookTarget.set(v.x + camLeftX * shift, v.y + 0.85, v.z + camLeftZ * shift);

      this.camera.position.lerp(_camDesired, 1 - Math.exp(-3.8 * dt));
      this.camCurrentLook.lerp(_camLookTarget, 1 - Math.exp(-4.2 * dt));
      this.camera.lookAt(this.camCurrentLook);
      const targetFov = 50;
      if (Math.abs(this.camera.fov - targetFov) > 0.1) {
        this.camera.fov += (targetFov - this.camera.fov) * damp;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    if (this.cameraMode === 'hood') {
      _camDesired.set(v.x + fwdX * 0.45, v.y + 1.38, v.z + fwdZ * 0.45);
      _camLookTarget.set(v.x + fwdX * 18, v.y + 1.15, v.z + fwdZ * 18);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-20 * dt));
      this.camCurrentLook.lerp(_camLookTarget, 1 - Math.exp(-18 * dt));
    } else if (this.cameraMode === 'orbit') {
      const orbitA = this.elapsedTime * 0.55;
      _camDesired.set(
        v.x + Math.sin(orbitA) * 8.4,
        v.y + 3.4,
        v.z + Math.cos(orbitA) * 8.4
      );
      _camLookTarget.set(v.x, v.y + 1.0, v.z);
      this.camera.position.lerp(_camDesired, damp);
      this.camCurrentLook.lerp(_camLookTarget, damp);
    } else {
      // Dynamic chase camera with speed setback
      const speedExtra = Math.min(2.4, Math.abs(v.speed) * 0.042);
      _camDesired.set(
        v.x - fwdX * (7.9 + speedExtra),
        v.y + 3.35 + speedExtra * 0.18,
        v.z - fwdZ * (7.9 + speedExtra)
      );
      _camLookTarget.set(v.x + fwdX * 7.5, v.y + 1.25, v.z + fwdZ * 7.5);
      this.camera.position.lerp(_camDesired, damp);
      this.camCurrentLook.lerp(_camLookTarget, 1 - Math.exp(-10 * dt));
    }

    // Decaying trauma camera shake
    if (this.cameraTrauma > 0.001) {
      const shake = this.cameraTrauma * this.cameraTrauma;
      this.camera.position.x += (Math.random() - 0.5) * shake * 0.75;
      this.camera.position.y += (Math.random() - 0.5) * shake * 0.55;
      this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.1);
    }

    // Dynamic FOV boost kick
    const speedRatio = Math.min(1, Math.abs(v.speed) / 62);
    const targetFov = 58 + speedRatio * 14 + (v.isBoosting ? 7 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.08) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }

    this.camera.lookAt(this.camCurrentLook);
  }

  private emitHudSnapshot(): void {
    const v = this.vehicleState;
    const { gear, rpmRatio } = computeGearAndRpm(v.speed);
    const rivals = this.rivalRigs.map((r) => r.state);
    const pos = computeRacePosition(v, rivals);
    const playerMini = worldToMinimap(v.x, v.z, this.circuit.bounds);

    this.callbacks.onHudUpdate({
      phase: this.phase,
      speedKmh: Math.round(Math.abs(v.speed) * 3.6),
      gear,
      rpmRatio,
      nitro: Math.round(v.nitro),
      isDrifting: v.isDrifting,
      isBoosting: v.isBoosting,
      driftCombo: Math.round(v.driftComboScore),
      totalDriftScore: Math.round(v.totalDriftScore),
      lap: v.lap,
      totalLaps: v.totalLaps,
      position: pos,
      totalRacers: rivals.length + 1,
      raceTimeMs: v.raceTimeMs,
      currentLapMs: Math.max(0, v.raceTimeMs - v.lapStartTime),
      bestLapMs: v.bestLapMs,
      cameraMode: this.cameraMode,
      wrongWay: isDrivingWrongWay(v, this.circuit),
      offRoad: v.offRoad,
      bannerText: this.bannerText,
      minimapPlayer: { x: playerMini.x, y: playerMini.y, heading: v.heading },
      minimapRivals: rivals.map((r) => {
        const pt = worldToMinimap(r.x, r.z, this.circuit.bounds);
        return { id: r.id, x: pt.x, y: pt.y, color: r.color };
      }),
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.playerCar.dispose();
    this.trackBundle.dispose();
    for (const r of this.rivalRigs) {
      r.rig.dispose();
    }
    this.particles.dispose();
    this.lighting.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

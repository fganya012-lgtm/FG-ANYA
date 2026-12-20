import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { LightingConfig, LightingPresetId } from '../game/types';

export interface LightingRig {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  skyMesh: THREE.Mesh;
  applyConfig: (config: LightingConfig, renderer: THREE.WebGLRenderer, scene: THREE.Scene) => void;
  updateShadowTarget: (x: number, y: number, z: number) => void;
  dispose: () => void;
}

interface PresetPalette {
  sunColor: string;
  sunIntensity: number;
  skyTop: string;
  skyHorizon: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  rimColor: string;
  rimIntensity: number;
  fogDensity: number;
  defaultElevation: number;
  defaultAzimuth: number;
  defaultExposure: number;
}

export const LIGHTING_PRESETS: Record<LightingPresetId, PresetPalette> = {
  daylight: {
    sunColor: '#fff4dc',
    sunIntensity: 2.35,
    skyTop: '#2b6cb0',
    skyHorizon: '#b9dff4',
    hemiSky: '#8fd3fe',
    hemiGround: '#4a5a44',
    hemiIntensity: 0.92,
    rimColor: '#93c5fd',
    rimIntensity: 0.55,
    fogDensity: 0.0029,
    defaultElevation: 44,
    defaultAzimuth: 52,
    defaultExposure: 1.12,
  },
  sunset: {
    sunColor: '#ff9e5e',
    sunIntensity: 2.45,
    skyTop: '#2a2d5c',
    skyHorizon: '#f2a26c',
    hemiSky: '#f7b283',
    hemiGround: '#3d332d',
    hemiIntensity: 0.78,
    rimColor: '#fb923c',
    rimIntensity: 0.72,
    fogDensity: 0.0033,
    defaultElevation: 16,
    defaultAzimuth: 118,
    defaultExposure: 1.15,
  },
  twilight: {
    sunColor: '#94b8f8',
    sunIntensity: 1.55,
    skyTop: '#0b132b',
    skyHorizon: '#2a4168',
    hemiSky: '#5072a7',
    hemiGround: '#1b222c',
    hemiIntensity: 0.7,
    rimColor: '#38bdf8',
    rimIntensity: 0.85,
    fogDensity: 0.0038,
    defaultElevation: 24,
    defaultAzimuth: 220,
    defaultExposure: 1.18,
  },
};

function createSkyGradientTexture(topHex: string, horizonHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, topHex);
  grad.addColorStop(0.45, topHex);
  grad.addColorStop(0.56, horizonHex);
  grad.addColorStop(1.0, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sets up Studio PBR RoomEnvironment (PMREM) reflections + warm/cool 3-point outdoor lighting
 * + horizon-matched sky dome & FogExp2. Same light intensities on GPU & software WebGL so
 * verification captures match real user visuals.
 */
export function createLightingRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  initialConfig: LightingConfig
): LightingRig {
  // Mandatory zero-dependency RoomEnvironment PMREM for PBR car paint, glass & chrome
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  roomEnv.dispose();
  pmremGenerator.dispose();

  // Warm Directional Key Light (Sun) with tight shadow frustum tracking the player car
  const sunLight = new THREE.DirectionalLight('#fff4dc', 2.35);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 1024;
  sunLight.shadow.mapSize.height = 1024;
  const shadowBounds = 42;
  sunLight.shadow.camera.left = -shadowBounds;
  sunLight.shadow.camera.right = shadowBounds;
  sunLight.shadow.camera.top = shadowBounds;
  sunLight.shadow.camera.bottom = -shadowBounds;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 180;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Cool Sky / Warm Ground Hemisphere fill
  const hemiLight = new THREE.HemisphereLight('#8fd3fe', '#4a5a44', 0.92);
  hemiLight.position.set(0, 60, 0);
  scene.add(hemiLight);

  // Subtle Back/Rim Directional Light to accentuate car bevel silhouettes
  const rimLight = new THREE.DirectionalLight('#93c5fd', 0.55);
  rimLight.position.set(-45, 22, -55);
  scene.add(rimLight);

  // Seamless Gradient Sky Dome
  let currentSkyTex = createSkyGradientTexture(
    LIGHTING_PRESETS.daylight.skyTop,
    LIGHTING_PRESETS.daylight.skyHorizon
  );
  const skyGeo = new THREE.SphereGeometry(620, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    map: currentSkyTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'Sky_Dome';
  scene.add(skyMesh);

  let sunOffset = new THREE.Vector3(55, 68, 45);
  let lastPreset: LightingPresetId | null = null;

  const applyConfig = (config: LightingConfig, targetRenderer: THREE.WebGLRenderer, targetScene: THREE.Scene) => {
    const pal = LIGHTING_PRESETS[config.preset];
    sunLight.color.set(pal.sunColor);
    sunLight.intensity = pal.sunIntensity;
    sunLight.castShadow = !isSoftwareGl && config.shadowsEnabled;

    hemiLight.color.set(pal.hemiSky);
    hemiLight.groundColor.set(pal.hemiGround);
    hemiLight.intensity = pal.hemiIntensity;

    rimLight.color.set(pal.rimColor);
    rimLight.intensity = pal.rimIntensity;

    // Compute sun direction vector from elevation & azimuth degrees
    const elevRad = THREE.MathUtils.degToRad(config.sunElevation);
    const azimRad = THREE.MathUtils.degToRad(config.sunAzimuth);
    const dist = 95;
    sunOffset.set(
      Math.cos(elevRad) * Math.sin(azimRad) * dist,
      Math.sin(elevRad) * dist,
      Math.cos(elevRad) * Math.cos(azimRad) * dist
    );
    sunLight.position.copy(sunLight.target.position).add(sunOffset);

    targetRenderer.toneMappingExposure = config.exposure;
    targetScene.background = new THREE.Color(pal.skyHorizon);
    targetScene.fog = new THREE.FogExp2(pal.skyHorizon, pal.fogDensity);

    if (lastPreset !== config.preset) {
      lastPreset = config.preset;
      const nextTex = createSkyGradientTexture(pal.skyTop, pal.skyHorizon);
      skyMat.map = nextTex;
      skyMat.needsUpdate = true;
      currentSkyTex.dispose();
      currentSkyTex = nextTex;
    }
  };

  const updateShadowTarget = (x: number, y: number, z: number) => {
    sunLight.target.position.set(x, y, z);
    sunLight.position.set(x + sunOffset.x, y + sunOffset.y, z + sunOffset.z);
    skyMesh.position.set(x, 0, z);
  };

  applyConfig(initialConfig, renderer, scene);

  return {
    sunLight,
    hemiLight,
    rimLight,
    skyMesh,
    applyConfig,
    updateShadowTarget,
    dispose: () => {
      envTarget.dispose();
      currentSkyTex.dispose();
      skyGeo.dispose();
      skyMat.dispose();
    },
  };
}

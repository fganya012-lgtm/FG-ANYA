import { useCallback, useEffect, useRef, useState } from 'react';
import { BlenderWorkshopModal } from './components/BlenderWorkshopModal';
import { GameHud } from './components/GameHud';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TOTAL_LAPS, buildCircuitData } from './game/trackMath';
import {
  BlenderModelMeta,
  CarMaterialConfig,
  ControlInput,
  DEFAULT_CAR_MATERIAL,
  DEFAULT_LIGHTING_CONFIG,
  GamePhase,
  HudSnapshot,
  LightingConfig,
  RaceResultSnapshot,
} from './game/types';
import { DrivingGameEngine } from './three/GameEngine';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  speedKmh: 0,
  gear: 1,
  rpmRatio: 0.16,
  nitro: 65,
  isDrifting: false,
  isBoosting: false,
  driftCombo: 0,
  totalDriftScore: 0,
  lap: 1,
  totalLaps: TOTAL_LAPS,
  position: 4,
  totalRacers: 4,
  raceTimeMs: 0,
  currentLapMs: 0,
  bestLapMs: null,
  cameraMode: 'chase',
  wrongWay: false,
  offRoad: false,
  bannerText: null,
  minimapPlayer: { x: 50, y: 50, heading: 0 },
  minimapRivals: [],
};

const INITIAL_CAR_META: BlenderModelMeta = {
  source: 'builtin',
  fileName: 'APEX_GT_Builtin.glb (内置模板)',
  meshCount: 24,
  triangleCount: 2800,
  detectedWheels: 4,
};

const INITIAL_TRACK_META: BlenderModelMeta = {
  source: 'builtin',
  fileName: 'Coastal_Circuit_Builtin.glb (内置赛道)',
  meshCount: 16,
  triangleCount: 18500,
  detectedWheels: 0,
  detectedCheckpoints: 4,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DrivingGameEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [result, setResult] = useState<RaceResultSnapshot | null>(null);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  const [carMeta, setCarMeta] = useState<BlenderModelMeta>(INITIAL_CAR_META);
  const [trackMeta, setTrackMeta] = useState<BlenderModelMeta>(INITIAL_TRACK_META);
  const [carMaterial, setCarMaterial] = useState<CarMaterialConfig>(DEFAULT_CAR_MATERIAL);
  const [lighting, setLighting] = useState<LightingConfig>(DEFAULT_LIGHTING_CONFIG);

  // Precompute static minimap spline points once
  const minimapPointsRef = useRef(buildCircuitData(240).minimapPoints);

  // Keep latest state accessible to global keyboard shortcuts without remounting WebGL
  const phaseRef = useRef<GamePhase>(phase);
  const workshopOpenRef = useRef<boolean>(workshopOpen);
  phaseRef.current = phase;
  workshopOpenRef.current = workshopOpen;

  // Mount isolated Three.js engine once
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    document.body.dataset.state = 'title';

    const engine = new DrivingGameEngine(mountEl, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onPhaseChange: (nextPhase) => setPhase(nextPhase),
      onRaceFinish: (raceRes) => setResult(raceRes),
      onMetaChange: (cMeta, tMeta) => {
        setCarMeta(cMeta);
        setTrackMeta(tMeta);
      },
    });
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startRace();
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStartRace = useCallback(() => {
    setResult(null);
    setWorkshopOpen(false);
    engineRef.current?.startRace();
  }, []);

  const handleResumeRace = useCallback(() => {
    setWorkshopOpen(false);
    engineRef.current?.resumeRace();
  }, []);

  const handlePauseRace = useCallback(() => {
    setWorkshopOpen(false);
    engineRef.current?.pauseRace();
  }, []);

  const handleReturnTitle = useCallback(() => {
    setResult(null);
    setWorkshopOpen(false);
    engineRef.current?.returnToTitle();
  }, []);

  const handleSetWorkshopOpen = useCallback((open: boolean) => {
    setWorkshopOpen(open);
    engineRef.current?.setWorkshopOpen(open);
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCameraMode();
  }, []);

  const handleToggleMute = useCallback(() => {
    if (!engineRef.current) return;
    const isNowMuted = engineRef.current.toggleMute();
    setMuted(isNowMuted);
  }, []);

  const handleTouchControl = useCallback((partial: Partial<ControlInput>) => {
    engineRef.current?.setTouchControl(partial);
  }, []);

  const handleUpdateCarMaterial = useCallback((next: CarMaterialConfig) => {
    setCarMaterial(next);
    engineRef.current?.updateCarMaterial(next);
  }, []);

  const handleUpdateLighting = useCallback((next: LightingConfig) => {
    setLighting(next);
    engineRef.current?.updateLighting(next);
  }, []);

  const handleImportCarGlb = useCallback(async (file: File) => {
    if (!engineRef.current) return;
    const buffer = await file.arrayBuffer();
    await engineRef.current.importBlenderCar(buffer, file.name);
  }, []);

  const handleResetCar = useCallback(() => {
    engineRef.current?.resetBuiltinCar();
  }, []);

  const handleImportTrackGlb = useCallback(async (file: File) => {
    if (!engineRef.current) return;
    const buffer = await file.arrayBuffer();
    await engineRef.current.importBlenderTrack(buffer, file.name);
  }, []);

  const handleResetTrack = useCallback(() => {
    engineRef.current?.resetBuiltinTrack();
  }, []);

  const triggerBinaryDownload = (buffer: ArrayBuffer, filename: string) => {
    const blob = new Blob([buffer], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleGetCarGlbBuffer = useCallback(async (): Promise<ArrayBuffer> => {
    if (!engineRef.current) {
      throw new Error('3D 引擎尚未就绪');
    }
    return engineRef.current.exportCurrentCarGlb();
  }, []);

  const handleGetTrackGlbBuffer = useCallback(async (): Promise<ArrayBuffer> => {
    if (!engineRef.current) {
      throw new Error('3D 引擎尚未就绪');
    }
    return engineRef.current.exportCurrentTrackGlb();
  }, []);

  const handleLoadCarBuffer = useCallback(async (buffer: ArrayBuffer, fileName: string) => {
    if (!engineRef.current) return;
    await engineRef.current.importBlenderCar(buffer, fileName);
  }, []);

  const handleLoadTrackBuffer = useCallback(async (buffer: ArrayBuffer, fileName: string) => {
    if (!engineRef.current) return;
    await engineRef.current.importBlenderTrack(buffer, fileName);
  }, []);

  const handleExportCarGlb = useCallback(async () => {
    if (!engineRef.current) return;
    const buf = await engineRef.current.exportCurrentCarGlb();
    triggerBinaryDownload(buf, 'apex_car_template.glb');
  }, []);

  const handleExportTrackGlb = useCallback(async () => {
    if (!engineRef.current) return;
    const buf = await engineRef.current.exportCurrentTrackGlb();
    triggerBinaryDownload(buf, 'apex_track_template.glb');
  }, []);

  // Global Game Shell hotkeys (Enter/Space on Title, Esc/P Pause, B Workshop, C Camera, M Mute, R Restart)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.code === 'Escape') {
        if (workshopOpenRef.current) {
          handleSetWorkshopOpen(false);
          return;
        }
        if (phaseRef.current === 'playing') {
          handlePauseRace();
        } else if (phaseRef.current === 'paused') {
          handleResumeRace();
        }
        return;
      }

      if (phaseRef.current === 'title' && !workshopOpenRef.current) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStartRace();
          return;
        }
      }

      if (e.code === 'KeyB') {
        handleSetWorkshopOpen(!workshopOpenRef.current);
      } else if (e.code === 'KeyP' && !workshopOpenRef.current) {
        if (phaseRef.current === 'playing') handlePauseRace();
        else if (phaseRef.current === 'paused') handleResumeRace();
      } else if (e.code === 'KeyC' && phaseRef.current === 'playing' && !workshopOpenRef.current) {
        handleCycleCamera();
      } else if (e.code === 'KeyM') {
        handleToggleMute();
      } else if (e.code === 'KeyR' && phaseRef.current === 'playing' && !workshopOpenRef.current) {
        handleStartRace();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCycleCamera,
    handlePauseRace,
    handleResumeRace,
    handleSetWorkshopOpen,
    handleStartRace,
    handleToggleMute,
  ]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0d121a]">
      {/* Dedicated isolated WebGL canvas container (never re-rendered by HUD updates) */}
      <div
        ref={canvasMountRef}
        data-testid="webgl-viewport"
        className="fixed inset-0 w-full h-full"
      />

      {/* Title Screen */}
      {phase === 'title' && !workshopOpen && (
        <TitleOverlay
          onStart={handleStartRace}
          onOpenWorkshop={() => handleSetWorkshopOpen(true)}
          carMeta={carMeta}
          trackMeta={trackMeta}
        />
      )}

      {/* Active Driving HUD */}
      {phase === 'playing' && !workshopOpen && (
        <GameHud
          hud={hud}
          minimapPoints={minimapPointsRef.current}
          muted={muted}
          onOpenWorkshop={() => handleSetWorkshopOpen(true)}
          onCycleCamera={handleCycleCamera}
          onToggleMute={handleToggleMute}
          onRestart={handleStartRace}
          onPause={handlePauseRace}
          onTouchControl={handleTouchControl}
        />
      )}

      {/* Pause & Victory Status Modal */}
      {!workshopOpen && (
        <StatusModal
          phase={phase}
          hud={hud}
          result={result}
          onResume={handleResumeRace}
          onRestart={handleStartRace}
          onOpenWorkshop={() => handleSetWorkshopOpen(true)}
          onReturnTitle={handleReturnTitle}
        />
      )}

      {/* Side-docked Blender Modeling, PBR Material & Lighting Workshop */}
      {workshopOpen && (
        <BlenderWorkshopModal
          carMeta={carMeta}
          trackMeta={trackMeta}
          carMaterial={carMaterial}
          lighting={lighting}
          onClose={() => handleSetWorkshopOpen(false)}
          onUpdateCarMaterial={handleUpdateCarMaterial}
          onUpdateLighting={handleUpdateLighting}
          onImportCarGlb={handleImportCarGlb}
          onResetCar={handleResetCar}
          onImportTrackGlb={handleImportTrackGlb}
          onResetTrack={handleResetTrack}
          onExportCarGlb={handleExportCarGlb}
          onExportTrackGlb={handleExportTrackGlb}
          onLoadCarBuffer={handleLoadCarBuffer}
          onLoadTrackBuffer={handleLoadTrackBuffer}
          onGetCarGlbBuffer={handleGetCarGlbBuffer}
          onGetTrackGlbBuffer={handleGetTrackGlbBuffer}
        />
      )}
    </main>
  );
}

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type CameraMode = 'chase' | 'hood' | 'orbit';

export type LightingPresetId = 'daylight' | 'sunset' | 'twilight';

export type FinishPresetId = 'metallic' | 'pearlescent' | 'matte' | 'carbon';

export interface CarMaterialConfig {
  paintColor: string;
  finish: FinishPresetId;
  metalness: number;
  roughness: number;
  clearcoat: number;
  envIntensity: number;
}

export interface LightingConfig {
  preset: LightingPresetId;
  sunElevation: number; // degrees 10..75
  sunAzimuth: number; // degrees 0..360
  exposure: number; // 0.7..1.6
  shadowsEnabled: boolean;
  wireframe: boolean;
}

export interface BlenderModelMeta {
  source: 'builtin' | 'custom';
  fileName: string;
  meshCount: number;
  triangleCount: number;
  detectedWheels: number;
  detectedCheckpoints?: number;
  boundsSize?: { x: number; y: number; z: number };
}

export interface ControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) to +1 (left) in standard Y-up right-handed coords
  handbrake: boolean;
  boost: boolean;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = +Z, PI/2 = +X
  vx: number;
  vz: number;
  speed: number; // signed forward speed (m/s)
  lateralSpeed: number; // m/s sideways slip
  steerAngle: number; // front wheel visual angle (rad)
  wheelSpin: number; // accumulated wheel rotation (rad)
  bodyRoll: number; // suspension roll (rad)
  bodyPitch: number; // acceleration/brake pitch (rad)
  nitro: number; // 0..100
  isDrifting: boolean;
  isBoosting: boolean;
  driftTime: number;
  driftComboScore: number;
  totalDriftScore: number;
  offRoad: boolean;
  trackT: number; // 0..1
  lateralOffset: number; // signed distance from centerline
  lap: number; // 1..totalLaps
  totalLaps: number;
  nextCheckpoint: number; // 0..3
  progress: number; // lap + trackT for race ranking
  lapStartTime: number;
  bestLapMs: number | null;
  raceTimeMs: number;
  finished: boolean;
  finishTimeMs: number | null;
}

export type RivalPolicy = 'apex' | 'drifter' | 'blocker';

export interface RivalState {
  id: string;
  name: string;
  color: string;
  policy: RivalPolicy;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  trackT: number;
  laneOffset: number;
  targetLaneOffset: number;
  wheelSpin: number;
  lap: number;
  progress: number;
  phaseOffset: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  speedKmh: number;
  gear: number;
  rpmRatio: number; // 0..1
  nitro: number; // 0..100
  isDrifting: boolean;
  isBoosting: boolean;
  driftCombo: number;
  totalDriftScore: number;
  lap: number;
  totalLaps: number;
  position: number; // 1..4
  totalRacers: number;
  raceTimeMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  cameraMode: CameraMode;
  wrongWay: boolean;
  offRoad: boolean;
  bannerText: string | null;
  minimapPlayer: { x: number; y: number; heading: number };
  minimapRivals: Array<{ id: string; x: number; y: number; color: string }>;
}

export interface RaceResultSnapshot {
  position: number;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number | null;
  driftScore: number;
  isNewBestLap: boolean;
}

export const DEFAULT_CAR_MATERIAL: CarMaterialConfig = {
  paintColor: '#d92b3a',
  finish: 'metallic',
  metalness: 0.72,
  roughness: 0.24,
  clearcoat: 0.92,
  envIntensity: 1.2,
};

export const DEFAULT_LIGHTING_CONFIG: LightingConfig = {
  preset: 'daylight',
  sunElevation: 44,
  sunAzimuth: 52,
  exposure: 1.12,
  shadowsEnabled: true,
  wireframe: false,
};

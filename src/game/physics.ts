import {
  CircuitData,
  TOTAL_LAPS,
  advanceLapProgress,
  normalizeAngle,
  projectOntoTrack,
  sampleTrackAt,
} from './trackMath';
import { ControlInput, RivalPolicy, RivalState, VehicleState } from './types';

export interface StepResult {
  impactIntensity: number; // 0..1 when hitting barrier or rival
  hitBoostPad: boolean;
  lapEvent: 'none' | 'checkpoint' | 'lap' | 'finish';
  completedLapMs: number | null;
}

export const VEHICLE_CONSTANTS = {
  maxSpeed: 54, // m/s (~194 km/h base)
  boostMaxSpeed: 68, // m/s (~245 km/h with nitro)
  reverseMaxSpeed: -16,
  engineAccel: 30,
  boostAccel: 26,
  brakeDecel: 42,
  coastDrag: 0.42,
  offRoadDrag: 2.2,
  maxSteerAngle: 0.56,
  steerRate: 2.35,
  driftSteerBonus: 1.38,
  gripNormal: 8.5,
  gripDrift: 2.1,
  nitroDrainPerSec: 34,
  nitroGainPerDriftSec: 22,
  nitroPadBonus: 32,
};

export function createInitialVehicleState(circuit: CircuitData, totalLaps = 3): VehicleState {
  // Spawn at t = 0.015 on the straight, right-side grid slot, facing cleanly down the straight
  const spawn = sampleTrackAt(circuit.samples, 0.015);
  const lateralStart = 1.9;
  const x = spawn.x + spawn.nx * lateralStart;
  const z = spawn.z + spawn.nz * lateralStart;

  return {
    x,
    y: spawn.y,
    z,
    heading: spawn.heading,
    vx: 0,
    vz: 0,
    speed: 0,
    lateralSpeed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    nitro: 65,
    isDrifting: false,
    isBoosting: false,
    driftTime: 0,
    driftComboScore: 0,
    totalDriftScore: 0,
    offRoad: false,
    trackT: spawn.t,
    lateralOffset: lateralStart,
    lap: 1,
    totalLaps,
    nextCheckpoint: 0,
    progress: 1 + spawn.t,
    lapStartTime: 0,
    bestLapMs: null,
    raceTimeMs: 0,
    finished: false,
    finishTimeMs: null,
  };
}

export function createInitialRivals(circuit: CircuitData): RivalState[] {
  const specs: Array<{
    id: string;
    name: string;
    color: string;
    policy: RivalPolicy;
    startT: number;
    lane: number;
    phaseOffset: number;
  }> = [
    {
      id: 'rival-apex',
      name: 'Valkyrie GT',
      color: '#2563eb',
      policy: 'apex',
      startT: 0.032,
      lane: -2.1,
      phaseOffset: 0,
    },
    {
      id: 'rival-drift',
      name: 'Solaris R',
      color: '#f59e0b',
      policy: 'drifter',
      startT: 0.025,
      lane: 2.2,
      phaseOffset: 1.7,
    },
    {
      id: 'rival-block',
      name: 'Obsidian V8',
      color: '#10b981',
      policy: 'blocker',
      startT: 0.04,
      lane: 0.2,
      phaseOffset: 3.1,
    },
  ];

  return specs.map((spec) => {
    const s = sampleTrackAt(circuit.samples, spec.startT);
    return {
      id: spec.id,
      name: spec.name,
      color: spec.color,
      policy: spec.policy,
      x: s.x + s.nx * spec.lane,
      y: s.y,
      z: s.z + s.nz * spec.lane,
      heading: s.heading,
      speed: 0,
      trackT: s.t,
      laneOffset: spec.lane,
      targetLaneOffset: spec.lane,
      wheelSpin: 0,
      lap: 1,
      progress: 1 + s.t,
      phaseOffset: spec.phaseOffset,
    };
  });
}

export function computeGearAndRpm(speedMs: number): { gear: number; rpmRatio: number } {
  const kmh = Math.abs(speedMs) * 3.6;
  if (speedMs < -0.5) {
    return { gear: 0, rpmRatio: Math.min(1, kmh / 60) };
  }
  const gearTopSpeeds = [42, 80, 118, 156, 194, 255];
  let gear = 1;
  let low = 0;
  for (let i = 0; i < gearTopSpeeds.length; i++) {
    if (kmh <= gearTopSpeeds[i] || i === gearTopSpeeds.length - 1) {
      gear = i + 1;
      const span = gearTopSpeeds[i] - low || 1;
      const ratio = 0.22 + ((kmh - low) / span) * 0.78;
      return { gear, rpmRatio: Math.max(0.16, Math.min(1, ratio)) };
    }
    low = gearTopSpeeds[i] * 0.62;
  }
  return { gear: 6, rpmRatio: 1 };
}

export function stepPlayerVehicle(
  state: VehicleState,
  input: ControlInput,
  circuit: CircuitData,
  dt: number,
  overrideGroundY?: number
): StepResult {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  let impactIntensity = 0;
  let hitBoostPad = false;
  let completedLapMs: number | null = null;

  if (!state.finished) {
    state.raceTimeMs += clampedDt * 1000;
  }

  const fwdX = Math.sin(state.heading);
  const fwdZ = Math.cos(state.heading);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  // Decompose current world velocity into vehicle forward & lateral axes
  let forwardVel = state.vx * fwdX + state.vz * fwdZ;
  let lateralVel = state.vx * rightX + state.vz * rightZ;

  // Nitro boost logic
  const wantsBoost = input.boost && state.nitro > 2 && input.throttle > 0.05;
  state.isBoosting = wantsBoost;
  if (wantsBoost) {
    state.nitro = Math.max(0, state.nitro - VEHICLE_CONSTANTS.nitroDrainPerSec * clampedDt);
  }

  // Acceleration, braking & reverse
  const topSpeed = wantsBoost ? VEHICLE_CONSTANTS.boostMaxSpeed : VEHICLE_CONSTANTS.maxSpeed;
  if (input.throttle > 0) {
    const accelFactor = 1 - Math.max(0, forwardVel / topSpeed) * 0.45;
    forwardVel +=
      (VEHICLE_CONSTANTS.engineAccel * input.throttle +
        (wantsBoost ? VEHICLE_CONSTANTS.boostAccel : 0)) *
      Math.max(0.15, accelFactor) *
      clampedDt;
  }

  if (input.brake > 0) {
    if (forwardVel > 1.5) {
      forwardVel = Math.max(0, forwardVel - VEHICLE_CONSTANTS.brakeDecel * input.brake * clampedDt);
    } else {
      forwardVel = Math.max(
        VEHICLE_CONSTANTS.reverseMaxSpeed,
        forwardVel - VEHICLE_CONSTANTS.engineAccel * 0.65 * input.brake * clampedDt
      );
    }
  }

  // Surface drag
  const dragCoeff = state.offRoad ? VEHICLE_CONSTANTS.offRoadDrag : VEHICLE_CONSTANTS.coastDrag;
  forwardVel *= Math.exp(-dragCoeff * clampedDt);
  if (Math.abs(forwardVel) < 0.06 && input.throttle === 0 && input.brake === 0) {
    forwardVel = 0;
  }
  forwardVel = Math.max(VEHICLE_CONSTANTS.reverseMaxSpeed, Math.min(topSpeed, forwardVel));

  // Steering & Drift
  const speedRatio = Math.min(1, Math.abs(forwardVel) / 14);
  const highSpeedAtten = 1 - Math.min(0.45, Math.abs(forwardVel) / 110);
  const driftEngaged =
    input.handbrake && forwardVel > 11 && (Math.abs(input.steer) > 0.1 || Math.abs(lateralVel) > 2.2);
  state.isDrifting = driftEngaged;

  const targetSteerAngle = input.steer * VEHICLE_CONSTANTS.maxSteerAngle;
  state.steerAngle += (targetSteerAngle - state.steerAngle) * Math.min(1, clampedDt * 12);

  if (Math.abs(forwardVel) > 0.25) {
    const dirSign = forwardVel >= 0 ? 1 : -1;
    const yawRate =
      input.steer *
      VEHICLE_CONSTANTS.steerRate *
      speedRatio *
      highSpeedAtten *
      (driftEngaged ? VEHICLE_CONSTANTS.driftSteerBonus : 1) *
      dirSign;
    state.heading = normalizeAngle(state.heading + yawRate * clampedDt);

    // Induce controlled sideways slip while handbrake drifting
    if (driftEngaged) {
      lateralVel += -input.steer * Math.min(16, forwardVel * 0.35) * clampedDt * 2.1;
      forwardVel *= Math.exp(-0.35 * clampedDt);
    }
  }

  // Lateral tire grip damping
  const grip = driftEngaged
    ? VEHICLE_CONSTANTS.gripDrift
    : state.offRoad
      ? 4.2
      : VEHICLE_CONSTANTS.gripNormal;
  lateralVel *= Math.exp(-grip * clampedDt);

  // Drift score & nitro recharge
  if (driftEngaged && Math.abs(lateralVel) > 1.8) {
    state.driftTime += clampedDt;
    const gain = Math.round((Math.abs(lateralVel) * 9 + forwardVel * 2.2) * clampedDt * 10);
    state.driftComboScore += gain;
    state.nitro = Math.min(100, state.nitro + VEHICLE_CONSTANTS.nitroGainPerDriftSec * clampedDt);
  } else if (state.driftComboScore > 0) {
    state.totalDriftScore += state.driftComboScore;
    state.driftComboScore = 0;
    state.driftTime = 0;
  }

  // Recompute world velocity from new heading
  const nFwdX = Math.sin(state.heading);
  const nFwdZ = Math.cos(state.heading);
  const nRightX = -nFwdZ;
  const nRightZ = nFwdX;

  state.vx = nFwdX * forwardVel + nRightX * lateralVel;
  state.vz = nFwdZ * forwardVel + nRightZ * lateralVel;
  state.speed = forwardVel;
  state.lateralSpeed = lateralVel;

  // Integrate position
  state.x += state.vx * clampedDt;
  state.z += state.vz * clampedDt;
  state.wheelSpin += (forwardVel / 0.36) * clampedDt;

  // Visual body suspension roll & pitch
  const targetRoll = -input.steer * Math.min(1, Math.abs(forwardVel) / 28) * (driftEngaged ? 0.085 : 0.048);
  const targetPitch = (input.brake > 0 && forwardVel > 2 ? 0.032 : 0) - (wantsBoost ? 0.028 : input.throttle * 0.014);
  state.bodyRoll += (targetRoll - state.bodyRoll) * Math.min(1, clampedDt * 9);
  state.bodyPitch += (targetPitch - state.bodyPitch) * Math.min(1, clampedDt * 8);

  // Project onto track for surface detection, barrier containment, and lap progression
  const prevT = state.trackT;
  const proj = projectOntoTrack(circuit, state.x, state.z);
  state.trackT = proj.t;
  state.lateralOffset = proj.lateralOffset;
  state.offRoad = Math.abs(proj.lateralOffset) > circuit.roadHalfWidth + 0.6;

  // Soft guardrail containment at barrierHalfWidth (only when using built-in track or within corridor)
  const maxOffset = circuit.barrierHalfWidth;
  if (Math.abs(proj.lateralOffset) > maxOffset) {
    const sign = Math.sign(proj.lateralOffset);
    state.x = proj.x + proj.nx * (sign * maxOffset);
    state.z = proj.z + proj.nz * (sign * maxOffset);

    // Reflect outward velocity component and preserve smooth tangential wall-slide
    const outwardSpeed = state.vx * proj.nx * sign + state.vz * proj.nz * sign;
    if (outwardSpeed > 0) {
      const tangentSpeed = state.vx * proj.tx + state.vz * proj.tz;
      const bounce = outwardSpeed > 6 ? 0.35 : 0.08;
      const newOutward = -outwardSpeed * bounce;
      const slideDamp = 1 - Math.min(0.28, (outwardSpeed / 36) * 0.28);
      const newTangent = tangentSpeed * slideDamp;

      state.vx = proj.tx * newTangent + proj.nx * sign * newOutward;
      state.vz = proj.tz * newTangent + proj.nz * sign * newOutward;
      impactIntensity = Math.min(1, outwardSpeed / 18);
    }
    // Cancel active drift combo on heavy wall smack
    if (impactIntensity > 0.35) {
      state.driftComboScore = 0;
      state.driftTime = 0;
    }
  }

  // Ground vertical position (supports custom Blender track raycast override)
  const targetY = overrideGroundY !== undefined ? overrideGroundY : proj.y;
  state.y += (targetY - state.y) * Math.min(1, clampedDt * 18);

  // Check boost pads
  for (let i = 0; i < circuit.boostPads.length; i++) {
    const pad = circuit.boostPads[i];
    const dx = state.x - pad.x;
    const dz = state.z - pad.z;
    if (dx * dx + dz * dz <= pad.radius * pad.radius) {
      if (state.nitro < 98 || forwardVel < VEHICLE_CONSTANTS.boostMaxSpeed * 0.92) {
        state.nitro = Math.min(100, state.nitro + VEHICLE_CONSTANTS.nitroPadBonus * clampedDt * 4);
        state.vx += nFwdX * 14 * clampedDt;
        state.vz += nFwdZ * 14 * clampedDt;
        hitBoostPad = true;
      }
    }
  }

  // Advance checkpoints & laps
  let lapEvent: StepResult['lapEvent'] = 'none';
  if (!state.finished) {
    const lapUpdate = advanceLapProgress({
      prevT,
      currT: state.trackT,
      lap: state.lap,
      totalLaps: state.totalLaps,
      nextCheckpoint: state.nextCheckpoint,
    });

    lapEvent = lapUpdate.event;
    if (lapUpdate.event === 'lap' || lapUpdate.event === 'finish') {
      const lapDuration = state.raceTimeMs - state.lapStartTime;
      completedLapMs = lapDuration;
      if (state.bestLapMs === null || lapDuration < state.bestLapMs) {
        state.bestLapMs = lapDuration;
      }
      state.lapStartTime = state.raceTimeMs;
      if (lapUpdate.event === 'finish') {
        state.finished = true;
        state.finishTimeMs = state.raceTimeMs;
        if (state.driftComboScore > 0) {
          state.totalDriftScore += state.driftComboScore;
          state.driftComboScore = 0;
        }
      }
    }
    state.lap = lapUpdate.lap;
    state.nextCheckpoint = lapUpdate.nextCheckpoint;
    state.progress = state.lap + state.trackT;
  }

  return { impactIntensity, hitBoostPad, lapEvent, completedLapMs };
}

/**
 * Steps 3 distinct AI rival behaviors:
 * - 'apex': smoothly hugs the inside apex of every corner based on curvature
 * - 'drifter': sweeps wide on corner entry and swings out with high cornering flair
 * - 'blocker': actively shifts laterally to contest the player's lane when close ahead
 */
export function stepRivals(
  rivals: RivalState[],
  player: VehicleState,
  circuit: CircuitData,
  dt: number,
  elapsedTime: number
): number {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  let playerCollisionIntensity = 0;

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const sample = sampleTrackAt(circuit.samples, r.trackT);
    const lookAhead = sampleTrackAt(circuit.samples, r.trackT + 0.035);
    const absCurv = Math.abs(lookAhead.curvature);

    // Distinct policy-driven speed & target lane
    let desiredSpeed = 35;
    if (r.policy === 'apex') {
      desiredSpeed = absCurv > 0.04 ? 32 : 43;
      r.targetLaneOffset = Math.max(-4.4, Math.min(4.4, -Math.sign(lookAhead.curvature) * 3.8));
    } else if (r.policy === 'drifter') {
      desiredSpeed = absCurv > 0.04 ? 35 : 41;
      r.targetLaneOffset = Math.sin(elapsedTime * 1.1 + r.phaseOffset) * 3.6;
    } else {
      // 'blocker' watches player when player is within ~18m behind
      desiredSpeed = absCurv > 0.04 ? 31 : 40;
      const tDiff = ((r.trackT - player.trackT + 1) % 1);
      if (tDiff > 0 && tDiff < 0.07) {
        r.targetLaneOffset = Math.max(-4.2, Math.min(4.2, player.lateralOffset));
      } else {
        r.targetLaneOffset = Math.cos(elapsedTime * 0.65 + r.phaseOffset) * 2.4;
      }
    }

    // Gentle rubber-banding so races stay exciting without feeling unfair
    const progressGap = player.progress - r.progress;
    if (progressGap > 0.14) desiredSpeed += 4.5;
    else if (progressGap < -0.18) desiredSpeed -= 3.5;

    r.speed += (desiredSpeed - r.speed) * Math.min(1, clampedDt * 2.4);
    r.laneOffset += (r.targetLaneOffset - r.laneOffset) * Math.min(1, clampedDt * 2.6);

    const prevT = r.trackT;
    const advanceT = (r.speed * clampedDt) / circuit.totalLength;
    r.trackT = (r.trackT + advanceT) % 1;
    if (prevT > 0.85 && r.trackT < 0.15) {
      r.lap += 1;
    }
    r.progress = r.lap + r.trackT;

    const nextSample = sampleTrackAt(circuit.samples, r.trackT);
    r.x = nextSample.x + nextSample.nx * r.laneOffset;
    r.y = nextSample.y;
    r.z = nextSample.z + nextSample.nz * r.laneOffset;

    const driftVisualYaw = r.policy === 'drifter' && absCurv > 0.03 ? Math.sign(lookAhead.curvature) * 0.22 : 0;
    const targetHeading = normalizeAngle(nextSample.heading + driftVisualYaw);
    const hDiff = normalizeAngle(targetHeading - r.heading);
    r.heading = normalizeAngle(r.heading + hDiff * Math.min(1, clampedDt * 8));
    r.wheelSpin += (r.speed / 0.36) * clampedDt;

    // Player-to-rival soft sphere collision
    const dx = player.x - r.x;
    const dz = player.z - r.z;
    const dist = Math.hypot(dx, dz);
    const minDist = 2.65;
    if (dist > 0.001 && dist < minDist) {
      const nx = dx / dist;
      const nz = dz / dist;
      const push = (minDist - dist) * 0.7;
      player.x += nx * push;
      player.z += nz * push;
      player.vx += nx * 7.5;
      player.vz += nz * 7.5;
      player.vx *= 0.88;
      player.vz *= 0.88;
      playerCollisionIntensity = Math.max(playerCollisionIntensity, 0.55);
    }
  }

  return playerCollisionIntensity;
}

export function computeRacePosition(player: VehicleState, rivals: ReadonlyArray<RivalState>): number {
  let pos = 1;
  for (let i = 0; i < rivals.length; i++) {
    if (rivals[i].progress > player.progress) {
      pos += 1;
    }
  }
  return pos;
}

export function isDrivingWrongWay(player: VehicleState, circuit: CircuitData): boolean {
  if (player.speed < 3.5) return false;
  const proj = projectOntoTrack(circuit, player.x, player.z);
  const fwdX = Math.sin(player.heading);
  const fwdZ = Math.cos(player.heading);
  const dot = fwdX * proj.tx + fwdZ * proj.tz;
  return dot < -0.35;
}

export function getDefaultTotalLaps(): number {
  return TOTAL_LAPS;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface TrackSample {
  t: number; // 0..1
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  tz: number; // unit tangent z
  nx: number; // unit right normal x (perpendicular to tangent in XZ)
  nz: number; // unit right normal z
  curvature: number;
  heading: number; // Math.atan2(tx, tz)
}

export interface BoostPad {
  t: number;
  lateralOffset: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  radius: number;
}

export interface TrackProjection {
  t: number;
  sampleIndex: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  lateralOffset: number; // positive = right of tangent, negative = left
  distanceSq: number;
  heading: number;
}

export interface MinimapPoint {
  x: number; // normalized 0..100
  y: number; // normalized 0..100
}

export interface CircuitData {
  samples: TrackSample[];
  roadHalfWidth: number;
  shoulderHalfWidth: number;
  barrierHalfWidth: number;
  totalLength: number;
  checkpointTs: number[];
  boostPads: BoostPad[];
  minimapPoints: MinimapPoint[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/**
 * Control points for the Coastal Alpine Circuit (closed loop).
 * Compact (~180m x 145m footprint), sweeping turns, gentle elevation crests,
 * long straight at t = 0..0.12 so the player spawns facing a clear open track
 * with the Start/Finish gantry and coastal timing tower in full view.
 */
export const CIRCUIT_CONTROL_POINTS: Array<{ x: number; y: number; z: number }> = [
  { x: 0, y: 0, z: -48 },       // 0: Start/Finish Straight entry
  { x: 0, y: 0, z: 12 },        // 1: Main straight past gantry & grandstand
  { x: 10, y: 0.4, z: 62 },     // 2: Turn 1 sweeping right-hander entry
  { x: 56, y: 1.8, z: 78 },     // 3: Coastal cliff overlook apex
  { x: 96, y: 2.2, z: 48 },     // 4: Sea-breeze sweeper
  { x: 88, y: 1.0, z: -4 },     // 5: Mid-circuit chicane entry
  { x: 52, y: 0.4, z: -18 },    // 6: Technical inner S-bend
  { x: 64, y: 1.2, z: -66 },    // 7: Pine forest hairpin outer
  { x: 26, y: 1.5, z: -92 },    // 8: South crest apex
  { x: -24, y: 0.6, z: -84 },   // 9: Final chicane left
  { x: -16, y: 0.1, z: -64 },   // 10: Return onto main straight
];

export const ROAD_HALF_WIDTH = 6.8;
export const SHOULDER_HALF_WIDTH = 8.4;
export const BARRIER_HALF_WIDTH = 11.4;
export const TOTAL_LAPS = 3;

function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

/**
 * Evaluates a closed Catmull-Rom spline at normalized parameter t in [0, 1).
 */
export function evaluateCircuitSpline(
  points: ReadonlyArray<{ x: number; y: number; z: number }>,
  t: number
): { x: number; y: number; z: number } {
  const n = points.length;
  const wrappedT = ((t % 1) + 1) % 1;
  const scaled = wrappedT * n;
  const seg = Math.floor(scaled) % n;
  const u = scaled - Math.floor(scaled);

  const p0 = points[(seg - 1 + n) % n];
  const p1 = points[seg];
  const p2 = points[(seg + 1) % n];
  const p3 = points[(seg + 2) % n];

  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, u),
    y: catmullRom(p0.y, p1.y, p2.y, p3.y, u),
    z: catmullRom(p0.z, p1.z, p2.z, p3.z, u),
  };
}

/**
 * Builds sampled circuit geometry, tangents, normals, checkpoints, boost pads,
 * and normalized minimap polyline.
 */
export function buildCircuitData(sampleCount = 240): CircuitData {
  const rawPts: Array<{ t: number; x: number; y: number; z: number }> = [];
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const p = evaluateCircuitSpline(CIRCUIT_CONTROL_POINTS, t);
    rawPts.push({ t, ...p });
  }

  let totalLength = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const samples: TrackSample[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const prev = rawPts[(i - 1 + sampleCount) % sampleCount];
    const curr = rawPts[i];
    const next = rawPts[(i + 1) % sampleCount];

    const segDx = next.x - curr.x;
    const segDz = next.z - curr.z;
    totalLength += Math.hypot(segDx, segDz);

    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;

    // Right-hand perpendicular in XZ plane when looking along +tangent (Y-up)
    const nx = -tz;
    const nz = tx;

    // Curvature estimate via cross product of consecutive direction segments
    const ax = curr.x - prev.x;
    const az = curr.z - prev.z;
    const aLen = Math.hypot(ax, az) || 1;
    const bx = next.x - curr.x;
    const bz = next.z - curr.z;
    const bLen = Math.hypot(bx, bz) || 1;
    const cross = (ax / aLen) * (bz / bLen) - (az / aLen) * (bx / bLen);

    if (curr.x < minX) minX = curr.x;
    if (curr.x > maxX) maxX = curr.x;
    if (curr.z < minZ) minZ = curr.z;
    if (curr.z > maxZ) maxZ = curr.z;

    samples.push({
      t: curr.t,
      x: curr.x,
      y: curr.y,
      z: curr.z,
      tx,
      tz,
      nx,
      nz,
      curvature: cross,
      heading: Math.atan2(tx, tz),
    });
  }

  const padConfigs = [
    { t: 0.08, lateralOffset: 0 },
    { t: 0.34, lateralOffset: -1.8 },
    { t: 0.62, lateralOffset: 1.6 },
    { t: 0.87, lateralOffset: 0 },
  ];

  const boostPads: BoostPad[] = padConfigs.map((cfg) => {
    const s = sampleTrackAt(samples, cfg.t);
    return {
      t: cfg.t,
      lateralOffset: cfg.lateralOffset,
      x: s.x + s.nx * cfg.lateralOffset,
      y: s.y,
      z: s.z + s.nz * cfg.lateralOffset,
      heading: s.heading,
      radius: 3.1,
    };
  });

  const bounds = { minX: minX - 14, maxX: maxX + 14, minZ: minZ - 14, maxZ: maxZ + 14 };
  const minimapPoints: MinimapPoint[] = [];
  const minimapStep = Math.max(1, Math.floor(sampleCount / 80));
  for (let i = 0; i < sampleCount; i += minimapStep) {
    const s = samples[i];
    minimapPoints.push(worldToMinimap(s.x, s.z, bounds));
  }

  return {
    samples,
    roadHalfWidth: ROAD_HALF_WIDTH,
    shoulderHalfWidth: SHOULDER_HALF_WIDTH,
    barrierHalfWidth: BARRIER_HALF_WIDTH,
    totalLength,
    checkpointTs: [0.25, 0.5, 0.75, 0.0],
    boostPads,
    minimapPoints,
    bounds,
  };
}

export function worldToMinimap(
  x: number,
  z: number,
  bounds: CircuitData['bounds']
): MinimapPoint {
  const spanX = bounds.maxX - bounds.minX || 1;
  const spanZ = bounds.maxZ - bounds.minZ || 1;
  const maxSpan = Math.max(spanX, spanZ);
  const padX = (maxSpan - spanX) * 0.5;
  const padZ = (maxSpan - spanZ) * 0.5;
  const nx = ((x - bounds.minX + padX) / maxSpan) * 86 + 7;
  const ny = ((z - bounds.minZ + padZ) / maxSpan) * 86 + 7;
  return { x: nx, y: ny };
}

export function sampleTrackAt(samples: ReadonlyArray<TrackSample>, t: number): TrackSample {
  const n = samples.length;
  const wrapped = ((t % 1) + 1) % 1;
  const exact = wrapped * n;
  const i0 = Math.floor(exact) % n;
  const i1 = (i0 + 1) % n;
  const alpha = exact - Math.floor(exact);
  const a = samples[i0];
  const b = samples[i1];

  const tx = a.tx + (b.tx - a.tx) * alpha;
  const tz = a.tz + (b.tz - a.tz) * alpha;
  const tLen = Math.hypot(tx, tz) || 1;
  const utx = tx / tLen;
  const utz = tz / tLen;

  return {
    t: wrapped,
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: a.z + (b.z - a.z) * alpha,
    tx: utx,
    tz: utz,
    nx: -utz,
    nz: utx,
    curvature: a.curvature + (b.curvature - a.curvature) * alpha,
    heading: Math.atan2(utx, utz),
  };
}

/**
 * Projects a world XZ coordinate onto the nearest point on the closed track spline.
 */
export function projectOntoTrack(
  circuit: CircuitData,
  x: number,
  z: number,
  hintIndex?: number
): TrackProjection {
  const samples = circuit.samples;
  const n = samples.length;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    // Search a generous local window first, fallback to full scan if far
    const windowRadius = 24;
    for (let offset = -windowRadius; offset <= windowRadius; offset++) {
      const idx = (hintIndex + offset + n) % n;
      const s = samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
    if (bestDistSq > 450) {
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }

  const s = samples[bestIdx];
  const dx = x - s.x;
  const dz = z - s.z;
  const lateralOffset = dx * s.nx + dz * s.nz;

  return {
    t: s.t,
    sampleIndex: bestIdx,
    x: s.x,
    y: s.y,
    z: s.z,
    tx: s.tx,
    tz: s.tz,
    nx: s.nx,
    nz: s.nz,
    lateralOffset,
    distanceSq: bestDistSq,
    heading: s.heading,
  };
}

/**
 * Continuous procedural ground height function so terrain meshes, trees, rocks,
 * and vehicles share one single source of truth for vertical grounding.
 */
export function groundHeightAt(circuit: CircuitData, x: number, z: number): number {
  const proj = projectOntoTrack(circuit, x, z);
  const distFromCenter = Math.abs(proj.lateralOffset);

  // Smooth coastal hill undulation away from the road
  const hillNoise =
    Math.sin(x * 0.032) * Math.cos(z * 0.028) * 3.8 +
    Math.sin(x * 0.075 + 1.4) * Math.sin(z * 0.068) * 1.4;

  // Coastal cliff rise on the east/north-east, ocean dropoff far west/south-west
  const coastBias = x > 110 ? Math.min(10, (x - 110) * 0.14) : x < -48 ? Math.max(-5.5, (x + 48) * 0.12) : 0;

  const naturalHeight = Math.max(-4.8, 0.35 + hillNoise + coastBias);

  // Blend smoothly from exact track elevation on the road to natural hills outside shoulder
  if (distFromCenter <= circuit.shoulderHalfWidth + 1.5) {
    return proj.y;
  }
  const blend = Math.min(1, (distFromCenter - (circuit.shoulderHalfWidth + 1.5)) / 18);
  const smooth = blend * blend * (3 - 2 * blend);
  return proj.y * (1 - smooth) + naturalHeight * smooth;
}

/**
 * Evaluates checkpoint and lap progression from previous t -> current t.
 * Returns updated lap state and optional event ('checkpoint' | 'lap' | 'finish').
 */
export function advanceLapProgress(params: {
  prevT: number;
  currT: number;
  lap: number;
  totalLaps: number;
  nextCheckpoint: number;
}): {
  lap: number;
  nextCheckpoint: number;
  event: 'none' | 'checkpoint' | 'lap' | 'finish';
} {
  const { prevT, currT, totalLaps } = params;
  let { lap, nextCheckpoint } = params;

  // Wrap-aware forward delta
  let delta = currT - prevT;
  if (delta < -0.5) delta += 1;
  if (delta > 0.5) delta -= 1;

  // Moving backward does not advance checkpoints
  if (delta <= 0) {
    return { lap, nextCheckpoint, event: 'none' };
  }

  const checkpointTargets = [0.25, 0.5, 0.75];

  if (nextCheckpoint < 3) {
    const target = checkpointTargets[nextCheckpoint];
    if (prevT < target && currT >= target) {
      nextCheckpoint += 1;
      return { lap, nextCheckpoint, event: 'checkpoint' };
    }
    return { lap, nextCheckpoint, event: 'none' };
  }

  // All 3 intermediate checkpoints cleared: check finish line crossing (wrap around 1 -> 0)
  if (prevT > 0.85 && currT < 0.15) {
    if (lap >= totalLaps) {
      return { lap, nextCheckpoint: 0, event: 'finish' };
    }
    return { lap: lap + 1, nextCheckpoint: 0, event: 'lap' };
  }

  return { lap, nextCheckpoint, event: 'none' };
}

export function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

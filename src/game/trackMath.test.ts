import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceLapProgress,
  buildCircuitData,
  groundHeightAt,
  projectOntoTrack,
  sampleTrackAt,
} from './trackMath';

test('buildCircuitData creates closed smooth loop with boost pads and minimap', () => {
  const circuit = buildCircuitData(200);
  assert.equal(circuit.samples.length, 200);
  assert.ok(circuit.totalLength > 350, 'circuit should be a full racing loop');
  assert.equal(circuit.boostPads.length, 4);
  assert.ok(circuit.minimapPoints.length > 40);

  // Start and end of closed loop should be continuous
  const first = circuit.samples[0];
  const last = circuit.samples[circuit.samples.length - 1];
  const gap = Math.hypot(first.x - last.x, first.z - last.z);
  assert.ok(gap < 10, `loop closure gap too large: ${gap}`);
});

test('projectOntoTrack accurately measures signed lateral offset', () => {
  const circuit = buildCircuitData(240);
  const sample = sampleTrackAt(circuit.samples, 0.25);

  // Point 4m to the right of centerline
  const px = sample.x + sample.nx * 4.0;
  const pz = sample.z + sample.nz * 4.0;
  const proj = projectOntoTrack(circuit, px, pz);

  assert.ok(Math.abs(proj.lateralOffset - 4.0) < 0.35, `expected ~4.0m, got ${proj.lateralOffset}`);
  assert.ok(Math.abs(proj.t - 0.25) < 0.02);
});

test('groundHeightAt matches track surface on road centerline', () => {
  const circuit = buildCircuitData(240);
  const sample = sampleTrackAt(circuit.samples, 0.4);
  const h = groundHeightAt(circuit, sample.x, sample.z);
  assert.ok(Math.abs(h - sample.y) < 0.05);
});

test('advanceLapProgress enforces sequential checkpoints and triggers lap/finish', () => {
  // Crossing finish line without checkpoints should NOT count a lap
  const cheat = advanceLapProgress({
    prevT: 0.96,
    currT: 0.02,
    lap: 1,
    totalLaps: 3,
    nextCheckpoint: 0,
  });
  assert.equal(cheat.lap, 1);
  assert.equal(cheat.event, 'none');

  // Sequential checkpoints 1 -> 2 -> 3 -> lap 2
  const cp1 = advanceLapProgress({ prevT: 0.22, currT: 0.27, lap: 1, totalLaps: 2, nextCheckpoint: 0 });
  assert.equal(cp1.event, 'checkpoint');
  assert.equal(cp1.nextCheckpoint, 1);

  const cp2 = advanceLapProgress({ prevT: 0.48, currT: 0.52, lap: 1, totalLaps: 2, nextCheckpoint: 1 });
  assert.equal(cp2.event, 'checkpoint');
  assert.equal(cp2.nextCheckpoint, 2);

  const cp3 = advanceLapProgress({ prevT: 0.72, currT: 0.77, lap: 1, totalLaps: 2, nextCheckpoint: 2 });
  assert.equal(cp3.event, 'checkpoint');
  assert.equal(cp3.nextCheckpoint, 3);

  const lap2 = advanceLapProgress({ prevT: 0.97, currT: 0.03, lap: 1, totalLaps: 2, nextCheckpoint: 3 });
  assert.equal(lap2.event, 'lap');
  assert.equal(lap2.lap, 2);
  assert.equal(lap2.nextCheckpoint, 0);

  const finish = advanceLapProgress({ prevT: 0.97, currT: 0.03, lap: 2, totalLaps: 2, nextCheckpoint: 3 });
  assert.equal(finish.event, 'finish');
});

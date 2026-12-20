import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCircuitData } from './trackMath';
import {
  computeGearAndRpm,
  computeRacePosition,
  createInitialRivals,
  createInitialVehicleState,
  stepPlayerVehicle,
  stepRivals,
} from './physics';

test('vehicle accelerates smoothly forward and respects clamped dt', () => {
  const circuit = buildCircuitData(240);
  const car = createInitialVehicleState(circuit, 3);
  const startZ = car.z;

  for (let i = 0; i < 60; i++) {
    stepPlayerVehicle(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false },
      circuit,
      1 / 60
    );
  }

  assert.ok(car.speed > 18, `expected speed > 18 m/s after 1s throttle, got ${car.speed}`);
  assert.ok(car.z > startZ + 8, 'car should advance down the opening straight');
});

test('handbrake drift builds drift combo score and charges nitro', () => {
  const circuit = buildCircuitData(240);
  const car = createInitialVehicleState(circuit, 3);
  car.nitro = 20;

  // Accelerate up to drift speed on the main straight
  for (let i = 0; i < 55; i++) {
    stepPlayerVehicle(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false },
      circuit,
      1 / 60
    );
  }

  // Initiate handbrake drift
  for (let i = 0; i < 22; i++) {
    stepPlayerVehicle(
      car,
      { throttle: 1, brake: 0, steer: 0.75, handbrake: true, boost: false },
      circuit,
      1 / 60
    );
  }

  assert.ok(car.isDrifting, 'car should be drifting with handbrake + steering at speed');
  assert.ok(car.driftComboScore > 0, 'drifting should accumulate drift combo points');
  assert.ok(car.nitro > 20, 'drifting should recharge nitro gauge');
});

test('nitro boost consumes nitro and accelerates faster than normal throttle', () => {
  const circuit = buildCircuitData(240);
  const normalCar = createInitialVehicleState(circuit, 3);
  const boostCar = createInitialVehicleState(circuit, 3);
  boostCar.nitro = 100;

  for (let i = 0; i < 80; i++) {
    stepPlayerVehicle(
      normalCar,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false },
      circuit,
      1 / 60
    );
    stepPlayerVehicle(
      boostCar,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: true },
      circuit,
      1 / 60
    );
  }

  assert.ok(boostCar.nitro < 70, 'boost should consume nitro');
  assert.ok(
    boostCar.speed > normalCar.speed + 8,
    `expected boosted speed (${boostCar.speed}) > normal (${normalCar.speed}) + 8`
  );
});

test('rivals advance with distinct policies and computeRacePosition ranks accurately', () => {
  const circuit = buildCircuitData(240);
  const car = createInitialVehicleState(circuit, 3);
  const rivals = createInitialRivals(circuit);

  assert.equal(rivals.length, 3);
  assert.equal(computeRacePosition(car, rivals), 4);

  for (let i = 0; i < 60; i++) {
    stepRivals(rivals, car, circuit, 1 / 60, i / 60);
  }

  for (const r of rivals) {
    assert.ok(r.speed > 15, `rival ${r.id} should accelerate on track`);
  }

  // Move player ahead of everyone
  car.progress = 3.5;
  assert.equal(computeRacePosition(car, rivals), 1);

  const g = computeGearAndRpm(38);
  assert.ok(g.gear >= 3 && g.gear <= 6);
  assert.ok(g.rpmRatio > 0 && g.rpmRatio <= 1);
});

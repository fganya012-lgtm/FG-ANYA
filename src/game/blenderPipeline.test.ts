import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCarNormalization,
  computeTrackNormalization,
  generateBlenderPythonScript,
  isPaintableCarBodyPart,
  isTrackRoadMesh,
  matchCheckpointOrder,
  matchWheelSlot,
} from './blenderPipeline';

test('matchWheelSlot identifies standard and Blender-style wheel names', () => {
  assert.equal(matchWheelSlot('Wheel_FL'), 'FL');
  assert.equal(matchWheelSlot('Wheel_FR'), 'FR');
  assert.equal(matchWheelSlot('Wheel_RL'), 'RL');
  assert.equal(matchWheelSlot('Wheel_RR'), 'RR');
  assert.equal(matchWheelSlot('front_left_wheel'), 'FL');
  assert.equal(matchWheelSlot('Tire_Rear_Right'), 'RR');
  assert.equal(matchWheelSlot('Body_Chassis'), null);
});

test('isPaintableCarBodyPart isolates body panels from glass, tires, and lights', () => {
  assert.equal(isPaintableCarBodyPart('Body_Chassis', 'Mat_CarPaint'), true);
  assert.equal(isPaintableCarBodyPart('Aero_Wing', 'Mat_Body'), true);
  assert.equal(isPaintableCarBodyPart('Cabin_Glass', 'Mat_Glass'), false);
  assert.equal(isPaintableCarBodyPart('Wheel_FL', 'Mat_Tire'), false);
  assert.equal(isPaintableCarBodyPart('Headlight_L', 'Mat_Light'), false);
});

test('isTrackRoadMesh and matchCheckpointOrder parse Blender track conventions', () => {
  assert.equal(isTrackRoadMesh('Track_Road_Main', 'Asphalt'), true);
  assert.equal(isTrackRoadMesh('Pine_Tree_04', 'Foliage'), false);
  assert.equal(matchCheckpointOrder('Start_Line'), 0);
  assert.equal(matchCheckpointOrder('Checkpoint_02'), 2);
  assert.equal(matchCheckpointOrder('CP_4'), 4);
  assert.equal(matchCheckpointOrder('Grandstand'), null);
});

test('computeCarNormalization scales imported car to canonical length and rests on y=0', () => {
  const norm = computeCarNormalization({
    minX: -2,
    maxX: 2,
    minY: 1.5,
    maxY: 4.5,
    minZ: -5,
    maxZ: 5,
  });

  // Longest axis is Z = 10 -> scale should be 4.45 / 10 = 0.445
  assert.ok(Math.abs(norm.scale - 0.445) < 0.001);
  // Bottom sits at y = 0 after scaling & offset
  const groundedMinY = 1.5 * norm.scale + norm.offsetY;
  assert.ok(Math.abs(groundedMinY) < 0.0001);
});

test('computeTrackNormalization upscales miniature Blender exports and keeps full-size tracks 1:1', () => {
  const mini = computeTrackNormalization({
    minX: -5,
    maxX: 5,
    minY: 0,
    maxY: 2,
    minZ: -5,
    maxZ: 5,
  });
  assert.ok(mini.scale > 10, 'miniature 10m track should auto-scale to drivable size');

  const full = computeTrackNormalization({
    minX: -90,
    maxX: 90,
    minY: -2,
    maxY: 12,
    minZ: -80,
    maxZ: 80,
  });
  assert.equal(full.scale, 1);
});

test('generateBlenderPythonScript includes bpy car and wheel naming conventions', () => {
  const script = generateBlenderPythonScript();
  assert.ok(script.includes('import bpy'));
  assert.ok(script.includes('Wheel_FL'));
  assert.ok(script.includes('Body_Chassis'));
  assert.ok(script.includes('Principled BSDF'));
});

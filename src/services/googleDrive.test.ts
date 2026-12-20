import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriveSearchQuery,
  escapeDriveQueryLiteral,
  formatDriveFileSize,
  isGlbOrGltfFile,
} from './googleDrive';

test('isGlbOrGltfFile identifies 3D Blender export formats', () => {
  assert.equal(isGlbOrGltfFile('my_car.glb'), true);
  assert.equal(isGlbOrGltfFile('track.GLTF'), true);
  assert.equal(isGlbOrGltfFile('asset', 'model/gltf-binary'), true);
  assert.equal(isGlbOrGltfFile('scene', 'model/gltf+json'), true);
  assert.equal(isGlbOrGltfFile('notes.txt', 'text/plain'), false);
});

test('formatDriveFileSize renders readable byte units', () => {
  assert.equal(formatDriveFileSize(undefined), '—');
  assert.equal(formatDriveFileSize(512), '512 B');
  assert.equal(formatDriveFileSize(2048), '2.0 KB');
  assert.equal(formatDriveFileSize(2 * 1024 * 1024), '2.00 MB');
});

test('escapeDriveQueryLiteral escapes quotes and backslashes safely', () => {
  assert.equal(escapeDriveQueryLiteral("bob's \\car"), "bob\\'s \\\\car");
});

test('buildDriveSearchQuery includes trashed=false, glb filter, and escaped search', () => {
  const q1 = buildDriveSearchQuery({ only3dModels: true, searchText: '' });
  assert.ok(q1.includes('trashed = false'));
  assert.ok(q1.includes(".glb"));
  assert.ok(q1.includes(".gltf"));

  const q2 = buildDriveSearchQuery({ only3dModels: false, searchText: "gt's" });
  assert.ok(q2.includes("name contains 'gt\\'s'"));
  assert.ok(!q2.includes(".glb"));
});

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  computeTrackNormalization,
  isTrackRoadMesh,
  matchCheckpointOrder,
} from '../game/blenderPipeline';
import { CircuitData, groundHeightAt, sampleTrackAt } from '../game/trackMath';
import { BlenderModelMeta } from '../game/types';
import { disposeObjectTree } from './carBuilder';
import { ProceduralTexturePack } from './proceduralTextures';

export interface TrackSceneBundle {
  root: THREE.Group;
  roadMeshes: THREE.Object3D[];
  boostPadMaterials: THREE.MeshStandardMaterial[];
  meta: BlenderModelMeta;
  dispose: () => void;
}

function buildSplineRibbonGeometry(
  circuit: CircuitData,
  innerOffset: number,
  outerOffset: number,
  yOffset: number,
  vScale: number
): THREE.BufferGeometry {
  const samples = circuit.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let accumLen = 0;
  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    if (i > 0) {
      const prev = samples[(i - 1) % n];
      accumLen += Math.hypot(s.x - prev.x, s.z - prev.z);
    }

    const lx = s.x + s.nx * innerOffset;
    const lz = s.z + s.nz * innerOffset;
    const rx = s.x + s.nx * outerOffset;
    const rz = s.z + s.nz * outerOffset;
    const y = s.y + yOffset;

    positions.push(lx, y, lz, rx, y, rz);
    const v = accumLen * vScale;
    uvs.push(0, v, 1, v);

    if (i < n) {
      const row = i * 2;
      // Winding order produces upward (+Y) vertex normals for FrontSide PBR lighting
      indices.push(row, row + 1, row + 2);
      indices.push(row + 1, row + 3, row + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildStartFinishGantry(circuit: CircuitData, textures: ProceduralTexturePack): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Start_Finish_Gantry';
  const startSample = sampleTrackAt(circuit.samples, 0.055);
  group.position.set(startSample.x, startSample.y, startSample.z);
  group.rotation.y = startSample.heading;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.78,
    roughness: 0.28,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.4,
    roughness: 0.35,
  });
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });

  const span = circuit.roadHalfWidth + 1.8;
  // Twin vertical truss pillars
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 8.6, 0.95), steelMat);
    pillar.position.set(side * span, 4.3, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    group.add(pillar);

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.6), accentMat);
    base.position.set(side * span, 0.45, 0);
    group.add(base);
  }

  // Overhead truss bridge & signage box
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1.4, 1.55, 1.25), steelMat);
  bridge.position.set(0, 7.9, 0);
  bridge.castShadow = true;
  group.add(bridge);

  const trimStrip = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.8, 0.24, 1.32), accentMat);
  trimStrip.position.set(0, 7.05, 0);
  group.add(trimStrip);

  // Starting light pods (5 glowing race lights)
  for (let i = -2; i <= 2; i++) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.22, 12), lightMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(i * 1.35, 7.85, -0.66);
    group.add(pod);
  }

  // Checkered start line strip on road surface (polygonOffset avoids Z-fighting)
  const checkerMat = new THREE.MeshStandardMaterial({
    map: textures.checkerMap,
    roughness: 0.75,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(circuit.roadHalfWidth * 1.92, 3.2), checkerMat);
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.065;
  group.add(line);

  return group;
}

function buildGrandstandAndTower(circuit: CircuitData): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Coastal_Grandstand_Landmark';
  const s = sampleTrackAt(circuit.samples, 0.065);
  // Placed outside the left edge of the main straight, clearly visible from spawn vista!
  const lateral = -(circuit.barrierHalfWidth + 11.5);
  group.position.set(s.x + s.nx * lateral, s.y, s.z + s.nz * lateral);
  group.rotation.y = s.heading;

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xe2dfd7, roughness: 0.78, metalness: 0.05 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.55 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xd92b3a, roughness: 0.45, metalness: 0.2 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1d4e6e, roughness: 0.12, metalness: 0.65 });

  // Stepped grandstand seating tiers
  for (let tier = 0; tier < 4; tier++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.15, 24), concreteMat);
    step.position.set(-tier * 1.6, 0.575 + tier * 1.05, 0);
    step.castShadow = true;
    step.receiveShadow = true;
    group.add(step);
  }

  // Cantilever canopy roof
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.45, 25.5), roofMat);
  canopy.position.set(-2.5, 7.6, 0);
  canopy.rotation.z = -0.1;
  canopy.castShadow = true;
  group.add(canopy);

  const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, 25.5), accentMat);
  fascia.position.set(1.7, 7.2, 0);
  group.add(fascia);

  // Tall iconic Race Control Timing Tower (vertical landmark visible across the track!)
  const towerCore = new THREE.Mesh(new THREE.BoxGeometry(5.6, 17.5, 5.6), concreteMat);
  towerCore.position.set(-3.2, 8.75, 16.5);
  towerCore.castShadow = true;
  towerCore.receiveShadow = true;
  group.add(towerCore);

  const towerGlass = new THREE.Mesh(new THREE.BoxGeometry(6.1, 3.2, 6.1), glassMat);
  towerGlass.position.set(-3.2, 14.5, 16.5);
  group.add(towerGlass);

  const towerCap = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.7, 6.8), roofMat);
  towerCap.position.set(-3.2, 17.8, 16.5);
  group.add(towerCap);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 6.5, 8), roofMat);
  antenna.position.set(-3.2, 21.1, 16.5);
  group.add(antenna);

  return group;
}

/**
 * Builds the built-in Coastal Alpine Circuit scene:
 * - Natural sculpted coastal terrain extending to horizon fog + Mediterranean sea
 * - Smooth spline-extruded asphalt road + red/white curbs + guardrails
 * - Iconic Start/Finish Gantry + Grandstand & Timing Tower in spawn vista
 * - 3 Checkpoint Arches + 4 Glowing Boost Pads
 * - Instanced pine/cypress groves and coastal rock outcrops
 */
export function buildProceduralTrackScene(
  circuit: CircuitData,
  textures: ProceduralTexturePack
): TrackSceneBundle {
  const root = new THREE.Group();
  root.name = 'Coastal_Alpine_Circuit';

  const roadMeshes: THREE.Object3D[] = [];
  const boostPadMaterials: THREE.MeshStandardMaterial[] = [];

  // 1. Extended Coastal Terrain Mesh (480m x 480m, vertex-colored grass/sand/cliff)
  const terrainSize = 480;
  const terrainSegs = 72;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const colGrass = new THREE.Color('#2f5934');
  const colDryGrass = new THREE.Color('#536b3a');
  const colSand = new THREE.Color('#c2a97e');
  const colCliff = new THREE.Color('#7c6f5e');
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + 28;
    const vz = posAttr.getZ(i) - 8;
    const vy = groundHeightAt(circuit, vx, vz) - 0.18;
    posAttr.setXYZ(i, vx, vy, vz);

    if (vy < -1.1) {
      tmpCol.copy(colSand);
    } else if (vy > 3.2) {
      tmpCol.copy(colCliff);
    } else {
      const mix = 0.5 + 0.5 * Math.sin(vx * 0.05 + vz * 0.04);
      tmpCol.copy(colGrass).lerp(colDryGrass, mix * 0.65);
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Coastal_Terrain',
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = 'Terrain_Ground';
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);

  // 2. Expansive Mediterranean Ocean Plane extending to fog horizon
  const oceanMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Mediterranean_Sea',
    color: 0x125a82,
    roughness: 0.2,
    metalness: 0.38,
    envMapIntensity: 1.25,
  });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), oceanMat);
  ocean.name = 'Coastal_Ocean';
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(20, -2.2, 0);
  root.add(ocean);

  // 3. Spline-Extruded Asphalt Track Road (cleanly above terrain, crisp world-unit tiling)
  const roadGeo = buildSplineRibbonGeometry(
    circuit,
    -circuit.roadHalfWidth,
    circuit.roadHalfWidth,
    0.045,
    0.08
  );
  const roadMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Track_Asphalt',
    color: 0xffffff,
    map: textures.asphaltMap,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.025,
    roughness: 0.84,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.name = 'Track_Road_Main';
  roadMesh.receiveShadow = true;
  root.add(roadMesh);
  roadMeshes.push(roadMesh);

  // 4. Red & White Apex Curbs on Both Edges
  const curbMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Track_Curbs',
    color: 0xffffff,
    map: textures.curbMap,
    roughness: 0.72,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const leftCurbGeo = buildSplineRibbonGeometry(
    circuit,
    -circuit.shoulderHalfWidth,
    -circuit.roadHalfWidth + 0.05,
    0.072,
    0.26
  );
  const rightCurbGeo = buildSplineRibbonGeometry(
    circuit,
    circuit.roadHalfWidth - 0.05,
    circuit.shoulderHalfWidth,
    0.072,
    0.26
  );
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  leftCurb.name = 'Curb_Left';
  leftCurb.receiveShadow = true;
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  rightCurb.name = 'Curb_Right';
  rightCurb.receiveShadow = true;
  root.add(leftCurb, rightCurb);

  // 5. Outer Safety Guardrail Continuous Beams & Posts (InstancedMesh)
  const postGeo = new THREE.BoxGeometry(0.26, 0.96, 0.26);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.38 });
  const railBarGeo = new THREE.BoxGeometry(0.18, 0.36, 7.6);
  const railBarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.55, roughness: 0.35 });

  const barrierStep = 3;
  const barrierSlots = Math.floor(circuit.samples.length / barrierStep) * 2;
  const postInst = new THREE.InstancedMesh(postGeo, postMat, barrierSlots);
  const railInst = new THREE.InstancedMesh(railBarGeo, railBarMat, barrierSlots);
  postInst.name = 'Guardrail_Posts';
  railInst.name = 'Guardrail_Rails';
  postInst.frustumCulled = false;
  railInst.frustumCulled = false;

  const dummy = new THREE.Object3D();
  let bIdx = 0;
  for (let i = 0; i < circuit.samples.length; i += barrierStep) {
    const s = circuit.samples[i];
    for (const side of [-1, 1]) {
      const dist = circuit.barrierHalfWidth + 0.35;
      const bx = s.x + s.nx * side * dist;
      const bz = s.z + s.nz * side * dist;
      const by = s.y;

      dummy.position.set(bx, by + 0.45, bz);
      dummy.rotation.set(0, s.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(bIdx, dummy.matrix);

      dummy.position.set(bx, by + 0.62, bz);
      dummy.updateMatrix();
      railInst.setMatrixAt(bIdx, dummy.matrix);
      bIdx += 1;
    }
  }
  postInst.instanceMatrix.needsUpdate = true;
  railInst.instanceMatrix.needsUpdate = true;
  root.add(postInst, railInst);

  // 6. Start/Finish Gantry & Coastal Grandstand + Timing Tower
  root.add(buildStartFinishGantry(circuit, textures));
  root.add(buildGrandstandAndTower(circuit));

  // 7. Three Intermediate Checkpoint Arches (at t = 0.25, 0.50, 0.75)
  const cpMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.32 });
  const cpGlowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  [0.25, 0.5, 0.75].forEach((cpT, idx) => {
    const s = sampleTrackAt(circuit.samples, cpT);
    const arch = new THREE.Group();
    arch.name = `Checkpoint_0${idx + 1}`;
    arch.position.set(s.x, s.y, s.z);
    arch.rotation.y = s.heading;

    const span = circuit.roadHalfWidth + 1.2;
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.2, 0.55), cpMat);
      col.position.set(side * span, 3.1, 0);
      col.castShadow = true;
      arch.add(col);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.7, 0.65, 0.65), cpMat);
    bar.position.set(0, 6.1, 0);
    arch.add(bar);

    const glow = new THREE.Mesh(new THREE.BoxGeometry(span * 2 - 0.6, 0.22, 0.72), cpGlowMat);
    glow.position.set(0, 5.72, 0);
    arch.add(glow);

    root.add(arch);
  });

  // 8. Luminous Cyan Boost Pads on Track Surface
  for (let i = 0; i < circuit.boostPads.length; i++) {
    const pad = circuit.boostPads[i];
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.8,
      roughness: 0.25,
      metalness: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    boostPadMaterials.push(padMat);

    const padMesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.06, 5.8), padMat);
    padMesh.name = `Boost_Pad_0${i + 1}`;
    padMesh.position.set(pad.x, pad.y + 0.055, pad.z);
    padMesh.rotation.y = pad.heading;
    root.add(padMesh);
  }

  // 9. Instanced Alpine Pine & Coastal Cypress Groves (multi-part trunk + 2-tier foliage with tint & scale variation)
  const treePositions: Array<{ x: number; y: number; z: number; scale: number; rot: number; tint: THREE.Color }> = [];
  let seed = 4099;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 150; i++) {
    const sample = circuit.samples[Math.floor(rand() * circuit.samples.length)];
    const side = rand() > 0.5 ? 1 : -1;
    const dist = circuit.barrierHalfWidth + 6.5 + rand() * 38;
    const tx = sample.x + sample.nx * side * dist + (rand() - 0.5) * 8;
    const tz = sample.z + sample.nz * side * dist + (rand() - 0.5) * 8;
    const ty = groundHeightAt(circuit, tx, tz);
    // Keep trees out of ocean water and away from grandstand footprint
    if (ty < -0.5) continue;
    if (tx < -12 && tx > -44 && tz > -20 && tz < 32) continue;

    // Ensure tree isn't too close to any other track segment
    let tooClose = false;
    for (let k = 0; k < circuit.samples.length; k += 4) {
      const s = circuit.samples[k];
      if ((tx - s.x) ** 2 + (tz - s.z) ** 2 < (circuit.barrierHalfWidth + 4.5) ** 2) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const shade = 0.85 + rand() * 0.3;
    treePositions.push({
      x: tx,
      y: ty,
      z: tz,
      scale: 0.85 + rand() * 0.32,
      rot: rand() * Math.PI * 2,
      tint: new THREE.Color(0.18 * shade, 0.42 * shade, 0.22 * shade),
    });
  }

  const count = treePositions.length;
  if (count > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 2.4, 7);
    trunkGeo.translate(0, 1.2, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 });

    const foliageLowGeo = new THREE.ConeGeometry(2.15, 4.4, 7);
    foliageLowGeo.translate(0, 3.8, 0);
    const foliageTopGeo = new THREE.ConeGeometry(1.45, 3.6, 7);
    foliageTopGeo.translate(0, 6.2, 0);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02 });

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const lowInst = new THREE.InstancedMesh(foliageLowGeo, foliageMat, count);
    const topInst = new THREE.InstancedMesh(foliageTopGeo, foliageMat, count);
    trunkInst.name = 'Pine_Trunks';
    lowInst.name = 'Pine_Canopy_Lower';
    topInst.name = 'Pine_Canopy_Upper';
    lowInst.castShadow = true;
    topInst.castShadow = true;
    trunkInst.frustumCulled = false;
    lowInst.frustumCulled = false;
    topInst.frustumCulled = false;

    for (let i = 0; i < count; i++) {
      const tp = treePositions[i];
      dummy.position.set(tp.x, tp.y - 0.1, tp.z);
      dummy.rotation.set(0, tp.rot, 0);
      dummy.scale.setScalar(tp.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      lowInst.setMatrixAt(i, dummy.matrix);
      topInst.setMatrixAt(i, dummy.matrix);
      lowInst.setColorAt(i, tp.tint);
      topInst.setColorAt(i, tp.tint.clone().multiplyScalar(1.12));
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    lowInst.instanceMatrix.needsUpdate = true;
    topInst.instanceMatrix.needsUpdate = true;
    if (lowInst.instanceColor) lowInst.instanceColor.needsUpdate = true;
    if (topInst.instanceColor) topInst.instanceColor.needsUpdate = true;

    root.add(trunkInst, lowInst, topInst);
  }

  // 10. Instanced Coastal Limestone Outcrops (natural framing safely clear of track)
  const rockGeo = new THREE.DodecahedronGeometry(2.6, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.04 });
  const rockPlacements: Array<{ x: number; y: number; z: number; idx: number }> = [];
  for (let i = 0; i < 36; i++) {
    const sample = circuit.samples[Math.floor((i / 36) * circuit.samples.length)];
    const side = i % 2 === 0 ? 1 : -1;
    const dist = circuit.barrierHalfWidth + 12 + (i % 5) * 4.5;
    const rx = sample.x + sample.nx * side * dist;
    const rz = sample.z + sample.nz * side * dist;
    let tooClose = false;
    for (let k = 0; k < circuit.samples.length; k += 4) {
      const s = circuit.samples[k];
      if ((rx - s.x) ** 2 + (rz - s.z) ** 2 < (circuit.barrierHalfWidth + 7.5) ** 2) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      rockPlacements.push({ x: rx, y: groundHeightAt(circuit, rx, rz), z: rz, idx: i });
    }
  }

  if (rockPlacements.length > 0) {
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockPlacements.length);
    rockInst.name = 'Coastal_Limestone_Rocks';
    rockInst.frustumCulled = false;
    for (let i = 0; i < rockPlacements.length; i++) {
      const rp = rockPlacements[i];
      dummy.position.set(rp.x, rp.y + 0.4, rp.z);
      dummy.rotation.set(rp.idx * 0.4, rp.idx * 1.1, rp.idx * 0.25);
      dummy.scale.set(1.1 + (rp.idx % 3) * 0.45, 0.65 + (rp.idx % 2) * 0.4, 1.0 + (rp.idx % 4) * 0.35);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
      const tone = 0.48 + (rp.idx % 4) * 0.05;
      rockInst.setColorAt(i, new THREE.Color(tone + 0.08, tone + 0.03, tone - 0.04));
    }
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    root.add(rockInst);
  }

  let meshCount = 0;
  let triangleCount = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
      const g = obj.geometry;
      const baseTris = g.index ? Math.floor(g.index.count / 3) : Math.floor((g.attributes.position?.count ?? 0) / 3);
      triangleCount += obj instanceof THREE.InstancedMesh ? baseTris * obj.count : baseTris;
    }
  });

  return {
    root,
    roadMeshes,
    boostPadMaterials,
    meta: {
      source: 'builtin',
      fileName: 'Coastal_Circuit_Builtin.glb (内置赛道)',
      meshCount,
      triangleCount,
      detectedWheels: 0,
      detectedCheckpoints: 4,
    },
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}

/**
 * Loads a custom Blender-authored Track Scene (.glb/.gltf), grounds it at y = 0,
 * configures shadows & PBR environment response, and discovers road meshes for
 * raycast ground clamping plus optional Checkpoint_* markers.
 */
export async function loadBlenderTrackFromBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<TrackSceneBundle> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (result) => resolve(result),
      (err) => reject(err instanceof Error ? err : new Error(String(err)))
    );
  });

  const root = new THREE.Group();
  root.name = 'Blender_Imported_Track';

  const imported = gltf.scene;
  imported.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(imported);
  const norm = computeTrackNormalization({
    minX: rawBox.min.x,
    minY: rawBox.min.y,
    minZ: rawBox.min.z,
    maxX: rawBox.max.x,
    maxY: rawBox.max.y,
    maxZ: rawBox.max.z,
  });

  imported.scale.setScalar(norm.scale);
  imported.position.set(norm.offsetX, norm.offsetY, norm.offsetZ);
  root.add(imported);

  const roadMeshes: THREE.Object3D[] = [];
  let meshCount = 0;
  let triangleCount = 0;
  let detectedCheckpoints = 0;

  imported.traverse((child) => {
    if (matchCheckpointOrder(child.name) !== null) {
      detectedCheckpoints += 1;
    }
    if (child instanceof THREE.Mesh) {
      meshCount += 1;
      const g = child.geometry;
      if (g.index) triangleCount += Math.floor(g.index.count / 3);
      else if (g.attributes.position) triangleCount += Math.floor(g.attributes.position.count / 3);

      child.castShadow = true;
      child.receiveShadow = true;

      const matName = Array.isArray(child.material)
        ? child.material.map((m) => m.name).join(' ')
        : child.material?.name || '';

      if (isTrackRoadMesh(child.name, matName)) {
        roadMeshes.push(child);
      }
    }
  });

  // If user didn't name a mesh "Road"/"Track", allow raycasting against all imported meshes
  if (roadMeshes.length === 0) {
    imported.traverse((child) => {
      if (child instanceof THREE.Mesh) roadMeshes.push(child);
    });
  }

  return {
    root,
    roadMeshes,
    boostPadMaterials: [],
    meta: {
      source: 'custom',
      fileName,
      meshCount,
      triangleCount,
      detectedWheels: 0,
      detectedCheckpoints,
      boundsSize: {
        x: Number(norm.normalizedSize.x.toFixed(1)),
        y: Number(norm.normalizedSize.y.toFixed(1)),
        z: Number(norm.normalizedSize.z.toFixed(1)),
      },
    },
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}

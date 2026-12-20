import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  WheelSlot,
  computeCarNormalization,
  isPaintableCarBodyPart,
  matchWheelSlot,
} from '../game/blenderPipeline';
import { BlenderModelMeta, CarMaterialConfig } from '../game/types';
import { ProceduralTexturePack } from './proceduralTextures';

export interface CarVisualRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  modelGroup: THREE.Group;
  wheelSteerPivots: { FL: THREE.Object3D | null; FR: THREE.Object3D | null };
  wheelSpinNodes: THREE.Object3D[];
  paintMaterials: THREE.MeshPhysicalMaterial[];
  taillightMaterial: THREE.MeshStandardMaterial | null;
  meta: BlenderModelMeta;
  dispose: () => void;
}

function countGeometryStats(root: THREE.Object3D): { meshCount: number; triangleCount: number } {
  let meshCount = 0;
  let triangleCount = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
      const geo = obj.geometry;
      if (geo.index) {
        triangleCount += Math.floor(geo.index.count / 3);
      } else if (geo.attributes.position) {
        triangleCount += Math.floor(geo.attributes.position.count / 3);
      }
    }
  });
  return { meshCount, triangleCount };
}

function createWheelAssembly(
  name: string,
  isLeft: boolean,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  caliperMat: THREE.MeshStandardMaterial,
  discMat: THREE.MeshStandardMaterial
): THREE.Group {
  const wheelGroup = new THREE.Group();
  wheelGroup.name = name;

  // Rubber tire (cylinder rotated so axle aligns with X)
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.27, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.name = `${name}_Tire`;
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheelGroup.add(tire);

  // Alloy rim barrel
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.285, 20);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.name = `${name}_Rim`;
  wheelGroup.add(rim);

  // 5-spoke sculpted hub star
  const spokeGeo = new THREE.BoxGeometry(0.035, 0.42, 0.052);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.x = isLeft ? 0.13 : -0.13;
    spoke.rotation.x = (i * Math.PI) / 5;
    wheelGroup.add(spoke);
  }

  // Brake disc & red performance caliper
  const discGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.04, 16);
  discGeo.rotateZ(Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.x = isLeft ? 0.05 : -0.05;
  wheelGroup.add(disc);

  const caliperGeo = new THREE.BoxGeometry(0.08, 0.14, 0.09);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(isLeft ? 0.06 : -0.06, 0.04, -0.12);
  wheelGroup.add(caliper);

  return wheelGroup;
}

/**
 * Builds the default 12-part procedural GT Sports Car following Blender glTF naming
 * conventions (Body_Chassis, Cabin_Glass, Aero_Wing, Wheel_FL/FR/RL/RR, etc.)
 * with bottom-center pivot at y = 0 and forward axis along +Z.
 */
export function buildProceduralGTCar(
  matConfig: CarMaterialConfig,
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
  customName = 'APEX_GT_Builtin.glb (内置模板)'
): CarVisualRig {
  const root = new THREE.Group();
  root.name = 'APEX_GT_Root';

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'Chassis_Suspension_Pivot';
  root.add(bodyPivot);

  const modelGroup = new THREE.Group();
  modelGroup.name = 'APEX_GT_Car';
  bodyPivot.add(modelGroup);

  // Contact shadow disc grounded just above road surface
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.65, 5.1),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  shadowPlane.name = 'Contact_Shadow';
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  // Materials with strong roughness/metalness contrast (>= 0.25 delta between adjacent surfaces)
  const paintMat = new THREE.MeshPhysicalMaterial({
    name: 'Mat_CarPaint',
    color: new THREE.Color(matConfig.paintColor),
    metalness: matConfig.metalness,
    roughness: matConfig.roughness,
    clearcoat: matConfig.clearcoat,
    clearcoatRoughness: 0.08,
    envMapIntensity: matConfig.envIntensity,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Carbon_Trim',
    color: 0xffffff,
    map: textures.carbonMap,
    bumpMap: textures.carbonBump,
    bumpScale: 0.015,
    metalness: 0.22,
    roughness: 0.44,
    envMapIntensity: 0.9,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    name: 'Mat_Cabin_Glass',
    color: 0x101c2a,
    metalness: 0.12,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transmission: isSoftwareGl ? 0 : 0.22,
    transparent: true,
    opacity: isSoftwareGl ? 0.88 : 0.94,
    envMapIntensity: 1.4,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Tire_Rubber',
    color: 0x16181d,
    metalness: 0.04,
    roughness: 0.88,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Rim_Alloy',
    color: 0xdbe2ec,
    metalness: 0.92,
    roughness: 0.18,
    envMapIntensity: 1.35,
  });

  const discMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Brake_Disc',
    color: 0x8b95a5,
    metalness: 0.82,
    roughness: 0.34,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Brake_Caliper',
    color: 0xdc2626,
    metalness: 0.35,
    roughness: 0.32,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Headlight_LED',
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Taillight_LED',
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.8,
    roughness: 0.12,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    name: 'Mat_Exhaust_Chrome',
    color: 0xe2e8f0,
    metalness: 0.95,
    roughness: 0.14,
  });

  // 1. Primary Sculpted Aero Body (ExtrudeGeometry side silhouette with bevels!)
  const sideProfile = new THREE.Shape();
  // X in shape -> Z in car (+2.15 front nose to -2.18 rear tail), Y in shape -> Y height
  sideProfile.moveTo(-2.15, 0.24);
  sideProfile.lineTo(2.05, 0.22);
  sideProfile.quadraticCurveTo(2.24, 0.36, 2.02, 0.62);
  sideProfile.lineTo(0.82, 0.78);
  sideProfile.quadraticCurveTo(0.28, 1.18, -0.35, 1.18);
  sideProfile.lineTo(-1.35, 0.96);
  sideProfile.lineTo(-2.12, 0.88);
  sideProfile.quadraticCurveTo(-2.22, 0.54, -2.15, 0.24);

  const bodyExtrudeGeo = new THREE.ExtrudeGeometry(sideProfile, {
    depth: 1.68,
    curveSegments: 16,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: 4,
  });
  bodyExtrudeGeo.translate(0, 0, -0.84);
  bodyExtrudeGeo.rotateY(-Math.PI / 2); // Map shape +X to car +Z forward

  const bodyMesh = new THREE.Mesh(bodyExtrudeGeo, paintMat);
  bodyMesh.name = 'Body_Chassis';
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  modelGroup.add(bodyMesh);

  // 2. Sculpted Widebody Fender Flares (4 corners)
  const flareGeo = new THREE.BoxGeometry(0.18, 0.42, 1.02);
  const flareCoords: Array<[string, number, number, number]> = [
    ['Fender_FL', 0.94, 0.48, 1.32],
    ['Fender_FR', -0.94, 0.48, 1.32],
    ['Fender_RL', 0.97, 0.51, -1.32],
    ['Fender_RR', -0.97, 0.51, -1.32],
  ];
  for (const [fName, fx, fy, fz] of flareCoords) {
    const flare = new THREE.Mesh(flareGeo, paintMat);
    flare.name = fName;
    flare.position.set(fx, fy, fz);
    flare.castShadow = true;
    modelGroup.add(flare);
  }

  // 3. Tinted Greenhouse Cabin Canopy (cleanly proud of roofline)
  const cabinProfile = new THREE.Shape();
  cabinProfile.moveTo(-1.24, 0.78);
  cabinProfile.lineTo(0.8, 0.78);
  cabinProfile.quadraticCurveTo(0.24, 1.31, -0.36, 1.3);
  cabinProfile.quadraticCurveTo(-0.98, 1.24, -1.24, 0.78);
  const cabinGeo = new THREE.ExtrudeGeometry(cabinProfile, {
    depth: 1.26,
    curveSegments: 16,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  cabinGeo.translate(0, 0, -0.63);
  cabinGeo.rotateY(-Math.PI / 2);
  const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
  cabinMesh.name = 'Cabin_Glass';
  cabinMesh.position.y = 0.03;
  cabinMesh.castShadow = true;
  modelGroup.add(cabinMesh);

  // 4. Carbon Front Splitter & Air Intake Grille
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.07, 0.48), carbonMat);
  splitter.name = 'Front_Splitter';
  splitter.position.set(0, 0.19, 2.04);
  splitter.castShadow = true;
  modelGroup.add(splitter);

  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.2, 0.12), carbonMat);
  grille.name = 'Front_Grille';
  grille.position.set(0, 0.36, 2.16);
  modelGroup.add(grille);

  // 5. Carbon Side Skirts & Rear Diffuser
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 1.82), carbonMat);
    skirt.name = side > 0 ? 'Side_Skirt_L' : 'Side_Skirt_R';
    skirt.position.set(side * 0.97, 0.21, 0);
    modelGroup.add(skirt);
  }

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.22, 0.26), carbonMat);
  diffuser.name = 'Diffuser_Rear';
  diffuser.position.set(0, 0.26, -2.14);
  modelGroup.add(diffuser);

  // 6. GT Swan-Neck Rear Aero Wing
  const wingGroup = new THREE.Group();
  wingGroup.name = 'Aero_Wing';
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.06, 0.34), carbonMat);
  wingBlade.position.set(0, 1.13, -2.02);
  wingBlade.rotation.x = 0.11;
  wingBlade.castShadow = true;
  wingGroup.add(wingBlade);

  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.28, 0.22), carbonMat);
    pylon.position.set(side * 0.52, 0.98, -1.96);
    wingGroup.add(pylon);

    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.42), paintMat);
    endplate.position.set(side * 0.98, 1.11, -2.02);
    wingGroup.add(endplate);
  }
  modelGroup.add(wingGroup);

  // 7. Side Mirrors
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.14), paintMat);
    mirror.name = side > 0 ? 'Mirror_L' : 'Mirror_R';
    mirror.position.set(side * 0.94, 0.86, 0.45);
    modelGroup.add(mirror);
  }

  // 8. Twin LED Headlights & Full-Width LED Taillight Strip
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.16), headlightMat);
    hl.name = side > 0 ? 'Headlight_L' : 'Headlight_R';
    hl.position.set(side * 0.64, 0.56, 2.09);
    hl.rotation.y = side * -0.18;
    modelGroup.add(hl);
  }

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.1, 0.08), taillightMat);
  tailBar.name = 'Taillight_Bar';
  tailBar.position.set(0, 0.72, -2.18);
  modelGroup.add(tailBar);

  // 9. Twin Chrome Exhaust Pipes
  const exhaustGeo = new THREE.CylinderGeometry(0.065, 0.072, 0.22, 14);
  exhaustGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
    pipe.name = side > 0 ? 'Exhaust_L' : 'Exhaust_R';
    pipe.position.set(side * 0.48, 0.26, -2.22);
    modelGroup.add(pipe);
  }

  // 10. Four Articulated Wheel Assemblies (Steer pivots for Front Left / Front Right)
  const wheelSpinNodes: THREE.Object3D[] = [];
  const wheelSteerPivots: { FL: THREE.Object3D | null; FR: THREE.Object3D | null } = {
    FL: null,
    FR: null,
  };

  const wheelDefs: Array<{ slot: WheelSlot; x: number; y: number; z: number; isLeft: boolean }> = [
    { slot: 'FL', x: 0.96, y: 0.36, z: 1.32, isLeft: true },
    { slot: 'FR', x: -0.96, y: 0.36, z: 1.32, isLeft: false },
    { slot: 'RL', x: 0.99, y: 0.36, z: -1.32, isLeft: true },
    { slot: 'RR', x: -0.99, y: 0.36, z: -1.32, isLeft: false },
  ];

  for (const wd of wheelDefs) {
    const pivot = new THREE.Group();
    pivot.name = `Pivot_${wd.slot}`;
    pivot.position.set(wd.x, wd.y, wd.z);
    root.add(pivot);

    const wheelAssembly = createWheelAssembly(
      `Wheel_${wd.slot}`,
      wd.isLeft,
      tireMat,
      rimMat,
      caliperMat,
      discMat
    );
    pivot.add(wheelAssembly);
    wheelSpinNodes.push(wheelAssembly);

    if (wd.slot === 'FL') wheelSteerPivots.FL = pivot;
    if (wd.slot === 'FR') wheelSteerPivots.FR = pivot;
  }

  const stats = countGeometryStats(root);
  const rig: CarVisualRig = {
    root,
    bodyPivot,
    modelGroup,
    wheelSteerPivots,
    wheelSpinNodes,
    paintMaterials: [paintMat],
    taillightMaterial: taillightMat,
    meta: {
      source: 'builtin',
      fileName: customName,
      meshCount: stats.meshCount,
      triangleCount: stats.triangleCount,
      detectedWheels: 4,
      boundsSize: { x: 2.1, y: 1.28, z: 4.45 },
    },
    dispose: () => {
      disposeObjectTree(root);
    },
  };

  applyCarMaterialConfig(rig, matConfig, textures);
  return rig;
}

/**
 * Applies live PBR paint, finish preset (metallic/pearlescent/matte/carbon),
 * clearcoat, roughness, and environment intensity to either the built-in GT car
 * or an imported Blender .glb car model.
 */
export function applyCarMaterialConfig(
  rig: CarVisualRig,
  config: CarMaterialConfig,
  textures: ProceduralTexturePack
): void {
  const color = new THREE.Color(config.paintColor);
  for (const mat of rig.paintMaterials) {
    if (config.finish === 'carbon') {
      mat.map = textures.carbonMap;
      mat.bumpMap = textures.carbonBump;
      mat.bumpScale = 0.015;
      mat.color.set('#ffffff').lerp(color, 0.35);
      mat.metalness = Math.max(0.25, config.metalness * 0.6);
      mat.roughness = Math.max(0.28, config.roughness);
      mat.clearcoat = config.clearcoat;
    } else {
      mat.map = null;
      mat.bumpMap = null;
      mat.color.copy(color);
      mat.metalness = config.metalness;
      mat.roughness = config.roughness;
      mat.clearcoat = config.clearcoat;
      mat.clearcoatRoughness = config.finish === 'matte' ? 0.55 : 0.08;
    }
    mat.envMapIntensity = config.envIntensity;
    mat.needsUpdate = true;
  }
}

/**
 * Loads a user-created Blender .glb/.gltf car model from an ArrayBuffer,
 * normalizes its scale & bottom-center grounding, auto-discovers Wheel_FL/FR/RL/RR
 * for steering and spinning, and binds PBR materials so live studio tuning works!
 */
export async function loadBlenderCarFromBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  matConfig: CarMaterialConfig,
  textures: ProceduralTexturePack
): Promise<CarVisualRig> {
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
  root.name = 'Blender_Imported_Car_Root';

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'Blender_Body_Pivot';
  root.add(bodyPivot);

  const importedScene = gltf.scene;
  importedScene.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(importedScene);
  const norm = computeCarNormalization({
    minX: rawBox.min.x,
    minY: rawBox.min.y,
    minZ: rawBox.min.z,
    maxX: rawBox.max.x,
    maxY: rawBox.max.y,
    maxZ: rawBox.max.z,
  });

  // If the Blender model was authored facing +X (wider along X than Z), auto-align to +Z forward
  const rawSizeX = rawBox.max.x - rawBox.min.x;
  const rawSizeZ = rawBox.max.z - rawBox.min.z;
  const modelGroup = new THREE.Group();
  modelGroup.name = 'Blender_Model_Normalized';

  importedScene.scale.setScalar(norm.scale);
  importedScene.position.set(norm.offsetX, norm.offsetY, norm.offsetZ);
  modelGroup.add(importedScene);
  if (rawSizeX > rawSizeZ * 1.15) {
    modelGroup.rotation.y = -Math.PI / 2;
  }
  bodyPivot.add(modelGroup);

  // Contact shadow disc
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 5.1),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  const wheelSteerPivots: { FL: THREE.Object3D | null; FR: THREE.Object3D | null } = {
    FL: null,
    FR: null,
  };
  const wheelSpinNodes: THREE.Object3D[] = [];
  const paintMaterials: THREE.MeshPhysicalMaterial[] = [];
  const seenSlots = new Set<WheelSlot>();

  importedScene.traverse((child) => {
    const slot = matchWheelSlot(child.name);
    if (slot && !seenSlots.has(slot)) {
      seenSlots.add(slot);
      wheelSpinNodes.push(child);
      if (slot === 'FL') wheelSteerPivots.FL = child;
      if (slot === 'FR') wheelSteerPivots.FR = child;
    }

    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;

      const mats = Array.isArray(child.material) ? child.material : [child.material];
      const upgraded = mats.map((m) => {
        if (!m) return m;
        const matName = m.name || '';
        if (isPaintableCarBodyPart(child.name, matName)) {
          const baseCol =
            'color' in m && m.color instanceof THREE.Color
              ? m.color.clone()
              : new THREE.Color(matConfig.paintColor);
          const phys = new THREE.MeshPhysicalMaterial({
            name: matName || 'Imported_Body_Paint',
            color: baseCol,
            metalness: matConfig.metalness,
            roughness: matConfig.roughness,
            clearcoat: matConfig.clearcoat,
            envMapIntensity: matConfig.envIntensity,
          });
          paintMaterials.push(phys);
          return phys;
        }
        if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
          m.envMapIntensity = matConfig.envIntensity;
          m.needsUpdate = true;
        }
        return m;
      });
      child.material = Array.isArray(child.material) ? upgraded : upgraded[0];
    }
  });

  const stats = countGeometryStats(importedScene);
  return {
    root,
    bodyPivot,
    modelGroup,
    wheelSteerPivots,
    wheelSpinNodes,
    paintMaterials,
    taillightMaterial: null,
    meta: {
      source: 'custom',
      fileName,
      meshCount: stats.meshCount,
      triangleCount: stats.triangleCount,
      detectedWheels: wheelSpinNodes.length,
      boundsSize: {
        x: Number(norm.normalizedSize.x.toFixed(2)),
        y: Number(norm.normalizedSize.y.toFixed(2)),
        z: Number(norm.normalizedSize.z.toFixed(2)),
      },
    },
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}

/**
 * Exports any Three.js Group (e.g. the built-in GT car or Coastal Circuit)
 * to a real binary .glb file so the user can open and customize it directly in Blender!
 */
export async function exportObjectToGlb(target: THREE.Object3D): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      target,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          const enc = new TextEncoder();
          resolve(enc.encode(JSON.stringify(result)).buffer);
        }
      },
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
      { binary: true }
    );
  });
}

export function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) materials.add(m);
      }
    }
  });

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}

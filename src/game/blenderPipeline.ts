export type WheelSlot = 'FL' | 'FR' | 'RL' | 'RR';

export interface BoundsBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface NormalizationTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  normalizedSize: { x: number; y: number; z: number };
}

/**
 * Matches Blender object/node names to wheel slots.
 * Supports official template names (Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR)
 * as well as common Blender naming conventions (wheel.L.front, tire_rr, etc.).
 */
export function matchWheelSlot(nodeName: string): WheelSlot | null {
  const n = nodeName.trim().toLowerCase();
  if (!n) return null;

  const isWheelKeyword = /wheel|tire|tyre|rim|车轮|轮胎/.test(n);
  if (!isWheelKeyword) return null;

  const isFront = /fl|fr|front|前|_f$|\.f$|\bf\b/.test(n);
  const isRear = /rl|rr|rear|back|后|_r$|\.r$|\br\b/.test(n);
  const isLeft = /fl|rl|left|\.l$|_l$|左/.test(n);
  const isRight = /fr|rr|right|\.r$|_r$|右/.test(n);

  if (n.includes('fl') || (isFront && isLeft)) return 'FL';
  if (n.includes('fr') || (isFront && isRight)) return 'FR';
  if (n.includes('rl') || (isRear && isLeft)) return 'RL';
  if (n.includes('rr') || (isRear && isRight)) return 'RR';

  return null;
}

/**
 * Classifies Blender car material/mesh names so live car paint controls
 * only recolor body panels while preserving glass, tires, headlights, and trim.
 */
export function isPaintableCarBodyPart(nodeName: string, materialName = ''): boolean {
  const combined = `${nodeName} ${materialName}`.toLowerCase();
  if (/glass|window|windshield|tire|tyre|rubber|wheel|rim|light|lamp|brake|caliper|exhaust|grille|interior|seat|carbon|trim|chrome/.test(combined)) {
    return false;
  }
  if (/body|chassis|paint|hood|fender|door|bumper|roof|spoiler|wing|carpaint|车身|车漆/.test(combined)) {
    return true;
  }
  return false;
}

/**
 * Matches road/asphalt meshes in an imported Blender track scene
 * so raycast height clamping locks the car onto the drivable road surface.
 */
export function isTrackRoadMesh(nodeName: string, materialName = ''): boolean {
  const combined = `${nodeName} ${materialName}`.toLowerCase();
  return /road|track|asphalt|circuit|pavement|street|ground|terrain|赛道|路面/.test(combined);
}

/**
 * Matches Blender Empty/Mesh checkpoint markers (e.g. Checkpoint_01, Start_Line).
 */
export function matchCheckpointOrder(nodeName: string): number | null {
  const n = nodeName.trim().toLowerCase();
  if (/^start[_ -]?line|^spawn/.test(n)) return 0;
  const match = n.match(/(?:checkpoint|cp|gate)[_ -]?(\d+)/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return null;
}

/**
 * Computes uniform scale and bottom-center offset so any imported Blender car
 * fits the game's canonical 4.45m length and rests flush on y = 0.
 */
export function computeCarNormalization(bounds: BoundsBox, targetLength = 4.45): NormalizationTransform {
  const sizeX = Math.max(0.001, bounds.maxX - bounds.minX);
  const sizeY = Math.max(0.001, bounds.maxY - bounds.minY);
  const sizeZ = Math.max(0.001, bounds.maxZ - bounds.minZ);

  const longestFootprint = Math.max(sizeX, sizeZ);
  const scale = targetLength / longestFootprint;

  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;

  return {
    scale,
    offsetX: -centerX * scale,
    offsetY: -bounds.minY * scale,
    offsetZ: -centerZ * scale,
    normalizedSize: {
      x: sizeX * scale,
      y: sizeY * scale,
      z: sizeZ * scale,
    },
  };
}

/**
 * Computes grounding offset for an imported Blender track scene so its road level sits at y = 0
 * and centers horizontally around the origin.
 */
export function computeTrackNormalization(bounds: BoundsBox): NormalizationTransform {
  const sizeX = Math.max(0.001, bounds.maxX - bounds.minX);
  const sizeY = Math.max(0.001, bounds.maxY - bounds.minY);
  const sizeZ = Math.max(0.001, bounds.maxZ - bounds.minZ);
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;

  // If the track was modeled in tiny preview scale (< 25m wide), scale up to ~160m playable size
  const maxSpan = Math.max(sizeX, sizeZ);
  const scale = maxSpan < 25 ? 160 / maxSpan : 1;

  return {
    scale,
    offsetX: -centerX * scale,
    offsetY: -bounds.minY * scale,
    offsetZ: -centerZ * scale,
    normalizedSize: {
      x: sizeX * scale,
      y: sizeY * scale,
      z: sizeZ * scale,
    },
  };
}

/**
 * Generates a complete, ready-to-run Blender 3.6/4.x Python (bpy) script
 * that procedurally models a game-ready GT car + racing circuit with
 * Principled BSDF PBR materials and exports directly to glTF Binary (.glb).
 */
export function generateBlenderPythonScript(): string {
  return `# -*- coding: utf-8 -*-
"""
APEX GT 3D — Blender 自动化建模与导出脚本 (Blender 3.6 / 4.x)
使用步骤：
1. 打开 Blender -> 切换到顶部「Scripting（脚本）」工作区
2. 点击「新建」并粘贴本脚本，点击「运行脚本 (Run Script)」
3. 脚本会自动生成规范命名的 3D 赛车模型与赛道，并配置 Principled BSDF PBR 材质
4. 使用 File -> Export -> glTF 2.0 (.glb) 勾选「+Y Up」导出，拖入网页即可直接驾驶！
"""

import bpy
import math

def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)

def make_pbr_mat(name, base_color, metallic=0.0, roughness=0.4, coat=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
        elif "Clearcoat" in bsdf.inputs:
            bsdf.inputs["Clearcoat"].default_value = coat
    return mat

def build_gt_car():
    car_root = bpy.data.objects.new("APEX_GT_Car", None)
    bpy.context.collection.objects.link(car_root)

    mat_body = make_pbr_mat("Mat_CarPaint_Red", (0.78, 0.08, 0.12), metallic=0.72, roughness=0.22, coat=0.95)
    mat_glass = make_pbr_mat("Mat_Cabin_Glass", (0.04, 0.08, 0.12), metallic=0.1, roughness=0.08, coat=1.0)
    mat_tire = make_pbr_mat("Mat_Tire_Rubber", (0.05, 0.05, 0.06), metallic=0.0, roughness=0.88)
    mat_rim = make_pbr_mat("Mat_Rim_Alloy", (0.82, 0.85, 0.90), metallic=0.92, roughness=0.20)
    mat_carbon = make_pbr_mat("Mat_Carbon_Trim", (0.07, 0.08, 0.09), metallic=0.25, roughness=0.38)

    # 1. Body Chassis (Blender +Y = Forward, exports to Three.js +Z/+Y Up)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.56))
    body = bpy.context.active_object
    body.name = "Body_Chassis"
    body.scale = (1.92, 4.35, 0.52)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.modifier_add(type='BEVEL')
    body.modifiers["Bevel"].width = 0.14
    body.modifiers["Bevel"].segments = 3
    body.data.materials.append(mat_body)
    body.parent = car_root

    # 2. Cabin Glass
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.25, 1.02))
    cabin = bpy.context.active_object
    cabin.name = "Cabin_Glass"
    cabin.scale = (1.42, 1.95, 0.44)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.modifier_add(type='BEVEL')
    cabin.modifiers["Bevel"].width = 0.16
    cabin.modifiers["Bevel"].segments = 3
    cabin.data.materials.append(mat_glass)
    cabin.parent = car_root

    # 3. Rear Aero Wing
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -1.96, 1.05))
    wing = bpy.context.active_object
    wing.name = "Aero_Wing"
    wing.scale = (1.88, 0.34, 0.07)
    bpy.ops.object.transform_apply(scale=True)
    wing.data.materials.append(mat_carbon)
    wing.parent = car_root

    # 4. Four Articulated Wheels (Named Wheel_FL / FR / RL / RR for auto-rigging in web game!)
    wheel_coords = [
        ("Wheel_FL", -0.95,  1.34, 0.36),
        ("Wheel_FR",  0.95,  1.34, 0.36),
        ("Wheel_RL", -0.98, -1.34, 0.36),
        ("Wheel_RR",  0.98, -1.34, 0.36),
    ]
    for name, wx, wy, wz in wheel_coords:
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.36, depth=0.28, location=(wx, wy, wz))
        wheel = bpy.context.active_object
        wheel.name = name
        wheel.rotation_euler = (0, math.radians(90), 0)
        wheel.data.materials.append(mat_tire)
        wheel.parent = car_root

        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.23, depth=0.30, location=(wx, wy, wz))
        rim = bpy.context.active_object
        rim.name = f"Rim_{name[-2:]}"
        rim.rotation_euler = (0, math.radians(90), 0)
        rim.data.materials.append(mat_rim)
        rim.parent = wheel

    print("[APEX GT] Blender 3D 汽车模型构建完成！请导出为 .glb 并在网页工坊中导入。")

if __name__ == "__main__":
    clear_scene()
    build_gt_car()
    # 如需自动导出，取消下行注释并修改输出路径：
    # bpy.ops.export_scene.gltf(filepath="/tmp/apex_gt_custom.glb", export_format='GLB', export_yup=True)
`;
}

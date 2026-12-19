"""
Headless Blender 5.3 Procedural Bake Script for:
1) Valkyrie Carrier Mega Boss (2-frame top-down RGBA sprite sheet, 512x256)
2) Aegis Behemoth Mega Boss (2-frame top-down RGBA sprite sheet, 512x256)
3) Enhanced contrast pass for Light Mode GUI frames & Primary button so bevels pop crisply
"""

import bpy
import bmesh
import math
import os

GUI_DIR = r"c:\Bastion Idle\public\assets\gui"
RAW_DIR = r"c:\Bastion Idle\assets\raw"
os.makedirs(GUI_DIR, exist_ok=True)
os.makedirs(RAW_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_best_engine():
    prop = bpy.types.RenderSettings.bl_rna.properties["engine"]
    available = [i.identifier for i in prop.enum_items]
    for c in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        if c in available:
            return c
    return available[0]


def setup_scene(res_x, res_y, ortho_scale=3.2, exposure=-0.35):
    clear_scene()
    scene = bpy.context.scene
    engine = get_best_engine()
    scene.render.engine = engine
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    if engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 32
    elif engine == "CYCLES":
        scene.cycles.samples = 32

    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = exposure

    world = bpy.data.worlds.new("BossWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.28, 0.34, 0.42, 1.0)
        bg.inputs[1].default_value = 0.55

    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_obj = bpy.data.objects.new("OrthoCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, 0.0, 6.0)
    scene.camera = cam_obj

    def add_light(name, loc, rot_deg, energy, size, color):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    add_light("Key", (-3.0, 2.8, 5.2), (-25, -28, 0), 320, 3.0, (1.0, 0.97, 0.92))
    add_light("Fill", (3.2, -2.5, 4.2), (24, 28, 0), 140, 3.2, (0.72, 0.86, 1.0))
    add_light("Rim", (0.0, -3.5, 2.8), (45, 0, 0), 160, 4.0, (1.0, 0.68, 0.45))


def make_mat(name, col, metallic=0.78, roughness=0.32, em=None, em_str=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*col, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if em is not None and em_str > 0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*em, 1.0)
        bsdf.inputs["Emission Strength"].default_value = em_str
    return mat


def add_poly_extrude(name, pts, depth, z=0.0, bevel=0.025, mat=None):
    mesh = bpy.data.meshes.new(name + "_M")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (0, 0, z)
    bm = bmesh.new()
    vb = [bm.verts.new((x, y, -depth * 0.5)) for x, y in pts]
    vt = [bm.verts.new((x, y, depth * 0.5)) for x, y in pts]
    bm.faces.new(list(reversed(vb)))
    bm.faces.new(vt)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([vb[i], vb[j], vt[j], vt[i]])
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if bevel > 0:
        m = obj.modifiers.new("Bevel", "BEVEL")
        m.width = bevel
        m.segments = 2
    for p in mesh.polygons:
        p.use_smooth = True
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_box(name, sx, sy, sz, loc, rot_z=0.0, bevel=0.015, mat=None):
    mesh = bpy.data.meshes.new(name + "_M")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = (0, 0, math.radians(rot_z))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if bevel > 0:
        m = obj.modifiers.new("Bevel", "BEVEL")
        m.width = bevel
        m.segments = 2
    for p in mesh.polygons:
        p.use_smooth = True
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_cyl(name, r1, r2, depth, segs, loc, mat=None, rot_z=0.0):
    mesh = bpy.data.meshes.new(name + "_M")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = (0, 0, math.radians(rot_z))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    if mat:
        obj.data.materials.append(mat)
    return obj


def bake_valkyrie_frame(path, active_frame=False):
    """Valkyrie Carrier Mega Boss facing DOWN (-Y in Blender ortho top view)."""
    setup_scene(256, 256, ortho_scale=3.1, exposure=-0.15)
    mat_outline = make_mat("Outline", (0.04, 0.05, 0.08), metallic=0.2, roughness=0.8)
    mat_hull = make_mat("ValkHull", (0.20, 0.18, 0.28), metallic=0.78, roughness=0.30)
    mat_crimson = make_mat("ValkCrim", (0.68, 0.10, 0.16), metallic=0.58, roughness=0.28)
    mat_steel = make_mat("ValkSteel", (0.48, 0.52, 0.60), metallic=0.86, roughness=0.25)
    em_str = 5.0 if active_frame else 2.2
    mat_bay = make_mat("ValkBay", (1.0, 0.55, 0.08), metallic=0.2, roughness=0.2, em=(1.0, 0.52, 0.06), em_str=em_str)
    mat_core = make_mat("ValkCore", (0.95, 0.22, 0.32), metallic=0.2, roughness=0.15, em=(1.0, 0.20, 0.30), em_str=em_str * 1.1)

    # Dark crisp silhouette backing (cel-outline effect)
    wing_outline = [
        (0.0, -1.24), (0.36, -0.78), (1.36, -0.18), (1.32, 0.42),
        (0.70, 0.88), (0.42, 1.12), (-0.42, 1.12), (-0.70, 0.88),
        (-1.32, 0.42), (-1.36, -0.18), (-0.36, -0.78),
    ]
    add_poly_extrude("Silhouette", wing_outline, 0.06, z=-0.10, bevel=0.0, mat=mat_outline)

    # Main swept carrier wings
    wings = [
        (0.0, -1.14), (0.32, -0.72), (1.28, -0.14), (1.24, 0.36),
        (0.64, 0.82), (0.36, 1.02), (-0.36, 1.02), (-0.64, 0.82),
        (-1.24, 0.36), (-1.28, -0.14), (-0.32, -0.72),
    ]
    add_poly_extrude("MainWings", wings, 0.18, z=0.0, bevel=0.03, mat=mat_hull)

    # Crimson armored wing stripes & central spine
    for s in (-1, 1):
        add_box(f"CrimWing_{s}", 0.52, 0.42, 0.14, (s * 0.78, 0.12, 0.12), rot_z=s * -18, bevel=0.02, mat=mat_crimson)
        add_box(f"BayFrame_{s}", 0.34, 0.66, 0.16, (s * 0.48, -0.04, 0.14), bevel=0.02, mat=mat_steel)
        # Glowing drone launch bays
        add_box(f"BayGlow_{s}", 0.20, 0.48, 0.10, (s * 0.48, -0.06, 0.21), bevel=0.01, mat=mat_bay)
        # Rear thruster flares
        flare_len = 0.34 if active_frame else 0.18
        add_box(f"Thruster_{s}", 0.22, flare_len, 0.10, (s * 0.24, 1.04 + flare_len * 0.35, 0.04), bevel=0.02, mat=mat_bay)

    # Central command fuselage & bridge
    fuse = [(0.0, -1.06), (0.28, -0.45), (0.26, 0.86), (-0.26, 0.86), (-0.28, -0.45)]
    add_poly_extrude("Fuselage", fuse, 0.26, z=0.16, bevel=0.03, mat=mat_steel)
    add_cyl("BridgeRing", 0.24, 0.20, 0.18, 8, (0, 0.10, 0.30), mat=mat_crimson)
    add_cyl("ReactorEye", 0.13, 0.13, 0.10, 12, (0, 0.10, 0.40), mat=mat_core)

    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def bake_aegis_frame(path, active_frame=False):
    """Aegis Behemoth Mega Boss facing DOWN (-Y in Blender ortho top view)."""
    setup_scene(256, 256, ortho_scale=3.1, exposure=-0.15)
    mat_outline = make_mat("Outline", (0.04, 0.05, 0.08), metallic=0.2, roughness=0.8)
    mat_obs = make_mat("Obsidian", (0.14, 0.17, 0.22), metallic=0.84, roughness=0.28)
    mat_gold = make_mat("GoldArmor", (0.85, 0.62, 0.16), metallic=0.86, roughness=0.24)
    mat_steel = make_mat("SteelPlate", (0.38, 0.44, 0.52), metallic=0.82, roughness=0.30)
    em_str = 5.5 if active_frame else 2.2
    mat_cyan = make_mat("ShieldCyan", (0.10, 0.86, 1.0), metallic=0.2, roughness=0.15, em=(0.12, 0.90, 1.0), em_str=em_str)

    # Heavy octagonal silhouette backing
    add_cyl("HexSilhouette", 1.24, 1.24, 0.06, 8, (0, 0, -0.10), mat=mat_outline, rot_z=22.5)
    # Main heavy armored octagonal chassis
    add_cyl("MainChassis", 1.15, 1.08, 0.24, 8, (0, 0, 0.02), mat=mat_obs, rot_z=22.5)

    # Heavy armored treads left & right
    for s in (-1, 1):
        add_box(f"Tread_{s}", 0.32, 1.84, 0.22, (s * 0.98, 0.0, 0.02), bevel=0.03, mat=mat_steel)
        add_box(f"RamProw_{s}", 0.30, 0.52, 0.18, (s * 0.46, -0.96, 0.08), rot_z=s * 18, bevel=0.02, mat=mat_gold)

    # 6 radial golden armor ribs & cyan shield emitter nodes
    for i in range(6):
        ang = math.radians(i * 60 + 30)
        x = math.cos(ang) * 0.78
        y = math.sin(ang) * 0.78
        add_box(f"Rib_{i}", 0.22, 0.42, 0.16, (x * 0.72, y * 0.72, 0.16), rot_z=math.degrees(ang) + 90, bevel=0.015, mat=mat_gold)
        add_cyl(f"Node_{i}", 0.15, 0.12, 0.18, 6, (x, y, 0.20), mat=mat_cyan)

    # Upper octagonal turret core + glowing plasma shield ring
    add_cyl("CoreArmor", 0.58, 0.52, 0.22, 8, (0, 0.0, 0.22), mat=mat_steel, rot_z=22.5)
    add_cyl("CoreGold", 0.42, 0.38, 0.18, 8, (0, 0.0, 0.30), mat=mat_gold, rot_z=22.5)
    add_cyl("CoreEmitter", 0.24, 0.24, 0.12, 12, (0, 0.0, 0.38), mat=mat_cyan)

    # Twin forward heavy siege barrels pointing DOWN (-Y)
    for s in (-1, 1):
        add_box(f"Barrel_{s}", 0.14, 0.68, 0.14, (s * 0.22, -0.82, 0.24), bevel=0.02, mat=mat_steel)

    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def rebake_light_gui_contrast():
    """Refines Light Mode panels & primary button so metallic bevels have richer tactile contrast."""
    def bake_plate(filename, res_x, res_y, corner_cut, inset, rivets):
        aspect = res_x / res_y
        setup_scene(res_x, res_y, ortho_scale=2.02, exposure=-0.55)
        w = 1.94
        h = w / aspect
        hw, hh = w * 0.5, h * 0.5

        def rect_pts(W, H, c):
            a, b = W * 0.5, H * 0.5
            return [(-a+c,-b),(a-c,-b),(a,-b+c),(a,b-c),(a-c,b),(-a+c,b),(-a,b-c),(-a,-b+c)]

        outer = make_mat("SteelLightOuter", (0.48, 0.56, 0.66), metallic=0.76, roughness=0.30)
        inner = make_mat("SteelLightInner", (0.86, 0.90, 0.95), metallic=0.14, roughness=0.48)
        trim = make_mat("CyanTrim", (0.04, 0.58, 0.88), metallic=0.35, roughness=0.20, em=(0.06, 0.72, 0.98), em_str=1.8)
        rivet = make_mat("RivetM", (0.30, 0.36, 0.44), metallic=0.9, roughness=0.22)

        add_poly_extrude("Outer", rect_pts(w, h, corner_cut), 0.15, z=0.0, bevel=0.03, mat=outer)
        add_poly_extrude("Inner", rect_pts(w - inset * 2, h - inset * 2, corner_cut * 0.7), 0.13, z=0.022, bevel=0.015, mat=inner)
        add_box("TopTrim", w * 0.40, 0.032, 0.03, (0, hh - 0.048, 0.08), bevel=0.005, mat=trim)
        add_box("BotTrim", w * 0.28, 0.022, 0.025, (0, -hh + 0.048, 0.08), bevel=0.004, mat=trim)
        if rivets:
            for sx in (-1, 1):
                for sy in (-1, 1):
                    add_cyl(f"R_{sx}_{sy}", 0.028, 0.020, 0.03, 12, (sx * (hw - 0.085), sy * (hh - 0.085), 0.088), mat=rivet)
        bpy.context.scene.render.filepath = os.path.join(GUI_DIR, filename)
        bpy.ops.render.render(write_still=True)

    bake_plate("panel_frame_light.png", 256, 256, 0.14, 0.13, True)
    bake_plate("card_frame_light.png", 256, 192, 0.11, 0.10, False)

    # Deeper cobalt primary button so white text pops crisply
    for pressed, fname in ((False, "btn_primary_normal.png"), (True, "btn_primary_pressed.png")):
        aspect = 256 / 96
        setup_scene(256, 96, ortho_scale=2.04, exposure=-0.55)
        w = 1.94
        h = w / aspect
        def rect_pts(W, H, c):
            a, b = W * 0.5, H * 0.5
            return [(-a+c,-b),(a-c,-b),(a,-b+c),(a,b-c),(a-c,b),(-a+c,b),(-a,b-c),(-a,-b+c)]
        rim = make_mat("Rim", (0.10, 0.44, 0.76), metallic=0.80, roughness=0.25)
        body = make_mat("Body", (0.04, 0.34, 0.68) if not pressed else (0.03, 0.24, 0.50), metallic=0.42, roughness=0.28)
        glow = make_mat("Glow", (0.20, 0.85, 1.0), metallic=0.2, roughness=0.2, em=(0.22, 0.88, 1.0), em_str=2.2 if not pressed else 1.0)
        add_poly_extrude("H", rect_pts(w, h, 0.12), 0.12, z=0.0, bevel=0.024, mat=rim)
        cap_z = 0.055 if not pressed else 0.012
        add_poly_extrude("C", rect_pts(w - 0.12, h - 0.11, 0.08), 0.10, z=cap_z, bevel=0.022 if not pressed else 0.01, mat=body)
        add_box("G", w * 0.52, 0.026, 0.024, (0, h * 0.5 - 0.085, cap_z + 0.052), bevel=0.005, mat=glow)
        bpy.context.scene.render.filepath = os.path.join(GUI_DIR, fname)
        bpy.ops.render.render(write_still=True)


def main():
    bake_valkyrie_frame(os.path.join(RAW_DIR, "blender_valkyrie_f0.png"), active_frame=False)
    bake_valkyrie_frame(os.path.join(RAW_DIR, "blender_valkyrie_f1.png"), active_frame=True)
    bake_aegis_frame(os.path.join(RAW_DIR, "blender_aegis_f0.png"), active_frame=False)
    bake_aegis_frame(os.path.join(RAW_DIR, "blender_aegis_f1.png"), active_frame=True)
    rebake_light_gui_contrast()
    print("BLENDER BOSSES + LIGHT GUI CONTRAST BAKE COMPLETE!")


if __name__ == "__main__":
    main()

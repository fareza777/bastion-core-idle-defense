"""
Deterministic Headless Blender 5.3 Bake Script for Bastion Core: Idle Defense
Renders 16 crisp orthographic PBR-baked 9-slice GUI frames, beveled buttons,
segmented meters, tabs, and hex badges with transparent backgrounds.
"""

import bpy
import bmesh
import math
import os
from mathutils import Vector

OUT_DIR = r"c:\Bastion Idle\public\assets\gui"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_best_render_engine():
    prop = bpy.types.RenderSettings.bl_rna.properties["engine"]
    available = [item.identifier for item in prop.enum_items]
    for candidate in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        if candidate in available:
            return candidate
    return available[0]


def setup_scene(res_x, res_y, ortho_scale=2.2):
    clear_scene()
    scene = bpy.context.scene
    engine = get_best_render_engine()
    scene.render.engine = engine
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"

    if engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 32
    elif engine == "CYCLES":
        scene.cycles.samples = 32
        scene.cycles.use_denoising = True

    # View transform for crisp UI colors
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    # World subtle bright studio ambient
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.35, 0.40, 0.48, 1.0)
        bg.inputs[1].default_value = 0.7

    # Orthographic camera looking straight down -Z
    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_obj = bpy.data.objects.new("OrthoCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, 0.0, 5.0)
    cam_obj.rotation_euler = (0.0, 0.0, 0.0)
    scene.camera = cam_obj

    # 3-Point Crisp Studio Lighting (top-left key, bottom-right cool fill, top rim)
    def add_area_light(name, loc, rot_deg, energy, size, color):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        scene.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        return lobj

    add_area_light("KeyLight", (-2.6, 2.4, 4.2), (-25, -28, 0), 340, 2.8, (1.0, 0.99, 0.96))
    add_area_light("FillLight", (2.8, -2.2, 3.6), (26, 28, 0), 150, 3.2, (0.78, 0.88, 1.0))
    add_area_light("TopSheen", (0.0, 1.4, 4.5), (-14, 0, 0), 130, 3.8, (0.95, 0.98, 1.0))

    return scene


def make_pbr_material(name, base_color, metallic=0.75, roughness=0.30, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.25
        bsdf.inputs["Coat Roughness"].default_value = 0.15
    if emission is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emission, 1.0)
    return mat


def create_chamfered_plate(name, w, h, thickness, corner_cut, bevel_w=0.025, loc=(0, 0, 0), mat=None):
    """Creates a clean octagonal/chamfered tactical metal plate extruded along Z."""
    hw, hh = w * 0.5, h * 0.5
    c = min(corner_cut, hw * 0.45, hh * 0.45)

    pts = [
        (-hw + c, -hh),
        (hw - c, -hh),
        (hw, -hh + c),
        (hw, hh - c),
        (hw - c, hh),
        (-hw + c, hh),
        (-hw, hh - c),
        (-hw, -hh + c),
    ]

    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc

    bm = bmesh.new()
    verts_bot = [bm.verts.new((x, y, -thickness * 0.5)) for x, y in pts]
    verts_top = [bm.verts.new((x, y, thickness * 0.5)) for x, y in pts]
    bm.faces.new(list(reversed(verts_bot)))
    bm.faces.new(verts_top)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([verts_bot[i], verts_bot[j], verts_top[j], verts_top[i]])
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    if bevel_w > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel_w
        mod.segments = 3
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(28)

    for poly in mesh.polygons:
        poly.use_smooth = True

    if mat:
        obj.data.materials.append(mat)
    return obj


def create_box(name, sx, sy, sz, loc=(0, 0, 0), bevel_w=0.012, mat=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    if bevel_w > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel_w
        mod.segments = 2
    for poly in mesh.polygons:
        poly.use_smooth = True
    if mat:
        obj.data.materials.append(mat)
    return obj


def create_rivet(name, radius, loc, mat):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=16,
        radius1=radius,
        radius2=radius * 0.72,
        depth=radius * 0.65,
    )
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj.data.materials.append(mat)
    return obj


def render_to(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f"Rendered: {path}")


def bake_panel_frame(filename, res_x, res_y, is_dark, corner_cut=0.14, inner_inset=0.13, has_rivets=True):
    aspect = res_x / res_y
    ortho = 2.02
    setup_scene(res_x, res_y, ortho_scale=ortho)
    w = 1.94
    h = w / aspect

    if is_dark:
        outer_mat = make_pbr_material("DarkOuter", (0.11, 0.14, 0.19), metallic=0.84, roughness=0.30)
        inner_mat = make_pbr_material("DarkInner", (0.06, 0.08, 0.12), metallic=0.45, roughness=0.52)
        trim_mat = make_pbr_material("CyanTrim", (0.10, 0.78, 0.96), metallic=0.3, roughness=0.2, emission=(0.12, 0.82, 1.0), emission_strength=2.6)
        rivet_mat = make_pbr_material("RivetDark", (0.28, 0.34, 0.42), metallic=0.92, roughness=0.22)
    else:
        outer_mat = make_pbr_material("LightOuter", (0.76, 0.81, 0.87), metallic=0.62, roughness=0.28)
        inner_mat = make_pbr_material("LightInner", (0.93, 0.95, 0.98), metallic=0.18, roughness=0.42)
        trim_mat = make_pbr_material("CyanTrimL", (0.04, 0.56, 0.82), metallic=0.4, roughness=0.2, emission=(0.06, 0.68, 0.96), emission_strength=1.8)
        rivet_mat = make_pbr_material("RivetLight", (0.48, 0.55, 0.64), metallic=0.88, roughness=0.24)

    # Outer heavy metallic chamfered frame
    create_chamfered_plate("OuterFrame", w, h, 0.14, corner_cut, bevel_w=0.028, loc=(0, 0, 0.0), mat=outer_mat)
    # Recessed inner well plate
    create_chamfered_plate("InnerWell", w - inner_inset * 2, h - inner_inset * 2, 0.12, corner_cut * 0.7, bevel_w=0.014, loc=(0, 0, 0.025), mat=inner_mat)
    # Accent light strips top & bottom edge
    strip_w = w * 0.38
    create_box("TopTrim", strip_w, 0.028, 0.03, loc=(0, h * 0.5 - 0.048, 0.075), bevel_w=0.005, mat=trim_mat)
    create_box("BotTrim", strip_w * 0.72, 0.020, 0.025, loc=(0, -h * 0.5 + 0.048, 0.075), bevel_w=0.004, mat=trim_mat)

    if has_rivets:
        rx = w * 0.5 - 0.09
        ry = h * 0.5 - 0.09
        for sx in (-1, 1):
            for sy in (-1, 1):
                create_rivet(f"Rivet_{sx}_{sy}", 0.026, (sx * rx, sy * ry, 0.082), rivet_mat)

    render_to(filename)


def bake_button(filename, res_x, res_y, palette, pressed=False):
    aspect = res_x / res_y
    setup_scene(res_x, res_y, ortho_scale=2.04)
    w = 1.94
    h = w / aspect

    if palette == "primary":
        body_col = (0.06, 0.42, 0.78) if not pressed else (0.04, 0.30, 0.58)
        rim_col = (0.14, 0.66, 0.96)
        glow_col = (0.15, 0.84, 1.0)
        glow_str = 2.4 if not pressed else 1.2
    elif palette == "accent":
        body_col = (0.88, 0.52, 0.06) if not pressed else (0.68, 0.38, 0.04)
        rim_col = (0.98, 0.72, 0.18)
        glow_col = (1.0, 0.80, 0.25)
        glow_str = 2.5 if not pressed else 1.3
    else:  # disabled
        body_col = (0.48, 0.52, 0.57)
        rim_col = (0.58, 0.62, 0.67)
        glow_col = (0.55, 0.59, 0.64)
        glow_str = 0.0

    rim_mat = make_pbr_material("BtnRim", rim_col, metallic=0.80, roughness=0.25)
    body_mat = make_pbr_material("BtnBody", body_col, metallic=0.52, roughness=0.26 if not pressed else 0.42)
    glow_mat = make_pbr_material("BtnGlow", glow_col, metallic=0.2, roughness=0.2, emission=glow_col, emission_strength=glow_str)

    # Outer metallic socket housing
    create_chamfered_plate("BtnHousing", w, h, 0.12, 0.12, bevel_w=0.024, loc=(0, 0, 0.0), mat=rim_mat)
    # Center tactile cap (elevated when normal, recessed when pressed)
    cap_z = 0.055 if not pressed else 0.012
    create_chamfered_plate("BtnCap", w - 0.12, h - 0.11, 0.10, 0.08, bevel_w=0.022 if not pressed else 0.012, loc=(0, 0, cap_z), mat=body_mat)
    # Top edge indicator glow strip
    if glow_str > 0:
        create_box("BtnTopGlow", w * 0.52, 0.026, 0.024, loc=(0, h * 0.5 - 0.085, cap_z + 0.052), bevel_w=0.005, mat=glow_mat)

    render_to(filename)


def bake_tab(filename, res_x, res_y, active=True):
    aspect = res_x / res_y
    setup_scene(res_x, res_y, ortho_scale=2.04)
    w = 1.94
    h = w / aspect

    if active:
        mat_base = make_pbr_material("TabActBase", (0.10, 0.48, 0.80), metallic=0.65, roughness=0.26)
        mat_glow = make_pbr_material("TabActGlow", (0.20, 0.90, 1.0), metallic=0.2, roughness=0.15, emission=(0.20, 0.90, 1.0), emission_strength=3.4)
        create_chamfered_plate("TabBody", w, h, 0.14, 0.14, bevel_w=0.026, loc=(0, 0, 0.02), mat=mat_base)
        create_box("TabBar", w * 0.70, 0.048, 0.036, loc=(0, h * 0.5 - 0.075, 0.095), bevel_w=0.008, mat=mat_glow)
    else:
        mat_base = make_pbr_material("TabInactBase", (0.58, 0.64, 0.72), metallic=0.62, roughness=0.36)
        mat_well = make_pbr_material("TabInactWell", (0.72, 0.77, 0.84), metallic=0.35, roughness=0.42)
        create_chamfered_plate("TabBody", w, h, 0.10, 0.14, bevel_w=0.020, loc=(0, 0, 0.0), mat=mat_base)
        create_chamfered_plate("TabWell", w - 0.12, h - 0.12, 0.08, 0.09, bevel_w=0.012, loc=(0, 0, 0.02), mat=mat_well)

    render_to(filename)


def bake_bar_bezel(filename, res_x, res_y):
    aspect = res_x / res_y
    setup_scene(res_x, res_y, ortho_scale=2.02)
    w = 1.96
    h = w / aspect
    metal = make_pbr_material("BarMetal", (0.32, 0.38, 0.46), metallic=0.86, roughness=0.26)
    slot = make_pbr_material("BarSlot", (0.07, 0.10, 0.14), metallic=0.3, roughness=0.55)
    create_chamfered_plate("BarOuter", w, h, 0.08, 0.06, bevel_w=0.014, loc=(0, 0, 0.0), mat=metal)
    create_chamfered_plate("BarInner", w - 0.09, h - 0.09, 0.07, 0.04, bevel_w=0.008, loc=(0, 0, 0.018), mat=slot)
    render_to(filename)


def bake_bar_fill(filename, res_x, res_y, base_col, emissive_col):
    aspect = res_x / res_y
    setup_scene(res_x, res_y, ortho_scale=2.00)
    w = 1.96
    h = w / aspect
    seg_count = 16
    seg_w = (w - 0.06) / seg_count
    mat_fill = make_pbr_material("FillMat", base_col, metallic=0.25, roughness=0.20, emission=emissive_col, emission_strength=2.2)
    for i in range(seg_count):
        x = -w * 0.5 + 0.03 + (i + 0.5) * seg_w
        create_box(f"Seg_{i}", seg_w * 0.84, h * 0.86, 0.05, loc=(x, 0, 0), bevel_w=0.008, mat=mat_fill)
    render_to(filename)


def bake_hex_badge(filename, size=128):
    setup_scene(size, size, ortho_scale=2.15)
    outer_mat = make_pbr_material("HexOuter", (0.18, 0.24, 0.34), metallic=0.88, roughness=0.24)
    inner_mat = make_pbr_material("HexInner", (0.06, 0.44, 0.78), metallic=0.55, roughness=0.26)
    rim_mat = make_pbr_material("HexRim", (0.96, 0.70, 0.14), metallic=0.85, roughness=0.22, emission=(1.0, 0.72, 0.16), emission_strength=1.4)

    def make_hex(name, radius, depth, z, mat, bevel_w=0.03):
        mesh = bpy.data.meshes.new(name + "_M")
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = (0, 0, z)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=radius, radius2=radius * 0.94, depth=depth)
        bm.normal_update()
        bm.to_mesh(mesh)
        bm.free()
        obj.rotation_euler = (0, 0, math.radians(30))
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel_w
        mod.segments = 3
        for p in mesh.polygons:
            p.use_smooth = True
        obj.data.materials.append(mat)
        return obj

    make_hex("HexOuterObj", 0.96, 0.16, 0.0, outer_mat, 0.032)
    make_hex("HexRimObj", 0.84, 0.15, 0.04, rim_mat, 0.022)
    make_hex("HexCoreObj", 0.72, 0.14, 0.08, inner_mat, 0.018)
    render_to(filename)


def main():
    bake_panel_frame("panel_frame_light.png", 256, 256, is_dark=False, corner_cut=0.14, inner_inset=0.13, has_rivets=True)
    bake_panel_frame("panel_frame_dark.png", 256, 256, is_dark=True, corner_cut=0.14, inner_inset=0.13, has_rivets=True)
    bake_panel_frame("card_frame_light.png", 256, 192, is_dark=False, corner_cut=0.11, inner_inset=0.10, has_rivets=False)
    bake_panel_frame("card_frame_dark.png", 256, 192, is_dark=True, corner_cut=0.11, inner_inset=0.10, has_rivets=False)

    bake_button("btn_primary_normal.png", 256, 96, "primary", pressed=False)
    bake_button("btn_primary_pressed.png", 256, 96, "primary", pressed=True)
    bake_button("btn_primary_disabled.png", 256, 96, "disabled", pressed=False)
    bake_button("btn_accent_normal.png", 256, 96, "accent", pressed=False)
    bake_button("btn_accent_pressed.png", 256, 96, "accent", pressed=True)

    bake_tab("tab_active.png", 192, 84, active=True)
    bake_tab("tab_inactive.png", 192, 84, active=False)

    bake_bar_bezel("bar_bezel.png", 256, 48)
    bake_bar_fill("bar_fill_hp.png", 256, 32, (0.08, 0.78, 0.36), (0.14, 0.94, 0.45))
    bake_bar_fill("bar_fill_shield.png", 256, 32, (0.08, 0.68, 0.95), (0.18, 0.88, 1.0))
    bake_bar_fill("bar_fill_wave.png", 256, 32, (0.95, 0.56, 0.08), (1.0, 0.72, 0.16))

    bake_hex_badge("badge_hex.png", 128)
    print("ALL 16 BLENDER GUI ASSETS BAKED SUCCESSFULLY!")


if __name__ == "__main__":
    main()

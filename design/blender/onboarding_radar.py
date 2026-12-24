import bpy
import math
import sys
from pathlib import Path
from mathutils import Vector

out = Path(sys.argv[sys.argv.index("--out") + 1]) if "--out" in sys.argv else Path(__file__).resolve().parent
out.mkdir(parents=True, exist_ok=True)
preview = "--preview" in sys.argv
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 12 if preview or "--animation" in sys.argv else 28
scene.cycles.use_denoising = True
scene.render.resolution_x = 480 if preview else 720
scene.render.resolution_y = 480 if preview else 720
scene.render.resolution_percentage = 100
scene.render.fps = 30
scene.frame_start, scene.frame_end = 1, 75
scene.view_settings.view_transform = "Standard"
scene.render.film_transparent = False

def linear(s):
    return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4

def color(hex_string):
    return tuple(linear(int(hex_string[i:i+2], 16) / 255) for i in (0, 2, 4)) + (1.0,)

world = bpy.data.worlds.new("Radar petroleum")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = color("063E44")
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
scene.world = world

def material(name, hex_string, metallic=0.0, roughness=0.35):
    m = bpy.data.materials.new(name)
    m.diffuse_color = color(hex_string)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = color(hex_string)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    return m

shell = material("Teal enamel", "056961", 0.25, 0.25)
jade = material("Jade ceramic", "21B796", 0.08, 0.28)
porcelain = material("Porcelain", "D9F2EA", 0.05, 0.3)
mint = material("Mint enamel", "76F6C5", 0.04, 0.28)
midnight = material("Petroleum", "052F35", 0.22, 0.3)

def finish(obj, name, mat, bevel=0.0):
    obj.name = name
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new("Rounded edges", "BEVEL")
        mod.width = bevel
        mod.segments = 4
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj

def cylinder(name, radius, depth, z, mat, bevel=0.04):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=radius, depth=depth, location=(0, 0, z))
    return finish(bpy.context.object, name, mat, bevel)

def torus(name, radius, tube, z, mat):
    bpy.ops.mesh.primitive_torus_add(major_segments=96, minor_segments=16, major_radius=radius, minor_radius=tube, location=(0, 0, z))
    return finish(bpy.context.object, name, mat)

def sphere(name, location, radius, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=radius, location=location)
    return finish(bpy.context.object, name, mat)

def rounded_box(name, location, dimensions, mat, bevel=0.05):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, name, mat, bevel)

cylinder("Radar body", 1.86, 0.32, 0.0, midnight, 0.12)
cylinder("Inset face", 1.70, 0.13, 0.20, shell, 0.06)
torus("Outer lip", 1.70, 0.065, 0.28, jade)
torus("Outer orbit", 1.29, 0.025, 0.29, porcelain)
torus("Inner orbit", 0.84, 0.022, 0.29, jade)
torus("Centre orbit", 0.40, 0.020, 0.29, jade)
for i in range(12):
    a = i * math.tau / 12
    tick = rounded_box("Tick %02d" % i, (1.52 * math.cos(a), 1.52 * math.sin(a), 0.30), (0.16, 0.036, 0.025), porcelain, 0.012)
    tick.rotation_euler.z = a

sweep = bpy.data.objects.new("Sweep", None)
scene.collection.objects.link(sweep)
arm = rounded_box("Sweep arm", (0.68, 0, 0.38), (1.32, 0.10, 0.08), mint, 0.04)
arm.parent = sweep
tip = sphere("Sweep tip", (1.35, 0, 0.40), 0.12, mint)
tip.parent = sweep
sphere("Pivot", (0, 0, 0.40), 0.17, mint)
sphere("Ping 1", (-0.78, 0.76, 0.40), 0.11, porcelain)
sphere("Ping 2", (0.45, -1.04, 0.40), 0.08, jade)
driver = sweep.driver_add("rotation_euler", 2)
driver.driver.expression = "(frame - 1) * 6.283185307179586 / 75"

sphere("Mint satellite", (-2.08, 0.85, 0.72), 0.22, mint)
sphere("Porcelain satellite", (1.95, 0.88, 0.65), 0.14, porcelain)
sphere("Jade satellite", (-1.80, -1.22, 0.48), 0.12, jade)

def aim(obj, point):
    obj.rotation_euler = (Vector(point) - obj.location).to_track_quat("-Z", "Y").to_euler()

bpy.ops.object.camera_add(location=(4.2, -6.5, 8.0))
camera = bpy.context.object
camera.name = "Camera"
camera.data.type = "ORTHO"
camera.data.ortho_scale = 5.8
aim(camera, (0, 0, 0.18))
scene.camera = camera

def area(name, location, energy, size, tint):
    bpy.ops.object.light_add(type="AREA", location=location)
    light = bpy.context.object
    light.name = name
    light.data.energy = energy
    light.data.shape = "DISK"
    light.data.size = size
    light.data.color = tint
    aim(light, (0, 0, 0))

area("Soft key", (-3.5, -3.0, 7.0), 670, 5.0, (1.0, 0.98, 0.95))
area("Cool fill", (4.0, 1.0, 5.0), 420, 4.0, (0.68, 0.94, 1.0))
area("Rim", (0.0, 4.0, 5.0), 540, 3.0, (0.77, 1.0, 0.9))
scene.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=str(out / "onboarding_radar.blend"))
if "--animation" in sys.argv:
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = "VIDEO"
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.audio_codec = "NONE"
    scene.render.filepath = str(out / "onboarding_radar.mp4")
    bpy.ops.render.render(animation=True)
else:
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = str(out / "onboarding_radar_preview.png")
    bpy.ops.render.render(write_still=True)

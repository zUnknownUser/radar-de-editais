"""Run with blender -b --factory-startup -P design/blender/account_tour.py
Add -- --preview --out /tmp/tour to render smaller proofs outside the apps.
"""
import argparse
import math
import shutil
import sys
from pathlib import Path

import bpy
from mathutils import Vector

options = argparse.ArgumentParser()
options.add_argument("--preview", action="store_true")
options.add_argument("--out", type=Path)
args = options.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
root = Path(__file__).resolve().parents[2]
output = args.out or (root / "RadarDeEditais")
android = root / "android/app/src/main/res/drawable-nodpi"
if args.preview and not args.out:
    options.error("Use --out with --preview to keep proofs out of the app bundles")
output.mkdir(parents=True, exist_ok=True)

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 8 if args.preview else 36
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1100, 900
scene.render.resolution_percentage = 50 if args.preview else 100
scene.view_settings.view_transform = "Standard"
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.035, .22, .20, 1)


def material(name, rgb, roughness=.3, metallic=.05):
    surface = bpy.data.materials.new(name)
    surface.use_nodes = True
    bsdf = surface.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = tuple((n / 255) ** 2.2 for n in bytes.fromhex(rgb)) + (1,)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return surface


paper = material("Porcelain", "F5FAF7", .38)
shadow = material("Paper edge", "95CCC3")
seafoam = material("Sea glass", "38A994", .28, .14)
teal = material("Teal", "017569", .23, .12)
ink = material("Petroleum", "063E44", .24, .18)
mint = material("Mint", "77F2C1", .26)
jade = material("Pale jade", "C7FFE9", .28)
white = material("Highlight", "FFFFFF", .18)
ice = material("Ice", "A7EADE", .2, .23)


def group(location, angles):
    obj = bpy.data.objects.new("Tilt", None)
    scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = tuple(map(math.radians, angles))
    return obj


def finish(obj, parent, surface, bevel=0):
    obj.parent = parent
    obj.data.materials.append(surface)
    for face in obj.data.polygons:
        face.use_smooth = True
    if bevel:
        edge = obj.modifiers.new("Rolled edge", "BEVEL")
        edge.width = bevel
        edge.segments = 6
        edge.harden_normals = True
        obj.modifiers.new("Normals", "WEIGHTED_NORMAL")
    return obj


def slab(parent, surface, center, profile, depth, bevel):
    n = len(profile)
    vertices = [(x, y, z) for z in (-depth / 2, depth / 2) for x, y in profile]
    faces = [tuple(reversed(range(n))), tuple(range(n, n * 2))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    mesh = bpy.data.meshes.new("Profile")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(surface.name, mesh)
    scene.collection.objects.link(obj)
    obj.location = center
    return finish(obj, parent, surface, bevel)


def rect(parent, surface, center, width, height, depth, radius=.1):
    r = min(radius, width / 2 - .001, height / 2 - .001)
    profile = []
    for quadrant, (sx, sy) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        for i in range(13):
            angle = (quadrant + i / 12) * math.pi / 2
            profile.append(((width / 2 - r) * sx + r * math.cos(angle),
                            (height / 2 - r) * sy + r * math.sin(angle)))
    return slab(parent, surface, center, profile, depth, min(depth * .48, r * .85))


def ball(parent, surface, center, radius):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, segments=48, ring_count=24, location=center)
    return finish(bpy.context.object, parent, surface)


def disc(parent, surface, center, radius, depth, edge=.06):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=radius, depth=depth, location=center)
    return finish(bpy.context.object, parent, surface, edge)


def stroke(parent, surface, coords, radius):
    curve = bpy.data.curves.new("Stroke", "CURVE")
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 6
    line = curve.splines.new('POLY')
    line.points.add(len(coords) - 1)
    for point, xyz in zip(line.points, coords):
        point.co = (*xyz, 1)
        ball(parent, surface, xyz, radius)
    obj = bpy.data.objects.new("Stroke", curve)
    obj.parent = parent
    scene.collection.objects.link(obj)
    obj.data.materials.append(surface)


def sparkle(x, y, size, surface=mint):
    profile = [(size * math.cos(a * math.pi / 32) ** 3, size * math.sin(a * math.pi / 32) ** 3)
               for a in range(64)]
    slab(None, surface, (x, y, .25), profile, .09, .025).rotation_euler.z = -.14


def search():
    sheet = group((-.32, .04, 0), (10, -20, 11))
    rect(sheet, seafoam, (-.09, .08, -.22), 2.78, 3.53, .26, .32)
    rect(sheet, paper, (0, 0, 0), 2.78, 3.53, .24, .32)
    rect(sheet, teal, (-.43, 1.18, .16), 1.25, .25, .09, .12)
    rect(sheet, mint, (.84, 1.18, .16), .4, .25, .09, .12)
    for idx, width in enumerate([2.05, 1.68, 1.94, 1.24, 1.62]):
        rect(sheet, shadow, (-1.04 + width / 2, .59 - idx * .43, .15), width, .145, .07)
    glass = group((.58, .06, .99), (10, -19, 39))
    disc(glass, ink, (0, -1.15, 0), .174, .8).rotation_euler.x = math.pi / 2
    disc(glass, mint, (0, -1.75, 0), .257, 1.23, .125).rotation_euler.x = math.pi / 2
    disc(glass, jade, (0, -1.26, 0), .265, .13).rotation_euler.x = math.pi / 2
    for depth, diameter, radius, surface in [(-.16, .9, .19, ink), (.05, .9, .2, teal),
                                              (.19, .78, .055, seafoam)]:
        bpy.ops.mesh.primitive_torus_add(major_radius=diameter, minor_radius=radius,
                                        major_segments=96, minor_segments=40, location=(0, 0, depth))
        finish(bpy.context.object, glass, surface)
    disc(glass, ice, (0, 0, .04), .77, .15)
    for y, w in [(.032, 1.06), (-.32, .75)]:
        rect(glass, ink, (0, y, .16), w, .136, .08).rotation_euler.z = -.49
    stroke(glass, white, [(math.cos(a / 20) * .55, math.sin(a / 20) * .55, .17)
                          for a in range(21, 38)], .045)
    sparkle(1.79, 1.39, .37)
    sparkle(-2.04, -.92, .23, white)
    ball(None, mint, (-1.66, -1.52, .08), .166)
    ball(None, seafoam, (2.17, .78, .36), .12)


def save():
    folder = group((-.06, -.29, 0), (9, 21, -10))
    rect(folder, ink, (0, -.03, -.4), 3.74, 2.6, .24, .31)
    rect(folder, ink, (-1.046, 1.1, -.4), 1.58, 1.04, .212, .28)
    rect(folder, shadow, (.12, .62, -.14), 3.01, 2.57, .18, .26).rotation_euler.z = -.102
    note = group((-.08, .55, .08), (0, 0, 11))
    note.parent = folder
    rect(note, paper, (0, 0, 0), 2.92, 2.65, .18, .23)
    rect(note, teal, (-.47, .91, .109), 1.34, .18, .05)
    rect(note, shadow, (0, .52, .11), 2.28, .125, .05)
    rect(folder, seafoam, (0, -.25, .41), 3.84, 2.39, .39, .34)
    rect(folder, teal, (-.95, -.68, .62), 1.05, .19, .09)
    rect(folder, shadow, (-1.15, -.27, .62), .66, .19, .09)
    mark = group((.81, .33, .89), (-6, 8, -4))
    mark.parent = folder
    slab(mark, mint, (0, 0, 0), [(-.595, -1.11), (0, -.7), (.595, -1.11), (.595, .98),
                                  (-.595, .98)], .32, .114)
    rect(mark, jade, (0, .61, .165), .61, .11, .045)
    sparkle(-1.95, 1.39, .33, white)
    sparkle(2.11, -.65, .35)
    ball(None, mint, (-2.23, .76, .12), .14)
    ball(None, shadow, (1.89, 1.38, -.5), .195)


def study():
    board = group((-.16, .02, 0), (10, -19, 10))
    rect(board, teal, (0, -.07, 0), 2.98, 3.68, .4, .38)
    rect(board, paper, (0, -.09, .25), 2.62, 3.26, .18, .25)
    disc(board, seafoam, (0, 1.67, .38), .42, .23)
    disc(board, ink, (0, 1.72, .493), .15, .05, .022)
    rect(board, mint, (0, 1.36, .49), 1.55, .55, .26, .17)
    for i in range(3):
        y = .60 - i * .79
        rect(board, teal if i < 2 else shadow, (-.785, y, .37), .49, .5, .1, .15)
        if i < 2:
            stroke(board, white, [(-.894, y, .446), (-.818, y - .075, .446), (-.67, y + .08, .446)], .04)
        rect(board, seafoam, (.28, y + .115, .36), 1.28, .152, .08)
        rect(board, shadow, (.106, y - .14, .36), .932, .114, .06)
    seal = group((1.15, -.91, 1), (9, 16, -6))
    disc(seal, mint, (0, 0, 0), .943, .425, .128)
    stroke(seal, ink, [(-.415, 0, .277), (-.121, -.292, .277), (.434, .294, .277)], .115)
    sparkle(-1.97, -.73, .33, white)
    sparkle(1.82, 1.31, .384)
    ball(None, mint, (-1.64, -1.42, .66), .168)
    ball(None, seafoam, (2.13, .58, 0), .14)


for illustration in (search, save, study):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.object.camera_add(location=(0, 0, 12))
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 5.86
    for location, energy, size, tint in [
        ((-3, 5, 6), 558, 5, (1, .95, .94)),
        ((5, 2, 2), 332, 4, (.73, .97, 1)),
        ((-4, -1, -2), 475, 3, (.55, .96, .89)),
        ((-2, -3, 5), 147, 3, (.73, .95, .96)),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.data.energy = energy
        light.data.size = size
        light.data.color = tint
        light.rotation_euler = (-Vector(location)).to_track_quat("-Z", "Y").to_euler()
    illustration()
    dest = output / ("tour_" + illustration.__name__ + ".png")
    scene.render.filepath = str(dest)
    bpy.ops.render.render(write_still=True)
    if not args.out:
        shutil.copyfile(dest, android / dest.name)

"""Bake the light of both Bubble Bathroom sizes and render its reflection panorama.

blender -b --factory-startup --python-exit-code 1 --python scripts/blender/bathroom_light.py

Run after bathroom.py. Reads the exported furniture and its placements from the game, then writes
floor-light-*, walls-light-* (one atlas: north, west and east wall), bathroom_1k.hdr and
mirror.webp, the room as the game camera sees it in a vanity mirror.
"""
import bpy
import json
import subprocess
import numpy as np
from math import pi
from mathutils import Matrix
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
out = repo / 'public/textures/bathroom'
WALL, SIDE_END, WALL_TOP, TILE_TOP = 28, 490, 252, 138

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('METAL', 'OPTIX', 'CUDA', 'HIP'):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        for device in prefs.devices:
            device.use = True
        scene.cycles.device = 'GPU'
        break
    except TypeError:
        continue
world = scene.world = bpy.data.worlds.new('World')
world.use_nodes = True
sky = world.node_tree.nodes['Background'].inputs

bpy.ops.import_scene.gltf(filepath=str(repo / 'public/models/bathroom/interior.glb'))
models = {o.name: o.data for o in scene.objects if o.type == 'MESH'}
for o in list(scene.objects):
    bpy.data.objects.remove(o)

# name: (roughness, metalness, alpha)
GLOSS = {'Porcelain': (.09, 0, 1), 'Brass': (.24, 1, 1), 'Chrome': (.1, 1, 1), 'Slab': (.16, 0, 1), 'Gloss': (.12, 0, 1),
         'Pane': (.05, 0, .1), 'Water': (.04, 0, 1), 'Bubble': (.04, 0, .1), 'Mirror': (.03, 1, 1), 'Mosaic': (.15, 0, 1)}
for mat in bpy.data.materials:
    name = mat.name.split('.')[0]
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    links.new(bsdf.outputs[0], nodes.new('ShaderNodeOutputMaterial').inputs[0])
    roughness, metal, alpha = GLOSS.get(name, (.75, 0, 1))
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Alpha'].default_value = alpha
    dye = nodes.new('ShaderNodeVertexColor')
    links.new(dye.outputs['Color'], bsdf.inputs['Base Color'])
    if name == 'Water':
        links.remove(bsdf.inputs['Base Color'].links[0])
        bsdf.inputs['Base Color'].default_value = (.4, .64, .64, 1)
    if name == 'Glow':
        links.new(dye.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 9


def paint(name, color, roughness=.8, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    if emission:
        bsdf.inputs['Emission Color'].default_value = (*color, 1)
        bsdf.inputs['Emission Strength'].default_value = emission
    return mat


def wear(mat, file, scale):
    """Multiply a texture into a material. `scale` is repeats per UV unit."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    socket = bsdf.inputs['Base Color']
    image, place, mix = (nodes.new('ShaderNode' + k) for k in ('TexImage', 'Mapping', 'Mix'))
    image.image = bpy.data.images.load(str(file))
    place.inputs['Scale'].default_value = (*scale, 1)
    mix.data_type, mix.blend_type, mix.inputs['Factor'].default_value = 'RGBA', 'MULTIPLY', 1
    a, b = [i for i in mix.inputs if i.type == 'RGBA'][:2]
    if socket.links:
        links.new(socket.links[0].from_socket, a)
    else:
        a.default_value = socket.default_value
    links.new(nodes.new('ShaderNodeTexCoord').outputs['UV'], place.inputs['Vector'])
    links.new(place.outputs['Vector'], image.inputs['Vector'])
    links.new(image.outputs['Color'], b)
    links.new(next(o for o in mix.outputs if o.type == 'RGBA'), socket)
    return mat


def rgb(hexcode):
    c = [int(hexcode[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]


def sheet(name, quads, mat):
    """Quads as [(corner, along, up, uv box)] in game space. UV runs with along and up."""
    verts, faces, uvs = [], [], []
    for o, a, b, (u0, v0, u1, v1) in quads:
        at = len(verts)
        for s, t in ((0, 0), (1, 0), (1, 1), (0, 1)):
            x, y, z = (o[i] + a[i] * s + b[i] * t for i in range(3))
            verts.append((x, -z, y))
            uvs.append((u0 + (u1 - u0) * s, v0 + (v1 - v0) * t))
        faces.append(tuple(range(at, at + 4)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name='UVMap')
    layer.data.foreach_set('uv', [c for uv in uvs for c in uv])
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def furnish(room):
    for group in room['furniture']:
        for item in group['items']:
            obj = bpy.data.objects.new(item['name'], models[item['name']])
            obj.matrix_world = Matrix.Translation((item['x'], -item['z'], item['y'])) @ Matrix.Rotation(item['turn'], 4, 'Z')
            scene.collection.objects.link(obj)
            if item['name'] in ('TubBubbles', 'ShowerGlass'):
                obj.hide_render = True


def window_lights(room, power, color):
    """Soft panels just inside the casements, facing into the room."""
    win = room['windows']
    for x in win['centers']:
        lamp = bpy.data.lights.new('window', 'AREA')
        lamp.shape, lamp.size, lamp.size_y = 'RECTANGLE', win['width'] - 20, win['height'] - 14
        lamp.energy, lamp.color = power, color
        obj = bpy.data.objects.new('window', lamp)
        obj.location = (x, -(WALL + 16), win['y'])
        obj.rotation_euler = (pi / 2 - .35, 0, 0)
        obj.visible_camera = False
        scene.collection.objects.link(obj)


def blur(image, passes):
    for _ in range(passes):
        p = np.pad(image, 1, 'edge')
        image = (p[1:-1, 1:-1] * 4 + (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) * 2
                 + p[:-2, :-2] + p[:-2, 2:] + p[2:, :-2] + p[2:, 2:]) / 16
    return image


def bake(obj, width, height, samples=768):
    image = bpy.data.images.new('bake', width, height, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    nodes = obj.data.materials[0].node_tree.nodes
    node = nodes.new('ShaderNodeTexImage')
    node.image = image
    nodes.active = node
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    scene.cycles.samples = samples
    scene.render.bake.margin = 4
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    nodes.remove(node)
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(height, width, 4)[..., :3] @ np.array((.3, .6, .1))


def save(name, light):
    """Rows run bottom to top, as Blender and WebGL store them."""
    h, w = light.shape
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(light, 0, 1)[..., None]
    image = bpy.data.images.new(name, w, h)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(rgba.ravel())
    image.filepath_raw = str(out / (name + '.webp'))
    image.file_format = 'WEBP'
    image.save(quality=86)
    print(name, 'mean %.3f' % light.mean(), (out / (name + '.webp')).stat().st_size)


def clear():
    for o in list(scene.objects):
        bpy.data.objects.remove(o)


def shell(room, tile, plaster, floor):
    """Wall atlas rows, from the top of the image: north, west, east. Sides run back to front."""
    w, h, span = room['width'], room['height'], SIDE_END - WALL
    ground = sheet('floor', [((0, 0, h), (w, 0, 0), (0, 0, -h), (0, 0, 1, 1))], floor)
    cut = TILE_TOP / WALL_TOP
    walls = sheet('walls', [q for y0, y1, t0, t1 in ((0, TILE_TOP, 0, cut), (TILE_TOP, WALL_TOP, cut, 1)) for q in (
        ((0, y0, WALL), (w, 0, 0), (0, y1 - y0, 0), (0, (2 + t0) / 3, 1, (2 + t1) / 3)),
        ((WALL, y0, SIDE_END), (0, 0, -span), (0, y1 - y0, 0), (1, (1 + t0) / 3, 0, (1 + t1) / 3)),
        ((w - WALL, y0, WALL), (0, 0, span), (0, y1 - y0, 0), (0, t0 / 3, 1, t1 / 3)))], tile)
    walls.data.materials.append(plaster)
    for i, poly in enumerate(walls.data.polygons):
        poly.material_index = i // 3
    return ground, walls


rooms = json.loads(subprocess.run(['node', str(repo / 'scripts/bathroom-layout.mjs')], cwd=repo, check=True,
                                  capture_output=True, text=True).stdout)

# Skylight from the open cutaway plus the casements. The game multiplies its ambient light by this.
sky['Color'].default_value, sky['Strength'].default_value = (1, 1, 1, 1), 1
for room in rooms:
    clear()
    grey = paint('grey', (.62, .62, .62))
    ground, walls = shell(room, grey, grey, grey)
    furnish(room)
    window_lights(room, 9e5, (1, 1, 1))
    light = bake(ground, 1024, round(1024 * room['height'] / room['width'] / 4) * 4)
    open_floor = np.percentile(light[light > 0], 72)
    save('floor-light-' + room['size'], blur(light / open_floor, 2) * .95)
    light = bake(walls, 1024, 384)
    rows = [blur(r, 1) for r in np.split(light, 3)]
    lit = np.percentile(light[light > 0], 80)
    save('walls-light-' + room['size'], np.concatenate(rows) / lit * .95)

# The panorama closes the small room with a coffered ceiling and a bright hall to the south.
clear()
room = rooms[0]
w, h = room['width'], room['height']
ground, walls = shell(room, paint('tile', (.17, .33, .3), .15), paint('plaster', (.78, .66, .5)), wear(paint('marble', (.86, .84, .8), .18), out / 'floor-color.webp', (w / 500, h / 500)))
for m in room['mats']:
    sheet('mat', [((m['x'] - m['w'] / 2, 1.5, m['y'] + m['h'] / 2), (m['w'], 0, 0), (0, 0, -m['h']), (0, 0, 1, 1))],
          paint('mat', [1.7 * c for c in rgb(m['dye'])]))
for mat in bpy.data.materials:
    if mat.name.split('.')[0] == 'Slab':
        wear(mat, out / 'slab-color.webp', (.5, .5))
furnish(room)
cream = paint('ceiling', (.86, .8, .7))
top = WALL_TOP + 26
sheet('ceiling', [((-300, top, -200), (w + 600, 0, 0), (0, 0, h + 800), (0, 0, 1, 1))], cream)
sheet('hall', [((-300, 0, h + 420), (w + 600, 0, 0), (0, top, 0), (0, 0, 1, 1)),
               ((-300, 0, SIDE_END), (0, 0, h), (0, top, 0), (0, 0, 1, 1)),
               ((w + 300, 0, SIDE_END), (0, 0, h), (0, top, 0), (0, 0, 1, 1)),
               ((-300, -1, h), (w + 600, 0, 0), (0, 0, 460), (0, 0, 1, 1))], paint('hall', (.72, .56, .4)))
for z in np.arange(60, h + 360, 170):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(w / 2, -z, top - 9), scale=(w + 600, 16, 18))
    bpy.context.active_object.data.materials.append(cream)
# Lanterns in the ceiling, tall casements behind the bath and the hall windows opposite.
day = paint('day', (.92, .97, 1), emission=5)
gold = paint('gold', (1, .78, .5), emission=9)
for x in (w * .27, w * .73):
    sheet('lantern', [((x - 120, top - 1, 250), (240, 0, 0), (0, 0, 330), (0, 0, 1, 1))], day)
for x in room['windows']['centers']:
    for dx in (-98, 3):
        for y, tall in ((99, 58), (162, 58)):
            sheet('pane', [((x + dx, y, WALL + 1.5), (95, 0, 0), (0, tall, 0), (0, 0, 1, 1))], gold)
for x in (w * .12, w * .42, w * .72):
    sheet('hall window', [((x, 60, h + 416), (180, 0, 0), (0, 165, 0), (0, 0, 1, 1))], day)
window_lights(room, 1.1e6, (1, .8, .56))
sky['Strength'].default_value = .15

cam = bpy.data.cameras.new('pano')
cam.type, cam.panorama_type = 'PANO', 'EQUIRECTANGULAR'
cam.clip_end = 5000
eye = bpy.data.objects.new('pano', cam)
eye.location, eye.rotation_euler = (w * .5, -h * .5, 92), (pi / 2, 0, -pi / 2)
scene.collection.objects.link(eye)
scene.camera = eye
scene.render.resolution_x, scene.render.resolution_y = 1024, 512
scene.render.resolution_percentage = 100
scene.cycles.samples, scene.cycles.use_denoising = 700, True
scene.cycles.max_bounces = 10
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'HDR'
scene.render.filepath = str(out / 'bathroom_1k.hdr')
bpy.ops.render.render(write_still=True)
image = bpy.data.images.load(scene.render.filepath)
pixels = np.empty(1024 * 512 * 4, np.float32)
image.pixels.foreach_get(pixels)
pixels = pixels.reshape(512, 1024, 4)[..., :3]
area = np.sin((np.arange(512) + .5) / 512 * pi)[:, None, None]
mean = (pixels * area).sum((0, 1)) / (area.sum() * 1024)
# Sunset light on plaster is amber, yet an eye indoors adapts to most of it.
pixels *= (mean.mean() / mean) ** .6
rgba = np.ones((512, 1024, 4), np.float32)
rgba[..., :3] = pixels
balanced = bpy.data.images.new('panorama', 1024, 512, float_buffer=True)
balanced.colorspace_settings.name = image.colorspace_settings.name
balanced.pixels.foreach_set(rgba.ravel())
balanced.filepath_raw, balanced.file_format = scene.render.filepath, 'HDR'
balanced.save()
print('panorama mean', mean.round(3), 'max', pixels.max(), Path(scene.render.filepath).stat().st_size)

# What the game camera sees in a vanity mirror: look back into the room from its mirror image,
# through a frame the size of the pane. Medium and Low use this as is. High traces over it.
# Both mirrors hang over a basin, so one picture serves the pair.
hung = next(i for g in room['furniture'] for i in g['items'] if i['name'] == 'VanityMirror')
pane = hung['x'], hung['y'] - 1.02, WALL + 3.2
for o in scene.objects:
    if o.name.split('.')[0] in ('VanityMirror', 'Globe', 'ceiling', 'Cube', 'lantern', 'window'):
        o.hide_render = True
sky['Color'].default_value, sky['Strength'].default_value = (.97, .98, 1, 1), .92
game = w / 2, 1616, 2023
depth = game[2] - pane[2]
cam.type, cam.sensor_fit = 'PERSP', 'HORIZONTAL'
cam.lens, cam.sensor_width = 100 * depth / 130.02, 100
cam.shift_x, cam.shift_y = -(pane[0] - game[0]) / 130.02, (pane[1] - game[1]) / 130.02
cam.clip_start, cam.clip_end = depth + 1, depth + 2500
eye.location, eye.rotation_euler = (game[0], -(pane[2] - depth), game[1]), (pi / 2, 0, pi)
scene.render.resolution_x, scene.render.resolution_y = 512, 535
scene.cycles.samples = 400
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.filepath = str(Path(bpy.app.tempdir) / 'mirror.png')
bpy.ops.render.render(write_still=True)
image = bpy.data.images.load(scene.render.filepath)
pixels = np.empty(512 * 535 * 4, np.float32)
image.pixels.foreach_get(pixels)
mirror = bpy.data.images.new('mirror', 512, 535)
mirror.pixels.foreach_set(pixels.reshape(535, 512, 4)[:, ::-1].ravel())
mirror.filepath_raw, mirror.file_format = str(out / 'mirror.webp'), 'WEBP'
mirror.save(quality=86)
print('mirror', (out / 'mirror.webp').stat().st_size)

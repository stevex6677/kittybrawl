"""Model the Bubble Bathroom furniture and bake its contact occlusion.

blender -b --factory-startup --python-exit-code 1 --python scripts/blender/bathroom.py

Coordinates are centimetres with Y up and +Z towards the camera, like the game. Every asset
is one node, split by surface finish. COLOR_0 holds the dye multiplied by Cycles occlusion.
Run bathroom_light.py afterwards to refresh the room light maps and the panorama.
"""
import bpy
import bmesh
import json
import random
import struct
import numpy as np
from math import sin, cos, atan2, pi, tau, exp, hypot, radians, ceil, copysign
from mathutils import Vector, Euler, Matrix
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
out = repo / 'public/models/bathroom'
out.mkdir(parents=True, exist_ok=True)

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

TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

# The game gives each finish its textures and gloss by name, see bathroomPhoto.ts.
FINISHES = ('Porcelain', 'Enamel', 'Brass', 'Chrome', 'Slab', 'Walnut', 'Teak', 'Terry', 'Linen', 'Weave',
            'Foliage', 'Matte', 'Gloss', 'Glow', 'Pane', 'Water', 'Foam', 'Bubble', 'Mirror', 'Voile', 'Mosaic')
CLEAR = ('Pane', 'Water', 'Bubble', 'Glow', 'Voile', 'Mirror')
finishes = {}
for name in FINISHES:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    # Leaves and gathered sheer cloth are single surfaces. Everything else is closed.
    mat.use_backface_culling = name not in ('Foliage', 'Voile')
    finishes[name] = mat
SLOTS = list(finishes)

parts = []
assets = {}


def rgb(hexcode):
    c = [int(hexcode[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]


def bake_in(bm, color, finish, shade=None, crease=38):
    """Store a game-space bmesh as a part. `shade` maps a point to a dye multiplier."""
    mesh = bpy.data.meshes.new('part')
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.transform(TO_BLENDER)
    mesh.materials.append(finishes[finish])
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.set_sharp_from_angle(angle=radians(crease))
    dye = rgb(color) if isinstance(color, str) else color
    tint = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for loop in mesh.loops:
        k = 1
        if shade:
            p = mesh.vertices[loop.vertex_index].co
            k = shade(Vector((p.x, p.z, -p.y)))
        if isinstance(k, (tuple, list)):
            c = [a * b for a, b in zip(dye, k)]
        else:
            c = [a * k for a in dye]
        tint.data[loop.index].color = (*c, 1)
    obj = bpy.data.objects.new('part', mesh)
    scene.collection.objects.link(obj)
    parts.append(obj)
    return obj


def box_uv(bm, grain=None, seed=None):
    """Project each face along its main axis. U follows the grain. One UV unit is 100 cm."""
    layer = bm.loops.layers.uv.verify()
    jitter = random.Random(seed if seed is not None else len(parts) * 7 + 3)
    du, dv = jitter.random(), jitter.random()
    bm.normal_update()
    for face in bm.faces:
        n = [abs(c) for c in face.normal]
        axis = n.index(max(n))
        a, b = [i for i in range(3) if i != axis]
        if grain is not None and b == grain:
            a, b = b, a
        for loop in face.loops:
            p = loop.vert.co
            loop[layer].uv = (p[a] / 100 + du, p[b] / 100 + dv)


def place(bm, center, rot):
    bm.transform(Matrix.Translation(Vector(center)) @ Euler(rot).to_matrix().to_4x4())


def box(center, size, color, finish='Enamel', bevel=.6, seg=2, rot=(0, 0, 0), grain='long',
        pitch=13, shade=None):
    """Bevelled box. Long faces are subdivided so vertex occlusion stays close to contacts."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bevel = min(bevel, min(size) * .48)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, profile=.5,
                        affect='EDGES', clamp_overlap=True)
    for axis in range(3):
        span = size[axis] - bevel * 2
        count = ceil(span / pitch)
        normal = Vector([float(i == axis) for i in range(3)])
        for k in range(1, count):
            at = normal * (span * (k / count - .5))
            bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                                   plane_co=at, plane_no=normal)
    axis = size.index(max(size)) if grain == 'long' else grain
    box_uv(bm, axis)
    place(bm, center, rot)
    return bake_in(bm, color, finish, shade)


def grid(nx, ny, point, color, finish, size=(100, 100), thick=0, shade=None, closed=False,
         crease=80):
    """Surface from point(u, v). `thick` turns a sheet into cloth with a real hem."""
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    rows = [[bm.verts.new(point(i / nx, j / ny)) for i in range(nx if closed else nx + 1)]
            for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            k = (i + 1) % nx if closed else i + 1
            quad = (rows[j][i], rows[j][k], rows[j + 1][k], rows[j + 1][i])
            if len(set(quad)) < 4:
                continue
            face = bm.faces.new(quad)
            for loop, (a, b) in zip(face.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[layer].uv = (a / nx * size[0] / 100, b / ny * size[1] / 100)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0005)
    if thick:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=thick)
    if finish not in ('Foliage', 'Voile'):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bake_in(bm, color, finish, shade, crease)


def lathe(origin, profile, color, finish='Porcelain', n=32, rot=(0, 0, 0), flute=0, depth=0,
          squash=1, shade=None, crease=40):
    """profile is [(height, radius)] from bottom to top."""
    m = Matrix.Translation(Vector(origin)) @ Euler(rot).to_matrix().to_4x4()
    length = [0]
    for a, b in zip(profile, profile[1:]):
        length.append(length[-1] + hypot(b[0] - a[0], b[1] - a[1]))
    radius = max(r for _, r in profile)

    def point(u, v):
        h, r = profile[round(v * (len(profile) - 1))]
        if flute:
            r += depth * cos(u * tau * flute) * min(1, r / radius * 1.6)
        return m @ Vector((r * cos(u * tau), h, r * sin(u * tau) * squash))
    return grid(n, len(profile) - 1, point, color, finish, (radius * tau, length[-1]),
                shade=shade, closed=True, crease=crease)


def smooth_path(points, steps=6):
    """Catmull-Rom through the control points."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    path = []
    for i in range(1, len(p) - 2):
        for k in range(steps):
            t = k / steps
            a, b, c, d = p[i - 1:i + 3]
            path.append(.5 * (b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t
                              + (b * 3 - a - c * 3 + d) * t ** 3))
    return path + [p[-2]]


def tube(points, radius, color, finish='Brass', sides=10, steps=0, caps=True, shade=None):
    path = smooth_path(points, steps) if steps else [Vector(p) for p in points]
    loop = (path[0] - path[-1]).length < 1e-4
    frames, normal = [], Vector((.13, 1, .07)).normalized()
    for i, p in enumerate(path):
        before = path[i - 1] if i else (path[-2] if loop else path[0])
        after = path[i + 1] if i < len(path) - 1 else (path[1] if loop else path[-1])
        t = (after - before).normalized()
        if abs(t.dot(normal)) > .95:
            normal = Vector((1, 0, 0)) if abs(t.x) < .8 else Vector((0, 0, 1))
        side = t.cross(normal).normalized()
        normal = side.cross(t).normalized()
        frames.append((p, normal, side, t))
    size = (lambda v: radius(v)) if callable(radius) else (lambda v: radius)
    rings = [(p, a, b, size(i / (len(frames) - 1))) for i, (p, a, b, _) in enumerate(frames)]
    if caps and not loop:
        # Two extra rings round each end off instead of leaving an open pipe.
        for at, sign in ((0, -1), (-1, 1)):
            p, a, b, t = frames[at]
            r = rings[at][3]
            cap = [(p + t * sign * r * .5, a, b, r * .82), (p + t * sign * r * .72, a, b, 0)]
            rings = cap[::-1] + rings if sign < 0 else rings + cap
    length = sum((b[0] - a[0]).length for a, b in zip(rings, rings[1:]))

    def point(u, v):
        p, a, b, r = rings[round(v * (len(rings) - 1))]
        return p + (a * cos(u * tau) + b * sin(u * tau)) * r
    r = size(.5)
    return grid(sides, len(rings) - 1, point, color, finish, (max(3, r * tau), length), shade=shade,
                closed=True, crease=60)


def ring(center, r, color, finish='Brass', thick=.5, n=40, axis='y', sides=8):
    c = Vector(center)
    turn = {'y': lambda a: (r * cos(a), 0, r * sin(a)), 'z': lambda a: (r * cos(a), r * sin(a), 0),
            'x': lambda a: (0, r * cos(a), r * sin(a))}[axis]
    return tube([c + Vector(turn(tau * i / n)) for i in range(n + 1)], thick, color, finish, sides)


def ball(center, size, color, finish='Porcelain', rot=(0, 0, 0), seg=20, shade=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2 + 2), radius=.5, calc_uvs=True)
    bmesh.ops.rotate(bm, matrix=Euler((pi / 2, 0, 0)).to_matrix(), verts=bm.verts)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    box_uv(bm)
    place(bm, center, rot)
    return bake_in(bm, color, finish, shade, 80)


def round_rect(a, b, r, t):
    """Point at arc-length fraction t on a rounded rectangle with half extents a, b."""
    r = min(r, a - .01, b - .01)
    sides = [2 * (b - r), pi * r / 2, 2 * (a - r), pi * r / 2] * 2
    total = sum(sides)
    s = (t % 1) * total
    corners = [(a - r, b - r, 0), (-(a - r), b - r, pi / 2), (-(a - r), -(b - r), pi), (a - r, -(b - r), 1.5 * pi)]
    starts = [(a, -(b - r), 0, 1), (a - r, b, -1, 0), (-a, b - r, 0, -1), (-(a - r), -b, 1, 0)]
    for i, length in enumerate(sides):
        if s <= length or i == 7:
            if i % 2 == 0:
                x, z, dx, dz = starts[i // 2]
                return x + dx * s, z + dz * s
            cx, cz, start = corners[i // 2]
            q = start + s / r
            return cx + r * cos(q), cz + r * sin(q)
        s -= length


def vessel(rings, color, finish, n=96, origin=(0, 0, 0), shade=None, cap=True, crease=40, squeeze=None):
    """Loft rounded rectangles given as (y, half width, half depth, corner radius)."""
    if cap:
        y, a, b, r = rings[-1]
        rings = rings + [(y, a * .5, b * .5, r * .5), (y, .02, .02, .01)]
    o = Vector(origin)

    def point(u, v):
        y, a, b, r = rings[round(v * (len(rings) - 1))]
        x, z = round_rect(a, b, r, u) if a > .03 else (0, 0)
        if squeeze:
            x, z = squeeze(x, z, y)
        return o + Vector((x, y, z))
    return grid(n, len(rings) - 1, point, color, finish, (400, 120), shade=shade, closed=True, crease=crease)


def extrude(outline, depth, color, finish, origin=(0, 0, 0), rot=(0, 0, 0), bevel=.3, shade=None):
    """Extrude an XY outline along +Z."""
    bm = bmesh.new()
    base = [bm.verts.new((x, y, 0)) for x, y in outline]
    face = bm.faces.new(base)
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, vec=(0, 0, depth), verts=[v for v in res['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-5 and len(e.link_faces) == 2
               and e.calc_face_angle(0) > 1]
        bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=2, profile=.5, affect='EDGES')
    box_uv(bm, 0)
    place(bm, origin, rot)
    return bake_in(bm, color, finish, shade)


def plug(obj):
    """Cap the open ends so the part can be used as a boolean cutter."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def cut(target, cutter):
    """Boolean difference, then drop the cutter."""
    mod = target.modifiers.new('cut', 'BOOLEAN')
    mod.object, mod.operation, mod.solver = cutter, 'DIFFERENCE', 'EXACT'
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(target.evaluated_get(graph))
    target.modifiers.clear()
    target.data = mesh
    mesh.materials.clear()
    mesh.materials.append(finishes[SLOTS[0]] if not target.get('finish') else finishes[target['finish']])
    parts.remove(cutter)
    bpy.data.objects.remove(cutter)


# Directions towards the camera across the whole frame, and towards the low northern sun.
EYES = [Vector((x, y, z)).normalized() for x in (-.5, 0, .5) for y, z in ((.5, .87), (.73, .69), (.9, .44))]
SUNS = [Vector((-.44, .38, -.82)), Vector((-.5, .45, -.74)), Vector((-.2, .6, -.77))]


def drop_unseen(mesh):
    """The camera always looks north and the sun always shines from there. Faces turned
    away from every view and towards the sun are never drawn, not even into shadow maps."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    gone = []
    for face in bm.faces:
        n = Vector((face.normal.x, face.normal.z, -face.normal.y))
        if all(n.dot(e) < -.04 for e in EYES) and all(n.dot(q) > .04 for q in SUNS):
            gone.append(face)
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(mesh)
    bm.free()


def emit(name, ground=True, reach=46, strength=.88, samples=160, turns=False):
    """Join the parts, then bake real occlusion into the dye. Clear parts stay unshaded.
    `turns` keeps every face, for assets that the game rotates."""
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    parts.clear()
    obj.name = obj.data.name = name
    mesh = obj.data
    floor = None
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, -.02))
        floor = bpy.context.active_object
    hidden = [o for o in scene.objects if o not in (obj, floor)]
    for other in hidden:
        other.hide_render = True
    ao = mesh.color_attributes.new('Occlusion', 'FLOAT_COLOR', 'CORNER')
    mesh.color_attributes.active_color = ao
    scene.world = scene.world or bpy.data.worlds.new('World')
    scene.world.light_settings.distance = reach
    scene.cycles.samples = samples
    scene.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type='AO')
    ao, dye = mesh.color_attributes['Occlusion'], mesh.color_attributes['Color']
    # Average per vertex so grazing corners and bevel seams cannot flicker.
    light, count = [0] * len(mesh.vertices), [0] * len(mesh.vertices)
    for loop in mesh.loops:
        light[loop.vertex_index] += ao.data[loop.index].color[0]
        count[loop.vertex_index] += 1
    clear = {i for i, m in enumerate(mesh.materials) if m.name in CLEAR}
    for poly in mesh.polygons:
        if poly.material_index in clear:
            continue
        for k in poly.loop_indices:
            i = mesh.loops[k].vertex_index
            mixed = .6 * light[i] / count[i] + .4 * ao.data[k].color[0]
            shade = 1 - strength * (1 - min(1, mixed * 1.12)) ** 1.15
            c = dye.data[k].color
            # Light that reaches a crevice has already bounced, so shadows stay slightly warm.
            dye.data[k].color = (c[0] * shade ** .94, c[1] * shade, c[2] * shade ** 1.05, 1)
    for poly in mesh.polygons:
        if mesh.materials[poly.material_index].name == 'Water' and abs(poly.normal.z) > .7:
            for k in poly.loop_indices:
                p = mesh.vertices[mesh.loops[k].vertex_index].co
                mesh.uv_layers.active.data[k].uv = (p.x / 100, p.y / 100)
        # The pane holds one picture, rendered by bathroom_light.py.
        if mesh.materials[poly.material_index].name == 'Mirror':
            for k in poly.loop_indices:
                p = mesh.vertices[mesh.loops[k].vertex_index].co
                mesh.uv_layers.active.data[k].uv = (p.x / 130.02 + .5, (p.z + 68.95) / 135.86)
    mesh.color_attributes.remove(mesh.color_attributes['Occlusion'])
    mesh.color_attributes.active_color = mesh.color_attributes['Color']
    mesh.color_attributes.render_color_index = 0
    for other in hidden:
        other.hide_render = False
    if floor:
        bpy.data.objects.remove(floor)
    if not turns:
        drop_unseen(mesh)
    obj.hide_render = True
    assets[name] = obj
    print(f'{name}: {len(mesh.polygons)} faces')
    return obj


# ==========================================================================================
# Shared props
# ==========================================================================================
TEAL, SEA, CLAY, OCHRE, CREAM, BONE = '2f6b68', '7fb0a5', 'c0664a', 'd29a45', 'f2e6d0', 'fbf7ee'
BRASS, WOOD, TIMBER, CERAMIC = 'd9a956', 'ffb376', 'f5d3ae', 'faf7f0'


def rolled_towel(center, length, r, color, axis='z', seed=0):
    """A bath towel rolled around itself, with a visible spiral at each end."""
    c = Vector(center)
    turns = 3.2
    phase = random.Random(seed).uniform(0, tau)

    def along(a, rad, t):
        x, y = rad * cos(a), rad * sin(a) * .94
        return c + (Vector((x, y, t)) if axis == 'z' else Vector((t, y, -x)))

    def skin(u, v):
        a = u * tau
        flap = .55 * max(0, cos(a - phase)) ** 12
        end = abs(v - .5) * 2
        return along(a, (r + flap) * (1 - .12 * max(0, end - .86) / .14) + .22 * sin(v * 47 + a * 3) * .3,
                     (v - .5) * length)
    grid(24, 10, skin, color, 'Terry', (r * 6, length), closed=True)
    for side in (1,):
        def coil(u, v):
            a = u * tau * turns + phase
            rad = r * (.07 + .86 * u)
            lift = .9 * sin(v * pi)
            return along(a, rad + (v - .5) * r / turns * .86, side * (length / 2 - .7 + lift))
        grid(48, 3, coil, color, 'Terry', (r * 12, 4),
             shade=lambda p: .86, crease=80)
        lathe(along(0, 0, side * (length / 2 - .9)), [(-.1, r * .95), (.1, r * .95), (.12, 0)], color, 'Terry', 20,
              (pi / 2, 0, 0) if axis == 'z' else (0, 0, pi / 2), shade=lambda p: .45)


def folded_stack(center, size, colors, seed=0):
    """Thick folded towels with a rounded fold facing +Z."""
    w, h, d = size
    rand = random.Random(seed)
    y = center[1]
    for i, color in enumerate(colors):
        turn = rand.uniform(-.04, .04)
        dx, dz = rand.uniform(-1, 1), rand.uniform(-.8, .8)
        for leaf in range(2):
            thick = h / 2
            m = Matrix.Translation(Vector((center[0] + dx, y + thick * (leaf + .5), center[2] + dz))) @ \
                Euler((0, turn, 0)).to_matrix().to_4x4()

            def slab(u, v, m=m, thick=thick, leaf=leaf):
                x = (u - .5) * w
                a = v * tau
                hd, hh = d / 2, thick / 2
                # A stadium cross-section with a plump fold at the front.
                z = copysign(min(1, abs(cos(a)) ** .34), cos(a)) * hd
                yy = copysign(abs(sin(a)) ** .62, sin(a)) * hh
                sag = .35 * sin(u * pi * 3 + leaf) * (1 - abs(z / hd) ** 3)
                soft = 1 - .22 * max(0, (abs(u - .5) * 2 - .93) / .07)
                return m @ Vector((x, yy * soft + sag * .4, z))
            grid(10, 22, slab, color, 'Terry', (w, d * 2 + h))
            for end in (0, 1):
                grid(1, 22, lambda u, v, end=end: m @ Vector(((end - .5) * w,
                     copysign(abs(sin(v * tau)) ** .62, sin(v * tau)) * thick / 2 * .78 * (1 - u * .999),
                     copysign(abs(cos(v * tau)) ** .34, cos(v * tau)) * d / 2 * (1 - u * .999))),
                     color, 'Terry', (4, d * 2))
        y += h
    return y


def draped_towel(x, y, z, width, front, back, color, stripe=None, seed=0, depth=4.4, finish='Terry'):
    """Towel over a horizontal rail at (y, z). `front` and `back` are the hanging lengths."""
    over = pi * depth / 2
    total = front + back + over
    phase = random.Random(seed).uniform(0, 9)

    def hang(u, v):
        s = v * total
        fold = 1.3 * sin(u * 13 + phase) + .7 * sin(u * 29 + phase * 2)
        if s < back:
            drop = back - s
            return Vector((x + (u - .5) * width, y - drop, z - depth / 2 + (fold - 2) * .2 * min(1, drop / 30)))
        if s < back + over:
            a = (s - back) / over * pi
            return Vector((x + (u - .5) * width, y + sin(a) * depth / 2, z - cos(a) * depth / 2))
        drop = s - back - over
        flare = 1 + .035 * drop / front
        return Vector((x + (u - .5) * width * flare, y - drop, z + depth / 2 + (fold + 2.1) * min(1, drop / 22) * .7
                       + drop * .018))
    base = rgb(color)
    band = rgb(stripe or color)

    def dye(p):
        near = p.z > z
        low = y - p.y
        if stripe and near and (front - 15 < low < front - 11.5 or front - 9.5 < low < front - 7.5):
            return [b / max(a, 1e-4) for a, b in zip(base, band)]
        return 1
    grid(26, max(36, int(total / 2.5)), hang, color, finish, (width, total), thick=.8, shade=dye)


def leaf_spray(origin, count, length, lean, palette, width=.36, droop=.6, stem=.5, seed=0, lobes=0):
    """Cupped leaves on arching stems, sorted by the golden angle."""
    o = Vector(origin)
    rand = random.Random(seed)
    for i in range(count):
        a = i * 2.39996 + rand.uniform(-.2, .2)
        t = (i + .5) / count
        out_dir, side = Vector((cos(a), 0, sin(a))), Vector((-sin(a), 0, cos(a)))
        rise = length * (stem + (1 - t) * 1.25) * rand.uniform(.9, 1.1)
        start = o + out_dir * (length * lean * (.35 + t * .65)) + Vector((0, rise, 0))
        tube([o + out_dir * .6, o.lerp(start, .55) - out_dir * length * .07, start], lambda v: length * .022 * (1.3 - v * .5),
             palette[0], 'Foliage', 5, steps=3, caps=False)
        size = length * rand.uniform(.82, 1.08)
        twist = rand.uniform(-.4, .4)

        def blade(u, v):
            s = u * 2 - 1
            w = width * size * sin(pi * min(1, v * .93 + .05)) ** .8
            if lobes:
                w *= 1 - .34 * max(0, cos(v * pi * lobes * 2)) ** 3 * min(1, abs(s) * 1.6)
            arc = v * size
            fall = -droop * size * v ** 2 * (.35 + t * .8)
            cup = (abs(s) ** 1.6) * w * .34
            p = start + out_dir * arc * (.55 + t * .4) + Vector((0, arc * (.55 - t * .5) + fall + cup, 0))
            return p + side * s * w + Vector((0, s * twist * w * .5, 0))

        def vein(p):
            return 1
        colour = palette[i % len(palette)]
        obj = grid(6, 8, blade, colour, 'Foliage', (8, 10))
        tint = obj.data.color_attributes['Color']
        base = rgb(colour)
        for loop in obj.data.loops:
            j, col = divmod(loop.vertex_index, 7)
            s = abs(col / 3 - 1)
            k = (.72 + .34 * j / 8) * (1.35 if col == 3 else 1 - .1 * cos(j * pi) * s)
            tint.data[loop.index].color = (*[c * k for c in base], 1)


GREENS = ['4f7d3c', '3c6a33', '6d9a48', '47733a', '5b8a41']


def fluted_pot(origin, r, h, color, flutes=28, finish='Porcelain'):
    lathe(origin, [(0, r * .7), (.6, r * .74), (h * .25, r * .84), (h * .6, r * .95), (h * .88, r), (h * .9, r * 1.05),
                   (h * .97, r * 1.07), (h, r * 1.04), (h, r * .95), (h * .88, r * .91)], color, finish, flutes * 4 if flutes else 36,
          flute=flutes, depth=r * .018)
    lathe(origin, [(h * .86, r * .93), (h * .9, r * .5), (h * .91, 0)], '4a3222', 'Matte', 20)


def bottle(x, y, z, h, r, color, finish='Gloss', label=BONE, pump=True):
    lathe((x, y, z), [(0, r * .9), (.35, r), (h * .68, r), (h * .78, r * .86), (h * .86, r * .4), (h * .93, r * .38)],
          color, finish, 24)
    grid(12, 1, lambda u, v: Vector((x + (r + .06) * cos((u - .5) * 2.2 + pi / 2), y + h * (.2 + .34 * v),
                                     z + (r + .06) * sin((u - .5) * 2.2 + pi / 2))), label, 'Matte')
    for k, wide in ((.46, .5), (.38, .72), (.3, .6)):
        grid(8, 1, lambda u, v: Vector((x + (r + .1) * cos((u - .5) * wide + pi / 2), y + h * k + v * .35,
                                        z + (r + .1) * sin((u - .5) * wide + pi / 2))), '5b5148', 'Matte')
    if pump:
        lathe((x, y, z), [(h * .9, r * .46), (h * 1.0, r * .46), (h * 1.01, r * .14), (h * 1.13, r * .14)], BRASS, 'Brass', 16)
        tube([(x, y + h * 1.13, z), (x, y + h * 1.17, z + r * .25), (x, y + h * 1.15, z + r * 1.15)], r * .17, BRASS, 'Brass', 8, steps=3)
    else:
        lathe((x, y, z), [(h * .9, r * .46), (h * 1.04, r * .46), (h * 1.05, 0)], WOOD, 'Teak', 16)


def duck(x, y, z, s=1, turn=0):
    """Vinyl bath duck."""
    m = Matrix.Translation(Vector((x, y, z))) @ Matrix.Rotation(turn, 4, 'Y') @ Matrix.Scale(s, 4)

    def body(u, v):
        a, b = u * tau, (v - .5) * pi
        r = cos(b)
        px, pz, py = 17 * r * cos(a), 11.5 * r * sin(a), 9.6 * sin(b)
        tail = max(0, -px / 17) ** 3
        py = max(-6.5, py) + tail * 8.5
        return m @ Vector((px - tail * 2.2, py + 7, pz * (1 - .55 * tail)))
    grid(28, 18, body, 'f2b21f', 'Gloss', closed=True)

    def head(u, v):
        a, b = u * tau, (v - .5) * pi
        return m @ Vector((9 + 8.2 * cos(b) * cos(a), 21 + 8.4 * sin(b), 8 * cos(b) * sin(a)))
    grid(22, 14, head, 'f4b723', 'Gloss', closed=True)

    def bill(u, v):
        a = u * tau
        t = max(0, v * 10 - 1) / 9
        wide = 0 if v == 0 else 4.4 * (1 - .12 * t) * (1 if t < .85 else (1 - t) / .15)
        tall = 0 if v == 0 else 1.5 * (1 - t * .55)
        return m @ Vector((15.6 + t * 7.2, 19.6 + tall * sin(a) + t * t * 1.1, wide * cos(a)))
    grid(16, 10, bill, 'e2631f', 'Gloss', closed=True)
    for side in (-1, 1):
        for size, push, color in ((1.7, 0, 'fffaf0'), (1.25, .95, '17120f'), (.45, 2.1, 'ffffff')):
            at = m @ Vector((14.6 + push * .55, 23.3 + (.5 if size < .5 else 0), side * (4.7 + push * .42)))
            ball(at, (size * 2 * s,) * 3, color, 'Gloss', seg=10)

        def wing(u, v):
            a, b = u * tau, (v - .5) * pi
            q = Vector((-3 + 8.5 * cos(b) * cos(a), 8.5 + 4.8 * sin(b) + 2.2 * max(0, -cos(a)) * cos(b),
                        side * (10.4 + 1.8 * cos(b) * max(0, sin(a) * side))))
            return m @ q
        grid(18, 10, wing, 'eca91b', 'Gloss', closed=True)


def brass_faucet(x, y, z, reach=30, rise=27, stream=None):
    """Widespread gooseneck with cross handles. The stream lands in the basin."""
    for dx, r in ((0, 3.6), (-17, 3), (17, 3)):
        lathe((x + dx, y, z), [(0, r), (.8, r), (1.2, r * .78), (2.6, r * .68), (3.2, r * .5)], BRASS, 'Brass', 24)
    tube([(x, y + 2, z), (x, y + rise * .55, z), (x, y + rise * .93, z + reach * .16), (x, y + rise, z + reach * .5),
          (x, y + rise * .84, z + reach * .88), (x, y + rise * .62, z + reach)], 1.55, BRASS, 'Brass', 14, steps=7)
    lathe((x, y + rise * .53, z + reach * 1.02), [(0, 1.9), (2.4, 1.9), (3, 1.6)], BRASS, 'Brass', 18)
    for dx in (-17, 17):
        lathe((x + dx, y + 3, z), [(0, 1.3), (4.5, 1.1), (5, 1.9), (6.6, 1.9), (7.2, 1.1), (7.4, 0)], BRASS, 'Brass', 18)
        for turn in (.5, .5 + pi / 2):
            a = Vector((cos(turn) * 5, 0, sin(turn) * 5))
            c = Vector((x + dx, y + 8.8, z))
            tube([c - a, c + a], lambda v: .75 + .35 * abs(v * 2 - 1) ** 3, BRASS, 'Brass', 10)
        ball((x + dx, y + 10.2, z), (1.9, 1, 1.9), BONE, 'Porcelain', seg=12)
    if stream:
        lathe((x, stream, z + reach * 1.02), [(0, 2.6), (.6, 1.5), (3, 1.05), (y + rise * .53 - stream, 1.2)], 'ffffff', 'Water', 14)


# ==========================================================================================
# 1. Freestanding tub, 172 x 312 cm, rim at 56 cm. Local +Z is the foot of the tub.
# ==========================================================================================
A, B = 86, 156
vessel([(0, A - 14, B - 14, 58), (3.6, A - 14, B - 14, 58), (4.2, A - 14.6, B - 14.6, 58)], BRASS, 'Brass', 128, crease=30)
vessel([(4, A - 18, B - 18, 56), (5, A - 13.2, B - 13.2, 58), (8, A - 12, B - 12, 59), (18, A - 9.2, B - 9.2, 61), (30, A - 6.3, B - 6.3, 62),
        (41, A - 4.1, B - 4.1, 63), (48.5, A - 3, B - 3, 64), (50, A - 3, B - 3, 64)], '3b7472', 'Enamel', 128, cap=False)
vessel([(48.5, A - 3.2, B - 3.2, 64), (50.4, A - 1.4, B - 1.4, 65), (52.4, A - .2, B - .2, 66), (54.4, A - .3, B - .3, 66), (55.7, A - 1.8, B - 1.8, 64.6),
        (56, A - 4.2, B - 4.2, 62.4), (55.4, A - 6.8, B - 6.8, 60), (53.4, A - 8.6, B - 8.6, 58.4), (49, A - 9.8, B - 9.8, 57),
        (40, A - 11.6, B - 11.8, 55), (26, A - 15, B - 17, 51), (15, A - 22, B - 28, 44), (11, A - 32, B - 40, 38)],
       CERAMIC, 'Porcelain', 128)
# Deck-mounted bridge filler with a cradle hand shower at the head.
for dx in (-13, 13):
    lathe((dx, 55, -B + 7.5), [(0, 3.4), (1, 3.4), (1.6, 2.2), (9, 2), (10, 2.8), (14, 2.8), (15, 1.8)], BRASS, 'Brass', 24)
    lathe((dx, 70, -B + 7.5), [(0, 1.5), (3, 1.3), (3.6, 2.4), (5, 2.4), (5.6, 0)], BRASS, 'Brass', 20)
    for turn in (.3, .3 + pi / 2):
        a = Vector((cos(turn) * 6.2, 0, sin(turn) * 6.2))
        c = Vector((dx, 73.4, -B + 7.5))
        tube([c - a, c + a], lambda v: .85 + .5 * abs(v * 2 - 1) ** 3, BRASS, 'Brass', 10)
    ball((dx, 75.4, -B + 7.5), (2.4, 1.2, 2.4), BONE, 'Porcelain', seg=12)
tube([(-13, 67, -B + 7.5), (13, 67, -B + 7.5)], 2, BRASS, 'Brass', 14)
tube([(0, 67, -B + 7.5), (0, 78, -B + 8), (0, 83, -B + 15), (0, 81, -B + 25), (0, 74, -B + 29)], 2.1, BRASS, 'Brass', 14, steps=7)
lathe((0, 70.5, -B + 29.4), [(0, 2.8), (3, 2.7), (4, 2.1)], BRASS, 'Brass', 20)
lathe((0, 50.5, -B + 29.4), [(0, 3.6), (.8, 2), (4, 1.4), (20, 1.5)], 'ffffff', 'Water', 14)
tube([(22, 56, -B + 7.5), (22, 66, -B + 7.5)], 1.4, BRASS, 'Brass', 12)
tube([(16, 67.5, -B + 7.5), (30, 70, -B + 9)], lambda v: 1.5 + .3 * v, CERAMIC, 'Porcelain', 12)
lathe((32.5, 69, -B + 9), [(-1.8, 4.2), (-1.4, 4.6), (.6, 3.6), (2, 1.2)], BRASS, 'Brass', 24, rot=(.2, 0, -.15))
tube([(16, 67.5, -B + 7.5), (12.5, 62, -B + 11), (15, 57.8, -B + 14), (24, 57.2, -B + 13), (29, 56.6, -B + 7.5)], .8, BRASS, 'Brass', 8, steps=8)
emit('Tub')

# Walnut caddy with a candle, sponge, soap and a half-read book.
for z in (-13, -6.5, 0, 6.5, 13):
    box((0, 60.2, z), (184, 2.4, 5.4), WOOD, 'Walnut', .8)
for x in (-70, 70):
    box((x, 58.4, 0), (6, 1.6, 32), 'd59567', 'Walnut', .5)
for s in (-1, 1):
    tube([(s * 92, 61, -10), (s * 95, 63.5, -8), (s * 95, 63.5, 8), (s * 92, 61, 10)], .9, BRASS, 'Brass', 10, steps=4)
bottle(-62, 61.4, -3, 18, 4.6, '8a5a2c')
bottle(-50, 61.4, 2, 13, 3.8, 'dfe9e2', 'Porcelain', SEA, False)
lathe((58, 61.4, 0), [(0, 5.4), (.5, 5.8), (10, 5.8), (10.4, 5.4), (9.2, 5.1), (8.8, 0)], 'e9d4b2', 'Porcelain', 28)
tube([(58, 70, 0), (58.2, 72, 0)], .16, '2b211a', 'Matte', 5)
lathe((58.2, 72, 0), [(0, .25), (.9, .8), (2, .6), (3.6, .05)], 'ffd488', 'Glow', 10)
ball((36, 64.6, -2), (17, 7, 11), 'e3c078', 'Terry', (0, .3, 0))
box((-8, 62.3, 0), (34, 1.8, 24), TEAL, 'Linen', .4, rot=(0, .1, 0))
box((-8, 63.5, 0), (32.6, 1.6, 22.6), 'f4ead6', 'Matte', .25, rot=(0, .1, 0))
box((-8, 64.6, 0), (34, .7, 24), TEAL, 'Linen', .3, rot=(0, .1, 0))
tube([(6, 65.6, -5), (9, 66.4, -5), (12, 65.6, -5)], .3, BRASS, 'Brass', 6, steps=3)
emit('Caddy', ground=False)

# Water sheet, foam banks and loose bubbles. Foam is a remeshed pile of spheres.
grid(96, 10, lambda u, v: Vector((*[(p[0] * (1 - v * .999)) for p in [round_rect(A - 10.2, B - 10.2, 56, u)]],
                                  50, round_rect(A - 10.2, B - 10.2, 56, u)[1] * (1 - v * .999))),
     'ffffff', 'Water', closed=True)
emit('TubWater', ground=False)

rand = random.Random(42)


def inside(x, z, pad):
    a, b, r = A - 10.5 - pad, B - 10.5 - pad, 54 - pad
    qx, qz = max(0, abs(x) - a + r), max(0, abs(z) - b + r)
    return abs(x) <= a and abs(z) <= b and hypot(qx, qz) <= r


def bank(x, z):
    """Foam coverage, thick at the tap end and along the rim, open around the duck."""
    f = 1.1 * exp(-((z + 118) / 44) ** 2) + .85 * exp(-((hypot(x + 34, (z - 108) * .7)) / 36) ** 2)
    f += .8 * exp(-((hypot(x - 46, (z + 22) * .5)) / 26) ** 2) + .6 * exp(-((hypot(x + 58, (z - 10) * .42)) / 18) ** 2)
    f += .5 * exp(-((hypot(x - 50, z - 84)) / 22) ** 2)
    return f + .28 * sin(x * .17 + 2) * sin(z * .13) - .75 * exp(-((hypot(x - 14, z - 44)) / 31) ** 2)


bm = bmesh.new()
while len(bm.verts) < 620 * 42:
    x, z = rand.uniform(-A, A), rand.uniform(-B, B)
    cover = bank(x, z)
    if not inside(x, z, 4) or cover < .34 + rand.random() * .2:
        continue
    r = rand.uniform(2.6, 5.6) * min(1.35, .6 + cover * .6)
    lump = cover * 4.4 * rand.random()
    blob = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
    bmesh.ops.translate(bm, vec=(x, 49.4 + lump, z), verts=blob['verts'])
mesh = bpy.data.meshes.new('foam')
bm.to_mesh(mesh)
bm.free()
raw = bpy.data.objects.new('foam', mesh)
scene.collection.objects.link(raw)
mod = raw.modifiers.new('r', 'REMESH')
mod.mode, mod.voxel_size = 'VOXEL', 1.15
soft = raw.modifiers.new('s', 'SMOOTH')
soft.factor, soft.iterations = .5, 3
thin = raw.modifiers.new('d', 'DECIMATE')
thin.ratio = .16
graph = bpy.context.evaluated_depsgraph_get()
bm = bmesh.new()
bm.from_mesh(raw.evaluated_get(graph).to_mesh())
bpy.data.objects.remove(raw)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < 48.6], context='VERTS')
box_uv(bm)
bake_in(bm, 'fdfdfb', 'Foam', crease=180)
emit('TubFoam', ground=False, reach=9, strength=.55)
for i in range(115):
    while True:
        x, z = rand.uniform(-A, A), rand.uniform(-B, B)
        if inside(x, z, 7) and .12 < bank(x, z):
            break
    r = rand.uniform(1.1, 2.3) if rand.random() < .75 else rand.uniform(2.4, 4.6)
    y = 50 + min(5.5, max(0, bank(x, z) - .4) * 6.5)
    ball((x, y, z), (r * 2, r * 1.9, r * 2), 'ffffff', 'Bubble', seg=10)
emit('TubBubbles', ground=False)
duck(0, 0, 0)
emit('Duck', ground=False, reach=20, turns=True)

# ==========================================================================================
# 2. Double vanity, 388 x 136 cm, top at 78 cm. Origin at the collider centre.
# ==========================================================================================
box((0, 6, -2), (356, 12, 112), '2a1c14', 'Matte', .5)
FRONT = 61
# Open carcass, so the bowls hang inside it.
box((0, 41.5, FRONT - 3), (376, 60, 6), WOOD, 'Walnut', 1.2)
for side in (-1, 1):
    box((side * 186, 41.5, -2), (4, 60, 126), WOOD, 'Walnut', 1.2, grain=2)
# Reeded doors left and right of an open towel bay.
for side in (-1, 1):
    for k in (0, 1):
        cx = side * (84 + k * 68)
        box((cx, 41.5, FRONT + 1.6), (65, 56, 3), 'f3a268', 'Walnut', .6)
        n = 13

        def reeds(u, v):
            wave = abs(sin(u * n * pi)) ** .6
            return Vector((cx + (u - .5) * 59, 16.8 + v * 49.4, FRONT + 3 + wave * 2.1))
        obj = grid(n * 8, 4, reeds, 'ffb57b', 'Walnut', (59, 49), crease=70,
                   shade=lambda p: .5 + .5 * min(1, (p.z - FRONT - 3) / 1.4))
        for loop in obj.data.uv_layers[0].data:
            loop.uv = (loop.uv[1], loop.uv[0])
        hx = cx - side * (23 if k else -23)
        tube([(hx, 33, FRONT + 5), (hx, 33, FRONT + 9), (hx, 50, FRONT + 9), (hx, 50, FRONT + 5)], .95, BRASS, 'Brass', 10)
        for hy in (33, 50):
            lathe((hx, hy, FRONT + 4.6), [(0, 2), (.8, 1.9), (1, .9)], BRASS, 'Brass', 14, rot=(pi / 2, 0, 0))
box((0, 41.5, FRONT + .9), (96, 57, 1), '241710', 'Matte', .2)
for x in (-49, 49):
    box((x, 41.5, FRONT + 2.4), (3, 58, 7), WOOD, 'Walnut', .7)
for y in (13.5, 69.5):
    box((0, y, FRONT + 2.4), (97, 3, 7), WOOD, 'Walnut', .7)
box((0, 42, FRONT + 2.2), (95, 2, 6), WOOD, 'Walnut', .5)
for i, c in enumerate([CREAM, SEA, CREAM, CLAY]):
    lathe((-34 + i * 22.6, 54.5, FRONT + 1), [(0, 10.4), (3.4, 10.3), (4.4, 9.2), (4.2, 7), (4.8, 6.4), (4.2, 4), (4.8, 3), (4.4, 0)],
          c, 'Terry', 28, rot=(pi / 2, 0, 0))
for i in (-1, 1):
    vessel([(15.5, 18.5, 2.6, 2), (28, 20.5, 3.4, 2), (33, 21, 3.6, 2)], 'b98850', 'Weave', 60, (i * 23.5, 0, FRONT + 2), cap=False)
    for k in range(7):
        pts = [Vector((i * 23.5 + x * 1.02, 17 + k * 2.5, FRONT + 2 + z * 1.15)) for x, z in
               [round_rect(18.6 + k * .4, 2.7 + k * .14, 2, t / 40) for t in range(41)]]
        tube(pts, .95, 'c89a60' if k % 2 else 'a9773f', 'Weave', 6)
    ball((i * 23.5, 33.4, FRONT + 1), (36, 6, 8), [CREAM, SEA][i > 0], 'Terry')

top = box((0, 75, -2), (392, 6, 142), 'ffffff', 'Slab', 1, seg=3, pitch=24)
top['finish'] = 'Slab'
for x in (-93, 93):
    hole = lathe((x, 60, 5), [(0, 46), (30, 46)], 'ffffff', 'Slab', 56, squash=.655)
    plug(hole)
    cut(top, hole)
    lathe((x, 0, 5), [(77.2, 46.4), (77.75, 45.4), (77.2, 44.4), (74, 43.4), (70, 41), (65, 35), (61.6, 25), (60.4, 12), (60, 4), (59.6, 0)],
          CERAMIC, 'Porcelain', 56, squash=.655)
    lathe((x, 71.6, 5), [(0, 41.8), (.05, 30), (.1, 14), (.12, 0)], 'ffffff', 'Water', 48, squash=.655)
    lathe((x, 60.2, 5), [(0, 5), (.9, 4.8), (1.2, 3), (.8, 0)], BRASS, 'Brass', 24)
    brass_faucet(x, 78, -44, 36, 30, 71.9)
box((0, 84, -71), (392, 12, 3), 'ffffff', 'Slab', .6, pitch=24)
# Things that live at the back of the counter.
bottle(-176, 78, -40, 21, 5, '7c4a22')
bottle(-162, 78, -46, 16, 4.4, 'e8ece2', 'Porcelain', TEAL)
box((0, 79, -44), (44, 1.6, 22), 'ffffff', 'Slab', .6)
for s in (-1, 1):
    tube([(s * 22, 80.2, -51), (s * 24, 82, -48), (s * 24, 82, -40), (s * 22, 80.2, -37)], .6, BRASS, 'Brass', 8, steps=4)
lathe((-12, 79.8, -45), [(0, 4.4), (.5, 4.8), (11, 5), (11.4, 4.7), (9.6, 4.5), (9, 0)], '86b3a8', 'Porcelain', 28)
for k, (c, lean) in enumerate([(CLAY, -.22), (TEAL, .16), (OCHRE, .02)]):
    foot = Vector((-12 + (k - 1) * 1.6, 84, -45))
    tip = foot + Vector((sin(lean) * 20, 20, -1.5 + k))
    tube([foot, foot.lerp(tip, .5), tip], .65, c, 'Gloss', 8)
    box(tip + Vector((0, -1.2, 1)), (1.5, 4.2, 1.7), 'fdfbf4', 'Matte', .35, rot=(0, 0, -lean))
lathe((5, 79.8, -46), [(0, 4), (1, 4.6), (6, 4.4), (8, 2.6), (9.5, 1.5), (11, 1.5), (11.4, 2.4), (14.4, 2.2), (15, 0)], 'd58b6c', 'Gloss', 24)
lathe((15.5, 79.8, -41), [(0, 3.2), (.6, 3.6), (4, 3.6), (4.2, 3.8), (6, 3.8), (6.3, 3.2), (6.4, 0)], BRASS, 'Brass', 24)
folded_stack((-40.5, 78, -47), (21, 5.2, 18), [CREAM, SEA, CREAM], 4)
fluted_pot((176, 78, -42), 9, 14, 'efe7d9', 20)
leaf_spray((176, 90, -42), 20, 13, .5, GREENS, .34, .55, .25, 5)
lathe((158, 78, -50), [(0, 4.6), (.4, 5), (8.5, 5), (9, 4.6), (7.8, 4.4), (7.5, 0)], 'ead6b6', 'Porcelain', 24)
tube([(158, 85.4, -50), (158, 87.2, -50)], .14, '2b211a', 'Matte', 5)
lathe((158, 87, -50), [(0, .2), (.8, .7), (1.8, .5), (3.2, .04)], 'ffd488', 'Glow', 10)
emit('Vanity', turns=True)  # its mirrors show the far side

# Arched brass mirror, origin at the middle of the pane on the wall plane.
MW, MH = 66, 46
arch = [(MW, -70), (MW, MH * .52)] + [(MW * cos(a * pi / 40), MH * .52 + 44 * sin(a * pi / 40)) for a in range(1, 40)] + \
       [(-MW, MH * .52), (-MW, -70)]
extrude([(x * .985, y * .985) for x, y in arch], 1.2, 'ffffff', 'Mirror', (0, 0, 2), bevel=0)
extrude([(x * 1.01, y * 1.01) for x, y in arch], 2, '3b2a1c', 'Matte', (0, 0, 0), bevel=0)
tube([(x, y, 2.6) for x, y in arch + [arch[0]]], 2.1, BRASS, 'Brass', 12)
tube([(x * .955, y * .955, 3.4) for x, y in arch + [arch[0]]], .5, BRASS, 'Brass', 8)
emit('VanityMirror', ground=False)

# Opal globe on a swan-neck arm, origin on the wall.
lathe((0, 0, 0), [(0, 6), (1, 6), (1.8, 4.4), (2.6, 4), (3, 1.4)], BRASS, 'Brass', 28, rot=(pi / 2, 0, 0))
tube([(0, 0, 2), (0, 1, 9), (0, 6, 14), (0, 11, 14.5)], 1, BRASS, 'Brass', 12, steps=6)
lathe((0, 10, 14.5), [(0, 1.6), (1, 4.6), (2.2, 5), (3, 4.6)], BRASS, 'Brass', 24)
ball((0, 20.4, 14.5), (17, 17, 17), 'fff3d6', 'Glow', seg=28)
emit('Globe', ground=False)

# ==========================================================================================
# 3. Skirted toilet. Origin at the seat collider (130 x 116, top 49); the tank is behind it.
# ==========================================================================================

vessel([(0, 37, 70, 30), (1.2, 38.5, 71.5, 31), (10, 39.5, 72, 33), (22, 43, 74, 38), (31, 50, 77, 45), (37, 55, 79, 50), (40, 57, 80, 52),
        (41.6, 56.6, 79.6, 52), (42.2, 54, 77, 49)], CERAMIC, 'Porcelain', 96, (0, 0, -22), squeeze=lambda x, z, y: (x * (1 - .13 * max(0, z / 80) ** 2), z))
vessel([(42.4, 56.5, 59, 53), (43, 58.4, 61, 55), (44.6, 58.4, 61, 55), (45.2, 57.4, 60, 54)], 'f5f1e8', 'Porcelain', 96, (0, 0, -3),
       squeeze=lambda x, z, y: (x * (1 - .1 * max(0, z / 61) ** 2), z))
vessel([(45.6, 57.6, 60.2, 54), (46, 58.8, 61.4, 55), (47.2, 59, 61.6, 55), (48.4, 57.6, 60, 54), (49, 53, 55, 50), (49.4, 40, 42, 38), (49.5, 20, 21, 19)],
       CERAMIC, 'Porcelain', 96, (0, 0, -3), squeeze=lambda x, z, y: (x * (1 - .1 * max(0, z / 61) ** 2), z))
for dx in (-24, 24):
    tube([(dx - 7, 46.5, -60), (dx + 7, 46.5, -60)], 2.2, BRASS, 'Brass', 14)
vessel([(0, 40, 20, 8), (30, 43, 21, 8), (44, 55, 23, 9), (52, 58, 24, 9), (102, 58.6, 24.4, 9), (103, 57.6, 23.4, 9)], CERAMIC, 'Porcelain', 80, (0, 0, -85))
vessel([(103, 59.4, 25, 9), (104, 60.6, 26.2, 10), (108, 60.6, 26.2, 10), (110, 59, 24.6, 9), (110.6, 54, 20, 8)], CERAMIC, 'Porcelain', 80, (0, 0, -85))
lathe((0, 110.4, -85), [(0, 6.4), (1, 6.4), (1.5, 5.8), (1.3, 0)], BRASS, 'Brass', 32)
box((0, 112, -85), (.4, .5, 11), '7c5a24', 'Matte', .1)


def paper(x, y, z, r=11, h=19):
    lathe((x, y, z), [(0, r * .36), (0, r * .96), (.5, r), (h - .5, r), (h, r * .96), (h - .2, r * .7), (h, r * .38), (h - .6, r * .34)], 'fcfaf4', 'Linen', 32)
    lathe((x, y, z), [(0, r * .36), (h - .4, r * .36), (h - .4, r * .31), (1, r * .31), (1, 0)], 'b98f5f', 'Matte', 20)


paper(-38, 110.6, -87)
paper(-15.5, 110.6, -92, 10.6)
paper(-27, 129.6, -90, 10.8)
fluted_pot((38, 110.6, -88), 9.5, 14, '5f938c', 18)
leaf_spray((38, 122.6, -88), 16, 12, .55, GREENS, .36, .7, .15, 9)
emit('Toilet')

# ==========================================================================================
# 4. Washer, 126 x 134 cm, top at 96 cm.
# ==========================================================================================
body = box((0, 48, -1), (124, 92, 128), 'f4f0e6', 'Enamel', 3.4, 4, pitch=6)
body['finish'] = 'Enamel'
well = lathe((0, 39, 44), [(0, 27), (40, 27)], 'f4f0e6', 'Enamel', 48, rot=(pi / 2, 0, 0))
plug(well)
cut(body, well)


def washer_front(u, v):
    """Front skin, from the door ring out to the panel edges. Circular vertex rings keep the
    contact shade round the door even."""
    turn = -u * tau
    for corner in (atan2(y, x) for x in (-58, 58) for y in (34, -33)):
        if abs((turn - corner + pi) % tau - pi) < pi / 64:
            turn = corner
    c, s = cos(turn), sin(turn)
    edge = min(58 / max(abs(c), 1e-3), (34 if s > 0 else 33) / max(abs(s), 1e-3))
    r = 35.6 + max(edge - 35.6, .3) * v ** 1.6
    return Vector((r * c, 39 + r * s, 63.5 - .35 * v))


grid(64, 10, washer_front, 'f4f0e6', 'Enamel', closed=True)
box((0, 2, -2), (116, 4, 118), '26211d', 'Matte', .5)
box((0, 94, -1), (126, 4, 132), 'fbf8f0', 'Enamel', 1.6, 3)
box((0, 82.4, 63.4), (119, 17.6, 3), 'e8e2d4', 'Enamel', 1.1, 3)
box((-37, 82.4, 64.8), (36, 12.6, 2), 'f9f5ea', 'Enamel', .7)
box((-37, 78.2, 66), (20, 1.5, 1.2), 'bdb4a2', 'Matte', .4)
box((31, 83.6, 64.9), (40, 10, 1.4), '141a1c', 'Gloss', .7)
for k, w in enumerate((9, 5, 5)):
    box((19 + k * 10, 84.4, 65.8), (w, 2.6, .2), 'ffcf7d', 'Glow', 0)
for k in range(4):
    box((17 + k * 9, 80.6, 65.8), (4, .7, .2), '8fd8cf', 'Glow', 0)
lathe((-4, 82.8, 64.8), [(0, 7), (1.4, 6.8), (2, 5.4), (5.4, 5), (6.2, 4.4), (6.2, 0)], BRASS, 'Brass', 40, rot=(pi / 2, 0, 0))
box((-4, 86, 71.2), (.8, 3.6, .4), '3a2a14', 'Matte', .15)
for a in range(11):
    t = -2.2 + a * .44 + pi / 2
    ball((-4 + 9 * cos(t), 82.8 + 9 * sin(t) * .86, 65), (.8, .8, .5), '6a6257', 'Matte', seg=8)
lathe((0, 39, 62.5), [(0, 35.5), (2.4, 35.4), (3.6, 34), (4, 31.5), (3, 29.4)], 'f7f3ea', 'Enamel', 64, rot=(pi / 2, 0, 0))
lathe((0, 39, 65), [(0, 32), (2.8, 31.6), (4.2, 29.8), (4.2, 26.8), (2.6, 25.4), (0, 25)], 'd5dadb', 'Chrome', 64, rot=(pi / 2, 0, 0))
lathe((0, 39, 48), [(0, 0), (.5, 20), (3, 25), (18, 26.4)], '6d7375', 'Chrome', 48, rot=(pi / 2, 0, 0))
for k, (c, x, y, s) in enumerate([(TEAL, -9, 27, 24), (CLAY, 9, 25, 22), (CREAM, 0, 34, 24), (OCHRE, -14, 36, 15), (SEA, 14, 35, 17)]):
    lump = random.Random(k)
    p1, p2 = lump.uniform(0, 6), lump.uniform(0, 6)
    grid(20, 14, lambda u, v: Vector((x + s * .5 * cos((v - .5) * pi) * cos(u * tau) * (1 + .12 * sin(u * 25 + p1)),
                                      y + s * .4 * sin((v - .5) * pi) * (1 + .1 * sin(u * 18 + p2)),
                                      58 + s * .2 * cos((v - .5) * pi) * sin(u * tau) * (1 + .2 * sin(v * 19)))), c, 'Linen', closed=True)
lathe((0, 39, 66), [(0, 25.4), (2.4, 22), (4.4, 14), (5, 0)], 'ffffff', 'Pane', 48, rot=(pi / 2, 0, 0))
tube([(27.6, 46, 69), (32, 44, 71.5), (32, 34, 71.5), (27.6, 32, 69)], 1.5, 'd5dadb', 'Chrome', 12, steps=5)
# Detergent and a folded pile at the back of the top.
bottle(-42, 96, -40, 27, 7.5, '3f7f7d', 'Gloss', CREAM, False)
lathe((-22, 96, -44), [(0, 7), (.5, 7.6), (14, 7.8), (14.4, 7.4), (14.4, 7.9), (17.4, 7.9), (18, 7.2), (18.2, 0)], 'e6efe9', 'Porcelain', 32)
lathe((-22, 103, -44), [(0, 7.75), (5, 7.82)], OCHRE, 'Matte', 32)
folded_stack((26, 96, -36), (46, 6.6, 34), [CLAY, CREAM, TEAL], 8)
emit('Washer')

# ==========================================================================================
# 5. Linen cabinet, 96 x 118 x 182 cm.
# ==========================================================================================
box((0, 4, -2), (88, 8, 104), '2a1c14', 'Matte', .5)
for x in (-46, 46):
    box((x, 93, 0), (4, 170, 115), WOOD, 'Walnut', 1, 3, grain=1)
for y in (10, 62, 102, 142, 180):
    box((0, y, 0), (92 if y < 170 else 96, 4, 114 if y < 170 else 118), WOOD, 'Walnut', .9, 3)
box((0, 93, -55), (90, 166, 3), 'c98a5c', 'Walnut', .3, grain=1)
for k in range(2):
    y = 24.5 + k * 25
    box((0, y, 57), (86, 23, 3.4), 'f6a76d', 'Walnut', .8, 3)
    box((0, y, 59), (74, 13, 1), 'd58a56', 'Walnut', .4)
    for x in (-13, 13):
        lathe((x, y, 59), [(0, 1.4), (4, 1.2)], BRASS, 'Brass', 12, rot=(pi / 2, 0, 0))
    tube([(-17, y, 63.4), (17, y, 63.4)], 1.1, BRASS, 'Brass', 12)
for row, colors in enumerate([[TEAL, CREAM, SEA], [CREAM, CLAY, CREAM]]):
    y = 64 + row * 40
    for i, c in enumerate(colors):
        rolled_towel((-28 + i * 28, y + 13, 4), 88, 12.6, c, 'z', row * 5 + i)
    if row == 0:
        for i, c in enumerate([CREAM, OCHRE]):
            rolled_towel((-14 + i * 28, y + 25.5, 8), 74, 9.4, c, 'z', 31 + i)
folded_stack((-20, 144, 8), (40, 5.6, 70), [CREAM, SEA, CREAM, CLAY, CREAM], 12)
for k in range(8):
    tube([Vector((23 + x, 145.4 + k * 2.5, 12 + z)) for x, z in [round_rect(18.5 + k * .25, 38 + k * .25, 7, t / 48) for t in range(49)]],
         1.35, 'c89a60' if k % 2 else 'a9773f', 'Weave', 6)
ball((23, 163, 12), (33, 9, 70), CREAM, 'Linen')
# Top: trailing plant in a ceramic pot and a lidded seagrass box.
fluted_pot((20, 182, 6), 15, 21, 'e9dfcd', 24)
leaf_spray((20, 200, 6), 26, 20, .62, GREENS, .34, .95, .12, 3)
vessel([(182, 19, 25, 4), (183, 19.6, 25.6, 4), (196, 20, 26, 4), (196.4, 20.8, 26.8, 4), (200.5, 20.8, 26.8, 4), (201, 20, 26, 4)], 'b98850', 'Weave', 72, (-24, 0, 4))
for k in range(6):
    tube([Vector((-24 + x, 184 + k * 2.3, 4 + z)) for x, z in [round_rect(20, 26, 4, t / 48) for t in range(49)]], 1.15, 'c89a60' if k % 2 else 'a9773f', 'Weave', 6)
emit('LinenCabinet')

# ==========================================================================================
# 6. Shower stall, 210 x 220 cm. Origin at its centre. The tray is flush enough to walk on.
# ==========================================================================================
for x, z, w, d in ((0, -105, 210, 10), (0, 105, 210, 10), (-100, 0, 10, 200), (100, 0, 10, 200)):
    box((x, 1.1, z), (w, 2.2, d), 'ffffff', 'Slab', .5, pitch=30)
box((0, .5, 0), (191, 1, 201), 'ffffff', 'Mosaic', 0, pitch=24)
box((0, 1.1, -78), (120, .8, 9), BRASS, 'Brass', .3)
for k in range(23):
    box((-55 + k * 5, 1.55, -78), (2.4, .1, 6), '1d1712', 'Matte', 0)
# Exposed thermostatic column with rain head and hand shower.
W = -108.5
for x in (-11, 11):
    lathe((x, 104, W), [(0, 4.2), (1, 4.2), (1.8, 2.4), (7, 2.2)], BRASS, 'Brass', 24, rot=(pi / 2, 0, 0))
tube([(-19, 104, W + 9), (19, 104, W + 9)], 2.9, BRASS, 'Brass', 18)
for s in (-1, 1):
    lathe((s * 18, 104, W + 9), [(0, 3.4), (5, 3.5), (6, 3), (6.2, 0)], BRASS, 'Brass', 24, rot=(0, 0, -s * pi / 2), flute=12, depth=.16)
tube([(0, 104, W + 9), (0, 170, W + 9), (0, 214, W + 9), (0, 224, W + 13), (0, 227, W + 24), (0, 227, W + 52), (0, 224, W + 60), (0, 216, W + 62)],
     1.5, BRASS, 'Brass', 14, steps=6)
lathe((0, 207, W + 62), [(0, 0), (0, 28), (.5, 29), (1.6, 29), (2.4, 27.6), (3.4, 6), (6.4, 4), (9.4, 2.2)], BRASS, 'Brass', 56)
for rr in (6, 12, 18, 24):
    for k in range(rr):
        a = tau * k / rr
        ball((rr * cos(a), 206.8, W + 62 + rr * sin(a)), (.9, .9, .9), '2c3a3a', 'Matte', seg=6)
lathe((0, 186, W), [(0, 3), (1, 3), (1.6, 1.4), (9, 1.4)], BRASS, 'Brass', 20, rot=(pi / 2, 0, 0))
box((3.6, 146, W + 10), (4.4, 5, 4.4), BRASS, 'Brass', .9)
tube([(5, 134, W + 11), (6.5, 150, W + 15), (7, 158, W + 20)], lambda v: 1.2 + .3 * v, CERAMIC, 'Porcelain', 12, steps=4)
lathe((7, 160, W + 23), [(-1.4, 4.4), (-.8, 5.2), (1, 4.4), (2.6, 1.4)], BRASS, 'Brass', 28, rot=(-.9, 0, 0))
tube([(5, 134, W + 11), (8, 112, W + 15), (16, 86, W + 14), (10, 72, W + 12), (3, 84, W + 10), (0, 101, W + 9)], .8, BRASS, 'Brass', 8, steps=8)
# Marble ledge with bottles, a loofah and a trailing fern.
box((-62, 66, W + 13), (72, 3, 25), 'ffffff', 'Slab', .7, pitch=20)
for x in (-88, -36):
    box((x, 62, W + 9), (2, 6, 16), BRASS, 'Brass', .5)
bottle(-88, 67.5, W + 13, 23, 5.4, '7c4a22')
bottle(-74, 67.5, W + 10, 28, 5, 'dfe8e2', 'Porcelain', TEAL)
bottle(-60, 67.5, W + 14, 18, 4.8, 'cf7c5d', 'Gloss', CREAM, False)
box((-43, 69, W + 13), (14, 3, 9), 'efe0c4', 'Matte', 1.3, 3)
box((-43, 71.2, W + 13), (11.5, 3, 7), 'a9cfc2', 'Gloss', 1.2, 3)
box((62, 66, W + 13), (50, 3, 25), 'ffffff', 'Slab', .7, pitch=20)
fluted_pot((60, 67.5, W + 14), 10, 14, '5f938c', 20)
leaf_spray((60, 79.5, W + 14), 22, 17, .6, GREENS, .2, .9, .2, 21)
emit('Shower')

# Brass channels and laminated panes. Door opening from x = 22 to the corner post.
PANE = 121
for x, z in ((-103.5, 106), (22, 106), (101, 106), (101, -107)):
    box((x, 107, z), (3.2, 212, 3.2), BRASS, 'Brass', .7, grain=1, pitch=26)
for a, b in (((-105, 106), (103, 106)), ((101, -108), (101, 107))):
    c = ((a[0] + b[0]) / 2, 213.6, (a[1] + b[1]) / 2)
    box(c, (abs(b[0] - a[0]) + 3.4, 3.2, abs(b[1] - a[1]) + 3.4), BRASS, 'Brass', .7, pitch=30)
box((-40.8, 3.4, 106), (124, 2.6, 2.8), BRASS, 'Brass', .5, pitch=30)
box((101, 3.4, 0), (2.8, 2.6, 212), BRASS, 'Brass', .5, pitch=30)
tube([(22, 92, 108), (22, 92, 113), (22, 126, 113), (22, 126, 108)], 1.2, BRASS, 'Brass', 12)
emit('ShowerFrame', strength=.6)
box((-40.8, 108, 106), (122, 208, 1), 'ffffff', 'Pane', .2, pitch=400)
box((101, 108, 0), (1, 208, 211), 'ffffff', 'Pane', .2, pitch=400)
emit('ShowerGlass', ground=False)

# ==========================================================================================
# 7. Woven hamper, 105 x 96 cm, towels level with 64 cm.
# ==========================================================================================
ROWS, STAKES = 12, 36


def weave(u, v):
    y = 2 + v * 50
    half = 44 + 8.4 * sin(min(1, v * 1.05) * pi * .5)
    row = min(ROWS - 1, int(v * ROWS * .9999))
    over = sin(u * tau * STAKES / 2 + pi * row)
    swell = abs(sin(v * ROWS * pi)) ** .5
    x, z = round_rect(half, half * .91, 26, u)
    k = 1 + (1.15 * over * swell + .7 * swell) / half
    return Vector((x * k, y, z * k))


grid(STAKES * 4, ROWS * 4, weave, 'c79a62', 'Weave', (330, 50), closed=True, crease=180,
     shade=lambda p: .78 + .22 * sin(p.y * 1.57) ** 2)
vessel([(.5, 43, 39, 24), (2.5, 44.5, 40.5, 25)], '8d6134', 'Weave', 80)
for k in range(2):
    tube([Vector((x, 52.4 + k * 2.2, z)) for x, z in [round_rect(51.4, 46.8, 27, t / 90) for t in range(91)]], 1.6, 'ab7c45', 'Weave', 8)
# Linen liner folded over the rim, then the laundry.


def liner(u, v):
    x, z = round_rect(51, 46.5, 27, u)
    gather = .7 * sin(u * 150) + .5 * sin(u * 83)
    if v < .5:
        t = v / .5
        k, y = 1.118 + (gather * 1.5 - 1.6 * t) / 90, 41.5 + 14.1 * t + .5 * gather * (1 - t)
    elif v < .7:
        t = (v - .5) / .2
        k, y = 1.1 + gather * 1.5 * (1 - t) / 90 - .136 * t, 55.6 + 1.8 * sin(t * pi)
    else:
        t = (v - .7) / .3
        k, y = .964 - .03 * t, 55.6 - 9 * t
    return Vector((x * k, y, z * k))


grid(130, 12, liner, 'efe3cc', 'Linen', (330, 40), closed=True, crease=180)
for s in (-1, 1):
    tube([(s * 12, 36, 48.8), (s * 11, 31, 52), (s * 6, 27, 53.6), (0, 26, 54), (-s * 6, 27, 53.6)], 1.2, 'e6d3ad', 'Weave', 8, steps=4)
box((0, 47, 0), (90, 8, 82), 'd8ccb6', 'Terry', 3)
for k, (c, x, z, w, d, turn, y) in enumerate([(SEA, -20, 10, 60, 50, .5, 54), (CLAY, 18, -12, 62, 46, -.4, 53.6), (CREAM, 8, 18, 58, 42, .15, 60.4), (TEAL, -18, -20, 52, 40, -.2, 56.5)]):
    roll = random.Random(50 + k)
    q = [roll.uniform(0, 6) for _ in range(4)]
    m = Matrix.Translation(Vector((x, y, z))) @ Matrix.Rotation(turn, 4, 'Y')

    def crumple(u, v):
        a, b = u * 2 - 1, v * 2 - 1
        edge = max(abs(a), abs(b))
        lift = 2.6 * sin(a * 4 + q[0]) * cos(b * 3 + q[1]) + 1.6 * sin(a * 9 + b * 5 + q[2]) + .9 * sin(b * 13 - a * 6 + q[3])
        return m @ Vector((a * w / 2 * (1 - .12 * b * b), 4.6 + lift * .72 - 12 * max(0, edge - .72) ** 1.5 * 4, b * d / 2 * (1 - .1 * a * a)))
    grid(26, 22, crumple, c, 'Terry', (w, d), thick=1)
emit('Hamper')

# ==========================================================================================
# 8. Salon hood dryer. Hood rim at 72 cm with a 29 cm radius, pole on a 34 cm base.
# ==========================================================================================
lathe((0, 0, 0), [(0, 21), (.8, 22), (3, 22), (4.4, 20.6), (5.4, 14), (6.4, 5), (9, 3.4)], 'ffffff', 'Slab', 48)
ring((0, 3.2, 0), 22.1, BRASS, thick=.6, n=56)
lathe((0, 5, 0), [(0, 5.6), (1.4, 5.4), (2.4, 3.4), (4, 2.8)], BRASS, 'Brass', 28)
tube([(0, 6, 0), (0, 50, 0), (0, 80, 0)], 2.1, BRASS, 'Brass', 18)
lathe((0, 40, 0), [(0, 2.4), (.6, 3.4), (5.4, 3.4), (6, 2.4)], BRASS, 'Brass', 24, flute=16, depth=.14)
HOOD = 'cf7358'
lathe((0, 0, 0), [(74, 25.6), (73, 27.6), (72, 28.6), (72.4, 29.4), (75, 29.6), (80, 28.8), (86, 26.2), (91, 22), (95, 16.5), (97.4, 10.6), (98, 7)],
      HOOD, 'Enamel', 64, crease=60)
lathe((0, 0, 0), [(73.4, 26.4), (80, 25.6), (86, 22), (91, 15), (93, 0)], '3a2721', 'Matte', 48)
ring((0, 72.6, 0), 29.2, BRASS, thick=.95, n=64)
ring((0, 84.2, 0), 27.4, BRASS, thick=.42, n=64)
for r in (21, 15, 9):
    ring((0, 76.4, 0), r, 'ff9a45', 'Glow', .8, 44)
for k in range(4):
    a = k * pi / 2 + pi / 4
    tube([(0, 78, 0), (26 * cos(a), 76.6, 26 * sin(a))], .5, BRASS, 'Brass', 6)
lathe((0, 97, 0), [(0, 8.2), (1.2, 8.2), (2, 7), (2.6, 4.6), (4.4, 4.4), (5, 3.6), (5.6, 0)], BRASS, 'Brass', 32)
for k in range(18):
    a = tau * k / 18

    def louvre(u, v):
        t = v * 2.4
        r, y = 25.2 - t * 1.55 + .16, 87.6 + t * 1.42 + .12
        q = a + (u - .5) * .15
        return Vector((r * cos(q), y, r * sin(q)))
    grid(3, 2, louvre, '4a2a20', 'Matte')
box((0, 57, 4.4), (9, 14, 5.4), CERAMIC, 'Enamel', 1.6, 3)
lathe((0, 59.6, 6.8), [(0, 2.8), (1.6, 2.6), (2, 0)], BRASS, 'Brass', 20, rot=(pi / 2, 0, 0))
ball((0, 53.4, 7.1), (1.8, 1.8, 1), 'ffb45a', 'Glow', seg=10)
tube([(0, 50.5, 4), (1.6, 34, 5.5), (-1, 20, 4.6), (2.4, 8, 5.6), (7, 5.8, 9), (13, 5, 13)], .6, 'efe4d0', 'Matte', 8, steps=6)
emit('Dryer')

# ==========================================================================================
# 9. Teak benches, 172 x 90 and 210 x 112 cm, seat at 45 cm.
# ==========================================================================================


def bench(w, d, name):
    slats = 6
    pitch = d / slats
    for k in range(slats):
        box((0, 42.4, (k - (slats - 1) / 2) * pitch), (w, 5.2, pitch - 1.7), TIMBER, 'Teak', 1.2, 3)
    for x in (-1, 1):
        box((x * (w / 2 - 19), 37.8, 0), (7, 4.6, d - 10), 'd3a67a', 'Teak', .8)
        for z in (-1, 1):
            box((x * (w / 2 - 14), 19, z * (d / 2 - 11)), (7.4, 38, 7.4), 'e6bd90', 'Teak', 1.4, 3, grain=1)
            lathe((x * (w / 2 - 14), 0, z * (d / 2 - 11)), [(0, 3.6), (1.4, 3.8)], '2a211b', 'Matte', 14)
        box((x * (w / 2 - 14), 12, 0), (4.4, 5, d - 26), 'd3a67a', 'Teak', .8)
    for k in range(4):
        box((0, 15.6, (k - 1.5) * (d - 30) / 4), (w - 26, 2.4, (d - 30) / 4 - 2), 'e6bd90', 'Teak', .6)
    for k, c in enumerate([SEA, CREAM, CLAY]):
        rolled_towel((-w / 2 + 48 + k * 21, 26.6, 0), d - 34, 9.6, c, 'z', 70 + k)
    for k in range(6):
        tube([Vector((w / 2 - 45 + x, 18 + k * 2.7, z)) for x, z in [round_rect(21 + k * .3, d * .28 + k * .3, 9, t / 44) for t in range(45)]],
             1.45, 'c89a60' if k % 2 else 'a9773f', 'Weave', 6)
    top = folded_stack((w * .27, 45, 0), (54, 6.4, 46), [TEAL, CREAM, CLAY], 14)
    box((w * .27 + 2, top + 1.6, 4), (12, 3.2, 8), 'cde2d6', 'Gloss', 1.3, 3, rot=(0, .5, 0))
    lathe((-w * .06, 45, -d * .18), [(0, 6.6), (.5, 7), (5.6, 7.6), (6, 7.2), (5.4, 6.6), (1.4, 6), (1.3, 0)], 'ffffff', 'Slab', 32)
    ball((-w * .06, 49.6, -d * .18), (10, 8, 10), 'e5c584', 'Terry')
    emit(name)


bench(172, 90, 'BenchSmall')
bench(210, 112, 'BenchLarge')

# ==========================================================================================
# 10. Large-room pieces: towel shelf, stool, floor plant.
# ==========================================================================================
for x in (-71, 71):
    for z in (-24, 24):
        box((x, 60, z), (6, 120, 6), WOOD, 'Walnut', 1.2, 3, grain=1)
    for y in (30, 68, 106):
        tube([(x, y, -22), (x, y, 22)], .9, BRASS, 'Brass', 10)
for y in (8, 46, 84, 120):
    box((0, y, 0), (150 if y == 120 else 138, 4, 56 if y == 120 else 52), WOOD, 'Walnut', 1, 3)
for row in range(3):
    for i in range(5):
        c = [[TEAL, CREAM, SEA, CREAM, CLAY], [CREAM, CLAY, CREAM, OCHRE, TEAL], [SEA, CREAM, TEAL, CLAY, CREAM]][row][i]
        rolled_towel((-51 + i * 25.4, 23 + row * 38, 2), 48, 12.2, c, 'z', row * 9 + i)
fluted_pot((46, 122, 0), 13, 18, 'e9dfcd', 24)
leaf_spray((46, 137.5, 0), 24, 17, .6, GREENS, .34, .8, .1, 13)
bottle(-54, 122, 4, 24, 5.6, '7c4a22')
bottle(-39, 122, -4, 19, 5, 'dfe8e2', 'Porcelain', TEAL)
folded_stack((-6, 122, 0), (38, 5.6, 36), [CREAM, SEA, CREAM], 22)
emit('TowelShelf')

for k in range(6):
    z = (k - 2.5) * 10.3
    half = (33.4 ** 2 - min(33, abs(z) + 4.2) ** 2) ** .5
    box((0, 31, z), (half * 2, 4.4, 8.9), TIMBER, 'Teak', 1.2, 3)
ring((0, 29.6, 0), 32.6, 'd9ab7e', 'Teak', 2.2, 56)
for k in range(4):
    a = k * pi / 2 + pi / 4
    tube([(20 * cos(a), 29, 20 * sin(a)), (27.5 * cos(a), 1, 27.5 * sin(a))], lambda v: 3 - .9 * v, 'e6bd90', 'Teak', 14)
ring((0, 12, 0), 24, 'd9ab7e', 'Teak', 1.3, 40)
box((7, 34, -6), (17, 1.8, 12), 'ffffff', 'Slab', .7, rot=(0, .4, 0))
box((7, 36, -6), (12, 3.2, 8), 'dfa38c', 'Gloss', 1.3, 3, rot=(0, .4, 0))
emit('Stool')

fluted_pot((0, 0, 0), 30, 46, 'ece2d2', 34)
tube([(0, 40, 0), (3, 62, 2), (-2, 84, -1)], 2.2, '6b4a2c', 'Matte', 10, steps=5)
leaf_spray((0, 42, 0), 30, 34, .5, GREENS, .36, .62, .3, 17)
emit('FloorPlant')

# ==========================================================================================
# 11. Wall pieces. Origins sit on the wall plane with +Z into the room.
# ==========================================================================================


def painted(p, size, r=.5, dye=BONE):
    box(p, size, dye, 'Enamel', r, pitch=40)


SW, SH = 100, 64
for s in (-1, 1):
    painted((s * (SW - 2.6), 0, -4), (5.2, SH * 2, 11), .8)
    painted((0, s * (SH - 2.6), -4), (SW * 2, 5.2, 11), .8)
    painted((s * (SW + 5), 0, 1.6), (12, SH * 2 + 22, 4.4), 1.2)
    painted((s * (SW + 9.6), 0, 2.8), (3, SH * 2 + 22, 4), 1)
for k in (-1, 1):
    painted((k * SW / 3, 0, -5), (4.6, SH * 2 - 6, 8), .7)
painted((0, 6, -4.6), (SW * 2 - 6, 4.6, 8), .7)
painted((0, SH + 6, 1.8), (SW * 2 + 26, 13, 5), 1.2)
painted((0, SH + 13.4, 3), (SW * 2 + 32, 3.4, 8), 1.2)
box((0, -SH - 3, 8), (SW * 2 + 34, 5, 24), 'ffffff', 'Slab', 1.4, 3, pitch=24)
painted((0, -SH - 9, 2), (SW * 2 + 22, 8, 4), 1.2)
for k in (-1, 1):
    lathe((k * SW / 3 + 5.5, -14, -1.4), [(0, 1.8), (1, 1.6), (2, .9)], BRASS, 'Brass', 14, rot=(pi / 2, 0, 0))
    tube([(k * SW / 3 + 5.5, -14, 1), (k * SW / 3 + 5.5, -24, 1.6)], .8, BRASS, 'Brass', 8)
fluted_pot((-74, -SH - .5, 9), 8, 12, '5f938c', 18)
leaf_spray((-74, -SH + 10, 9), 18, 12, .6, GREENS, .34, .7, .15, 41)
bottle(62, -SH - .5, 9, 16, 4.2, '7c4a22', 'Gloss', CREAM, False)
lathe((76, -SH - .5, 9), [(0, 3.4), (2, 5.6), (7, 6), (11, 3.6), (14, 2), (16, 2.6), (16, 2), (12, 1.4)], 'd9c1a0', 'Porcelain', 28)
for k in range(7):
    a = k * 2.4
    tube([(76, -SH + 12, 9), (76 + 5 * cos(a), -SH + 28 + 5 * sin(k), 9 + 4 * sin(a))], .3, 'a98752', 'Weave', 5)
    ball((76 + 5.2 * cos(a), -SH + 31 + 5 * sin(k), 9 + 4.2 * sin(a)), (3, 7, 3), 'ead9b8', 'Weave', (0, 0, -.2 * cos(a)), 8)
emit('Window', ground=False)

# Softly pleated Roman shade in striped linen, lowered over the top lights.


def shade(u, v):
    folds = 4
    t = v * folds
    k = min(folds - 1, int(t))
    f = t - k
    belly = sin(f * pi * .64) * (3.6 + k * .5)
    return Vector(((u - .5) * 196, SH + 1 - v * 25 - (2.6 * f ** 2 if k < folds - 1 else 0), 5 + belly + .35 * sin(u * 8 + k)))


CLOTH = rgb('e9dcc2')
STRIPE = rgb('5f938c')


def shade_dye(p):
    edge = 98 - abs(p.x)
    if 5 < edge < 8 or 10 < edge < 11.5 or p.y < SH - 21.4:
        return [b / a for a, b in zip(CLOTH, STRIPE)]
    return 1


grid(49, 44, shade, 'e9dcc2', 'Linen', (196, 70), thick=.5, shade=shade_dye)
tube([(-99, SH + 3, 4), (99, SH + 3, 4)], 1.5, BRASS, 'Brass', 12)
tube([(90, SH - 22, 7), (90, SH - 58, 7)], .3, 'e6d3ad', 'Weave', 5)
ball((90, SH - 60, 7), (2.8, 5, 2.8), BRASS, 'Brass', seg=12)
emit('RomanShade', ground=False)

# Heated towel ladder.
for x in (-27, 27):
    tube([(x, 62, 9), (x, 212, 9)], 1.7, BRASS, 'Brass', 14)
    for y in (74, 198):
        lathe((x, y, 0), [(0, 3.2), (.8, 3.2), (1.4, 1.4), (9, 1.4)], BRASS, 'Brass', 18, rot=(pi / 2, 0, 0))
    ball((x, 213, 9), (4.6, 4.6, 4.6), BRASS, 'Brass', seg=16)
for y in (70, 84, 98, 112, 136, 150, 164, 188, 202):
    tube([(-27, y, 9), (27, y, 9)], 1.15, BRASS, 'Brass', 12)
draped_towel(0, 202, 9, 48, 54, 38, TEAL, CREAM, 1)
draped_towel(1, 136, 9, 46, 48, 34, CLAY, CREAM, 2)
emit('TowelLadder', ground=False)

# Walnut peg rail with a waffle robe and hand towel.
box((0, 178, 2), (124, 13, 3.4), WOOD, 'Walnut', 1, 3)
for x in (-44, 0, 44):
    lathe((x, 178, 3), [(0, 2.6), (.8, 2.6), (1.4, 1.2), (8, 1.1), (9, 2.4), (11, 2.6), (12, 0)], BRASS, 'Brass', 20, rot=(pi / 2, 0, 0))


def robe(u, v):
    a = u * tau
    y = 176 - v * 104
    wide = 5 + 19 * min(1, (v * 4.5) ** .8) + 5 * v
    fold = 1.6 * sin(a * 6 + 1) * min(1, v * 2) + .8 * sin(a * 11 + 3)
    return Vector((-44 + (wide + fold * .5) * cos(a), y, 8 + (4.8 + fold * .5 + 1.8 * v) * sin(a)))


grid(96, 40, robe, 'f4ecdc', 'Terry', (120, 104), closed=True, crease=180)
for s in (-1, 1):
    grid(20, 30, lambda u, v: Vector((-44 + s * (19 + 9 * v) + 5.6 * cos(u * tau), 158 - v * 62 + 2 * cos(u * tau) * s, 9 + 4.8 * sin(u * tau) + .5 * sin(v * 20))),
         'f4ecdc', 'Terry', (36, 62), closed=True, crease=180)
    tube([(-44 + s * 2, 175, 13.5), (-44 + s * 6.5, 150, 16), (-44 + s * 1.5, 116, 16.4), (-44 - s * 2, 76, 17.4)], 2.3, 'e8dcc4', 'Terry', 10, steps=6)
tube([(-66, 116, 9), (-56, 115, 16), (-44, 114, 17.6), (-32, 115, 16), (-22, 116, 9)], 1.9, SEA, 'Terry', 10, steps=5)
for s in (-1, 1):
    tube([(-44, 114, 18.4), (-44 + s * 4, 104, 19), (-44 + s * 5, 88, 18.6)], 1.6, SEA, 'Terry', 8, steps=4)
draped_towel(22, 172, 8, 30, 66, 8, SEA, CREAM, 6)
lathe((44, 148, 12), [(0, 0), (1, 5), (5, 8), (10, 7.6), (14, 4), (16, 0)], 'e7c98f', 'Terry', 20, flute=10, depth=.6)
tube([(44, 164, 12), (42, 172, 12), (44, 178, 12), (46, 172, 12), (44, 164, 12)], .4, 'f1e6cf', 'Weave', 6, steps=4)
emit('PegRail', ground=False, turns=True)

# Six-panel walnut door with its painted casing, origin at the floor.
for s in (-1, 1):
    painted((s * 57, 114, 2), (11, 228, 5), 1.4)
    painted((s * 60.6, 114, 3.4), (3, 230, 4), 1)
    box((s * 45, 111, 2.7), (13, 220, 3), 'ffc18e', 'Walnut', .6, grain=1)
    for y, h in ((43, 51), (109, 57), (179, 59)):
        x = 21.2 * s
        box((x, y, 1.9), (32.6, h, 1.4), 'c98f66', 'Walnut', .4, grain=1)
        box((x, y, 2.9), (25, h - 8, 2.1), 'f2b688', 'Walnut', 1, 3, grain=1)
painted((0, 232, 2), (126, 12, 6), 1.4)
painted((0, 239, 3.4), (132, 3, 9), 1.2)
box((0, 111, .8), (103, 221, 1.2), '7a563f', 'Walnut', .2)
box((0, 111, 2.65), (9, 220, 3), 'ffbf88', 'Walnut', .5, grain=1)
for y, h in ((9, 16), (74.5, 10.5), (143.5, 10.5), (215, 12)):
    box((0, y, 2.7), (77, h, 3), 'ffbf88', 'Walnut', .5)
box((43, 104, 4.6), (6, 22, 1), BRASS, 'Brass', .4)
lathe((43, 108, 4.6), [(0, 1.4), (4, 1.2), (5, 2.8), (7.6, 3.4), (9.4, 2.6), (10, 0)], BRASS, 'Brass', 24, rot=(pi / 2, 0, 0))
box((0, 1, 3), (104, 2, 14), 'ffffff', 'Slab', .6)
emit('Door', turns=True)

# Towel console for the rooms next door.
for y in (14, 62):
    box((0, y, 0), (150, 5, 52), WOOD, 'Walnut', 1.2, 3)
for x in (-68, 68):
    for z in (-19, 19):
        tube([(x, 60, z), (x * 1.03, 0, z * 1.15)], lambda v: 3 - 1.2 * v, WOOD, 'Walnut', 12)
for i, c in enumerate([CREAM, TEAL, CREAM, CLAY]):
    rolled_towel((-40 + i * 27, 29.4, 0), 46, 12.6, c, 'z', 90 + i)
folded_stack((-36, 64.5, 0), (52, 7, 38), [CREAM, SEA, CREAM, CLAY], 33)
fluted_pot((40, 64.5, 0), 13, 18, '5f938c', 22)
leaf_spray((40, 80, 0), 22, 19, .55, GREENS, .34, .7, .2, 27)
emit('Console')

# ==========================================================================================
# Export
# ==========================================================================================
for obj in assets.values():
    obj.hide_render = False
    used = {p.material_index for p in obj.data.polygons}
    for i in reversed(range(len(obj.data.materials))):
        if i not in used:
            obj.data.materials.pop(index=i)
bpy.ops.object.select_all(action='DESELECT')
for obj in assets.values():
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out / 'interior.glb'), export_format='GLB', use_selection=True,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_yup=True,
                          export_cameras=False, export_lights=False, export_tangents=False)


def pack(path):
    """Store normals as 16-bit integers (KHR_mesh_quantization). Three.js reads them natively."""
    data = path.read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    doc, blob = json.loads(data[20:20 + size]), data[28 + size:]
    normals = {p['attributes']['NORMAL'] for m in doc['meshes'] for p in m['primitives']}
    chunks, views, at = [], [], 0
    for i, acc in enumerate(doc['accessors']):
        view = doc['bufferViews'][acc['bufferView']]
        raw = blob[view.get('byteOffset', 0):view.get('byteOffset', 0) + view['byteLength']]
        new = {k: v for k, v in view.items() if k in ('target',)}
        if i in normals:
            n = np.frombuffer(raw, '<f4').reshape(-1, 3)
            q = np.zeros((len(n), 4), '<i2')
            q[:, :3] = np.round(np.clip(n, -1, 1) * 32767)
            raw = q.tobytes()
            acc.update(componentType=5122, normalized=True)
            new['byteStride'] = 8
        raw += b'\0' * (-len(raw) % 4)
        acc['bufferView'] = len(views)
        views.append({**new, 'buffer': 0, 'byteOffset': at, 'byteLength': len(raw)})
        chunks.append(raw)
        at += len(raw)
    doc['bufferViews'], doc['buffers'] = views, [{'byteLength': at}]
    for key in ('extensionsUsed', 'extensionsRequired'):
        doc[key] = doc.get(key, []) + ['KHR_mesh_quantization']
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    path.write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + at) + struct.pack('<II', len(text), 0x4E4F534A)
                     + text + struct.pack('<II', at, 0x004E4942) + b''.join(chunks))


pack(out / 'interior.glb')
print('GLB', (out / 'interior.glb').stat().st_size)

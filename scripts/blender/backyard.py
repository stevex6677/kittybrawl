"""Blender 5.3 script to build photorealistic Sunny Backyard 3D assets.
Run with:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python scripts/blender/backyard.py

Coordinate convention:
  1 unit = 1 Three.js world unit (cm). Y up, +Z toward south/camera.
  Vertices stored as (x, -z, y) in Blender so glTF export_yup=True yields exact Three.js (x, y, z).
"""
import bpy
import bmesh
from math import pi, tau, sin, cos, sqrt, atan2, exp
from mathutils import Vector, Euler
from pathlib import Path
from random import Random

bpy.ops.wm.read_factory_settings(use_empty=True)
public = Path(__file__).resolve().parents[2] / 'public'
out = public / 'models/backyard'
out.mkdir(exist_ok=True, parents=True)

rng = Random(2026)
rnd = rng.uniform
V = Vector

materials = {}
MAT_SPECS = [
    ('Cedar',       0.78, 0.0),
    ('Bark',        0.94, 0.0),
    ('Heartwood',   0.78, 0.0),
    ('Stone',       0.84, 0.0),
    ('PaintedWood', 0.62, 0.0),
    ('Linen',       0.92, 0.0),
    ('Gingham',     0.88, 0.0),
    ('Terracotta',  0.74, 0.0),
    ('Soil',        0.96, 0.0),
    ('Iron',        0.44, 0.68),
    ('Brass',       0.28, 0.82),
    ('Enamel',      0.28, 0.38),
    ('Hose',        0.48, 0.06),
    ('Glass',       0.08, 0.18),
    ('GlassGlow',   0.20, 0.0),
    ('Leaf',        0.82, 0.0),
    ('Botany',      0.72, 0.0),
]
for name, rough, metal in MAT_SPECS:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (1, 1, 1, 1)
    mat.roughness = rough
    mat.metallic = metal
    materials[name] = mat


def rgb(code):
    return tuple((int(code[i:i + 2], 16) / 255.0) ** 2.2 for i in (0, 2, 4))


verts, faces, attrs, surfaces = [], [], [], []


def vertex(p, uv, dye, light=1.0):
    x, y, z = p
    verts.append((x, -z, y))
    attrs.append((uv, tuple(min(1.0, max(0.0, c * light)) for c in dye) + (1.0,)))
    return len(verts) - 1


def face(ids, finish, smooth=False):
    faces.append(ids)
    surfaces.append((finish, smooth))


def emit(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    slots = list(dict.fromkeys(s for s, _ in surfaces))
    for s in slots:
        mesh.materials.append(materials[s])
    for poly, (s, smooth) in zip(mesh.polygons, surfaces):
        poly.material_index = slots.index(s)
        poly.use_smooth = smooth
    uv_layer = mesh.uv_layers.new()
    tint = mesh.color_attributes.new('Tint', 'BYTE_COLOR', 'CORNER')
    for loop in mesh.loops:
        uv_layer.data[loop.index].uv, tint.data[loop.index].color = attrs[loop.vertex_index]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0005)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for a in (verts, faces, attrs, surfaces):
        a.clear()
    return obj


# ---------------------------------------------------------------------------
# Reusable Architectural, Carpentry, Upholstery & Botanical Primitives
# ---------------------------------------------------------------------------

def board(center, size, dye='f5d4aa', bevel=0.7, rot=(0, 0, 0), mat='Cedar', shade=1.0, uv_scale=120.0):
    """Chamfered timber/stone board with long-grain UVs and subtle underside/edge contact AO."""
    major = max(range(3), key=lambda i: size[i])
    a, b = (major + 1) % 3, (major + 2) % 3
    l, w, h = size[major] / 2.0, size[a] / 2.0, size[b] / 2.0
    r = min(bevel, l * 0.45, w * 0.45, h * 0.45)
    basis = Euler(rot).to_matrix()
    start = V(center)
    tone = rgb(dye)
    u0, v0 = rnd(0, 1), rnd(0, 1)
    rings = []
    for x, inset in [(-l, r * 0.72), (-l + r, 0.0), (l - r, 0.0), (l, r * 0.72)]:
        ring = []
        for j in range(4):
            sa, sb = [(1, 1), (-1, 1), (-1, -1), (1, -1)][j]
            for k in range(2):
                side = (j + k) % 2
                p = V((0, 0, 0))
                p[major] = x
                p[a] = sa * (w - (r if side == 0 else inset))
                p[b] = sb * (h - (r if side == 1 else inset))
                wp = basis @ p
                tint = (0.78 if inset else 1.0) * (0.74 if wp.y < -0.1 else 1.0)
                ring.append(vertex(start + wp, (u0 + x / uv_scale, v0 + (p[a] + p[b]) / (uv_scale * 0.75)), tone, tint * shade))
        rings.append(ring)
    face(rings[0], mat)
    face(rings[-1], mat)
    for row, nxt in zip(rings, rings[1:]):
        for k in range(8):
            j = (k + 1) % 8
            face((row[k], row[j], nxt[j], nxt[k]), mat)


def grid(nx, ny, point_fn, dye, mat='Linen', width=100.0, height=100.0, smooth=True):
    """Parametric quad surface. point_fn(u, v) -> ((x, y, z), ao)."""
    tone = rgb(dye)
    start = len(verts)
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            pt, ao = point_fn(u, v)
            vertex(pt, (u * width / 110.0, v * height / 110.0), tone, ao)
            if i and j:
                k = start + j * (nx + 1) + i
                face((k - nx - 2, k - nx - 1, k, k - 1), mat, smooth)


def sweep(path, radii, dye, mat='Iron', n=10, closed=False, shade=1.0):
    path = [V(p) for p in path]
    normal = V((0, 0, 1))
    tone = rgb(dye)
    rings = []
    for j, p in enumerate(path):
        axis = (path[min(j + 1, len(path) - 1)] - path[max(j - 1, 0)])
        if axis.length < 1e-6:
            axis = V((0, 1, 0))
        else:
            axis.normalize()
        if abs(normal.dot(axis)) > 0.98:
            normal = V((0, 1, 0)) if abs(axis.y) < 0.98 else V((1, 0, 0))
        b = axis.cross(normal).normalized()
        normal = b.cross(axis)
        radius = radii[j] if isinstance(radii, (list, tuple)) else radii
        ring = []
        for i in range(n + 1):
            t = tau * i / n
            pt = p + radius * (cos(t) * normal + sin(t) * b)
            ring.append(vertex(pt, (i / n, j / max(1, len(path) - 1)), tone, shade))
        if rings:
            prev = rings[-1]
            for i in range(n):
                face((prev[i], prev[i + 1], ring[i + 1], ring[i]), mat, True)
        rings.append(ring)
    if not closed and len(rings) >= 2:
        face(rings[0][:-1], mat)
        face(rings[-1][:-1], mat)


def lathe(origin, profile, dye, mat='Terracotta', n=28, flutes=0, flute_amp=0.0, shade=1.0, uv_scale=80.0):
    ox, oy, oz = origin
    tone = rgb(dye)
    rings = []
    h0 = profile[0][0]
    for j, (h, r) in enumerate(profile):
        ring = []
        for i in range(n + 1):
            a = tau * i / n
            rib = cos(flutes * a) if flutes else 0.0
            rad = max(0.0, r + flute_amp * rib)
            ao = shade * (0.86 + 0.14 * rib) * (0.78 + 0.22 * min(1.0, (h - h0) / max(1.0, profile[-1][0] - h0)))
            ring.append(vertex((ox + rad * cos(a), oy + h, oz + rad * sin(a)),
                               (i / n * max(1.0, r * tau / uv_scale), (h - h0) / uv_scale), tone, ao))
        if rings:
            prev = rings[-1]
            for i in range(n):
                face((prev[i], prev[i + 1], ring[i + 1], ring[i]), mat, True)
        rings.append(ring)


def stud(x, y, z, r=1.0, mat='Iron', dye='3c4047'):
    sweep([(x, y, z), (x, y, z + r * 0.55)], [r, r * 0.72], dye, mat, 8)


def hoop(center, r, thick, dye, mat='Brass', n=32, axis='y'):
    cx, cy, cz = center
    pts = []
    for i in range(n + 1):
        a = tau * i / n
        if axis == 'y':
            pts.append((cx + r * cos(a), cy, cz + r * sin(a)))
        elif axis == 'x':
            pts.append((cx, cy + r * cos(a), cz + r * sin(a)))
        else:
            pts.append((cx + r * cos(a), cy + r * sin(a), cz))
    sweep(pts, thick, dye, mat, 8, closed=True)


def cushion(center, size, radius, dye, bulge=1.5, mat='Linen', tuft_xs=()):
    """Sculpted upholstered outdoor cushion with rolled seams, compression creases & optional button tufts."""
    half = V(size) * 0.5
    cvec = V(center)
    for axis in range(3):
        a, b = (axis + 1) % 3, (axis + 2) % 3
        for sign in (-1, 1):
            def panel(u, v):
                s, t = -cos(pi * u), -cos(pi * v)
                p = V((0, 0, 0))
                p[axis], p[a], p[b] = sign * half[axis], s * half[a], t * half[b]
                q = V(max(-h + radius, min(h - radius, x)) for h, x in zip(half, p))
                d = p - q
                pos = q + (d.normalized() * radius if d.length > 1e-6 else V((0, 0, 0)))
                loft = (1.0 - s * s) * (1.0 - t * t)
                fold = (sin(s * 22 + t * 4) + sin(t * 18 + s * 5)) * exp(-loft * 5.5)
                depth = 0.0
                if tuft_xs and axis == 1 and sign > 0:
                    for tx in tuft_xs:
                        depth += exp(-(((s - tx) ** 2) * 58.0 + (t ** 2) * 28.0))
                pos[axis] += sign * (bulge * (loft ** 0.55) * (1.0 + fold * 0.35) - depth * 2.0)
                crease = 0.0
                if bulge > 0 and axis == 1 and sign > 0:
                    wave = s * 30.0 + 1.8 * sin(s * 12.0) + t * 5.0
                    crease = exp(-loft * 4.5) * (0.45 + 0.45 * cos(t * 7 + s * 5)) * max(0.0, cos(wave)) ** 3
                    pos[axis] -= sign * bulge * 0.42 * crease
                ao = (1.0 - 0.16 * crease) * (1.0 - 0.34 * depth) * (0.82 + 0.18 * (loft ** 0.3) if bulge else 1.0)
                if axis == 1 and sign < 0:
                    ao *= 0.65
                return pos + cvec, ao
            n = 18 if (axis == 1 and sign > 0 and bulge > 0) else 8
            grid(n, n, panel, dye, mat, size[a], size[b], True)


def welt_rect(cx, cy, cz, w, d, rad, thickness, dye, mat='Linen'):
    pts = []
    for k in range(4):
        for i in range(6):
            angle = pi * 0.5 * (k + i / 5.0)
            pts.append((
                cx + (1 if k in (0, 3) else -1) * (w / 2.0 - rad) + rad * cos(angle),
                cy,
                cz + (1 if k < 2 else -1) * (d / 2.0 - rad) + rad * sin(angle),
            ))
    sweep(pts + [pts[0]], thickness, dye, mat, 6, closed=True)


def leaf_quad(origin, direction, width, dye, light=1.0, mat='Leaf'):
    """Single veined arched botanical leaf quad (4 tris) mapped [0..1] petiole-to-tip."""
    o = V(origin)
    d = V(direction)
    col = rgb(dye)
    across = V((-d.z, 0.22 * d.length, d.x))
    if across.length < 1e-5:
        across = V((1, 0, 0))
    across = across.normalized() * width
    mid = o + d * 0.46 + V((0, width * 0.36, 0))
    k = vertex(o, (0.0, 0.5), col, 0.48 * light)
    vertex(mid - across, (0.42, 0.0), col, 0.90 * light)
    vertex(mid + V((0, width * 0.16, 0)), (0.42, 0.5), col, 1.12 * light)
    vertex(mid + across, (0.42, 1.0), col, 0.78 * light)
    vertex(o + d, (1.0, 0.5), col, 1.02 * light)
    for tri in [(0, 1, 2), (0, 2, 3), (2, 1, 4), (2, 4, 3)]:
        face(tuple(k + idx for idx in tri), mat, True)


def blade(origin, direction, width, bow, dye, n=4, mat='Botany'):
    """Curved V-folded foliage blade with darker base & sunlit tip."""
    o, d = V(origin), V(direction)
    lateral = V((-d.z, 0, d.x))
    if lateral.length < 1e-5:
        lateral = V((1, 0, 0))
    lateral.normalize()
    tone = rgb(dye)
    for j in range(n + 1):
        t = j / n
        w = width * (0.06 + 0.94 * (sin(pi * t) ** 0.72))
        p = o + t * d + V((0, bow * sin(pi * t), 0))
        for i in [-1, 0, 1]:
            k = vertex(
                p + i * w * lateral + V((0, abs(i) * w * 0.30, 0)),
                (i * 0.5 + 0.5, t),
                tone,
                (0.38 + 0.74 * (t ** 0.58)) * (1.15 if i == 0 else 0.88),
            )
            if i != -1 and j:
                face((k - 4, k - 3, k, k - 1), mat, True)


def flower_blossom(center, radius, palette, center_dye='f2b838', petals=6):
    """Sculpted multi-petal flower blossom (geranium / rose / daisy)."""
    o = V(center)
    for j in range(petals):
        a = j * tau / petals + rnd(-0.14, 0.14)
        tilt = rnd(0.25, 0.55)
        dye = rng.choice(palette)
        blade(o, (cos(a) * radius, radius * tilt, sin(a) * radius), radius * 0.44, radius * 0.16, dye, 2, 'Botany')
    # Warm stamen bud
    sweep([o, o + V((0, radius * 0.28, 0))], [radius * 0.24, radius * 0.12], center_dye, 'Botany', 6)


def hydrangea_dome(center, radius, palette, florets=11):
    """Botanical hydrangea umbel built from tiny 4-petal florets rather than spheres."""
    c = V(center)
    for i in range(florets):
        phi = i * 2.39996
        y = 0.15 + 0.85 * (i / max(1, florets - 1))
        rr = sqrt(max(0.0, 1.0 - y * y)) * radius * rnd(0.75, 1.05)
        pos = c + V((cos(phi) * rr, y * radius * 0.72, sin(phi) * rr))
        r_f = radius * rnd(0.34, 0.48)
        dye = rng.choice(palette)
        for p in range(4):
            a = phi + p * pi * 0.5
            blade(pos, (cos(a) * r_f, r_f * 0.28, sin(a) * r_f), r_f * 0.52, r_f * 0.14, dye, 2, 'Botany')


def sculpted_trunk(radius_top, radius_bot, height, root_count=6, cut_top=False, limbs=False):
    """Organically fluted gnarled tree trunk with root buttresses and bark AO."""
    rings = []
    count = 48
    roots = [i * tau / root_count + rnd(-0.16, 0.16) for i in range(root_count)]
    steps = [0.0, 0.05, 0.13, 0.24, 0.38, 0.55, 0.72, 0.86, 0.95, 1.0]
    for j, t in enumerate(steps):
        ring = []
        base_r = radius_bot * (1.0 - t) + radius_top * t
        for i in range(count + 1):
            a = i * tau / count
            flute = 0.068 * cos(a * 7 + sin(t * 3.5)) + 0.042 * sin(a * 15 + t * 4.2) + 0.018 * cos(21 * a - t * 5)
            root_inf = sum(exp(-34.0 * (1.0 - cos(a - b))) for b in roots)
            flare = ((1.0 - t) ** 4.2) * (0.08 + 0.36 * root_inf)
            r = base_r * (0.96 + flare + flute * (1.0 - 0.45 * t))
            sway_x = radius_top * 0.07 * sin(t * 3.8)
            sway_z = radius_top * 0.06 * cos(t * 4.5)
            x = r * cos(a) + sway_x
            z = r * sin(a) + sway_z
            light = (0.48 + 0.52 * (t ** 0.35)) * (1.0 + flute * 1.9) * (0.76 if j == len(steps) - 1 and cut_top else 1.0)
            ring.append(vertex((x, t * height, z), (i / count * 2.2, t * height / 88.0), rgb('fff2e2'), light))
        if rings:
            for i in range(count):
                face([rings[-1][i], rings[-1][i + 1], ring[i + 1], ring[i]], 'Bark', True)
        rings.append(ring)

    # Exposed surface roots gripping the soil/deck
    for a in roots:
        dr = rnd(-0.18, 0.18)
        reach = radius_bot * rnd(1.22, 1.48)
        path = [
            (cos(a + dr * t) * (radius_bot * 0.65 + (reach - radius_bot * 0.65) * t),
             max(0.5, radius_bot * (0.42 * (1.0 - t ** 0.65))),
             sin(a + dr * t) * (radius_bot * 0.65 + (reach - radius_bot * 0.65) * t))
            for t in [0.0, 0.2, 0.45, 0.72, 1.0]
        ]
        sweep(path, [radius_bot * k for k in [0.22, 0.24, 0.18, 0.12, 0.05]], 'ead9c2', 'Bark', 10)

    if cut_top:
        center = vertex((0, height, 0), (0.5, 0.5), rgb('fff4e0'), 1.0)
        edge = []
        for k in rings[-1]:
            bx, bz_neg, by = verts[k]
            z = -bz_neg
            edge.append(vertex((bx, height, z), (0.5 + bx / (2.08 * radius_top), 0.5 + z / (2.08 * radius_top)), rgb('f5ddbe'), 0.94))
        for i in range(count):
            face((center, edge[i], edge[i + 1]), 'Heartwood', False)

    if limbs:
        bough_specs = [
            (0.42, 46, 36, 11.5, 5.2),
            (2.38, 44, 34, 10.5, 4.8),
            (-1.62, 42, 32, 10.0, 4.5),
            (1.35, 34, 28, 8.2, 3.8),
        ]
        for ang, dx, dy, r0, r1 in bough_specs:
            p0 = (cos(ang) * radius_top * 0.35, height * 0.84, sin(ang) * radius_top * 0.35)
            p1 = (cos(ang) * (radius_top * 0.7 + dx * 0.48), height * 0.96 + dy * 0.48, sin(ang) * (radius_top * 0.7 + dx * 0.48))
            p2 = (cos(ang) * (radius_top * 0.7 + dx), height * 0.98 + dy, sin(ang) * (radius_top * 0.7 + dx))
            sweep([p0, p1, p2], [r0, (r0 + r1) * 0.55, r1], 'eddcc5', 'Bark', 10)


# ===========================================================================
# 1. YARD TREE TRUNK & SWAYING LEAFY CROWN (obs: 96x96 ref)
# ===========================================================================
sculpted_trunk(17.5, 29.0, 108.0, root_count=6, cut_top=False, limbs=True)
# Small fern / moss accent tucked in the root hollows
for i in range(18):
    a = i * 2.4
    r = rnd(24, 33)
    blade((cos(a) * r, 1.5, sin(a) * r), (cos(a) * rnd(7, 13), rnd(4, 10), sin(a) * rnd(7, 13)),
          rnd(1.8, 3.2), rnd(2.5, 5.0), rng.choice(['4b7336', '6d943c', '385e2a', '7ea346']), 3)
emit('YardTreeTrunk')

# Lush botanical oak/maple canopy (unit sphere radius ~1.0, scaled in Three.js)
for i in range(112):
    a = i * 2.39996
    y = rnd(-0.62, 1.0)
    r = sqrt(max(0.0, 1.0 - y * y))
    d = V((r * cos(a), y * 0.78, r * sin(a)))
    tip = d * rnd(0.72, 1.15)
    for j in range(3):
        for s in (-1, 1):
            t = 0.28 + j * 0.28
            theta = a + s * rnd(0.50, 1.35)
            length = rnd(0.24, 0.40)
            direction = V((cos(theta) * length, rnd(-0.08, 0.16) + y * 0.12, sin(theta) * length))
            if t < 0.55 or y < 0.0:
                tone = rng.choice(['527a38', '426b30', '648c42', '4b7536'])
            else:
                tone = rng.choice(['8cb354', 'a6c462', '769e46', 'b5cc6c', '689440'])
            origin = tip * t
            light = (0.34 + 0.68 * t) * (0.68 + 0.44 * max(0.0, y + 0.35))
            leaf_quad(origin, direction, rnd(0.11, 0.165), tone, light, 'Leaf')
# Subtle warm cream blossoms tucked in sunlit outer boughs
for i in range(9):
    a = i * 2.39996 + 0.5
    y = rnd(0.18, 0.78)
    r = sqrt(max(0.0, 1.0 - y * y)) * 1.02
    flower_blossom((r * cos(a), y * 0.78, r * sin(a)), 0.085, ['fff4d8', 'ffe8bc', 'fffaf0'], 'e8b038', 5)
emit('TreeCrown')


# ===========================================================================
# 2. TREE STUMP (obs: 84x84, surfaceHeight = 32)
# ===========================================================================
sculpted_trunk(36.8, 41.0, 32.0, root_count=7, cut_top=True, limbs=False)
# Velvety moss blades around root crevices
for i in range(28):
    a = rnd(-2.4, -0.5) if i < 16 else rnd(0.6, 2.2)
    r = rnd(33, 43)
    blade((cos(a) * r, 0.8, sin(a) * r), (cos(a) * rnd(5, 10), rnd(3, 8), sin(a) * rnd(5, 10)),
          rnd(1.5, 2.6), rnd(1.5, 3.2), rng.choice(['5d8d39', '78a646', '426d2a']), 3)
# Layered polypore bracket shelf fungi on the sunlit front-east bark
for fy, fs, fang in [(11.5, 1.0, 0.42), (16.5, 0.76, 0.54), (14.2, 0.58, 0.22)]:
    fx, fz = cos(fang) * 37.5, sin(fang) * 37.5
    lathe((fx, fy - 1.2, fz), [(0, 1.2), (0.8, 5.4 * fs), (1.8, 7.6 * fs), (2.5, 6.4 * fs), (2.8, 0.0)],
          'c47444', 'Botany', 16, 0, 0, 0.96)
    lathe((fx, fy - 1.6, fz), [(0, 0.0), (0.4, 5.2 * fs), (0.9, 6.8 * fs)], 'ecd2a6', 'Botany', 14, 0, 0, 0.82)
emit('TreeStump')


# ===========================================================================
# 3. GARDEN POTTING CABINET (obs: 112x86, height ~88 + props)
# ===========================================================================
cw, cd = 112.0, 86.0
sage_base = '6e9c7d'
sage_trim = '82b090'
sage_deep = '487058'
# Raised cedar feet & lower plinth rail
for sx in (-cw / 2 + 9, cw / 2 - 9):
    for sz in (-cd / 2 + 9, cd / 2 - 9):
        board((sx, 5.5, sz), (10, 11, 10), '9d6844', 1.0, mat='Cedar')
# Main carcass with recessed side paneling
board((0, 44, 0), (cw - 6, 68, cd - 6), sage_base, 1.4, mat='PaintedWood')
for s in (-1, 1):
    # Corner vertical stiles
    for sz in (-cd / 2 + 5, cd / 2 - 5):
        board((s * (cw / 2 - 5), 44, sz), (8, 70, 8), sage_trim, 0.9, mat='PaintedWood')
    # Side vertical paneling boards
    for j in range(5):
        pz = -cd / 2 + 16 + j * ((cd - 32) / 4.0)
        board((s * (cw / 2 - 2.6), 44, pz), (2.2, 58, 12.5), sage_deep, 0.4, mat='PaintedWood')
# Top & bottom front rails
board((0, 76, cd / 2 - 3.5), (cw - 6, 6, 5), sage_trim, 0.8, mat='PaintedWood')
board((0, 13, cd / 2 - 3.5), (cw - 6, 6, 5), sage_trim, 0.8, mat='PaintedWood')
# Double louvered shutter doors
door_w = (cw - 22) / 2.0
for s in (-1, 1):
    dx = s * (door_w / 2.0 + 2.5)
    fz = cd / 2 - 1.5
    board((dx, 44.5, fz - 0.5), (door_w, 56, 3.2), sage_deep, 0.6, mat='PaintedWood')
    # Door perimeter stiles & rails
    for ds in (-1, 1):
        board((dx + ds * (door_w / 2 - 3), 44.5, fz + 1.2), (5.5, 56, 3.0), sage_trim, 0.6, mat='PaintedWood')
        board((dx, 44.5 + ds * 25.5, fz + 1.2), (door_w, 5.5, 3.0), sage_trim, 0.6, mat='PaintedWood')
    # Angled louvered slats
    for ly in range(24, 66, 6):
        board((dx, ly, fz + 1.6), (door_w - 11, 4.2, 2.2), sage_trim, 0.35, (-0.32, 0, 0), mat='PaintedWood')
    # Forged iron strap hinges
    for hy in (25, 64):
        board((dx + s * (door_w / 2 - 5.5), hy, fz + 2.8), (11, 2.8, 1.4), '34383d', 0.25, mat='Iron')
        stud(dx + s * (door_w / 2 - 8.5), hy, fz + 3.4, 0.85, 'Iron', '34383d')
        stud(dx + s * (door_w / 2 - 3.0), hy, fz + 3.4, 0.85, 'Iron', '34383d')
    # Turned brass cabinet knob
    lathe((s * 5.8, 45, fz + 1.5), [(0, 1.5), (1.0, 1.5), (1.6, 2.8), (2.4, 3.1), (3.0, 2.2), (3.3, 0)], 'e8be66', 'Brass', 14)
# Heavy beveled bluestone/slate potting worktop + low backsplash curb
board((0, 82.5, 0), (cw + 8, 8.5, cd + 8), 'd2cec2', 1.8, mat='Stone', uv_scale=85.0)
board((0, 89.0, -cd / 2 - 0.5), (cw + 6, 5.5, 5.0), 'c6c1b4', 1.1, mat='Stone', uv_scale=85.0)

# Sculpted terracotta herb pot + blooming rosemary on left counter
pot_x, pot_z = -28.0, -4.0
lathe((pot_x, 86.7, pot_z),
      [(0, 0), (0, 9.5), (2, 10.2), (14, 13.8), (15.5, 14.2), (16, 15.6), (19.8, 15.8), (20.2, 13.5), (19.5, 12.6), (16.5, 12.2)],
      'cc6b47', 'Terracotta', 28, 24, 0.14)
lathe((pot_x, 86.7, pot_z), [(17.0, 0), (17.2, 12.0), (18.2, 11.4)], 'ebd8c6', 'Soil', 18)
for i in range(34):
    a = i * 2.39996
    rr = rnd(1.0, 9.5)
    ox, oz = pot_x + cos(a) * rr, pot_z + sin(a) * rr
    blade((ox, 104.2, oz), (cos(a) * rnd(5, 12), rnd(8, 16), sin(a) * rnd(5, 12)),
          rnd(1.3, 2.3), rnd(2.0, 4.5), rng.choice(['567d43', '78a156', '3f6231', '8ab063']), 3)
for i in range(5):
    a = i * 1.25
    flower_blossom((pot_x + cos(a) * 6, 116 + rnd(-2, 3), pot_z + sin(a) * 6), 3.4, ['b296f0', 'd2c2ff', '987ce0'], 'fff2aa', 5)

# Stacked clay saucers + garden hand trowel in center
lathe((0, 86.7, -14), [(0, 0), (0, 8.2), (1.5, 9.4), (3.2, 9.8), (3.4, 8.6), (1.4, 7.6), (1.4, 0)], 'c86948', 'Terracotta', 20)
lathe((0, 90.0, -14), [(0, 0), (0, 7.6), (1.5, 8.8), (3.0, 9.2), (3.2, 8.0), (1.2, 7.0), (1.2, 0)], 'd47552', 'Terracotta', 20)
# Hand trowel resting on counter
sweep([(-4, 88.4, 14), (7, 88.6, 17)], [1.5, 1.3], 'b87c4a', 'Cedar', 8)
board((13, 88.2, 18.6), (11, 1.4, 5.2), '596068', 0.4, (0, -0.26, 0), mat='Iron')

# Classic galvanized-teal watering can with bail handle, spout & perforated brass rose
cx_can, cz_can = 24.0, 4.0
lathe((cx_can, 86.7, cz_can),
      [(0, 0), (0, 12.2), (1, 12.5), (17.5, 10.6), (18.5, 10.9), (19.4, 10.2), (19.4, 7.5), (18.2, 7.2), (18.2, 0)],
      '4fa8a0', 'Enamel', 26)
# Back loop handle & top bail
sweep([(cx_can + 11.2, 90.5, cz_can), (cx_can + 17.8, 93.5, cz_can), (cx_can + 18.6, 101.0, cz_can), (cx_can + 10.5, 104.5, cz_can)],
      1.35, '439690', 'Enamel', 8)
sweep([(cx_can + 9.2, 105.5, cz_can), (cx_can + 5.0, 113.0, cz_can), (cx_can - 4.0, 113.0, cz_can), (cx_can - 9.2, 105.5, cz_can)],
      1.2, '439690', 'Enamel', 8)
# Tapered spout + brass sprinkler rose
sweep([(cx_can - 10.5, 91.5, cz_can + 2), (cx_can - 21.5, 102.5, cz_can + 5), (cx_can - 25.5, 107.2, cz_can + 6)],
      [3.4, 2.2, 1.6], '489c94', 'Enamel', 10)
sweep([(cx_can - 25.5, 107.2, cz_can + 6), (cx_can - 28.2, 109.8, cz_can + 6.8)],
      [1.8, 4.6], 'e4ba5c', 'Brass', 12)

# Coiled dark-green garden hose hung on cast-iron bracket on west cabinet side
board((-cw / 2 - 2.5, 58, 0), (5, 7, 16), '32363b', 0.8, mat='Iron')
for i in range(4):
    hoop((-cw / 2 - 5.2 - i * 2.4, 44, 0), 13.5 + i * 1.3, 2.1, '2c7a48', 'Hose', 24, axis='x')
sweep([(-cw / 2 - 12, 31, 6), (-cw / 2 - 12, 26, 9)], [2.0, 1.4], 'e2b85a', 'Brass', 8)
emit('GardenCabinet')


# ===========================================================================
# 4. DECK BENCH WITH SCULPTED LINEN CUSHION (obs: 136x58, surfaceHeight = 34)
# ===========================================================================
bw, bd, btop = 136.0, 58.0, 34.0
# Tapered mortised teak legs + H-stretcher rails
for sx in (-bw / 2 + 11, bw / 2 - 11):
    for sz in (-bd / 2 + 8.5, bd / 2 - 8.5):
        board((sx, 11.5, sz), (8.2, 23, 8.2), 'a36c46', 1.1, mat='Cedar')
    board((sx, 9.5, 0), (6.5, 5.5, bd - 18), '9b6440', 0.8, mat='Cedar')
board((0, 9.5, 0), (bw - 24, 5.5, 6.5), '9b6440', 0.8, mat='Cedar')
# Slatted bench seat apron
board((0, 22.8, 0), (bw, 6.5, bd), 'e2b27c', 1.3, mat='Cedar')
for i in range(4):
    sz = -bd / 2 + 7.5 + i * ((bd - 15) / 3.0)
    board((0, 25.8, sz), (bw - 4, 2.4, 11.0), 'f0c692', 0.6, mat='Cedar')
# Sculpted outdoor terracotta-coral linen cushion flush at y = 34
cushion((0, 29.6, 0), (bw - 6.5, 8.2, bd - 6.5), 3.4, 'c2654c', bulge=1.05, mat='Linen', tuft_xs=(-0.55, 0.0, 0.55))
welt_rect(0, 26.2, 0, bw - 6.8, bd - 6.8, 4.0, 0.78, 'f5e3c6', 'Linen')
welt_rect(0, 33.1, 0, bw - 7.6, bd - 7.6, 4.2, 0.70, 'f5e3c6', 'Linen')
# Recessed cream fabric buttons
for tx in (-0.55, 0.0, 0.55):
    lathe((tx * (bw - 6.5) * 0.5, 32.3, 0), [(0, 2.4), (0.8, 2.5), (1.2, 1.4), (1.3, 0)], 'f5e3c6', 'Linen', 12)
emit('DeckBench')


# ===========================================================================
# 5. PICNIC TABLE WITH DRAPED GINGHAM RUNNER (obs: 216x108, surfaceHeight = 42)
# ===========================================================================
pw, pd, ptop = 216.0, 108.0, 42.0
# Heavy A-frame cedar legs + cross-cleats + diagonal center braces + carriage bolts
for sx in (-pw * 0.34, pw * 0.34):
    for tilt in (-0.33, 0.33):
        board((sx, (ptop - 6) * 0.5, tilt * 42.0), (10.5, ptop + 4, 11.5), 'a46b45', 1.3, (tilt, 0, 0), mat='Cedar')
    board((sx, 13.5, 0), (9.5, 7.5, pd * 0.82), '9c633e', 1.0, mat='Cedar')
    board((sx, ptop - 11.5, 0), (8.5, 7.0, pd - 12), '9c633e', 0.9, mat='Cedar')
    # Forged iron carriage bolts on leg joints
    for bz in (-19.0, 19.0):
        stud(sx + (5.2 if sx > 0 else -5.2), 13.5, bz, 1.8, 'Iron', '363a40')
# Longitudinal center spine & diagonal braces
board((0, ptop - 13.5, 0), (pw * 0.74, 7.5, 8.5), '965e3a', 1.0, mat='Cedar')
for s in (-1, 1):
    board((s * pw * 0.20, 22.0, 0), (7.0, 32.0, 7.0), '965e3a', 0.8, (0, 0, s * 0.68), mat='Cedar')
# 5 individually beveled cedar planks flush at y = 42
plank_count = 5
gap = 2.4
plank_d = (pd - gap * (plank_count - 1)) / plank_count
plank_tones = ['f4cfa0', 'e7be8d', 'f8d7ac', 'ebc392', 'f2cca0']
for i in range(plank_count):
    pz = -pd / 2.0 + plank_d / 2.0 + i * (plank_d + gap)
    board((0, ptop - 4.4, pz), (pw, 8.8, plank_d), plank_tones[i], 1.4, mat='Cedar', shade=rnd(0.94, 1.02))
    # Subtle brass/iron countersunk bolt pairs over each A-frame
    for sx in (-pw * 0.34, pw * 0.34):
        sweep([(sx, ptop - 0.1, pz), (sx, ptop + 0.15, pz)], 1.05, '544234', 'Iron', 7)

# Sculpted woven gingham table runner draped over front & back edges with natural folds
rw = pw * 0.34
def runner_pt(u, v):
    # v in [0,1]: 0..0.18 back drape, 0.18..0.82 flat top, 0.82..1.0 front drape
    x = (u - 0.5) * rw
    if v < 0.18:
        t = (0.18 - v) / 0.18
        fold = (sin(u * 26.0 + 0.8) * 1.2 + sin(u * 44.0) * 0.55) * (t ** 1.15)
        y = ptop + 0.25 - t * 15.5 + 0.3 * sin(u * 16) * t
        z = -pd / 2.0 - 1.2 - t * 2.2 + fold
        ao = 0.84 + 0.14 * cos(u * 26.0 + 0.8) - 0.15 * t
    elif v > 0.82:
        t = (v - 0.82) / 0.18
        fold = (sin(u * 26.0 - 0.5) * 1.25 + sin(u * 46.0) * 0.55) * (t ** 1.15)
        y = ptop + 0.25 - t * 15.5 + 0.3 * sin(u * 18) * t
        z = pd / 2.0 + 1.2 + t * 2.2 + fold
        ao = 0.84 + 0.14 * cos(u * 26.0 - 0.5) - 0.12 * t
    else:
        s = (v - 0.18) / 0.64
        z = (s - 0.5) * (pd + 2.4)
        ripple = 0.16 * sin(u * 14.0 + s * 6.0) * sin(pi * s)
        y = ptop + 0.35 + ripple
        ao = 0.96 + 0.04 * sin(u * 14.0)
    return (x, y, z), ao

grid(36, 28, runner_pt, 'ffffff', 'Gingham', rw, pd + 36, True)
# Stitched cream hem piping along both runner side edges & bottom hems
for u_edge in (0.0, 1.0):
    sweep([runner_pt(u_edge, k / 24.0)[0] for k in range(25)], 0.52, 'fff3df', 'Linen', 6)
for v_end in (0.0, 1.0):
    sweep([runner_pt(k / 24.0, v_end)[0] for k in range(25)], 0.55, 'fff3df', 'Linen', 6)
emit('PicnicTable')


# ===========================================================================
# 6. RAISED VEGETABLE GARDEN BED (obs: 78x146, surfaceHeight = 36)
# ===========================================================================
gw, gd, gtop = 78.0, 146.0, 36.0
tier_h = (gtop - 5.5) / 3.0
for t in range(3):
    inset = 1.0 if t == 1 else 0.0
    yc = tier_h * (t + 0.5)
    tone = 'e8bd8d' if t % 2 == 0 else 'bf8a5c'
    for s in (-1, 1):
        board((s * (gw / 2 - 4.0 - inset), yc, 0), (8.0, tier_h - 0.7, gd - inset * 2), tone, 1.1, mat='Cedar')
        board((0, yc, s * (gd / 2 - 4.0 - inset)), (gw - 15.0 - inset * 2, tier_h - 0.7, 8.0), tone, 1.1, mat='Cedar')
# Forged black-iron corner L-brackets with rivets
for sx in (-1, 1):
    for sz in (-1, 1):
        bx, bz = sx * (gw / 2 - 0.5), sz * (gd / 2 - 0.5)
        board((bx, (gtop - 6) * 0.5, bz), (7.5, gtop - 6.5, 7.5), '30343a', 0.6, mat='Iron')
        for ry in (6, 16, 26):
            stud(bx, ry, bz + sz * 3.8, 0.85, 'Iron', '545a62')
# Wide mitered cedar cap ledge flush at y = 36
for s in (-1, 1):
    board((s * (gw / 2 - 4.5), gtop - 2.6, 0), (11.5, 5.2, gd + 5.0), 'f5d4a8', 1.2, mat='Cedar')
    board((0, gtop - 2.6, s * (gd / 2 - 4.5)), (gw - 16.0, 5.2, 11.5), 'f5d4a8', 1.2, mat='Cedar')
# Gently mounded tilled compost soil inside (bright neutral tint so soilTex carries the rich brown color!)
def soil_mound(u, v):
    x = (u - 0.5) * (gw - 16.0)
    z = (v - 0.5) * (gd - 16.0)
    ridge = 0.95 * sin(v * 7.0 * pi) + 1.3 * sin(pi * u) * sin(pi * v)
    return (x, gtop - 2.0 + ridge, z), 0.78 + 0.22 * sin(pi * u) * sin(pi * v)
grid(12, 20, soil_mound, 'f2e2d2', 'Soil', gw - 16, gd - 16, True)

# Lush perimeter herbs, basil/parsley leaves, cherry tomatoes & marigolds (tucked cleanly along bed margins)
plant_spots = [
    (-20, -52, True), (19, -40, False), (-18, -22, False),
    (20, -6, True), (-20, 10, True), (19, 26, False),
    (-19, 44, False), (18, 54, True),
]
for idx, (px, pz, has_tomato) in enumerate(plant_spots):
    for k in range(13):
        a = k * 2.39996 + idx
        r_out = rnd(9.0, 16.5)
        blade((px, gtop - 1.0, pz), (cos(a) * r_out, rnd(4.5, 9.5), sin(a) * r_out),
              rnd(3.2, 4.8), rnd(2.2, 4.5), rng.choice(['4e7d34', '6a9b42', '3b6628', '82b34e']), 3)
    if has_tomato:
        for t_i in range(4):
            ta = t_i * 1.6 + idx
            tx, ty, tz = px + cos(ta) * 5.2, gtop + 3.6 + (t_i % 2) * 2.0, pz + sin(ta) * 5.2
            dye = 'e64236' if (idx + t_i) % 2 == 0 else 'f5a224'
            lathe((tx, ty - 2.2, tz), [(0, 0), (0.6, 2.2), (1.8, 2.8), (3.2, 2.4), (4.2, 0)], dye, 'Botany', 10)
    else:
        flower_blossom((px, gtop + 6.2, pz), 5.2, ['ffaa2b', 'ffd148', 'f07822'], 'a84c14', 7)
emit('GardenBed')


# ===========================================================================
# 7. TALL CEDAR PERGOLA TRELLIS HARD COVER (obs: 92x28, height = 104)
# ===========================================================================
tw, td, th = 92.0, 28.0, 104.0
# Beveled cedar planter trough
board((0, 9.5, 0), (tw, 19.0, td), 'dfaf7c', 1.3, mat='Cedar')
for s in (-1, 1):
    board((0, 19.2, s * (td / 2 - 1.0)), (tw + 3.5, 3.6, 4.5), 'f2cca0', 0.9, mat='Cedar')
    board((s * (tw / 2 - 1.0), 19.2, 0), (4.5, 3.6, td + 3.5), 'f2cca0', 0.9, mat='Cedar')
    board((s * (tw / 2 - 1.5), 10.0, 0), (3.5, 19.5, td + 1.0), 'b0784e', 0.6, mat='Cedar')
board((0, 19.6, 0), (tw - 9, 2.2, td - 9), 'ead8c6', 0.5, mat='Soil')

# Tall chamfered side posts + stepped pyramid finials + pergola header beams
for s in (-1, 1):
    px = s * (tw / 2 - 5.2)
    board((px, th * 0.5 + 2.0, 0), (7.6, th - 4.0, 7.6), 'a66f48', 1.0, mat='Cedar')
    board((px, th + 1.5, 0), (10.5, 3.2, 10.5), 'd8a46e', 0.8, mat='Cedar')
    lathe((px, th + 3.0, 0), [(0, 4.8), (5.5, 0.4), (6.0, 0)], 'b57c50', 'Cedar', 4)
# Pergola top crossbeam with decorative notched overhangs + middle rail
board((0, th - 4.5, 0), (tw + 14.0, 6.8, 9.5), '9d6741', 1.1, mat='Cedar')
for rx in (-tw * 0.36, -tw * 0.18, 0, tw * 0.18, tw * 0.36):
    board((rx, th + 0.2, 0), (4.2, 4.2, 15.0), 'cfa06c', 0.6, mat='Cedar')
board((0, 56.0, 0), (tw - 10, 4.2, 5.2), 'd2a06c', 0.6, mat='Cedar')

# Crisp overlapping diamond cedar latticework
lat_w = tw - 18.0
slats = 5
for i in range(slats):
    px = -lat_w / 2.0 + ((i + 0.5) / slats) * lat_w
    board((px, 58.0, 1.2), (2.8, 76.0, 2.0), 'e8be8c', 0.35, (0, 0, 0.27), mat='Cedar')
    board((px, 58.0, -1.2), (2.8, 76.0, 2.0), 'd9ae7c', 0.35, (0, 0, -0.27), mat='Cedar')

# Twisting woody climbing vines + dense individual veined ivy leaves + multi-petal climbing roses
for s in (-1, 1):
    vine_pts = [
        (s * 28, 20, s * 2),
        (s * 22, 38, -s * 4),
        (s * 12, 56, s * 4.5),
        (s * 20, 74, -s * 3.5),
        (s * 8, 92, s * 4),
        (-s * 6, 98, s * 2),
    ]
    sweep(vine_pts, [2.0, 1.7, 1.5, 1.3, 1.1, 0.7], '8d684c', 'Bark', 7)
    for k in range(32):
        u = k / 31.0
        idx_f = u * (len(vine_pts) - 1)
        i0 = min(len(vine_pts) - 2, int(idx_f))
        frac = idx_f - i0
        p = V(vine_pts[i0]).lerp(V(vine_pts[i0 + 1]), frac)
        side_z = 1 if k % 2 == 0 else -1
        ang = rnd(-1.4, 1.4) + (0 if side_z > 0 else pi)
        ox = p.x + rnd(-9, 9)
        oy = p.y + rnd(-4, 4)
        oz = side_z * rnd(3.5, 7.5)
        leaf_quad((ox, oy, oz), (cos(ang) * rnd(7, 12), rnd(-3, 7), side_z * rnd(4, 9)),
                  rnd(4.2, 6.2), rng.choice(['5f8f42', '487534', '7da852', '8db35c', '3d682d']), rnd(0.85, 1.12), 'Leaf')

rose_spots = [
    (-26, 34, 8, True), (18, 42, -8, False), (-14, 58, 9, False),
    (24, 64, 8, True), (-20, 78, -7, True), (6, 84, 9, True),
    (-6, 96, 8, False), (20, 92, -7, False),
]
for rx, ry, rz, is_pink in rose_spots:
    pal = ['f27988', 'ffa8b2', 'e0586d'] if is_pink else ['fff5dc', 'ffe2a4', 'fffbf0']
    flower_blossom((rx, ry, rz), 5.8, pal, 'f5b93a', 7)
emit('GardenTrellis')


# ===========================================================================
# 8. SCULPTED TUSCAN TOPIARY URN (obs: 60x60, height = 100)
# ===========================================================================
# Stepped square limestone plinth + fluted Tuscan terracotta urn
board((0, 2.0, 0), (44, 4.0, 44), 'cfc8b9', 0.9, mat='Stone')
lathe((0, 4.0, 0),
      [(0, 0), (0, 17.5), (3, 18.8), (5.5, 13.8), (8.5, 14.5), (16, 20.8),
       (23, 24.5), (25, 27.5), (28.5, 28.0), (29.5, 25.0), (28.0, 23.0), (24.0, 22.0)],
      'cc6a45', 'Terracotta', 32, 24, 0.42)
lathe((0, 4.0, 0), [(25.0, 0), (25.2, 22.5), (26.5, 21.0)], 'ead8c6', 'Soil', 20)

# Woody topiary central trunk + 3 dense sculpted boxwood tiers made of hundreds of real leaves!
sweep([(0, 29, 0), (0, 56, 0), (0, 86, 0)], [4.2, 3.2, 1.8], '967252', 'Bark', 10)
tiers = [
    (45.5, 19.5, 19.5, 128),
    (68.5, 15.0, 15.8, 102),
    (87.5, 10.2, 12.6, 74),
]
for ty, tr, th_tier, count in tiers:
    for i in range(count):
        phi = i * 2.39996
        u = -0.82 + 1.64 * (i / max(1, count - 1))
        rr = sqrt(max(0.0, 1.0 - u * u))
        # Taper slightly toward top of each sculpted tier
        taper = 1.0 - 0.16 * max(0.0, u)
        px = cos(phi) * rr * tr * taper * rnd(0.74, 1.02)
        py = ty + u * th_tier * 0.88
        pz = sin(phi) * rr * tr * taper * rnd(0.74, 1.02)
        out_dir = V((px, (py - ty) * 0.65, pz))
        if out_dir.length < 1e-4:
            out_dir = V((0, 1, 0))
        out_dir.normalize()
        l_len = rnd(5.5, 8.8)
        tone = rng.choice(['5f913d', '7aa84d', '487830', '8db85a', '528236'])
        light = (0.58 + 0.42 * (u * 0.5 + 0.5)) * rnd(0.88, 1.12)
        leaf_quad((px * 0.82, py, pz * 0.82), out_dir * l_len + V((0, rnd(-1, 2.5), 0)),
                  rnd(3.0, 4.4), tone, light, 'Leaf')

# Pastel hydrangea blooms & trailing ivy tucked around the terracotta urn mouth
for i in range(4):
    a = i * pi * 0.5 + 0.45
    pal = ['8bc8ff', 'bde0ff', '6eb2f2'] if i % 2 == 0 else ['ffa8be', 'ffd0dc', 'f28ca6']
    hydrangea_dome((cos(a) * 16.5, 32.5, sin(a) * 16.5), 6.2, pal, 9)
    for k in range(3):
        la = a + (k - 1) * 0.35
        leaf_quad((cos(la) * 20, 31.5, sin(la) * 20), (cos(la) * 7.5, -3.5, sin(la) * 7.5), 3.6, '52803a', 0.92, 'Leaf')
emit('TopiaryUrn')


# ===========================================================================
# 9. CARVED LIMESTONE BIRDBATH (Large map, obs: 68x68, height = 74)
# ===========================================================================
# Octagonal stepped stone plinth + fluted classical baluster + gadrooned scalloped basin
lathe((0, 0, 0), [(0, 0), (0, 31), (4.5, 30.5), (6.5, 26), (9.5, 25)], 'cfc8b9', 'Stone', 8)
lathe((0, 9.5, 0),
      [(0, 21), (3, 18), (6, 13.5), (14, 11.2), (22, 14.2), (29, 13.0), (35, 10.2), (40, 12.2), (44, 16.0)],
      'dad3c4', 'Stone', 28, 14, 0.55)
lathe((0, 53.5, 0),
      [(0, 16.0), (3.5, 23.0), (8.5, 33.0), (13.0, 37.5), (17.5, 38.5),
       (19.5, 37.0), (19.5, 34.0), (16.5, 32.5), (12.0, 24.0), (10.5, 0.0)],
      'e2dccf', 'Stone', 36, 18, 0.45)
emit('Birdbath')


# ===========================================================================
# 10. NORTH HOUSE ARCHITECTURAL ASSEMBLIES
# ===========================================================================

# 10A. Recessed French Patio Door Assembly (w=266, h=126)
dw, dh = 248.0, 118.0
# Outer molded white wood architrave casing & stone sill threshold
board((0, 5.0, 4.0), (dw + 34, 10.0, 16.0), 'cfc8ba', 1.4, mat='Stone', uv_scale=80.0)
board((0, dh + 14.5, 3.5), (dw + 32, 11.0, 11.0), 'fbf7ee', 1.1, mat='PaintedWood')
for s in (-1, 1):
    board((s * (dw / 2 + 9.0), dh / 2 + 9.0, 3.0), (14.0, dh + 8, 10.0), 'fbf7ee', 1.0, mat='PaintedWood')
# Warm sunlit interior room backdrop (cleanly proud of the clapboard siding!)
board((0, dh / 2 + 9.0, 2.4), (dw - 4, dh - 4, 1.2), 'f2d3a8', 0.2, mat='Linen', shade=0.96)
# Soft pleated indoor linen curtains visible through glass on left & right
for s in (-1, 1):
    def indoor_curtain(u, v):
        x = s * (dw / 2 - 22.0 + (u - 0.5) * 38.0)
        pleat = 1.6 * sin(u * 4.5 * tau)
        y = 10.0 + v * (dh - 4.0)
        z = 3.6 + pleat * 0.45
        return (x, y, z), 0.78 + 0.18 * sin(u * 4.5 * tau)
    grid(20, 8, indoor_curtain, 'cf805b', 'Linen', 40, dh, True)
# Dark bronze sliding door frame + crisp 6-lite French mullion grid
for s in (-1, 1):
    board((s * (dw / 2 - 1.5), dh / 2 + 9.0, 5.0), (6.0, dh + 2, 7.0), '2b3036', 0.6, mat='Iron')
board((0, dh + 9.0, 5.0), (dw + 4, 6.0, 7.0), '2b3036', 0.6, mat='Iron')
board((0, 10.5, 5.0), (dw + 4, 5.0, 7.0), '2b3036', 0.6, mat='Iron')
board((0, dh / 2 + 9.0, 5.8), (7.5, dh, 6.5), '2b3036', 0.6, mat='Iron')
for sx in (-dw * 0.25, dw * 0.25):
    board((sx, dh / 2 + 9.0, 5.8), (2.6, dh - 4, 3.5), '2f353c', 0.3, mat='Iron')
for my in (46.0, 84.0):
    board((0, my, 5.8), (dw - 4, 2.8, 3.5), '2f353c', 0.3, mat='Iron')
# Architectural glass pane
board((0, dh / 2 + 9.0, 5.0), (dw - 6, dh - 6, 1.0), '9cd2e6', 0.1, mat='Glass')
# Turned brass pull handles
for s in (-1, 1):
    hx = s * 10.5
    sweep([(hx, 44, 7.5), (hx, 44, 11.5), (hx, 70, 11.5), (hx, 70, 7.5)], 1.45, 'e4bc62', 'Brass', 8)
emit('PatioDoor')


# 10B. Recessed House Sash Window + Louvered Shutters + Overflowing Flower Box
ww, wh = 114.0, 72.0
# Molded white casing, stepped crown header & protruding sill
board((0, wh / 2 + 4.5, 3.5), (ww + 20, 8.5, 11.0), 'fbf7ee', 1.0, mat='PaintedWood')
board((0, -wh / 2 - 4.0, 6.0), (ww + 26, 7.5, 16.0), 'fbf7ee', 1.2, mat='PaintedWood')
for s in (-1, 1):
    board((s * (ww / 2 + 6.0), 0, 3.0), (11.0, wh + 6, 9.5), 'fbf7ee', 0.9, mat='PaintedWood')
# Warm interior backdrop + glass + crisp 6-pane colonial muntins
board((0, 0, 2.6), (ww - 2, wh - 2, 1.2), 'f4d7aa', 0.2, mat='Linen', shade=0.96)
board((0, 0, 4.0), (ww - 4, wh - 4, 1.0), '96cde2', 0.1, mat='Glass')
board((0, 0, 5.2), (ww, 4.2, 4.2), 'faf5eb', 0.4, mat='PaintedWood')
for mx in (-ww * 0.17, ww * 0.17):
    board((mx, 0, 5.2), (2.6, wh, 3.4), 'faf5eb', 0.3, mat='PaintedWood')
# Sage-green louvered wooden shutters with wrought-iron strap hinges
for s in (-1, 1):
    sx = s * (ww / 2 + 23.5)
    board((sx, 0, 2.2), (24.0, wh + 2, 3.2), '48725a', 0.5, mat='PaintedWood')
    for ds in (-1, 1):
        board((sx + ds * 10.2, 0, 3.8), (3.8, wh + 2, 3.0), '639276', 0.5, mat='PaintedWood')
        board((sx, ds * (wh / 2 - 2.0), 3.8), (24.0, 4.5, 3.0), '639276', 0.5, mat='PaintedWood')
    board((sx, 0, 3.8), (24.0, 4.0, 3.0), '639276', 0.5, mat='PaintedWood')
    for ly in range(-28, 30, 6):
        if abs(ly) < 4:
            continue
        board((sx, ly, 4.2), (17.5, 3.8, 2.0), '6b9b7e', 0.3, (-0.34, 0, 0), mat='PaintedWood')
    for hy in (-22, 22):
        board((sx - s * 7.5, hy, 5.2), (9.5, 2.4, 1.2), '31353a', 0.2, mat='Iron')
        stud(sx - s * 4.5, hy, 5.8, 0.7, 'Iron', '31353a')

# Cedar window planter box mounted on iron brackets below sill
box_y = -wh / 2 - 15.0
board((0, box_y, 11.5), (ww + 14, 16.5, 20.0), 'dca874', 1.2, mat='Cedar')
board((0, box_y + 8.0, 11.5), (ww + 17, 3.2, 22.0), 'f0c696', 0.8, mat='Cedar')
board((0, box_y + 8.4, 11.5), (ww + 6, 2.2, 14.0), 'ead8c6', 0.4, mat='Soil')
for s in (-1, 1):
    board((s * (ww * 0.35), box_y - 9.0, 8.0), (3.2, 12.0, 14.0), '31353a', 0.4, mat='Iron')
# Cascading ivy foliage & blooming red/gold geraniums
for i in range(44):
    ox = rnd(-ww * 0.48, ww * 0.48)
    oz = rnd(7.0, 18.0)
    ang = rnd(-pi, pi)
    droop = rnd(-7.0, 9.0) if oz > 14.5 else rnd(3.0, 11.0)
    blade((ox, box_y + 9.2, oz), (cos(ang) * rnd(5, 11), droop, rnd(3, 10) if oz > 14 else sin(ang) * 7),
          rnd(2.0, 3.4), rnd(1.5, 3.8), rng.choice(['4c7a35', '6a9942', '3a6328', '7ea84c']), 3)
for i in range(11):
    fx = -ww * 0.42 + (i / 10.0) * (ww * 0.84) + rnd(-3, 3)
    pal = ['f0625d', 'ff8c82', 'd84644'] if i % 2 == 0 else ['ffd75e', 'ffec99', 'f2b838']
    flower_blossom((fx, box_y + 15.5 + rnd(0, 4), 13.5 + rnd(-2, 4)), 4.6, pal, 'fff6c8', 6)
emit('HouseWindow')


# 10C. Wrought-Iron Wall Coach Lantern
board((0, 0, 1.5), (9.0, 18.0, 3.0), '2b2f35', 0.7, mat='Iron')
sweep([(0, 4.0, 2.5), (0, 6.0, 9.0), (0, 3.5, 13.5)], 1.3, '2b2f35', 'Iron', 8)
lathe((0, 4.5, 13.5), [(0, 9.0), (3.5, 6.2), (6.5, 2.4), (8.0, 0.8), (9.0, 0)], '2b2f35', 'Iron', 6)
lathe((0, -10.5, 13.5), [(0, 0), (1.0, 2.2), (2.2, 6.0), (3.0, 6.5)], '2b2f35', 'Iron', 6)
for i in range(4):
    a = i * pi * 0.5 + pi * 0.25
    sweep([(cos(a) * 5.2, -7.8, 13.5 + sin(a) * 5.2), (cos(a) * 6.5, 4.5, 13.5 + sin(a) * 6.5)], 0.75, '2b2f35', 'Iron', 6)
# Glowing glass lantern core
lathe((0, -7.2, 13.5), [(0, 4.2), (5.5, 5.0), (11.0, 5.2), (11.2, 0)], 'ffe2a6', 'GlassGlow', 12)
emit('CoachLantern')


# 10D. Edison Festoon Bulb & Brass Socket
lathe((0, 0, 0), [(0, 0), (0.6, 2.0), (2.4, 3.4), (5.0, 3.6), (7.6, 2.2), (9.0, 1.8)], 'ffdf9a', 'GlassGlow', 14)
lathe((0, 8.8, 0), [(0, 2.0), (0.8, 2.4), (3.6, 2.4), (4.5, 1.6), (5.2, 0)], 'd4a44d', 'Brass', 12)
emit('EdisonBulb')


# 10E. Architectural Staggered Shingle Roof Section (240u wide modular eave)
roof_w, roof_run, roof_rise = 240.0, 62.0, 20.0
pitch = atan2(roof_rise, roof_run)
roof_len = sqrt(roof_run ** 2 + roof_rise ** 2)
basis_r = Euler((pitch, 0, 0)).to_matrix()
def rloc(x, y, z):
    return V((0, 18.0, -4.0)) + basis_r @ V((x, y, z))
# Under-deck fascia & exposed carved cedar rafter tails
board(rloc(0, -2.5, roof_len * 0.5), (roof_w + 1, 4.2, roof_len), '96603e', 0.5, (pitch, 0, 0), mat='Cedar')
for rx in (-96, -48, 0, 48, 96):
    board((rx, -4.0, 14.0), (7.5, 9.5, 36.0), '9d6844', 1.0, mat='Cedar')
# Staggered overlapping weathered terracotta/cedar roof shingles
cols, rows = 14, 6
cell_w, cell_l = roof_w / cols, roof_len / rows
shingle_tones = ['8c4c34', '98553a', '7e432e', 'a25e40', '864932', '915138']
for row in range(rows):
    for col in range(cols + (row % 2)):
        start_x = (col - (row % 2) * 0.5) * cell_w
        x1 = max(0.0, start_x) - roof_w / 2.0 + 0.3
        x2 = min(roof_w, start_x + cell_w) - roof_w / 2.0 - 0.3
        if x2 - x1 < 2.0:
            continue
        z1 = row * cell_l - 0.8
        z2 = (row + 1) * cell_l + rnd(0.4, 1.4)
        tone = rgb(rng.choice(shingle_tones))
        u0, v0 = rnd(0, 1), rnd(0, 1)
        lower_ring = []
        upper_ring = []
        for y_off in (-0.4, 1.55):
            ring = []
            for x_pt, z_pt in [(x1, z1), (x1, z2), (x2, z2), (x2, z1)]:
                t_z = (z_pt - z1) / max(1.0, z2 - z1)
                ring.append(vertex(rloc(x_pt, y_off + t_z * 1.45, z_pt),
                                   (u0 + x_pt / 52.0, v0 + z_pt / 52.0), tone,
                                   (0.58 + 0.52 * t_z) if y_off > 0 else 0.32))
            face(ring, 'Terracotta')
            if y_off < 0:
                lower_ring = ring
            else:
                upper_ring = ring
        for k in range(4):
            face((upper_ring[k - 1], upper_ring[k], lower_ring[k], lower_ring[k - 1]), 'Terracotta')
# Copper/dark-iron eave drip edge & rain gutter
board((0, 0.5, roof_run - 6.0), (roof_w + 1, 5.8, 6.2), '31353b', 0.9, mat='Iron')
board((0, 3.6, roof_run - 8.5), (roof_w + 1, 1.8, 3.5), 'b67a48', 0.3, mat='Brass')
emit('RoofSection')


# 10F. Central Craftsman Porch Gable Pediment (over the French Patio Door)
gw_p = 286.0
# Stepped white gable tympanum & decorative cedar collar beams
for j in range(9):
    bw_g = gw_p - j * 30.0
    if bw_g < 18.0:
        break
    board((0, 4.0 + j * 4.8, 12.0), (bw_g, 5.2, 22.0), 'f6efe0', 0.5, mat='PaintedWood', shade=0.92 + j * 0.01)
# Decorative exposed cedar king-post & struts on the gable face
board((0, 19.0, 23.5), (8.0, 34.0, 6.0), 'b0764a', 0.7, mat='Cedar')
for s in (-1, 1):
    board((s * 42.0, 14.0, 23.5), (6.5, 36.0, 5.5), 'b0764a', 0.6, (0, 0, s * 0.92), mat='Cedar')
# Pitched gable roof wings with copper ridge & bargeboards
g_rise, g_run = 46.0, gw_p * 0.52
g_len = sqrt(g_rise ** 2 + g_run ** 2)
g_ang = atan2(g_rise, g_run)
for s in (-1, 1):
    board((s * g_run * 0.5, g_rise * 0.5 + 3.0, 16.0), (g_len + 12.0, 6.5, 42.0), '8d4e35', 1.0, (0, 0, -s * g_ang), mat='Terracotta')
    board((s * g_run * 0.5, g_rise * 0.5 - 1.5, 35.5), (g_len + 14.0, 6.0, 4.0), 'fbf7ee', 0.7, (0, 0, -s * g_ang), mat='PaintedWood')
sweep([(0, g_rise + 6.0, -4.0), (0, g_rise + 6.0, 38.0)], 3.2, 'c48850', 'Brass', 12)
emit('PorchGable')


# ===========================================================================
# 11. WHITE PICKET FENCE MODULES & EXTERIOR GARDEN LANDSCAPING
# ===========================================================================

# 11A. Molded White Fence Post with Cedar Pyramid Cap (height = 92)
board((0, 3.0, 0), (25, 6.0, 25), 'cfc8b9', 0.9, mat='Stone')
board((0, 44.0, 0), (20.5, 82.0, 20.5), 'f7f3e9', 1.4, mat='PaintedWood')
board((0, 84.5, 0), (25.5, 4.2, 25.5), 'f2ede1', 0.9, mat='PaintedWood')
board((0, 88.2, 0), (27.5, 4.8, 27.5), 'dca772', 1.1, mat='Cedar')
lathe((0, 90.4, 0), [(0, 11.5), (5.8, 1.8), (6.5, 0)], 'b57b4e', 'Cedar', 4)
emit('FencePost')

# 11B. 100u-long Picket Fence Section (aligned along +X, thickness along Z)
sec_len = 100.0
board((0, 2.5, 0), (sec_len, 5.0, 18.0), 'cbc4b4', 0.8, mat='Stone', uv_scale=80.0)
for ry in (22.0, 56.0):
    board((0, ry, -2.5), (sec_len, 7.5, 5.5), 'f3eee3', 0.9, mat='PaintedWood')
picket_count = 5
step_x = sec_len / picket_count
for i in range(picket_count):
    px = -sec_len / 2.0 + (i + 0.5) * step_x
    ph = 72.0 + rnd(-0.6, 0.6)
    board((px, ph / 2.0 + 3.0, 2.5), (12.2, ph, 4.0), rng.choice(['fbf8f0', 'f7f2e7', 'f4efe4']), 0.8, mat='PaintedWood')
    # Gothic pointed picket tip
    board((px, ph + 5.2, 2.5), (8.4, 8.4, 3.8), 'f8f4ea', 0.6, (0, 0, pi * 0.25), mat='PaintedWood')
emit('FenceSection')

# 11C. Exterior Framed Garden Planter (140 x 178) with overflowing hydrangeas & ferns
ew, ed = 140.0, 178.0
board((0, 6.0, 0), (ew, 12.0, ed), 'b0784e', 1.5, mat='Cedar')
board((0, 17.2, 0), (ew - 3, 11.5, ed - 3), 'd9a470', 1.5, mat='Cedar')
for s in (-1, 1):
    board((s * (ew / 2 - 5), 24.5, 0), (13.0, 4.8, ed + 6), 'f2caa0', 1.1, mat='Cedar')
    board((0, 24.5, s * (ed / 2 - 5)), (ew - 20, 4.8, 13.0), 'f2caa0', 1.1, mat='Cedar')
board((0, 23.8, 0), (ew - 22, 3.5, ed - 22), 'ebd9c7', 0.8, mat='Soil')
# Rich overflowing ferns, hostas & multi-floret hydrangea domes
for i in range(110):
    a = i * 2.39996
    rx = rnd(-ew * 0.40, ew * 0.40)
    rz = rnd(-ed * 0.42, ed * 0.42)
    l_out = rnd(18.0, 34.0)
    blade((rx, 24.5, rz), (cos(a) * l_out, rnd(14.0, 28.0), sin(a) * l_out),
          rnd(5.4, 8.6), rnd(5.0, 10.5), rng.choice(['457432', '629140', '355f27', '7ca44e', '54823b']), 4)
for hx, hz, hr, pal in [
    (-26, -42, 16.5, ['ffa8bc', 'ffced9', 'f086a0']),
    (24, 18, 17.5, ['8bc8ff', 'c0e2ff', '6db2f2']),
    (-14, 50, 15.5, ['fff1a6', 'ffdf78', 'fffbe2']),
    (20, -48, 14.5, ['d4b2ff', 'e8d6ff', 'b98ef2']),
    (-2, -6, 16.0, ['98d4ff', 'd2ecff', '74baf2']),
    (26, 54, 13.5, ['ffb6c4', 'ffd8e0', 'f092a6']),
]:
    hydrangea_dome((hx, 46.0, hz), hr, pal, 16)
emit('ExteriorPlanter')

# 11D. Lush Exterior Garden Shrub (reusable border bush)
for i in range(56):
    a = i * 2.39996
    y = rnd(0.05, 0.95)
    r = sqrt(max(0.0, 1.0 - (y * 0.9) ** 2))
    ox = cos(a) * r * rnd(8, 28)
    oy = 4.0 + y * rnd(18, 34)
    oz = sin(a) * r * rnd(8, 28)
    d = V((cos(a) * rnd(10, 18), rnd(2, 11), sin(a) * rnd(10, 18)))
    leaf_quad((ox, oy, oz), d, rnd(5.5, 8.8), rng.choice(['5f8d40', '7aa44e', '446e30', '8db25c', '385e29']),
              0.68 + 0.36 * y, 'Leaf')
for i in range(5):
    a = i * 1.25 + 0.3
    hydrangea_dome((cos(a) * 18, 28 + rnd(-4, 6), sin(a) * 18), 7.5,
                   ['fff4d2', 'ffd9e2', 'bfe2ff'] if i % 2 == 0 else ['ffd46b', 'fff0aa', 'ffb36b'], 9)
emit('ShrubBush')


# ===========================================================================
# 12. SCULPTED 3D NATURAL FLAGSTONES (3 organic irregular variants)
# ===========================================================================
def build_flagstone(name, rx, rz, seed_offset, dye):
    pts = []
    segs = 9
    for i in range(segs):
        a = tau * i / segs
        wobble = 0.86 + 0.16 * sin(a * 3 + seed_offset) + 0.08 * cos(a * 5 - seed_offset * 1.3)
        pts.append((cos(a) * rx * wobble, sin(a) * rz * wobble))
    tone = rgb(dye)
    h_top = 2.0
    bot_ring, mid_ring, top_ring = [], [], []
    for px, pz in pts:
        relief = 0.35 * sin(px * 0.12 + seed_offset) * cos(pz * 0.14)
        bot_ring.append(vertex((px * 1.03, 0.0, pz * 1.03), (px / 65.0, pz / 65.0), tone, 0.56))
        mid_ring.append(vertex((px * 0.99, h_top * 0.72, pz * 0.99), (px / 65.0, pz / 65.0), tone, 0.86))
        top_ring.append(vertex((px * 0.91, h_top + relief, pz * 0.91), (px / 65.0, pz / 65.0), tone, 1.0))
    center = vertex((0, h_top + 0.25, 0), (0, 0), tone, 1.04)
    for i in range(segs):
        j = (i + 1) % segs
        face((bot_ring[i], bot_ring[j], mid_ring[j], mid_ring[i]), 'Stone', True)
        face((mid_ring[i], mid_ring[j], top_ring[j], top_ring[i]), 'Stone', True)
        face((center, top_ring[i], top_ring[j]), 'Stone', False)
    emit(name)

build_flagstone('FlagstoneA', 37.0, 23.0, 0.4, 'd8d1c2')
build_flagstone('FlagstoneB', 34.0, 21.0, 2.1, 'cfc8b8')
build_flagstone('FlagstoneC', 40.0, 24.0, 4.3, 'ddd6c7')


# ===========================================================================
# EXPORT GLB
# ===========================================================================
glb_path = out / 'yard.glb'
bpy.ops.export_scene.gltf(
    filepath=str(glb_path),
    export_format='GLB',
    export_vertex_color='ACTIVE',
    export_all_vertex_colors=True,
    export_yup=True,
    export_cameras=False,
    export_lights=False,
)
print(f'Exported {glb_path} ({glb_path.stat().st_size / 1024:.1f} KB)')

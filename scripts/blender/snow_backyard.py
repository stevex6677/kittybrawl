"""Blender 5.3 script to build photorealistic Snowy Backyard 3D assets.
Run with:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python scripts/blender/snow_backyard.py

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
out = public / 'models/snow-backyard'
out.mkdir(exist_ok=True, parents=True)

rng = Random(2027)
rnd = rng.uniform
V = Vector

materials = {}
MAT_SPECS = [
    ('Cedar',       0.80, 0.0),
    ('Bark',        0.94, 0.0),
    ('Birch',       0.84, 0.0),
    ('Heartwood',   0.78, 0.0),
    ('Stone',       0.86, 0.0),
    ('PaintedWood', 0.64, 0.0),
    ('Snow',        0.80, 0.0),
    ('Ice',         0.06, 0.08),
    ('Plaid',       0.90, 0.0),
    ('Fabric',      0.92, 0.0),
    ('Iron',        0.42, 0.70),
    ('Brass',       0.26, 0.84),
    ('PaintMetal',  0.36, 0.24),
    ('Glass',       0.06, 0.20),
    ('GlassWarm',   0.55, 0.0),
    ('LanternGlow', 0.18, 0.0),
    ('Pine',        0.84, 0.0),
    ('Berry',       0.34, 0.0),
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
# Reusable Architectural, Snow-Sculpting, Upholstery & Alpine Pine Primitives
# ---------------------------------------------------------------------------

def board(center, size, dye='f0c99a', bevel=0.7, rot=(0, 0, 0), mat='Cedar', shade=1.0, uv_scale=120.0):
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


def grid(nx, ny, point_fn, dye, mat='Snow', width=100.0, height=100.0, smooth=True):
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
        axis = path[min(j + 1, len(path) - 1)] - path[max(j - 1, 0)]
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


def lathe(origin, profile, dye, mat='Stone', n=24, flutes=0, flute_amp=0.0, shade=1.0, uv_scale=80.0):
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
            ao = shade * (0.86 + 0.14 * rib) * (0.80 + 0.20 * min(1.0, (h - h0) / max(1.0, profile[-1][0] - h0)))
            ring.append(vertex((ox + rad * cos(a), oy + h, oz + rad * sin(a)),
                               (i / n * max(1.0, r * tau / uv_scale), (h - h0) / uv_scale), tone, ao))
        if rings:
            prev = rings[-1]
            for i in range(n):
                face((prev[i], prev[i + 1], ring[i + 1], ring[i]), mat, True)
        rings.append(ring)


def stud(x, y, z, r=1.0, mat='Iron', dye='34383f'):
    sweep([(x, y, z), (x, y, z + r * 0.55)], [r, r * 0.72], dye, mat, 8)


def snow_pillow(center, rx, ry, rz, seed=7, rot_y=0.0, nu=18, nv=10):
    """Organic wind-sculpted snow mound/cap with cool-blue base AO and crisp white crest."""
    cx, cy, cz = center
    cos_r, sin_r = cos(rot_y), sin(rot_y)
    # Use a hemispherical dome with subtle organic waves and rounded overhanging lip
    rings = []
    for j in range(nv + 1):
        v = j / nv  # 0 at bottom rim, 1 at apex
        elev = -0.18 + v * (pi * 0.5 + 0.18)
        r_frac = cos(max(0.0, elev))
        y_frac = max(-0.08, sin(elev))
        ring = []
        for i in range(nu + 1):
            a = tau * i / nu
            wave = 1.0 + 0.11 * sin(a * 3.0 + seed) + 0.07 * cos(a * 5.0 - seed * 1.4)
            lx = cos(a) * r_frac * rx * wave
            lz = sin(a) * r_frac * rz * wave
            ly = y_frac * ry * (1.0 + 0.14 * sin(a * 2.0 + seed) * r_frac)
            wx = cx + lx * cos_r - lz * sin_r
            wz = cz + lx * sin_r + lz * cos_r
            # Cool winter shadow tint near bottom rim, bright white on sunlit crown
            cool = 1.0 - v
            r_col = 0.94 - 0.14 * cool
            g_col = 0.97 - 0.08 * cool
            b_col = 1.00 - 0.01 * cool
            idx = vertex((wx, cy + ly, wz), (wx / 90.0, wz / 90.0), (r_col, g_col, b_col), 1.0)
            ring.append(idx)
        if rings:
            prev = rings[-1]
            for i in range(nu):
                face((prev[i], prev[i + 1], ring[i + 1], ring[i]), 'Snow', True)
        rings.append(ring)


def snow_slab(center, w, h, d, seed=11, rot=(0, 0, 0), tile_x=False):
    """Soft overhanging snow blanket draping a roof, fence rail, or trellis top."""
    basis = Euler(rot).to_matrix()
    cvec = V(center)
    nx, nz = max(8, int(w / 18)), max(5, int(d / 14))
    def top_fn(u, v):
        s, t = u * 2.0 - 1.0, v * 2.0 - 1.0
        ex = 1.0 if tile_x else (1.0 - s ** 6)
        edge = ex * (1.0 - t ** 6)
        puff = (1.0 if tile_x else (1.0 - s * s * 0.55)) * (1.0 - t * t * 0.55)
        undul = 0.14 * sin((u * tau if tile_x else u * 9.0) + seed) * cos(v * 5.0 - seed)
        px = s * w * 0.5
        pz = t * d * 0.5
        py = h * (0.25 + 0.75 * (edge ** 0.35)) * (0.88 + 0.18 * puff + undul) - h * 0.5
        ao = 0.86 + 0.14 * (edge ** 0.25)
        return cvec + basis @ V((px, py, pz)), ao
    grid(nx, nz, top_fn, 'f4f9ff', 'Snow', w, d, True)
    for side in (-1, 1):
        def skirt_z(u, v):
            s = u * 2.0 - 1.0
            edge = 1.0 if tile_x else (1.0 - s ** 6)
            px = s * w * 0.5
            pz = side * d * 0.5 + side * sin(pi * v) * 2.2
            py = -h * 0.5 + v * h * (0.25 + 0.52 * (edge ** 0.35))
            return cvec + basis @ V((px, py, pz)), 0.78 + 0.18 * v
        grid(nx, 3, skirt_z, 'd8e8f8', 'Snow', w, h, True)
        if not tile_x:
            def skirt_x(u, v):
                t = u * 2.0 - 1.0
                edge = 1.0 - t ** 6
                px = side * w * 0.5 + side * sin(pi * v) * 2.2
                pz = t * d * 0.5
                py = -h * 0.5 + v * h * (0.25 + 0.52 * (edge ** 0.35))
                return cvec + basis @ V((px, py, pz)), 0.78 + 0.18 * v
            grid(nz, 3, skirt_x, 'd8e8f8', 'Snow', d, h, True)


def icicle(x, y_top, z, radius, length):
    """Faceted crystalline hanging icicle."""
    lathe((x, y_top - length, z),
          [(0.0, 0.0), (length * 0.25, radius * 0.36), (length * 0.65, radius * 0.78),
           (length * 0.92, radius * 1.05), (length, radius * 0.9)],
          'dff4ff', 'Ice', 6)


def pine_sprig(origin, direction, width, bow, dye, n=3):
    """V-folded dark blue-spruce needle frond."""
    o, d = V(origin), V(direction)
    lateral = V((-d.z, 0, d.x))
    if lateral.length < 1e-5:
        lateral = V((1, 0, 0))
    lateral.normalize()
    tone = rgb(dye)
    for j in range(n + 1):
        t = j / n
        w = width * (0.14 + 0.86 * sin(pi * t) ** 0.65)
        p = o + t * d + V((0, bow * sin(pi * t), 0))
        for i in [-1, 0, 1]:
            k = vertex(
                p + i * w * lateral + V((0, abs(i) * w * 0.28, 0)),
                (i * 0.5 + 0.5, t),
                tone,
                (0.45 + 0.65 * (t ** 0.5)) * (1.14 if i == 0 else 0.86),
            )
            if i != -1 and j:
                face((k - 4, k - 3, k, k - 1), 'Pine', True)


def cushion(center, size, radius, dye, bulge=1.2, mat='Plaid', tuft_xs=()):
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
                pos[axis] += sign * (bulge * (loft ** 0.55) * (1.0 + fold * 0.32) - depth * 1.9)
                ao = (1.0 - 0.30 * depth) * (0.84 + 0.16 * (loft ** 0.3) if bulge else 1.0)
                if axis == 1 and sign < 0:
                    ao *= 0.65
                return pos + cvec, ao
            n = 16 if (axis == 1 and sign > 0 and bulge > 0) else 8
            grid(n, n, panel, dye, mat, size[a], size[b], True)


def welt_rect(cx, cy, cz, w, d, rad, thickness, dye, mat='Fabric'):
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


def sculpted_trunk(radius_top, radius_bot, height, root_count=7, cut_top=False):
    rings = []
    count = 48
    roots = [i * tau / root_count + rnd(-0.16, 0.16) for i in range(root_count)]
    steps = [0.0, 0.06, 0.16, 0.30, 0.48, 0.68, 0.85, 0.96, 1.0]
    for j, t in enumerate(steps):
        ring = []
        base_r = radius_bot * (1.0 - t) + radius_top * t
        for i in range(count + 1):
            a = i * tau / count
            flute = 0.066 * cos(a * 7 + sin(t * 3.5)) + 0.040 * sin(a * 15 + t * 4.2) + 0.016 * cos(21 * a - t * 5)
            root_inf = sum(exp(-34.0 * (1.0 - cos(a - b))) for b in roots)
            flare = ((1.0 - t) ** 4.2) * (0.08 + 0.34 * root_inf)
            r = base_r * (0.96 + flare + flute * (1.0 - 0.45 * t))
            x = r * cos(a)
            z = r * sin(a)
            light = (0.48 + 0.52 * (t ** 0.35)) * (1.0 + flute * 1.9) * (0.76 if j == len(steps) - 1 and cut_top else 1.0)
            ring.append(vertex((x, t * height, z), (i / count * 2.2, t * height / 88.0), rgb('f5e8d8'), light))
        if rings:
            for i in range(count):
                face([rings[-1][i], rings[-1][i + 1], ring[i + 1], ring[i]], 'Bark', True)
        rings.append(ring)

    for a in roots:
        dr = rnd(-0.18, 0.18)
        reach = radius_bot * rnd(1.20, 1.44)
        path = [
            (cos(a + dr * t) * (radius_bot * 0.65 + (reach - radius_bot * 0.65) * t),
             max(0.5, radius_bot * (0.40 * (1.0 - t ** 0.65))),
             sin(a + dr * t) * (radius_bot * 0.65 + (reach - radius_bot * 0.65) * t))
            for t in [0.0, 0.25, 0.55, 0.8, 1.0]
        ]
        sweep(path, [radius_bot * k for k in [0.22, 0.22, 0.16, 0.10, 0.04]], 'e4d5c4', 'Bark', 9)

    if cut_top:
        center = vertex((0, height, 0), (0.5, 0.5), rgb('fff2dc'), 1.0)
        edge = []
        for k in rings[-1]:
            bx, bz_neg, by = verts[k]
            z = -bz_neg
            edge.append(vertex((bx, height, z), (0.5 + bx / (2.08 * radius_top), 0.5 + z / (2.08 * radius_top)), rgb('f2d8b6'), 0.94))
        for i in range(count):
            face((center, edge[i], edge[i + 1]), 'Heartwood', False)


def holly_berry(x, y, z, r=2.2):
    lathe((x, y - r, z), [(0, 0), (r * 0.4, r * 0.85), (r, r), (r * 1.6, r * 0.82), (r * 2.0, 0)], 'd62828', 'Berry', 8)


# ===========================================================================
# 1. PHOTOREALISTIC SNOW-LADEN ALPINE BLUE SPRUCE (obs: 92x90 ref)
# ===========================================================================
snow_pillow((0, 0.0, 0), 38.0, 11.5, 36.0, seed=13, nu=20, nv=8)
sweep([(0, 0, 0), (0, 34, 0), (1, 96, 1), (0, 146, 0)], [13.5, 10.2, 5.8, 1.4], 'decbb6', 'Bark', 12)
emit('WinterPineTrunk')

# Swaying evergreen bough crown with individual drooping needle whorls & sculpted snow drifts
spruce_tones = ['1c3e36', '275247', '326456', '21473d', '18352e']
for tier in range(11):
    t = tier / 10.0  # 0 at bottom, 1 at spire tip
    y_base = 24.0 + t * 124.0
    max_len = (1.0 - t * 0.86) * 52.0 + 7.5
    boughs = max(4, int(round(9 - t * 4)))
    for b in range(boughs):
        ang = (b / boughs) * tau + tier * 0.72 + rnd(-0.18, 0.18)
        blen = max_len * rnd(0.84, 1.14)
        droop = -12.0 * (1.0 - t * 0.55)
        dx, dz = cos(ang), sin(ang)
        # Main branch needle sprays (left/right/center fans along the drooping bough)
        for seg in range(4):
            f = (seg + 0.4) / 4.0
            px = dx * blen * f
            py = y_base + droop * (f ** 1.35) + 3.0 * sin(f * pi)
            pz = dz * blen * f
            for side in (-1, 0, 1):
                sa = ang + side * (0.95 - f * 0.35) + rnd(-0.12, 0.12)
                slen = blen * (0.44 - 0.14 * f) * (0.85 if side == 0 else 1.0)
                tone = rng.choice(spruce_tones)
                pine_sprig((px, py, pz), (cos(sa) * slen, -3.5 * (1 - t * 0.4) + rnd(-2, 2.5), sin(sa) * slen),
                           slen * 0.36, 2.5, tone, 2)
        # Organic snow pillow resting atop the sunlit outer half of the bough
        if blen > 13.0 and (b + tier) % 5 != 0:
            sf = rnd(0.46, 0.72)
            sx = dx * blen * sf
            sy = y_base + droop * (sf ** 1.35) + 3.4
            sz = dz * blen * sf
            sr = blen * rnd(0.24, 0.34)
            snow_pillow((sx, sy, sz), sr * 1.25, max(3.2, sr * 0.46), sr * 0.88, seed=tier * 13 + b, rot_y=-ang, nu=10, nv=5)
# Snowy spire crown cap
snow_pillow((0, 148.0, 0), 7.5, 6.5, 7.5, seed=99, nu=12, nv=6)
emit('WinterPineCrown')


# ===========================================================================
# 2. WINTER GARDEN SHED + SNOW ROOF + ICICLES + SHOVEL (obs: 104x84)
# ===========================================================================
sw, sd = 104.0, 84.0
# Cut-stone foundation plinth & vertical board-and-batten cedar walls
board((0, 4.5, 0), (sw + 2, 9.0, sd + 2), 'c9c5bc', 1.2, mat='Stone', uv_scale=85.0)
board((0, 46.0, 0), (sw - 4, 74.0, sd - 4), 'b57d50', 1.2, mat='Cedar')
# Vertical cedar batten strips around sides & front corner trim
for s in (-1, 1):
    for sz in (-sd / 2 + 4, sd / 2 - 4):
        board((s * (sw / 2 - 4), 46.0, sz), (7.5, 75.0, 7.5), '96603b', 0.8, mat='Cedar')
    for j in range(5):
        pz = -sd / 2 + 14 + j * ((sd - 28) / 4.0)
        board((s * (sw / 2 - 1.6), 46.0, pz), (2.4, 72.0, 4.2), '98623d', 0.4, mat='Cedar')
# Double X-braced timber barn doors with forged iron strap hinges & brass handles
dw_s = (sw - 22.0) / 2.0
fz_s = sd / 2 - 1.2
for s in (-1, 1):
    dx = s * (dw_s / 2 + 2.2)
    board((dx, 42.0, fz_s), (dw_s, 60.0, 3.8), 'd8a26d', 0.7, mat='Cedar')
    # Perimeter door frame & X-braces
    for ds in (-1, 1):
        board((dx + ds * (dw_s / 2 - 2.6), 42.0, fz_s + 1.5), (4.8, 60.0, 2.6), 'ab7349', 0.5, mat='Cedar')
        board((dx, 42.0 + ds * 27.5, fz_s + 1.5), (dw_s, 4.8, 2.6), 'ab7349', 0.5, mat='Cedar')
    board((dx, 42.0, fz_s + 1.6), (3.8, 56.0, 2.0), 'ab7349', 0.3, (0, 0, s * 0.52), mat='Cedar')
    board((dx, 42.0, fz_s + 1.6), (3.8, 56.0, 2.0), 'ab7349', 0.3, (0, 0, -s * 0.52), mat='Cedar')
    for hy in (22.0, 62.0):
        board((dx + s * (dw_s / 2 - 5.5), hy, fz_s + 2.8), (11.0, 2.8, 1.4), '2c3037', 0.25, mat='Iron')
        stud(dx + s * (dw_s / 2 - 8.2), hy, fz_s + 3.4, 0.8, 'Iron')
    lathe((s * 5.2, 43.0, fz_s + 1.5), [(0, 1.5), (1.2, 1.6), (2.2, 2.8), (3.0, 0)], 'e5bc60', 'Brass', 12)
# Sloped slate roof + overhanging thick snow pillow + crystalline icicles
roof_pitch = 0.16
board((0, 86.5, 2.0), (sw + 16, 7.5, sd + 16), '525d69', 1.3, (roof_pitch, 0, 0), mat='Stone', uv_scale=70.0)
snow_slab((0, 94.5, 2.0), sw + 13, 12.0, sd + 13, seed=21, rot=(roof_pitch, 0, 0))
for ix in range(-int(sw / 2) + 4, int(sw / 2) - 2, 16):
    icicle(ix + rnd(-3, 3), 82.0, sd / 2 + 8.5, rnd(1.4, 2.2), rnd(8.0, 15.0))
# Leaning crimson-blade winter snow shovel on west wall
sx_sh, sz_sh = -sw / 2 - 6.0, 8.0
board((sx_sh, 10.5, sz_sh), (2.4, 17.0, 21.0), 'c83834', 0.8, (0, 0, -0.14), mat='PaintMetal')
board((sx_sh + 1.2, 10.5, sz_sh), (1.2, 15.0, 19.0), '9a2624', 0.4, (0, 0, -0.14), mat='PaintMetal')
sweep([(sx_sh - 1.2, 17.0, sz_sh), (sx_sh - 7.8, 66.0, sz_sh)], [1.7, 1.5], 'e2b27c', 'Cedar', 8)
sweep([(sx_sh - 7.8, 66.0, sz_sh - 5.2), (sx_sh - 8.6, 71.5, sz_sh - 4.2),
       (sx_sh - 8.6, 71.5, sz_sh + 4.2), (sx_sh - 7.8, 66.0, sz_sh + 5.2)], 1.4, '2d3138', 'Iron', 7)
emit('WinterShed')


# ===========================================================================
# 3. PORCH BENCH WITH SCULPTED WINTER PLAID CUSHION (obs: 132x52, top = 34)
# ===========================================================================
bw, bd = 132.0, 52.0
for sx in (-bw / 2 + 11, bw / 2 - 11):
    for sz in (-bd / 2 + 8, bd / 2 - 8):
        board((sx, 11.5, sz), (8.2, 23, 8.2), '9c6642', 1.1, mat='Cedar')
    board((sx, 9.5, 0), (6.5, 5.5, bd - 16), '945e3c', 0.8, mat='Cedar')
board((0, 9.5, 0), (bw - 24, 5.5, 6.5), '945e3c', 0.8, mat='Cedar')
board((0, 22.8, 0), (bw, 6.5, bd), 'dca974', 1.3, mat='Cedar')
cushion((0, 29.6, 0), (bw - 6.0, 8.2, bd - 6.0), 3.3, 'ffffff', bulge=1.0, mat='Plaid', tuft_xs=(-0.55, 0.0, 0.55))
welt_rect(0, 26.2, 0, bw - 6.4, bd - 6.4, 3.8, 0.75, 'f3e2c4', 'Fabric')
welt_rect(0, 33.1, 0, bw - 7.2, bd - 7.2, 4.0, 0.68, 'f3e2c4', 'Fabric')
for tx in (-0.55, 0.0, 0.55):
    lathe((tx * (bw - 6.0) * 0.5, 32.3, 0), [(0, 2.3), (0.8, 2.4), (1.2, 1.4), (1.3, 0)], 'f3e2c4', 'Fabric', 12)
emit('PorchBench')


# ===========================================================================
# 4. FROSTED CEDAR PRIVACY TRELLIS (obs: 98x28, height ~92)
# ===========================================================================
tw, td, th = 98.0, 28.0, 88.0
snow_pillow((0, 0.0, 0), tw * 0.57, 9.5, td * 0.90, seed=31, nu=20, nv=7)
board((0, 11.5, 0), (tw, 21.0, td), 'b88154', 1.3, mat='Cedar')
for s in (-1, 1):
    board((0, 22.2, s * (td / 2 - 1.0)), (tw + 3.5, 3.6, 4.5), 'dca874', 0.9, mat='Cedar')
    board((s * (tw / 2 - 4.8), th * 0.5 + 1.0, 0), (7.8, th - 2.0, 8.2), '9b6642', 1.0, mat='Cedar')
snow_slab((0, 24.5, 0), tw - 8.0, 6.0, td - 8.0, seed=19)
board((0, th - 2.0, 0), (tw + 12.0, 7.2, 11.5), 'b57d50', 1.1, mat='Cedar')
# Crisp cedar horizontal & vertical privacy lattice bars
for ly in (35.0, 50.0, 65.0, 78.0):
    board((0, ly, 0), (tw - 14.0, 4.2, 3.8), 'dda976', 0.5, mat='Cedar')
for lx in (-28.0, -9.5, 9.5, 28.0):
    board((lx, 55.0, 0), (3.8, th - 26.0, 3.4), 'cfa06c', 0.45, mat='Cedar')
# Thick sculpted snow blanket resting on the top beam + pine swag & crimson holly berries
snow_slab((0, th + 5.8, 0), tw + 11.0, 9.5, 14.5, seed=41)
for sx in (-tw * 0.28, tw * 0.28):
    for k in range(12):
        a = k * tau / 12.0
        pine_sprig((sx, th - 11.0, 5.5), (cos(a) * rnd(8, 13), sin(a) * rnd(6, 10) - 2, rnd(3, 7)),
                   3.2, 1.5, rng.choice(spruce_tones), 2)
    holly_berry(sx - 2.2, th - 10.0, 10.5, 2.3)
    holly_berry(sx + 2.4, th - 11.8, 10.8, 2.1)
    holly_berry(sx + 0.5, th - 7.8, 10.4, 2.0)
emit('SnowTrellis')


# ===========================================================================
# 5. CARVED STONE WINTER LANTERN PILLAR (obs: 58x58, height ~122)
# ===========================================================================
fw = 58.0
snow_pillow((0, 0.0, 0), fw * 0.68, 9.5, fw * 0.68, seed=47, nu=18, nv=7)
# Stepped carved ashlar stone plinth, chamfered shaft & corbelled capital
board((0, 7.5, 0), (fw, 15.0, fw), 'c4c0b8', 1.5, mat='Stone', uv_scale=72.0)
board((0, 17.0, 0), (fw * 0.86, 5.0, fw * 0.86), 'd0ccc3', 1.0, mat='Stone', uv_scale=72.0)
board((0, 43.0, 0), (fw * 0.72, 48.0, fw * 0.72), 'c8c4bc', 1.8, mat='Stone', uv_scale=72.0)
board((0, 69.5, 0), (fw * 0.94, 7.5, fw * 0.94), 'd5d1c8', 1.4, mat='Stone', uv_scale=72.0)
# Forged wrought-iron alpine lantern cage with warm glowing amber frost glass
board((0, 75.0, 0), (fw * 0.60, 4.2, fw * 0.60), '282c33', 0.7, mat='Iron')
board((0, 89.0, 0), (fw * 0.44, 24.5, fw * 0.44), 'ffdf98', 1.2, mat='LanternGlow')
for sx in (-1, 1):
    for sz in (-1, 1):
        board((sx * fw * 0.25, 89.0, sz * fw * 0.25), (3.6, 28.0, 3.6), '282c33', 0.4, mat='Iron')
# Overhanging iron pagoda eaves, pyramid roof, finial & petite snow cap
board((0, 103.5, 0), (fw * 0.76, 4.5, fw * 0.76), '282c33', 0.8, mat='Iron')
lathe((0, 105.5, 0), [(0, fw * 0.50), (14.5, 3.5), (18.0, 1.5), (20.5, 0)], '282c33', 'Iron', 4)
snow_pillow((0, 114.0, 0), fw * 0.34, 8.2, fw * 0.34, seed=53, nu=12, nv=6)
emit('FrostLanternPillar')


# ===========================================================================
# 6. SWEPT-DRY WINTER TREE STUMP + SNOW COLLAR (obs: 84x84, top = 32)
# ===========================================================================
snow_pillow((0, 0.0, 0), 49.0, 9.5, 49.0, seed=61, nu=22, nv=7)
sculpted_trunk(36.8, 41.0, 32.0, root_count=7, cut_top=True)
emit('SnowStump')


# ===========================================================================
# 7. SWEPT-DRY WINTER PICNIC TABLE + DRAPED TARTAN RUNNER (obs: 216x102, top = 42)
# ===========================================================================
pw, pd, ptop = 216.0, 102.0, 42.0
for sx in (-pw * 0.34, pw * 0.34):
    snow_pillow((sx, 0.0, 0), 27.0, 7.8, pd * 0.48, seed=71 if sx > 0 else 73, nu=16, nv=6)
    for tilt in (-0.33, 0.33):
        board((sx, (ptop - 6) * 0.5, tilt * 40.0), (10.5, ptop + 4, 11.5), '9c6540', 1.3, (tilt, 0, 0), mat='Cedar')
    board((sx, 13.5, 0), (9.5, 7.5, pd * 0.82), '945d3a', 1.0, mat='Cedar')
    board((sx, ptop - 11.5, 0), (8.5, 7.0, pd - 12), '945d3a', 0.9, mat='Cedar')
    for bz in (-18.0, 18.0):
        stud(sx + (5.2 if sx > 0 else -5.2), 13.5, bz, 1.8, 'Iron')
board((0, ptop - 13.5, 0), (pw * 0.74, 7.5, 8.5), '8f5937', 1.0, mat='Cedar')
for s in (-1, 1):
    board((s * pw * 0.20, 22.0, 0), (7.0, 32.0, 7.0), '8f5937', 0.8, (0, 0, s * 0.68), mat='Cedar')

plank_count = 5
gap = 2.4
plank_d = (pd - gap * (plank_count - 1)) / plank_count
plank_tones = ['f0c898', 'e4b988', 'f4cfa2', 'e8be8c', 'efc696']
for i in range(plank_count):
    pz = -pd / 2.0 + plank_d / 2.0 + i * (plank_d + gap)
    board((0, ptop - 4.4, pz), (pw, 8.8, plank_d), plank_tones[i], 1.4, mat='Cedar', shade=rnd(0.94, 1.02))
    for sx in (-pw * 0.34, pw * 0.34):
        sweep([(sx, ptop - 0.1, pz), (sx, ptop + 0.15, pz)], 1.05, '4c3a2e', 'Iron', 7)

rw = pw * 0.34
def tartan_pt(u, v):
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

grid(36, 28, tartan_pt, 'ffffff', 'Plaid', rw, pd + 36, True)
for u_edge in (0.0, 1.0):
    sweep([tartan_pt(u_edge, k / 24.0)[0] for k in range(25)], 0.52, 'e8c882', 'Fabric', 6)
for v_end in (0.0, 1.0):
    sweep([tartan_pt(k / 24.0, v_end)[0] for k in range(25)], 0.55, 'e8c882', 'Fabric', 6)
emit('SnowPicnicTable')


# ===========================================================================
# 8. DRY FIREWOOD STORAGE BENCH (Large map, obs: 76x160, top = 34)
# ===========================================================================
lw, ld, ltop = 76.0, 160.0, 34.0
snow_pillow((0, 0.0, 0), lw * 0.66, 7.5, ld * 0.56, seed=81, nu=18, nv=6)
for sz in (-ld / 2 + 8.0, ld / 2 - 8.0):
    board((0, (ltop - 8.0) * 0.5, sz), (lw - 4.0, ltop - 8.0, 9.5), '9a633e', 1.2, mat='Cedar')
# Stacked oak & white birch firewood logs tucked neatly underneath
for row in range(2):
    z_list = [z for z in range(-int(ld / 2) + 24, int(ld / 2) - 20, 14)]
    for idx_z, lz in enumerate(z_list):
        ly = 8.5 + row * 10.5
        lr = rnd(5.0, 5.8)
        mat_log = 'Birch' if (row + idx_z) % 2 == 1 else 'Bark'
        dye_log = 'f2ece2' if mat_log == 'Birch' else 'e6d5c3'
        sweep([(-lw / 2 + 7, ly, lz), (lw / 2 - 7, ly, lz)], lr, dye_log, mat_log, 10)
        # Cut heartwood log ends visible on east & west faces
        for sx in (-1, 1):
            sweep([(sx * (lw / 2 - 7.1), ly, lz), (sx * (lw / 2 - 6.6), ly, lz)], lr * 0.90, 'efd0a0', 'Heartwood', 10)
# 3 chamfered swept-dry cedar seat planks flush at y = 34
for i in range(3):
    px = -lw / 2 + 12.8 + i * 25.2
    board((px, ltop - 4.2, 0), (23.6, 8.4, ld), ['eec596', 'e2b786', 'f2cca0'][i], 1.3, mat='Cedar')
emit('SnowLogBench')


# ===========================================================================
# 9. WINTER HOUSE ARCHITECTURAL ASSEMBLIES
# ===========================================================================

# 9A. Glowing Winter French Patio Doors + Burgundy Drapes + Evergreen Pine Wreath
dw, dh = 248.0, 118.0
board((0, 5.0, 4.0), (dw + 34, 10.0, 16.0), 'c7c4bc', 1.4, mat='Stone', uv_scale=80.0)
board((0, dh + 14.5, 3.5), (dw + 32, 11.0, 11.0), 'f7faff', 1.1, mat='PaintedWood')
for s in (-1, 1):
    board((s * (dw / 2 + 9.0), dh / 2 + 9.0, 3.0), (14.0, dh + 8, 10.0), 'f7faff', 1.0, mat='PaintedWood')
# Warm golden lit indoor living room glow behind the glass (cleanly proud of the house siding!)
board((0, dh / 2 + 9.0, 2.4), (dw - 4, dh - 4, 1.2), 'ffca78', 0.2, mat='GlassWarm')
# Soft pleated burgundy indoor curtains
for s in (-1, 1):
    def drape(u, v):
        x = s * (dw / 2 - 22.0 + (u - 0.5) * 38.0)
        pleat = 1.6 * sin(u * 4.5 * tau)
        y = 10.0 + v * (dh - 4.0)
        z = 3.6 + pleat * 0.45
        return (x, y, z), 0.78 + 0.18 * sin(u * 4.5 * tau)
    grid(20, 8, drape, '9e3636', 'Fabric', 40, dh, True)
# Dark bronze sliding door frame & French mullion grid
for s in (-1, 1):
    board((s * (dw / 2 - 1.5), dh / 2 + 9.0, 5.0), (6.0, dh + 2, 7.0), '252a30', 0.6, mat='Iron')
board((0, dh + 9.0, 5.0), (dw + 4, 6.0, 7.0), '252a30', 0.6, mat='Iron')
board((0, 10.5, 5.0), (dw + 4, 5.0, 7.0), '252a30', 0.6, mat='Iron')
board((0, dh / 2 + 9.0, 5.8), (7.5, dh, 6.5), '252a30', 0.6, mat='Iron')
for sx in (-dw * 0.25, dw * 0.25):
    board((sx, dh / 2 + 9.0, 5.8), (2.6, dh - 4, 3.5), '2a2f36', 0.3, mat='Iron')
for my in (46.0, 84.0):
    board((0, my, 5.8), (dw - 4, 2.8, 3.5), '2a2f36', 0.3, mat='Iron')
board((0, dh / 2 + 9.0, 5.0), (dw - 6, dh - 6, 1.0), 'd8f0ff', 0.1, mat='Glass')
for s in (-1, 1):
    hx = s * 10.5
    sweep([(hx, 44, 7.5), (hx, 44, 11.5), (hx, 70, 11.5), (hx, 70, 7.5)], 1.45, 'e5bc60', 'Brass', 8)
# Sculpted evergreen pine wreath with crimson berries & red ribbon bow above the door!
wy, wz = 136.0, 9.0
for k in range(28):
    a = k * tau / 28.0
    px, py = cos(a) * 13.0, wy + sin(a) * 13.0
    ta = a + pi * 0.38
    pine_sprig((px, py, wz), (cos(ta) * 7.5, sin(ta) * 7.5, rnd(1.5, 4.2)), 2.8, 1.2, rng.choice(spruce_tones), 2)
for k in range(7):
    a = k * tau / 7.0
    holly_berry(cos(a) * 13.0, wy + sin(a) * 13.0, wz + 3.2, 2.2)
# Red velvet ribbon bow at bottom of wreath
for s in (-1, 1):
    board((s * 5.2, wy - 14.0, wz + 3.6), (7.5, 4.2, 2.0), 'c82b2b', 0.5, (0, 0, s * 0.35), mat='Berry')
    board((s * 3.0, wy - 19.5, wz + 3.2), (3.4, 10.0, 1.4), 'b52222', 0.3, (0, 0, -s * 0.25), mat='Berry')
emit('WinterPatioDoor')


# 9B. Glowing Winter Window + Forest Shutters + Snow Sill + Evergreen Holly Box
ww, wh = 114.0, 72.0
board((0, wh / 2 + 4.5, 3.5), (ww + 20, 8.5, 11.0), 'f7faff', 1.0, mat='PaintedWood')
board((0, -wh / 2 - 4.0, 6.0), (ww + 26, 7.5, 16.0), 'f7faff', 1.2, mat='PaintedWood')
snow_slab((0, -wh / 2 + 1.8, 9.5), ww + 20, 4.5, 10.5, seed=17)
for s in (-1, 1):
    board((s * (ww / 2 + 6.0), 0, 3.0), (11.0, wh + 6, 9.5), 'f7faff', 0.9, mat='PaintedWood')
board((0, 0, 2.6), (ww - 2, wh - 2, 1.2), 'ffca78', 0.2, mat='GlassWarm')
board((0, 0, 4.0), (ww - 4, wh - 4, 1.0), 'd8f0ff', 0.1, mat='Glass')
board((0, 0, 5.2), (ww, 4.2, 4.2), 'f7faff', 0.4, mat='PaintedWood')
for mx in (-ww * 0.17, ww * 0.17):
    board((mx, 0, 5.2), (2.6, wh, 3.4), 'f7faff', 0.3, mat='PaintedWood')
for s in (-1, 1):
    sx = s * (ww / 2 + 23.5)
    board((sx, 0, 2.2), (24.0, wh + 2, 3.2), '1e3a30', 0.5, mat='PaintedWood')
    for ds in (-1, 1):
        board((sx + ds * 10.2, 0, 3.8), (3.8, wh + 2, 3.0), '2c5244', 0.5, mat='PaintedWood')
        board((sx, ds * (wh / 2 - 2.0), 3.8), (24.0, 4.5, 3.0), '2c5244', 0.5, mat='PaintedWood')
    board((sx, 0, 3.8), (24.0, 4.0, 3.0), '2c5244', 0.5, mat='PaintedWood')
    for ly in range(-28, 30, 6):
        if abs(ly) < 4:
            continue
        board((sx, ly, 4.2), (17.5, 3.8, 2.0), '315b4c', 0.3, (-0.34, 0, 0), mat='PaintedWood')
    for hy in (-22, 22):
        board((sx - s * 7.5, hy, 5.2), (9.5, 2.4, 1.2), '282c32', 0.2, mat='Iron')
        stud(sx - s * 4.5, hy, 5.8, 0.7, 'Iron')
# Cedar winter window box with evergreen spruce boughs, frost snow puffs & crimson berries
box_y = -wh / 2 - 15.5
board((0, box_y, 11.5), (ww + 14, 16.5, 20.0), 'ba8454', 1.2, mat='Cedar')
board((0, box_y + 8.0, 11.5), (ww + 17, 3.2, 22.0), 'dca874', 0.8, mat='Cedar')
for s in (-1, 1):
    board((s * (ww * 0.35), box_y - 9.0, 8.0), (3.2, 12.0, 14.0), '282c32', 0.4, mat='Iron')
for i in range(44):
    ox = rnd(-ww * 0.48, ww * 0.48)
    oz = rnd(7.0, 18.0)
    ang = rnd(-pi, pi)
    pine_sprig((ox, box_y + 9.2, oz), (cos(ang) * rnd(6, 12), rnd(3, 11), rnd(4, 11) if oz > 14 else sin(ang) * 7),
               rnd(2.4, 3.8), rnd(1.5, 3.5), rng.choice(spruce_tones), 2)
for i in range(5):
    sx_p = -ww * 0.38 + (i / 4.0) * (ww * 0.76)
    snow_pillow((sx_p, box_y + 13.5, 13.0), 9.0, 4.2, 7.5, seed=30 + i, nu=10, nv=5)
    holly_berry(sx_p - 3, box_y + 15.0, 17.5, 2.2)
    holly_berry(sx_p + 2, box_y + 13.8, 18.2, 2.0)
emit('WinterWindow')


# 9C. Wrought-Iron Wall Coach Lantern & Edison Bulb
board((0, 0, 1.5), (9.0, 18.0, 3.0), '262a30', 0.7, mat='Iron')
sweep([(0, 4.0, 2.5), (0, 6.0, 9.0), (0, 3.5, 13.5)], 1.3, '262a30', 'Iron', 8)
lathe((0, 4.5, 13.5), [(0, 9.0), (3.5, 6.2), (6.5, 2.4), (8.0, 0.8), (9.0, 0)], '262a30', 'Iron', 6)
lathe((0, -10.5, 13.5), [(0, 0), (1.0, 2.2), (2.2, 6.0), (3.0, 6.5)], '262a30', 'Iron', 6)
for i in range(4):
    a = i * pi * 0.5 + pi * 0.25
    sweep([(cos(a) * 5.2, -7.8, 13.5 + sin(a) * 5.2), (cos(a) * 6.5, 4.5, 13.5 + sin(a) * 6.5)], 0.75, '262a30', 'Iron', 6)
lathe((0, -7.2, 13.5), [(0, 4.2), (5.5, 5.0), (11.0, 5.2), (11.2, 0)], 'ffe098', 'LanternGlow', 12)
emit('WinterLantern')

lathe((0, 0, 0), [(0, 0), (0.6, 2.0), (2.4, 3.4), (5.0, 3.6), (7.6, 2.2), (9.0, 1.8)], 'ffdd92', 'LanternGlow', 14)
lathe((0, 8.8, 0), [(0, 2.0), (0.8, 2.4), (3.6, 2.4), (4.5, 1.6), (5.2, 0)], 'd4a44d', 'Brass', 12)
emit('EdisonBulb')


# 9D. Snow-Laden Slate Roof Section (240u wide) with Exposed Rafters & Hanging Icicles
roof_w, roof_run, roof_rise = 240.0, 62.0, 20.0
pitch = atan2(roof_rise, roof_run)
roof_len = sqrt(roof_run ** 2 + roof_rise ** 2)
basis_r = Euler((pitch, 0, 0)).to_matrix()
def rloc(x, y, z):
    return V((0, 18.0, -4.0)) + basis_r @ V((x, y, z))
board(rloc(0, -2.5, roof_len * 0.5), (roof_w + 1, 4.2, roof_len), '8d5838', 0.5, (pitch, 0, 0), mat='Cedar')
for rx in (-96, -48, 0, 48, 96):
    board((rx, -4.0, 14.0), (7.5, 9.5, 36.0), '986340', 1.0, mat='Cedar')
# Dark slate shingle courses peeking near the eave lip beneath the thick sculpted snow blanket
board(rloc(0, 0.5, roof_len * 0.5), (roof_w + 1, 3.4, roof_len), '4a5664', 0.5, (pitch, 0, 0), mat='Stone', uv_scale=68.0)
snow_slab(rloc(0, 6.2, roof_len * 0.46), roof_w + 1, 11.5, roof_len * 0.90, seed=55, rot=(pitch, 0, 0), tile_x=True)
board((0, 0.5, roof_run - 6.0), (roof_w + 1, 5.8, 6.2), '2c3037', 0.9, mat='Iron')
for ix in range(-108, 112, 22):
    if (ix // 22) % 4 == 2:
        continue
    icicle(ix + rnd(-4, 4), -1.5, roof_run - 3.5, rnd(1.5, 2.5), rnd(11.0, 23.0))
emit('SnowRoofSection')


# 9E. Central Snow-Blanketed Craftsman Porch Gable Pediment
gw_p = 286.0
for j in range(9):
    bw_g = gw_p - j * 30.0
    if bw_g < 18.0:
        break
    board((0, 4.0 + j * 4.8, 12.0), (bw_g, 5.2, 22.0), 'd9e4ee', 0.5, mat='PaintedWood', shade=0.92 + j * 0.01)
board((0, 19.0, 23.5), (8.0, 34.0, 6.0), '9e6842', 0.7, mat='Cedar')
for s in (-1, 1):
    board((s * 42.0, 14.0, 23.5), (6.5, 36.0, 5.5), '9e6842', 0.6, (0, 0, s * 0.92), mat='Cedar')
g_rise, g_run = 46.0, gw_p * 0.52
g_len = sqrt(g_rise ** 2 + g_run ** 2)
g_ang = atan2(g_rise, g_run)
for s in (-1, 1):
    board((s * g_run * 0.5, g_rise * 0.5 + 3.0, 16.0), (g_len + 12.0, 6.5, 42.0), '4a5664', 1.0, (0, 0, -s * g_ang), mat='Stone')
    snow_slab((s * g_run * 0.5, g_rise * 0.5 + 8.5, 16.0), g_len + 8.0, 8.5, 38.0, seed=66 if s > 0 else 68, rot=(0, 0, -s * g_ang))
    board((s * g_run * 0.5, g_rise * 0.5 - 1.5, 35.5), (g_len + 14.0, 6.0, 4.0), 'f7faff', 0.7, (0, 0, -s * g_ang), mat='PaintedWood')
emit('SnowPorchGable')


# ===========================================================================
# 10. HORIZONTAL CEDAR PRIVACY FENCE MODULES WITH SNOW CAPS & POST LANTERNS
# ===========================================================================

# 10A. 100u Cedar Horizontal Privacy Fence Section with Snow Blanket Cap
sec_len = 100.0
board((0, 3.0, 0), (sec_len, 6.0, 20.0), 'c4c0b8', 0.9, mat='Stone', uv_scale=80.0)
for idx_b, by in enumerate(range(13, 72, 12)):
    tone = 'd8a26d' if idx_b % 2 == 0 else 'b47c4f'
    board((0, by, 0), (sec_len, 10.2, 9.5), tone, 1.0, mat='Cedar')
board((0, 74.0, 0), (sec_len, 5.2, 17.0), '9d6741', 1.0, mat='Cedar')
snow_slab((0, 79.8, 0), sec_len, 8.2, 16.0, seed=77, tile_x=True)
emit('WinterFenceSection')

# 10B. Square Cedar Fence Post with Snow Dome Cap
board((0, 44.0, 0), (22.0, 88.0, 22.0), '9c6640', 1.5, mat='Cedar')
board((0, 88.0, 0), (27.0, 5.2, 27.0), 'dca874', 1.2, mat='Cedar')
snow_pillow((0, 89.8, 0), 15.0, 7.2, 15.0, seed=83, nu=14, nv=6)
emit('WinterFencePost')

# 10C. Terminal Cedar Fence Post with Warm Glowing Wrought-Iron Post Lantern
board((0, 44.0, 0), (22.0, 88.0, 22.0), '9c6640', 1.5, mat='Cedar')
board((0, 88.0, 0), (27.0, 5.2, 27.0), 'dca874', 1.2, mat='Cedar')
board((0, 92.0, 0), (19.0, 3.2, 19.0), '282c32', 0.6, mat='Iron')
board((0, 101.0, 0), (13.0, 15.5, 13.0), 'ffe096', 1.0, mat='LanternGlow')
for sx in (-1, 1):
    for sz in (-1, 1):
        board((sx * 7.2, 101.0, sz * 7.2), (2.4, 17.0, 2.4), '282c32', 0.3, mat='Iron')
lathe((0, 109.0, 0), [(0, 13.5), (9.0, 2.2), (11.5, 0)], '282c32', 'Iron', 4)
snow_pillow((0, 114.0, 0), 10.5, 4.8, 10.5, seed=89, nu=12, nv=5)
emit('WinterLanternPost')


# ===========================================================================
# 11. EXTERIOR WINTER LANDSCAPING & STORYBOOK DETAILS
# ===========================================================================

# 11A. Exterior Stacked Firewood Shelter with Snow-Laden Roof
board((0, 2.5, 0), (84.0, 5.0, 42.0), '98623d', 0.9, mat='Cedar')
for sx in (-38.0, 38.0):
    board((sx, 25.0, 0), (6.5, 46.0, 38.0), '98623d', 0.9, mat='Cedar')
for row in range(4):
    cols = 6 - (row % 2)
    for col in range(cols):
        lx = (col - (cols - 1) * 0.5) * 11.8
        ly = 9.8 + row * 9.2
        mat_l = 'Birch' if (row + col) % 2 == 1 else 'Bark'
        dye_l = 'f2ece2' if mat_l == 'Birch' else 'e4d2bf'
        sweep([(lx, ly, -16.5), (lx, ly, 16.5)], 5.3, dye_l, mat_l, 9)
        for sz in (-1, 1):
            sweep([(lx, ly, sz * 16.4), (lx, ly, sz * 16.9)], 4.8, 'efd0a0', 'Heartwood', 9)
board((0, 50.0, 0), (94.0, 6.0, 50.0), 'd29e6a', 1.2, (0.12, 0, 0), mat='Cedar')
snow_slab((0, 56.2, 0), 92.0, 9.0, 48.0, seed=91, rot=(0.12, 0, 0))
emit('FirewoodShelter')

# 11B. Classic Sculpted Backyard Snowman (packed snow, knitted scarf, carrot, coal, twig arms, top hat)
snow_pillow((0, 0.0, 0), 34.0, 9.0, 34.0, seed=101, nu=16, nv=6)
# Three slightly organic packed-snow spheres
for cy_s, rad_s, sd_s in [(22.0, 25.5, 1), (53.0, 18.8, 2), (77.5, 13.5, 3)]:
    def snow_ball(u, v):
        phi = u * tau
        th = (v - 0.5) * pi
        wob = 1.0 + 0.04 * sin(phi * 3 + sd_s) * cos(th * 2)
        px = cos(th) * cos(phi) * rad_s * wob
        py = cy_s + sin(th) * rad_s * 0.94 * wob
        pz = cos(th) * sin(phi) * rad_s * wob
        ao = 0.78 + 0.22 * (sin(th) * 0.5 + 0.5)
        return (px, py, pz), ao
    grid(20, 12, snow_ball, 'f4f9ff', 'Snow', 60, 60, True)
# Knitted crimson scarf + draped tail
sweep([(cos(tau * i / 24) * 14.2, 65.5 + sin(tau * i / 12) * 0.8, sin(tau * i / 24) * 14.2) for i in range(25)],
      3.5, 'c43434', 'Fabric', 8, closed=True)
board((9.5, 54.0, 13.5), (7.5, 22.0, 3.0), 'c43434', 1.0, (0.18, 0.25, -0.14), mat='Fabric')
# Carrot nose, coal eyes & buttons
lathe((0, 77.5, 12.5), [(0, 2.8), (11.5, 0.6), (12.5, 0)], 'f47b24', 'Berry', 10)
for ex in (-4.8, 4.8):
    lathe((ex, 80.5, 11.8), [(0, 0), (1.0, 1.9), (2.2, 1.6), (3.0, 0)], '22262c', 'Iron', 8)
for by_b in (45.0, 53.0, 60.0):
    lathe((0, by_b, 17.5), [(0, 0), (1.0, 2.0), (2.4, 1.6), (3.0, 0)], '22262c', 'Iron', 8)
# Twig arms
for s in (-1, 1):
    sweep([(s * 16.0, 55.0, 2.0), (s * 31.0, 64.0, 5.0), (s * 38.0, 70.0, 6.0)], [1.8, 1.3, 0.8], '8c674a', 'Bark', 6)
    sweep([(s * 31.0, 64.0, 5.0), (s * 36.0, 62.0, 9.0)], [1.1, 0.6], '8c674a', 'Bark', 5)
# Top hat with red band & snow cap
lathe((0, 88.0, 0), [(0, 16.5), (2.5, 16.5), (2.8, 11.0), (18.5, 10.5), (19.0, 0)], '252930', 'Iron', 20)
lathe((0, 90.6, 0), [(0, 11.3), (3.2, 11.3)], 'c43434', 'Fabric', 20)
snow_pillow((0, 106.5, 0), 10.5, 4.2, 10.5, seed=107, nu=12, nv=5)
emit('Snowman')

# 11C. Frosted Garden Boulder with Snow Cap
def rock_pt(u, v):
    phi = u * tau
    th = (v - 0.5) * pi
    n = 1.0 + 0.16 * sin(phi * 3 + 1.2) * cos(th * 2) + 0.09 * cos(phi * 5 - th * 3)
    px = cos(th) * cos(phi) * 24.0 * n
    py = max(0.0, 8.0 + sin(th) * 14.0 * n)
    pz = cos(th) * sin(phi) * 19.0 * n
    return (px, py, pz), 0.72 + 0.28 * (sin(th) * 0.5 + 0.5)
grid(16, 10, rock_pt, 'b6b8bc', 'Stone', 55, 55, True)
snow_pillow((0, 15.5, 0), 21.0, 7.2, 16.5, seed=113, nu=14, nv=6)
emit('FrostedBoulder')

# 11D. Snow-Dusted Winterberry Holly Shrub
for i in range(46):
    a = i * 2.39996
    y = rnd(0.05, 0.90)
    r = sqrt(max(0.0, 1.0 - (y * 0.85) ** 2))
    ox, oy, oz = cos(a) * r * rnd(6, 20), 4.0 + y * rnd(12, 24), sin(a) * r * rnd(6, 20)
    pine_sprig((ox, oy, oz), (cos(a) * rnd(10, 17), rnd(2, 9), sin(a) * rnd(10, 17)),
               rnd(4.5, 7.0), 2.2, rng.choice(spruce_tones), 2)
snow_pillow((0, 23.0, 0), 22.0, 7.5, 20.0, seed=121, nu=16, nv=6)
for b in range(9):
    a = b * 2.39996
    holly_berry(cos(a) * rnd(14, 22), rnd(14, 23), sin(a) * rnd(14, 22), 2.4)
emit('WinterShrub')

# 11E. Sculpted Organic Shoveled Snowdrift Bank (reusable for deck corners)
snow_pillow((0, 0.0, 0), 34.0, 8.0, 19.0, seed=131, nu=20, nv=7)
emit('SnowBerm')

# 11F. Half-Buried Natural Bluestone Stepping Stones
def build_snow_flagstone(name, rx, rz, seed_offset):
    pts = []
    segs = 9
    for i in range(segs):
        a = tau * i / segs
        wob = 0.86 + 0.16 * sin(a * 3 + seed_offset) + 0.08 * cos(a * 5 - seed_offset)
        pts.append((cos(a) * rx * wob, sin(a) * rz * wob))
    tone = rgb('9ca8b6')
    h_top = 1.9
    bot_r, mid_r, top_r = [], [], []
    for px, pz in pts:
        rel = 0.30 * sin(px * 0.12 + seed_offset) * cos(pz * 0.14)
        bot_r.append(vertex((px * 1.03, 0.0, pz * 1.03), (px / 65.0, pz / 65.0), tone, 0.56))
        mid_r.append(vertex((px * 0.99, h_top * 0.72, pz * 0.99), (px / 65.0, pz / 65.0), tone, 0.86))
        top_r.append(vertex((px * 0.91, h_top + rel, pz * 0.91), (px / 65.0, pz / 65.0), tone, 1.0))
    center = vertex((0, h_top + 0.25, 0), (0, 0), tone, 1.04)
    for i in range(segs):
        j = (i + 1) % segs
        face((bot_r[i], bot_r[j], mid_r[j], mid_r[i]), 'Stone', True)
        face((mid_r[i], mid_r[j], top_r[j], top_r[i]), 'Stone', True)
        face((center, top_r[i], top_r[j]), 'Stone', False)
    # Soft snow drift lapping naturally onto one edge of the stepping stone
    snow_pillow((-rx * 0.34, 0.8, -rz * 0.18), rx * 0.52, 2.4, rz * 0.55, seed=int(seed_offset * 10), nu=12, nv=5)
    emit(name)

build_snow_flagstone('SnowFlagstoneA', 33.0, 20.0, 0.6)
build_snow_flagstone('SnowFlagstoneB', 30.0, 18.0, 2.7)


# ===========================================================================
# EXPORT GLB
# ===========================================================================
glb_path = out / 'winter_yard.glb'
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

"""Run Blender -b --factory-startup --python-exit-code 1 --python scripts/blender/kitchen.py.
Local kitchen coordinates in cm: Y up, +Z towards the camera (south).
Each asset is batched by surface finish; vertex dye (COLOR_0) encodes local colour and crevice AO.
"""
import bpy
import bmesh
from math import sin, cos, pi, exp, tau, sqrt
from mathutils import Vector, Euler
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[2] / 'public/models/kitchen'
out.mkdir(parents=True, exist_ok=True)

finishes = {}
for name, roughness in [
    ('Linen', 0.96),
    ('Oak', 0.46),
    ('Walnut', 0.48),
    ('Enamel', 0.34),
    ('Glaze', 0.20),
    ('Brass', 0.26),
    ('Steel', 0.24),
    ('CastIron', 0.62),
    ('Copper', 0.22),
    ('Foliage', 0.56),
    ('Weave', 0.84),
    ('Voile', 0.94),
    ('Shade', 0.85),
]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (1, 1, 1, 1)
    mat.roughness = roughness
    finishes[name] = mat

verts, faces, colors, uvs, slots = [], [], [], [], []
finish_names = list(finishes.keys())


def rgb(hexcode):
    return tuple((int(hexcode[i:i + 2], 16) / 255.0) ** 2.2 for i in (0, 2, 4))


def grid(nx, ny, point, color, finish='Linen', width=1.0, height=1.0):
    """point(u, v) returns ((x, y, z), ao) in cm (Y up, +Z towards camera)."""
    start = len(verts)
    dye = rgb(color)
    slot_idx = finish_names.index(finish)
    for j in range(ny + 1):
        v = j / ny
        for i in range(nx + 1):
            u = i / nx
            (x, y, z), ao = point(u, v)
            verts.append((x, -z, y))
            colors.append((*[min(1.0, max(0.0, c * ao)) for c in dye], 1.0))
            uvs.append((u * width / 110.0, v * height / 90.0))
            if i and j:
                k = start + j * (nx + 1) + i
                faces.append((k - nx - 2, k - nx - 1, k, k - 1))
                slots.append(slot_idx)


def emit(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for mat in finishes.values():
        mesh.materials.append(mat)
    for p, slot in zip(mesh.polygons, slots):
        p.material_index = slot
        p.use_smooth = True
    uv = mesh.uv_layers.new()
    tint = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for loop in mesh.loops:
        uv.data[loop.index].uv = uvs[loop.vertex_index]
        tint.data[loop.index].color = colors[loop.vertex_index]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.001)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for a in (verts, faces, colors, uvs, slots):
        a.clear()


def tube(points, radius, color, finish='Brass', sides=8, ao_scale=1.0):
    path = list(map(Vector, points))
    frames = []
    normal = Vector((0, 1, 0))
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)])
        if t.length < 1e-6:
            t = Vector((0, 1, 0))
        else:
            t.normalize()
        if abs(t.dot(normal)) > 0.98:
            normal = Vector((1, 0, 0)) if abs(t.x) < 0.8 else Vector((0, 0, 1))
        side = t.cross(normal).normalized()
        normal = side.cross(t).normalized()
        frames.append((normal, side))
    total_len = sum((path[i + 1] - path[i]).length for i in range(len(path) - 1))

    def sample(u, v):
        idx = min(len(path) - 1, max(0, round(v * (len(path) - 1))))
        a, b = frames[idx]
        r = radius(v) if callable(radius) else radius
        ang = tau * u
        offset = a * cos(ang) + b * sin(ang)
        shade = ao_scale * (0.86 + 0.14 * max(-1.0, min(1.0, offset.y * 0.7 + offset.z * 0.4)))
        return path[idx] + r * offset, shade

    grid(sides, len(path) - 1, sample, color, finish, tau * (radius(0.5) if callable(radius) else radius), max(4.0, total_len))


def hoop(center, r, color, finish='Brass', tube_r=0.55, sides=8, segs=36, plane='xz'):
    cx, cy, cz = center
    pts = []
    for i in range(segs + 1):
        a = tau * i / segs
        if plane == 'xz':
            pts.append((cx + r * cos(a), cy, cz + r * sin(a)))
        elif plane == 'xy':
            pts.append((cx + r * cos(a), cy + r * sin(a), cz))
        else:
            pts.append((cx, cy + r * cos(a), cz + r * sin(a)))
    tube(pts, tube_r, color, finish, sides)


def lathe(origin, profile, color, finish='Glaze', n=32, flutes=0, amount=0.0, rot=(0, 0, 0), ao_mult=1.0):
    ox, oy, oz = origin
    rmat = Euler(rot).to_matrix()
    h_span = abs(profile[-1][0] - profile[0][0]) + abs(profile[-1][1] - profile[0][1])
    r_max = max(p[1] for p in profile) + 0.5

    def surface(u, v):
        idx = min(len(profile) - 1, max(0, round(v * (len(profile) - 1))))
        h, r = profile[idx]
        rib = cos(flutes * tau * u) if flutes else 0.0
        rr = max(0.0, r + amount * rib)
        ang = tau * u
        local = Vector((rr * cos(ang), h, rr * sin(ang)))
        p = Vector((ox, oy, oz)) + rmat @ local
        shade = ao_mult * (0.88 + 0.12 * rib) * (0.92 + 0.08 * sin(ang))
        return p, shade

    grid(n, len(profile) - 1, surface, color, finish, max(4.0, r_max * tau), max(4.0, h_span))


def cushion(center, size, radius, color, bulge=0.0, tilt=(0, 0, 0), finish='Enamel', tuft=False, ao_base=1.0):
    """Six welded beveled panels with optional fabric bulge, creases, and button tufts."""
    half = Vector(size) * 0.5
    rad = min(radius, min(half.x, half.y, half.z) * 0.92)
    rot = Euler(tilt).to_matrix()
    for axis in range(3):
        a, b = (axis + 1) % 3, (axis + 2) % 3
        for sign in (-1, 1):
            def panel(u, v, axis=axis, a=a, b=b, sign=sign):
                s, t = -cos(pi * u), -cos(pi * v)
                p = Vector((0.0, 0.0, 0.0))
                p[axis], p[a], p[b] = sign * half[axis], s * half[a], t * half[b]
                q = Vector(max(-h + rad, min(h - rad, x)) for h, x in zip(half, p))
                diff = p - q
                pos = q + (diff.normalized() * rad if diff.length > 1e-6 else Vector((0, 0, 0)))
                loft = max(0.0, (1.0 - s * s) * (1.0 - t * t))
                fold = (sin(s * 22 + t * 4) + sin(t * 19 + s * 5)) * exp(-loft * 5.5)
                depth = 0.0
                if tuft and axis == 1 and sign > 0:
                    depth = sum(
                        exp(-((s - tx) ** 2 * 48.0 + (t - tz) ** 2 * 24.0))
                        for tx in (-0.52, 0.0, 0.52)
                        for tz in (-0.32, 0.32)
                    )
                if bulge:
                    pos[axis] += sign * (bulge * (loft ** 0.55) * (1.0 + fold * 0.34) - depth * 1.65)
                crease = 0.0
                if bulge and axis != 1:
                    wave = s * 28.0 + 1.8 * sin(s * 12.0) + t * 3.0
                    crease = exp(-loft * 4.8) * (0.45 + 0.4 * cos(t * 7.0)) * max(0.0, cos(wave)) ** 3
                    pos[axis] -= sign * bulge * 0.48 * crease
                edge_ao = 0.90 + 0.10 * (loft ** 0.25)
                shade = ao_base * edge_ao * (1.0 - 0.16 * crease) * (1.0 - 0.34 * depth)
                if axis == 1 and sign < 0:
                    shade *= 0.72
                return rot @ pos + Vector(center), shade

            n = 4 if finish in ('Walnut', 'Oak', 'Enamel', 'Steel', 'CastIron', 'Brass') else 6
            if bulge:
                n = 18 if max(size) > 90 else 12
            grid(n, n, panel, color, finish, size[a], size[b])
            if finish in ('Walnut', 'Oak'):
                for j in range(n + 1):
                    for i in range(n + 1):
                        su = (1.0 - cos(pi * i / n)) * half[a]
                        tv = (1.0 - cos(pi * j / n)) * half[b]
                        if half[b] > half[a]:
                            su, tv = tv, su
                        uvs[-(n + 1) ** 2 + j * (n + 1) + i] = (su / 110.0, tv / 90.0)


def welt_rect(cx, cy, cz, w, d, rad, color, finish='Linen', r_tube=0.58):
    pts = []
    rad = min(rad, w * 0.45, d * 0.45)
    for k in range(4):
        for i in range(6):
            angle = pi / 2.0 * (k + i / 5.0)
            sx = 1 if k in (0, 3) else -1
            sz = 1 if k < 2 else -1
            pts.append((cx + sx * (w / 2.0 - rad) + rad * cos(angle),
                        cy,
                        cz + sz * (d / 2.0 - rad) + rad * sin(angle)))
    tube(pts + [pts[0]], r_tube, color, finish, 7)


def herb_foliage(origin, count, length, palette=('4b7a38', '38632d', '6e9944', '426e35')):
    ox, oy, oz = origin
    for i in range(count):
        angle = i * 2.39996
        rad = Vector((cos(angle), 0.0, sin(angle)))
        tang = Vector((-sin(angle), 0.0, cos(angle)))
        up = Vector((0.0, 1.0, 0.0))
        stem = Vector((ox, oy, oz))
        spread = 0.24 + 0.30 * (sin(i * 3.7) ** 2)
        lift = 0.42 + 0.85 * (i / max(1, count))
        start = stem + length * (rad * spread + up * lift * 0.55)
        tube([stem, (stem + start) * 0.5 - rad * (length * 0.08), start], max(0.28, length * 0.032), '4f6b36', 'Foliage', 5)

        def leaf(u, v, start=start, rad=rad, tang=tang, i=i):
            t = 2.0 * u - 1.0
            w = (sin(pi * v) ** 0.68) * (1.0 + 0.18 * sin(v * 5.0))
            arch = 0.48 * sin(v * pi) - v * (0.46 - (i / max(1, count)) * 0.55) + abs(t) * w * 0.16
            pt = start + length * (rad * (v * 0.86) + tang * (t * w * 0.42) + up * arch)
            vein = 1.28 if abs(t) < 0.05 else (0.72 + 0.26 * v + 0.16 * abs(t))
            return pt, vein

        grid(6, 8, leaf, palette[i % len(palette)], 'Foliage', length * 0.8, length)


def potted_herb(origin, pot_r=7.2, pot_h=12.5, pot_hex='c76b4b', leaf_count=14, leaf_len=8.2):
    ox, oy, oz = origin
    # Glazed ceramic saucer
    lathe((ox, oy, oz), [(0, pot_r * 0.85), (0.4, pot_r * 1.05), (2.1, pot_r * 1.12), (2.3, pot_r * 1.04), (1.0, pot_r * 0.82)],
          'efe6d5', 'Glaze', 26)
    # Ribbed terracotta pot
    lathe((ox, oy + 0.8, oz), [
        (0, pot_r * 0.72),
        (pot_h * 0.82, pot_r * 0.96),
        (pot_h * 0.86, pot_r * 1.06),
        (pot_h, pot_r * 1.06),
        (pot_h, pot_r * 0.93),
        (pot_h * 0.84, pot_r * 0.90),
    ], pot_hex, 'Weave', 32, 18, 0.14)
    # Rich dark potting soil mound
    lathe((ox, oy + 0.8, oz), [(pot_h * 0.84, 0.0), (pot_h * 0.90, pot_r * 0.55), (pot_h * 0.85, pot_r * 0.90)],
          '3d281c', 'Weave', 18)
    herb_foliage((ox, oy + pot_h * 0.88, oz), leaf_count, leaf_len)


# =============================================================================
# 1. Pantry: Bespoke Shaker Larder & Glazed China Hutch (116 x 187 x 108, top=187)
# =============================================================================
# Recessed dark toe-kick plinth
cushion((0, 5.0, -2.0), (110, 10, 98), 0.8, '2a211b', finish='Walnut', ao_base=0.68)
# Main outer sage-lacquer cabinet body (with open upper display alcove)
for side in (-1, 1):
    cushion((side * 55.5, 95.5, 0), (5, 171, 104), 0.9, '6f9c8c', finish='Enamel')
cushion((0, 95.5, -50.0), (106, 171, 4), 0.8, '3d291e', finish='Walnut', ao_base=0.72)
# Lower cabinet bulkhead & doors (y = 10..84)
cushion((0, 47.0, -2.0), (106, 72, 96), 1.0, '5c8778', finish='Enamel', ao_base=0.82)
for side in (-1, 1):
    dx = side * 27.2
    # Shaker door panel + raised stile/rail frame
    cushion((dx, 47.0, 48.5), (52.5, 70.0, 4.0), 1.1, '7da898', finish='Enamel')
    cushion((dx, 47.0, 50.2), (39.0, 55.0, 1.8), 0.6, '6b9686', finish='Enamel', ao_base=0.88)
    for sx in (-1, 1):
        cushion((dx + sx * 22.8, 47.0, 50.8), (6.6, 69.5, 2.2), 0.65, '88b3a3', finish='Enamel')
    for sy in (-1, 1):
        cushion((dx, 47.0 + sy * 31.2, 50.8), (39.5, 7.0, 2.2), 0.65, '88b3a3', finish='Enamel')
    # Turned brass knob & mortise hinges
    kx = dx - side * 19.5
    lathe((kx, 52.0, 51.8), [(0, 2.2), (0.8, 2.2), (1.3, 1.1), (2.7, 1.1), (3.4, 2.7), (4.2, 2.5), (4.5, 0)],
          'e3b668', 'Brass', 18, rot=(pi / 2, 0, 0))
    for hy in (22.0, 72.0):
        tube([(dx + side * 26.2, hy - 3.2, 51.5), (dx + side * 26.2, hy + 3.2, 51.5)], 0.72, 'd8ab5e', 'Brass', 8)

# Solid American Walnut waist counter ledge (y = 83..88)
cushion((0, 85.5, 1.0), (115, 5.0, 107), 1.2, 'e8a46e', finish='Walnut')

# Upper Hutch interior dark walnut back & 3 display shelves (y = 88..179)
cushion((0, 133.5, -44.0), (105, 91, 3), 0.5, '5c3824', finish='Walnut', ao_base=0.65)
for sy in (116.0, 147.0):
    cushion((0, sy, -5.0), (105, 3.2, 82), 0.7, 'dca06d', finish='Walnut', ao_base=0.86)

# Stocked pantry shelves inside the glazed hutch (visible right through the mullioned glass!)
# Bottom shelf (y = 88): woven rattan storage baskets & copper kettle
for bx in (-26.0, 24.0):
    cushion((bx, 98.5, 8.0), (36, 19, 44), 2.4, 'c7965d', finish='Weave', ao_base=0.88)
    welt_rect(bx, 108.0, 8.0, 36.5, 44.5, 2.5, 'ddb078', 'Weave', 0.85)
# Middle shelf (y = 117.6): glass & stoneware dry-goods jars (pasta, jam, honey, coffee)
for jx, jh, jr, col in [(-36, 19, 6.8, 'e8c274'), (-18, 22, 7.2, 'c9523b'), (16, 21, 7.0, 'f2e3c6'), (35, 17, 6.5, '6e4732')]:
    lathe((jx, 117.6, 12.0), [(0, jr * 0.9), (2, jr), (jh - 3, jr), (jh - 1, jr * 0.78), (jh, jr * 0.82)], col, 'Glaze', 22)
    lathe((jx, 117.6 + jh, 12.0), [(0, jr * 0.86), (2.4, jr * 0.86), (2.6, 0)], 'd69b67', 'Walnut', 20)
# Top shelf (y = 148.6): stacked glazed ceramic bowls & stoneware pitcher
for stack_i in range(4):
    by = 148.6 + stack_i * 3.8
    lathe((-27.0, by, 12.0), [(0, 5.2), (1.2, 8.5), (5.0, 11.2), (5.2, 10.4), (1.8, 5.0)],
          'f7efe0' if stack_i % 2 == 0 else '8cb5a4', 'Glaze', 24)
lathe((25.0, 148.6, 12.0), [(0, 6.5), (4, 8.8), (13, 8.2), (18, 5.6), (22, 6.4), (22, 5.4), (14, 4.8)], 'f5ead6', 'Glaze', 26)
tube([(31.0, 154.0, 12.0), (35.5, 157.0, 12.0), (35.5, 165.0, 12.0), (30.5, 168.0, 12.0)], 1.0, 'f5ead6', 'Glaze', 8)

# Upper Mullioned Hutch Door Frames (open window cutouts for Three.js glass panes!)
for side in (-1, 1):
    dx = side * 27.2
    # Left & right vertical stiles of each upper door
    for sx in (-1, 1):
        cushion((dx + sx * 22.8, 133.5, 49.5), (6.8, 90.0, 3.8), 0.75, '84b0a0', finish='Enamel')
    # Top, bottom & two horizontal muntin bars
    for hy, hh in [(91.5, 7.0), (119.5, 2.8), (147.5, 2.8), (175.5, 7.0)]:
        cushion((dx, hy, 49.5), (40.0, hh, 3.4), 0.65, '84b0a0', finish='Enamel')
    # Center vertical muntin bar
    cushion((dx, 133.5, 49.3), (2.4, 80.0, 2.8), 0.5, '84b0a0', finish='Enamel')
    kx = dx - side * 19.8
    lathe((kx, 126.0, 51.2), [(0, 2.0), (1.0, 1.0), (2.6, 1.0), (3.3, 2.5), (4.0, 0)],
          'e3b668', 'Brass', 16, rot=(pi / 2, 0, 0))

# Stepped Walnut/Oak Crown Moulding & exact flat jumpable top slab at Y = 187.0!
cushion((0, 180.5, 0.5), (114, 3.2, 106), 0.8, '7da898', finish='Enamel')
cushion((0, 184.5, 1.0), (116, 5.0, 108), 1.1, 'f0b47d', finish='Walnut')
emit('Pantry')


# =============================================================================
# 2. Fridge: Retro-Modern Bespoke Sage-Enamel & Chrome Refrigerator (116 x 183 x 108, top=183)
# =============================================================================
# Leveling feet & dark recessed lower toe-grille
for sx in (-44, 44):
    for sz in (-40, 40):
        lathe((sx, 0, sz), [(0, 3.6), (4.5, 3.8), (4.6, 0)], '23282e', 'CastIron', 14)
cushion((0, 5.0, 38.0), (102, 7.5, 18), 1.0, '262e33', finish='CastIron', ao_base=0.6)
for ly in (3.2, 5.2, 7.2):
    cushion((0, ly, 47.4), (92, 0.9, 1.6), 0.3, '48545c', finish='Steel')

# Sculpted rounded-corner main insulated body (y = 8..183, exact flat top at 183.0!)
cushion((0, 95.5, -5.0), (114, 175.0, 94), 6.5, '6fa090', finish='Enamel')
# Top rounded retro crown cap flush at y = 183.0
cushion((0, 179.0, -2.0), (115, 8.0, 100), 3.6, '7eb0a0', finish='Enamel')

# Dark charcoal rubber magnetic door gaskets (recessed behind doors)
cushion((0, 39.5, 42.5), (109, 55.0, 3.5), 3.2, '252c30', finish='CastIron', ao_base=0.55)
cushion((0, 124.5, 42.5), (109, 105.0, 3.5), 3.6, '252c30', finish='CastIron', ao_base=0.55)

# Pillowed lower freezer door (y = 11..68) & tall upper fridge door (y = 71..178)
cushion((0, 39.5, 47.5), (112, 56.5, 9.5), 4.2, '88baa8', finish='Enamel', bulge=0.65)
cushion((0, 124.5, 47.5), (112, 106.5, 9.5), 4.6, '8ebfae', finish='Enamel', bulge=0.75)

# Machined brushed-stainless tubular handles with cylindrical standoffs (left side, facing center)
for y_lo, y_hi in [(24.0, 55.0), (86.0, 152.0)]:
    hx = -41.0
    for sy in (y_lo + 3.5, y_hi - 3.5):
        tube([(hx, sy, 52.0), (hx, sy, 57.5)], 1.65, 'e3eaee', 'Steel', 12)
        hoop((hx, sy, 52.4), 2.3, 'cdd7dc', 'Steel', 0.55, 8, 20, 'xy')
    tube([(hx, y_lo, 57.8), (hx, y_hi, 57.8)], 1.95, 'eef4f7', 'Steel', 14)
    for cap_y in (y_lo, y_hi):
        lathe((hx, cap_y, 57.8), [(-0.2, 1.95), (0.8, 1.6), (1.3, 0)], 'eef4f7', 'Steel', 14,
              rot=(0 if cap_y == y_hi else pi, 0, 0))

# Brushed-brass retro emblem crest across upper center
cushion((0, 163.0, 52.8), (28, 4.2, 1.4), 0.6, 'e6ba6c', finish='Brass')
for wx in (-16.5, 16.5):
    cushion((wx, 163.0, 52.6), (5.0, 1.8, 1.0), 0.4, 'e6ba6c', finish='Brass')

# Fridge-door lived-in Polaroid cat photos, shopping list & ceramic magnets
cushion((18.0, 138.0, 52.8), (19, 22, 0.8), 0.3, 'fcf8ee', tilt=(0, 0, -0.14), finish='Enamel')
cushion((17.6, 139.8, 53.1), (15, 15, 0.5), 0.2, '4c6c68', tilt=(0, 0, -0.14), finish='Weave')
cushion((31.0, 114.0, 52.8), (17, 21, 0.8), 0.3, 'f6e4bc', tilt=(0, 0, 0.11), finish='Weave')
for mx, my, mcol in [(13.0, 148.5, 'e04f35'), (34.0, 123.5, 'eab449'), (23.0, 128.0, '38756e'), (-14.0, 132.0, 'e36d4f')]:
    lathe((mx, my, 53.1), [(0, 2.7), (1.4, 2.5), (1.9, 0)], mcol, 'Glaze', 16, rot=(pi / 2, 0, 0))
emit('Fridge')


# =============================================================================
# 3. SinkBasin: Recessed Fireclay Farmhouse Sink & Brushed-Brass Bridge Faucet
# Placed at (basin, 68, 58) where counter top is Y = 68 (local Y = 0 is counter plane!)
# Walkable front strip is Z_world >= 76 -> local Z >= +18. Keep open basin in local Z in [-21, +21]!
# =============================================================================
# Molded glossy fireclay perimeter rim sitting 1.1 cm proud on counter cutout (118 x 46, local Z in [-23, +23])
for side in (-1, 1):
    cushion((side * 55.5, 0.4, 0.0), (7.0, 2.2, 46.0), 1.0, 'fbf7ee', finish='Glaze')
cushion((0.0, 0.4, -19.5), (104.0, 2.2, 7.0), 1.0, 'fbf7ee', finish='Glaze')
cushion((0.0, 0.4, 19.5), (104.0, 2.2, 7.0), 1.0, 'fbf7ee', finish='Glaze')

# Deep sculpted glazed porcelain basin interior walls & sloped floor (local Y = -21 .. +0.8)
def sink_bowl(u, v):
    # u around perimeter (0..1), v from bottom (0) to top rim (1)
    ang = tau * u
    ca, sa = cos(ang), sin(ang)
    # Superellipse cross-section for rounded rectangular porcelain basin
    rx = 51.0 * (0.86 + 0.14 * (v ** 0.7))
    rz = 16.2 * (0.82 + 0.18 * (v ** 0.7))
    sx = (1 if ca >= 0 else -1) * (abs(ca) ** 0.42) * rx
    sz = (1 if sa >= 0 else -1) * (abs(sa) ** 0.42) * rz
    sy = -20.5 + 21.2 * (v ** 0.82)
    ao = 0.62 + 0.38 * (v ** 0.65)
    return (sx, sy, sz), ao

grid(64, 14, sink_bowl, 'f7f3ea', 'Glaze', 260, 24)
# Porcelain basin floor slab + recessed stainless steel basket strainer drain
cushion((0.0, -20.6, 0.0), (92.0, 1.2, 28.0), 0.5, 'efebe0', finish='Glaze', ao_base=0.72)
lathe((0.0, -20.0, -1.0), [(0, 6.4), (0.5, 6.4), (0.6, 4.6), (0.1, 4.2), (0.0, 0)], 'd7e0e4', 'Steel', 24)
lathe((0.0, -19.9, -1.0), [(0, 1.6), (0.7, 1.4), (0.8, 0)], '404a50', 'CastIron', 16)
# Chrome overflow plate on rear basin wall
cushion((0.0, -6.5, -15.6), (9.5, 3.2, 0.8), 0.4, 'd7e0e4', finish='Steel')

# Sculptural Brushed-Brass Bridge Faucet behind basin (local Z = -20.5)
for sx in (-12.0, 12.0):
    # Deck escutcheon + vertical union column
    lathe((sx, 1.2, -20.5), [(0, 3.4), (1.2, 3.2), (1.8, 1.8), (11.5, 1.5)], 'e4b766', 'Brass', 20)
    # Hot/Cold cross-handle & porcelain lever
    tube([(sx, 10.5, -20.5), (sx + (5.8 if sx > 0 else -5.8), 10.5, -20.5)], 0.95, 'fffaf0', 'Glaze', 10)
    lathe((sx, 11.5, -20.5), [(0, 1.7), (1.8, 1.5), (2.2, 0)], 'e4b766', 'Brass', 14)
# Horizontal bridge bar
tube([(-12.0, 9.2, -20.5), (12.0, 9.2, -20.5)], 1.35, 'e4b766', 'Brass', 12)
# Center valve body + high-arc gooseneck spout curving out over the basin!
lathe((0.0, 8.0, -20.5), [(0, 2.5), (5.0, 2.2), (6.5, 1.7)], 'e4b766', 'Brass', 20)
spout_pts = []
for i in range(22):
    t = i / 21.0
    if t < 0.35:
        u = t / 0.35
        spout_pts.append((0.0, 14.0 + u * 15.0, -20.5))
    else:
        u = (t - 0.35) / 0.65
        ang = pi * u
        spout_pts.append((0.0, 29.0 + 10.5 * sin(ang), -11.0 - 9.5 * cos(ang)))
tube(spout_pts, 1.42, 'e8bc6b', 'Brass', 14)
# Flared pull-down sprayer bell nozzle at spout tip (0, 29.0, -1.5)
lathe((0.0, 24.8, -1.5), [(0, 2.4), (0.6, 2.5), (3.8, 1.65), (4.4, 1.5)], 'e8bc6b', 'Brass', 20)

# Countertop sink-side accessories (amber glass soap pump + stoneware sponge caddy, kept at rear Z=-20)
lathe((34.0, 1.2, -19.5), [(0, 3.8), (1.0, 4.1), (9.5, 4.1), (11.8, 1.7), (13.2, 1.7)], 'b86b2b', 'Glaze', 22)
tube([(34.0, 14.4, -19.5), (34.0, 17.2, -19.5), (34.0, 17.0, -15.6)], 0.58, 'e4b766', 'Brass', 8)
cushion((-36.0, 3.2, -19.0), (14.0, 4.2, 8.5), 1.4, 'efe7d6', finish='Glaze')
cushion((-36.0, 5.8, -19.0), (10.5, 3.0, 6.2), 1.4, 'e3be6b', tilt=(0.12, 0.08, 0), finish='Weave')
emit('SinkBasin')


# =============================================================================
# 4. SinkShelf: Walnut Open Wall Shelf & Hanging Hammered-Copper Cookware Rail
# Placed at (basin, 152, 28) on North Wall
# =============================================================================
# Solid walnut shelf board + two sculpted brass wall corbel brackets
cushion((0.0, 13.0, 17.0), (146.0, 4.6, 30.0), 1.1, 'e8a56e', finish='Walnut')
for bx in (-52.0, 52.0):
    cushion((bx, 4.0, 3.0), (3.2, 16.0, 2.4), 0.5, 'dfaee0' if False else 'e0b262', finish='Brass')
    tube([(bx, -2.5, 3.8), (bx, 5.5, 13.5), (bx, 10.6, 27.5)], 1.05, 'e0b262', 'Brass', 10)

# Brass hanging pot rail under shelf + S-hooks + 3 graduated French Copper Skillets!
tube([(-58.0, 8.2, 13.0), (58.0, 8.2, 13.0)], 0.95, 'e4b766', 'Brass', 10)
for sx in (-56.0, 56.0):
    tube([(sx, 8.2, 2.0), (sx, 8.2, 13.5)], 0.85, 'e4b766', 'Brass', 8)

for px, pr, pd in [(-38.0, 14.5, 4.8), (2.0, 16.8, 5.4), (42.0, 12.6, 4.4)]:
    # S-hook + riveted brass handle hanging down to copper pan body
    tube([(px, 8.6, 13.0), (px, 3.5, 13.4)], 0.55, 'e4b766', 'Brass', 7)
    hy = -11.5
    cushion((px, -4.5, 13.2), (3.2, 16.5, 1.4), 0.5, 'e8bc6b', finish='Brass')
    # Copper pan drum facing +Z (showing gleaming copper exterior & tin rim!)
    lathe((px, hy - pr + 2.0, 12.5), [
        (0, pr * 0.84),
        (0.6, pr * 0.88),
        (pd, pr),
        (pd, pr - 1.1),
        (1.0, pr * 0.82),
        (1.0, 0),
    ], 'e07d4a', 'Copper', 32, rot=(pi / 2, 0, 0))
    hoop((px, hy - pr + 2.0, 12.5 + pd * 0.95), pr - 0.5, 'dce3e6', 'Steel', 0.65, 8, 32, 'xy')

# Shelf top styling: stoneware mugs, white ceramic teapot, glass spice jars
for mx, mcol in [(-46.0, 'f7efe0'), (-31.0, '7aa696')]:
    lathe((mx, 15.3, 18.0), [(0, 4.2), (9.5, 4.5), (9.5, 3.8), (1.2, 3.6)], mcol, 'Glaze', 20)
    tube([(mx + 4.3, 17.5, 18.0), (mx + 6.8, 19.8, 18.0), (mx + 4.3, 22.5, 18.0)], 0.65, mcol, 'Glaze', 7)
# Teapot
lathe((6.0, 15.3, 17.0), [(0, 5.8), (3.5, 9.2), (9.5, 8.8), (13.0, 5.2), (14.2, 5.6), (15.8, 1.8), (16.2, 0)],
      'faf3e6', 'Glaze', 26)
tube([(14.0, 20.0, 17.0), (19.5, 25.0, 17.0), (21.0, 26.5, 17.0)], 1.2, 'faf3e6', 'Glaze', 8)
tube([(-2.2, 18.5, 17.0), (-6.8, 22.5, 17.0), (-2.0, 26.0, 17.0)], 1.0, 'faf3e6', 'Glaze', 8)
for jx, jcol in [(34.0, 'c85a32'), (46.0, 'd9a441'), (57.0, '5c7a42')]:
    lathe((jx, 15.3, 19.0), [(0, 3.6), (10.5, 3.6), (12.0, 2.8)], jcol, 'Glaze', 18)
    lathe((jx, 27.3, 19.0), [(0, 3.0), (2.2, 3.0), (2.3, 0)], 'd49b66', 'Walnut', 16)
emit('SinkShelf')


# =============================================================================
# 5. RangeUnit: Dual-Fuel Chef's Range, Simmering Cast-Iron Dutch Oven & Front Oven Door
# Placed at (stove, 0, 84) where counter spans Z in [-56, +56] (world Z = 28..140), top Y = 68
# =============================================================================
# Brushed stainless recessed cooktop spill tray (Y = 68.4, Z in [-44, +20])
cushion((0.0, 68.3, -12.0), (136.0, 1.8, 66.0), 0.8, 'cfd8dc', finish='Steel')
cushion((0.0, 68.7, -12.0), (128.0, 0.8, 58.0), 0.4, '252b30', finish='CastIron', ao_base=0.72)

# Heavy continuous matte cast-iron burner grates (low-profile Y = 68.8..70.4 so front stays neat)
for side in (-1, 1):
    gx = side * 33.0
    # Outer grate perimeter frame
    welt_rect(gx, 69.8, -12.0, 58.0, 54.0, 3.0, '2c3238', 'CastIron', 1.15)
    for dz in (-14.5, 14.5):
        bz = -12.0 + dz
        # Brass gas burner spreader cap & cast-iron flame base
        lathe((gx, 68.9, bz), [(0, 7.2), (1.1, 6.6), (1.3, 0)], '363d44', 'CastIron', 22)
        lathe((gx, 70.1, bz), [(0, 5.4), (0.6, 5.0), (0.7, 0)], 'd9a959', 'Brass', 22)
        # 6 spider grate fingers radiating over each burner
        for f_i in range(6):
            fa = f_i * tau / 6.0
            tube([(gx + 14.0 * cos(fa), 70.2, bz + 12.5 * sin(fa)),
                  (gx + 5.2 * cos(fa), 70.5, bz + 4.8 * sin(fa))], 0.82, '2e343a', 'CastIron', 6)

# Signature Flame-Orange Enameled Cast-Iron Dutch Oven on rear-left burner (-33, Y=70.5, Z=-26.5 -> world Z=57.5, inside backsplash collider!)
pot_x, pot_z = -33.0, -26.5
# Subtle blue-amber gas simmer flame ring beneath Dutch oven!
hoop((pot_x, 69.9, pot_z), 7.6, 'ffb85c', 'Shade', 0.65, 8, 24, 'xz')
lathe((pot_x, 70.6, pot_z), [
    (0, 15.5),
    (2.0, 18.2),
    (18.5, 19.8),
    (19.5, 20.6),
    (19.5, 19.0),
    (3.0, 17.0),
], 'df492f', 'Glaze', 36)
# Cast-iron side loop handles
for sx in (-1, 1):
    tube([(pot_x + sx * 19.5, 87.5, pot_z - 4.5),
          (pot_x + sx * 24.5, 88.0, pot_z),
          (pot_x + sx * 19.5, 87.5, pot_z + 4.5)], 1.25, '2a3036', 'CastIron', 8)
# Domed concentric-ring enameled lid + turned brass center knob
lathe((pot_x, 90.0, pot_z), [
    (0, 20.5),
    (1.2, 20.5),
    (3.6, 15.0),
    (5.2, 7.5),
    (5.8, 0.0),
], 'ef5e3f', 'Glaze', 36, flutes=0)
for rr in (16.5, 11.5):
    hoop((pot_x, 93.2 if rr > 14 else 94.7, pot_z), rr, 'd4432a', 'Glaze', 0.45, 7, 30, 'xz')
lathe((pot_x, 95.6, pot_z), [(0, 2.2), (1.4, 1.4), (3.0, 4.2), (4.0, 3.8), (4.3, 0)], 'e6ba6c', 'Brass', 20)

# Chef's condiments tucked at rear-right of range (Z = -34 -> world Z = 50, safely behind walkable strip!)
# Olive oil glass cruet with brass pour spout + walnut pepper mill + ceramic salt cellar
lathe((46.0, 68.5, -34.0), [(0, 4.2), (14.0, 4.4), (19.0, 2.0), (23.0, 1.8)], '8ca34b', 'Glaze', 20)
tube([(46.0, 91.5, -34.0), (46.0, 95.0, -32.2)], 0.55, 'e4b766', 'Brass', 8)
lathe((58.0, 68.5, -33.0), [(0, 3.4), (4, 3.0), (12, 2.6), (17, 3.2), (20, 2.2), (22.5, 2.8), (23, 0)],
      'd99762', 'Walnut', 20)
lathe((59.0, 91.5, -33.0) if False else (58.0, 91.5, -33.0), [(0, 1.0), (1.8, 1.2), (2.0, 0)], 'e4b766', 'Brass', 12)

# Front Range Face & Oven Door (at counter front Z = +56 -> world Z = 140)
# Lower toe-kick & stainless range apron
cushion((0.0, 36.5, 55.2), (138.0, 61.0, 5.5), 1.4, 'f4ead2', finish='Enamel')
# Brushed stainless angled control bullnose manifold (Y = 55..67.5)
cushion((0.0, 61.2, 57.4), (138.0, 11.6, 5.8), 1.5, 'd4dde0', tilt=(-0.12, 0, 0), finish='Steel')
# Small glowing warm amber digital oven timer display in center + 6 machined knurled metal control knobs
cushion((0.0, 61.5, 60.4), (18.0, 4.6, 0.8), 0.3, '23282e', finish='CastIron')
cushion((0.0, 61.5, 60.8), (13.0, 2.4, 0.4), 0.2, 'ffc46b', finish='Shade')
for kx in (-54.0, -38.0, -22.0, 22.0, 38.0, 54.0):
    hoop((kx, 61.0, 60.3), 4.1, 'c94b35' if abs(kx) == 38.0 else '9aa6ad', 'Steel', 0.48, 8, 20, 'xy')
    lathe((kx, 61.0, 60.4), [(0, 3.6), (3.2, 3.4), (3.8, 0)], '333b42', 'Steel', 20, 14, 0.12, rot=(pi / 2, 0, 0))

# Main Oven Door (Y = 10..53, Z = 57.8) + Recessed Triple-Pane Viewing Window + Interior Wire Rack
cushion((0.0, 31.5, 57.5), (132.0, 41.5, 4.6), 1.8, 'faf2df', finish='Enamel')
# Dark recessed oven cavity window & glowing warm amber bake element reflection
cushion((0.0, 29.5, 59.2), (102.0, 25.0, 1.8), 1.2, '1f2328', finish='Glaze', ao_base=0.55)
for ry in (24.0, 31.0):
    tube([(-45.0, ry, 59.8), (45.0, ry, 59.8)], 0.48, 'b8925a', 'Brass', 6)
cushion((0.0, 20.5, 59.7), (76.0, 1.8, 0.5), 0.2, 'ffad4d', finish='Shade')
# Brushed stainless oven door handle bar + folded waffle-weave linen towel draped on right end!
for hx in (-50.0, 50.0):
    tube([(hx, 47.0, 59.5), (hx, 47.0, 64.5)], 1.4, 'e2eaee', 'Steel', 10)
tube([(-55.0, 47.0, 64.8), (55.0, 47.0, 64.8)], 1.75, 'edf3f6', 'Steel', 12)

def oven_towel(u, v):
    # Draped over the handle at x in [18..42], hanging down front & back
    x = 30.0 + (u - 0.5) * 23.0 + 0.8 * sin(v * 5.0)
    pleat = 0.75 * sin(u * 22.0 + v * 2.0)
    if v < 0.35:
        ang = pi * (v / 0.35)
        y = 47.0 + 2.4 * sin(ang)
        z = 64.8 - 2.3 * cos(ang) + pleat * 0.3
    else:
        drop = (v - 0.35) / 0.65
        y = 47.0 - drop * 23.0
        z = 67.1 + pleat + 0.6 * sin(drop * pi)
    return (x, y, z), 0.84 + 0.14 * pleat

grid(24, 18, oven_towel, 'e8dfd0', 'Linen', 26, 28)
for stripe_u in (0.16, 0.84):
    tube([oven_towel(stripe_u, i / 18.0)[0] for i in range(19)], 0.36, '497d73', 'Linen', 6)
emit('RangeUnit')


# =============================================================================
# 6. RangeHood: Tapered Venetian-Plaster & Aged-Brass Artisan Chimney Range Hood
# Placed at (stove, 152, 28) on North Wall (total height Y = 152..226)
# =============================================================================
# Lower flared hood apron box (164 x 16 x 48)
cushion((0.0, 8.0, 24.0), (164.0, 15.0, 48.0), 1.8, 'f7efe0', finish='Enamel')
# Brushed-brass perimeter apron band & rivets
cushion((0.0, 2.2, 24.2), (165.6, 3.8, 49.2), 0.8, 'e3b666', finish='Brass')
for rx in range(-74, 75, 18):
    lathe((rx, 2.2, 48.8), [(0, 0.9), (0.6, 0.8), (0.8, 0)], 'f2cb7e', 'Brass', 10, rot=(pi / 2, 0, 0))

# Curved tapered plaster canopy sweeping up into chimney flue (y = 15..72)
def canopy_wall(u, v):
    # u around 3 visible sides (left: 0..0.25, front: 0.25..0.75, right: 0.75..1.0)
    t = v
    ease = 1.0 - (1.0 - t) ** 1.65
    hw = 81.0 - 41.0 * ease
    depth = 47.0 - 11.0 * ease
    y = 15.0 + 40.0 * t
    if u < 0.24:
        s = u / 0.24
        x, z = -hw, s * depth
        ao = 0.84 + 0.12 * s
    elif u <= 0.76:
        s = (u - 0.24) / 0.52
        x, z = (s * 2.0 - 1.0) * hw, depth
        ao = 0.96 - 0.08 * (1.0 - t)
    else:
        s = (u - 0.76) / 0.24
        x, z = hw, (1.0 - s) * depth
        ao = 0.84 + 0.12 * (1.0 - s)
    return (x, y, z), ao

grid(44, 16, canopy_wall, 'f6ede0', 'Enamel', 220, 48)
# Upper vertical plaster flue stack & brass upper collar strap (y = 54..74)
cushion((0.0, 64.0, 18.0), (80.0, 20.0, 36.0), 1.2, 'f5ecde', finish='Enamel')
cushion((0.0, 54.8, 18.2), (82.0, 3.2, 37.4), 0.7, 'e3b666', finish='Brass')
# Vertical brass seam straps on canopy front
for sx in (-36.0, 36.0):
    pts = [(sx * (1.0 - 0.35 * (i / 10.0)), 15.0 + 40.0 * (i / 10.0), 47.3 - 11.0 * (1.0 - (1.0 - i / 10.0) ** 1.65))
           for i in range(11)]
    tube(pts, 1.05, 'e3b666', 'Brass', 8)
# Underneath stainless baffle filters & warm recessed halogen puck lights
cushion((0.0, 0.8, 24.0), (144.0, 1.2, 38.0), 0.4, 'bdc8cc', finish='Steel', ao_base=0.75)
for lx in (-38.0, 38.0):
    lathe((lx, 0.1, 26.0), [(0, 5.5), (0.4, 5.0), (0.5, 0)], 'ffe2a4', 'Shade', 18, rot=(pi, 0, 0))
emit('RangeHood')


# =============================================================================
# 7. DryingRack: Slatted White-Oak, Walnut & Brushed-Brass Counter Dish Rack
# Placed at (rack.x, 68, rack.y) — width = RACK_PITCH * RACK_CAPACITY + 16 = 86, depth = 44
# Exact peg spacing = 14 cm (RACK_PITCH) for 5 plate slots!
# =============================================================================
RACK_W = 86.0
# Angled sage-enamel drip drainboard with molded rim & front water lip
cushion((0.0, 1.4, 0.0), (RACK_W, 2.8, 45.0), 1.2, '4c7d73', finish='Enamel')
cushion((0.0, 2.6, 0.5), (RACK_W - 5.0, 1.2, 40.0), 0.8, 'b8d9c9', tilt=(0.025, 0, 0), finish='Glaze')
for gx in range(-32, 33, 8):
    cushion((gx, 3.2, 1.0), (1.4, 0.5, 34.0), 0.2, '9bc2b1', finish='Glaze')

# Sculpted solid American Walnut end cheeks + arched brushed-brass side handles
for side in (-1, 1):
    ex = side * (RACK_W / 2.0 - 3.6)
    cushion((ex, 6.2, 0.0), (6.2, 7.6, 43.0), 1.3, 'e6a16a', finish='Walnut')
    tube([(ex, 9.5, -16.5), (ex, 22.5, -15.0), (ex, 23.5, 0.0), (ex, 22.5, 15.0), (ex, 9.5, 16.5)],
         1.25, 'e5b869', 'Brass', 10)

# Twin longitudinal white-oak peg rails + 6 pairs of turned oak divider pegs at exact 14 cm pitch
for side in (-1, 1):
    rz = side * 13.5
    cushion((0.0, 7.4, rz), (RACK_W - 8.0, 5.2, 5.2), 1.1, 'f5c28d', finish='Oak')
    for i in range(6):
        px = (i - 2.5) * 14.0
        lathe((px, 9.8, rz), [(0, 1.55), (14.0, 1.35), (15.8, 1.95), (17.0, 1.4), (17.4, 0)],
              'f2bc85', 'Oak', 14, rot=(-side * 0.06, 0, 0))

# Front & back brass tie rods
for rz in (-18.5, 18.5):
    tube([(-RACK_W / 2.0 + 4.0, 7.2, rz), (RACK_W / 2.0 - 4.0, 7.2, rz)], 0.85, 'e5b869', 'Brass', 8)
emit('DryingRack')


# =============================================================================
# 8. KitchenWindow: Recessed Triple-Casement Sash, Striped Linen Curtains & Herb Pots
# Window opening: width = 196, height = 136, centered at (cx, 152, 28)
# =============================================================================
WIN_W, WIN_H = 196.0, 136.0
# Stepped 9 cm deep cream-enamel casement sash & 3-bay x 2-row muntin grid
for side in (-1, 1):
    cushion((side * (WIN_W / 2.0 - 2.2), 0.0, -4.0), (4.6, WIN_H + 2.0, 10.8), 0.8, 'faf0dc', finish='Enamel')
    cushion((0.0, side * (WIN_H / 2.0 - 2.2), -4.0), (WIN_W, 4.6, 10.8), 0.8, 'faf0dc', finish='Enamel')
# Two vertical casement mullions dividing window into 3 bays + brass cremone latches
for mx in (-WIN_W / 6.0, WIN_W / 6.0):
    cushion((mx, 0.0, -5.0), (5.0, WIN_H - 6.0, 7.4), 0.75, 'faf0dc', finish='Enamel')
    cushion((mx, 0.0, -1.2), (2.8, WIN_H - 6.0, 1.8), 0.45, 'fff7e8', finish='Enamel')
    # Brass casement latch handle
    cushion((mx, -6.0, 0.4), (2.0, 7.6, 1.4), 0.4, 'e4b766', finish='Brass')
    tube([(mx + 0.4, -5.5, 1.2), (mx + 1.4, -10.5, 2.3)], 0.72, 'e4b766', 'Brass', 8)
# Horizontal transoms
for my in (-WIN_H / 6.0, WIN_H / 6.0):
    cushion((0.0, my, -5.8), (WIN_W - 8.0, 2.5, 5.2), 0.5, 'f5ead4', finish='Enamel')
emit('KitchenSash')

# Tailored Striped Linen Roman Valance + Gathered Side Café Drapes + Sheer Voile + Herb Sill Pots
# Soft pleated Roman linen valance across top of window (y = +42 .. +71)
def roman_valance(u, v):
    x = (u - 0.5) * (WIN_W + 18.0)
    # 3 gentle scalloped Roman folds
    fold_y = 2.6 * sin(v * pi * 2.5)
    swag = -2.4 * sin(pi * ((u * 3.0) % 1.0)) * (v ** 1.4)
    wave_z = 5.4 + 1.5 * sin(v * pi * 2.5) + 0.8 * sin(u * 28.0)
    y = 70.0 - v * 25.0 + swag + fold_y * 0.25
    ao = 0.82 + 0.18 * sin(v * pi * 2.5 + 0.6)
    return (x, y, wave_z), ao

grid(54, 16, roman_valance, 'f5ead6', 'Linen', WIN_W + 18, 28)
# Woven sage-teal Roman valance border band & bottom piping
for band_v, bcol in [(0.84, '568579'), (0.98, 'd89b62')]:
    tube([roman_valance(i / 54.0, band_v)[0] for i in range(55)], 0.55, bcol, 'Linen', 6)

# Gathered linen side drapes framing left & right of window (from rod Y=+72 down to sill Y=-67)
for side in (-1, 1):
    def side_drape(u, v, side=side):
        gather = exp(-((v - 0.58) * 6.5) ** 2)
        ang = tau * (u * 4.5 + 0.10 * sin(v * 5.0 + u * 3.0))
        wave = sin(ang) + 0.24 * cos(2.0 * ang)
        x = side * (WIN_W / 2.0 + 9.0 + gather * 4.5 + (u - 0.5) * (26.0 + v * 6.0 - 15.0 * gather))
        y = 71.0 - 137.0 * v + (v ** 5) * wave * 1.4
        z = 7.5 + wave * (3.6 - 2.0 * gather) + 1.5 * v
        return (x, y, z), 0.78 + 0.21 * sin(ang)

    grid(44, 30, side_drape, 'c76f4e', 'Linen', 42, 138)
    # Woven tie-back cord & tassel at waist
    tie_y = 71.0 - 137.0 * 0.58
    tube([(side * (WIN_W / 2.0 + 13.5 + 8.5 * cos(tau * i / 28)),
           tie_y + 1.4 * cos(tau * i / 28),
           8.2 + 3.2 * sin(tau * i / 28)) for i in range(29)], 0.85, 'e6be7e', 'Weave', 7)
    # Sheer translucent voile panel peeking inside each drape
    def side_voile(u, v, side=side):
        ang = tau * (3.2 * u + 0.04 * sin(v * 5.0))
        x = side * (WIN_W / 2.0 - 20.0 + 19.0 * u + 3.0 * v)
        y = 68.0 - 133.0 * v
        z = 4.2 + 1.4 * sin(ang)
        return (x, y, z), 0.88 + 0.11 * sin(ang)

    grid(26, 14, side_voile, 'fff6e3', 'Voile', 32, 134)
    # Brass curtain rings along rod
    for r_i in range(5):
        rx = side * (WIN_W / 2.0 - 2.0 + r_i * 5.2)
        hoop((rx, 72.0, 7.2), 2.3, 'e4b766', 'Brass', 0.48, 7, 18, 'yz')

# Brushed-brass curtain rod & turned finials
ROD_HALF = WIN_W / 2.0 + 30.0
tube([(-ROD_HALF, 72.0, 7.2), (ROD_HALF, 72.0, 7.2)], 1.45, 'e6ba6a', 'Brass', 12)
for side in (-1, 1):
    tube([(side * (ROD_HALF - 8.0), 72.0, 0.5), (side * (ROD_HALF - 8.0), 72.0, 7.2)], 0.95, 'e6ba6a', 'Brass', 8)
    lathe((side * ROD_HALF, 72.0, 7.2), [(0, 1.5), (1.8, 3.2), (4.2, 3.0), (5.5, 0)],
          'e8be70', 'Brass', 16, rot=(0, 0, -side * pi / 2))

# 3 Culinary Herb Terracotta Pots along the window sill (Y = -68.0, Z = +11.0)
potted_herb((-62.0, -68.0, 11.5), 6.8, 12.0, 'c96a49', 15, 8.6)
potted_herb((0.0, -68.0, 12.0), 6.2, 11.0, 'd9835c', 13, 7.8)
potted_herb((62.0, -68.0, 11.5), 6.8, 12.0, 'b85d3f', 15, 8.6)
emit('KitchenCurtains')


# =============================================================================
# 9. HerbPot: Standalone Countertop Potted Herb / Lush Pothos (for worktops & console)
# =============================================================================
potted_herb((0.0, 0.0, 0.0), 8.2, 14.5, 'c96d4b', 18, 10.5)
emit('HerbPot')


# =============================================================================
# 10. FiddlePlant: Tall Architectural Ceramic Planter & Sculpted Fiddle-Leaf Fig
# Placed at (-79, 0, 124) by West Lounge entrance
# =============================================================================
lathe((0.0, 0.0, 0.0), [
    (0, 19.0),
    (4, 22.0),
    (26, 28.5),
    (44, 30.0),
    (46, 31.4),
    (48, 31.4),
    (48, 28.2),
    (44, 27.6),
], 'f5ecdc', 'Glaze', 40, 28, 0.28)
lathe((0.0, 44.5, 0.0), [(0, 0.0), (1.8, 18.0), (0.5, 27.8)], '3b271b', 'Weave', 22)
# Branching woody trunks
for bx, bz, bh in [(0.0, 0.0, 56.0), (-6.5, 4.0, 44.0), (6.0, -4.5, 48.0)]:
    tube([(0.0, 44.0, 0.0), (bx * 0.6, 44.0 + bh * 0.5, bz * 0.6), (bx, 44.0 + bh, bz)], 1.6, '5c412d', 'Walnut', 8)
herb_foliage((0.0, 74.0, 0.0), 26, 26.0, ('3e6b34', '2f592c', '5e873c', '487538'))
emit('FiddlePlant')


# =============================================================================
# 11. DiningPedestal: Fluted Walnut Tambour Drum Pedestal & Brushed-Brass Plinth
# Height = 44 cm (fits beneath marble slab top=58, bevel bottom=47, collar=44..47)
# =============================================================================
# Spun brushed-brass base plinth ring (diameter 94 -> r = 47, y = 0..5.5)
lathe((0.0, 0.0, 0.0), [(0, 47.2), (1.2, 47.5), (4.6, 46.2), (5.6, 43.8)], 'e4b766', 'Brass', 48)
# Continuous sinusoidal fluted American Walnut tambour drum (r = 43, y = 5.2..42.5)
lathe((0.0, 5.2, 0.0), [(0, 42.6), (18.5, 42.2), (37.3, 41.8)], 'eea870', 'Walnut', 128, 32, 1.35)
# Dark walnut upper shadow reveal & brass trim bead
lathe((0.0, 42.2, 0.0), [(0, 43.2), (1.6, 44.0), (3.4, 44.0), (3.5, 0)], '6b3d26', 'Walnut', 48)
hoop((0.0, 42.6, 0.0), 43.6, 'e4b766', 'Brass', 0.65, 8, 48, 'xz')
emit('DiningPedestal')


# =============================================================================
# 12. DiningBench: Mid-Century Walnut & Tufted Sage-Linen Bench (252 x 76, top=34)
# =============================================================================
BW, BD, BTOP = 252.0, 76.0, 34.0
# 6 splayed tapered walnut legs with turned brass ferrules (y = 0..21)
for sx in (-106.0, 0.0, 106.0):
    for sz in (-25.0, 25.0):
        tilt_z = -0.07 * (1 if sx > 0 else (-1 if sx < 0 else 0))
        tilt_x = 0.08 * (1 if sz > 0 else -1)
        lathe((sx, 0.0, sz), [(0, 1.75), (3.6, 1.95)], 'e4b766', 'Brass', 14, rot=(tilt_x, 0, tilt_z))
        lathe((sx - sin(tilt_z) * 3.5, 3.5, sz + sin(tilt_x) * 3.5),
              [(0, 1.98), (18.0, 3.35)], 'e8a46e', 'Walnut', 14, rot=(tilt_x, 0, tilt_z))
# Solid walnut cradle frame & mortised stretchers (y = 19..24.5)
cushion((0.0, 22.0, 0.0), (BW - 6.0, 5.2, BD - 6.0), 1.4, 'eca872', finish='Walnut')
for sz in (-23.5, 23.5):
    tube([(-105.0, 11.0, sz), (105.0, 11.0, sz)], 1.35, 'd99660', 'Walnut', 10)

# Plump upholstered sage-teal linen cushion (y = 24.5..34.0 -> exact walkable top at Y = 34.0!)
cushion((0.0, 29.1, 0.0), (BW, 9.4, BD), 3.6, '497f76', bulge=0.85, finish='Linen', tuft=True)
welt_rect(0.0, 33.1, 0.0, BW - 1.4, BD - 1.4, 4.0, 'dce6df', 'Linen', 0.56)
welt_rect(0.0, 25.0, 0.0, BW - 1.6, BD - 1.6, 4.0, '356159', 'Linen', 0.52)
# Woven cream heritage stripes at both ends + 6 recessed covered tuft buttons
for sx in (-95.0, -88.5, 88.5, 95.0):
    pts = [(sx, 25.0, -BD / 2.0 + 0.4), (sx, 33.8, -BD / 2.0 + 2.0),
           (sx, 34.15, 0.0), (sx, 33.8, BD / 2.0 - 2.0), (sx, 25.0, BD / 2.0 - 0.4)]
    tube(pts, 0.72, 'f6ecda', 'Linen', 6)
for tx in (-0.52, 0.0, 0.52):
    for tz in (-0.32, 0.32):
        lathe((tx * BW * 0.5, 32.8, tz * BD * 0.5), [(0, 1.9), (0.8, 1.7), (1.0, 0)], '315952', 'Linen', 12)
emit('DiningBench')


# =============================================================================
# 13. BistroStool: Turned Walnut, Brass Footrest & Quilted Coral-Linen Stool (72 x 72, top=36)
# =============================================================================
# 4 splayed tapered walnut legs with brass tips (y = 0..26)
for i in range(4):
    ang = pi / 4.0 + i * pi / 2.0
    lx, lz = 23.5 * cos(ang), 23.5 * sin(ang)
    tx, tz = 0.11 * sin(ang), -0.11 * cos(ang)
    lathe((lx, 0.0, lz), [(0, 1.65), (3.8, 1.88)], 'e4b766', 'Brass', 14, rot=(tx, 0, tz))
    lathe((lx * 0.96, 3.6, lz * 0.96), [(0, 1.9), (23.0, 3.1)], 'e8a46e', 'Walnut', 14, rot=(tx, 0, tz))

# Brushed-brass circular footrest hoop & cross stretchers at Y = 12.5
hoop((0.0, 12.5, 0.0), 21.8, 'e5b868', 'Brass', 1.15, 10, 36, 'xz')
for i in range(2):
    a = pi / 4.0 + i * pi / 2.0
    tube([(-21.2 * cos(a), 12.5, -21.2 * sin(a)), (21.2 * cos(a), 12.5, 21.2 * sin(a))], 0.85, 'dca95b', 'Brass', 8)

# Steam-bent white-oak circular seat apron (y = 25..29.5)
lathe((0.0, 25.0, 0.0), [(0, 33.8), (1.0, 35.2), (4.2, 35.4), (4.8, 34.2)], 'f0b882', 'Oak', 44)

# Plump tailored terracotta-cognac linen seat cushion (diameter 72 -> r = 36, exact top at Y = 36.0!)
def stool_cushion(u, v):
    ang = tau * u
    if v < 0.42:
        t = v / 0.42
        r = 34.2 + 1.8 * sin(t * pi * 0.85)
        y = 29.2 + t * 5.6
        crease = 0.28 * max(0.0, cos(ang * 18.0)) ** 2 * sin(t * pi)
        r -= crease
        ao = 0.80 + 0.18 * t - 0.14 * crease
    else:
        t = (v - 0.42) / 0.58
        rad_frac = max(0.0, 1.0 - t)
        r = 35.4 * rad_frac
        px, pz = r * cos(ang), r * sin(ang)
        # 4 subtle recessed diamond-arranged upholstery tuft dimples
        tuft_d = sum(
            exp(-(((px - tx) ** 2 + (pz - tz) ** 2) / 28.0))
            for tx, tz in [(-10.5, 0.0), (10.5, 0.0), (0.0, -10.5), (0.0, 10.5)]
        )
        y = 34.8 + 1.25 * (1.0 - rad_frac ** 2.2) - 0.55 * tuft_d
        ao = (0.92 + 0.08 * (1.0 - rad_frac)) * (1.0 - 0.26 * tuft_d)
    return (r * cos(ang), y, r * sin(ang)), ao

grid(64, 18, stool_cushion, 'c96646', 'Linen', 220, 42)
# Cream-oatmeal linen welt piping around upper & lower cushion seams + 4 covered tuft buttons
hoop((0.0, 34.8, 0.0), 35.0, 'efe3cf', 'Linen', 0.58, 8, 48, 'xz')
hoop((0.0, 29.5, 0.0), 34.4, '9e4830', 'Linen', 0.52, 7, 48, 'xz')
for tx, tz in [(-10.5, 0.0), (10.5, 0.0), (0.0, -10.5), (0.0, 10.5)]:
    lathe((tx, 35.35, tz), [(0, 1.65), (0.55, 1.45), (0.7, 0)], '8f412b', 'Linen', 12)
emit('BistroStool')


# =============================================================================
# 14. SupplyCrate: Artisanal Slatted Oak & Walnut Provision Crate (94 x 84, top=30)
# =============================================================================
CW, CD, CH = 94.0, 84.0, 30.0
# Dark recessed shadow core inside crate so gaps between slats show real depth
cushion((0.0, 14.5, 0.0), (CW - 7.0, CH - 3.0, CD - 7.0), 0.6, '362115', finish='Walnut', ao_base=0.45)
# 4 solid walnut corner posts
for sx in (-1, 1):
    for sz in (-1, 1):
        cushion((sx * (CW / 2.0 - 3.2), 14.2, sz * (CD / 2.0 - 3.2)), (6.4, CH - 2.0, 6.4), 0.8, 'd9955f', finish='Walnut')
# 3 horizontal slatted oak side boards on all 4 faces with shadow gaps
for row_i, sy in enumerate([4.8, 13.8, 22.8]):
    tone = 'f0b880' if row_i % 2 == 0 else 'e3a870'
    for sz in (-1, 1):
        cushion((0.0, sy, sz * (CD / 2.0 - 1.5)), (CW - 1.0, 7.2, 3.0), 0.65, tone, finish='Oak')
    for sx in (-1, 1):
        if row_i == 2:
            # Split top end slat around oval hand-grip cutout!
            for seg in (-1, 1):
                cushion((sx * (CW / 2.0 - 1.5), sy, seg * 23.5), (3.0, 7.2, 33.0), 0.65, tone, finish='Oak')
        else:
            cushion((sx * (CW / 2.0 - 1.5), sy, 0.0), (3.0, 7.2, CD - 3.0), 0.65, tone, finish='Oak')

# Flush planked oak top deck (5 boards flush at exact Y = 30.0!)
n_planks = 5
pw = (CD - 2.0) / n_planks
for p_i in range(n_planks):
    pz = -CD / 2.0 + 1.0 + (p_i + 0.5) * pw
    cushion((0.0, CH - 1.6, pz), (CW, 3.2, pw - 0.45), 0.55,
            'f2bc85' if p_i % 2 == 0 else 'e5ab73', finish='Oak')
# Blackened-brass corner L-brackets
for sx in (-1, 1):
    for sz in (-1, 1):
        for by in (4.8, 27.6):
            cushion((sx * (CW / 2.0 - 4.5), by, sz * (CD / 2.0 - 4.5)), (9.6, 2.2, 9.6), 0.3, 'c89b52', finish='Brass')
# Woven canvas packing band & vintage stamped shipping label flush on lid
cushion((-6.0, 15.1, 0.0), (14.0, CH + 0.3, CD + 0.5), 0.5, 'd8b57d', finish='Weave')
cushion((23.0, CH + 0.15, 14.0), (24.0, 0.35, 17.0), 0.2, 'faf3e3', tilt=(0, 0.18, 0), finish='Weave')
cushion((23.0, CH + 0.28, 14.0), (16.0, 0.25, 6.5), 0.1, '9e4733', tilt=(0, 0.18, 0), finish='Weave')
emit('SupplyCrate')


# =============================================================================
# 15. Rolling Utility Cart Helper (for ProduceCart 146x72 & BakingCart 94x136)
# =============================================================================
def build_rolling_cart_base(w, d, handle_axis='x'):
    # 4 industrial swivel casters (rubber wheel + steel hub + brass fork, y = 0..12)
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * (w / 2.0 - 9.5), sz * (d / 2.0 - 9.5)
            # Rubber wheel (radius 5.5, thickness 3.6)
            lathe((px, 5.5, pz - 1.8), [(0, 5.5), (0.8, 5.7), (2.8, 5.7), (3.6, 5.5), (3.6, 0)],
                  '272c30', 'CastIron', 20, rot=(pi / 2, 0, 0))
            lathe((px, 5.5, pz - 2.0), [(0, 2.5), (4.0, 2.5), (4.0, 0)],
                  'd5dde0', 'Steel', 14, rot=(pi / 2, 0, 0))
            # Brass swivel yoke & upright tubular leg post (y = 11..60)
            cushion((px, 10.6, pz), (6.5, 2.2, 6.5), 0.5, 'e3b666', finish='Brass')
            lathe((px, 11.5, pz), [(0, 2.4), (50.0, 2.4)], 'e5b868', 'Brass', 16)
    # Lower slatted sage-enamel & walnut storage shelf (y = 14..20)
    cushion((0.0, 16.5, 0.0), (w - 4.0, 4.6, d - 4.0), 1.4, '44756c', finish='Enamel')
    n_slats = max(4, round((d - 16.0) / 11.0))
    for s_i in range(n_slats):
        sz = -d / 2.0 + 10.0 + s_i * ((d - 20.0) / max(1, n_slats - 1))
        cushion((0.0, 19.0, sz), (w - 14.0, 1.8, 6.5), 0.4, 'dfa06c', finish='Walnut')
    # Upper sage-lacquer apron drawer box (y = 46..58) & thick white-oak butcher top (y = 58..63)
    cushion((0.0, 52.0, 0.0), (w - 3.0, 12.0, d - 3.0), 1.6, '75a393', finish='Enamel')
    # Drawer front details & brass pulls
    n_drw = 2 if w > 110 else 1
    for d_i in range(n_drw):
        dx = (d_i - (n_drw - 1) * 0.5) * ((w - 22.0) / n_drw)
        dw = (w - 26.0) / n_drw
        cushion((dx, 52.0, d / 2.0 - 1.2), (dw, 8.6, 1.8), 0.5, '88b5a5', finish='Enamel')
        tube([(dx - 6.5, 52.0, d / 2.0 + 0.2), (dx - 6.5, 52.0, d / 2.0 + 2.4),
              (dx + 6.5, 52.0, d / 2.0 + 2.4), (dx + 6.5, 52.0, d / 2.0 + 0.2)], 0.72, 'e5b868', 'Brass', 8)
    cushion((0.0, 60.6, 0.0), (w, 5.2, d), 1.5, 'f2bc85', finish='Oak')
    # Brushed-brass push-handle bar
    if handle_axis == 'x':
        for side in (-1, 1):
            hx = side * (w / 2.0 + 4.5)
            tube([(side * (w / 2.0), 59.5, -d / 2.0 + 12.0), (hx, 59.5, -d / 2.0 + 12.0),
                  (hx, 59.5, d / 2.0 - 12.0), (side * (w / 2.0), 59.5, d / 2.0 - 12.0)], 1.15, 'e5b868', 'Brass', 10)
    else:
        hz = d / 2.0 + 4.8
        tube([(-w / 2.0 + 12.0, 59.5, d / 2.0), (-w / 2.0 + 12.0, 59.5, hz),
              (w / 2.0 - 12.0, 59.5, hz), (w / 2.0 - 12.0, 59.5, d / 2.0)], 1.15, 'e5b868', 'Brass', 10)


# =============================================================================
# 16. ProduceCart: Farmer's Market Rolling Produce Cart (146 x 72)
# =============================================================================
build_rolling_cart_base(146.0, 72.0, 'x')
# Lower shelf items: glazed olive-oil jug, woven garlic basket, stacked stoneware bowls
lathe((-42.0, 19.8, 4.0), [(0, 6.5), (5, 9.2), (14, 8.5), (19, 4.2), (22, 4.8)], 'd9cdb8', 'Glaze', 22)
cushion((2.0, 25.0, 2.0), (34.0, 10.5, 28.0), 2.2, 'c5945b', finish='Weave')
for g_x, g_z in [(-5, -3), (4, 3), (9, -4), (-2, 5)]:
    lathe((2.0 + g_x, 28.5, 2.0 + g_z), [(0, 2.2), (3.5, 4.2), (6.5, 1.2), (7.5, 0)], 'f2eadc', 'Weave', 12)
for b_i in range(3):
    lathe((44.0, 19.8 + b_i * 3.5, 2.0), [(0, 5.5), (5.5, 11.0), (5.6, 10.0), (1.5, 5.0)],
          '79a696' if b_i % 2 else 'f7efe0', 'Glaze', 22)

# Upper butcher-block top: 3 angled slatted cedar market crates overflowing with sculpted produce!
for c_idx, (cx_off, kind) in enumerate([(-45.0, 'tomato'), (0.0, 'lemon'), (45.0, 'apple')]):
    # Slatted cedar crate (41 x 12 x 52, tilted slightly toward front camera for lush market display)
    cushion((cx_off, 66.5, 0.0), (39.0, 6.0, 50.0), 0.8, '4f2e1d', finish='Walnut', ao_base=0.65)
    for sz in (-1, 1):
        for ry in (65.5, 70.5):
            cushion((cx_off, ry, sz * 25.0), (41.0, 4.0, 2.4), 0.5, 'dca06a', finish='Walnut')
    for sx in (-1, 1):
        for ry in (65.5, 70.5):
            cushion((cx_off + sx * 19.5, ry, 0.0), (2.4, 4.0, 50.0), 0.5, 'dca06a', finish='Walnut')

    # 6 sculpted fruits nestled inside each crate
    spots = [(-9.5, -13.5, 72.5), (9.5, -12.5, 72.8), (-10.0, 0.5, 73.5),
             (9.2, 1.5, 73.2), (-9.0, 14.0, 72.6), (9.5, 13.5, 72.4), (0.0, -5.5, 77.5), (0.5, 8.0, 77.2)]
    for f_i, (fx, fz, fy) in enumerate(spots):
        px, pz = cx_off + fx, fz
        if kind == 'tomato':
            # Ribbed heirloom tomato + curled green star calyx
            col = 'd93f29' if f_i % 3 != 2 else 'e85b35'
            lathe((px, fy - 6.2, pz), [(0, 2.8), (1.8, 7.2), (6.0, 8.4), (10.0, 7.4), (11.6, 2.6), (11.2, 0)],
                  col, 'Glaze', 22, 7, 0.36)
            for s_k in range(5):
                sa = s_k * tau / 5.0 + f_i
                tube([(px, fy + 5.1, pz), (px + 4.2 * cos(sa), fy + 6.0, pz + 4.2 * sin(sa))], 0.45, '3d6e34', 'Foliage', 5)
        elif kind == 'lemon':
            # Pointed-tip Amalfi lemon oriented naturally
            rot_y = f_i * 0.85
            lathe((px, fy, pz), [
                (-8.2, 0.0), (-7.2, 2.2), (-4.5, 5.8), (0.0, 6.8), (4.5, 5.8), (7.2, 2.2), (8.2, 0.0)
            ], 'f2bf2e' if f_i % 2 == 0 else 'e8b024', 'Glaze', 18, rot=(pi / 2, rot_y, 0.15))
            if f_i % 3 == 0:
                herb_foliage((px + 2.0, fy + 4.5, pz), 2, 5.5)
        else:
            # Crisp orchard apples (green Granny Smith & honey-blush) with dimple & woody stem
            col = '7cad3e' if f_i % 3 != 1 else '96bf48'
            lathe((px, fy - 6.0, pz), [(0, 2.4), (2.2, 6.6), (7.2, 7.8), (10.8, 6.4), (11.6, 2.2), (10.8, 0)],
                  col, 'Glaze', 20)
            tube([(px, fy + 4.8, pz), (px + 1.2, fy + 7.6, pz + 0.6)], 0.38, '5c3c24', 'Walnut', 5)
emit('ProduceCart')


# =============================================================================
# 17. BakingCart: Rolling Patisserie Cart with Marble Board, Dough & Mixing Bowl (94 x 136)
# =============================================================================
build_rolling_cart_base(94.0, 136.0, 'z')
# Draped baker's striped linen towel hanging from front brass handle bar (Z = +72.8)
def baker_cloth(u, v):
    x = -12.0 + (u - 0.5) * 24.0
    pleat = 0.7 * sin(u * 20.0 + v * 3.0)
    if v < 0.32:
        a = pi * (v / 0.32)
        y = 59.5 + 1.8 * sin(a)
        z = 72.8 - 1.7 * cos(a)
    else:
        d_frac = (v - 0.32) / 0.68
        y = 59.5 - d_frac * 24.0
        z = 74.5 + pleat
    return (x, y, z), 0.85 + 0.14 * pleat

grid(20, 16, baker_cloth, 'f5ecdc', 'Linen', 26, 28)
for su in (0.18, 0.82):
    tube([baker_cloth(su, i / 16.0)[0] for i in range(17)], 0.35, 'c96347', 'Linen', 5)

# Lower shelf patisserie canisters (Flour, Sugar) & copper mixing bowl
for cx_off, ch_h, c_col in [(-22.0, 22.0, 'faf2e1'), (4.0, 18.0, 'f2e7d3')]:
    lathe((cx_off, 19.8, -18.0), [(0, 8.2), (ch_h, 8.4), (ch_h + 0.5, 7.6)], c_col, 'Glaze', 24)
    lathe((cx_off, 19.8 + ch_h, -18.0), [(0, 8.6), (2.5, 8.6), (3.0, 2.2), (4.6, 2.6), (4.8, 0)], 'dfa06a', 'Walnut', 22)
lathe((24.0, 19.8, 22.0), [(0, 6.5), (3.0, 11.5), (10.5, 14.8), (10.8, 13.8), (2.2, 6.0)], 'e07d4a', 'Copper', 28)

# Upper top: Inlaid cool white marble pastry slab on front half (Z = +24, 72 x 56)
cushion((0.0, 64.0, 24.0), (72.0, 2.6, 56.0), 0.8, 'f6f3ec', finish='Glaze')
# Organic crinkled rolled golden pie dough sheet on the marble pastry board!
def pie_dough(u, v):
    ang = tau * u
    wobble = 1.0 + 0.11 * sin(ang * 3.0 + 0.5) + 0.07 * cos(ang * 5.0 - 0.8) + 0.04 * sin(ang * 8.0)
    r_x = 27.5 * v * wobble
    r_z = 21.5 * v * wobble
    lip = 0.65 * exp(-((1.0 - v) * 6.0) ** 2)
    return (r_x * cos(ang), 65.4 + 0.45 * (1.0 - v * v) + lip, 24.0 + r_z * sin(ang)), 0.92 + 0.08 * (1.0 - v)

grid(44, 8, pie_dough, 'f5dca8', 'Weave', 58, 46)
# Turned French tapered walnut rolling pin resting across the dough
lathe((0.0, 69.2, 23.5), [
    (-38.0, 0.0), (-37.5, 1.8), (-27.0, 2.2), (-25.5, 4.4),
    (0.0, 4.9),
    (25.5, 4.4), (27.0, 2.2), (37.5, 1.8), (38.0, 0.0),
], 'd9925b', 'Walnut', 24, rot=(0, 0.08, pi / 2))

# Rear half (Z = -28): Ribbed terracotta-coral stoneware mixing bowl filled with swirled batter & beech spoon!
lathe((-6.0, 63.2, -28.0), [
    (0, 12.5),
    (3.0, 16.5),
    (14.0, 23.5),
    (21.5, 25.8),
    (23.0, 26.8),
    (23.2, 24.5),
    (15.0, 21.5),
    (15.0, 0.0),
], 'e26e4e', 'Glaze', 44, 28, 0.25)
# Swirled creamy vanilla batter inside mixing bowl
def batter_swirl(u, v):
    ang = tau * u
    r = 22.8 * v
    ripple = 0.85 * sin(v * 16.0 - ang * 2.0) * v
    return (-6.0 + r * cos(ang), 79.2 + ripple + 0.8 * (1.0 - v * v), -28.0 + r * sin(ang)), 0.90 + 0.10 * sin(v * 16.0 - ang * 2.0)

grid(36, 10, batter_swirl, 'fff6df', 'Glaze', 48, 48)
# Carved beechwood mixing spoon leaning against bowl rim
tube([(-4.0, 77.0, -28.0), (11.0, 96.0, -25.0), (18.5, 106.5, -23.5)], 1.65, 'f0bc84', 'Oak', 10)
# Small glazed egg saucer + 3 farm eggs beside bowl
lathe((25.0, 63.2, -16.0), [(0, 7.5), (2.4, 11.5), (2.8, 10.8), (0.8, 7.0)], 'f5efe2', 'Glaze', 22)
for ex, ez, ecol in [(22.0, -18.5, 'e5b98c'), (28.2, -15.0, 'faf4e8'), (23.5, -12.2, 'd9a679')]:
    lathe((ex, 64.2, ez), [(0, 0.8), (1.8, 3.3), (4.6, 3.1), (6.6, 1.4), (7.1, 0)], ecol, 'Glaze', 16)
emit('BakingCart')


# =============================================================================
# 18. IslandBoard & IslandTowel: Flush End-Grain Walnut Carving Board & Striped Linen Tea Towel
# Kept <= 1.3 cm high so the entire island butcher-block top remains a clean landing deck!
# =============================================================================
# End-grain American Walnut carving board (102 x 72, 1.25 cm high) with routed perimeter juice groove!
def carving_board(u, v):
    x = (u - 0.5) * 102.0
    z = (v - 0.5) * 72.0
    # Beveled outer lip + routed U-channel juice groove inset 6.5 cm from edges
    dx = 51.0 - abs(x)
    dz = 36.0 - abs(z)
    edge_d = min(dx, dz)
    bevel = min(1.0, max(0.0, edge_d / 2.2)) ** 0.55
    groove = exp(-((edge_d - 6.5) ** 2) * 0.45) if edge_d > 2.5 else 0.0
    y = 1.22 * bevel - 0.48 * groove
    ao = (0.84 + 0.16 * bevel) * (1.0 - 0.32 * groove)
    return (x, max(0.0, y), z), ao

grid(36, 28, carving_board, 'd9955f', 'Walnut', 102, 72)
emit('IslandBoard')


# Folded striped linen tea towel (width = 56, parameterized along depth 100 cm so Three.js scales Z cleanly)
def island_towel(u, v):
    x = (u - 0.5) * 56.0 + 0.5 * sin(v * 7.0)
    z = (v - 0.5) * 86.0
    edge = min(u, 1.0 - u, v, 1.0 - v)
    loft = min(1.0, edge * 14.0) ** 0.5
    wrinkle = (0.24 * sin(u * 24.0 + v * 5.0) + 0.16 * cos(v * 18.0 - u * 6.0)) * loft
    y = 0.85 * loft + wrinkle
    return (x, max(0.02, y), z), 0.88 + 0.16 * wrinkle

for u0, u1, col in [
    (0.0, 0.14, '366e66'),
    (0.14, 0.20, 'f7eedc'),
    (0.20, 0.26, '366e66'),
    (0.26, 0.31, 'f7eedc'),
    (0.31, 0.69, '3c786f'),
    (0.69, 0.74, 'f7eedc'),
    (0.74, 0.80, '366e66'),
    (0.80, 0.86, 'f7eedc'),
    (0.86, 1.0, '366e66'),
]:
    n_u = max(2, round((u1 - u0) * 32))
    grid(n_u, 22, lambda u, v, u0=u0, u1=u1: island_towel(u0 + (u1 - u0) * u, v),
         col, 'Linen', 56 * (u1 - u0), 86)
emit('IslandTowel')


# =============================================================================
# 19. LoungeSofa: Mid-Century Teal-Linen Sofa for Adjoining West Sitting Area (314 x 118)
# Built facing +Z in local coords (same lush upholstery craft as Living Room!)
# =============================================================================
SW, SD, SARM = 314.0, 118.0, 19.0
for sx in (-138.0, 0.0, 138.0):
    for sz in (-46.0, 46.0):
        lathe((sx, 0.0, sz), [(0, 1.8), (3.2, 2.0)], 'e4b766', 'Brass', 12)
        lathe((sx, 3.2, sz), [(0, 2.0), (11.0, 3.4)], 'e8a46e', 'Walnut', 12)
cushion((0.0, 16.0, 0.0), (SW - 6.0, 4.6, SD - 6.0), 1.4, 'eca872', finish='Walnut')
cushion((0.0, 24.0, 4.0), (SW - 4.0, 11.5, SD - 12.0), 3.2, '3d625a', finish='Linen')
# High upholstered back & track arms
cushion((0.0, 56.0, -SD / 2.0 + 9.0), (SW, 75.0, 17.0), 4.5, '466d64', bulge=0.9, finish='Linen')
for side in (-1, 1):
    ax = side * (SW / 2.0 - SARM / 2.0)
    cushion((ax, 42.0, 3.0), (SARM, 40.0, SD - 8.0), 5.0, '466d64', bulge=1.0, finish='Linen')
    welt_rect(ax, 58.0, 3.0, SARM - 1.0, SD - 10.0, 4.5, '72968b', 'Linen', 0.55)
# 2 wide plush seat cushions + button-tufted back cushions + 2 throw pillows
inner_w = (SW - 2.0 * SARM) / 2.0
for i in range(2):
    cx_s = (i - 0.5) * inner_w
    cushion((cx_s, 37.5, 11.0), (inner_w - 1.2, 17.5, SD - 28.0), 5.8, '688b80', bulge=1.45, finish='Linen')
    welt_rect(cx_s, 45.2, 11.0, inner_w - 2.0, SD - 29.0, 5.5, '85a89c', 'Linen', 0.55)
    cushion((cx_s, 67.0, -SD / 2.0 + 24.0), (inner_w - 2.0, 48.0, 17.0), 6.5, '6d9186',
            bulge=2.4, tilt=(-0.11, 0, 0), finish='Linen', tuft=True)
for side, pcol in [(-1, 'd99b43'), (1, 'c96848')]:
    rot_p = Euler((-0.26, -side * 0.52, side * 0.16)).to_matrix()
    p_ctr = Vector((side * (SW / 2.0 - SARM - 21.0), 59.0, -SD / 2.0 + 38.0))

    def throw_pillow(u, v, sign, rot_p=rot_p, p_ctr=p_ctr):
        s, t = u * 2.0 - 1.0, v * 2.0 - 1.0
        fill = max(0.0, (1.0 - s * s) * (1.0 - t * t)) ** 0.55
        wrinkle = (sin(s * 24.0 + t * 3.0) + sin(t * 18.0)) * exp(-5.0 * fill)
        pt = Vector((s * (17.5 + 1.8 * t * t), t * (16.5 + 2.4 * s * s), sign * fill * (10.5 + wrinkle * 3.8)))
        return rot_p @ pt + p_ctr, 0.75 + 0.25 * fill + 0.08 * wrinkle

    for sgn in (-1, 1):
        grid(18, 16, lambda u, v, sgn=sgn: throw_pillow(u, v, sgn), pcol, 'Linen', 38, 38)
emit('LoungeSofa')


bpy.ops.export_scene.gltf(
    filepath=str(out / 'interior.glb'),
    export_format='GLB',
    export_vertex_color='ACTIVE',
    export_all_vertex_colors=True,
    export_yup=True,
    export_cameras=False,
    export_lights=False,
)
print('Exported', out / 'interior.glb')

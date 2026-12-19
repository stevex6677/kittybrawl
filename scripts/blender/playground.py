"""Run /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python scripts/blender/playground.py.
Builds the photorealistic Purr Playground furniture, cat-castle, towers, stilt lofts,
hammock frames, tunnel cradles, recessed bay window, drapes, wall cubbies, pegboard,
bunting, pet gates & botanicals GLB (in cm, Y-up, +Z South).
Each asset is batched by surface finish; vertex dye + baked crevice AO live in COLOR_0.
"""
import bpy
import bmesh
from math import sin, cos, pi, exp, tau, sqrt, atan2
from mathutils import Vector, Euler
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
repo = Path(__file__).resolve().parents[2]
out_models = repo / 'public/models/playground'
out_models.mkdir(parents=True, exist_ok=True)

finishes = {}
for name, roughness in [
    ('Birch', 0.50),
    ('Walnut', 0.52),
    ('Linen', 0.96),
    ('Pile', 0.96),
    ('Cardboard', 0.88),
    ('Tape', 0.56),
    ('Sisal', 0.94),
    ('Weave', 0.85),
    ('Glaze', 0.25),
    ('Foliage', 0.56),
    ('Brass', 0.28),
    ('Enamel', 0.40),
    ('Voile', 0.96),
    ('Shade', 0.85),
]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (1, 1, 1, 1)
    mat.roughness = roughness
    finishes[name] = mat

FINISH_IDX = {k: i for i, k in enumerate(finishes)}
verts, faces, colors, uvs, slots = [], [], [], [], []


def rgb(hexcode):
    return tuple((int(hexcode[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))


def grid(nx, ny, point, color, finish='Linen', width=1, height=1):
    """point(u,v) returns ((x, y, z), ao) in Y-up cm (+Z South)."""
    start = len(verts)
    dye = rgb(color)
    slot = FINISH_IDX[finish]
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            (x, y, z), ao = point(u, v)
            ao = max(0.08, min(1.35, ao))
            verts.append((x, -z, y))
            colors.append((*[min(1.0, c * ao) for c in dye], 1.0))
            uvs.append((u * width / 120.0, v * height / 90.0))
            if i and j:
                k = start + j * (nx + 1) + i
                faces.append((k - nx - 2, k - nx - 1, k, k - 1))
                slots.append(slot)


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


def tube(points, radius, color, finish='Linen', sides=6, ao=1.0):
    path = [Vector(p) for p in points]
    frames = []
    normal = Vector((0, 1, 0))
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)])
        if t.length < 1e-6:
            t = Vector((0, 1, 0))
        else:
            t.normalize()
        if abs(t.dot(normal)) > 0.99:
            normal = Vector((1, 0, 0)) if abs(t.x) < 0.8 else Vector((0, 0, 1))
        side = t.cross(normal).normalized()
        normal = side.cross(t)
        frames.append((normal, side))

    def sample(u, v):
        i = round(v * (len(path) - 1))
        a, b = frames[i]
        return path[i] + radius * (a * cos(tau * u) + b * sin(tau * u)), ao

    grid(sides, len(path) - 1, sample, color, finish, radius * tau, len(path) * 4)


def hoop(center, r, tint, finish='Brass', radius=0.6, segs=36, sides=6, axis='y'):
    cx, cy, cz = center
    pts = []
    for i in range(segs + 1):
        a = tau * i / segs
        if axis == 'y':
            pts.append((cx + r * cos(a), cy, cz + r * sin(a)))
        elif axis == 'z':
            pts.append((cx + r * cos(a), cy + r * sin(a), cz))
        else:
            pts.append((cx, cy + r * cos(a), cz + r * sin(a)))
    tube(pts, radius, tint, finish, sides=sides)


def lathe(origin, profile, dye, finish, n=28, flutes=0, amount=0, ao_base=1.0):
    def surface(u, v):
        h, r = profile[round(v * (len(profile) - 1))]
        rib = cos(flutes * tau * u) if flutes else 0
        r2 = max(0.0, r + amount * rib)
        p = Vector(origin) + Vector((r2 * cos(tau * u), h, r2 * sin(tau * u)))
        return p, ao_base * (0.88 + 0.12 * rib)

    h_span = abs(profile[-1][0] - profile[0][0]) + 1.0
    r_max = max(r for _, r in profile) + 0.5
    grid(n, len(profile) - 1, surface, dye, finish, r_max * tau, h_span)


def cushion(center, size, radius, color, bulge=0, tilt=(0, 0, 0), finish='Linen', tuft=False, n_override=None):
    """Six welded beveled panels with optional loft, compression folds, and tufting."""
    half = Vector(size) * 0.5
    rad = min(radius, half.x * 0.85, half.y * 0.85, half.z * 0.85)
    rot = Euler(tilt).to_matrix()
    for axis in range(3):
        a, b = (axis + 1) % 3, (axis + 2) % 3
        for sign in (-1, 1):
            def panel(u, v):
                s, t = -cos(pi * u), -cos(pi * v)
                p = Vector((0, 0, 0))
                p[axis], p[a], p[b] = sign * half[axis], s * half[a], t * half[b]
                q = Vector(max(-h + rad, min(h - rad, x)) for h, x in zip(half, p))
                diff = p - q
                if diff.length > 1e-6:
                    pos = q + diff.normalized() * rad
                else:
                    pos = p
                loft = (1 - s * s) * (1 - t * t)
                fold = (sin(s * 24 + t * 3) + sin(t * 21 + s * 5)) * exp(-loft * 6)
                depth = 0.0
                if tuft and axis == 1 and sign > 0:
                    depth = sum(
                        exp(-((s - ix) ** 2 * 48 + (t - iz) ** 2 * 28))
                        for ix in (-0.48, 0.0, 0.48)
                        for iz in (-0.28, 0.28)
                    )
                pos[axis] += sign * (bulge * (loft ** 0.55) * (1 + fold * 0.36) - depth * 1.4)
                crease = 0.0
                if bulge and axis == 1 and sign > 0:
                    wave = s * 28 + 1.8 * sin(s * 12) + t * 4 + center[0] * 0.2
                    crease = exp(-loft * 5) * (0.45 + 0.45 * cos(t * 7 + s * 5)) * max(0.0, cos(wave)) ** 3
                    pos[axis] -= sign * bulge * 0.42 * crease
                shade = (1 - 0.16 * crease) * (1 - 0.30 * depth) * (0.83 + 0.17 * loft ** 0.32 if bulge else 1.0)
                if axis == 1 and sign < 0:
                    shade *= 0.72
                return rot @ pos + Vector(center), shade

            if n_override is not None:
                n = n_override
            elif finish in ('Birch', 'Walnut', 'Enamel', 'Brass', 'Tape', 'Cardboard'):
                n = 4
            elif bulge:
                n = 18 if (axis == 1 and sign > 0 and max(size[0], size[2]) > 70) else 10
            else:
                n = 6
            grid(n, n, panel, color, finish, size[a], size[b])
            if finish in ('Birch', 'Walnut'):
                for j in range(n + 1):
                    for i in range(n + 1):
                        s = (1 - cos(pi * i / n)) * half[a]
                        t = (1 - cos(pi * j / n)) * half[b]
                        if half[b] > half[a]:
                            s, t = t, s
                        uvs[-(n + 1) ** 2 + j * (n + 1) + i] = (s / 120.0, t / 90.0)


def birch(p, size, r=1.4, dye='f5d4a8', tilt=(0, 0, 0)):
    cushion(p, size, r, dye, tilt=tilt, finish='Birch')


def walnut(p, size, r=1.1, dye='b67d54', tilt=(0, 0, 0)):
    cushion(p, size, r, dye, tilt=tilt, finish='Walnut')


def fleece(p, size, r=1.8, dye='eadbc4', loft=0.9, tuft=False, tilt=(0, 0, 0)):
    cushion(p, size, r, dye, bulge=loft, tilt=tilt, finish='Pile', tuft=tuft)


def linen(p, size, r=2.0, dye='d67358', loft=1.1, tuft=False, tilt=(0, 0, 0)):
    cushion(p, size, r, dye, bulge=loft, tilt=tilt, finish='Linen', tuft=tuft)


def welt(cx, cy, cz, w, d, rad, color, finish='Pile', r_tube=0.65):
    pts = []
    rad = min(rad, w * 0.45, d * 0.45)
    for k in range(4):
        for i in range(6):
            angle = pi / 2 * (k + i / 5)
            pts.append((
                cx + (1 if k in (0, 3) else -1) * (w / 2 - rad) + rad * cos(angle),
                cy,
                cz + (1 if k < 2 else -1) * (d / 2 - rad) + rad * sin(angle),
            ))
    tube(pts + [pts[0]], r_tube, color, finish, sides=6)


def tapered_leg(p0, p1, r0, r1, dye='eec999', finish='Birch', brass_foot=True):
    v0, v1 = Vector(p0), Vector(p1)
    d = v1 - v0
    if d.length < 1e-4:
        return
    axis = d.normalized()
    ref = Vector((1, 0, 0)) if abs(axis.x) < 0.8 else Vector((0, 0, 1))
    u_vec = axis.cross(ref).normalized()
    v_vec = axis.cross(u_vec).normalized()

    def leg_surf(u, v, t0, t1, rad0, rad1):
        t = t0 + (t1 - t0) * v
        r = rad0 + (rad1 - rad0) * v
        a = tau * u
        pos = v0.lerp(v1, t) + r * (u_vec * cos(a) + v_vec * sin(a))
        ao = 0.84 + 0.16 * v
        return pos, ao

    if brass_foot and d.length > 14:
        f_frac = min(0.18, 6.5 / d.length)
        r_mid = r0 + (r1 - r0) * f_frac
        grid(12, 2, lambda u, v: leg_surf(u, v, 0.0, f_frac, r0 * 0.96, r_mid * 1.03), 'd8ae62', 'Brass', r0 * tau, 7)
        grid(12, 3, lambda u, v: leg_surf(u, v, f_frac, 1.0, r_mid, r1), dye, finish, r1 * tau, d.length)
    else:
        grid(12, 3, lambda u, v: leg_surf(u, v, 0.0, 1.0, r0, r1), dye, finish, r1 * tau, d.length)


def rope_post(x, y, z, h, r, rope_dye='d2ae82'):
    """Helically wound natural sisal rope column with dark crevice valleys & wood ferrules."""
    turns = max(8, round(h / 1.8))

    def rope(u, v):
        phase = tau * (v * turns - u)
        rad = r + 0.42 * cos(phase)
        ao = (0.76 + 0.24 * cos(phase)) * (0.86 + 0.14 * sin(pi * v))
        return (x + rad * cos(tau * u), y + v * h, z + rad * sin(tau * u)), ao

    grid(20, min(84, turns * 2), rope, rope_dye, 'Sisal', r * tau, h)
    for end in (y + 1.2, y + h - 1.2):
        hoop((x, end, z), r + 0.3, 'a37248', 'Walnut', radius=1.35, segs=24, sides=6)


def cat_arch_face(cx, cy, cz, half_w, half_h, hole_r, dye, finish, depth=6.0, ear_scale=1.0, lip_dye='efe0c6', lip_finish='Pile'):
    """Builds a real rectangular wall panel with a 3D recessed flat-bottom cat-ear arched doorway cutout."""
    y_floor = -hole_r * 0.88

    def hole_point(a):
        # Pointed cat ears at upper left/right (~62 deg & ~118 deg) + flat threshold along bottom
        ear_l = exp(-((a - 1.05) / 0.14) ** 2) * hole_r * 0.50 * ear_scale
        ear_r = exp(-((a - 2.09) / 0.14) ** 2) * hole_r * 0.50 * ear_scale
        r = hole_r + ear_l + ear_r
        px = r * cos(a)
        py = r * sin(a)
        if py < y_floor:
            # Clamp cleanly to flat horizontal floor threshold
            scale = y_floor / min(-1e-4, py)
            px = max(-hole_r * 0.94, min(hole_r * 0.94, px * scale))
            py = y_floor
        return px, py

    def outer_point(a):
        ca, sa = cos(a), sin(a)
        r1 = min(half_w / max(1e-4, abs(ca)), half_h / max(1e-4, abs(sa)))
        return r1 * ca, r1 * sa

    def face_pt(u, v):
        a = tau * u
        x0, y0 = hole_point(a)
        x1, y1 = outer_point(a)
        px = x0 + v * (x1 - x0)
        py = y0 + v * (y1 - y0)
        ao = 0.76 + 0.24 * v
        return (cx + px, cy + py, cz), ao

    grid(80, 3, face_pt, dye, finish, half_w * 2, half_h * 2)

    def reveal_pt(u, v):
        a = tau * u
        x0, y0 = hole_point(a)
        return (cx + x0, cy + y0, cz - v * depth), 0.78 - 0.62 * v

    grid(80, 2, reveal_pt, '6c4c38', 'Weave', hole_r * tau, depth)

    if lip_dye:
        pts = []
        for i in range(81):
            a = tau * i / 80
            x0, y0 = hole_point(a)
            pts.append((cx + x0 * 1.02, cy + y0 * 1.02, cz + 0.45))
        tube(pts, 1.15, lip_dye, lip_finish, sides=6)


def porthole_panel(cx, cy, cz, half_w, half_h, hole_r, dye, finish, depth=7.0, rim_dye='e6cfac'):
    """Rectangular panel with a real 3D recessed circular porthole cutout."""
    def face_pt(u, v):
        a = tau * u
        ca, sa = cos(a), sin(a)
        r1 = min(half_w / max(1e-4, abs(ca)), half_h / max(1e-4, abs(sa)))
        r = hole_r + v * (r1 - hole_r)
        ao = 0.76 + 0.24 * v
        return (cx + r * cos(a), cy + r * sin(a), cz), ao

    grid(48, 2, face_pt, dye, finish, half_w * 2, half_h * 2)
    grid(48, 2, lambda u, v: (
        (cx + hole_r * cos(tau * u), cy + hole_r * sin(tau * u), cz - v * depth),
        0.75 - 0.60 * v
    ), '5a3d2b', 'Weave', hole_r * tau, depth)
    # Dark interior backing plate behind the cutout
    grid(20, 1, lambda u, v: (
        (cx + v * hole_r * 1.15 * cos(tau * u), cy + v * hole_r * 1.15 * sin(tau * u), cz - depth),
        0.16
    ), '2e1f17', 'Weave', hole_r * 2, hole_r * 2)
    if rim_dye:
        hoop((cx, cy, cz + 0.35), hole_r + 0.4, rim_dye, 'Cardboard', radius=1.05, segs=36, sides=6, axis='z')


def corrugated_panel(cx, cy, cz, w, h, d, dye='c9925c', front_corrugate=True):
    """Beveled corrugated cardboard slab with fine vertical fluting shading."""
    cushion((cx, cy, cz), (w, h, d), 1.6, dye, finish='Cardboard')
    if front_corrugate:
        # Subtle vertical corrugated kraft relief skin on front (+Z)
        def flute(u, v):
            x = cx + (u - 0.5) * (w - 3)
            y = cy + (v - 0.5) * (h - 3)
            rib = sin(u * w * 1.15)
            z = cz + d * 0.5 + 0.18 + 0.22 * rib
            ao = 0.90 + 0.10 * rib
            return (x, y, z), ao
        grid(min(96, max(24, round(w * 0.55))), 2, flute, dye, 'Cardboard', w, h)


# =============================================================================
# 1. SKY SNIPER TOWERS (`SkyPerchWest`, `SkyPerchEast`) — w=96, d=86, top=192
# =============================================================================

def build_sky_perch(is_west):
    w, d, top = 96.0, 86.0, 192.0
    accent = 'd26b54' if is_west else '4d988c'
    accent_trim = 'e58c73' if is_west else '6cb3a7'

    # Chamfered birch base plinth + subtle dark shadow pads
    birch((0, 4.5, 0), (w, 9.0, d), 2.2)
    walnut((0, 0.8, 0), (w - 6, 1.6, d - 6), 0.7, '69452d')

    # Tall central helically-wound sisal column
    rope_post(0, 9.0, 0, top - 24.0, 15.0)

    # 4 tapered splayed solid-birch legs with brass foot ferrules
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(
                (sx * (w * 0.39), 8.5, sz * (d * 0.37)),
                (sx * (w * 0.36), top - 14.0, sz * (d * 0.34)),
                4.8, 3.8,
            )

    # Two structural mid-height collar decks with upholstered linen trim bands
    for frac in (0.34, 0.67):
        cy = top * frac
        birch((0, cy, 0), (w - 8, 6.2, d - 8), 1.8)
        linen((0, cy + 4.0, 0), (w - 4, 3.6, d - 4), 1.2, accent, loft=0.3)
        # Small brass corner bracket pins
        for sx in (-1, 1):
            for sz in (-1, 1):
                lathe((sx * (w * 0.42), cy - 1.5, sz * (d * 0.40)),
                      [(0, 1.5), (3.0, 1.5), (3.2, 0)], 'd9b063', 'Brass', 10)

    # Cantilevered lookout deck flush at top = 192.0 (zero coplanar overlap!)
    birch((0, top - 7.4, 0), (w + 4, 10.5, d + 4), 2.8)
    cushion((0, top - 12.0, 0), (w + 8, 4.2, d + 8), 1.4, 'd8af60', finish='Brass')
    # Flat-crowned cream bouclé deck base (top surface sits cleanly at top - 1.2)
    fleece((0, top - 2.8, 0), (w - 8, 3.2, d - 8), 1.4, 'efe1c7', loft=0.0)
    welt(0, top - 1.3, 0, w - 9, d - 9, 4.0, 'dcc5a3', 'Pile', 0.65)
    # Crisp raised stitched bullseye target pad sitting proudly above the cream base (top at 192.0)
    lathe((0, top - 1.25, 0), [(0, 27.5), (0.9, 27.5), (1.35, 26.2), (1.45, 0)], accent, 'Pile', 36)
    hoop((0, top - 0.1, 0), 26.8, accent_trim, 'Pile', 0.68, 36)
    lathe((0, top - 0.35, 0), [(0, 14.5), (0.8, 14.5), (1.25, 13.4), (1.35, 0)], 'dfa94f', 'Pile', 28)
    hoop((0, top + 0.65, 0), 13.9, 'f5deb3', 'Pile', 0.58, 28)

    # Turned brass corner lookout flagpole + waving linen pennant
    s = -1 if is_west else 1
    px, pz = s * (w * 0.40), -d * 0.38
    lathe((px, top - 1.0, pz), [(0, 3.6), (2.2, 3.2), (3.5, 2.0), (35.0, 1.6), (36.5, 2.6), (38.0, 0)], 'dbb262', 'Brass', 16)
    # Softly waving linen pennant flag
    def flag_pt(u, v):
        fx = px - s * (1.8 + u * 23.0)
        half_fh = 8.5 * (1.0 - 0.92 * u)
        fy = top + 27.5 + (v - 0.5) * 2.0 * half_fh + 1.2 * sin(u * 4.2)
        fz = pz + 2.4 * sin(u * 5.0 + 0.5) * u
        return (fx, fy, fz), 0.85 + 0.15 * cos(u * 5.0)
    grid(12, 4, flag_pt, accent, 'Linen', 24, 16)

    emit('SkyPerchWest' if is_west else 'SkyPerchEast')


build_sky_perch(True)
build_sky_perch(False)


# =============================================================================
# 2. MULTI-TIER CAT TREES (`CatTreeTopWest`, `CatTreeTopEast`, `CatTreeMid`, `CatTreeStep`)
# =============================================================================

def build_cat_tree_top(is_west):
    w, d, top = 106.0, 100.0, 140.0
    accent = 'd26b54' if is_west else '4d988c'
    s = -1 if is_west else 1

    # Heavy chamfered birch base plinth
    birch((0, 4.8, 0), (w, 9.6, d), 2.4)
    fleece((0, 10.0, 0), (w - 8, 2.4, d - 8), 1.0, 'e3d2b6', loft=0.3)

    # 4 helically-wound sisal rope columns
    for sx in (-1, 1):
        for sz in (-1, 1):
            rope_post(sx * (w * 0.30), 10.0, sz * (d * 0.26), top - 22.0, 8.2)

    # Mid-level enclosed oatmeal bouclé cat condo (y = 14..64) with REAL recessed cat-ear archway!
    cw, ch, cd = w - 16.0, 48.0, d - 20.0
    cy = 38.0
    # Left, right, back, floor & roof panels of condo
    fleece((-cw * 0.5 + 2.5, cy, 0), (5.0, ch, cd), 1.6, 'd8c4a6', loft=0.4)
    fleece((cw * 0.5 - 2.5, cy, 0), (5.0, ch, cd), 1.6, 'd8c4a6', loft=0.4)
    fleece((0, cy, -cd * 0.5 + 2.5), (cw, ch, 5.0), 1.6, '8a725c', loft=0.2)
    fleece((0, cy - ch * 0.5 + 2.5, 0), (cw - 4, 5.0, cd - 4), 1.4, '9c7f64', loft=0.3)
    # Cozy accent floor pillow visible inside the dark condo!
    linen((0, cy - ch * 0.5 + 6.5, 4.0), (cw - 24, 5.0, cd - 24), 2.0, accent, loft=1.1)
    fleece((0, cy + ch * 0.5 - 2.5, 0), (cw + 4, 6.0, cd + 4), 2.2, 'eadbc3', loft=0.7)
    # Front wall with real 3D cat-ear archway cutout
    cat_arch_face(0, cy - 3.5, cd * 0.5, cw * 0.5, ch * 0.5, 16.5, 'e0ccb0', 'Pile', depth=12.0, ear_scale=1.0)

    # Crown lookout platform flush at top = 140.0 (cleanly layered base + inner tufted accent pad!)
    birch((0, top - 7.2, 0), (w, 10.5, d), 2.8)
    linen((0, top - 11.8, 0), (w + 2.5, 4.5, d + 2.5), 1.4, accent, loft=0.25)
    fleece((0, top - 2.6, 0), (w - 10, 3.2, d - 10), 1.4, 'eadbc2', loft=0.0, tuft=False)
    welt(0, top - 1.1, 0, w - 11, d - 11, 4.2, 'd5be9c', 'Pile', 0.65)
    # Stitched inner accent cushion cleanly above base (flush at top = 140.0)
    linen((0, top - 0.6, 0), (w - 30, 1.8, d - 30), 0.7, accent, loft=0.45, tuft=True)
    welt(0, top + 0.15, 0, w - 31, d - 31, 3.0, 'f2e3c9', 'Pile', 0.58)

    # Curved cantilevered acrylic/birch dome lookout hoop on front outer corner
    hx, hz = s * 21.0, d * 0.5 - 5.0
    hoop((hx, top - 9.5, hz), 19.5, 'eec999', 'Birch', 2.4, 32, 8)
    hoop((hx, top - 7.4, hz), 19.5, 'd8af60', 'Brass', 0.6, 32, 6)

    emit('CatTreeTopWest' if is_west else 'CatTreeTopEast')


build_cat_tree_top(True)
build_cat_tree_top(False)


def build_cat_tree_mid():
    w, d, top = 96.0, 90.0, 94.0
    birch((0, 4.2, 0), (w, 8.4, d), 2.2)
    walnut((0, 0.7, 0), (w - 6, 1.4, d - 6), 0.6, '6b462e')
    rope_post(0, 8.4, 0, top - 19.0, 16.5)
    # Brass collar bands around the chunky sisal trunk
    hoop((0, 11.0, 0), 17.0, 'd7ae60', 'Brass', 0.85, 28)
    hoop((0, top - 13.0, 0), 17.0, 'd7ae60', 'Brass', 0.85, 28)
    # Chamfered birch deck + warm honey-ochre apron + tufted cream cushion flush at 94.0
    birch((0, top - 5.8, 0), (w, 9.6, d), 2.6)
    linen((0, top - 10.2, 0), (w + 2.4, 4.2, d + 2.4), 1.3, 'dfa94f', loft=0.25)
    fleece((0, top - 1.3, 0), (w - 10, 4.0, d - 10), 1.8, 'f0e2c9', loft=0.75, tuft=True)
    welt(0, top - 0.1, 0, w - 11, d - 11, 4.0, 'd9c2a0', 'Pile', 0.62)
    emit('CatTreeMid')


build_cat_tree_mid()


def build_cat_tree_step():
    w, d, top = 88.0, 72.0, 46.0
    birch((0, 3.6, 0), (w, 7.2, d), 2.0)
    for sx in (-1, 1):
        rope_post(sx * (w * 0.27), 7.2, 0, top - 15.5, 9.2)
    birch((0, top - 4.6, 0), (w, 7.8, d), 2.2)
    fleece((0, top - 1.2, 0), (w - 10, 3.8, d - 10), 1.6, 'eadac0', loft=0.65)
    welt(0, top - 0.1, 0, w - 11, d - 11, 3.6, 'd3ba96', 'Pile', 0.58)
    emit('CatTreeStep')


build_cat_tree_step()


# =============================================================================
# 3. HERO 2-STORY CORRUGATED CARDBOARD CAT CASTLE (`CastleSmall`, `CastleLarge`, `CastleStep`)
# =============================================================================

def build_castle(name, w, d, top=94.0):
    card_dye = 'c78f58'
    card_dark = '9e6b3d'
    tape_dye = 'd9b584'
    z_front = d * 0.5

    # Core structural walls (recessed behind front facade so real cutouts open into dark interior!)
    wall_t = 6.0
    body_h = top - 9.0
    # Back wall, left wall, right wall, floor interior
    corrugated_panel(0, body_h * 0.5, -d * 0.5 + wall_t * 0.5, w, body_h, wall_t, card_dye, False)
    corrugated_panel(-w * 0.5 + wall_t * 0.5, body_h * 0.5, -2.0, wall_t, body_h, d - 4.0, card_dye, False)
    corrugated_panel(w * 0.5 - wall_t * 0.5, body_h * 0.5, -2.0, wall_t, body_h, d - 4.0, card_dye, False)
    # Dark interior floor & warm cozy recessed cat cushion visible inside the ground doorway!
    cushion((0, 2.5, 0), (w - 12, 5.0, d - 12), 1.0, '3b281e', finish='Weave')
    linen((0, 6.2, 18.0), (w * 0.42, 4.6, d * 0.44), 2.0, 'cc6e55', loft=1.1)
    # Dark interior 2nd-floor divider backing
    cushion((0, 49.0, -4.0), (w - 10, 4.0, d - 12), 1.0, '422c20', finish='Weave')

    # --- GROUND-FLOOR FRONT FACADE (y = 0..48) ---
    # Center bay with REAL 3D recessed cat-ear arched doorway + two flanking bays with real circular portholes!
    mid_w = w * 0.44
    side_w = (w - mid_w) * 0.5
    cat_arch_face(0, 22.0, z_front, mid_w * 0.5, 24.0, 20.5, card_dye, 'Cardboard', depth=14.0, ear_scale=1.05, lip_dye='ead9bc', lip_finish='Tape')
    for sx in (-1, 1):
        px = sx * (mid_w * 0.5 + side_w * 0.5)
        porthole_panel(px, 24.0, z_front, side_w * 0.5, 24.0, 11.5, card_dye, 'Cardboard', depth=12.0, rim_dye='ebd9bc')

    # --- 2ND-STORY BIRCH CORNICE BELT (y = 50) ---
    birch((0, 50.0, 0), (w + 5.0, 5.4, d + 5.0), 1.6)
    # Kraft packing tape corner strips along vertical edges & mid-seam
    for sx in (-1, 1):
        cushion((sx * (w * 0.5 + 0.2), 24.0, z_front - 3.0), (1.8, 44.0, 8.0), 0.4, tape_dye, finish='Tape')
        cushion((sx * (w * 0.5 + 0.2), 68.0, z_front - 3.0), (1.8, 30.0, 8.0), 0.4, tape_dye, finish='Tape')

    # --- 2ND-STORY FRONT FACADE (y = 52.5..85) with 3 REAL recessed circular porthole windows! ---
    seg_w = w / 3.0
    for i in (-1, 0, 1):
        porthole_panel(i * seg_w, 68.8, z_front, seg_w * 0.5, 16.2, 9.8, card_dye, 'Cardboard', depth=12.0, rim_dye='ebd9bc')

    # --- CASTLE CRENELATIONS (MERLONS) along North & South roof rim ---
    merlon_count = 5 if w < 200 else 6
    for i in range(merlon_count):
        mx = -w * 0.5 + 18.0 + (i / (merlon_count - 1)) * (w - 36.0)
        for sz in (-1, 1):
            cushion((mx, top - 7.5, sz * (d * 0.5 + 1.8)), (21.0, 9.5, 4.6), 1.0, card_dark, finish='Cardboard')

    # Miniature festive linen bunting triangles draped cleanly along the birch cornice above the doorway!
    b_cols = ['d26b54', 'dfa94f', '4d988c', '8f6eb5', 'd26b54', 'dfa94f', '4d988c']
    n_flags = len(b_cols)
    cord_pts = []
    for i in range(25):
        u = i / 24.0
        bx = (u - 0.5) * (w - 20.0)
        by = 48.2 - sin(u * pi) * 2.4
        cord_pts.append((bx, by, z_front + 1.5))
    tube(cord_pts, 0.55, 'b38f62', 'Weave', 5)
    for i, fc in enumerate(b_cols):
        u = (i + 0.5) / n_flags
        bx = (u - 0.5) * (w - 24.0)
        by = 48.0 - sin(u * pi) * 2.4
        def mini_flag(fu, fv):
            half_fw = 7.0 * (1.0 - fv)
            px = bx + (fu - 0.5) * 2.0 * half_fw
            py = by - fv * 8.4
            pz = z_front + 1.6 + 0.7 * sin(fv * pi)
            return (px, py, pz), 0.88 + 0.12 * (1.0 - fv)
        grid(4, 3, mini_flag, fc, 'Linen', 12, 9)

    # --- HONEY-BIRCH ROOFTOP DECK + QUILTED CREAM & EUCALYPTUS LANDING PAD (flush at top = 94.0) ---
    birch((0, top - 5.2, 0), (w + 4.5, 7.8, d + 4.5), 2.4)
    fleece((0, top - 2.3, 0), (w - 11.0, 2.8, d - 11.0), 1.3, 'f1e3cb', loft=0.0, tuft=False)
    welt(0, top - 1.0, 0, w - 12.0, d - 12.0, 4.0, 'd6be9c', 'Pile', 0.65)
    linen((0, top - 0.45, 0), (w - 28.0, 1.8, d - 28.0), 0.75, '68a89a', loft=0.45, tuft=True)
    welt(0, top + 0.25, 0, w - 29.0, d - 29.0, 3.0, 'f3e5ce', 'Pile', 0.58)

    emit(name)


build_castle('CastleSmall', 180.0, 130.0, 94.0)
build_castle('CastleLarge', 220.0, 152.0, 94.0)


def build_castle_step():
    w, d, top = 64.0, 76.0, 46.0
    card_dye = 'c78f58'
    tape_dye = 'd9b584'
    bh = top - 6.0
    # Back, sides, floor
    corrugated_panel(0, bh * 0.5, -d * 0.5 + 3.0, w, bh, 6.0, card_dye, False)
    corrugated_panel(-w * 0.5 + 3.0, bh * 0.5, -1.5, 6.0, bh, d - 3.0, card_dye, False)
    corrugated_panel(w * 0.5 - 3.0, bh * 0.5, -1.5, 6.0, bh, d - 3.0, card_dye, False)
    cushion((0, 2.0, 0), (w - 8, 4.0, d - 8), 0.8, '3b281e', finish='Weave')
    # Front with REAL recessed circular peep-hole cutout
    porthole_panel(0, bh * 0.5, d * 0.5, w * 0.5, bh * 0.5, 9.5, card_dye, 'Cardboard', depth=11.0, rim_dye='ead8ba')
    # Kraft tape corner strips
    for sx in (-1, 1):
        cushion((sx * (w * 0.5 + 0.2), bh * 0.5, d * 0.5 - 2.5), (1.6, bh - 4, 6.5), 0.35, tape_dye, finish='Tape')
    # Birch cap & plush cream pad flush at 46.0
    birch((0, top - 3.8, 0), (w + 3.0, 6.2, d + 3.0), 2.0)
    fleece((0, top - 1.0, 0), (w - 10.0, 3.6, d - 10.0), 1.6, 'f0e2c9', loft=0.6)
    welt(0, top - 0.1, 0, w - 11.0, d - 11.0, 3.2, 'd5be9c', 'Pile', 0.55)
    emit('CastleStep')


build_castle_step()


# =============================================================================
# 4. ELEVATED 2ND-TIER TUNNEL LOFTS & STEPS (`LoftDeckNorth`, `LoftDeckSouth`, `LoftStep`)
# =============================================================================

def build_loft_deck(name, accent):
    w, d, top = 112.0, 88.0, 94.0
    # 4 tapered solid-birch stilt columns with brushed brass ankle ferrules
    lx, lz = w * 0.40, d * 0.38
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg((sx * (lx + 1.5), 0.0, sz * (lz + 1.5)), (sx * lx, top - 9.0, sz * lz), 5.6, 4.5)
    # Mortised horizontal tie-rails at mid-height (y = 42)
    mid_y = top * 0.45
    for sz in (-1, 1):
        birch((0, mid_y, sz * lz), (lx * 2.0, 4.8, 4.6), 1.2)
    for sx in (-1, 1):
        birch((sx * lx, mid_y, 0), (4.6, 4.8, lz * 2.0), 1.2)
    # Slender diagonal wood X-brace struts on back wall (-Z) for architectural stability
    tube([(-lx, 10.0, -lz), (lx, top - 16.0, -lz)], 1.6, 'e2bc8c', 'Birch', 8)
    tube([(lx, 10.0, -lz), (-lx, top - 16.0, -lz)], 1.6, 'e2bc8c', 'Birch', 8)
    # Chamfered birch deck + accent apron + tufted cream landing pad flush at 94.0
    birch((0, top - 5.2, 0), (w, 9.2, d), 2.6)
    linen((0, top - 9.6, 0), (w + 2.4, 4.4, d + 2.4), 1.3, accent, loft=0.25)
    fleece((0, top - 1.2, 0), (w - 10, 4.0, d - 10), 1.8, 'f1e2c8', loft=0.65)
    welt(0, top - 0.1, 0, w - 11, d - 11, 3.8, 'd6be9b', 'Pile', 0.60)
    emit(name)


build_loft_deck('LoftDeckNorth', 'd26b54')
build_loft_deck('LoftDeckSouth', '4d988c')


def build_loft_step():
    w, d, top = 66.0, 72.0, 46.0
    lx, lz = w * 0.34, d * 0.34
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg((sx * (lx + 2.0), 0.0, sz * (lz + 2.0)), (sx * lx, top - 7.5, sz * lz), 4.6, 3.8)
    for sz in (-1, 1):
        birch((0, 16.0, sz * lz), (lx * 2.0, 3.8, 3.8), 1.0)
    for sx in (-1, 1):
        birch((sx * lx, 16.0, 0), (3.8, 3.8, lz * 2.0), 1.0)
    birch((0, top - 4.4, 0), (w, 7.6, d), 2.2)
    fleece((0, top - 1.0, 0), (w - 8, 3.4, d - 8), 1.5, 'e7d5b9', loft=0.55)
    welt(0, top - 0.1, 0, w - 9, d - 9, 3.0, 'd2b996', 'Pile', 0.52)
    emit('LoftStep')


build_loft_step()


# =============================================================================
# 5. SOUTH PLUSH LOUNGE BED (`PlushBedSmall`, `PlushBedLarge`) — top = 44
# =============================================================================

def build_plush_bed(name, w, d, top=44.0):
    # Low tapered birch feet + chamfered birch wood plinth
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg((sx * (w * 0.43), 0.0, sz * (d * 0.38)), (sx * (w * 0.42), 6.5, sz * (d * 0.36)), 3.6, 4.4)
    birch((0, 8.5, 0), (w, 7.5, d), 2.5)

    # Thick deeply-tufted dusty-terracotta washed-linen lounge body
    linen((0, 26.5, 0), (w - 3.0, 30.0, d - 3.0), 6.5, 'd16a52', loft=1.8)
    welt(0, 40.5, 0, w - 5.0, d - 5.0, 7.0, 'e79278', 'Linen', 0.72)

    # Quilted cream & honey-ochre tufted sleeping pad flush at top = 44.0 (zero coplanar overlap!)
    fleece((0, top - 2.6, -3.0), (w - 22.0, 3.2, d - 24.0), 1.5, 'f2e3ca', loft=0.0, tuft=False)
    welt(0, top - 1.0, -3.0, w - 23.0, d - 25.0, 4.0, 'd9c29f', 'Pile', 0.62)
    linen((0, top - 0.45, -3.0), (w - 44.0, 1.8, d - 40.0), 0.8, 'e0ad54', loft=0.45, tuft=True)
    welt(0, top + 0.2, -3.0, w - 45.0, d - 41.0, 3.0, 'f6e8ce', 'Pile', 0.52)

    # Rolled bolster backrest pillow along the South edge (+Z) with pleated ends!
    bol_len = w - 34.0
    bol_r = 8.2
    bol_z = d * 0.5 - 10.5
    bol_y = top + 3.2
    def bolster(u, v):
        x = (v - 0.5) * bol_len
        taper = 1.0 - 0.12 * (2 * v - 1) ** 4
        pleat = 0.25 * sin(u * 24 * tau) * (2 * v - 1) ** 4
        r = bol_r * taper + pleat
        a = tau * u
        return (x, bol_y + r * sin(a), bol_z + r * cos(a)), 0.84 + 0.16 * sin(a)
    grid(24, 18, bolster, 'd66d55', 'Linen', bol_len, bol_r * tau)
    for sx in (-1, 1):
        # Gathered button caps on each bolster end
        ex = sx * bol_len * 0.5
        def cap(u, v):
            a = tau * u
            r = bol_r * 0.88 * (1.0 - v)
            puck = 0.45 * sin(16 * a) * v * (1.0 - v)
            return (ex + sx * (1.2 * (1.0 - v ** 2) + puck), bol_y + r * sin(a), bol_z + r * cos(a)), 0.72 + 0.26 * (1.0 - v)
        grid(24, 6, cap, 'c25c46', 'Linen', bol_r * 2, bol_r * 2)
        # Fabric-covered button at center of bolster end-cap
        cushion((ex + sx * 1.4, bol_y, bol_z), (1.8, 3.2, 3.2), 0.7, 'e79278', finish='Linen')

    # Sculpted plush eucalyptus-teal FISH PILLOW nestled in the east-south corner!
    fx, fy, fz = w * 0.31, top + 4.8, d * 0.18
    rot = Euler((0.0, -0.36, 0.0)).to_matrix()
    def fish_body(u, v):
        # v in [0, 1] from nose to tail fork
        a = tau * u
        if v < 0.74:
            tv = v / 0.74
            rx = 16.5 * (0.5 - tv)
            prof = sin(pi * (0.06 + 0.90 * tv)) ** 0.75
            ry = 5.4 * prof
            rz = 9.4 * prof
        else:
            tv = (v - 0.74) / 0.26
            rx = -16.5 * (0.5 + 0.45 * tv)
            ry = 2.6 * (1.0 - 0.4 * tv)
            rz = 3.0 + 7.2 * tv
        p = Vector((rx, ry * sin(a), rz * cos(a)))
        ao = 0.80 + 0.20 * sin(a)
        return rot @ p + Vector((fx, fy, fz)), ao
    grid(20, 18, fish_body, '54a395', 'Linen', 36, 20)
    # Cute cream stitched button eye on top of the fish pillow
    eye_p = rot @ Vector((8.5, 4.2, 2.5)) + Vector((fx, fy, fz))
    lathe(eye_p, [(0, 1.8), (0.6, 1.8), (0.9, 0)], 'f4e8d2', 'Linen', 12)
    lathe(eye_p + Vector((0, 0.5, 0)), [(0, 0.8), (0.5, 0.8), (0.7, 0)], '2f2726', 'Enamel', 10)

    emit(name)


build_plush_bed('PlushBedSmall', 204.0, 96.0, 44.0)
build_plush_bed('PlushBedLarge', 256.0, 114.0, 44.0)


# =============================================================================
# 6. LARGE-ARENA EXTRA PROPS (`PawCushion`, `PlayBox`)
# =============================================================================

def build_paw_cushion():
    r, top = 42.0, 44.0
    # Circular tufted wool-bouclé pouf with vertical gathering folds
    def pouf(u, v):
        a = tau * u
        # Profile from bottom bevel -> plump curved wall -> top bevel
        if v < 0.12:
            t = v / 0.12
            rad = r * (0.86 + 0.14 * sin(t * pi * 0.5))
            y = t * 5.0
        elif v < 0.85:
            t = (v - 0.12) / 0.73
            rad = r * (0.98 + 0.04 * sin(t * pi)) + 0.45 * sin(24 * a) * sin(t * pi)
            y = 5.0 + t * (top - 9.0)
        else:
            t = (v - 0.85) / 0.15
            rad = r * cos(t * pi * 0.5)
            y = (top - 4.0) + 3.2 * sin(t * pi * 0.5)
        ao = 0.78 + 0.22 * (y / top) + 0.06 * sin(24 * a)
        return (rad * cos(a), y, rad * sin(a)), ao
    grid(64, 20, pouf, 'e6d5ba', 'Pile', r * tau, top)
    hoop((0, top - 3.2, 0), r * 0.96, 'd2b793', 'Pile', 0.95, 48)
    hoop((0, 4.2, 0), r * 0.94, 'c7aa85', 'Pile', 0.95, 48)

    # 3D puffy stitched terracotta-coral paw pad & 4 toe beans flush at top = 44.0
    def pad_dome(cx, cz, rx, rz, h_pad, rot_y=0.0):
        c, s = cos(rot_y), sin(rot_y)
        def dome(u, v):
            a = tau * u
            rad = sin(v * pi * 0.5)
            lx, lz = rx * rad * cos(a), rz * rad * sin(a)
            px = cx + lx * c - lz * s
            pz = cz + lx * s + lz * c
            py = top - 1.4 + h_pad * cos(v * pi * 0.5)
            return (px, py, pz), 0.86 + 0.14 * cos(v * pi * 0.5)
        grid(20, 6, dome, 'd46c54', 'Linen', rx * 2, rz * 2)

    pad_dome(0.0, 7.0, 17.0, 14.0, 2.2)
    for dx, dz, ry in [(-18.0, -8.0, -0.35), (-6.2, -16.5, -0.12), (6.2, -16.5, 0.12), (18.0, -8.0, 0.35)]:
        pad_dome(dx, dz, 6.4, 8.2, 2.0, ry)
    emit('PawCushion')


build_paw_cushion()


def build_play_box():
    w, d, top = 96.0, 78.0, 46.0
    card_dye = 'c78f58'
    tape_dye = 'e4caa0'
    bh = top - 2.0
    corrugated_panel(0, bh * 0.5, -d * 0.5 + 3.0, w, bh, 6.0, card_dye, False)
    corrugated_panel(-w * 0.5 + 3.0, bh * 0.5, -1.5, 6.0, bh, d - 3.0, card_dye, False)
    corrugated_panel(w * 0.5 - 3.0, bh * 0.5, -1.5, 6.0, bh, d - 3.0, card_dye, False)
    cushion((0, 2.0, 0), (w - 8, 4.0, d - 8), 0.8, '3b281e', finish='Weave')
    porthole_panel(0, bh * 0.5, d * 0.5, w * 0.5, bh * 0.5, 11.5, card_dye, 'Cardboard', depth=12.0, rim_dye='ebd9bc')
    # Central cream packing tape strip wrapping over front/top/back
    cushion((0, bh * 0.5, -d * 0.5 - 0.3), (15.0, bh, 1.2), 0.3, tape_dye, finish='Tape')
    birch((0, top - 2.6, 0), (w + 1.5, 4.2, d + 1.5), 1.4, 'c9945d')
    fleece((0, top - 0.8, 0), (w - 10.0, 2.6, d - 10.0), 1.3, 'eee0c7', loft=0.45)
    emit('PlayBox')


build_play_box()


# =============================================================================
# 7. BOUNCY HAMMOCK FRAME (`HammockFrame`) & TUNNEL CRADLE (`TunnelStilt`)
# =============================================================================

def build_hammock_frame():
    """Normalized for r = 48 cm, h = 18 cm (scales cleanly for r = 50 on Large)."""
    r, h = 48.0, 18.0
    # Steam-bent solid honey-birch circular hoop
    hoop((0, h - 1.2, 0), r, 'd8a974', 'Birch', radius=5.6, segs=44, sides=12)
    # Subtle brass inner accent bead around the hoop
    hoop((0, h + 3.2, 0), r - 3.2, 'd8ae5e', 'Brass', radius=0.65, segs=44, sides=6)

    # 4 splayed tapered birch legs with brushed brass ferrules & outer brass carriage bolts
    for i in range(4):
        a = i * pi / 2 + pi / 4
        tapered_leg(
            (cos(a) * (r + 1.8), 0.0, sin(a) * (r + 1.8)),
            (cos(a) * (r - 2.5), h - 1.2, sin(a) * (r - 2.5)),
            5.2, 4.4, dye='d8a974',
        )
        bx, bz = cos(a) * (r + 4.8), sin(a) * (r + 4.8)
        lathe((bx, h - 3.2, bz), [(0, 0), (1.0, 2.4), (2.2, 2.8), (3.4, 2.0), (4.0, 0)], 'dfb668', 'Brass', 12)

    # 12 stitched cream woven-canvas tension loops wrapping the wooden hoop
    for i in range(12):
        a = tau * i / 12
        ca, sa = cos(a), sin(a)
        pts = []
        for k in range(13):
            b = tau * k / 12
            rr = r + 6.1 * cos(b)
            yy = h - 1.2 + 5.9 * sin(b)
            pts.append((rr * ca, yy, rr * sa))
        # Inner tension strap loop
        cushion(
            ((r - 5.2) * ca, h - 1.2, (r - 5.2) * sa),
            (7.5, 2.4, 4.4), 0.7, 'efe2c8', tilt=(0, -a, 0), finish='Weave',
        )
        tube(pts, 1.35, 'e5d4b6', 'Weave', 6)

    emit('HammockFrame')


build_hammock_frame()


def build_tunnel_stilt():
    """Unit-height (H = 60 cm) birch A-frame curved saddle cradle for rising 3D plush tunnels."""
    h = 60.0
    r = 25.0
    # Twin splayed birch A-frame legs with brass ankle ferrules
    for sx in (-1, 1):
        tapered_leg((sx * (r * 0.78), 0.0, 0.0), (sx * (r * 0.56), h + 4.0, 0.0), 4.0, 3.2)
    # Mortised horizontal birch crossbar at 52% height
    birch((0, h * 0.52, 0), (r * 1.24, 4.2, 4.6), 1.1)
    # Curved steam-bent birch saddle cradle hugging the underside of the tunnel tube
    saddle_pts = []
    for i in range(15):
        a = -pi * 0.80 + (i / 14.0) * (pi * 0.60)
        saddle_pts.append((r * 1.06 * cos(a), h + r * 0.92 + r * 1.06 * sin(a), 0.0))
    tube(saddle_pts, 3.0, 'e8c394', 'Birch', 8)
    # Brushed brass carriage bolts where legs meet crossbar
    for sx in (-1, 1):
        lathe((sx * (r * 0.65), h * 0.52 - 1.2, 2.8), [(0, 1.4), (2.4, 1.4), (2.6, 0)], 'dbb262', 'Brass', 10)
    emit('TunnelStilt')


build_tunnel_stilt()


# =============================================================================
# 8. ARCHITECTURAL BAY WINDOW, DRAPES, WALL CUBBIES, PEGBOARD, BUNTING, PET GATE & PLANTS
# =============================================================================

def build_bay_window():
    """3-bay 9-lite recessed architectural bay window sash (272 x 136 cm, inset 9 cm)."""
    w, h = 272.0, 136.0
    def enamel(p, size, r=0.55, dye='faf0dc'):
        cushion(p, size, r, dye, finish='Enamel')

    # Outer stepped casing frame
    for sx in (-1, 1):
        enamel((sx * (w * 0.5), 0, -4.0), (5.5, h + 4.0, 11.5), 0.9)
        enamel((sx * (w * 0.5 - 3.2), 0, -6.5), (1.8, h - 4.0, 4.8), 0.5, 'e5d7c1')
    for sy in (-1, 1):
        enamel((0, sy * (h * 0.5), -4.0), (w + 5.5, 5.5, 11.5), 0.9)
        enamel((0, sy * (h * 0.5 - 3.2), -6.5), (w - 4.0, 1.8, 4.8), 0.5, 'e5d7c1')

    # Two vertical primary bay mullions dividing 3 equal bays
    for mx in (-w / 6.0, w / 6.0):
        enamel((mx, 0, -5.2), (5.4, h - 4.0, 7.6), 0.75)
        enamel((mx, 0, -1.5), (3.0, h - 4.0, 1.6), 0.45)

    # Two horizontal muntin bars creating 3x3 = 9 crisp panes
    for my in (-h / 6.0, h / 6.0):
        enamel((0, my, -5.9), (w - 4.0, 2.8, 5.6), 0.55)
        enamel((0, my, -3.1), (w - 4.0, 1.4, 1.6), 0.35)

    # Deep chamfered honey-birch window sill along the bottom
    birch((0, -h * 0.5 - 5.5, 12.0), (w + 46.0, 9.5, 34.0), 2.4)
    # Subtle under-sill apron molding
    enamel((0, -h * 0.5 - 12.5, 2.0), (w + 26.0, 6.0, 5.0), 0.8, 'f0e3cc')
    emit('BaySash')

    # Draped pleated warm terracotta-ochre linen curtains + translucent Voile sheers
    rod_y = h * 0.5 + 11.0
    # Turned wooden curtain rod + brass finials
    tube([(-w * 0.5 - 48.0, rod_y, 11.0), (w * 0.5 + 48.0, rod_y, 11.0)], 2.0, 'a67248', 'Walnut', 12)
    for sx in (-1, 1):
        lathe((sx * (w * 0.5 + 50.0), rod_y - 3.6, 11.0),
              [(0, 0), (1.2, 3.4), (3.6, 4.2), (6.0, 3.4), (7.2, 0)], 'd8af60', 'Brass', 16)

    for side in (-1, 1):
        cx_drape = side * (w * 0.5 + 16.0)

        def drape(u, v):
            gather = exp(-((v - 0.60) * 7.5) ** 2)
            a = tau * (u * 5.2 + 0.11 * sin(v * 6 + u * 4) + 0.05 * sin(u * 11 + side * 3 * v))
            pinch = sin(44 * v + 5 * u) * exp(-((v - 0.60) * 10.5) ** 2)
            x = cx_drape + side * (gather * 7.0) + side * (u - 0.5) * (36.0 + v * 9.0 - 23.0 * gather)
            wave = sin(a) + 0.24 * cos(2 * a)
            y = rod_y - 2.0 - 208.0 * v + (v ** 5) * (wave * 2.0 + 1.4 * sin(u * 7)) + 1.6 * pinch
            z = 12.5 + wave * (4.4 - 2.6 * gather) + 3.0 * v + pinch
            return (x, y, z), 0.77 + 0.22 * sin(a)

        grid(56, 38, drape, 'c4714c', 'Linen', 64, 210)
        for u in (0, 1):
            tube([drape(u, i / 38)[0] for i in range(39)], 0.62, 'e09872', 'Linen')
        for v in (0.05, 0.97, 1.0):
            tube([drape(i / 56, v)[0] for i in range(57)], 0.55, 'd88d65', 'Linen')

        # Braided jute rope tie-back & dual tassels
        tie_y = rod_y - 2.0 - 208.0 * 0.60
        for strand in (-1, 1):
            tube([
                (cx_drape + side * 6.0 + 11.5 * cos(tau * i / 32),
                 tie_y + strand * 0.85 + 1.8 * cos(tau * i / 32),
                 14.5 + 4.2 * sin(tau * i / 32))
                for i in range(33)
            ], 0.92, 'e3bb7e', 'Weave')
        for k in range(2):
            end = (cx_drape + side * (9.0 + k * 4.0), tie_y - 14.0 - 4.0 * k, 20.0)
            tube([(cx_drape + side * 6.0, tie_y, 18.0), (cx_drape + side * 8.5, tie_y - 5.0, 19.5), end], 0.80, 'd8ac6c', 'Weave')
            for j in range(7):
                tube([end, (end[0] + 1.9 * cos(j * tau / 7), end[1] - 8.5, end[2] + 1.9 * sin(j * tau / 7))], 0.62, 'ecc88a', 'Weave')

        # Translucent batiste Voile sheer curtain inside the window edge
        def voile(u, v):
            a = tau * (4.0 * u + 0.045 * sin(v * 6 + u * 4))
            x = side * (w * 0.5 - 32.0 + 36.0 * u + 5.0 * v + 3.5 * sin(v * pi))
            return (x, rod_y - 4.0 - 202.0 * v + (v ** 7) * sin(a), 7.2 + 1.9 * sin(a)), 0.88 + 0.12 * sin(a)

        grid(36, 16, voile, 'fff5df', 'Voile', 48, 204)

        # Wooden curtain rings along the rod
        for i in range(6):
            rx = cx_drape + side * (-14.0 + 5.6 * i)
            tube([(rx, rod_y + 2.8 * cos(tau * j / 12), 11.0 + 3.6 * sin(tau * j / 12)) for j in range(13)], 0.58, 'b88346', 'Walnut')

    emit('BayCurtains')


build_bay_window()


def build_hex_cubbies():
    """3 interlocking beveled birch hexagon wall cat cubbies with plump stitched bouclé cushions."""
    cubbies = [
        (-32.0, 14.0, 'dfa94f'),
        (26.0, -14.0, 'd26b54'),
        (26.0, 42.0, '4d988c'),
    ]
    r_out = 28.5
    depth = 22.0
    for hx, hy, pad_dye in cubbies:
        # 6 chamfered mitered birch side planks forming the hexagon
        for k in range(6):
            a = k * pi / 3 + pi / 6
            px = hx + cos(a) * (r_out - 2.4)
            py = hy + sin(a) * (r_out - 2.4)
            birch((px, py, depth * 0.5), (r_out * 1.06, 4.6, depth), 1.1, tilt=(0, 0, a + pi / 2))
        # Recessed warm oatmeal wood backplate
        def hex_back(u, v):
            a = tau * u
            # Snap to hexagon perimeter
            seg = pi / 3
            local_a = (a % seg) - seg * 0.5
            r_hex = (r_out - 3.5) * cos(seg * 0.5) / max(0.5, cos(local_a))
            rr = v * r_hex
            return (hx + rr * cos(a), hy + rr * sin(a), 2.0), 0.72 + 0.24 * (1.0 - v * 0.5)
        grid(24, 2, hex_back, 'd9c4a3', 'Birch', 52, 52)
        # Plump stitched bouclé cushion resting on the bottom inner facet
        fleece((hx, hy - r_out * 0.56, depth * 0.52), (27.0, 7.2, depth - 5.0), 2.4, pad_dye, loft=1.2)
    emit('HexCubbies')


build_hex_cubbies()


def build_pegboard():
    """Scandinavian birch pegboard toy wall with dowel pegs, display shelf, wound yarn balls & feather wand."""
    birch((0, 0, 3.5), (154.0, 92.0, 7.0), 2.2, 'f4d7ae')
    # Recessed walnut border frame shadow
    walnut((0, 0, 1.5), (158.0, 96.0, 3.0), 1.2, '946642')

    # 3x5 grid of turned wooden dowel pegs with subtle shadow collars
    for r in range(3):
        for c in range(5):
            px, py = -54.0 + c * 27.0, -24.0 + r * 24.0
            tube([(px, py, 5.5), (px, py, 13.5)], 2.2, 'b98552', 'Birch', 10)
            hoop((px, py, 7.2), 2.5, '7c5434', 'Walnut', 0.45, 12, 5, axis='z')

    # Cantilevered birch display shelf holding 3 helically-wound yarn balls
    birch((-28.0, 10.0, 14.5), (76.0, 5.4, 19.0), 1.5)
    for bx, br, col in [(-47.0, 8.2, 'd26b54'), (-26.0, 7.4, '4d988c'), (-6.0, 7.8, '9470b8')]:
        def yarn_ball(u, v):
            phi = pi * v
            theta = tau * u
            ridge = 0.35 * sin(theta * 6 + phi * 12) + 0.22 * cos(theta * 9 - phi * 7)
            rr = br + ridge
            p = (bx + rr * sin(phi) * cos(theta), 12.8 + br + rr * cos(phi), 15.0 + rr * sin(phi) * sin(theta))
            return p, 0.82 + 0.18 * (0.5 + 0.5 * sin(theta * 6 + phi * 12))
        grid(20, 14, yarn_ball, col, 'Weave', br * tau, br * pi)

    # Hanging birch-and-brass feather teaser wand with sculpted multi-layered feathers
    tube([(34.0, 32.0, 10.5), (48.0, -24.0, 11.5)], 1.45, 'e5bf8c', 'Birch', 8)
    tube([(34.0, 32.0, 10.5), (36.5, 22.0, 10.7)], 1.8, 'dbb262', 'Brass', 8)
    # 3 sculpted feather plumes hanging off wand tip
    for idx, (ang, fcol) in enumerate([(-0.35, 'c95b7e'), (0.05, 'e3a94e'), (0.38, 'd46c54')]):
        base = Vector((48.0, -24.0, 11.5))
        dir_v = Vector((sin(ang), -cos(ang), 0.08 * (idx - 1))).normalized()
        side_v = Vector((cos(ang), sin(ang), 0.0))
        def feather(u, v):
            t = 2 * u - 1
            fw = 5.6 * sin(pi * (0.1 + 0.9 * v)) ** 0.72
            p = base + dir_v * (v * 22.0) + side_v * (t * fw) + Vector((0, 0, 1.5 * sin(v * pi)))
            return p, 0.85 + 0.15 * (1.0 - abs(t))
        grid(4, 7, feather, fcol, 'Linen', 12, 22)

    emit('Pegboard')


build_pegboard()


def build_bunting(name, span_w, count):
    """Draped catenary braided jute twine garland with softly curved woven linen pennants."""
    cols = ['d26b54', 'dfa94f', '4d988c', '8d6fb3', 'c8687f', 'f0e1c6']
    sag = 19.0
    cord = []
    for i in range(49):
        u = i / 48.0
        cord.append(((u - 0.5) * span_w, -sin(u * pi) * sag, 0.0))
    tube(cord, 0.85, 'c9a271', 'Weave', 6)

    for i in range(count):
        u = (i + 0.5) / count
        fx = (u - 0.5) * span_w
        fy = -sin(u * pi) * sag
        col = cols[i % len(cols)]
        def pennant(pu, pv):
            half_w = 13.0 * (1.0 - pv * 0.94)
            px = fx + (pu - 0.5) * 2.0 * half_w
            py = fy - pv * 24.0
            pz = 1.6 * sin(pv * pi) + 0.8 * sin(pu * pi + i)
            return (px, py, pz), 0.86 + 0.14 * (1.0 - pv * 0.7)
        grid(6, 5, pennant, col, 'Linen', 26, 24)
    emit(name)


build_bunting('BuntingSmall', 980.0, 14)
build_bunting('BuntingLarge', 1480.0, 20)


def build_pet_gate():
    """Turned-spindle Scandinavian cream-enamel wooden pet safety gate (origin at hinge pivot, extends +Z)."""
    def enamel(p, size, r=0.8, dye='f4ead8'):
        cushion(p, size, r, dye, finish='Enamel')

    # Vertical hinge stile (z=0) and latch stile (z=78)
    enamel((0, 31.0, 0.0), (7.2, 62.0, 6.2), 1.0)
    enamel((0, 31.0, 78.0), (7.2, 62.0, 6.2), 1.0)
    # Top & bottom mortised rails
    enamel((0, 57.5, 39.0), (5.6, 6.8, 78.0), 1.0)
    enamel((0, 9.5, 39.0), (5.6, 6.8, 78.0), 1.0)
    # 5 turned tapered spindles
    for b in range(5):
        sz = 13.5 + b * 12.8
        lathe((0, 12.5, sz), [
            (0, 2.0), (3.0, 1.5), (10.0, 1.9), (21.0, 2.2),
            (32.0, 1.9), (39.0, 1.5), (42.0, 2.0),
        ], 'f4ead8', 'Enamel', 14)
    # Brushed brass hinges at z=-3 and brass sliding latch at z=81
    for hy in (14.0, 50.0):
        cushion((0, hy, -3.2), (3.4, 8.0, 2.6), 0.5, 'dbb262', finish='Brass')
    cushion((0, 56.0, 81.5), (3.8, 4.4, 6.0), 0.6, 'dbb262', finish='Brass')
    emit('PetGate')


build_pet_gate()


def build_cat_grass_pot(name, pot_dye):
    """Fluted matte stoneware ceramic pot with potting soil & arching multi-blade cat-grass."""
    lathe((0, 0, 0), [
        (0.0, 8.8), (1.2, 9.5), (5.0, 10.8), (10.0, 12.2),
        (14.0, 13.0), (15.5, 13.8), (16.5, 13.5), (16.5, 11.8), (14.0, 11.4),
    ], pot_dye, 'Glaze', 56, flutes=20, amount=0.35)
    # Dark rich potting soil disc
    lathe((0, 14.0, 0), [(0, 11.4), (0.8, 10.0), (1.1, 0)], '4f3524', 'Weave', 18)

    # 16 arching tapered cat-grass blades radiating naturally
    for i in range(16):
        ang = i * 2.39996
        rad_v = Vector((cos(ang), 0.0, sin(ang)))
        tan_v = Vector((-sin(ang), 0.0, cos(ang)))
        ring_r = 2.0 + 6.5 * ((i % 5) / 4.0)
        h_blade = 20.0 + 11.0 * ((i * 7) % 5) / 4.0
        lean = 8.0 + 9.0 * ((i * 3) % 4) / 3.0
        col = ['4f8442', '649b4e', '3d7039', '78ab58'][i % 4]

        def blade(u, v):
            t = 2 * u - 1
            bw = 2.4 * (1.0 - 0.85 * v ** 1.3)
            bend = lean * (v ** 1.65)
            p = (
                rad_v * (ring_r + bend)
                + tan_v * (t * bw)
                + Vector((0.0, 14.5 + h_blade * v - 3.5 * (v ** 2.4) + abs(t) * bw * 0.25, 0.0))
            )
            return p, (0.62 + 0.42 * v) * (1.15 if abs(t) < 0.05 else 0.92)

        grid(4, 7, blade, col, 'Foliage', 6, h_blade)
    emit(name)


build_cat_grass_pot('CatGrassCoral', 'd06e56')
build_cat_grass_pot('CatGrassMint', '589d8f')


def build_hall_palm():
    """Tall potted parlor palm in a fluted cream stoneware pot on a mid-century birch cross-stand."""
    # Mid-century birch cross-stand raising the pot 14 cm off the oak floor
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg((sx * 19.5, 0.0, sz * 19.5), (sx * 18.0, 32.0, sz * 18.0), 2.4, 2.2)
    birch((0, 14.5, 0), (38.0, 3.6, 3.8), 0.9)
    birch((0, 14.5, 0), (3.8, 3.6, 38.0), 0.9)

    # Fluted matte ivory stoneware planter
    lathe((0, 16.0, 0), [
        (0.0, 14.0), (2.0, 15.6), (10.0, 17.5), (20.0, 18.5),
        (26.0, 18.8), (28.0, 19.4), (29.0, 18.0), (26.0, 17.2),
    ], 'efe4d0', 'Glaze', 64, flutes=24, amount=0.42)
    lathe((0, 42.5, 0), [(0, 17.0), (1.0, 15.0), (1.2, 0)], '4d3423', 'Weave', 20)

    # 22 arching lush botanical palm fronds
    for i in range(22):
        angle = i * 2.39996
        rad = Vector((cos(angle), 0, sin(angle)))
        tang = Vector((-sin(angle), 0, cos(angle)))
        up = Vector((0, 1, 0))
        stem = Vector((0, 43.0, 0))
        length = 28.0 + 12.0 * ((i % 4) / 3.0)
        start = stem + length * (rad * (0.20 + 0.22 * sin(i * 4) ** 2) + up * (0.48 + 0.85 * (i / 22.0)))
        tube([stem, (start + stem) * 0.5 - rad * 1.2, start], length * 0.025, '547339', 'Foliage', 5)

        def leaf(u, v):
            t = 2 * u - 1
            width = sin(pi * v) ** 0.68 * (1 + 0.18 * sin(v * 5))
            curve = 0.48 * sin(v * pi) - v * (0.52 - (i / 22.0) * 0.72) + abs(t) * width * 0.14
            pt = start + length * (rad * v + tang * (t * width * 0.35) + up * curve)
            return pt, (0.68 + 0.30 * v + 0.18 * abs(t)) if abs(t) > 0.01 else 1.32

        grid(6, 9, leaf, ['4a7036', '385f39', '749042', '466d3c'][i % 4], 'Foliage', 18, length)
    emit('HallPalm')


build_hall_palm()


def build_wall_sconce():
    """Brushed brass architectural wall sconce with warm frosted pleated linen shade."""
    # Circular brass wall backplate (at z=0, faces +Z)
    def disc(u, v):
        a = tau * u
        r = 6.5 * v
        return (r * cos(a), r * sin(a), 1.6 * (1.0 - 0.3 * v * v)), 0.92 + 0.08 * (1.0 - v)
    grid(20, 4, disc, 'dbb262', 'Brass', 14, 14)
    # Curved brass gooseneck arm
    tube([(0, 0, 1.4), (0, -2.5, 8.5), (0, 2.5, 11.5), (0, 7.0, 11.5)], 1.05, 'd8af60', 'Brass', 10)
    # Pleated warm frosted linen shade
    lathe((0, 5.5, 11.5), [(0, 9.2), (1.0, 9.2), (14.5, 6.4), (15.5, 6.4)], 'ffe6b8', 'Shade', 48, flutes=24, amount=0.35)
    hoop((0, 6.0, 11.5), 9.4, 'c99c4e', 'Brass', 0.38, 28)
    hoop((0, 20.5, 11.5), 6.6, 'c99c4e', 'Brass', 0.38, 24)
    emit('WallSconce')


build_wall_sconce()

out_path = out_models / 'interior.glb'
bpy.ops.export_scene.gltf(
    filepath=str(out_path),
    export_format='GLB',
    export_vertex_color='ACTIVE',
    export_all_vertex_colors=True,
    export_yup=True,
    export_cameras=False,
    export_lights=False,
)
print(f'Exported {out_path} ({out_path.stat().st_size:,} bytes)')

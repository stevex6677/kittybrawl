"""Run /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python scripts/blender/bedroom.py.
Builds the photorealistic bedroom furniture & trim GLB (in cm, Y up, +Z South)
and generates the woven wool bedroom rug albedo derivative from Poly Haven CC0 wool scans.
"""
import bpy
import bmesh
import numpy as np
from math import sin, cos, pi, exp, tau, sqrt, atan2
from mathutils import Vector, Euler, Matrix
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
repo = Path(__file__).resolve().parents[2]
out_models = repo / 'public/models/bedroom'
out_models.mkdir(parents=True, exist_ok=True)
out_tex = repo / 'public/textures/bedroom'
out_tex.mkdir(parents=True, exist_ok=True)


def build_bedroom_rug_texture():
    """Derive a warm cream, dusty-terracotta & sage woven wool rug albedo from Poly Haven wool_boucle."""
    src_path = repo / 'public/textures/living-room/wool-color.webp'
    src = bpy.data.images.load(str(src_path))
    sw, sh = src.size
    px = np.array(src.pixels[:], dtype=np.float32).reshape((sh, sw, 4))
    # Extract an interior tile clear of the living-room border and make it seamlessly tileable
    tile = px[220:sh - 220, 260:sw - 260, :3].copy()
    th, tw, _ = tile.shape
    # Cross-fade edges for seamless tiling across our 1808x1332 bedroom rug
    blend = 96
    for b in range(blend):
        a = b / blend
        tile[b] = tile[b] * a + tile[th - blend + b] * (1 - a)
        tile[:, b] = tile[:, b] * a + tile[:, tw - blend + b] * (1 - a)
    tile_h = th - blend
    tile_w = tw - blend
    core = tile[:tile_h, :tile_w]
    lum = (0.299 * core[:, :, 0] + 0.587 * core[:, :, 1] + 0.114 * core[:, :, 2])
    lum_norm = lum / max(1e-4, float(lum.mean()))

    W, H = 1808, 1332
    yy = np.arange(H) % tile_h
    xx = np.arange(W) % tile_w
    grain = lum_norm[np.ix_(yy, xx)]
    # Add fine boucle yarn micro-variation along warp & weft
    u_px = np.arange(W, dtype=np.float32)[None, :]
    v_px = np.arange(H, dtype=np.float32)[:, None]
    weft = 1.0 + 0.022 * np.sin(v_px * 1.45) * np.cos(u_px * 0.35)

    # Base warm ivory-oatmeal wool dye (sRGB)
    cream = np.array([0.925, 0.872, 0.792], dtype=np.float32)
    oat = np.array([0.858, 0.792, 0.704], dtype=np.float32)
    rose = np.array([0.742, 0.438, 0.386], dtype=np.float32)
    rose_deep = np.array([0.612, 0.335, 0.292], dtype=np.float32)
    sage = np.array([0.445, 0.576, 0.508], dtype=np.float32)
    walnut_bind = np.array([0.486, 0.352, 0.278], dtype=np.float32)

    img_rgb = np.empty((H, W, 3), dtype=np.float32)
    img_rgb[:] = cream

    # Subtle woven diamond trellis pattern inside the central field
    dx = np.minimum(u_px, W - 1 - u_px)
    dy = np.minimum(v_px, H - 1 - v_px)
    edge = np.minimum(dx, dy)

    pitch = 112.0
    d1 = np.abs(((u_px + v_px) % pitch) - pitch * 0.5)
    d2 = np.abs(((u_px - v_px) % pitch) - pitch * 0.5)
    trellis = np.maximum(
        np.clip(1.0 - d1 / 4.2, 0.0, 1.0),
        np.clip(1.0 - d2 / 4.2, 0.0, 1.0),
    )
    # Dashed wool stitch modulation along the diamond lines
    stitch = 0.55 + 0.45 * np.sin((u_px + v_px) * 0.45) * np.sin((u_px - v_px) * 0.45)
    field_mask = (edge >= 104.0).astype(np.float32)
    trellis_amt = trellis * stitch * field_mask * 0.52
    img_rgb = img_rgb * (1.0 - trellis_amt[:, :, None]) + oat * trellis_amt[:, :, None]

    # Small dusty-rose & sage woven flower/knot accents at diamond intersections in field
    ix = np.abs(((u_px + v_px) % pitch) - pitch * 0.5)
    iy = np.abs(((u_px - v_px) % pitch) - pitch * 0.5)
    knot = ((ix < 5.5) & (iy < 5.5) & (edge >= 118.0)).astype(np.float32) * 0.36
    img_rgb = img_rgb * (1.0 - knot[:, :, None]) + rose * knot[:, :, None]

    # Multi-band woven kilim border:
    # 1) Outer overlocked wool binding (0..14 px)
    m_bind = (edge < 14.0)
    img_rgb[m_bind] = walnut_bind

    # 2) Outer cream guard stripe (14..26 px) with subtle brown hairline at 15..17
    m_hair1 = (edge >= 15.0) & (edge < 18.0)
    img_rgb[m_hair1] = walnut_bind * 1.12

    # 3) Wide dusty-terracotta/rose woven band (26..62 px) with diagonal cream & sage twill motifs
    m_rose = (edge >= 26.0) & (edge < 62.0)
    diag = ((u_px * 0.55 + v_px * 0.55) % 22.0)
    chevron = ((diag > 7.0) & (diag < 14.5) & (edge >= 33.0) & (edge < 55.0))
    img_rgb[m_rose] = rose
    m_rose_trim = ((edge >= 26.0) & (edge < 30.0)) | ((edge >= 58.0) & (edge < 62.0))
    img_rgb[m_rose_trim] = rose_deep
    img_rgb[m_rose & chevron] = cream * 0.96

    # 4) Cream spacer (62..74 px)
    # 5) Sage woven secondary border (74..90 px) with cream bead dots
    m_sage = (edge >= 74.0) & (edge < 90.0)
    img_rgb[m_sage] = sage
    beads = (((u_px // 14 + v_px // 14) % 2 == 0) & (edge >= 79.0) & (edge < 85.0))
    img_rgb[m_sage & beads] = cream * 0.94

    # 6) Inner hairline guard (98..102 px)
    m_inner = (edge >= 98.0) & (edge < 102.0)
    img_rgb[m_inner] = walnut_bind * 1.22

    # Multiply by real scanned wool boucle luminance + weft micro-relief
    shaded = np.clip(img_rgb * (grain * weft)[:, :, None] * 1.01, 0.0, 1.0)
    out_rgba = np.ones((H, W, 4), dtype=np.float32)
    out_rgba[:, :, :3] = shaded

    out_img = bpy.data.images.new('BedroomRug', width=W, height=H, alpha=False)
    out_img.colorspace_settings.name = 'sRGB'
    out_img.pixels.foreach_set(out_rgba.ravel())
    scene = bpy.context.scene
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.quality = 88
    out_file = out_tex / 'rug-color.webp'
    out_img.save_render(filepath=str(out_file), scene=scene)
    bpy.data.images.remove(out_img)
    bpy.data.images.remove(src)


# Note: save_render applies view_transform unless set to Standard!
bpy.context.scene.view_settings.view_transform = 'Standard'
bpy.context.scene.view_settings.look = 'None'
build_bedroom_rug_texture()

# -----------------------------------------------------------------------------
# Furniture & Architectural Trim Mesh Builder (cm, Y-up, +Z South)
# -----------------------------------------------------------------------------

finishes = {}
for name, roughness in [
    ('Linen', 0.96),
    ('Walnut', 0.50),
    ('Oak', 0.52),
    ('Pile', 0.95),
    ('Weave', 0.84),
    ('Glaze', 0.25),
    ('Foliage', 0.60),
    ('Brass', 0.30),
    ('Shade', 0.86),
    ('Enamel', 0.40),
    ('Voile', 0.96),
    ('Mirror', 0.05),
]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (1, 1, 1, 1)
    mat.roughness = roughness
    finishes[name] = mat

verts, faces, colors, uvs, slots, face_hints = [], [], [], [], [], []


def rgb(hexcode):
    return tuple((int(hexcode[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))


def grid(nx, ny, point, color, finish='Linen', width=1.0, height=1.0, outward=None, sheet=False):
    """point(u,v) returns ((x, y, z), ao) in Three.js cm coords (Y up, +Z front).
    When sheet=True (+u right, +v south/down), parametric winding points outward everywhere.
    """
    start = len(verts)
    dye = rgb(color)
    slot = list(finishes).index(finish)
    hint_b = 'SHEET' if sheet else None
    if outward is not None and not sheet:
        ox, oy, oz = outward
        hint_b = Vector((ox, -oz, oy))
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            (x, y, z), ao = point(u, v)
            verts.append((x, -z, y))
            colors.append((*[min(1.0, max(0.0, c * ao)) for c in dye], 1.0))
            uvs.append((u * width / 120.0, v * height / 90.0))
            if i and j:
                k = start + j * (nx + 1) + i
                if sheet:
                    faces.append((k - nx - 2, k - 1, k, k - nx - 1))
                else:
                    faces.append((k - nx - 2, k - nx - 1, k, k - 1))
                slots.append(slot)
                face_hints.append(hint_b)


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
    bm.faces.ensure_lookup_table()
    hint_layer = bm.faces.layers.int.new('hint_idx')
    for idx, f in enumerate(bm.faces):
        f[hint_layer] = idx
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.001)
    non_sheet = [f for f in bm.faces if face_hints[f[hint_layer]] != 'SHEET']
    if non_sheet:
        bmesh.ops.recalc_face_normals(bm, faces=non_sheet)
    for f in bm.faces:
        h = face_hints[f[hint_layer]]
        if h is not None and h != 'SHEET' and f.normal.dot(h) < 0:
            f.normal_flip()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for a in (verts, faces, colors, uvs, slots, face_hints):
        a.clear()


def tube(points, radius, color, finish='Linen', sides=6):
    path = list(map(Vector, points))
    frames = []
    normal = Vector((0, 1, 0))
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        if t.length < 1e-6:
            t = Vector((0, 1, 0))
        if abs(t.dot(normal)) > 0.99:
            normal = Vector((1, 0, 0)) if abs(t.x) < 0.8 else Vector((0, 0, 1))
        side = t.cross(normal).normalized()
        normal = side.cross(t)
        frames.append((normal, side))

    def sample(u, v):
        i = round(v * (len(path) - 1))
        a, b = frames[i]
        return path[i] + radius * (a * cos(tau * u) + b * sin(tau * u)), 1.0

    length = sum((path[k + 1] - path[k]).length for k in range(len(path) - 1))
    grid(sides, len(path) - 1, sample, color, finish, radius * tau, max(1.0, length))


def cushion(center, size, radius, color, bulge=0.0, tilt=(0, 0, 0), finish='Linen', tuft=False, tuft_pts=None):
    """Six welded beveled panels with rolled upholstery seams, edge creases, and optional tufts."""
    half = Vector(size) * 0.5
    radius = min(radius, min(half.x, half.y, half.z) * 0.92)
    rot = Euler(tilt).to_matrix()
    for axis in range(3):
        a, b = (axis + 1) % 3, (axis + 2) % 3
        for sign in (-1, 1):
            def panel(u, v):
                s, t = -cos(pi * u), -cos(pi * v)
                p = Vector((0, 0, 0))
                p[axis], p[a], p[b] = sign * half[axis], s * half[a], t * half[b]
                q = Vector(max(-h + radius, min(h - radius, x)) for h, x in zip(half, p))
                diff = p - q
                pos = q + (diff.normalized() * radius if diff.length > 1e-6 else Vector((0, 0, 0)))
                loft = (1 - s * s) * (1 - t * t)
                fold = (sin(s * 24 + t * 3) + sin(t * 21 + s * 5)) * exp(-loft * 6)
                depth = 0.0
                if tuft and ((axis == 2 and sign > 0) or (tuft_pts is not None and axis == 1 and sign > 0)):
                    pts = tuft_pts if tuft_pts is not None else [(-0.46, -0.05), (0.0, -0.05), (0.46, -0.05)]
                    depth = sum(exp(-((s - px) ** 2 * 58 + (t - py) ** 2 * 42)) for px, py in pts)
                pos[axis] += sign * (bulge * (loft ** 0.55) * (1 + fold * 0.38) - depth * 2.2)
                crease = 0.0
                if bulge and axis == (2 if size[1] > size[2] else 1):
                    wave = s * 32 + 2.0 * sin(s * 13) + t * 4 + center[0] * 0.35
                    crease = exp(-loft * 5) * (0.46 + 0.44 * cos(t * 8 + s * 6)) * max(0.0, cos(wave)) ** 3
                    pos[axis] -= sign * bulge * 0.52 * crease
                shade = (1 - 0.17 * crease) * (1 - 0.36 * depth) * (0.80 + 0.20 * (loft ** 0.3) if bulge else 1.0)
                return rot @ pos + Vector(center), shade

            n = 4 if finish in ('Walnut', 'Oak', 'Enamel', 'Mirror') else 7
            if bulge:
                n = 20 if max(size[a], size[b]) > 85 else 12
            if tuft:
                n = max(n, 22)
            grid(n, n, panel, color, finish, size[a], size[b])
            if finish in ('Walnut', 'Oak'):
                for j in range(n + 1):
                    for i in range(n + 1):
                        su = (1 - cos(pi * i / n)) * half[a]
                        tv = (1 - cos(pi * j / n)) * half[b]
                        if half[b] > half[a]:
                            su, tv = tv, su
                        uvs[-(n + 1) ** 2 + j * (n + 1) + i] = (su / 120.0, tv / 90.0)


def timber(center, size, r=1.0, dye='ffb478', tilt=(0, 0, 0)):
    cushion(center, size, r, dye, tilt=tilt, finish='Walnut')


def oak_board(center, size, r=0.9, dye='ffd4a3', tilt=(0, 0, 0)):
    cushion(center, size, r, dye, tilt=tilt, finish='Oak')


def enamel(center, size, r=0.6, dye='f8eedc', tilt=(0, 0, 0)):
    cushion(center, size, r, dye, tilt=tilt, finish='Enamel')


def welt(cx, cy, cz, w, d, rad, color, r_tube=0.58, finish='Linen'):
    pts = []
    rad = min(rad, min(w, d) * 0.45)
    for k in range(4):
        for i in range(6):
            angle = pi / 2 * (k + i / 5)
            pts.append((
                cx + (1 if k in (0, 3) else -1) * (w / 2 - rad) + rad * cos(angle),
                cy,
                cz + (1 if k < 2 else -1) * (d / 2 - rad) + rad * sin(angle),
            ))
    tube(pts + [pts[0]], r_tube, color, finish)


def lathe(origin, profile, dye, finish, n=32, flutes=0, amount=0.0):
    ox, oy, oz = origin

    def surface(u, v):
        idx = min(len(profile) - 1, max(0, round(v * (len(profile) - 1))))
        h, r = profile[idx]
        rib = cos(flutes * tau * u) if flutes else 0.0
        rr = max(0.0, r + amount * rib)
        p = Vector((ox + rr * cos(tau * u), oy + h, oz + rr * sin(tau * u)))
        return p, 0.88 + 0.12 * rib

    max_r = max(r for _, r in profile)
    h_span = abs(profile[-1][0] - profile[0][0])
    grid(n, len(profile) - 1, surface, dye, finish, max(4.0, max_r * tau), max(4.0, h_span))


def hoop(center, r, tint, finish='Brass', radius=0.45, sides=6):
    x, y, z = center
    tube([(x + r * cos(tau * i / 36), y, z + r * sin(tau * i / 36)) for i in range(37)], radius, tint, finish, sides)


def tapered_leg(x, y0, z, h, r_bot, r_top, tilt_x=0.0, tilt_z=0.0, ferrule=2.4):
    """Turned mid-century walnut leg with brushed-brass ferrule tip."""
    p0 = Vector((x + tilt_x, y0, z + tilt_z))
    p_fer = p0.lerp(Vector((x, y0 + h, z)), min(0.35, ferrule / max(1.0, h)))
    p1 = Vector((x, y0 + h, z))

    def leg_surf(u, v):
        ang = tau * u
        if v <= 0.22:
            t = v / 0.22
            c = p0.lerp(p_fer, t)
            rr = r_bot * (0.86 + 0.14 * t)
        else:
            t = (v - 0.22) / 0.78
            c = p_fer.lerp(p1, t)
            rr = r_bot + (r_top - r_bot) * t
        return (c.x + rr * cos(ang), c.y, c.z + rr * sin(ang)), 0.86 + 0.14 * cos(ang)

    # Brass ferrule at bottom + walnut shaft above
    def fer_surf(u, v):
        ang = tau * u
        c = p0.lerp(p_fer, v)
        rr = (r_bot * 0.85 if v < 0.08 else r_bot * (0.88 + 0.13 * v))
        return (c.x + rr * cos(ang), c.y, c.z + rr * sin(ang)), 0.9 + 0.1 * cos(ang)

    def wood_surf(u, v):
        ang = tau * u
        c = p_fer.lerp(p1, v)
        rr = r_bot + (r_top - r_bot) * v
        return (c.x + rr * cos(ang), c.y, c.z + rr * sin(ang)), 0.84 + 0.16 * v

    grid(14, 3, fer_surf, 'd8ad64', 'Brass', r_bot * tau, ferrule)
    grid(14, 5, wood_surf, 'ea9f68', 'Walnut', r_top * tau, max(2.0, h - ferrule))


def euro_pillow(center, hw, hh, hd, tilt_tuple, dye, pipe_dye):
    rot = Euler(tilt_tuple).to_matrix()

    def face(u, v, sign):
        s, t = u * 2 - 1, v * 2 - 1
        fill = max(0.0, (1 - s * s) * (1 - t * t)) ** 0.52
        wrinkle = (sin(s * 24 + t * 4) + sin(t * 18 + s * 3)) * exp(-4.8 * fill)
        pinch = 1.0 + 0.08 * (t * t)
        q = 1.0 + 0.09 * (s * s)
        p = Vector((s * hw * pinch, t * hh * q, sign * fill * (hd + wrinkle * 2.2)))
        return rot @ p + Vector(center), 0.74 + 0.26 * fill + 0.07 * wrinkle

    for sign in (-1, 1):
        grid(20, 18, lambda u, v, sg=sign: face(u, v, sg), dye, 'Linen', hw * 2, hh * 2,
             outward=tuple(rot @ Vector((0, 0, sign))))
    for edge_i in (0, 1):
        for along in (False, True):
            pts = [face(t / 14, edge_i, 1)[0] if along else face(edge_i, t / 14, 1)[0] for t in range(15)]
            tube(pts, 0.52, pipe_dye, 'Linen', 5)


def cane_panel_relief(cx, cy, cz, w, h, normal_axis='z', dye_bg='b88a56', dye_cane='e0b67c'):
    """Recessed woven rattan/cane panel with raised cane strip lattice."""
    if normal_axis == 'z':
        cushion((cx, cy, cz), (w, h, 1.4), 0.3, dye_bg, finish='Weave')
        nx_bars = max(3, round(w / 7.5))
        ny_bars = max(3, round(h / 8.5))
        for i in range(1, nx_bars):
            bx = cx - w / 2 + i * (w / nx_bars)
            tube([(bx, cy - h / 2 + 1, cz + 0.85), (bx, cy + h / 2 - 1, cz + 0.85)], 0.36, dye_cane, 'Weave', 4)
            tube([(bx, cy - h / 2 + 1, cz - 0.85), (bx, cy + h / 2 - 1, cz - 0.85)], 0.36, dye_cane, 'Weave', 4)
        for j in range(1, ny_bars):
            by = cy - h / 2 + j * (h / ny_bars)
            tube([(cx - w / 2 + 1, by, cz + 0.92), (cx + w / 2 - 1, by, cz + 0.92)], 0.36, dye_cane, 'Weave', 4)
            tube([(cx - w / 2 + 1, by, cz - 0.92), (cx + w / 2 - 1, by, cz - 0.92)], 0.36, dye_cane, 'Weave', 4)


# -----------------------------------------------------------------------------
# 1. Hero King-Size Bed + Channel-Tufted Walnut Headboard (Small & Large)
# -----------------------------------------------------------------------------

def build_bed(name, w, d, head_d):
    top = 46.0
    hz = -d / 2 - head_d / 2 + 1.0  # Center Z of headboard

    # A. Headboard: Walnut outer architectural arch, turned corner posts + brass finials
    post_x = w / 2 + 2.5
    for side in (-1, 1):
        px = side * post_x
        lathe((px, 0, hz), [(0, 4.2), (14, 5.2), (98, 5.2), (108, 4.6), (112, 3.0), (115, 3.6), (117, 0)],
              'e39a64', 'Walnut', 18)
        lathe((px, 116.5, hz), [(0, 2.2), (1.8, 4.6), (4.6, 5.2), (7.2, 4.2), (8.6, 0)],
              'dcb067', 'Brass', 20)

    # Walnut headboard backing, lower rail, and gently crowned top rail
    timber((0, 62, hz - 3.5), (w + 4, 96, head_d * 0.48), 1.8, 'd88d58')
    timber((0, 22, hz), (w + 4, 14, head_d * 0.72), 1.4, 'cb814e')

    def arch_rail(u, v):
        x = (u - 0.5) * (w + 4)
        crown = 6.5 * (1 - ((u - 0.5) * 2) ** 2)
        ang = tau * v
        ry, rz = 4.8, head_d * 0.36
        y = 109.5 + crown + ry * sin(ang)
        z = hz - 0.5 + rz * cos(ang)
        return (x, y, z), 0.84 + 0.16 * sin(ang)

    grid(32, 12, arch_rail, 'f0a770', 'Walnut', w, 24)

    # Upholstered vertical channel-tufted oatmeal-linen backrest panels
    n_channels = 8 if w < 400 else 10
    span_w = w - 14
    ch_w = span_w / n_channels
    for i in range(n_channels):
        cx = -span_w / 2 + ch_w * (i + 0.5)
        arch_h = 68.0 + 5.2 * (1 - ((cx / (span_w / 2)) ** 2))
        cushion((cx, 35 + arch_h / 2, hz + head_d * 0.16), (ch_w - 0.9, arch_h, head_d * 0.44),
                4.2, 'f0e2cd', bulge=2.1, finish='Linen')
    # Perimeter welted piping around upholstered headboard inset
    tube([
        (-span_w / 2 - 0.6, 36, hz + head_d * 0.36),
        (-span_w / 2 - 0.6, 103, hz + head_d * 0.36),
        (0, 108.5, hz + head_d * 0.36),
        (span_w / 2 + 0.6, 103, hz + head_d * 0.36),
        (span_w / 2 + 0.6, 36, hz + head_d * 0.36),
    ], 0.72, 'd5bea1', 'Linen', 6)

    # B. Solid Walnut Platform Frame & Splayed Tapered Legs
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(sx * (w / 2 - 14), 0, sz * (d / 2 - 14), 14.5, 2.5, 4.4, sx * 2.2, sz * 1.8, 2.6)
        tapered_leg(sx * (w / 2 - 14), 0, 0, 14.5, 2.4, 4.0, sx * 1.2, 0.0, 2.4)

    # Side & end walnut bed rails (Y = 13.5..26) + low beveled footboard accent (Y = 13.5..29)
    for sx in (-1, 1):
        timber((sx * (w / 2 - 3.5), 19.8, 0), (7.0, 12.5, d - 4), 1.4, 'ea9e67')
    timber((0, 19.8, -d / 2 + 4), (w - 6, 12.5, 8.0), 1.3, 'd98f5a')
    timber((0, 18.8, d / 2 - 4.4), (w + 1.2, 11.6, 6.8), 1.5, 'f0a66f')
    # Subtle brass inlay trim bar along footboard face
    tube([(-w * 0.36, 19.2, d / 2 - 0.8), (w * 0.36, 19.2, d / 2 - 0.8)], 0.52, 'dbb066', 'Brass', 6)

    # C. Tailored Quilted Ivory-Linen Mattress (Y = 23..42.8, recessed cleanly inside duvet skirt)
    cushion((0, 32.8, -1.0), (w - 12, 19.6, d - 12), 4.2, 'faf2e4', bulge=0.35, finish='Linen')
    welt(0, 42.6, -1.0, w - 11.5, d - 11.5, 5.5, 'e3d3bc', 0.52)

    # D. Propped Upright Euro Shams & Lumbar Bolster Against Headboard
    # (Tucked at z = -d/2 + 16..31 so the interactive throwable pillows at z = -58/-72 stay 100% clear!)
    n_euros = 3 if w < 400 else 4
    euro_span = w - 64
    for i in range(n_euros):
        ex = -euro_span / 2 + (euro_span / max(1, n_euros - 1)) * i if n_euros > 1 else 0
        is_sage = (i % 2 == 1)
        euro_pillow(
            (ex, 57.5, -d / 2 + 17.5),
            36 if n_euros == 3 else 33,
            21.5,
            9.5,
            (-0.28, (0.5 - i / max(1, n_euros - 1)) * 0.14, 0.03 * sin(i * 3 + 1)),
            '88a897' if is_sage else 'f6ecdc',
            '6d8d7d' if is_sage else 'dfd0b9',
        )

    # Central decorative terracotta-rose cylindrical bolster cushion nestled at base of Euro shams
    def bolster(u, v):
        ang = tau * v
        x = (u - 0.5) * 96.0
        pinch = 1.0 - 0.16 * exp(-((abs(u - 0.5) - 0.5) * 12) ** 2)
        fold = 0.35 * sin(u * 38 + cos(ang) * 3)
        r = (8.2 + fold) * pinch
        return (x, 51.8 + r * sin(ang), -d / 2 + 31.0 + r * cos(ang)), 0.78 + 0.22 * sin(ang)

    grid(28, 18, bolster, 'cf7f70', 'Linen', 96, 52)
    for sx in (-1, 1):
        lathe((sx * 48.0, 51.8, -d / 2 + 31.0), [(0, 0.1), (0.1, 6.8)], 'b8685a', 'Linen', 18)
        hoop((sx * 44.0, 51.8, -d / 2 + 31.0), 7.9, 'f3e5d0', 'Linen', 0.48)

    # E. Organically Draped & Box-Quilted Washed-Linen Blush-Terracotta Duvet (walkable top at Y = 46.0!)
    z_duvet_n = -d / 2 + 46.0
    z_duvet_s = d / 2 - 0.5
    half_top_w = w / 2 - 3.0
    drape_drop = 21.5

    def duvet_sheet(u, v):
        s = u * 2 - 1  # -1..1
        abs_s = abs(s)
        if abs_s <= 0.76:
            tx = s / 0.76
            x = tx * half_top_w
            side_drop = 0.0
        else:
            over = (abs_s - 0.76) / 0.24
            sgn = 1 if s >= 0 else -1
            pleat = (1.2 + 1.1 * sin(v * 28 + sgn * 1.4) + 0.6 * cos(v * 45)) * (0.25 + 0.75 * over)
            x = sgn * (half_top_w + 2.8 * sin(min(1.0, over * 1.8) * pi * 0.5) + pleat * 0.65)
            side_drop = drape_drop * (over ** 1.26)

        if v <= 0.86:
            tv = v / 0.86
            z = z_duvet_n + tv * (z_duvet_s - z_duvet_n)
            foot_drop = 0.0
        else:
            over_z = (v - 0.86) / 0.14
            pleat_z = (1.1 + 1.0 * sin(u * 32) + 0.55 * cos(u * 50)) * over_z
            z = z_duvet_s + 2.6 * sin(min(1.0, over_z * 1.8) * pi * 0.5) + pleat_z * 0.6
            foot_drop = (drape_drop * 0.88) * (over_z ** 1.26)

        drop = max(side_drop, foot_drop)
        # Soft down-filled box-quilt channels + organic washed-linen creases across the duvet top
        qx = abs(sin((s / 0.76) * 2.5 * pi)) ** 0.55 if abs_s <= 0.76 else 0.5
        qz = abs(sin((min(v, 0.86) / 0.86) * 2.0 * pi)) ** 0.55
        quilt_puff = 0.52 * qx * qz
        seam_crease = (1.0 - qx * qz)
        wrinkle = 0.18 * sin(u * 33 + v * 13 + 0.6 * sin(u * 11)) + 0.12 * cos(u * 21 - v * 27)
        top_flat = max(0.0, 1.0 - drop / 4.5)
        y = top - 0.45 + (quilt_puff + wrinkle) * top_flat - drop
        ao = (0.98 - 0.11 * seam_crease * top_flat + 0.05 * wrinkle) * (1.0 - 0.17 * min(1.0, drop / drape_drop))
        return (x, y, z), ao

    grid(76, 52, duvet_sheet, 'df9487', 'Linen', w + 40, (z_duvet_s - z_duvet_n) + 24, sheet=True)

    # Crisp Folded Cream Percale Sheet Turn-Down Cuff along the upper edge of the duvet
    cuff_z0 = z_duvet_n - 3.0
    cuff_z1 = z_duvet_n + 27.0

    def sheet_cuff(u, v):
        s = u * 2 - 1
        abs_s = abs(s)
        if abs_s <= 0.76:
            x = (s / 0.76) * (half_top_w + 0.6)
            drop = 0.0
        else:
            over = (abs_s - 0.76) / 0.24
            sgn = 1 if s >= 0 else -1
            pleat = 1.2 * sin(v * 9 + sgn) * over
            x = sgn * (half_top_w + 3.6 * sin(min(1.0, over * 1.8) * pi * 0.5) + pleat * 0.5)
            drop = (drape_drop * 0.92) * (over ** 1.28)
        z = cuff_z0 + v * (cuff_z1 - cuff_z0)
        lip = 0.55 * sin(pi * v)
        fold = 0.16 * sin(u * 34 + v * 5)
        y = top + 0.18 + lip + fold * (1.0 - min(1.0, drop / 8.0)) - drop
        ao = 0.92 + 0.08 * sin(pi * v) - 0.12 * min(1.0, drop / 18.0)
        return (x, y, z), ao

    grid(56, 12, sheet_cuff, 'fbf3e4', 'Linen', w + 36, 30, sheet=True)
    # Embroidered terracotta-rose hem stitch line along the folded cuff edge
    tube([sheet_cuff(i / 48, 0.88)[0] for i in range(49)], 0.36, 'c97365', 'Linen', 5)

    # F. Draped Sage Waffle-Knit Throw Runner Across Foot Third of Bed + Hanging Side Tassels
    throw_z0 = d / 2 - 76.0
    throw_z1 = d / 2 - 18.0

    def knit_throw(u, v):
        s = u * 2 - 1
        abs_s = abs(s)
        skew = 2.4 * sin(u * 5.2) + 1.4 * cos(u * 9.0)
        # Rich organic textile folds running softly across the throw
        ridge = (0.68 * sin(u * 26 + v * 3.5 + 0.6 * sin(u * 9))
                 + 0.36 * sin(u * 48 - v * 2.5)
                 + 0.22 * cos(v * 19 + u * 7))
        if abs_s <= 0.74:
            x = (s / 0.74) * (half_top_w + 1.0)
            drop = 0.0
            fold = ridge
        else:
            over = (abs_s - 0.74) / 0.26
            sgn = 1 if s >= 0 else -1
            gather = (1.3 + 1.6 * sin(v * 18 + 0.7 * sin(v * 7)) + 0.85 * cos(v * 31)) * (0.3 + 0.7 * over)
            x = sgn * (half_top_w + 3.8 * sin(min(1.0, over * 1.7) * pi * 0.5) + gather * 0.65)
            drop = (drape_drop + 3.0) * (over ** 1.22)
            fold = ridge * (1.0 - 0.5 * over) + (gather - 1.3) * 0.35
        z = throw_z0 + v * (throw_z1 - throw_z0) + skew * (0.4 + 0.6 * abs(v - 0.5))
        crown = 0.45 * sin(pi * v)
        # Keep ridge strictly positive above duvet max height (top + 0.37) so duvet never pokes through!
        lifted_fold = 0.82 + 0.55 * fold
        y = top + 0.48 + crown + lifted_fold * (1.0 - min(1.0, drop / 12.0)) - drop
        ao = 0.89 + 0.07 * sin(pi * v) + fold * 0.12 - 0.14 * min(1.0, drop / 22.0)
        return (x, y, z), ao

    # Woven stripe bands along both the long throw borders (v) and hanging ends (u)
    v_bands = [
        (0.0, 0.08, 'f3e6d0'),
        (0.08, 0.14, '4d7364'),
        (0.14, 0.86, '7fa593'),
        (0.86, 0.92, '4d7364'),
        (0.92, 1.0, 'f3e6d0'),
    ]
    for vlo, vhi, vcol in v_bands:
        ny_seg = max(2, round((vhi - vlo) * 28))
        grid(76, ny_seg, lambda u, v, a=vlo, b=vhi: knit_throw(u, a + (b - a) * v),
             vcol, 'Pile', w + 48, (throw_z1 - throw_z0) * (vhi - vlo), sheet=True)

    # Braided cream yarn fringe tassels hanging from both left (u=0) and right (u=1) ends of the throw
    for u_end, sgn in [(0.0, -1), (1.0, 1)]:
        for k in range(18):
            tv = (k + 0.5) / 18
            (tx, ty, tz), _ = knit_throw(u_end, tv)
            sway_z = 1.1 * sin(k * 2.3)
            sway_x = sgn * (0.8 + 0.5 * cos(k * 1.9))
            tube([
                (tx, ty, tz),
                (tx + sway_x * 0.5, ty - 3.2, tz + sway_z * 0.5),
                (tx + sway_x, ty - 6.8 - 0.9 * sin(k), tz + sway_z),
            ], 0.46, 'f2e4ce', 'Pile', 5)

    emit(name)


build_bed('BedSmall', 368, 274, 42)
build_bed('BedLarge', 436, 316, 46)


# -----------------------------------------------------------------------------
# 2. Mid-Century Walnut Nightstand + Ceramic Table Lamps + Bedside Props
# -----------------------------------------------------------------------------

def build_nightstand():
    w, d, top_y = 80.0, 78.0, 67.5
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(sx * (w / 2 - 9), 0, sz * (d / 2 - 9), 17.0, 1.9, 3.3, sx * 2.2, sz * 1.8, 2.4)

    # Outer walnut cabinet shell (Y = 16.5..64.5) + overhanging beveled top (Y = 64.5..67.5)
    timber((0, 18.2, 0), (w - 3, 3.4, d - 4), 1.0, 'df945f')
    timber((0, 45.2, 0), (w - 5, 2.8, d - 6), 0.8, 'cf8552')
    for sx in (-1, 1):
        timber((sx * (w / 2 - 3.2), 40.5, 0), (3.6, 46.0, d - 4), 1.0, 'e59a64')
    timber((0, 40.5, -d / 2 + 3.5), (w - 5, 46.0, 3.0), 0.8, '6e412a')
    # Recessed dark cubby interior backing
    timber((0, 54.5, -6), (w - 10, 16.0, 3.0), 0.5, '4a2c1d')
    # Overhanging mitered top board
    timber((0, top_y - 1.6, 0), (w + 1, 3.4, d), 1.3, 'f3ab73')

    # Lower fluted walnut & honey-oak drawer front (Y = 20.5..43.2)
    oak_board((0, 31.8, d / 2 - 3.2), (w - 10.5, 22.0, 3.6), 0.9, 'f5c28d')
    for k in range(11):
        rx = -(w - 16) / 2 + k * ((w - 16) / 10)
        oak_board((rx, 31.8, d / 2 - 1.1), (3.4, 19.6, 1.4), 0.45, 'ffd19e')
    # Brushed-brass drawer pull bar
    bx = 11.0
    tube([(-bx, 31.8, d / 2 - 0.5), (-bx, 31.8, d / 2 + 2.8),
          (bx, 31.8, d / 2 + 2.8), (bx, 31.8, d / 2 - 0.5)], 0.85, 'ddb268', 'Brass', 8)

    # Woven rattan catch-all tray & cloth magazine tucked inside the open cubby (Y = 47)
    welt(-8, 47.6, 6, 32, 26, 4, 'c99b63', 0.72, 'Weave')
    welt(-8, 49.0, 6, 32, 26, 4, 'dfb278', 0.72, 'Weave')
    cushion((-8, 47.0, 6), (30, 1.4, 24), 0.5, '9e7142', finish='Weave')
    cushion((16, 48.2, 8), (22, 3.2, 28), 0.5, '5c7d71', tilt=(0, -0.08, 0), finish='Weave')
    enamel((16, 48.2, 8.3), (20.5, 2.3, 27), 0.3, 'f4e7d0', tilt=(0, -0.08, 0))
    emit('Nightstand')


build_nightstand()


def build_lamp(name, base_hex):
    lathe((0, 0, 0), [
        (0, 7.2), (1.2, 8.4), (4, 9.6), (9, 10.4), (14, 9.8), (17.5, 7.6), (20, 4.4), (21.5, 3.1),
    ], base_hex, 'Glaze', 64, 20, 0.26)
    lathe((0, 0, 0), [(21, 3.6), (22.8, 3.6), (23.6, 1.4), (31, 1.4)], 'cb994e', 'Brass', 24)
    lathe((0, 0, 0), [(23.5, 17.5), (24.5, 17.5), (41.0, 12.0), (42.0, 12.0)],
          'ffe5b4', 'Shade', 96, 48, 0.62)
    for y, r in [(1.1, 8.5), (22.6, 3.6), (23.6, 18.0), (41.9, 12.5)]:
        hoop((0, y, 0), r, 'c4924a', 'Brass', 0.44)
    for i in range(3):
        a = i * tau / 3
        tube([(0, 31.5, 0), (12.1 * cos(a), 41.2, 12.1 * sin(a))], 0.24, 'b8925a', 'Brass', 5)
    lathe((0, 0, 0), [(27, 1.6), (30, 3.2), (33.5, 4.3), (36.5, 3.0), (37.5, 0)], 'fff9cf', 'Shade', 20)
    lathe((0, 41.5, 0), [(0, 1.1), (2.2, 1.1), (3.4, 1.8), (4.6, 0)], 'd4a55c', 'Brass', 16)
    emit(name)


build_lamp('LampSage', '6d8c80')
build_lamp('LampRose', 'c97c70')


def build_bedside_props():
    # Left nightstand tabletop props: 2 cloth-bound hardcover books + stoneware mug on brass coaster
    for idx, (col, w_bk, d_bk, rot_y) in enumerate([('b85d43', 25, 19, 0.22), ('4b6e60', 22, 16.5, -0.14)]):
        by = 1.9 + idx * 3.8
        cushion((15, by, 13), (w_bk, 3.6, d_bk), 0.55, col, tilt=(0, rot_y, 0), finish='Weave')
        enamel((15.4, by, 13.3), (w_bk - 1.4, 2.5, d_bk - 1.2), 0.3, 'f6ead4', tilt=(0, rot_y, 0))
    # Bookmark ribbon peeking out of top book
    tube([(16, 5.8, 21), (17.5, 5.5, 24.5), (18.2, 3.2, 25.5)], 0.32, 'e0a84b', 'Linen', 4)
    # Coaster + glazed ceramic tea mug
    lathe((-17, 0, 17), [(0, 5.8), (0.8, 5.8), (0.9, 0)], 'cfa058', 'Brass', 24)
    lathe((-17, 0.8, 17), [(0, 3.8), (1, 4.3), (8.2, 4.5), (8.6, 4.1), (1.4, 3.6), (1.2, 0)],
          'f2e6d4', 'Glaze', 28)
    tube([(-12.6, 7.2, 17), (-10.2, 7.0, 17), (-10.0, 3.6, 17), (-12.7, 3.2, 17)], 0.55, 'f2e6d4', 'Glaze', 6)
    emit('BedsideLeft')

    # Right nightstand props: retro twin-bell brass & terracotta alarm clock + bedside carafe
    cx, cz = -16.0, 13.0
    # Clock cylindrical body facing +Z (axis along Z)
    def clock_body(u, v):
        ang = tau * u
        prof = [(0, 0), (0.2, 8.8), (4.6, 9.2), (5.2, 8.5)]
        z_off, r = prof[min(len(prof) - 1, round(v * (len(prof) - 1)))]
        return (cx + r * cos(ang), 10.6 + r * sin(ang), cz - 2.6 + z_off), 0.88 + 0.12 * sin(ang)

    grid(32, 3, clock_body, 'c46450', 'Enamel', 56, 8)
    # Brass front bezel ring around clock face (z = cz + 2.6)
    tube([(cx + 8.7 * cos(tau * i / 36), 10.6 + 8.7 * sin(tau * i / 36), cz + 2.6) for i in range(37)],
         0.72, 'dfb469', 'Brass', 6)
    # Angled brass peg feet, twin bells on top, hammer & top carry loop
    for sx in (-1, 1):
        tube([(cx + sx * 5.2, 3.2, cz), (cx + sx * 6.8, 0.0, cz + 0.6)], 0.75, 'd8ac62', 'Brass', 6)
        # Twin brass hemispheres tilted left & right
        bx, by = cx + sx * 6.6, 19.8
        tilt_m = Euler((0, 0, -sx * 0.52)).to_matrix()

        def bell(u, v, m=tilt_m, ox=bx, oy=by):
            ang = tau * u
            phi = (1 - v) * pi * 0.48
            r = 4.2 * sin(phi)
            p = m @ Vector((r * cos(ang), 3.6 * cos(phi), r * sin(ang)))
            return (ox + p.x, oy + p.y, cz + p.z), 0.9 + 0.1 * cos(phi)

        grid(20, 6, bell, 'e5bb70', 'Brass', 26, 12)
        tube([(cx + sx * 4.4, 17.6, cz), (bx, by + 0.5, cz)], 0.45, 'cfa25a', 'Brass', 5)
    tube([(cx, 18.2, cz), (cx, 22.0, cz)], 0.42, 'cfa25a', 'Brass', 5)
    tube([(cx - 4.5 * cos(pi * i / 16), 21.0 + 3.4 * sin(pi * i / 16), cz) for i in range(17)],
         0.42, 'e0b56a', 'Brass', 5)

    # Small fluted stoneware water carafe on brass coaster
    lathe((16, 0, 16), [(0, 5.2), (0.7, 5.2), (0.8, 0)], 'cfa058', 'Brass', 22)
    lathe((16, 0.7, 16), [(0, 3.6), (3, 4.8), (8, 4.4), (12, 2.5), (15, 2.8), (15.5, 2.3), (12, 2.0)],
          'e6dfd3', 'Glaze', 28, 14, 0.14)
    emit('BedsideRight')


build_bedside_props()


# -----------------------------------------------------------------------------
# 3. NW Tall Walnut & Woven-Cane Double Wardrobe Armoire (156 x 92, H = 188)
# -----------------------------------------------------------------------------

def build_wardrobe():
    w, d = 156.0, 92.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(sx * (w / 2 - 11), 0, sz * (d / 2 - 11), 13.0, 2.4, 4.2, sx * 1.6, sz * 1.4, 2.5)

    # Lower molded base rail + main walnut body + stepped cornice crown
    timber((0, 14.5, 0), (w, 4.0, d), 1.2, 'd98f59')
    timber((0, 98.0, -2.0), (w - 2, 164.0, d - 4), 1.8, 'e59b65')
    oak_board((0, 182.5, 0.5), (w + 5, 5.0, d + 4), 1.3, 'f6c48e')
    timber((0, 186.5, 1.0), (w + 9, 4.2, d + 7), 1.4, 'ea9f68')

    # Full-width lower cedar blanket drawer (Y = 18..40)
    oak_board((0, 29.0, d / 2 - 0.5), (w - 12, 20.0, 4.0), 1.0, 'efb983')
    for sx in (-1, 1):
        px = sx * 38.0
        tube([(px - 8, 29.0, d / 2 + 1.2), (px - 8, 29.0, d / 2 + 4.0),
              (px + 8, 29.0, d / 2 + 4.0), (px + 8, 29.0, d / 2 + 1.2)], 0.85, 'ddb268', 'Brass', 8)

    # Center vertical stile & mid divider rail
    timber((0, 111.0, d / 2 - 0.8), (4.5, 138.0, 3.6), 0.8, 'd88d58')
    timber((0, 41.2, d / 2 - 0.6), (w - 6, 3.4, 3.8), 0.8, 'd88d58')

    # Left & Right framed walnut doors with upper & lower woven rattan/cane panels
    door_w = (w - 16) / 2
    for side in (-1, 1):
        dx = side * (door_w / 2 + 2.5)
        fz = d / 2 + 0.4
        # Outer door stiles & rails
        for s_in in (-1, 1):
            timber((dx + s_in * (door_w / 2 - 4.5), 111.0, fz), (9.0, 136.0, 3.4), 0.9, 'f0a770')
        for ry, rh in [(47.5, 9.0), (108.0, 7.5), (174.5, 9.0)]:
            timber((dx, ry, fz), (door_w - 2, rh, 3.4), 0.9, 'f0a770')
        # Woven cane upper & lower recessed panels
        cane_panel_relief(dx, 141.0, fz - 0.3, door_w - 18, 58.0, 'z', 'b58652', 'e4ba80')
        cane_panel_relief(dx, 77.5, fz - 0.3, door_w - 18, 51.0, 'z', 'b58652', 'e4ba80')
        # Long brushed-brass vertical handle pull near center meeting stiles
        hx = side * 7.5
        tube([(hx, 96.0, fz + 1.4), (hx, 96.0, fz + 4.8),
              (hx, 124.0, fz + 4.8), (hx, 124.0, fz + 1.4)], 0.95, 'e2b86e', 'Brass', 8)

    # Top-of-wardrobe vignette (Y = 188.6+): Handwoven seagrass storage bin + folded spare blankets
    bx, bz = -36.0, 2.0
    for i in range(9):
        welt(bx, 189.6 + i * 2.2, bz, 54, 44, 7, 'be8c54' if i % 2 else 'd8a96e', 1.15, 'Weave')
    cushion((bx, 189.5, bz), (52, 2.0, 42), 0.8, '8c6038', finish='Weave')
    for s_end in (-1, 1):
        tube([(bx + s_end * 27, 204, bz - 7), (bx + s_end * 29.5, 208, bz), (bx + s_end * 27, 204, bz + 7)],
             0.95, '9c6c40', 'Weave', 6)

    # Two plump folded linen & bouclé blankets stacked neatly on right side of wardrobe top
    cushion((34, 193.5, 3), (50, 9.5, 42), 3.6, 'd8877a', bulge=1.2, tilt=(0, 0.06, 0), finish='Linen')
    cushion((34, 202.2, 3), (45, 8.2, 38), 3.2, 'f6ecda', bulge=1.1, tilt=(0, -0.05, 0), finish='Pile')
    emit('Wardrobe')


build_wardrobe()


# -----------------------------------------------------------------------------
# 4. NE Mid-Century Dressing Vanity + Arched Mirror & Tufted Vanity Stool
# -----------------------------------------------------------------------------

def build_vanity():
    w, d, desk_y = 188.0, 86.0, 72.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(sx * (w / 2 - 12), 0, sz * (d / 2 - 11), 56.0, 2.0, 3.8, sx * 3.8, sz * 2.6, 3.2)
        # Side brass stretcher bars between front & rear legs
        tube([(sx * (w / 2 - 10), 18.0, -(d / 2 - 10)), (sx * (w / 2 - 10), 18.0, d / 2 - 10)],
             0.75, 'dab067', 'Brass', 8)

    # Rounded walnut desk apron & tabletop frame (Y = 56..72)
    timber((0, 63.0, 0), (w, 14.5, d), 3.2, 'e89e67')
    # Inset warm cream stone/enamel dressing surface flush at Y = 72
    enamel((0, 70.8, 1.5), (w - 14, 2.8, d - 13), 1.2, 'fbf3e4')
    # Raised walnut rear & side gallery rail lip around back of vanity top
    timber((0, 74.2, -d / 2 + 4.0), (w - 8, 5.2, 4.2), 1.2, 'df945e')
    for sx in (-1, 1):
        timber((sx * (w / 2 - 4.2), 73.6, -10.0), (4.2, 4.0, d - 28), 1.1, 'df945e')

    # Three beveled honey-oak drawer fronts + turned brass knobs along south face
    dw = (w - 28) / 3
    for idx, side in enumerate((-1, 0, 1)):
        dx = side * (dw + 3.5)
        oak_board((dx, 63.0, d / 2 - 0.4), (dw, 10.6, 3.2), 0.9, 'f6c38d')
        lathe((dx, 63.0, d / 2 + 1.2), [(0, 1.0), (1.2, 1.0)], 'd9ae65', 'Brass', 14)
        cushion((dx, 63.0, d / 2 + 2.4), (4.2, 4.2, 2.2), 1.0, 'e5bb70', finish='Brass')

    # Arched Brushed-Brass Swivel Vanity Mirror at rear (z = -21, Y = 72..154)
    mz = -d / 2 + 20.0
    mw, mh_rect = 74.0, 46.0
    arch_r = mw / 2
    base_my = 78.0
    # Twin brass easel uprights + pivot thumbscrews
    for sx in (-1, 1):
        px = sx * (mw / 2 + 3.6)
        lathe((px, 71.8, mz), [(0, 4.0), (1.4, 4.0), (2.2, 1.5), (42.0, 1.4), (43.5, 0)], 'dcb269', 'Brass', 18)
        tube([(px - sx * 3.5, 110.0, mz), (px + sx * 2.2, 110.0, mz)], 1.25, 'e5bc73', 'Brass', 10)

    # Continuous arched brass outer frame tube (tilted slightly upward like a real dressing swivel mirror)
    mirror_tilt = Euler((-0.11, 0, 0)).to_matrix()
    pivot_c = Vector((0, 110.0, mz))

    def tilt_pt(pt):
        v = mirror_tilt @ (Vector(pt) - pivot_c) + pivot_c
        return (v.x, v.y, v.z)

    arch_pts = [tilt_pt((mw / 2, base_my, mz))]
    for i in range(25):
        ang = pi * i / 24
        arch_pts.append(tilt_pt((arch_r * cos(ang), base_my + mh_rect + arch_r * sin(ang), mz)))
    arch_pts.extend([tilt_pt((-mw / 2, base_my, mz)), tilt_pt((mw / 2, base_my, mz))])
    tube(arch_pts, 2.1, 'e2b86e', 'Brass', 10)

    # Walnut mirror backing plate + bright beveled silvered Mirror face
    def mirror_plate(u, v, z_off, pad, is_front=False):
        x = (u - 0.5) * (mw - pad * 2)
        max_y = base_my + mh_rect + sqrt(max(0.0, (arch_r - pad) ** 2 - x * x))
        min_y = base_my + pad
        y = min_y + v * (max_y - min_y)
        pt = tilt_pt((x, y, mz + z_off))
        if not is_front:
            return pt, 0.94
        # Soft beveled mirror sheen + diagonal window reflection highlight across the silvered glass
        sheen = 0.88 + 0.12 * exp(-((u * 0.8 + v * 0.7 - 0.82) * 4.2) ** 2)
        return pt, sheen

    n_fwd = tuple(mirror_tilt @ Vector((0, 0, 1)))
    n_bwd = tuple(mirror_tilt @ Vector((0, 0, -1)))
    grid(28, 16, lambda u, v: mirror_plate(u, v, -0.8, 0.8, False), '8f5a3c', 'Walnut', mw, 80, outward=n_bwd)
    grid(28, 16, lambda u, v: mirror_plate(u, v, 0.9, 1.6, True), 'f7fbff', 'Mirror', mw, 80, outward=n_fwd)

    # Tabletop Vanity Props: Brass oval tray, faceted perfume bottles, ceramic jewelry dish & plant pot
    welt(-56, 72.5, 8, 36, 22, 9, 'ddb36a', 0.65, 'Brass')
    enamel((-56, 72.2, 8), (34.5, 0.8, 20.5), 0.3, 'f5ead8')
    # Tall blush ceramic/glass perfume flacon with brass spray atomizer
    lathe((-63, 72.6, 6), [(0, 4.4), (1, 5.2), (11, 5.0), (13.5, 2.2), (15, 2.2)], 'e2998e', 'Glaze', 12, 6, 0.28)
    lathe((-63, 87.6, 6), [(0, 2.0), (2.8, 2.0), (3.4, 2.5), (4.2, 0)], 'e5bc72', 'Brass', 16)
    # Round lavender perfume bottle + small lidded cream ring jar
    lathe((-48, 72.6, 11), [(0, 3.8), (2, 4.8), (8, 4.5), (9.5, 1.8)], 'b8a4c9', 'Glaze', 24)
    lathe((-48, 82.1, 11), [(0, 2.2), (2.5, 2.6), (3.5, 0)], 'e5bc72', 'Brass', 16)
    lathe((-30, 72.2, 14), [(0, 4.6), (4.2, 5.0), (4.8, 4.6), (5.5, 4.8), (6.5, 0)], 'f7ede0', 'Glaze', 24)
    lathe((-30, 78.7, 14), [(0, 1.0), (1.4, 1.3), (2.0, 0)], 'ddb36a', 'Brass', 12)
    # Right side ribbed terracotta-sage ceramic pot for trailing Pothos (Pothos attaches at (62, 72, 6))
    lathe((62, 72.2, 6), [(0, 6.2), (2, 7.4), (12, 8.6), (13.5, 9.0), (13.8, 7.8), (11, 7.4)],
          '6e8f82', 'Glaze', 36, 16, 0.2)
    emit('Vanity')


def build_vanity_stool():
    top = 34.0
    for i in range(4):
        a = (i + 0.5) * pi / 2
        tapered_leg(cos(a) * 20.5, 0, sin(a) * 20.5, 22.0, 1.7, 2.9, cos(a) * 3.0, sin(a) * 3.0, 2.4)
    hoop((0, 9.5, 0), 21.8, 'dcb269', 'Brass', 0.65)
    lathe((0, 20.5, 0), [(0, 29.0), (3.0, 31.5), (3.2, 0)], 'e09660', 'Walnut', 36)

    # Plump round blush-linen upholstered cushion (Y = 23..34) with radial pleats & central button
    def stool_cush(u, v):
        ang = tau * u
        # v: 0 = bottom inner, 0.45 = outer rolled side, 1.0 = top center at Y = 34.0
        if v < 0.46:
            t = v / 0.46
            r = 28.0 + 6.4 * sin(t * pi * 0.88)
            y = 23.0 + t * 8.4
            pleat = 0.36 * cos(ang * 24) * sin(t * pi)
            r += pleat
            ao = 0.78 + 0.18 * t + 0.06 * cos(ang * 24)
        else:
            t = (v - 0.46) / 0.54  # 0 at outer crown -> 1 at center
            rad_frac = 1.0 - t
            r = 32.8 * rad_frac
            tuft = 1.15 * exp(-(rad_frac * 5.2) ** 2)
            y = 31.4 + (top - 31.4) * (1.0 - rad_frac ** 2.4) - tuft
            ao = (0.90 + 0.10 * (1 - rad_frac)) * (1.0 - 0.22 * exp(-(rad_frac * 5.5) ** 2))
        return (r * cos(ang), y, r * sin(ang)), ao

    grid(48, 16, stool_cush, 'e2998e', 'Linen', 210, 42)
    hoop((0, 31.0, 0), 33.4, 'f7ecdc', 'Linen', 0.55)
    lathe((0, top - 1.1, 0), [(0, 0.1), (0.3, 2.8), (0.9, 2.6), (1.1, 0)], 'f7ecdc', 'Linen', 16)
    emit('VanityStool')


build_vanity()
build_vanity_stool()


# -----------------------------------------------------------------------------
# 5. West Wall Low 6-Drawer Mid-Century Walnut Dresser (82 x 184, top Y = 54, faces +X)
# -----------------------------------------------------------------------------

def build_dresser():
    w, d, top = 82.0, 184.0, 54.0
    for sx in (-1, 1):
        for sz in (-1, 0, 1):
            tapered_leg(sx * (w / 2 - 10), 0, sz * (d / 2 - 13), 12.0, 2.0, 3.4,
                        sx * 1.8, sz * 1.8, 2.2)

    # Walnut chest carcase (Y = 11.5..51.2) + beveled overhanging top (Y = 51.2..54.0)
    timber((0, 31.2, 0), (w - 2, 39.6, d - 2), 1.6, 'e49a64')
    timber((0, top - 1.5, 0), (w + 2, 3.1, d + 2), 1.2, 'f2aa73')

    # 6 East-facing (+X) beveled honey-oak & walnut drawers (3 columns along Z x 2 rows)
    col_d = (d - 18) / 3
    for col in (-1, 0, 1):
        cz = col * (col_d + 3.0)
        for row, dy in enumerate((21.5, 40.5)):
            oak_board((w / 2 - 0.2, dy, cz), (3.4, 16.5, col_d), 0.85, 'f4c08a' if row else 'eab17a')
            # Brushed-brass horizontal handle bar on +X face
            tube([
                (w / 2 + 1.2, dy, cz - 10),
                (w / 2 + 4.0, dy, cz - 10),
                (w / 2 + 4.0, dy, cz + 10),
                (w / 2 + 1.2, dy, cz + 10),
            ], 0.82, 'dfb469', 'Brass', 8)

    # Woven cream-linen table runner lying flush at Y = 54.15 and draping 11 cm down North & South ends
    run_w = 36.0
    half_d = d / 2 + 1.0

    def runner(u, v):
        x = (u - 0.5) * run_w
        s = v * 2 - 1  # -1..1 along Z
        abs_s = abs(s)
        if abs_s <= 0.84:
            z = (s / 0.84) * half_d
            drop = 0.0
        else:
            over = (abs_s - 0.84) / 0.16
            sgn = 1 if s >= 0 else -1
            pleat = 0.9 * sin(u * 18) * over
            z = sgn * (half_d + 1.8 * sin(min(1.0, over * 1.8) * pi * 0.5) + pleat * 0.4)
            drop = 11.0 * (over ** 1.25)
        y = top + 0.22 + 0.10 * sin(u * 26) * (1 - min(1.0, drop / 5.0)) - drop
        return (x, y, z), 0.93 + 0.07 * sin(u * 26) - 0.1 * min(1.0, drop / 11.0)

    # Note: u increases -X -> +X, v increases -Z -> +Z -> outward on top is +Y
    grid(16, 40, runner, 'f8efe0', 'Linen', run_w, d + 24, sheet=True)
    for v_end, sgn in [(0.0, -1), (1.0, 1)]:
        for k in range(9):
            (tx, ty, tz), _ = runner((k + 0.5) / 9, v_end)
            tube([(tx, ty, tz), (tx + 0.4 * sin(k), ty - 3.6, tz + sgn * 0.5)], 0.36, 'e8d8bf', 'Linen', 4)

    emit('Dresser')


build_dresser()


# -----------------------------------------------------------------------------
# 6. East Wall Ceramic Planter on Walnut Cross-Stand + Brass Reading Floor Lamp
# -----------------------------------------------------------------------------

def build_floor_plant_lamp():
    px, pz = -9.0, 9.0
    # Crossed mid-century walnut plant stand (Y = 0..28)
    for ang in (0.0, pi / 2):
        dx, dz = cos(ang), sin(ang)
        timber((px, 12.0, pz), (38.0 if dx > 0.5 else 3.8, 3.8, 3.8 if dx > 0.5 else 38.0), 0.8, 'df945f')
        for s in (-1, 1):
            timber((px + s * dx * 18.5, 17.5, pz + s * dz * 18.5), (4.0, 35.0, 4.0), 0.9, 'ea9f68')

    # Hand-thrown fluted stoneware planter pot (Y = 6..40, soil at Y = 38)
    lathe((px, 6.0, pz), [
        (0, 12.5), (3, 15.8), (14, 17.6), (28, 17.8), (32.5, 18.6), (34, 17.4), (32, 16.2),
    ], 'f3e7d5', 'Glaze', 56, 28, 0.32)
    hoop((px, 37.5, pz), 18.3, 'c8745f', 'Glaze', 0.85)
    lathe((px, 37.8, pz), [(0, 16.0), (0.6, 0.0)], '473124', 'Weave', 24)

    # Tall Walnut & Brushed-Brass Reading Floor Lamp tucked at (+17, 0, -14)
    lx, lz = 17.0, -14.0
    lathe((lx, 0, lz), [(0, 13.0), (2.2, 13.2), (3.8, 11.5), (5.0, 4.2), (5.5, 0)], 'df945f', 'Walnut', 32)
    hoop((lx, 2.0, lz), 13.1, 'dcb268', 'Brass', 0.55)
    lathe((lx, 5.0, lz), [(0, 3.0), (3.0, 1.8), (98.0, 1.45), (102.0, 2.2)], 'ddb36a', 'Brass', 20)
    # Pleated warm glowing linen drum shade (Y = 103..125)
    lathe((lx, 0, lz), [(103.0, 18.5), (104.0, 18.5), (124.0, 14.2), (125.0, 14.2)],
          'ffe5b4', 'Shade', 84, 44, 0.58)
    for y, r in [(103.2, 19.0), (124.8, 14.7)]:
        hoop((lx, y, lz), r, 'c9964e', 'Brass', 0.45)
    lathe((lx, 108.0, lz), [(0, 2.0), (4.0, 4.4), (8.0, 3.2), (9.5, 0)], 'fff9cf', 'Shade', 18)
    emit('FloorPlantLamp')


build_floor_plant_lamp()


# -----------------------------------------------------------------------------
# 7. Midfield 3-Panel Hinged Walnut & Woven Rattan Privacy Screen (44 x 120, H = 118)
# -----------------------------------------------------------------------------

def build_privacy_screen():
    # 3 panels along Z (-60..+60), folded zig-zag across X (-13..+13)
    hinge_pts = [(-12.5, -59.0), (12.5, -19.5), (-12.5, 19.5), (12.5, 59.0)]
    for idx in range(3):
        x0, z0 = hinge_pts[idx]
        x1, z1 = hinge_pts[idx + 1]
        cx, cz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
        dx, dz = x1 - x0, z1 - z0
        panel_w = sqrt(dx * dx + dz * dz)
        ang_y = -atan2(dx, dz)  # local Z spans panel width -> rotate around Y!
        # Let's build panel along local X (width = panel_w) and rotate by atan2(-dz, dx)
        rot_y = atan2(-(z1 - z0), x1 - x0)
        rot = Euler((0, rot_y, 0)).to_matrix()

        # Left & right walnut stiles + feet
        for s in (-1, 1):
            off = rot @ Vector((s * (panel_w / 2 - 2.3), 0, 0))
            timber((cx + off.x, 58.0, cz + off.z), (4.6, 114.0, 3.8), 1.0, 'e49a64', tilt=(0, rot_y, 0))
            lathe((cx + off.x, 0, cz + off.z), [(0, 1.8), (3.2, 2.1), (3.4, 0)], 'dcb268', 'Brass', 14)

        # Horizontal rails (bottom, lower-mid, upper-mid) + arched walnut crest at top
        for ry, rh in [(10.0, 5.2), (42.0, 3.8), (82.0, 3.8), (111.5, 5.5)]:
            timber((cx, ry, cz), (panel_w - 4, rh, 3.6), 0.9, 'ea9f68', tilt=(0, rot_y, 0))

        # Arched top walnut crown crest (Y = 113..119)
        def crest(u, v, m=rot, ox=cx, oz=cz, pw=panel_w):
            lx = (u - 0.5) * (pw - 2)
            crown = 5.4 * (1 - ((u - 0.5) * 2) ** 2)
            ang = tau * v
            p = m @ Vector((lx, 113.5 + crown + 2.2 * sin(ang), 1.8 * cos(ang)))
            return (ox + p.x, p.y, oz + p.z), 0.86 + 0.14 * sin(ang)

        grid(18, 10, crest, 'f0a770', 'Walnut', panel_w, 12)

        # Recessed woven rattan/cane fields in all 3 vertical bays of each panel
        for y_lo, y_hi in [(13.0, 39.8), (44.2, 79.8), (84.2, 108.5)]:
            ym = (y_lo + y_hi) * 0.5
            yh = y_hi - y_lo
            cushion((cx, ym, cz), (panel_w - 8.5, yh, 1.5), 0.3, 'c4955d', tilt=(0, rot_y, 0), finish='Weave')
            # 3D woven rattan lattice bars on both faces so low-angle sunlight casts rich cane texture!
            n_vb = 5
            n_hb = max(3, round(yh / 7.5))
            for i in range(1, n_vb):
                lx = -(panel_w - 9) / 2 + i * ((panel_w - 9) / n_vb)
                for fz in (-0.95, 0.95):
                    p_a = rot @ Vector((lx, y_lo + 0.5, fz)) + Vector((cx, 0, cz))
                    p_b = rot @ Vector((lx, y_hi - 0.5, fz)) + Vector((cx, 0, cz))
                    tube([p_a, p_b], 0.34, 'e8be84', 'Weave', 4)
            for j in range(1, n_hb):
                by = y_lo + j * (yh / n_hb)
                for fz in (-1.02, 1.02):
                    p_a = rot @ Vector((-(panel_w - 9) / 2, by, fz)) + Vector((cx, 0, cz))
                    p_b = rot @ Vector(((panel_w - 9) / 2, by, fz)) + Vector((cx, 0, cz))
                    tube([p_a, p_b], 0.34, 'e8be84', 'Weave', 4)

    # Brass barrel hinges at the two interior fold joints
    for jx, jz in hinge_pts[1:3]:
        for hy in (24.0, 62.0, 98.0):
            lathe((jx, hy - 2.5, jz), [(0, 1.35), (5.0, 1.35), (5.2, 0)], 'e0b66c', 'Brass', 12)

    emit('Screen')


build_privacy_screen()


# -----------------------------------------------------------------------------
# 8. Upholstered Tufted Bed-End Bench (256 x 72, top Y = 36) & Blanket Trunk (216 x 76, top Y = 40)
# -----------------------------------------------------------------------------

def build_bed_bench():
    w, d, top = 256.0, 72.0, 36.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(sx * (w / 2 - 14), 0, sz * (d / 2 - 10), 21.5, 2.0, 3.6, sx * 2.4, sz * 1.6, 2.6)
        # Turned walnut end stretchers + brass center rod
        timber((sx * (w / 2 - 13), 10.5, 0), (3.4, 3.4, d - 22), 0.8, 'df945f')
    # Slatted walnut lower shoe/blanket shelf (Y = 10.5)
    for sz in (-16, -5.5, 5.5, 16):
        oak_board((0, 11.2, sz), (w - 30, 2.2, 6.2), 0.6, 'efb983')

    # Solid walnut seat apron (Y = 20.5..24.8)
    timber((0, 22.6, 0), (w - 4, 4.4, d - 4), 1.4, 'ea9f68')

    # Plush button-tufted oatmeal-linen seat cushion (Y = 24.2..36.0)
    # Note: for axis == 1 (top face), panel coordinates (s, t) map to (Z, X)!
    tufts_top = [(0.0, -0.64), (0.0, -0.32), (0.0, 0.0), (0.0, 0.32), (0.0, 0.64)]
    cushion((0, 29.8, 0), (w, 11.4, d), 4.6, 'f2e5d0', bulge=1.05, finish='Linen', tuft=True, tuft_pts=tufts_top)
    welt(0, 34.4, 0, w - 1.2, d - 1.2, 5.5, 'd8c4a8', 0.56)
    welt(0, 25.2, 0, w - 1.6, d - 1.6, 5.5, 'd8c4a8', 0.52)
    # 5 terracotta-linen wrapped upholstery tuft buttons nestled in the 5 dimples
    for _, tx in tufts_top:
        bx = tx * (w * 0.5)
        lathe((bx, top - 1.35, 0), [(0, 0.1), (0.4, 3.3), (1.1, 3.0), (1.45, 0)], 'c96f5d', 'Linen', 16)
    emit('BedBench')


def build_blanket_trunk():
    w, d, top = 216.0, 76.0, 40.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(sx * (w / 2 - 11), 0, sz * (d / 2 - 10), 8.5, 2.5, 4.0, sx * 1.0, sz * 1.0, 2.0)

    # Solid walnut cedar chest body (Y = 8..31.5)
    timber((0, 19.8, 0), (w - 2, 23.6, d - 2), 1.8, 'e49a64')
    # Framed woven-cane & slatted oak recessed panels on front & back faces
    for sz in (-1, 1):
        fz = sz * (d / 2 - 0.5)
        for bay in (-1, 0, 1):
            bx = bay * 64.0
            oak_board((bx, 19.8, fz), (54.0, 15.6, 2.4), 0.7, 'efb983')
            cane_panel_relief(bx, 19.8, fz + sz * 0.4, 46.0, 11.4, 'z', 'bc8d58', 'e6bd83')

    # Antique brushed-brass front clasp lock plate & side carrying ring handles
    cushion((0, 29.0, d / 2 + 0.8), (14.0, 10.5, 2.4), 0.7, 'e2b86e', finish='Brass')
    lathe((0, 27.5, d / 2 + 2.1), [(0, 1.8), (1.6, 1.8), (1.8, 0)], 'cfa259', 'Brass', 14)
    for sx in (-1, 1):
        hx = sx * (w / 2 + 0.5)
        cushion((hx, 20.5, 0), (2.2, 7.0, 14.0), 0.6, 'dcb268', finish='Brass')
        tube([(hx + sx * 1.2, 20.5, -5.0), (hx + sx * 3.5, 16.5, -4.5),
              (hx + sx * 3.5, 16.5, 4.5), (hx + sx * 1.2, 20.5, 5.0)], 0.78, 'e5bc72', 'Brass', 7)

    # Padded quilted sage-linen hinged lid cushion (Y = 31.2..40.0) + twin saddle straps
    cushion((0, 35.4, 0), (w + 3, 8.6, d + 3), 3.6, '83a896', bulge=0.75, finish='Linen')
    welt(0, 38.8, 0, w + 1.8, d + 1.8, 5.0, 'f1e4cf', 0.56)
    for sx in (-1, 1):
        sx_pos = sx * (w * 0.29)
        cushion((sx_pos, 35.8, 0), (5.6, 9.5, d + 4.4), 0.8, 'b88352', finish='Weave')
        cushion((sx_pos, 30.2, d / 2 + 2.0), (7.2, 5.0, 2.2), 0.5, 'e2b86e', finish='Brass')
    emit('BlanketTrunk')


build_bed_bench()
build_blanket_trunk()


# -----------------------------------------------------------------------------
# 9. Lower Flank Cozy Seats: Donut Cat Lounger & Pleated Round Ottoman (112 x 112, top Y = 30)
# -----------------------------------------------------------------------------

def build_cat_lounger():
    rx, rz, top = 56.0, 56.0, 30.0
    # Braided seagrass base plinth ring (Y = 0..6)
    for i in range(3):
        r_ring = 0.88 + i * 0.02
        tube([((rx * r_ring) * cos(tau * k / 48), 1.6 + i * 1.9, (rz * r_ring) * sin(tau * k / 48))
              for k in range(49)], 1.4, 'c79860' if i % 2 else 'dfb178', 'Weave', 6)

    # Plush gathered sage-bouclé donut bolster outer ring (Y = 5..30.6)
    def bolster_torus(u, v):
        a, b = tau * u, tau * v
        pleat = 0.85 * sin(a * 28 + 0.5 * cos(b)) + 0.4 * cos(a * 14)
        minor_r = 12.2 + pleat * 0.55
        major = 42.5 + minor_r * cos(b)
        y = 17.8 + (12.0 + pleat * 0.4) * sin(b)
        ao = 0.72 + 0.22 * sin(b) + 0.08 * (pleat / 1.25)
        return (major * cos(a), max(0.4, y), major * sin(a)), ao

    grid(72, 18, bolster_torus, '688f7e', 'Pile', 320, 76)

    # Level, softly quilted ivory-fleece inner cushion flush at Y = 30.0
    def inner_pad(u, v):
        ang = tau * u
        rad = v * 35.5
        quilt = 0.28 * cos(v * pi * 2.5) * (1 - 0.3 * v)
        y = top - 0.3 + quilt - 1.2 * (v ** 4)
        ao = 0.96 - 0.14 * (v ** 2.5)
        return (rad * cos(ang), y, rad * sin(ang)), ao

    # Note: u increases angle ccw in XZ: e_u = (-sin, 0, cos), e_v = (cos, 0, sin) -> outward +Y
    grid(48, 10, inner_pad, 'faf0df', 'Pile', 72, 72, outward=(0, 1, 0))
    hoop((0, top - 1.1, 0), 34.8, 'e5d5bc', 'Pile', 0.85)
    emit('CatLounger')


def build_ottoman():
    r_max, top = 56.0, 30.0
    for i in range(4):
        a = (i + 0.5) * pi / 2
        lathe((cos(a) * 38.0, 0, sin(a) * 38.0),
              [(0, 3.2), (1.8, 4.8), (4.5, 5.2), (6.0, 4.2), (6.2, 0)], 'df945f', 'Walnut', 18)
        hoop((cos(a) * 38.0, 1.4, sin(a) * 38.0), 4.6, 'dcb268', 'Brass', 0.42)

    # Tailored dusty-rose linen drum with 36 stitched vertical pleats (Y = 5.5..24.5)
    def pleated_drum(u, v):
        ang = tau * u
        pleat = 0.72 * abs(cos(ang * 18)) ** 0.65
        r = r_max - 1.2 + pleat + 1.0 * sin(v * pi)
        y = 5.5 + v * 19.0
        ao = 0.76 + 0.18 * (pleat / 0.72) + 0.06 * sin(v * pi)
        return (r * cos(ang), y, r * sin(ang)), ao

    grid(72, 10, pleated_drum, 'd57f74', 'Linen', 340, 20)
    hoop((0, 6.2, 0), r_max - 0.6, 'f6ead8', 'Linen', 0.62)
    hoop((0, 24.4, 0), r_max - 0.4, 'f6ead8', 'Linen', 0.68)

    # Crowned blush-linen top cushion flush at Y = 30.0 with central tuft button
    def otto_top(u, v):
        ang = tau * u
        rad_frac = v
        r = (r_max - 0.5) * rad_frac
        tuft = 1.3 * exp(-(rad_frac * 5.5) ** 2)
        y = 24.4 + (top - 24.4) * (1.0 - rad_frac ** 3.2) - tuft
        ao = (0.90 + 0.10 * (1 - rad_frac)) * (1.0 - 0.24 * exp(-(rad_frac * 5.5) ** 2))
        return (r * cos(ang), y, r * sin(ang)), ao

    grid(56, 12, otto_top, 'e59b90', 'Linen', 112, 112, outward=(0, 1, 0))
    lathe((0, top - 1.3, 0), [(0, 0.1), (0.4, 3.6), (1.1, 3.2), (1.4, 0)], 'f8eee0', 'Linen', 18)
    emit('Ottoman')


build_cat_lounger()
build_ottoman()


# -----------------------------------------------------------------------------
# 10. Large-Bedroom Bespoke Furniture (WindowSeat, Pouf, SideBench, TeaTable,
#     FloorCushion, BedroomTower, Bookcase)
# -----------------------------------------------------------------------------

def build_window_seat():
    w, d, top = 174.0, 72.0, 42.0
    # Painted Shaker wainscoting bench cabinet (Y = 0..33.5) + walnut seat ledge (Y = 33.5..35.8)
    enamel((0, 4.0, 0), (w - 4, 8.0, d - 4), 0.7, 'efe2cd')
    enamel((0, 18.8, 0), (w - 2, 29.5, d - 2), 1.0, 'faf1e2')
    for side in (-1, 1):
        dx = side * (w * 0.24)
        enamel((dx, 19.5, d / 2 - 0.4), (w * 0.42, 18.5, 2.6), 0.6, 'f3e6d1')
        # Brushed-brass bin cup pull
        tube([(dx - 5.5, 19.5, d / 2 + 0.8), (dx - 4.0, 21.2, d / 2 + 2.6),
              (dx + 4.0, 21.2, d / 2 + 2.6), (dx + 5.5, 19.5, d / 2 + 0.8)], 0.85, 'ddb36a', 'Brass', 7)
    timber((0, 34.6, 0.5), (w + 3, 2.6, d + 3), 1.0, 'ea9f68')
    # Piped blush-linen window cushion flush at Y = 42.0
    cushion((0, 38.8, 0.5), (w - 2, 6.4, d - 1), 2.8, 'e2998e', bulge=0.55, finish='Linen')
    welt(0, 41.4, 0.5, w - 3, d - 2, 4.0, 'f7ecdc', 0.52)
    emit('WindowSeat')


def build_pouf():
    r_max, top = 38.0, 30.0

    def cable_knit(u, v):
        ang = tau * u
        # v: 0 at floor -> 1 at top center (Y = 30.0)
        if v <= 0.68:
            t = v / 0.68
            profile = sin(pi * (0.12 + 0.78 * t)) ** 0.55
            twist = ang * 22 + t * 5.5
            rib = 0.85 * abs(cos(twist)) ** 0.7
            r = (r_max - 1.2) * profile + rib
            y = 0.5 + t * 25.5
            ao = 0.74 + 0.20 * (rib / 0.85) + 0.06 * t
        else:
            t = (v - 0.68) / 0.32
            rad_frac = 1.0 - t
            twist = ang * 22 + (1.0 + 0.4 * t) * 5.5
            rib = 0.55 * abs(cos(twist)) * rad_frac
            r = (r_max - 4.0) * rad_frac + rib
            gather = 0.9 * exp(-(rad_frac * 6.0) ** 2)
            y = 26.0 + (top - 26.0) * (1 - rad_frac ** 2.2) - gather
            ao = 0.86 + 0.12 * (1 - rad_frac) - 0.2 * gather
        return (r * cos(ang), y, r * sin(ang)), ao

    grid(64, 18, cable_knit, 'b7a3c8', 'Pile', 235, 42)
    lathe((0, top - 1.0, 0), [(0, 0.1), (0.4, 2.8), (1.0, 0)], 'efe4d4', 'Pile', 14)
    emit('Pouf')


def build_side_bench():
    w, d, top = 74.0, 168.0, 36.0
    for sz in (-1, 1):
        pz = sz * (d / 2 - 14)
        timber((0, 13.5, pz), (w - 10, 27.0, 6.0), 1.4, 'e49a64')
        cushion((0, 1.4, pz), (w - 12, 2.8, 6.6), 0.7, 'dcb268', finish='Brass')
    tube([(0, 10.0, -(d / 2 - 14)), (0, 10.0, d / 2 - 14)], 1.2, 'dcb268', 'Brass', 8)
    timber((0, 28.2, 0), (w - 2, 3.6, d - 2), 1.2, 'ea9f68')
    cushion((0, 32.8, 0), (w - 3, 6.4, d - 3), 2.8, 'eee1cc', bulge=0.55, finish='Linen')
    welt(0, 35.4, 0, w - 4, d - 4, 4.5, 'd4bfa2', 0.52)
    emit('SideBench')


def build_tea_table():
    rx, rz, top = 112.0, 66.0, 40.0
    # Twin fluted walnut drum pedestals with brushed-brass plinth rings
    for sx in (-1, 1):
        px = sx * 60.0
        lathe((px, 0, 0), [(0, 16.2), (2.4, 16.2), (2.8, 14.5)], 'dcb268', 'Brass', 28)
        lathe((px, 2.6, 0), [(0, 14.2), (32.0, 13.6), (33.0, 0)], 'e59b65', 'Walnut', 48, 24, 0.42)

    # Slatted oval walnut lower shelf (Y = 12.5) + books & woven rattan tray tucked underneath
    for iz in range(-3, 4):
        sz = iz * 6.8
        span = 148.0 * sqrt(max(0.1, 1 - (sz / 42.0) ** 2))
        oak_board((0, 12.5, sz), (span, 2.2, 4.4), 0.6, 'efb983')
    for idx, col in enumerate(('4d7268', 'b85b3c')):
        cushion((-24 + idx * 3, 15.2 + idx * 3.4, 2), (32 - idx * 2, 3.2, 23 - idx),
                0.45, col, tilt=(0, 0.14 * (idx - 0.5), 0), finish='Weave')
    welt(26, 14.2, -1, 30, 22, 5, 'CFA168', 0.75, 'Weave')
    cushion((26, 13.8, -1), (28, 1.4, 20), 0.5, '9c6e40', finish='Weave')

    # Oval beveled walnut tabletop rim (Y = 34.5..40.0) + inset cream travertine/stone deck flush at Y = 40.0
    def oval_rim(u, v):
        ang = tau * u
        prof = [(34.5, 0.84), (35.2, 0.98), (37.4, 1.0), (39.5, 1.0), (40.0, 0.87), (38.8, 0.85)]
        y, scale_r = prof[min(len(prof) - 1, round(v * (len(prof) - 1)))]
        return (rx * scale_r * cos(ang), y, rz * scale_r * sin(ang)), 0.86 + 0.14 * (y - 34.5) / 5.5

    grid(64, 5, oval_rim, 'eea46d', 'Walnut', 540, 14)
    # Brushed-brass oval inlay bead bordering the inset travertine deck
    tube([(rx * 0.86 * cos(tau * i / 56), top - 0.05, rz * 0.86 * sin(tau * i / 56)) for i in range(57)],
         0.52, 'e2b86e', 'Brass', 6)

    def oval_deck(u, v):
        ang = tau * u
        r_f = v * 0.855
        return (rx * r_f * cos(ang), top - 0.1, rz * r_f * sin(ang)), 0.97 - 0.04 * r_f

    grid(56, 6, oval_deck, 'faf1e2', 'Enamel', 190, 112, outward=(0, 1, 0))
    emit('TeaTable')


def build_floor_cushion(name, dye, pipe_dye, btn_dye):
    w, d, top = 108.0, 112.0, 32.0
    tufts = [(-0.36, -0.36), (0.36, -0.36), (-0.36, 0.36), (0.36, 0.36)]
    cushion((0, top * 0.5, 0), (w, top - 0.4, d), 8.5, dye, bulge=1.6, finish='Linen', tuft=True, tuft_pts=tufts)
    welt(0, top - 3.5, 0, w - 3, d - 3, 10.0, pipe_dye, 0.65)
    welt(0, 4.5, 0, w - 4, d - 4, 10.0, pipe_dye, 0.58)
    for tx, tz in tufts:
        lathe((tx * w * 0.5, top - 1.45, tz * d * 0.5),
              [(0, 0.1), (0.4, 3.0), (1.1, 2.7), (1.4, 0)], btn_dye, 'Linen', 14)
    # 4 pinched braided corner tassels
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = sx * (w / 2 - 3), sz * (d / 2 - 3)
            tube([(cx, top - 5, cz), (cx + sx * 3.5, top - 8, cz + sz * 3.5),
                  (cx + sx * 4.5, top - 13, cz + sz * 4.5)], 0.95, pipe_dye, 'Pile', 6)
    emit(name)


def rope_post(x, y, z, h, r):
    n_turns = max(4, round(h / 1.6))

    def rope(u, v):
        phase = tau * (v * n_turns - u)
        rad = r + 0.36 * cos(phase)
        return (x + rad * cos(tau * u), y + v * h, z + rad * sin(tau * u)), 0.77 + 0.22 * cos(phase)

    grid(18, n_turns * 3, rope, 'd4ad82', 'Weave', r * tau, h)
    for end in (y + 1.0, y + h - 1.0):
        hoop((x, end, z), r, '8c5e3c', 'Walnut', 1.05)


def build_bedroom_tower():
    # 78 x 78 base multi-tier bedroom sisal & bouclé cat condo (H = 144 cm)
    timber((0, 4.0, 0), (76, 8.0, 76), 2.2, 'e49a64')
    cushion((0, 9.2, 0), (73, 3.6, 73), 1.8, 'f3e5cf', finish='Pile')

    # Plush bouclé lower condo cubby with real square-to-circle cutout opening facing +Z
    cx, cz = -8.0, -4.0
    for sx in (-1, 1):
        cushion((cx + sx * 21.0, 30.0, cz), (4.0, 38.0, 42.0), 1.5, 'd8c2a6', finish='Pile')
    cushion((cx, 30.0, cz - 19.5), (44.0, 38.0, 3.5), 1.2, '7a5946', finish='Pile')
    cushion((cx, 12.5, cz), (42.0, 3.5, 38.0), 1.5, '8f6d58', finish='Pile')
    timber((cx, 50.0, cz), (50.0, 4.5, 46.0), 1.8, 'ea9f68')
    cushion((cx, 53.0, cz), (48.0, 3.6, 44.0), 1.8, 'f5e7d2', bulge=1.1, finish='Pile')

    def opening(u, v):
        a = tau * u
        rad = 12.5 + v * (min(21.0 / max(0.001, abs(cos(a))), 17.5 / max(0.001, abs(sin(a)))) - 12.5)
        return (cx + rad * cos(a), 30.0 + rad * sin(a), cz + 21.0), 0.70 + 0.28 * v

    grid(56, 3, opening, 'e8d4b7', 'Pile', 88, 16, outward=(0, 0, 1))
    grid(40, 2, lambda u, v: ((cx + 12.5 * cos(u * tau), 30.0 + 12.5 * sin(u * tau), cz + 21.0 - v * 8.0), 1 - 0.82 * v),
         '8c6e58', 'Weave')
    tube([(cx + 12.8 * cos(tau * i / 44), 30.0 + 12.8 * sin(tau * i / 44), cz + 21.2) for i in range(45)],
         1.35, 'f8ebd6', 'Pile', 7)

    # Wound sisal rope scratching posts & upper perches
    rope_post(19.0, 10.0, 10.0, 62.0, 7.6)
    rope_post(-16.0, 54.0, -8.0, 48.0, 7.2)
    rope_post(12.0, 76.0, 6.0, 56.0, 7.8)

    # Mid & upper cushioned perches
    for px, py, pz, pw, pd in [(16, 73, 8, 46, 44), (-14, 103, -6, 44, 42)]:
        timber((px, py - 1.2, pz), (pw, 4.2, pd), 1.8, 'ea9f68')
        cushion((px, py + 1.8, pz), (pw - 1.5, 3.6, pd - 1.5), 1.8, 'f6e8d3', bulge=1.2, finish='Pile')

    # Top crown fluted plush blush-cream donut cat nest at Y = 136
    lathe((12, 0, 6), [(131, 0), (132, 23), (135.5, 23), (136.5, 0)], 'e49a64', 'Walnut', 32)

    def nest(u, v):
        a, b = tau * u, tau * v
        folds = 0.5 * sin(a * 24 + 0.6 * cos(b)) + 0.3 * cos(a * 12)
        r = 20.5 + (6.8 + folds) * cos(b)
        return (12 + r * cos(a), 138.0 + (6.4 + folds) * sin(b), 6 + r * sin(a)), 0.74 + 0.20 * cos(b) + folds * 0.1

    grid(72, 14, nest, 'ecc2ba', 'Pile', 132, 44)
    lathe((12, 0, 6), [(135.5, 16), (138.5, 11), (139.2, 5), (138.0, 0)], 'f9efe0', 'Pile', 24)
    emit('BedroomTower')


def build_bookcase():
    w, d, h = 152.0, 46.0, 76.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            tapered_leg(sx * (w / 2 - 11), 0, sz * (d / 2 - 8), 12.0, 1.9, 3.2, sx * 2.0, sz * 1.2, 2.2)

    # Outer walnut bookcase frame + middle & bottom shelves (Y = 12..76)
    for y in (13.5, 43.5, 74.2):
        timber((0, y, 0), (w, 3.6, d), 1.3, 'ea9f68')
    for sx in (-1, 1):
        timber((sx * (w / 2 - 2.0), 44.0, 0), (4.0, 61.0, d - 1), 1.1, 'e49a64')
    timber((0, 44.0, 0), (3.4, 58.0, d - 4), 0.8, 'd98f59')

    # Assorted cloth-bound books + brass arch bookends across all 4 open bays
    palette = ['b85b42', '587a6c', 'd99589', 'b5a0c7', 'd8a25e', '3d5c54', 'c87855']
    for shelf_i, y_base in enumerate((15.3, 45.3)):
        for bay_s in (-1, 1):
            x_start = -w / 2 + 8.0 if bay_s < 0 else 5.0
            cur_x = x_start
            for b in range(7):
                seed = shelf_i * 17 + (bay_s + 1) * 5 + b
                bw = 3.6 + (seed % 3) * 0.9
                bh = 20.5 + ((seed * 3) % 5) * 1.3
                bd = 25.0 + (seed % 2) * 2.0
                col = palette[seed % len(palette)]
                cushion((cur_x + bw / 2, y_base + bh / 2, 1.0), (bw - 0.25, bh, bd), 0.45, col, finish='Weave')
                enamel((cur_x + bw / 2, y_base + bh / 2, 1.4), (bw - 1.0, bh - 1.4, bd - 0.8), 0.25, 'f5e9d4')
                cur_x += bw + 0.35
            # Brushed-brass arch bookend holding the row upright
            lathe((cur_x + 4.5, y_base, 1.0), [(0, 4.2), (1.0, 4.2), (9.5, 3.6), (10.5, 0)], 'dcb268', 'Brass', 18)

    # Ribbed ceramic vessel with dried botanical stems + stacked art book on top left
    cushion((-34, 77.8, 0), (28, 3.4, 21), 0.5, '5c7d71', tilt=(0, 0.12, 0), finish='Weave')
    lathe((-34, 79.5, 0), [(0, 4.6), (3, 6.8), (10, 6.4), (14, 3.4), (17, 3.8), (17.5, 2.8), (14, 2.4)],
          'e9cfb0', 'Glaze', 40, 20, 0.22)
    for k in range(5):
        a = k * 2.399
        tip = Vector((-34 + 8 * cos(a), 104 + 4 * sin(k * 1.7), 6 * sin(a)))
        root_v = Vector((-34, 94, 0))
        tube([root_v, tip], 0.35, '936b43', 'Weave', 4)
        for j in range(5):
            p = tip.lerp(root_v, 0.45 * j / 5)
            tube([p, p + Vector((2.2 * sin(j * 3.1), 4.2, 2.2 * cos(j * 3.1)))], 0.65, 'e2af72', 'Weave', 4)
    lathe((34, 76.0, 0), [(0, 6.4), (2, 7.6), (12, 8.6), (13.5, 9.0), (13.8, 7.8), (11, 7.4)],
          'c97a6b', 'Glaze', 36, 16, 0.2)
    emit('Bookcase')


build_window_seat()
build_pouf()
build_side_bench()
build_tea_table()
build_floor_cushion('FloorCushionSage', '7da392', 'f3e5cf', 'c46d5c')
build_floor_cushion('FloorCushionRose', 'de9387', 'f7ecdc', '759988')
build_bedroom_tower()
build_bookcase()


# -----------------------------------------------------------------------------
# 11. Bedroom Architectural Assets: Blush-Terracotta Curtains + Voile, Sash,
#     Walnut 6-Panel Door, Palm & Pothos Foliage
# -----------------------------------------------------------------------------

# Drawn blush-terracotta washed-linen curtains tied at the waist + translucent ivory voile sheers
for side in (-1, 1):
    def drape(u, v):
        gather = exp(-((v - 0.62) * 8) ** 2)
        a = tau * (u * 5.5 + 0.115 * sin(v * 6 + u * 4) + 0.06 * sin(u * 11 + side * 3 * v))
        pinch = sin(47 * v + 6 * u) * exp(-((v - 0.62) * 11) ** 2)
        x = side * (87 + gather * 7 + (u - 0.5) * (36 + v * 10 - 25 * gather))
        wave = sin(a) + 0.25 * cos(2 * a)
        y = 80 - 223 * v + (v ** 6) * (wave * 2.2 + 1.6 * sin(u * 7)) + 1.8 * pinch
        z = 12 + wave * (4.6 - 2.8 * gather) + 3 * v + pinch
        return (x, y, z), 0.78 + 0.21 * sin(a)

    grid(62, 42, drape, 'c9796b', 'Linen', 68, 222, outward=(0, 0, 1))
    for u_edge in (0, 1):
        tube([drape(u_edge, i / 42)[0] for i in range(43)], 0.62, 'e39e90', 'Linen', 5)
    for v_hem in (0.05, 0.972, 1.0):
        tube([drape(i / 62, v_hem)[0] for i in range(63)], 0.56, 'dca093', 'Linen', 5)
    for strand in (-1, 1):
        tube([(side * (94 + 12 * cos(tau * i / 36)), -56 + strand * 0.85 + 2 * cos(tau * i / 36),
               14 + 4.2 * sin(tau * i / 36)) for i in range(37)], 0.92, 'e8c28a', 'Weave', 6)
    for k in range(2):
        end = (side * (97 + k * 4), -70 - 5 * k, 20)
        tube([(side * 94, -56, 18), (side * 97, -61, 20), end], 0.82, 'dfb579', 'Weave', 5)
        for j in range(8):
            tube([end, (end[0] + 2 * cos(j * tau / 8), end[1] - 9, end[2] + 2 * sin(j * tau / 8))],
                 0.64, 'f0cc94', 'Weave', 4)

    def voile(u, v):
        a = tau * (4 * u + 0.045 * sin(v * 6 + u * 4))
        x = side * (53 + 28 * u + 6 * v + 4 * sin(v * pi))
        return (x, 77 - 219 * v + (v ** 8) * sin(a), 6.7 + 1.94 * sin(a)), 0.88 + 0.11 * sin(a)

    grid(40, 18, voile, 'fff6e4', 'Voile', 50, 220, outward=(0, 0, 1))
    for i in range(6):
        rx = side * (72 + 6 * i)
        tube([(rx, 80 + 3 * cos(tau * j / 12), 6 + 4 * sin(tau * j / 12)) for j in range(13)],
             0.58, 'd8ad64', 'Brass', 6)
emit('Curtains')


def leaves(base, count, length):
    for i in range(count):
        angle = i * 2.399
        rad = Vector((cos(angle), 0, sin(angle)))
        tang = Vector((-sin(angle), 0, cos(angle)))
        up = Vector((0, 1, 0))
        stem = Vector((0, base, 0))
        start = stem + length * (rad * (0.22 + 0.24 * sin(i * 4) ** 2) + up * (0.5 + i / count))
        tube([stem, (start + stem) * 0.5 - rad * 0.8, start], length * 0.026, '58733b', 'Foliage', 5)

        def leaf(u, v):
            t = 2 * u - 1
            width = (sin(pi * v) ** 0.68) * (1 + 0.2 * sin(v * 5))
            curve = 0.52 * sin(v * pi) - v * (0.55 - i / count * 0.8) + abs(t) * width * 0.15
            point = start + length * (rad * v + tang * (t * width * 0.37) + up * curve)
            return point, (0.70 + 0.28 * v + 0.2 * abs(t)) if abs(t) > 0.01 else 1.38

        grid(6, 9, leaf, ['4d7339', '3a633c', '799443', '486e3e'][i % 4], 'Foliage')


leaves(12, 15, 8.4)
emit('Pothos')
leaves(38, 24, 23.5)
emit('Palm')

# Recessed 9 cm 6-lite painted casement window sash
for side in (-1, 1):
    enamel((72 * side, 0, -4), (4.5, 138, 11), 0.8)
    enamel((0, 67 * side, -4), (144, 4.5, 11), 0.8)
    enamel((0, 23 * side, -6.1), (142, 2.6, 5.5), 0.52)
    enamel((0, 23 * side, -3.3), (142, 1.3, 1.5), 0.35)
    enamel((69.5 * side, 0, -6.6), (1.6, 130, 4.5), 0.5, 'e5d7c1')
    for y in (-65, 65):
        enamel((36 * side, y, -6.6), (69, 1.6, 4.5), 0.5, 'e5d7c1')
enamel((0, 0, -5.4), (5.5, 132, 7.2), 0.7)
enamel((0, 0, -1.6), (3.2, 132, 1.5), 0.45)
emit('Sash')

# Six-panel solid American walnut bedroom door (103 x 221 cm)
timber((0, 111, 0.8), (103, 221, 1.4), 0.4, '946c50')
for side in (-1, 1):
    timber((side * 45, 111, 2.7), (13, 220, 3), 0.55, 'ffc18e')
    for y, h in [(43, 51), (109, 57), (179, 59)]:
        x = 21.2 * side
        timber((x, y, 2.1), (32.6, h, 1.4), 0.5, 'd99e73')
        timber((x, y, 3.0), (26, h - 7, 2.1), 1.0, 'f2b688')
        for sign in (-1, 1):
            timber((x + 15.5 * sign, y, 3.1), (1.6, h, 1.8), 0.52, 'ffd2a0')
            timber((x, y + sign * (h / 2 - 0.75), 3.1), (30, 1.5, 1.8), 0.52, 'ffd2a0')
timber((0, 111, 2.65), (9, 220, 3), 0.5)
for y, h in [(9, 16), (74.5, 10.5), (143.5, 10.5), (215, 12)]:
    timber((0, y, 2.7), (77, h, 3), 0.5, 'ffbf88')
emit('Door')

bpy.ops.export_scene.gltf(
    filepath=str(out_models / 'interior.glb'),
    export_format='GLB',
    export_vertex_color='ACTIVE',
    export_all_vertex_colors=True,
    export_yup=True,
    export_cameras=False,
    export_lights=False,
)
print('Exported bedroom rug-color.webp and interior.glb successfully.')

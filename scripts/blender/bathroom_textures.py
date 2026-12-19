"""Build the tiling bathroom surfaces in public/textures/bathroom.

blender -b --factory-startup --python-exit-code 1 --python scripts/blender/bathroom_textures.py -- <scans>

<scans> holds the 2K JPG Poly Haven maps terry_cloth-{color,normal,rough}.jpg and
teak_veneer-{color,normal,rough}.jpg. The marble and glazed tiles are procedural.
"""
import bpy
import sys
import numpy as np
from pathlib import Path

scans = Path(sys.argv[sys.argv.index('--') + 1])
out = Path(__file__).resolve().parents[2] / 'public/textures/bathroom'
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(1207)


def save(name, image, quality=88):
    """Rows run top to bottom. Pass sRGB or linear data as it should be stored."""
    if image.ndim == 2:
        image = np.repeat(image[..., None], 3, 2)
    h, w = image.shape[:2]
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(image, 0, 1)
    tex = bpy.data.images.new(name, w, h)
    tex.colorspace_settings.name = 'Non-Color'
    tex.pixels.foreach_set(rgba[::-1].ravel())
    tex.filepath_raw = str(out / (name + '.webp'))
    tex.file_format = 'WEBP'
    tex.save(quality=quality)
    print(name, (out / (name + '.webp')).stat().st_size)


def load(name, size):
    tex = bpy.data.images.load(str(scans / name))
    tex.colorspace_settings.name = 'Non-Color'
    tex.scale(size, size)
    data = np.empty(size * size * 4, np.float32)
    tex.pixels.foreach_get(data)
    return data.reshape(size, size, 4)[::-1, :, :3].copy()


def noise(n, scale, falloff=2.0, aspect=1.0):
    """Periodic fractal noise, zero mean and unit deviation. `scale` is cycles per image."""
    fy = np.fft.fftfreq(n)[:, None] * n
    fx = np.fft.rfftfreq(n)[None, :] * n
    f = np.hypot(fx * aspect, fy / aspect)
    spectrum = np.fft.rfft2(rng.standard_normal((n, n)))
    spectrum *= np.maximum(f, scale) ** -falloff * (f > 0) * np.exp(-(scale / 6 / np.maximum(f, 1e-3)) ** 2)
    field = np.fft.irfft2(spectrum, s=(n, n))
    return ((field - field.mean()) / field.std()).astype(np.float32)


def warp(field, dx, dy):
    n = field.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    return sample(field, x + dx, y + dy)


def sample(field, x, y):
    """Bilinear lookup with wrap-around."""
    n = field.shape[0]
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    u, v = x - xi, y - yi
    if field.ndim == 3:
        u, v = u[..., None], v[..., None]
    a, b, c, d = (field[(yi + j) % n, (xi + i) % n] for j, i in ((0, 0), (0, 1), (1, 0), (1, 1)))
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v


def normals(height, strength):
    """OpenGL tangent normals from a periodic height field in pixel units."""
    dx = (np.roll(height, 1, 1) - np.roll(height, -1, 1)) * strength * .5
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength * .5
    n = np.stack([dx, dy, np.ones_like(dx)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * .5 + .5


def shrink(image, k):
    h, w = image.shape[0] // k, image.shape[1] // k
    return image[:h * k, :w * k].reshape(h, k, w, k, *image.shape[2:]).mean((1, 3))


def carrara(n, veins):
    """Returns (albedo, vein depth). Soft clouds crossed by two directions of feathered veins."""
    push = [noise(n, 2.2, 2.3) * n * .032 for _ in range(2)]
    cloud = warp(noise(n, 2.5, 1.9), *push)
    depth = np.zeros((n, n), np.float32)
    for cycles, width, weight in veins:
        ridge = warp(noise(n, cycles, 2.35), push[0] * 1.3, push[1] * 1.3)
        mask = np.clip(.62 + .55 * noise(n, 2.2, 2.2), 0, 1)
        depth += weight * mask * (np.exp(-np.abs(ridge) / width) + .33 * np.exp(-np.abs(ridge) / (width * 7)))
    depth = np.clip(depth, 0, 1)
    grain = noise(n, 60, .6)
    light = .905 + .022 * cloud + .006 * grain
    stone = np.stack([light * 1.0, light * .998, light * .985], -1)
    ink = np.array([.50, .535, .55], np.float32)
    return stone * (1 - depth[..., None] * .74) + ink * depth[..., None] * .74, depth


# ------------------------------------------------------------------------------------------
# Floor: clipped-corner Carrara squares around sea-green glass cabochons, 8 x 8 tiles.
# ------------------------------------------------------------------------------------------
N, K = 2048, 8
slab, slab_depth = carrara(N, [(3, .045, .8), (6, .03, .5), (13, .035, .3)])
cell = N // K
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
col, row = (xx // cell).astype(int), (yy // cell).astype(int)
u, v = (xx % cell) / cell - .5 + .5 / cell, (yy % cell) / cell - .5 + .5 / cell

color = np.zeros((N, N, 3), np.float32)
height = np.zeros((N, N), np.float32)
rough = np.zeros((N, N), np.float32)

# Signed distance (in tile widths) to the octagon edge, then to the cabochon edge.
clip = .155
square = .5 - np.maximum(np.abs(u), np.abs(v))
octagon = np.minimum(square, (1 - clip - np.abs(u) - np.abs(v)) / 2 ** .5)
du, dv = .5 - np.abs(u), .5 - np.abs(v)
dot = (clip - du - dv) / 2 ** .5

for j in range(K):
    for i in range(K):
        at = (row == j) & (col == i)
        turn = rng.integers(4) * np.pi / 2
        ox, oy = rng.uniform(0, N, 2)
        uu, vv = u[at] * cell * 1.25, v[at] * cell * 1.25
        sx = ox + uu * np.cos(turn) - vv * np.sin(turn)
        sy = oy + uu * np.sin(turn) + vv * np.cos(turn)
        tone = 1 + rng.normal(0, .022)
        warm = rng.normal(0, .008)
        color[at] = sample(slab, sx, sy) * np.array([1 + warm, 1, 1 - warm]) * tone
        tilt = rng.normal(0, .55, 2)
        height[at] = u[at] * tilt[0] + v[at] * tilt[1] - .18 * sample(slab_depth, sx, sy)
        rough[at] = .2 + rng.normal(0, .02)

grain = noise(N, 24, 1.4)
glass = np.roll(noise(N, 10, 1.8), 37, 0)
node = ((xx + cell / 2) // cell % K).astype(int) + K * ((yy + cell / 2) // cell % K).astype(int)
tone = rng.normal(1, .1, K * K)[node]
jade = np.array([.235, .455, .43], np.float32) * (tone * (1 + .07 * glass))[..., None]
joint = .0085
stone_edge = np.clip((octagon - joint) / .012, 0, 1)
glass_edge = np.clip((dot - joint) / .012, 0, 1)
grout = np.array([.70, .70, .67], np.float32) * (1 + .035 * grain)[..., None]
is_dot = glass_edge > 0
is_stone = stone_edge > 0
color = np.where(is_dot[..., None], jade, np.where(is_stone[..., None], color, grout))
edge = np.where(is_dot, glass_edge, stone_edge)
color *= (.8 + .2 * edge ** .5)[..., None]
bevel = np.sin(np.clip(edge, 0, 1) * np.pi / 2)
height = (height + .02 * grain) * edge + bevel * 5.5
rough = np.where(is_dot, .09 + .02 * glass, np.where(is_stone, rough + .015 * grain, .82)) + (1 - edge) * .1
save('floor-color', color, 90)
save('floor-normal', shrink(normals(height, 1.05), 2), 92)
save('floor-roughness', shrink(rough, 4), 88)

# ------------------------------------------------------------------------------------------
# Wall: hand-cut zellige. Every tile has its own tilt, waviness, chipped edge and glaze pool.
# ------------------------------------------------------------------------------------------
N, K = 1024, 8
cell = N // K
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
edge_x, edge_y = noise(N, 14, 3.6) * 1.0, noise(N, 14, 3.6) * 1.0
px, py = (xx + edge_x) % N, (yy + edge_y) % N
col, row = (px // cell).astype(int), (py // cell).astype(int)
u, v = (px % cell) / cell - .5, (py % cell) / cell - .5
index = row * K + col
ripple = noise(N, 12, 2.4)
pit = noise(N, 90, 1.0)
glaze = noise(N, 7, 2.2)
palette = np.array([[.49, .665, .635], [.44, .62, .60], [.555, .71, .675], [.40, .585, .575],
                    [.60, .735, .70], [.47, .635, .625], [.52, .68, .64]], np.float32)
pick = palette[rng.integers(len(palette), size=K * K)] * rng.normal(1, .035, (K * K, 1))
tile = pick[index]
tilt = rng.normal(0, 1, (K * K, 2))
d = np.minimum(.5 - np.abs(u), .5 - np.abs(v)) * cell
d = np.where((np.abs(u) > .5 - .03) & (np.abs(v) > .5 - .03),
             d - np.maximum(0, .03 * cell - np.hypot(.5 - np.abs(u), .5 - np.abs(v)) * cell) * .5, d)
edge = np.clip((d - 1.5) / 5.5, 0, 1)
pool = np.clip(.5 + .32 * glaze - .5 * (edge < .6), 0, 1)
tile = tile * (.93 + .12 * pool)[..., None] * (1 - .16 * (1 - edge) ** 1.5)[..., None]
tile = tile * (1 - .18 * np.clip(pit - 2.4, 0, 1))[..., None]
mortar = np.array([.77, .75, .70], np.float32) * (1 + .03 * pit)[..., None]
face = edge > 0
height = np.where(face, 5.2 * np.sin(edge * np.pi / 2) + ripple * .85 * edge
                  + (u * tilt[index, 0] + v * tilt[index, 1]) * 3.2, 0)
save('zellige-color', np.where(face[..., None], tile, mortar), 90)
save('zellige-normal', normals(height, .62), 92)
save('zellige-roughness', shrink(np.where(face, .13 + .035 * glaze + .25 * (1 - edge), .88), 2), 88)

# ------------------------------------------------------------------------------------------
# Countertop slab with a few broad veins.
# ------------------------------------------------------------------------------------------
slab, depth = carrara(1024, [(1.6, .05, 1.0), (3.5, .028, .75), (9, .03, .35)])
gold = np.exp(-np.abs(warp(noise(1024, 2, 2.3), glaze * 14, ripple * 14)) / .022)
save('slab-color', slab * (1 - gold[..., None] * np.array([.03, .085, .18])), 90)
save('slab-roughness', shrink(.13 + .1 * depth, 2), 86)

# ------------------------------------------------------------------------------------------
# Scans: terry is neutralised so vertex colour can dye it. Teak keeps its own colour.
# ------------------------------------------------------------------------------------------
terry = load('terry_cloth-color.jpg', 1024) @ np.array([.2126, .7152, .0722], np.float32)
terry = terry / terry.mean()
save('terry-color', np.clip(.82 * terry ** 1.7, 0, 1), 84)
save('terry-normal', load('terry_cloth-normal.jpg', 1024), 88)
save('terry-roughness', load('terry_cloth-rough.jpg', 512), 82)
save('teak-color', load('teak_veneer-color.jpg', 1024), 88)
save('teak-normal', load('teak_veneer-normal.jpg', 1024), 86)
save('teak-roughness', load('teak_veneer-rough.jpg', 512), 82)

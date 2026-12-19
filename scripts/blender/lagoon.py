"""Make a periodic ripple tile for Water Park with numpy, scipy and Pillow.
Run with Python 3, separately from the Blender model export.
"""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image

out = Path(__file__).resolve().parents[2] / 'public/textures/waterpark'
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(486)
size = 512
y, x = np.mgrid[:size, :size]


def noise(sigma):
    field = gaussian_filter(rng.standard_normal(x.shape), sigma, mode='wrap')
    return field / field.std()


# Slope of wind-driven wavelets, sampled twice in opposite directions in GLSL.
height = noise((6, 11)) * 8 + noise((3, 6)) * 1.8 + noise((1.4, 3)) * .55
def slope(h, axis):
    return (np.roll(h, -1, axis) - np.roll(h, 1, axis)) * .5


# Refract a grid of rays onto the sand. Accumulate their footprints with
# bilinear weights so folds in the wave surface focus into bright filaments.
swell = noise(10) * 80 + noise(5) * 8
u, v = x - slope(swell, 1), y - slope(swell, 0)
light = np.zeros_like(swell)
for i in (0, 1):
    for j in (0, 1):
        a, b = np.floor(u).astype(int) + i, np.floor(v).astype(int) + j
        np.add.at(light, (b % size, a % size), (1 - abs(u-a)) * (1 - abs(v-b)))
light = gaussian_filter(light, .96, mode='wrap')
foam = sum(noise(2**k) * (.77**k) for k in range(6))
tile = np.stack([.5 + slope(height, 1)*.23, .5 + slope(height, 0)*.18,
                 light*.22, .5 + foam*.115], axis=-1)
Image.fromarray((tile.clip(0, 1)*255).astype('uint8')).save(out/'ripples.webp', lossless=True)

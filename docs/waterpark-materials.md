# Water Park lighting and materials

[Small match on High](waterpark/match.jpg) · [Waterfall detail on High](waterpark/falls.jpg) · [Large course on Medium](waterpark/large.jpg)

The 3D scene uses a beach panorama for ambient light and reflections. A warm directional light casts shadows across the decks, slides and lagoon. Its direction also drives the water highlights. Medium and High sample the sun shadow map on the water. High additionally uses the living room's contact shading pass. Low keeps the baked vertex shading and HDR environment.

The shader samples two drifting wave fields. The ripple tile packs horizontal slopes into red and green, refracted light intensity into blue and foam noise into alpha. Treat it as linear data. The lagoon mesh and beach share a shoreline profile. The slide outlets follow the ends of the Blender flumes. The slides and beach are scenery outside the buoy line. Obstacle sizes, docks, rapids and boat physics come from the existing arena definitions.

## Regenerating assets

Run from the repository root with Blender 5.3. The ripple generator runs separately in Python 3 with NumPy, SciPy and Pillow.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/waterpark.py
python3 scripts/blender/lagoon.py
```

The [Blender generator](../scripts/blender/waterpark.py) exports [resort.glb](../public/models/waterpark/resort.glb) in game centimetres, with Y up and Z toward the camera. Keep the mesh and material names, local origins, UVs and vertex colours intact. [WaterParkAssets](../src/render3d/waterparkAssets.ts) binds the scanned materials, instances the heliconias and animates water inside the chutes. The arena waits for the GLB, images and HDR before the first frame.

## Local material sources

The following files are derived from [Poly Haven CC0 assets](https://polyhaven.com/license). The colour maps use sRGB. Normals and roughness use linear data.

| Files | Source | Contributors |
| --- | --- | --- |
| waterpark/beach.hdr | [Spiaggia di Mondello](https://polyhaven.com/a/spiaggia_di_mondello) | Andreas Mischok |
| waterpark/rock-* | [Rock Face](https://polyhaven.com/a/rock_face) | Greg Zaal and Dario Barresi |
| waterpark/sand-color.webp | [Coast Sand 01](https://polyhaven.com/a/coast_sand_01) | Rob Tuytel |
| treehouse/cedar-* | [Rough Wood](https://polyhaven.com/a/rough_wood) | Rob Tuytel |

The HDR uses the 1K Radiance file. The stone and sand maps use the 1K JPEGs resized to 768 px, with roughness at 512 px. Before WebP encoding, multiply the rock diffuse RGB channels by (1.85, 2.39, 3.04) and sand by (1.72, 1.73, 1.70), clipping to 255. This lightens the sand and neutralizes the red stone for tinting at the waterline.

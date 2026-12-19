# Bedroom lighting and materials

The 3D Cozy Bedroom (`bedroom`) uses local Poly Haven PBR materials, sculpted Blender furniture meshes, an indoor HDR panorama, and recessed casement window sunlight projectors matching the living room pipeline.
Add `?bedroom=classic` to the page URL before launching a match to compare the procedural fallback treatment.

## Asset sources

All source maps are [Poly Haven CC0 assets](https://polyhaven.com/license), shared from `public/textures/living-room` alongside the bedroom rug derivative in `public/textures/bedroom`.

| Files | Original | Author |
| --- | --- | --- |
| oak-* | [Oak Wood Planks](https://polyhaven.com/a/oak_wood_planks) | Dimitrios Savva |
| plaster-* | [White Plaster 02](https://polyhaven.com/a/white_plaster_02) | Rob Tuytel |
| linen-* | [Rough Linen](https://polyhaven.com/a/rough_linen) | colormass and Rico Cilliers |
| wool-normal.webp, wool-roughness.webp, bedroom/rug-color.webp | [Wool Boucle](https://polyhaven.com/a/wool_boucle) | colormass and Rico Cilliers |
| reading_room_1k.hdr | [Reading Room](https://polyhaven.com/a/reading_room) | Greg Zaal |
| walnut-* | [American Walnut Veneer](https://polyhaven.com/a/american_walnut_veneer) | Jenelle van Heerden |
| garden-west.webp, garden-east.webp | [Autumn Park](https://polyhaven.com/a/autumn_park) | Sergej Majboroda |

`public/textures/bedroom/rug-color.webp` derives its wool boucle yarn luminance from the `wool_boucle` scan and weaves a warm cream diamond-trellis field framed by dusty-terracotta diagonal twill and beaded sage borders, while tiling `wool-normal.webp` and `wool-roughness.webp` across the 1.45 cm raised 3D rug.

## Furniture and golden-hour lighting

Regenerate both `public/textures/bedroom/rug-color.webp` and `public/models/bedroom/interior.glb` from the repository root using Blender 5.3:

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/bedroom.py
```

The script builds all 25 named bedroom furniture and trim assets in centimetres (Y-up, facing +Z):
- `BedSmall` and `BedLarge` (channel-tufted walnut headboard with brass finials, 6-legged walnut platform frame, mattress, propped Euro backrest shams, cylindrical bolster, box-quilted blush-terracotta washed-linen duvet, percale turn-down sheet cuff, and draped sage waffle-knit throw with 36 hanging yarn tassels)
- `Nightstand`, `LampSage`, `LampRose`, `BedsideLeft` (cloth-bound books, silk bookmark, stoneware mug & coaster), and `BedsideRight` (twin-bell brass & terracotta alarm clock & fluted water carafe)
- `Wardrobe` (double woven-cane doors, lower cedar drawer, seagrass storage basket & folded spare blankets on top)
- `Vanity` (splayed walnut & brass legs, three honey-oak drawers, swiveling arched brass mirror, brass perfume tray, flacons & ceramic pot) and `VanityStool`
- `Dresser` (6 east-facing drawers & fringed linen runner), `FloorPlantLamp` (fluted stoneware pot on walnut cross-stand + pleated floor reading lamp), and `Screen` (3-panel articulated walnut & woven-cane folding screen)
- `BedBench` (5-button tufted oatmeal-linen bench), `BlanketTrunk` (walnut & cane cedar chest with padded sage cushion & straps), `CatLounger` (bouclé donut cat bed), and `Ottoman` (pleated round ottoman)
- Large-bedroom furnishings: `WindowSeat`, `Pouf` (cable-knit), `SideBench`, `TeaTable` (fluted oval double-pedestal table), `FloorCushionSage`, `FloorCushionRose`, `BedroomTower` (multi-tier sisal & bouclé cat condo), and `Bookcase`
- Architectural assets: `Curtains` (blush-terracotta tied linen drapes + translucent `Voile` sheers), `Sash` (9 cm recessed 6-lite casement sash), `Door` (6-panel walnut door), `Palm`, and `Pothos`

The north wall cuts out two recessed casement openings via `windowWall`, baking corner, cornice, and curtain-gather shading into vertex colors. Two `windowSun` gobo spotlights project 6-pane golden sunlight and cast 512 px shadow maps on High quality, complemented by three warm `PointLight` bulbs inside the two bedside lamps and the east reading floor lamp. High quality applies short-range screen-space ambient occlusion (`makeRoomAoPass`) before bloom, and `BedroomPhoto` tracks all textures, the HDR environment, and GLB replacements through `loadState` before the first arena frame is revealed.

Walkable furniture tops align directly to gameplay `surfaceHeight` values (`46 cm` bed, `54 cm` dresser, `42 cm` window seat, `40 cm` blanket trunk and tea table, `36 cm` bed-end and side benches, `34 cm` vanity stool, `32 cm` floor cushions, and `30 cm` cat lounger, ottoman, and poufs), while `getArenaSurfaceY` elevates floor-level cats and contact shadows by `1.45 cm` across the 3D woven area rug.

## In-engine renders

### Small bedroom (High)

![Photorealistic golden-hour bedroom, High](bedroom/finish.jpg)

| Bed, lamps and upholstery | Windows, vanity and walnut door |
| --- | --- |
| ![Layered bed, tufted headboard and bedside lamps](bedroom/finish-bed.jpg) | ![Vanity mirror, casement window and walnut door](bedroom/finish-vanity-door.jpg) |
| ![Cane wardrobe, casement window and dresser](bedroom/finish-wardrobe-window.jpg) | ![Woven wool rug, tufted bench, rattan screens and trunk](bedroom/finish-rug-bench.jpg) |

### Large bedroom

![Large bedroom overview, Medium](bedroom/finish-large.jpg)

![Large bedroom sitting nook, cat towers and bookcases, High](bedroom/finish-large-nook.jpg)

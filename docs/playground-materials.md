# Playground lighting and materials

The 3D Purr Playground (`playground`) uses local Poly Haven PBR materials, sculpted Blender furniture and architectural meshes, an indoor HDR panorama, and a recessed 3-bay 9-lite bay window sunlight projector matching the Living Room and Bedroom pipeline.
Add `?playground=classic` to the page URL before launching a match to compare the procedural fallback treatment.

## Asset sources

All source maps are [Poly Haven CC0 assets](https://polyhaven.com/license), shared from `public/textures/living-room`.

| Files | Original | Author |
| --- | --- | --- |
| oak-* | [Oak Wood Planks](https://polyhaven.com/a/oak_wood_planks) | Dimitrios Savva |
| plaster-* | [White Plaster 02](https://polyhaven.com/a/white_plaster_02) | Rob Tuytel |
| linen-* | [Rough Linen](https://polyhaven.com/a/rough_linen) | colormass and Rico Cilliers |
| wool-normal.webp, wool-roughness.webp | [Wool Boucle](https://polyhaven.com/a/wool_boucle) | colormass and Rico Cilliers |
| reading_room_1k.hdr | [Reading Room](https://polyhaven.com/a/reading_room) | Greg Zaal |
| walnut-* | [American Walnut Veneer](https://polyhaven.com/a/american_walnut_veneer) | Jenelle van Heerden |
| garden-west.webp | [Autumn Park](https://polyhaven.com/a/autumn_park) | Sergej Majboroda |

## Furniture and golden-hour lighting

Regenerate `public/models/playground/interior.glb` from the repository root using Blender 5.3:

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/playground.py
```

The script builds all 27 named Purr Playground furniture, dynamic hardware, and architectural trim assets in centimetres (Y-up, facing +Z South):
- `SkyPerchWest` and `SkyPerchEast`: 192 cm trampoline-only watchtowers with helically-wound sisal core columns, splayed tapered birch legs with brass ferrules, dual felt-trimmed collar decks, brushed brass gallery bands, stitched target bullseye cushions, and turned brass corner flagpoles with waving linen pennants
- `CatTreeTopWest`, `CatTreeTopEast`, `CatTreeMid`, and `CatTreeStep`: stepped multi-tier birch & bouclé cat towers (`0 -> 46 -> 94 -> 140 cm`) with wound sisal rope posts, real 3D recessed cat-ear archway condos with interior cushions, tufted lookout decks, and curved birch-and-brass lookout hoops
- `CastleSmall`, `CastleLarge`, and `CastleStep`: 2-story corrugated kraft cardboard cat castles (`94 cm`) and stepping cubes (`46 cm`) with real 3D recessed cat-ear archways and circular porthole cutouts, kraft packing tape strips, birch mid-floor cornice trim, castle merlons, mini front linen bunting, and tufted eucalyptus-sage rooftop landing pads
- `LoftDeckNorth`, `LoftDeckSouth`, and `LoftStep`: open-air birch stilt tunnel docking lofts (`94 cm`) with tapered brass-ferrule columns, mortised tie-rails, diagonal X-braces, and matching birch cat-stair ottomans (`46 cm`)
- `PlushBedSmall` and `PlushBedLarge`: tufted dusty-terracotta washed-linen lounge sofa-beds (`44 cm`) with rolled pleated bolsters, quilted cream & honey-ochre pads, and a sculpted eucalyptus-teal fish pillow
- Large-arena props: `PawCushion` (tufted circular wool-bouclé pouf with 3D stitched coral paw pads & toe beans) and `PlayBox` (corrugated kraft play crate with recessed circular peep-hole)
- Dynamic terrain hardware: `HammockFrame` (steam-bent birch hoop, 4 splayed legs with brass ferrules & bolts, and 12 stitched canvas tension loops) paired with animated PBR woven-canvas trampoline mats, and `TunnelStilt` (birch A-frame curved saddle cradles with brass carriage bolts) supporting the live-deforming quilted corduroy-linen striped 3D cat tunnels
- Architectural & wall details: `BaySash` (9 cm recessed 3-bay 9-lite white enamel sash & deep birch sill), `BayCurtains` (pleated terracotta-ochre linen drapes, braided jute tie-backs, tassels, wooden rod & translucent `Voile` sheers), `HexCubbies`, `Pegboard` (dowel pegs, shelf with helically-wound yarn balls & feather teaser wand), `BuntingSmall` / `BuntingLarge`, `PetGate` (turned-spindle cream-enamel safety gates), `CatGrassCoral` / `CatGrassMint`, `HallPalm`, and `WallSconce`

The north wall cuts out the recessed bay window opening via `windowWall`, baking corner, cornice, and curtain ambient occlusion into vertex colors, framed by mitered `panelMoulding` wainscoting panels and inlaid walnut & brass doorway thresholds. A 3×3 perspective-projected `bayWindowSun` gobo spotlight casts golden-hour sunlight shafts and a 512 px shadow map on High quality, complemented by a subtle volumetric sunbeam shaft, warm sconce `PointLight` pools, `reading_room_1k.hdr`, and short-range screen-space AO (`makeRoomAoPass`). `PlaygroundPhoto` tracks all textures, HDRI, and GLB replacements through `loadState` so `prepareScene` holds the loading/VS cover until the full scene is ready.

## In-engine renders

### Small playground (High)

![Photorealistic golden-hour Purr Playground, High](playground/finish.jpg)

| Bay window and Sky Sniper Towers | Cardboard Cat Castle, Plush Bed and Hammocks |
| --- | --- |
| ![Recessed 3-bay window, drapes and towers](playground/finish-window.jpg) | ![2-story cardboard castle, lounge bed and hammocks](playground/finish-castle-bed.jpg) |
| ![West cat tree, hexagon cubbies and tunnel](playground/finish-west.jpg) | ![East cat tree, pegboard and rising tunnel loft](playground/finish-east.jpg) |

### Large playground

![Large Purr Playground overview, Medium](playground/finish-large.jpg)

![Large Purr Playground center castle, plush bed and 4 hammocks, High](playground/finish-large-detail.jpg)

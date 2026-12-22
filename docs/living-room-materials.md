# Living room lighting and materials

The default 3D living room uses local PBR materials and an indoor HDR panorama.
Add `?livingRoom=classic` to the page URL before launching a match to compare the
previous procedural treatment. Other arenas keep their existing environment.

## Asset sources

All source maps are [Poly Haven CC0 assets](https://polyhaven.com/license).
The files in `public/textures/living-room` are game-ready derivatives.

| Files | Original | Author |
| --- | --- | --- |
| oak-* | [Oak Wood Planks](https://polyhaven.com/a/oak_wood_planks) | Dimitrios Savva |
| plaster-* | [White Plaster 02](https://polyhaven.com/a/white_plaster_02) | Rob Tuytel |
| linen-* | [Rough Linen](https://polyhaven.com/a/rough_linen) | colormass and Rico Cilliers |
| wool-* | [Wool Boucle](https://polyhaven.com/a/wool_boucle) | colormass and Rico Cilliers |
| reading_room_1k.hdr | [Reading Room](https://polyhaven.com/a/reading_room) | Greg Zaal |
| walnut-* | [American Walnut Veneer](https://polyhaven.com/a/american_walnut_veneer) | Jenelle van Heerden |
| garden-west.webp, garden-east.webp | [Autumn Park](https://polyhaven.com/a/autumn_park) | Sergej Majboroda |
| television.webp | [Lakeside Sunrise](https://polyhaven.com/a/lakeside_sunrise) | Greg Zaal and Jarod Guest |

The color maps are sRGB. The OpenGL normals and roughness are linear data.
Oak uses a 400 cm repeat of 24 staggered rows cut from the scan. Linen is neutralized for tinting and plaster is
lightened. The rug albedo uses the wool luminance with a new woven border,
so only its normal and roughness maps repeat. The panorama uses Three.js
environment prefiltering. The window projectors share the dimensions of the modeled windows.
High quality adds a 512 px shadow map for each projector. The two windows
use different static crops of the park panorama. The TV uses a separate
still image. Neither of these panorama sources contributes to indoor lighting.

## Furniture and sunset lighting

Regenerate the local GLB from the repository root using Blender 5.3.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/living_room.py
```

The script builds the seating, drapes, shelf contents, vase, foliage, lamps,
TV console, glass table frame, cat tower, scratching post, door, window
sashes and tonearm in centimetres. Its Y-up export faces +Z.
Keep the node and material names
intact. Three.js uses them to place instances and bind the linen and walnut
textures. The models share geometry and vertex colors. The turntable arm
stays fixed while the record spins. Small warm lights illuminate the end tables.

The north wall uses two openings sized from the same casement dimensions
as the sunset projectors. Each sash sits in front of a pane recessed 9 cm.
The painted wall frames have a stepped cross section. Vertex colors soften
the light under the cornice and behind the drapes, including on Low.

High quality applies short-range ambient occlusion before bloom. The same
pass reconstructs the glass surface from depth and traces reflections of nearby
visible objects above the coffee table. The reflection fades near the edge
of the viewport and beyond 110 cm. Medium and Low use HDR reflections only.

The renderer waits for the GLB replacements, texture images, environment and
current cat rigs before drawing the arena. The VS screen or loading cover stays
up through the first draw. If an asset fails, the error screen offers a full
reload. Use `?test=1` with the network throttled to check the transition. The
simulation clock should still be at zero when the first frame is revealed.

Seat centres measure 46.55 cm (sofa) and 44.55 cm (chair) above the rug.
The rug adds 1.45 cm to match gameplay heights of 48 and 46 cm. Both room
sizes use these heights. The existing solid collision shapes stay in the
engine. Decorative books and the woven basket sit on the lower shelf to
keep the tabletop free for interactive items.

The window lights and directional key have approximately the same low
angle. The warm direct light, muted HDR fill and two soft translucent
beams only apply to the updated room.

## In-engine comparison

### Current room

![Living room with inset windows, High](living-room/finish.jpg)

| Window and door trim | Fabric and glass |
| --- | --- |
| ![Window recess and curtain folds](living-room/finish-window.jpg) | ![Blanket and upholstery seams](living-room/finish-sofa.jpg) |
| ![Walnut door and moulding](living-room/finish-door.jpg) | ![Glass and nearby reflections](living-room/finish-glass.jpg) |

![Large room, Medium](living-room/finish-large.jpg)

### Furniture and contact shadows

![Detailed living room, High](living-room/detail.jpg)

| Window light and console | Cat tower and seating |
| --- | --- |
| ![Sunlight](living-room/detail-close.jpg) | ![Cat tower](living-room/detail-tree.jpg) |
| ![Console](living-room/detail-tv.jpg) | ![Lamps and rails](living-room/detail-sofa.jpg) |

![Large room, Medium](living-room/detail-large.jpg)

### Earlier versions

Small living room, High, Milky and Maki at fixed positions, WebGL canvas without HUD.

| Classic | First material pass | Sunset and furniture |
| --- | --- | --- |
| ![Classic room](living-room/classic.jpg) | ![First pass](living-room/photo.jpg) | ![Sunset](living-room/sunset.jpg) |
| ![Classic materials](living-room/classic-close.jpg) | ![First materials](living-room/photo-close.jpg) | ![Window lighting](living-room/sunset-close.jpg) |

![Seating and occlusion check](living-room/sunset-sofa.jpg)

![Large room, Medium](living-room/sunset-large.jpg)

# In-game fur

## Shared raised-fur effect

The comparison below uses the same camera for all ten cats. The front
row shows Pico, Didi, Coco, Yolo and Momo. The back row shows Milky,
Maki, Hana, Mocha and Maodie. Loose props are hidden for inspection.

| Ordinary coats | Raised coats |
| --- | --- |
| ![Normal](team-off.jpg) | ![Bristling](team-on.jpg) |

| Raised while seated | Raised with shield vests |
| --- | --- |
| ![Seated](team-sit.jpg) | ![Shield vests](team-gear.jpg) |

![Wide gameplay view](team-wide.jpg)

The shader in `src/render3d/catCoat.ts` uses a shared gold gradient,
silhouette mask and camera-distance correction. For the nine other
cats, `src/render3d/raisedFur.ts` samples growth direction, tail and
head weights, leg falloff and equipment coverage in the aligned rest
pose. These cats only draw the layer while bristling. Their regular
materials are unchanged.

## Pico’s Zoomies Yowl

In this 2v2 check, Pico (far left) started with a full skill meter.
Holding jump triggered the ultimate. The first yowl left all four coats
unchanged. At 0.3 seconds into the cast, the second yowl granted Zoomies
to Pico and Maki (far right) for the default 10 seconds. Hana and Yolo
in the middle kept their ordinary coats. The camera is fixed for inspection.

![Pico and Maki bristling on the red team](pico-rally.jpg)

## Milky v8

These WebGL captures use the living room on High. The first three pairs use a
fixed inspection camera. The last pair uses the game's dynamic camera.
Both columns use the same animated GLB, tabby texture, and lighting.

| Original | Short coat |
| --- | --- |
| ![Seated](before-front.jpg) | ![Chest and shoulders](coat-front.jpg) |
| ![Side](before-side.jpg) | ![Flank and tail](coat-side.jpg) |
| ![Rear](before-back.jpg) | ![Saddle and haunches](coat-back.jpg) |
| ![Gameplay](before-play.jpg) | ![Gameplay](coat-play.jpg) |

## Raised fur in gameplay

| Ordinary coat | Raised coat |
| --- | --- |
| ![Normal game camera](burst-calm.jpg) | ![Golden tufts](burst-play.jpg) |
| ![Wide view on High](burst-wide.jpg) | ![Wide view on Low](burst-low.jpg) |

The raised-fur state fans out a subset of 420 roots into
oversized tufts around the silhouette. The tips turn gold to match the
speed ring. The tufts stay in the first part of the draw range on every
quality setting. They extend farther as the camera zooms out, and compress
beneath equipped gear. The spring overshoots briefly on activation.
These changes affect rendering only. The hitbox stays the same.

| Wet coat | Raised coat |
| --- | --- |
| ![Wet coat](coat-wet.jpg) | ![Raised coat](coat-raised.jpg) |

## Runtime

Milky's undercoat has directional highlights.
Each outer hair is a tapered triangle sampled from the original UVs. It
inherits bone weights and the SitRelax correction from a vertex on Milky's
body. Growth direction depends on position in the standing rest pose, so
changes to the shape or orientation of the source mesh require checking
the region masks. The separate offline portrait remains unchanged.

High draws up to 42,000 hairs per Milky, Medium up to 16,000. The renderer
reduces both counts with distance. Low normally keeps the undercoat
shading only, with up to 8,000 hairs for the temporary raised-fur cue.
Milky uses the same hairs for bristling. Wet fur lies closer to the body. Equipment flattens
the raised hairs across the middle of the back.
The hair layer uses a single additional draw per visible cat and shares
its geometry across copies of the same rig. The layer receives shadows
while the body mesh supplies shadow and depth information.

For visual checks, compare the dark rings on the tail and the pale chest
against the original. Check the shoulder and hip while sitting down, then
switch between dry, wet and raised fur while running. Check that the vest
sits above the coat and that the eyes and paws remain clear. Check that
the other nine cats return to their ordinary coats when the effect ends.

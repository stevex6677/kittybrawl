# Whirlpool Park lighting and materials

[Small match](whirlpool/match.jpg) · [Large arena](whirlpool/large.jpg) · [Geyser launch](whirlpool/geyser.jpg)

These captures use the game's High graphics preset with the HUD hidden. The launch view uses a closer camera to show the airborne kayak and spray.

The [Blender generator](../scripts/blender/whirlpool.py) builds the ducks, turbine assembly, tiled rotundas and flowering urns. The [shared mesh builder](../scripts/blender/resort_mesh.py) bakes short-range ambient occlusion into vertex colours. The palm trees, parasols and heliconias come from Water Park. The two arenas share [sunlight, water reflections and shadows](../src/render3d/waterOptics.ts) and [locally stored materials](waterpark-materials.md#local-material-sources).

The [Whirlpool renderer](../src/render3d/whirlpool.ts) samples the engine's accumulated swirl phase, flow and depth. Foam fades as the current slows, the two warning rings flash amber and the spiral changes direction as the water accelerates again. Each duck has its own hit flash and wake. The geyser timer drives two spray surfaces and a single batch of droplets.

## Regenerating the models

Run from the repository root with Blender 5.3. Both GLBs ship with the game. Only the second command is needed for changes confined to Whirlpool Park.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/waterpark.py
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/whirlpool.py
```

Keep the object names and origins in [riviera.glb](../public/models/whirlpool/riviera.glb). The units are game centimetres, with Y up. The duck faces +X at rest. The renderer scales its body and accessories together using the collision radius. The fixed intake and moving rotor share a pivot and a reference eye radius of 100.

Run `node scripts/check-whirlpool.mjs` to exercise reversal, duck collision, capture, launch and landing in the engine.

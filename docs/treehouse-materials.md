# Treehouse Park

[Open the Blender asset library](../scripts/blender/treehouse.blend) to inspect the
16 components. The file includes the cedar, bark and environment maps, vertex
tints, and an example assembly. Ground paint, leaf detail, lights, character
occlusion and animation are added at runtime.

## Rebuild from the generator

Run from the repository root with Blender 5.3. The first command builds only
the runtime GLB. The second also writes an editable library to the supplied
path. Save any hand edits separately before regenerating either file.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/treehouse.py
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/treehouse.py -- scripts/blender/treehouse.blend
```

The exporter writes [park.glb](../public/models/treehouse/park.glb) in local
centimetre coordinates before arranging the library for inspection. Preserve
object names, local origins, UVs and the active vertex colour attribute when
editing. The top face of each platform is at local Y = 0 after the Y-up
export. The lodge origin is the centre of the base of the front wall.
Each bridge tread pivots around its own centre and has a nominal size of
12 × 4.8 × 64 cm. The renderer scales instances to the current arena.

[TreehouseAssets](../src/render3d/treehouseAssets.ts) loads the shared GLB
and maps once per scene. Static meshes and animated parts borrow these
resources until the scene is disposed.

## Material sources

The local maps in `public/textures/treehouse` derive from
[Poly Haven CC0 assets](https://polyhaven.com/license).

| Game files | Source | Contributors |
| --- | --- | --- |
| cedar-* | [Rough Wood](https://polyhaven.com/a/rough_wood) | Rob Tuytel |
| bark-* | [Bark Willow](https://polyhaven.com/a/bark_willow) | Dimitrios Savva, Dario Barresi |
| grass-* | [Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni |
| path-color | [Grass Path 3](https://polyhaven.com/a/grass_path_3) | Rob Tuytel |
| forest.hdr | [Forest Grove](https://polyhaven.com/a/forest_grove) | Dimitrios Savva, Jarod Guest |

Albedo maps use sRGB. Normal and roughness maps use linear data. The wood
scan was transposed to align the grain with the plank UVs, with corresponding
changes to the normal axes. The grass and path colour maps are tinted for
contrast with the playable platforms.

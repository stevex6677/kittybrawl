# 3D Real-Life Cat Modeling Guide (Tripo Studio MCP)

This document records how **Milky** was modeled, rigged, animated, and integrated into Kitty Brawl using the **Tripo Studio MCP**, and serves as a repeatable playbook for modifying Milky later or adding other real-life cats.

---

## 1. Folder Conventions

| Path | Git-tracked? | Purpose |
|---|---|---|
| `references/cats/<slug>/` | **No** (`.gitignore` → `/references/`) | Raw owner photos (`.jpg`, `.heic`, `.png`) |
| `references/cats/<slug>/preprocessed/` | **No** | Clean foreground cutouts, collar-healed & square-padded PNGs uploaded to Tripo |
| `public/models/<slug>.glb` | **Yes** | Final rigged + walk-baked Meshopt `.glb` loaded at runtime |
| `public/models/<slug>-portrait.png` | **Yes** | Retina `350×300` transparent PNG portrait for the **Choose Your Cats** menu card |
| `src/render3d/<slug>Glb.ts` | **Yes** | Three.js `GLTFLoader` + `MeshoptDecoder` + `SkeletonUtils` quadruped rig adapter |

> **Worktree note:** Because `/references/` is gitignored, copy any newly added `references/cats/<slug>/` folder to the primary checkout (`<repo-root>/references/cats/<slug>/`) before archiving temporary git worktrees.

---

## 2. How Milky Was Created (Provenance & Asset IDs)

### Reference Photos (`references/cats/milky/`)
- **`IMG_2380.jpg` (Primary modeling input):** Outdoor three-quarter right-side walking shot on flat stone tiles. Chosen because **all four legs/paws are cleanly separated**, her **upright ringed tail** is completely visible, and **both eyes, ears, and facial tabby stripes** are in view at once.
- **`IMG_2381.jpg`:** Front walking shot from the same patio walk (used for cross-checking chest/face markings; not combined directly with `IMG_2380.jpg` in raw multiview because the front paws are in the opposite stride phase).
- **`IMG_2382.jpg`:** Back view sitting on a counter (used to verify her dark charcoal dorsal spine stripe; excluded from multiview modeling because sitting tail-down conflicts with standing tail-up geometry).
- **`IMG_0833.heic`:** Close-up indoor portrait (used to verify her golden-green iris hue, nose tone, and facial `"M"` tabby lines).

### Local Image Preprocessing (`references/cats/milky/preprocessed/`)
1. **Foreground cutout (`milky_2380_clean.png`, `1320×1460`):** Extracted Milky's silhouette on macOS via Apple Vision `VNGenerateForegroundInstanceMaskRequest`, removing the aluminum ladder, blue rail, pavement tiles, and harsh ground cast shadow.
2. **Collar & spill cleanup:** Clone-healed the small pink collar tag beneath her chin (`x: 995..1045, y: 715..770`) using adjacent shaded throat fur and neutralized cyan edge spill from the ladder rail.
3. **Square padding (`milky_2380_padded.png`, `1664×1664`):** Centered the cutout at `88%` scale inside a square transparent sRGB PNG so Tripo's square input crop would not clip her upright tail tip, ears, or extended front right paw.
4. **Menu portrait (`public/models/milky-portrait.png`, `350×300`):** Tightly cropped and downsampled from `milky_2380_clean.png` for the cat picker UI.

### Tripo Studio MCP Pipeline & Personal Account IDs

All tasks below live in the connected **Tripo Studio personal account** and can be queried or extended later via MCP:

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. 3D Mesh + PBR** | `tripo_image_to_model` | `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`, `face_limit: 30000`, `texture: true`, `texture_quality: "standard"` (2K), `pbr: true`, `delight: true` | `01a25912-a8cc-7e4b-85d0-44251d1dbb42` | **Base Model ID:** `01a25913-eeea-7e66-bef7-b24d446c9cd9` (`18,196` verts, 2K Albedo + ORM + NormalGL) |
| **2. Quadruped Rig** | `tripo_rig_model` | `source_model_id: "01a25913-eeea-7e66-bef7-b24d446c9cd9"`, `topology: "quadruped"` (default `tripo` spec) | `01a25915-5cd1-7502-9e01-373e2b9c7f6f` | **Rigged Model ID:** `01a25915-c682-73e1-9459-f704c46e36c4` (`49` joints) |
| **3. Walk Retarget** | `tripo_retarget_model` | `source_model_id: "01a25915-c682-73e1-9459-f704c46e36c4"`, `motion_source: "preset"`, `motion_id: "preset:quadruped:walk"` | `01a25916-b452-760b-87d6-f2b5e24baaf6` | Attached clip `preset:quadruped:walk` (`2.5667s`, `22` channels, in-place) |
| **4. Baked GLB Export** | `tripo_export_model` | `source_model_id: "01a25915-c682-73e1-9459-f704c46e36c4"`, `format: "glb"`, `name: "milky"`, `animations: ["01a25916-b452-760b-87d6-f2b5e24baaf6"]` | `01a25917-59a8-75ee-a08d-f54381f77135` | **Export ID:** `01a25917-8886-765f-a8e1-06f2422104e6` → `public/models/milky.glb` (`2.61 MB`) |

---

## 3. How to Modify Milky Later

- **Re-texture or upscale Milky's coat without re-modeling:**
  1. Pass **Base Model ID** `01a25913-eeea-7e66-bef7-b24d446c9cd9` as `source_model_id` to `tripo_texture_model` (or `tripo_texture_upscale` for 4K), with `delight: true`.
  2. Re-run `tripo_rig_model` (`topology: "quadruped"`), `tripo_retarget_model` (`preset:quadruped:walk`), and `tripo_export_model` (`format: "glb"`, `animations: [<new_retarget_task_id>]`).
- **Add new Tripo animations (e.g., run, pounce, idle) to Milky's existing rig:**
  1. Browse quadruped presets with `tripo_list_motion_presets` (`topology: "quadruped"`) or generate a custom motion with `tripo_text_to_motion`.
  2. Retarget onto **Rigged Model ID** `01a25915-c682-73e1-9459-f704c46e36c4` via `tripo_retarget_model`.
  3. Call `tripo_export_model` on `01a25915-c682-73e1-9459-f704c46e36c4` with `format: "glb"` and `animations: ["01a25916-b452-760b-87d6-f2b5e24baaf6", "<new_retarget_task_id>"]` to bake all clips into `public/models/milky.glb`.
- **Tune Milky's in-game size, coat brightness, or combat poses:**
  - Edit `src/render3d/milkyGlb.ts`:
    - `MILKY_LOCAL_SCALE` (default `58.0`, multiplied by `CAT_SCALE = 1.31` in `PlushCat3D`).
    - `NEUTRAL_STANCE_TIME` (default `0.051`s — the frame in `preset:quadruped:walk` where all four paws stand symmetrically).
    - Material roughness / diffuse brightness (`cm.color.setRGB(...)`, `cm.roughness`, `cm.envMapIntensity`).
    - Procedural bone layers in `MilkyGlbRig.update()` (idle breathing/head tilt, braking loaf crouch, 0.36s front-leg claw swipe, 0.34s toy-spring pitch, KO side-flop).

---

## 4. Playbook: Modeling & Adding Another Real-Life Cat

### Step 1 — Pick the Right Photo
- **Best single photo:** Cat **standing or mid-walk on a flat, hard floor** from a **three-quarter side angle** where **all 4 legs are separated**, the **full tail** is visible, and **both eyes/face** can be seen.
- **Avoid as primary input:** Sitting/loafing photos on wrinkled bedding (hind legs fuse into a blob that cannot rig as a quadruped, and sheet wrinkles bake into the paws).
- **Avoid mixing inconsistent poses in `tripo_multiview_to_model`:** Only use `tripo_multiview_to_model` if `front` and `left`/`right`/`back` share the **same posture and tail position** (e.g., synchronized turntable/burst shots). Note also that `tripo_generate_multiview_images` treats the input camera angle as `"front"` — if you feed it a side profile, its returned `result_key` labels (`front`/`left`/`right`/`back`) will be rotated 90° relative to the cat's head. For a sharp 3/4-side photo, **`tripo_image_to_model` with HD v3.5 (`v3.5-20261108`)** auto-canonicalizes the 3D orientation directly and preserves real photo fur detail best.

### Step 2 — Cut Out, Clean & Square-Pad Locally
1. Convert `.heic` → sRGB `.png` if needed (`sips -s format png input.heic --out out.png`).
2. Isolate the cat onto a transparent background using macOS Vision (`VNGenerateForegroundInstanceMaskRequest`) so background objects and floor shadows never merge into the mesh.
3. Heal out any unwanted collar/tags and neutralize colored background edge spill.
4. Center the cutout at ~`88%` of a `1664×1664` transparent square PNG so ears, tail tip, and extended paws have generous margin.

### Step 3 — Generate, Rig, Retarget & Export in Tripo MCP
1. Request an upload grant (`tripo_create_image_upload_grant` with `content_type: "image/png"` and exact `size_bytes`) and HTTP `PUT` the padded PNG bytes with the grant's exact `required_headers`.
2. Call `tripo_image_to_model`:
   - `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`
   - `face_limit: 30000` (keeps vertex count ~18k for 60 FPS WebGL)
   - `texture: true`, `texture_quality: "standard"` (2K), `pbr: true`, `delight: true` (removes outdoor/room lighting shadows from albedo)
3. Inspect the preview thumbnail via `tripo_get_model_asset`, then call `tripo_rig_model` with `topology: "quadruped"` (omit `spec` to keep the native `tripo` rig convention compatible with Tripo quadruped presets).
4. Call `tripo_retarget_model` with `motion_source: "preset"` and `motion_id: "preset:quadruped:walk"`.
5. Call `tripo_export_model` with `format: "glb"` and `animations: [<retarget_task_id>]`, read `tripo_get_model_export`, and download via HTTP/2 `curl --http2` to `public/models/<slug>.glb`:
   ```sh
   printf 'url = "%s"\n' "$signed_url" | \
     curl --disable --http2 --fail --silent --show-error --output public/models/<slug>.glb --config -
   ```

### Step 4 — Three.js & Kitty Brawl Technical Gotchas
When wiring a new Tripo quadruped `.glb` into Kitty Brawl (or making `MilkyGlbRig` generic across multiple `.glb` cats):

1. **Sanitized Three.js Bone Names:**
   Tripo names quadruped joints `tripo::Root`, `tripo::Spine_0..6`, `tripo::Head_0..5`, `tripo::Tail_0..6`, `tripo::0_Left_Limb_0..4` (front left), `tripo::0_Right_Limb_0..4` (front right), `tripo::1_Left_Limb_0..3` (hind left), `tripo::1_Right_Limb_0..4` (hind right). Three.js `GLTFLoader` strips `:` colons via `PropertyBinding.sanitizeNodeName`, so look up **`tripoRoot`**, **`tripoSpine_0`**, **`tripo0_Right_Limb_4`**, etc.
2. **Coordinate System Alignment:**
   Tripo exports quadrupeds facing **`-Z`** (`+Y` up, `+X` cat's right flank), with paws resting at `y = 0`. Kitty Brawl's `PlushCat3D.poseRoot` faces **`+X`** (`+Y` up, `+Z` cat's right flank). Rotate the inner `modelPivot` by **`rotation.y = -Math.PI / 2`**.
3. **Meshopt & Multi-Player Cloning:**
   Tripo GLBs use `EXT_meshopt_compression` + `KHR_mesh_quantization`. Configure `loader.setMeshoptDecoder(MeshoptDecoder)` (bundled in `three/examples/jsm/libs/meshopt_decoder.module.js`), and clone per player with **`SkeletonUtils.clone(scene)`** (plus per-instance `.material.clone()`) so P1 and P2 can both play the same cat simultaneously with independent skeletons and hurt/wet material flashes.
4. **Dielectric Fur Shading Fix:**
   Tripo's glTF `pbrMetallicRoughness` omits `metallicFactor`, which defaults to `1.0` in glTF 2.0 and darkens mid-grey fur under ACES Filmic tone mapping. Always force `mat.metalness = 0`, `mat.metalnessMap = null`, `mat.roughness ≈ 0.86`, and apply a slight linear `mat.color` lift (`~1.35–1.42`) so coat patterns match the real photo in-arena.
5. **Symmetric Idle Stance (`NEUTRAL_STANCE_TIME`):**
   If the input photo was mid-stride, the rest bind pose has asymmetric legs, while `preset:quadruped:walk` passes through a symmetric 4-paw stance twice per cycle. Scan `0..clip.duration` in a quick Node script to pick the timestamp where `|FL.z - FR.z|` is minimized, and ease `walkClock` to that timestamp when `speedRatio` drops to `0`.
6. **Files to Register a New Playable Cat:**
   - `src/types.ts` — add `'<slug>'` to `CatBreed`
   - `src/render/cat.ts` — add `BREEDS['<slug>']`, add to `BREED_ORDER`, and register portrait image in `drawCatPortrait`
   - `src/style.css` — update `.breed-row` `grid-template-columns` count if adding another column (or wrap to a responsive grid)
   - `src/audio/index.ts` — add voice pitch multiplier in `BREED_PITCH`
   - `src/render3d/cat3d.ts` & `src/render3d/overlay2d.ts` — route the breed to its GLB rig and tune `overheadHeight` so the floating HP bar clears the tail tip

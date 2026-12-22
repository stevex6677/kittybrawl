# 3D Real-Life Cat Modeling Guide (Nano Banana 3 + Tripo Studio MCP)

This document records how **Milky** was modeled, rigged, animated, and integrated into Kitty Brawl—covering the current **v3 photorealistic HD v3.5 rebuild (matching Maki v2's HD pipeline)**, the prior v2 stylized plush build, and the original v1 photo-direct build—and serves as a repeatable playbook for modifying Milky or adding other real-life cats.

---

## 1. Folder Conventions

| Path | Git-tracked? | Purpose |
|---|---|---|
| `references/cats/<slug>/` | **No** (`.gitignore` → `/references/`) | Raw owner photos (`.jpg`, `.heic`, `.png`) |
| `references/cats/<slug>/preprocessed/` | **No** | Clean cutouts, stylized 2D concepts, and square-padded PNGs uploaded to Tripo |
| `public/models/<slug>.glb` | **Yes** | Final rigged Meshopt + quantized `.glb` loaded at runtime |
| `public/models/<slug>-portrait.webp` | **Yes** | Retina `350×300` transparent PNG portrait for the **Choose Your Kitty** menu card |
| `src/render3d/<slug>Glb.ts` | **Yes** | Three.js `GLTFLoader` + `MeshoptDecoder` + `SkeletonUtils` procedural quadruped IK rig |
| `dev-harness/milky.{html,ts}` | **No** (`.git/info/exclude`) | Optional local Three.js harness for side-view gait, pose, and jump filmstrips |

> **Worktree note:** Because `/references/` is gitignored, copy any newly added `references/cats/<slug>/` folder to the primary checkout (`<repo-root>/references/cats/<slug>/`) before archiving temporary git worktrees.

---

## 2. How Milky v3 (Photorealistic HD v3.5 Rebuild; In-Game Until v8, See §3b) Was Built

Following the exact same **Tripo HD v3.5 (`v3.5-20261108`) + 4K PBR + `rotY` / `headRestYaw`** pipeline used for **Maki v2**, **Milky v3** replaces the pale smooth vinyl-toy v2 model with a **photorealistic 37K-triangle / 4K-PBR sculpt** built from all four owner reference photos (`IMG_2380.jpg`, `IMG_2381.jpg`, `IMG_2382.jpg`, `IMG_0833.heic` / `ref_photo_face.jpg`). Compared to Smart Mesh P2 (which stylized/distorted facial features), **HD v3.5** faithfully preserves Milky's sweet realistic face, golden-olive-green eyes, terracotta nose, muted dusty-pink inner ears, sculpted short-hair fur strands, and deep dark charcoal-slate mackerel tabby coat.

### Step 1 — Reference Photos (`references/cats/milky/`)
- **`IMG_2380.jpg`:** Outdoor 3/4 right-side walking shot (dark slate-grey coat tone, blended charcoal mackerel tabby stripes, upright boldly ringed tail, cozy healthy shorthair build).
- **`IMG_0833.heic` (`concepts/ref_photo_face.jpg`):** Indoor close-up portrait (sweet natural shorthair face, big golden-olive-green eyes, dusty terracotta-pink nose, creamy muzzle & eye rings, crisp forehead `"M"` and cheek mascara streaks, muted dusty-pink inner ears).
- **`IMG_2381.jpg` & `IMG_2382.jpg`:** Front and back cross-checks (deep charcoal-slate back/spine, dark outer ears, bold upper-chest necklaces, warm cream-taupe undercoat ticking).

### Step 2 — Photorealistic ~20° Front-3/4 Studio Concept & Cutout
- Generated a clean whisker-free ~20–25° front-3/4 studio photograph (`concepts/concept_v7_front34_realistic_dark.jpg`) via Nano Banana matching Maki v2's exact front-3/4 camera angle (`maki/concepts/concept_v2_realistic_clean.jpg`) and Milky's real face & dark charcoal-slate mackerel tabby coat (`ref_photo_face.jpg`, `IMG_2380.jpg`, `IMG_2381.jpg`, `IMG_2382.jpg`). Keeping the input near front-3/4 (instead of a 55° side profile) ensures symmetric eyes, natural cheeks, aligned front legs, and a clean sitting silhouette.
- Cut out via Apple Vision (`VNGenerateForegroundInstanceMaskRequest`) and square-padded to `1038×1038` transparent sRGB PNG (`preprocessed/milky_v7_front34_padded.png`).

### Step 3 — Tripo HD v3.5 (50K Tris + 4K PBR, Matching Maki v2), Rigging & Export

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. HD Mesh + 4K PBR** | `tripo_image_to_model` | `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`, `face_limit: 50000`, `texture: true`, `texture_quality: "detailed"` (4K), `pbr: true`, `delight: true` | `01a263a1-7325-7020-b10b-e9f13c19e664` | **Base Model ID:** `01a263a3-205d-7ad2-abff-c6a65651fc40` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a263a4-3d0f-78df-94c1-2ef4c2901c61` | **Rigged Model ID:** `01a263a4-7cbf-7c5a-ad85-76980c098623` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "milky"` | `01a263a6-16b7-7737-96e5-41d1d0490ae9` | **Export ID:** `01a263a6-3c2e-7a9d-b70c-317c11743162` (Meshopt `.glb`, downloaded to `public/models/milky.glb`) |

#### Final Asset Specifications (`public/models/milky.glb` & `public/models/milky-portrait.webp`)
| Property | Value |
|---|---|
| File size | `7.9 MB` (`8,285,120` bytes) |
| glTF Extensions | `KHR_mesh_quantization`, `EXT_meshopt_compression` |
| Geometry | 1 skinned mesh (`tripo_node_01a263a6-16b7-7737-96e5-41d1d0490ae9`), `29,262` vertices, `49,270` triangles |
| Textures | `4096×4096` BaseColor / Normal / Roughness-Metallic PBR maps (`JPEG`); `disableMipmaps: true` at runtime |
| Rest bounding box & orientation | Torso aligned along **`+X`** via `rotY = -0.337` (`-19.3°`) and centered on `Z = 0` via `offsetZ = 0.035`, plus `headRestYaw = 0.587` (`+33.6°` one-time rest-pose skull yaw correction in `QuadrupedGlbRig` so the face also points dead straight along `+X`). See *Torso Alignment* in §5b: the earlier face-only alignment (`rotY = -0.18`, `offsetZ = 0.055`, `headRestYaw = 0.43`) left the body turned ~9°. Aligned spans: `Y ∈ [0, 1.000]` (ear tips `0.923`, tail tip `1.000`), torso half-width `0.199`. True anatomical 3D head depth — no `faceRound` vertex warp needed. |
| Skeleton | `36` bones (`32` from Tripo plus the baked right-hind chain `tripo1_Right_Limb_1..4`, see *Right Hind Leg Re-Rig* below), zero baked clips, bilateral articulated ears (`earL = bone_7`, `earR = bone_8`). 64 stray front-paw vertices weighted to `tripo1_Left_Limb_3` are cleanly stripped via `stripRemoteBoneWeights`. |
| Portrait | `public/models/milky-portrait.webp` (`700×600` Retina transparent studio render of the HD v3.5 rigged 3D model sitting straight upright, matching `maki-portrait.webp`'s exact elevation, scale, tail sweep, and framing) |

---

## 3. Runtime Rig, IK & Procedural Animation (`src/render3d/milkyGlb.ts`)

### Bone Remapping (Verified by 3D Rest Coordinates)
Three.js `GLTFLoader` strips `:` from Tripo's `tripo::` names. `src/render3d/milkyGlb.ts` maps bones **by verified 3D rest position** after the original face-only alignment (`rotY = -0.18`, `offsetZ = 0.055`, `headRestYaw = 0.43`; coordinates shift slightly under the current torso alignment):

| Logical Role | Sanitized Three.js Bone Name(s) | Notes |
|---|---|---|
| Root | `tripoRoot` | Floor origin `(0, 0.025, 0)`; parents pelvis (`tripoSpine_0`), tail, and both hind legs |
| Spine | `tripoSpine_1` (`spine0` lumbar), `spine1 = ''` | `tripoSpine_2` is the chest bridge carrying both front legs and `tripoHead_0` |
| Neck / Head / Nose | `neck = head = tripoHead_1` (skull pivot straightened by `headRestYaw`), `bone_9` (`noseOffset: [-0.045, -0.025, 0]`) | Decoupled from chest bridge; mouth/tongue anchors cleanly inside snout |
| Ears (`earL` / `earR`) | `bone_7` (`-Z`), `bone_8` (`+Z`) | Aligned to identical X (`0.333`) after `headRestYaw` |
| Tail (base → tip) | `tripoTail_0..2` | 3-segment upright ringed tail chain (skipping pelvis hub `bone_22` so tail curls smoothly along the floor when sitting) |
| Front Left (`FL`, `-Z`) | `tripo0_Left_Limb_0..3` | Complete 4-bone `[shoulder, elbow, wrist, ankle]` chain (child `tripo0_Left_Limb_4` toe rides along) |
| Front Right (`FR`, `+Z`) | `tripo0_Right_Limb_0..3` | Complete 4-bone `[shoulder, elbow, wrist, ankle]` chain (child `tripo0_Right_Limb_4` toe rides along) |
| Hind Left (`HL`, `-Z`) | `tripo1_Left_Limb_0..3` | Complete 4-bone `[hip, knee, hock, paw]` chain (`stripRemoteBoneWeights` removes 64 stray front-paw verts) |
| Hind Right (`HR`, `+Z`) | `tripo1_Right_Limb_1..4` | Complete 4-bone `[hip, knee, hock, toe]` chain under the haunch bone `tripo1_Right_Limb_0`, baked into the GLB by mirroring the left chain (see below) |

### Scale, Framing & Material Tuning
- **Scale (`src/render3d/milkyGlb.ts` & `src/render3d/cat3d.ts`):** `MILKY_LOCAL_SCALE = 47` inside `poseRoot` (`CAT_SCALE = 1.31`), aligning Milky's ear height (`43.4`) and tail height (`47.0`) cleanly beside Maki v2 (`43.7` / `49.0`) and Momo (`43.5`); `MILKY_KO_LIFT = 0.195 * MILKY_LOCAL_SCALE` rests her flank flush on the floor after the `90°` KO roll.
- **Overhead HUD (`src/render3d/overlay2d.ts`):** `overheadHeight = p.z + 78 + 8 * sit` for Milky when alive so the floating HP bar clears her ears both while running and while sitting upright.
- **Photorealistic Dark Tabby Shading (Matching Maki v2):** `MilkyGlbRig` forces `metalness = 0`, `metalnessMap = null`, `roughnessMap = null`, `roughness = 0.86`, `normalScale = 0.90`, `disableMipmaps: true`, and cool dark-slate linear albedo balance `RGB(0.88, 0.90, 0.94)` so her deep dark charcoal-grey mackerel tabby coat matches her real reference photos under ACES Filmic lighting.

### Right Hind Leg Re-Rig (Baked into `milky.glb`)
Tripo's quadruped auto-rig gave Milky's right hind leg a single bone: `tripo1_Right_Limb_0` carried all `2,239` leg vertices from the hip to the paw, and the rig drove it with the `singleBoneLegs` swing fallback. When she sat, the whole leg swung back as a stiff stick and poked out behind and below her rump. It was fixed in the GLB itself, so the runtime profile is an ordinary 4-bone chain:
1. **Symmetry check:** cross-sections of the two hind legs (dominant-bone vertex centroids per 4 cm height band, in the aligned frame) match in X within ~1 cm, but the hind legs are mirrored about **`z ≈ 0.06`**, not `z = 0` (`offsetZ` centers the torso and front legs, not the hips).
2. **New bones:** `tripo1_Right_Limb_1..4` are added as children of `tripo1_Right_Limb_0`, placed at the left chain's joints (`tripo1_Left_Limb_0..3`) mirrored across `z = 0.06` and shifted `+0.01` in X. Their inverse bind matrices are the inverse of their rest world matrices.
3. **Weight transfer:** for every vertex with weight on `tripo1_Right_Limb_0`, find the nearest left-leg vertex to its mirror point (within 4 cm; 314 haunch vertices with no match keep their weights) and split the `tripo1_Right_Limb_0` share over the new bones in the same proportions as the mirrored vertex's left-leg weights (`bone_26` maps to `tripo1_Right_Limb_0`, `tripo1_Left_Limb_k` to `tripo1_Right_Limb_{k+1}`). Weights on other bones are untouched, so the haunch seam stays smooth.
4. **Write-out:** glTF-Transform with the Meshopt encoder (same `EXT_meshopt_compression` + `KHR_mesh_quantization` as the export); `2,942` vertices reweighted, file size unchanged (~`8.3 MB`).

### Procedural Locomotion, IK & Jump Architecture
Every frame resets all 49 bones to the symmetric bind pose, then layers:
1. **Stride-Locked 3-Gait Clock:** Converts world planar speed to model units/sec (`vSmooth`) and smoothly blends **Walk** (lateral sequence, duty `0.62`), **Trot** (diagonal pairs, `0.55–1.1` mu/s, duty `0.45`), and **Gallop/Bound** (`1.7–2.5` mu/s, duty `0.27`). Stride frequency enforces `freq = max(gaitFrequency, v * duty / MAX_STANCE_SWEEP)` with `sweep = (duty * v) / freq` so planted paws always match ground speed and **never skate**.
2. **Whole-Body Posture & Spine:** Rotates `tripoRoot` around `bodyPivot` (locomotion/jump) or `hipPivot` (sit/eat) with gallop pitch/bob, S-curve spine flex (`spine0`/`spine1`), turn roll, and head gaze stabilization (neck counter-rotates `80%` of body pitch and `70%` of spine flex, with idle chin-up toward the camera).
3. **Analytic 2-Bone Leg IK (`solveLeg`):** Swings the front scapula with horizontal reach (`dx`), solves the upper/lower limb triangle with pole vectors derived from the unsolved chain (elbow back, knee forward), and aims the wrist/hock toward the flexed toe target. Keeps all 4 paws planted on `y = 0` during walking, sitting, braking loaf crouch, treat eating, and jump coil/landing.
4. **Phase-Keyed Realistic Jump (No Cartoon Squash/Stretch):**
   - `PlushCat3D` skips `squashY`/`squashXZ` scaling for Milky and passes `airborne`, `jumpCrouch`, `jumpLand`, normalized flight progress `jumpAirU`, and height delta `jumpRise = clamp((jumpTargetZ - z) / 50, -1, 1)`.
   - `MilkyGlbRig` latches `jumpRise` prior to take-off and holds the last `jumpAirU` through the landing blend so landing never pops or replays lift-off.
   - **Coil:** Haunches sink (`-0.12` drop, hock flex `+0.85`), tail drops low and still, chest and head aim up at elevated furniture (`riseUp`) or down over an edge (`riseDown`).
   - **Flight (`AIR_KEYS = [0, 0.14, 0.36, 0.7, 1]`):** Seamless `launchCoil` handoff from the crouched pose → explosive hind-leg push-off & tucked front paws → S-curve mid-air extension/arch → front-paws-first reach & hind tuck over table edges → braced touchdown, with slight left/right leg phase offset (`±0.035 * side`) and body-frame paw targets (`bodyRelative`).
   - **Landing:** Soft absorption dip (`-0.075` drop, `-0.1` pitch) easing smoothly back into ground IK.
5. **Expressive Tail, Combat, Treat-Licking & KO:**
   - 5-segment ringed tail (`stream` flattens behind during gallop/coil/flight, curls to the side during sit, wags faster while eating).
   - `0.36s` front-leg claw swipe (`applySwipe` + world-space 4-claw emitters `populateClawTipsWorld`) and `0.34s` toy-spring throw (`applyThrow` + `populateThrowPawWorld`) layered onto the striking front leg.
   - Glossy wet-pink articulated tongue (`lickTongueGroup`) anchored to `bone_23` (nose) with a ~4 laps/sec licking cycle.
   - KO side-flop (`updateKo`) shifts the torso over the roll pivot and droops head, limbs, and tail.

---

## 3b. Milky v8 — Standard Skeleton + Keyframed Clips (Mesh Replaced by v10, See §3c)

> The skeleton, clips and runtime described here are still in use. The mesh, coat and portrait are now v10 (§3c).

Since 2026-12, in-game Milky loads **`public/models/milky-anim.glb`** instead of `milky.glb`. The v3 model (§2–3) remains in the repo. The **Choose Your Kitty** card uses a 1400×1200 transparent render of the seated idle (`milky-portrait.webp`, framing in §5). v8 replaces Tripo's auto-rig with a hand-built cat skeleton and plays **keyframed clips** for sitting, walking/running and the claw swipe. All other states (jump, KO, Hairball Storm, eating, grooming, getting hit…) stay procedural.

### Why a new mesh and skeleton

Stress poses (sit, paw at head height, standing on the hind legs, 60° head turn, big tail bend) on the old mesh showed that Tripo's auto-rig tore the skin: **1,639 / 2,553 / 2,485 edges stretched past 2.5×** for sit / paw-up / stand, vs **227 / 1,153 / 1,015** with the new skeleton on the same mesh. The v3 sculpt also stands with its legs merged, so it was regenerated:

1. **Concept** (Nano Banana via agy): Milky standing in a neutral rig pose with all four legs apart, front-3/4 view. Kept in `references/cats/milky/concepts/v8/`.
2. **Tripo HD v3.5** image-to-model (`face_limit` 50,000, 4K PBR), task `01a26774-36b5-79fb-ab4b-9cce5075d999`, model `01a26775-3035-7111-95d5-c8c4cbd897b1`.
3. **Rest pose** (`scripts/v8_01_rest_pose.py`): faces +X, seams welded (27,640 → 24,032 vertices), torso fitted level, ear tips scaled to `z = 0.92` (same height as v3, so `localScale` stays 47), and the head straightened iteratively (42.6° → 0.09°). The GLB therefore needs no `rotY` / `offsetZ` / `headRestYaw`.

### Surface and face refinement

The first v8 mesh had raised strips under the chin and on the chest, visible even with a plain material. The refined mesh uses a 0.006-unit voxel remesh, smoothing and reduction to 68,000 body triangles. The coat was baked onto new UVs. The facial landmarks from `concepts/ref_photo_face.jpg` were aligned to the seated model to preserve Milky’s eye shape, color and muzzle. The cheek and neck contours are centered under the eyes. The seated correction also centers the shoulders above the front paws. The latest pass adds local subdivisions around the eyelids, corneal bulges, nose and muzzle pads. Eighteen tapered whiskers follow the head.

**Coat and eyes.** Generate the strand directions in model space and transform them to the new UV layout. Integrate noise along those directions and use the resulting height field for guard-hair variation and a tangent-space normal map. Keep the iris, pupil and nose free of fur. The 1024² roughness mask lets the eye reflect light while keeping the tabby coat matte. Only profiles with `useRoughnessMap` retain this map at runtime.

**Selection portrait.** The local `references/cats/milky/blender/src/v8/milky_studio.blend` contains the posed mesh, lighting, camera and 900,000 Cycles hair curves. The hair colour comes from the root UV. Short hairs follow the muzzle and brow, with longer guard hairs around the neck. Keep the groom in the offline scene only. Use the separate rig file below for game exports.

The rig uses two optional shape keys. `SitRelax` rounds the shoulders and folded thighs as the pelvis settles. `Blink` closes the eyes after the first glance in the five-second cycle, then opens them more slowly. Both run before skeletal deformation in Three.js.

### Skeleton (`scripts/02_build_rig.py`, `kb_skeleton.py`)

41 deform bones. `_L` = cat's left (−Z in three.js); there are no `.` characters, because three.js strips them from track names.

| Part | Bones |
|---|---|
| Body | `root` (floor origin) → `pelvis` → `spine_01..05` → `neck_01` → `neck_02` → `head` |
| Head | `jaw`, `nose`, `ear_01_L/R` → `ear_02_L/R` |
| Front legs (on `spine_05`) | `front_scapula` → `front_upperarm` → `front_forearm` → `front_paw` → `front_toe` |
| Hind legs (on `pelvis`) | `hind_thigh` → `hind_shin` → `hind_foot` → `hind_toe` |
| Tail (on `pelvis`) | `tail_01..07` |

- **Blender only:** IK targets at the wrists/hocks (the paw copies the target's rotation) and pole bones, with pole angles fitted so the rest pose doesn't move.
- **Weights:** bone heat, then `scripts/03_weights.py` fixes `B,E,F,S,K`:
  - ribcage skin behind the elbow moved off the arm;
  - jaw, ear and tail-root capsules;
  - root/nose weights merged into pelvis/head;
  - local smoothing;
  - smoothing after the 4-influence limit.
- **Known limit:** at full reach (paw at head height, swat) the upper arm drags the chest skin. The upper arm sits inside the chest on every cat mesh, so a shoulder corrective or helper bone would be the next step.

### Clips (`scripts/05_clips.py`)

Each clip is posed every frame with the IK rig, and each deform bone's local transform is baked. All clips are in place. Swinging front legs are driven by an explicit wrist path (lift and trail back, then reach forward), with the paw's fold measured against the solved forearm (carpal flexion up to ~95°). Folding the paw relative to the ground instead made the paw look bent backwards at a run.

| Clip | Length | What it does |
|---|---|---|
| `sit_down` | 0.45 s @60 | Fold the hind legs, lower the pelvis by 0.383 units, and step the left and right front paws inward in succession. Rotate the scapulae by −23° (L) and −16° (R) to accommodate the different leg lengths. |
| `sit_idle` | 5.0 s loop @30 | Upright sit: paws together, tail wrapped on the floor toward the front paws. Two breaths, a long glance left, a short look down-right with the eyes kept level, one twitch per ear, tail-tip flicks. |
| `walk` | 0.70 s loop @60 | Lateral-sequence walk (HL, FL, HR, FR):<br>• duty 0.64<br>• stride 0.344 model units<br>• heel peel and paw fold-back<br>• scapula swing<br>• hip roll/yaw<br>• tail up with a lagging sway |
| `trot` | 25/60 s loop @60 | Diagonal trot, duty 0.46, stride 0.544. |
| `gallop` | 0.30 s loop @60 | Transverse gallop:<br>• duty 0.30, stride 1.0<br>• spine ±7.5° gather/extend<br>• two flight phases<br>• ears back |
| `swat_R` / `swat_L` | 0.40 s @60 | Cat-fight paw swat, not a boxing punch:<br>• weight shifts back, ears flatten<br>• paw cocks up by the chin, folded<br>• strikes out ahead of the face, pads forward<br>• rakes down and in, steps back into stance<br>Each side is posed from that leg's own joints. |

### Export (`scripts/06_export.py` + glTF-Transform)

- **Blender export:** IK/pole bones and constraints are removed. Each clip becomes one NLA track and is exported as one glTF animation (sampled at 60 fps). Export the two named position morphs with their default weights at zero. Export the roughness mask alongside base colour and normals. The game sets metalness to zero.
- **Optimize:** `gltf-transform resample --tolerance 0.0000001` then `meshopt --level medium`. The default tolerance removes the small breathing rotations on the five spine bones, making the front paws slide. Result: `8.48 MB` (`EXT_meshopt_compression` + `KHR_mesh_quantization`), 41,969 vertices, 74,412 triangles including whiskers, 4096² base colour and normals.

### Runtime (`src/render3d/clipLayer.ts`, `catGlbRig.ts`)

`QuadrupedGlbProfile.clips` opts a rig into keyframed clips. The profiles that use it are `MILKY_PROFILE`, `COCO_PROFILE` (§8b), `PICO_PROFILE` (see §9b), `DIDI_PROFILE` (see §10b) and `MOMO_PROFILE` (see §12). All five share one bone list, `STANDARD_CAT_SKELETON` in `src/render3d/standardCatSkeleton.ts` (bone names and procedural leg phases); joint positions, weights and clips are still per cat. The procedural pose is computed first; then `BoneClipLayer` samples the clips' track interpolants (no `AnimationMixer`) and slerps them onto the bones:

- **Locomotion.** The walk/trot/gallop loops share one phase. Each neighbouring pair cross-fades between 15% and 55% of the way from one authored speed to the next. The phase advances by `distance / blended stride`, so planted paws don't skate. The weight is the procedural gait amplitude, which already fades out for jumps, eating, sitting, the Hairball Storm and so on. The turn lean and steering glance are re-applied on top of the clip.
- **Sitting.** Scrub `sit_down` by the sit amount in either direction, blending into `sit_idle` from 76% to 100%. Both clips use a 57° pelvis pitch and 18° spine curl. In Blender, plant the wrists at (0.018, ±0.060, 0.085) and solve the legs again for each breath. Grooming and Hairball Storm use the procedural sit with a matching 0.38 drop.
- **Claw swipe.** `swat_R` / `swat_L` are scrubbed by the 0.36 s scratch progress, with an envelope over the first 8% and last 16%.
  - The striking leg is driven fully.
  - The spine, head and tail are mostly driven, less while running.
  - The other legs are driven only when standing still.
  - The procedural `applySwipe` is skipped. Claw trails and hit timing still use the toe bone.
- Clip-driven bone positions are restored to rest at the start of every frame, because the procedural rig only resets rotations.

> To do the same for another cat, follow [cat-keyframe-rig-playbook.md](cat-keyframe-rig-playbook.md).

### Verifying

- **`dev-harness/anim.{html,ts}` + `anim-shot.mjs`** (local): contact sheets of the in-game rig. Rows are states (`stand`, `sit`, `sitdown`, `walk`, `trot`, `gallop`, `swat`, `swatL`, `swatrun`, `vomit`, `eat`, `heal`, `jump`, `ko`); columns are time samples; views are `side` / `q34` / `front` / `game`. The floor grid scrolls with the distance travelled, so foot skating shows up.
- **Renders:** `references/cats/milky/blender/renders/clip_*.png` (Blender filmstrips) and `renders/game/sheet_*.png` (engine).
- **Re-export:** Use the local `references/cats/milky/blender/src/v8/milky_v8_refined.blend` with its seven NLA tracks and packed textures, then optimize as above. The original `05_clips.py` and `06_export.py` predate the remesh, new sit clips and shape keys. Gait strides/speeds are printed by `05_clips.py` (`out/milky_v8_clips.json` → `gaits`) and must match `MILKY_PROFILE.clips.gaits`.

---

## 3c. Milky v10 — Photo-Matched Face (Current In-Game Model)

Since 2026-12-21, `public/models/milky-anim.glb` and `milky-portrait.webp` come from a new mesh. v8 was generated from **one front-3/4 picture**, so Tripo had to guess the face; it was then straightened by 42° and reshaped by hand. The result had a neck as wide as the head, no cheeks and eyes that looked pasted on. v10 gives Tripo a straight-on front view instead.

Work folder: `references/cats/milky/v10/` (git-ignored). Run order: `m1_rest` → `m2_clean` → `m3_uv` → `m4_bake` → `m5_compose` → `rig.sh` → `clips.sh` → `portrait.py`.

1. **Inputs:** front, left, right and back concept views made from the owner's photos, with a separate 1024² close-up of the face composited into the front view. "left" is the cat's own left flank.
2. **Tripo:** `tripo_multiview_to_model`, HD v3.5, detailed geometry, 200k faces, 4K delit PBR. This was the third of three generations: three views gave spiky fur, and standard geometry embossed the whiskers.
3. **Clean-up:** a signed-distance opening removes whiskers and fur spikes, the mesh is made symmetric, and the eyes become smooth corneal domes. 39k vertices, half of them in the face.
4. **Coat:** the body colour is baked from Tripo. The face is projected from the close-up with a landmark warp, then graded towards the photo: dark slate, low contrast, khaki irises, brown-pink nose.
5. **Two coat textures:** `Tabby` is true to the photo and used by the portrait. `TabbyGame` lifts only the fur, because the arena light crushed the true coat to black and she read as Yolo. Eyes and nose are not lifted.
6. **Shape:** `shape_v10.warp()` lengthens the rib cage and tail, slims the tail and brings the front paws to the floor. The joints go through the same function.
7. **Shape keys:** `Blink` slides the lid fur over the cornea. `SitRelax` widens the chest and haunches. The mesh must keep `SitRelax`, or the everyday coat (`catCoat.ts`) turns off.
8. **Clips:** v8's choreography with `FRONT_X = 0.288`, `HIND_X = -0.371`. Strides are unchanged. The fur masks in `catCoat.ts` moved back about 0.05, because the new head starts further back.

The portrait is posed from the game rig, body and head straight to the camera (a slight turn and head tilt was rejected as crooked), with 1.3 million short hairs coloured from the coat texture.

## 4. Maki (Second Real-Life Cat — Photorealistic v2 HD Rebuild)

**Maki** was rebuilt in **v2** for high-realism fidelity and rich fur detail matching the owner's real-life photos (`IMG_2383.jpg`, `IMG_2384.jpg`, `IMG_2385.jpg`) — replacing the earlier smooth vinyl-toy v1 model with a **Tripo HD v3.5 (`v3.5-20261108`)** photorealistic 50K-triangle / 4K-PBR sculpt that captures Maki's cool dark charcoal-brown mackerel tabby coat, layered shaggy snow-white chest mane, white inverted-V facial blaze, pale sage-green eyes with black eyeliner, bubblegum-pink nose, white inner-ear tufts, pure white legs/paws, and feathery bottle-brush tail. Still driven by the shared procedural rig base (`src/render3d/catGlbRig.ts`) and per-cat profile (`src/render3d/makiGlb.ts`).

### Provenance (Tripo Studio MCP — v2 Photorealistic HD Rebuild)
- **Reference photos:** `references/cats/maki/` (`IMG_2383.jpg`, `IMG_2384.jpg`, `IMG_2385.jpg`).
- **Photorealistic neutral-stance concept & cutout:** `references/cats/maki/concepts/concept_v2_realistic_clean.jpg` (aligned head-to-spine front-3/4 studio photo generated from all 3 owner photos, with eyebrow/muzzle whiskers removed for clean 3D reconstruction) → macOS Vision cutout & square-padded PNG (`references/cats/maki/preprocessed/maki_v2_real_padded.png`, `1039×1039`).
- **Portrait:** `public/models/maki-portrait.webp` (`700×600` Retina transparent studio render of the v2 rigged 3D model sitting straight upright, paws anchored at `y = 0.97` matching `milky-portrait.webp` and `mocha-portrait.webp`).

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. HD Mesh + 4K PBR** | `tripo_image_to_model` | `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`, `face_limit: 50000`, `texture: true`, `texture_quality: "detailed"` (4K), `pbr: true`, `delight: true` | `01a2636b-b9f7-7829-bbb9-621c082bbd30` | **Base Model ID:** `01a2636d-6232-7656-9b13-1be8ead3959d` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a26370-6cab-7826-adab-6c445939b650` | **Rigged Model ID:** `01a26370-d3dc-7453-94b5-01a56d17b66e` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "maki"` | `01a26371-92c4-740a-913c-e4613e5c7721` | **Export ID:** `01a26371-b9a5-72fd-bd7f-cbb86008f6ee` (Meshopt `.glb`, downloaded to `public/models/maki.glb`) |

### Asset & Rig Specifications (`public/models/maki.glb`, `src/render3d/makiGlb.ts`)
- **File & Geometry:** `6.3 MB`, `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh (`tripo_node_01a26371-92c4-740a-913c-e4613e5c7721`), `31,867` vertices, `49,168` triangles, `33` bones, `4096×4096` BaseColor / Normal / Roughness-Metallic PBR maps, no baked clips.
- **Rest Bounding Box & Orientation:** Torso aligned along **`+X`** with `rotY = -0.375` (`-21.5°`) and `offsetZ = 0.033`, plus `headRestYaw = 0.435` (`+24.9°` one-time rest-pose neck yaw correction in `QuadrupedGlbRig` so the head also faces dead straight along `+X`). The earlier face-only alignment (`rotY = -0.25`, `headRestYaw = 0.31`) left the body turned ~7° (see *Torso Alignment* in §5b). Aligned spans: `X ≈ 1.02`, `Y ∈ [0, 1.00]` (ear tips `0.892`, tail tip `1.000`), `Z ≈ 0.39`. True anatomical 3D head depth — no `faceRound` vertex warp needed.
- **Scale & Shading Tuning:** `MAKI_LOCAL_SCALE = 49` (aligns ear height `43.7` & tail height `49.0` cleanly with Milky's `42.6` / `48.1` while keeping Maki's tall fluffy stature at `BREEDS.maki.scale = 1.2`), `MAKI_KO_LIFT = 0.19 * 49`, `bodyPivotY = 0.48`, `koPivotDrop = 0.38`, dielectric roughness `0.86`, `normalScale = 0.9` (preserves crisp sculpted fur-strand relief), linear albedo lift `RGB(1.10, 1.10, 1.10)`, `disableMipmaps: true`.
- **Verified Bone Quirks:**
  - `tripoHead_0` is actually the **pelvis/hub** carrying the mid-spine (`tripoSpine_0`), the tail (`tripoTail_0..5`), and both hind legs; mapping `spine0 = tripoSpine_0` and `spine1 = ''` keeps lumbar/mid-back arching cleanly decoupled without double-rotating the single spine bone.
  - `bone_3` parents both `bone_4 -> bone_5` (skull/muzzle/ears) and `bone_6 -> bone_7` (fluffy neck/cheek ruff); mapping `neck = head = bone_3` keeps the head and cheek ruff cohesive with zero jaw shear, while `nose = bone_5` with `noseOffset: [0.075, -0.168, -0.018]` places the licking tongue cleanly inside the mouth.
  - Front legs (`FL`: `tripoSpine_1`, `tripo1_Right_Limb_0..1`; `FR`: `bone_11`, `tripo1_Left_Limb_0..1`) are 3-bone `[shoulder, elbow, wrist]` chains completed via `virtualTipOffset` so paws rest flush on `y = 0`.
  - Hind legs (`HL`: `tripo0_Right_Limb_0..3`; `HR`: `tripo0_Left_Limb_0..3`) and tail (`tripoTail_0..5`) are complete chains.

---

## 5. Maodie (Third Real-Life Cat — Photorealistic v3 HD v3.5 Rebuild)

**Maodie** v3 uses the same **Tripo HD v3.5 (`v3.5-20261108`) + 4K PBR** pipeline as Maki v2 and Milky v3, replacing the v2 HD v3.1 model whose portrait looked soft and low-detail (pale smeared texture, plus a visible "collar" seam where a 27° skull-only yaw correction met the neck). It keeps his folded airplane ears, round dome skull, puffy cheeks, amber stoic glare, and sandy-apricot mackerel tabby coat. Driven by the shared `QuadrupedGlbRig` (`src/render3d/catGlbRig.ts`) and the per-cat profile in `src/render3d/maodieGlb.ts`.

### Provenance (Tripo Studio MCP — v3 HD v3.5 Rebuild)
- **Reference photo:** `references/cats/maodie/reference.jpg`.
- **Concept:** `concepts/concept_v2_realistic.jpg` (front-3/4 studio photo) → whisker-free edit via `agy` / Nano Banana (`concepts/concept_v3_realistic_nowhisker.png`, same cat, pose, and expression; all muzzle and eyebrow whiskers removed) → Apple Vision cutout, square-padded to `856×856` (`preprocessed/maodie_v3_nowhisker_padded.png`). An alternate edit with the head turned to follow the body (`concepts/concept_v3b_realistic_nowhisker_aligned.png`) was rejected because it softened his stoic expression.
- **Portrait:** `public/models/maodie-portrait.webp` (`700×600` Retina transparent Blender Cycles render with procedural fur, sitting upright facing camera; see *Portrait Rendering* below).

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. HD Mesh + 4K PBR** | `tripo_image_to_model` | `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`, `face_limit: 50000`, `texture: true`, `texture_quality: "detailed"` (4K), `pbr: true`, `delight: true` | `01a263c5-18c1-7931-ae86-696a511baec2` | **Base Model ID:** `01a263c7-188b-7149-99b8-b3867769a082` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a263c8-6b94-7d7c-a79d-6f6376124e01` | **Rigged Model ID:** `01a263c8-faa6-7831-996f-a5134e092c54` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "maodie"` | `01a263ca-5393-791e-83b1-f46199168701` | **Export ID:** `01a263ca-7738-75cb-bec8-139a45e9b0b5` |
| **4. Whisker strip** | local (glTF-Transform) | 2,048 triangles removed | — | `public/models/maodie.glb` |

### Whisker Removal (Tripo HD v3.5 Quirk)
HD v3.5 sculpted thick white whisker and eyebrow-whisker strands even though the input image was whisker-free. On ginger fur they read as noodles, so they were cut from the exported GLB:
1. **Detect:** for every head vertex (`x > 0.2`, `y > 0.35` after `rotY`), cast a ray inward along the negative normal against the head triangles to get a local shape-diameter thickness. Whisker strands are `< 0.012` units thick; face, muzzle, and folded ears are thicker.
2. **Select:** triangles with at least 2 of 3 vertices under `0.012`, kept only when the connected thin patch has `≥ 25` triangles (this skips tiny specks on the folded-ear rim). Requiring only 1 thin vertex opened holes in the muzzle and ear, so don't.
3. **Bake:** drop those triangles from the single primitive's index buffer with `@gltf-transform/core` + `meshoptimizer` (vertices untouched, re-written with `EXT_meshopt_compression` + `KHR_mesh_quantization`). Result: `49,782 → 47,734` triangles, `6.1 MB`. Small white stubs remain at the whisker pads, which read as natural whisker-pad fur at card size.

### Asset & Rig Specifications (`public/models/maodie.glb`, `src/render3d/maodieGlb.ts`)
- **File & Geometry:** `6.1 MB`, `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh, `31,267` vertices, `47,734` triangles, `4096×4096` BaseColor / Normal / Roughness-Metallic PBR maps, no baked clips.
- **Orientation:** the GLB faces **`-Z`** with a dead-straight spine; `rotY = -π/2` aligns it to `+X`. Aligned spans: `X ∈ [-0.5, 0.5]`, `Y ∈ [0, 0.909]` (dome crown `~0.74`, tail tip `0.909`), `Z ∈ [-0.211, 0.211]`.
- **Head turn:** the source photo has his head turned ~55° toward the camera. `headRestYaw = 1.0` with the new `headRestYawNeckShare = 0.7` puts 70% of the correction on the neck (`tripoHead_0`) and 30% on the skull (`tripoHead_3`). That swings the head back over the chest without the collar seam that a skull-only rotation produced. Higher neck shares (0.9) push the head past center and open a seam on the other side.
- **Scale & Shading:** `MAODIE_LOCAL_SCALE = 55` (dome crown `~40.7`, level with v2), `MAODIE_KO_LIFT = 0.19 * 55`, `bodyPivotY = 0.42`, `koPivotDrop = 0.34`, roughness `0.86`, `normalScale = 0.9`, albedo lift `1.05`, `disableMipmaps: true`.
- **Verified Bone Map:**
  - Spine: `spine0 = tripoSpine_1`, `spine1 = tripoSpine_3`; `tripoSpine_5` is the chest bridge carrying both front legs and the neck.
  - Neck / head / nose: `tripoHead_0` / `tripoHead_3` / `tripoHead_4`. The folded ears have no usable bones, so `earL` / `earR` stay unmapped.
  - Front legs are 5-bone `[scapula, shoulder, elbow, wrist, paw]` chains: FL (`-Z`) = `tripoSpine_6` (mislabeled scapula) + `tripo0_Left_Limb_0..3`; FR (`+Z`) = `bone_31` + `tripo0_Right_Limb_0..3`.
  - Hind legs are complete 4-bone chains hanging from `tripoRoot`: HL (`-Z`) = `tripo1_Left_Limb_0..3`, HR (`+Z`) = `tripo1_Right_Limb_0..3`.
  - Tail: `tripoTail_0..6` (7 bones; `bone_5 -> bone_6` is the tail root, unmapped). `bone_48..50` is a small belly flap, unmapped.

### Portrait Rendering (Blender 5.3 Cycles + Procedural Fur)
`public/models/maodie-portrait.webp` is a ray-traced Cycles render with real hair strands (the other cats' portraits are still WebGL renders). Scripts and the saved scene live in `references/cats/maodie/blender/` (`render_portrait.py`, `maodie_portrait.blend`, `README.txt` with the exact command).
1. **Pose:** `dev-harness/export-pose.mjs` (local) loads the game's `QuadrupedGlbRig`, settles the sit pose (`sit = 1`, 240 frames, `jumpAirU = 0`; a non-zero value puts the rig into flight keys), and bakes the skinned mesh into a static GLB in aligned model units. The render therefore uses the exact in-game posture, including the rest-pose head correction.
2. **Mesh repair (in Blender):**
   - weld UV-seam duplicate vertices;
   - fan-fill the 16 holes left by the whisker strip, with UVs blended from the rim;
   - strongly smooth around the whisker-pad holes, using a small radius at the eyebrows so the eyes aren't touched;
   - smooth a band at the head/neck junction.
3. **Materials:** a matte Principled BSDF with the 4K albedo (saturation ×1.25), normal map, roughness `0.8`, specular `0.15`, light subsurface, and **no sheen**. Eye reflections are off (`CORNEA=0`). Setting `CORNEA=1` adds a clear glass cornea sphere (IOR `1.05`) over each eye, placed from the dark pupil texels, which gives catchlights.
4. **Fur:** about 450k short (~`6 mm`) hair curves generated in numpy rather than a particle system, which kept rescaling `hair_length`.
   - Strands are area-weighted over the surface, with none on the eyes or nose.
   - Each strand gets the albedo color at its root. They're combed toward the tail and down, with slight droop and jitter.
   - Strands are shorter on the face and paws, and longer as a neck ruff that hides the head-turn crease.
   - They're shaded with a **matte** Principled BSDF (roughness `0.9`, specular `0.15`). The fur only softens the silhouette; the photo-derived texture carries the realism, the same reason `maki-portrait.webp` reads as real.
5. **Light and camera:** soft studio area lights (key and fill at full strength, rims at 40%, top), dim gray world, transparent film, AgX Medium High Contrast at exposure `-0.85`. The camera matches the WebGL portrait setup (`+X`, `fov 22°`, `8°` elevation, `f/11`). Rendered at `1400×1200`, 256 samples on Metal GPU, then downscaled to `700×600`.

> **Avoid glossy fur.** A first pass used the Principled Hair BSDF (roughness `0.35`, coat `0.2`), about 900k 9 mm strands, sheen `0.35`, and full-strength rim lights. Every strand caught a highlight, so the coat read as oily or wet. Real short cat fur is matte. Rejected variants are kept in `references/cats/maodie/blender/variants_vs_maki.png`.

**Shipped format (since 2026-12-21):** every portrait is a `1400×1200` transparent WebP (quality 90, 40–110 KB) in `public/models/<slug>-portrait.webp`. The `700×600` and `350×300` sizes mentioned elsewhere describe the older PNGs, which looked soft on the results screen; pose and framing are unchanged. The game draws each one at the size it is shown (`drawSharpPortrait` in `src/ui/catShelf.ts`).

The WebGL harness (`dev-harness/portrait.{html,ts}`, with its `W, H` set to `1400, 1200`) renders the portraits other than Milky and Maodie (exposure `0.95`, `elev = 8`). Two cats need extra settings: Pico uses the procedural sit (`profile={"clips":null}`), and Yolo uses `dist=184&ty=32.3&elev=6&key=2.6&rim=2.5&fill=1.25&env=.4`.

**Upright-sit re-render:** all three portraits were re-rendered in the upright sit pose (§5b), with paws at about `y = 0.96` and ear tips at about `y = 0.08` of the frame. The new sit is lower than the old one, and the old framing (`dist = 200`, `ty = 39.5`) cropped the paws.

| Portrait | Renderer | Framing |
|---|---|---|
| Milky v10 | Cycles | `scripts/portrait.py` with `POSE` = the shipped clip's pose (§5b): `DIST = 2.395`, `TY = 0.5215`, `elev = 9`, `FOV = 27`, body and head straight to the camera (`YAW = 0`, `TILT = 0`), `t = 0.4` in `sit_idle`, 160 samples |
| Maki | WebGL | `dist = 201`, `ty = 34.8` |
| Maodie | Cycles | `DIST = 2.645`, `TY = 0.4045`; pose re-exported with `export-pose.mjs`, other settings as in the README |

---

## 5b. Upright Sit Pose (Milky, Maki, Maodie, Mocha, Hana)

The three photoreal cats sit like a real cat sitting tall: chest upright, straight front legs with the paws side by side under the chest, hind paws tucked forward beside them under round haunches, and the tail lying on the floor wrapped around the haunch. Since 2026-12-21 all four paws share one ground line (see *One ground line* below).

**Torso Alignment (prerequisite):** `rotY` must line up the *torso*, not just the face. Milky's and Maki's source meshes have the body turned 9° / 7° from the face, and their original `rotY` was tuned on the face and front paws, so the hips sat off to one side of the chest. Standing, the long body hides it; sitting folds the body upright and the offset reads as "rump to one side, body to the other". The fix: least-squares fit the torso midline (per 5 cm X slice, Z midpoint of the vertices not driven by leg, tail, or head bones, from hips to shoulders), rotate by `δ = atan(slope)` (`rotY += δ`), recenter with `offsetZ = -cos δ · (intercept - offsetZ)`, and add `-δ` to `headRestYaw` so the face stays straight (Milky's ear bones end up level to 0.1°). Maodie's torso was already straight.

**Shared rig options (`QuadrupedGlbProfile`):**
- `sitPitch` (default `0.86`): nose-up body pitch about the hips. Higher is more upright but lifts the shoulders; past about `0.95` (Milky) the front legs must rotate so far back relative to the torso that the armpit skin tears.
- `sitDrop`: hip drop. Tuned so the lowest rump vertex rests on the floor (`0` to `+0.01`).
- `sitHindLift`: raises (or lowers, if negative) the hind paw targets. A sitting cat's hind feet lie flat, so the foot mesh can sink below the bone line.
- `sitUpright`: turns on the upright sit.
  - `frontPawHalfGap`: paws gathered either side of the chest midline. The midline is the midpoint of the two shoulders, because auto-rigged front legs aren't always centered (Maki's are offset `-0.05` in Z).
  - `frontPawAhead` (default `0.04`): paws planted just ahead of the shoulder joint, so the front legs stand vertical.
  - *Straight front legs:* with `sitUpright`, the fixed `sitFrontReach` arm stretch is ignored. Each frame the front arm is scaled to exactly the shoulder-to-paw distance (clamped `0.85`–`1.36`, blended in by `sit`), so the IK has no spare length and the elbow stays locked (about 5°, the IK's `0.999` reach clamp).
  - `spineCurl`: forward curl of the lumbar spine. A sitting cat's back is curved, not a plank tipped back about the hips; without it the head ends up behind the front paws and the chest juts out (Milky's head was `0.28` behind her paws). The head's gaze stabilization absorbs most of the curl.
  - `headDown`: lowers the head while sitting, countering the idle chin-up. A raised chin exposes the throat and adds to a puffed-chest look.
  - `hindForward`: hind paw forward travel (the default sit uses `0.095`). Too small and a long thigh pushes the knee through the floor (Maodie needed `0.2`).
  - `hindBehind`: replaces `hindForward`. Gap from the front edge of the front paws back to the front edge of the hind paws, measured on the skin (`measurePaws`), so left and right line up even when the auto-rig's paw bones don't.
  - `scapDrop` (default `0.72`): how far the shoulder blades slide down to bring the front paws to the floor.
  - `tailRadius`, `tailFloorY`, `tailCenterX`, `tailStartDeg`: the tail's floor path.

**Tail wrap (`wrapTailOnFloor`):** the path starts at the tail base, drops to the floor at `tailStartDeg` around the hips (0° = straight behind), follows a circle of `tailRadius` around the haunch, and then stretches into an ellipse that reaches just past the front paws at 165°. Each tail bone is aimed at the point on the path one segment length ahead; the last segment's length comes from a `tailTip` marker at the farthest vertex the last tail bone drives. A tail longer than the path keeps going straight along the floor. The wrap is blended in by `sit` (off while airborne, heaving, or bottle-brushed), and the tip sways lazily. Pick `tailRadius` from the sitting haunch footprint plus the tail's thickness, or the tail sinks into the haunch.

**Generic fixes (all cats):**
- *Front reach top-up:* while sitting, a front paw that still can't reach the floor (left/right auto-rigged legs often differ in length) stretches its arm just enough, up to 8% (`SIT_FRONT_REACH_TOPUP`).
- *Flat toes:* the posture flex that lays the hind metatarsus flat (sit, loaf, jump coil, upright stand, pee squat) used to rotate the toes up with it, showing the pads. The toe bone is now turned back by the same amount (`LegRig.toeFlat`).

| Cat | `sitPitch` | `sitDrop` | `sitHindLift` | `frontPawHalfGap` / `Ahead` | `spineCurl` | `hindBehind` | tail `R` / `startDeg` |
|---|---|---|---|---|---|---|---|
| Milky | `0.95` | `0.34` | `0.032` | `0.04` / `0.04` | `0.3` (+ `headDown 0.2`) | `0.15` | `0.25` / `60` |
| Maki | `1.05` | `0.32` | `0` | `0.045` / `0.04` | `0.35` | `0.07` | `0.22` / `60` |
| Maodie | `1.02` | `0.3` | `0.01` | `0.045` / `0.04` | `0.12` | `0.08` | `0.22` / `60` |
| Mocha | `1.02` | `0.38` | `0.018` | `0.045` / `0.105` | `0.33` | `0.07` | `0.24` / `60` |
| Hana | `0.95` | `0.39` | `0` | `0.045` / `0.04` | `0.33` (+ `scapDrop 1.0`) | `0.09` | `0.24` / `60` |

(Milky's row only drives the procedural fallback. In game she plays the `sit_idle` clip.)

**One ground line (2026-12-21, `references/cats/_sitfix/`).** In the portraits the hind paws sat higher in the frame than the front ones, because they trailed `0.22`–`0.43` model units behind them. A real cat tucks them right beside the front paws. Pico and Didi were worst: their clips never lowered the shoulders, so the front paws hung `0.12`–`0.15` above the floor and the legs looked far too long.

- *Procedural cats (Maki, Maodie, Hana, Mocha):* the values above. Bringing the hind paws forward needs more pitch and more curl. Hana's thigh and belly weights in `hana.glb` were smoothed so the tighter fold doesn't tear.
- *Clip cats (Milky, Pico, Didi, Yolo, Momo):* `node references/cats/_sitfix/reseat.mjs <cat>` re-solves only `sit_idle` and `sit_down` in the finished GLB. It drops and pitches the pelvis, curls and slightly shortens the spine, keeps the neck's world orientation, re-solves all four legs with flat paws, and re-lays the tail. Per-cat numbers are in `reseat.json`. The other clips are untouched. Rebuilding a GLB from its own `05_clips.py` brings the old sit back, so run `reseat.mjs` again after that.
- *Pico, second pass:* paws on the floor alone still read as a half-squat. His back leaned at 45°, the belly hung above the floor with light showing under it, and the hind shins stood straight up. The fix was a deeper hip drop (`0.135`), which lets the solver tip the chest up another 10°, slightly turned-out knees for round haunches, and closer front paws. The sit also turns his belly and inner thighs to the camera, where the sculpted fur spikes showed as pale dashes. `clean_pico.mjs` flattens them and patches in flank fur; its output in `src/` is what `reseat.mjs` reads. More drop or curl than this pushes the belly skin through the front legs. His mesh also has a right front leg about 7% longer than the left, so only that elbow folded in the sit. `even` mirrors the shoulders and fits both legs to the shorter length, in the two sit clips only, and `headRoll -2.5` levels his head. `joints.mjs` prints left and right joints side by side.
- *Mocha, second pass:* his rump hung `0.057` above the floor, the hind shins stood up like posts, and his weight sat to one side. Tripo gave him no hind toe bones, so a flat foot showed its pads. `mocha_toes.mjs` bakes `hind_toe_L` / `hind_toe_R` into `mocha.glb` (joints and weights only), and the profile uses `sitFlexScale 0.78`. Three new `sitUpright` options handle a lopsided auto-rig: `seatMidZ` and `hindPawHalfGap` center both paw pairs by their skin instead of their bones, and `kneeOut` turns the knees out for round haunches and keeps the toes flat. `frontPawAhead 0.105` stops the belly from covering the tops of the front legs. `rotY` is now `-1.043` and `headRestYaw` `0.74`, so the back no longer shows on one side from the front. `mt.mjs` renders variants side by side and `rigj.mjs` prints the live joints.
- *Coco* is unchanged: her long coat covers the hind paws.
- *Checks:* `sheet.mjs` prints each paw's lowest point (all within about `±0.013` of the floor) and the front-to-hind gap (`0.056`–`0.087`). `feet.mjs` lines up the ten portraits against a floor line.
- *Portraits:* `portraits.mjs` for the WebGL cats and `cycles.sh milky|maodie` for Cycles. `posejson.mjs milky 0.4` copies Milky's pose from the GLB. In Blender the bones must be disconnected first, because connected bones ignore the spine offsets and the head comes out warped.

| WebGL portrait | Hana | Maki | Mocha | Didi | Pico | Yolo | Momo |
|---|---|---|---|---|---|---|---|
| `dist` / `ty` | `183.5` / `29.5` | `201` / `34.8` | `181.6` / `26.1` | `178.4` / `35.6` | `161` / `32.5` | `167.3` / `32.1` | `195.9` / `34.1` |

All use `elev = 8`, `exp = 0.95`, `1400×1200`; the clip cats are posed at `sit_idle` `t = 0.4`.

Milky originally had `frontPawAhead 0.12` with no `headDown`: the front legs came down from behind a bulging chest and the head was thrown back. A later attempt pushed the paws to `0.18` ahead on top of the 16% `sitFrontReach` stretch. That left the arm longer than the shoulder-to-paw distance, so the IK folded the elbow and the leg read as bent. The straight-leg arm fit and `frontPawAhead 0.04` fixed it; `spineCurl` and `headDown` handle the chest.

### Torso Stretch (Milky, Maki)

The HD sculpts are short and stocky (torso about 1.1× shoulder height), so walking cats looked squashed next to the real, lithe cats in the reference photos. `torsoStretch: { bones, scale }` spreads the listed spine bones (pelvis first, then toward the chest bridge; not the root) along X by `scale` about their midpoint. The hind legs and tail ride back with the pelvis, and the front legs, neck, and head ride forward with the chest. Only skin weighted between those bones stretches; no mesh or bind-matrix data changes, so the shared template is untouched. Each leg's `restTip` is shifted by its spine ancestor's displacement, so gait, jump, and skill paw targets follow the longer body.

The stretch weight is `1 - sit` (alive) or `1 - koProgress` (KO). It eases back to the modeled length when the cat sits or curls up, so the tuned sit poses and the KO curl are unchanged. Both cats use `scale = 1.6`: about `+0.19` model units of waist, giving a torso of about 1.5× shoulder height. The tabby stripes widen slightly over the waist, and Maki's ragged belly fringe stretches a little, but nothing tears. Bones: Milky `tripoSpine_0..2`, Maki `tripoHead_0` (pelvis hub) and `tripoSpine_0`.

Milky's tail is short (~`0.39` model units), so it ends beside her hind paw rather than at the front paws; Maki's and Maodie's longer tails reach the front.

### Seated Hairball Storm (Milky)

Milky's ultimate used to play standing, in a crouch. The back humped up and each thrust dropped the head onto the chest, so it never read as a cat bringing something up. The heave now plays sitting, with the front legs straight and the neck stretched forward.

- **Sitting down:** `cat3d.ts` sits the cat for the whole cast when the active rig's profile has `vomitSit` (`vomitSeated`). Otherwise vomiting blocks the sit, as before. From a stand, the sit spring and the vomit blend settle in about `0.3 s`, inside the `0.6 s` warning phase.
- **Standing vs seated terms:** the standing crouch terms are weighted by `vStand = vomit · (1 - sit)`. These are the body drop, hind crouch flex, low neck, back hump, and thrust head-drop. The seated terms are weighted by `vSit = vomit · sit`.
  - Milky has a single lumbar bone (`spine1` is empty), and the standing hump pitches it nose-up. In a sit, that lifted the chest up and back, and every thrust dropped it.
- **Neck reach:** `bones.neck` and `bones.head` are both `tripoHead_1`, so the neck root `tripoHead_0` (the head bone's parent) was never posed.
  - The seated pose tips the neck root forward and down by `neckPitch` (default `-1.4`).
  - It scales the head bone's offset from the neck root by `1 + reach` (default `1.6`). The neck skin stretches and the head pushes out in front of the chest.
  - The head undoes `neckPitch`, so `headPitch` (default `-0.2`) is the nose's own tilt.
  - Each heave draws the head back a little on the wind-up (`-0.12 · arch`) and lunges it out on the thrust (`+0.35 · thrust`). The mouth opens as before.
  - `headReach` restores the head bone's rest offset every frame.
- **Keep the body upright:** `lean` and `hunch` (both default `0`) tip the body forward, but they lower the shoulders. With `lean = 0.15`, the front elbows folded 64–72°, beyond what the straight-arm sit fit (minimum `0.85` scale) can absorb.
  - With the defaults, the elbows stay at about 5° through the whole cast, including the mega heave.
  - The seated thrust only dips the body pitch by `0.035`, half the standing value.
- **Rest of the pose:** the tail stays wrapped on the floor, and the idle head sway and look-around are switched off during the cast.
- **Testing:** use harness `pose=vomit&vsit=1&vt=<storm seconds>`. Add `vramp=1` to start the cast from a stand.

## 6. Hana (Fourth Real-Life Cat — Tricolor Calico, Photorealistic v2 HD v3.5 Rebuild)

**Hana** (Calico) v2 uses the same **Tripo HD v3.5 (`v3.5-20261108`) + 4K PBR** pipeline as Maki v2, Milky v3, Maodie v3 and Mocha v2. It replaces the v1 stylized plush/vinyl-toy Smart Mesh model. The new model keeps the reference's look: a fluffy semi-longhair calico with a snow-white chest ruff, muzzle, belly and legs; large black and warm caramel-orange patches over the back and flanks; a black-and-orange head cap with a white blaze; big round amber eyes; a small pink nose; and a raised banded plume tail. It runs on the shared `QuadrupedGlbRig` (`src/render3d/catGlbRig.ts`) with the per-cat profile in `src/render3d/hanaGlb.ts`.

### Provenance (Tripo Studio MCP — v2 HD v3.5 Rebuild)
- **Reference photo:** `references/cats/hana/reference_calico.jpg`.
- **Concept:** `concepts/concept_v2_realistic_nowhisker.jpg`. A Nano Banana front-3/4 studio photo with Maki v2's camera angle, four straight separated legs, a raised tail, and no whiskers (the second attempt; the first still had faint whiskers). It was cut out with Apple Vision and square-padded with 11% margin to `1072×1072` (`preprocessed/hana_v2_real_padded.png`).
- **Portrait:** `public/models/hana-portrait.webp`, a `1400×1200` transparent WebGL render (`dev-harness/portrait.ts`, `w = 2800` then halved) of the upright sit. Framing: `dist = 183.5`, `ty = 29.5`, `elev = 8`, `exp = 0.95` (positions below are for the `700×600` size). Ear tips land at `y = 50` and paws at `y = 578`.
- **v1 (replaced):** Smart Mesh P2 plush model, task `01a25a27-8c45-7986-82e8-6897545022c6`, rigged model `01a25a2b-56ff-731c-b6ee-640e416bda54`.

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. HD Mesh + 4K PBR** | `tripo_image_to_model` | `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`, `face_limit: 50000`, `texture: true`, `texture_quality: "detailed"` (4K), `pbr: true`, `delight: true` | `01a26736-6abe-74aa-9b69-fe2460a2eb88` | **Base Model ID:** `01a26738-79eb-7098-81f6-12588afc634b` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a26739-0c92-7def-b8b0-307176b25224` | **Rigged Model ID:** `01a26739-8a61-74ba-a907-4ba7e8cf0769` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "hana"` | `01a2673a-74b8-7e80-855d-a7c74aace2ad` | **Export ID:** `01a2673a-9a4a-7aff-9737-6f87ee6f20a7` |
| **4. Whisker strip** | local (`dev-harness/thin.*` + `strip-tris.mjs`) | 522 triangles removed | — | `public/models/hana.glb` |

The auto-rig came out clean this time (a real spine chain, complete legs, both hind legs under the pelvis), so no bones needed re-baking.

### Whisker Removal
The thickness scan used `thr = 0.015`, `need = 2` and `minTris = 25`, limited to the muzzle band `x > 0.3`, `0.55 < y < 0.77` in the `rotY = -1.14` frame. The upper bound skips small specks at the ear bases. Result: `48,744 → 48,222` triangles. One short strand next to the muzzle wasn't flagged (it is thicker where it joins the cheek); it reads as fur at card size.

### Asset & Rig Specifications (`public/models/hana.glb`, `src/render3d/hanaGlb.ts`)
- **File & Geometry:** `6.6 MB`, `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh, `34,786` vertices, `48,222` triangles, `33` bones, `4096×4096` BaseColor / Normal / Roughness-Metallic PBR maps, no baked clips.
- **Orientation:** the GLB faces about `-Z`, turned toward `+X` like the concept. The torso midline fit (§5b) is straight at `rotY = -1.14` (slope `0.001`, `offsetZ = 0.044`). However, the sculpt's neck and head sit about `0.06` to her right of the torso line, because the chest was turned toward the camera. Neck share can't fix this: the neck pivot is too close to the skull. So the body is yawed a further `+0.09` rad (`rotY = -1.05`, about 5°), which centres the head over the chest in the sit and portrait. In the top-down walk view the head lines up with the spine, and the body yaw isn't visible.
- **Head turn:** the concept has her head turned about 40° toward the camera; ear bones and nose tip agree to within 4°. `headRestYaw = 0.56` (`0.65` minus the extra body yaw) with `headRestYawNeckShare = 0.3`.
- **Nose:** there is no nose bone, so `nose = tripoHead_1` with `noseOffset: [0.085, -0.075, 0.075]`. That puts the mouth anchor just inside the muzzle; the rest-pose nose tip is at `(0.48, 0.68, 0.11)` before the head correction.
- **Scale & Shading:** `HANA_LOCAL_SCALE = 47` (ear tips about `0.91 × 47 ≈ 42.8`, level with v1), `HANA_KO_LIFT = 0.19 * 47`, `bodyPivotY = 0.45`, `koPivotDrop = 0.36`, roughness `0.86`, `normalScale = 0.9`, albedo lift `1.05`, `disableMipmaps: true`. `BREEDS.hana.scale` stays at `1.05`. The v1 `faceRound` warp was dropped because the HD head has true depth.
- **Torso stretch:** `tripoSpine_0..1`, `scale = 1.5`.
- **Upright sit:** see the table in §5b.
- **Verified Bone Map:**
  - Spine: `tripoSpine_0` (pelvis, carries both hind legs and the tail) → `tripoSpine_1` (`spine0`) → `tripoSpine_2` (chest bridge carrying both front legs and the neck).
  - Neck / head: `tripoHead_0` / `tripoHead_1`.
  - Ears: `earL = tripoHead_2`, `earR = bone_7`.
  - Front legs are 5-bone `[scapula, shoulder, elbow, wrist, paw]` chains: FL (`-Z`) = `bone_8`, `tripo0_Left_Limb_0..3`; FR (`+Z`) = `tripoSpine_3` (mislabeled scapula), `tripo0_Right_Limb_0..3`.
  - Hind legs are 4-bone `[hip, knee, hock, paw]` chains (`*_3` toe tips ride along): HL (`-Z`) = `bone_18`, `tripo1_Left_Limb_0..2`; HR (`+Z`) = `bone_23`, `tripo1_Right_Limb_0..2`.
  - Tail: `tripoTail_0..2` (3-bone raised plume).

---

### Straightened head (2026-12-21, `references/cats/hana/v11/`)

The user likes this model but found the face crooked. The same mesh was corrected; textures are byte-identical, and only the head and the neck fur that blends into it moved.

- **What was wrong:** the concept photo's turned head was only yawed back by eye. The features still pointed about 2.3° to her right of the ears and cheeks, the whole head sat `0.025` units to her right of the body, and cut whiskers left thick stubs on one side and small holes on the other.
- **Fix (`scripts/straight.py`):** `headRestYaw` `0.56 → 0.601`; neck and head bones plus their skin moved onto the body midline; a landmark warp of at most `0.006` units evens out eyes, nose, mouth, ears and cheeks; `strands.py` finds the whisker and brow spikes, which shrink back into the fur; the holes are filled.
- **Mouth anchor:** `noseOffset` was on her right cheek; it is now `[0.11, -0.075, 0.007]`, on the lips.
- **Packing (`scripts/pack.mjs`):** keep `POSITION` as floats. `buildTailTip` reads raw positions, so quantizing them made the sitting tail swing out.
- **Rejected alternative:** a new v10 mesh from Tripo multiview (standard skeleton, clips, Cycles portrait) was turned down the same day: the face was too big and less pretty. It is archived in `references/cats/hana/v10/shipped/`.

## 7. Mocha (Fifth Real-Life Cat — Maine Coon, Photorealistic v2 HD v3.5 Rebuild)

**Mocha** v2 uses the same **Tripo HD v3.5 (`v3.5-20261108`) + 4K PBR** pipeline as Maki v2, Milky v3 and Maodie v3. It replaces the v1 stylized plush/vinyl-toy Smart Mesh model. The new model keeps the reference photo's huge brown mackerel-tabby Maine Coon look: golden-caramel ground coat with black stripes, a dark forehead "M", pale yellow-green eyes, a terracotta nose, a cream muzzle, a shaggy lion-like chest mane, lynx-tipped ears, banded legs, and a curled plume tail. It runs on the shared `QuadrupedGlbRig` (`src/render3d/catGlbRig.ts`) with the per-cat profile in `src/render3d/mochaGlb.ts`. Saved selections referencing `'maine-coon'` still migrate to `'mocha'` in `src/ui/pauseMenu.ts`.

### Provenance (Tripo Studio MCP — v2 HD v3.5 Rebuild)
- **Reference photo:** `references/cats/mocha/mocha_ref.jpg`.
- **Concept:** `concepts/concept_v2_realistic_nowhisker.jpg`. A Nano Banana front-3/4 studio photo with Maki v2's camera angle (`maki/concepts/concept_v2_realistic_clean.jpg`), four straight separated legs, a raised tail, and no whiskers (the third attempt; the first two still had short muzzle whiskers). It was cut out with Apple Vision (`VNGenerateForegroundInstanceMaskRequest`) and square-padded with 11% margin to `1072×1072` (`preprocessed/mocha_v2_real_padded.png`).
- **Portrait:** `public/models/mocha-portrait.webp`, a `1400×1200` transparent WebGL render (`dev-harness/portrait.ts`) of the upright sit. Framing: see §5b, `elev = 8`, `exp = 0.95`. Ear tips land at `y = 49` and paws at `y = 576`, matching Maki/Milky.
- **v1 (replaced):** Smart Mesh P2 plush model, task `01a25a24-3557-79a1-976a-7d9cfe0e0a13`, rigged model `01a25a26-9f6c-7200-be6f-3786c407682b`.

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. HD Mesh + 4K PBR** | `tripo_image_to_model` | `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`, `face_limit: 50000`, `texture: true`, `texture_quality: "detailed"` (4K), `pbr: true`, `delight: true` | `01a2648a-c701-737c-9d88-eb5d88189f4e` | **Base Model ID:** `01a2648c-9ef5-7bd7-a513-2e204ad03160` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a2648d-981f-7480-96de-07d796f425f4` | **Rigged Model ID:** `01a2648d-d6e1-74dc-8e2b-7dc1ffe50c2f` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "mocha"` | `01a2648e-bad3-7d79-9046-23a07f6bebbe` | **Export ID:** `01a2648f-089b-77f1-84aa-447547deedfe` |
| **4. Rig fixes** | local (glTF-Transform, `dev-harness/bake-mocha.mjs`) | HL re-parented to the pelvis; HR hock bone baked | — | — |
| **5. Whisker strip** | local (`dev-harness/thin.*` + `strip-tris.mjs`) | 1,892 triangles removed | — | `public/models/mocha.glb` |

### Rig Fixes (Baked into `mocha.glb`)
Tripo's quadruped auto-rig left two problems, fixed in the GLB by `dev-harness/bake-mocha.mjs` (local):
1. **Left hind leg hung from `tripoRoot`.** The right hind leg and the tail hang from the pelvis, so `torsoStretch` and spine posing would have left the left haunch behind. `tripo0_Right_Limb_0` was re-parented to the pelvis `tripo0_Left_Limb_0`, keeping its world transform (error `6e-8`). Bind matrices are unchanged.
2. **Right hind leg had only two bones.** `bone_27` carried everything from the knee to the paw, so the foot couldn't flex. A child bone `tripo1_Right_Limb_hock` was added at the hock: the centroid of `bone_27` vertices at `y = 0.13`, the same height as the left hock `tripo0_Right_Limb_2`. Its inverse bind matrix is the inverse of its rest world matrix. `bone_27`'s weight moves onto it with a smoothstep band from `y = 0.155` (all `bone_27`) to `y = 0.105` (all hock); 881 vertices were reweighted.

### Whisker Removal
As with Maodie, HD v3.5 sculpted thick whisker strands from a whisker-free input. The thickness scan used `thr = 0.012`, `need = 2` and `minTris = 25`, limited to the muzzle band `x > 0.3`, `0.6 < y < 0.78` in the aligned frame. The lower bound keeps the long chest-mane tuft tips, which are also thin. The upper bound keeps the lynx ear-tip tufts, which are a signature of the breed. Result: `47,624 → 45,732` triangles. Short white stubs remain on the whisker pads; they are visible in close-ups but read as whisker-pad fur at card and in-game size.

### Asset & Rig Specifications (`public/models/mocha.glb`, `src/render3d/mochaGlb.ts`)
- **File & Geometry:** `7.6 MB`, `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh, `28,227` vertices, `45,732` triangles, `29` bones (28 from Tripo plus the baked hock), `4096×4096` BaseColor / Normal / Roughness-Metallic PBR maps, no baked clips.
- **Orientation:** the GLB faces about `-Z`, turned toward `+X` like the front-3/4 concept. `rotY = -1.103` (`-63.2°`) and `offsetZ = 0.046` align the torso midline. The hips-to-shoulders least-squares fit (§5b) has slope `0.003`, so the torso is straight. Aligned spans: `X ≈ [-0.49, 0.51]`, `Y ∈ [0, 1.000]` (lynx ear tips `~0.90`, tail tip `1.000`).
- **Head turn:** the concept photo has the head turned about 45° toward the camera (the cat's right). `headRestYaw = 0.8` straightens it, with `headRestYawNeckShare = 0`, so the whole correction goes on the skull bone. Unlike Maodie, the neck root (`tripoHead_0`) sits on the chest bridge, so putting share on it swings the whole head sideways off the chest (`0.6` left it visibly off-centre). Skull-only rotation leaves no collar seam because the mane hides the junction.
- **Scale & Shading:** `MOCHA_LOCAL_SCALE = 49` (same as Maki; ear tips about `44` local units versus v1's `43.7`), `MOCHA_KO_LIFT = 0.19 * 49`, `bodyPivotY = 0.48`, `koPivotDrop = 0.38`, roughness `0.86`, `normalScale = 0.9`, albedo lift `1.05`, `disableMipmaps: true`. `BREEDS.mocha.scale` stays at `1.22`. The v1 `faceRound` warp was dropped because the HD head has true depth.
- **Torso stretch:** `tripo0_Left_Limb_0..2` (pelvis, lumbar, mid-back), `scale = 1.5`.
- **Upright sit** (before 2026-12-21; current values in §5b): `sitPitch 0.9`, `sitDrop 0.3`, `sitHindLift 0`, `frontPawHalfGap 0.045`, `frontPawAhead 0.04`, `hindForward 0.15`, `spineCurl 0.2`, tail `R 0.24` / `startDeg 60`. These are Maki's values, except the tail radius is a little wider for the heavier haunch.
- **Verified Bone Map:**
  - Spine (mislabeled as a limb): `tripo0_Left_Limb_0` (pelvis, carries both hind legs and the tail) → `_1` (`spine0`) → `_2` (`spine1`) → `_3` (chest bridge carrying both front legs and the neck).
  - Neck / head / nose: `tripoHead_0` / `tripoHead_1` (skull, all face vertices) / `bone_22` (muzzle anchor, no vertices).
  - Ears: `earL = bone_21`, `earR = tripoHead_2`.
  - Front legs are 5-bone `[scapula, shoulder, elbow, wrist, toe]` chains: FL (`-Z`) = `tripoSpine_0`, `tripoSpine_1`, `bone_10..12`; FR (`+Z`) = `bone_13..17`.
  - Hind legs are 3-bone `[hip, knee, hock]` chains with `virtualTipOffset: [0.07, -0.11, 0]`: HL (`-Z`) = `tripo0_Right_Limb_0..2`; HR (`+Z`) = `bone_26`, `bone_27`, `tripo1_Right_Limb_hock`.
  - Tail: `tripoTail_0..2` (3-bone curled plume).

---

## 8. Coco (Sixth Stylized Real-Life Cat — Seal Bicolor Ragdoll)

**Coco** replaces the procedural `ragdoll` slot using the shared `QuadrupedGlbRig` base (`src/render3d/cocoGlb.ts`). Saved player selections referencing `'ragdoll'` transparently migrate to `'coco'` in `src/ui/pauseMenu.ts`, and `GameEngine.breeds` defaults to `['milky', 'coco']`.

### Provenance (Tripo Studio MCP)
- **Reference photo:** `references/cats/coco/coco_ref.jpg`
- **Stylized concept & cutout:** `references/cats/coco/concepts/concept_v1_plush.jpg` → macOS Vision cutout & square-padded PNG (`references/cats/coco/preprocessed/coco_v1_padded.png`, `1037×1037`).
- **Portrait:** `public/models/coco-portrait.webp` (`350×300` transparent studio render sitting straight upright, matching `milky-portrait.webp`, `maki-portrait.webp`, `hana-portrait.webp`, and `mocha-portrait.webp`).

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. Smart Mesh + PBR** | `tripo_image_to_model` | `family: "smart_mesh"`, `model_version: "Nexus-v2.0-20260801"`, `quad: false`, `face_limit: 25000`, `symmetry: true`, `texture: true`, `texture_quality: "standard"`, `pbr: true`, `delight: true` | `01a25e38-d6e9-757f-b8bf-1081823946b9` | **Base Model ID:** `01a25e39-9984-7b55-8699-5befb9b33693` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a25e3a-672b-731f-8e9a-4ccd7bd3677c` | **Rigged Model ID:** `01a25e3a-eb5b-764a-a487-89cc806896b6` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "coco"` | `01a25e3b-519f-7869-853e-3b90ff2e4038` | **Export ID:** `01a25e3b-6afb-71f4-8204-c3c8a28fcb26` (Meshopt `.glb`, downloaded to `public/models/coco.glb`) |

### Asset & Rig Specifications (`public/models/coco.glb`, `src/render3d/cocoGlb.ts`)
- **File & Geometry:** `2.0 MB` (`2,124,136` bytes), `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh (`tripo_node_01a25e3b-519f-7869-853e-3b90ff2e4038`), `25,542` vertices, `25,929` triangles, `57` bones, no baked clips.
- **Rest Bounding Box & Orientation:** `X ∈ [-0.500, +0.500]` (len `1.000`), `Y ∈ [0, 0.819]` (ear tips `0.723`, tail tip `0.819`), `Z ∈ [-0.206, +0.206]` (cheek/ruff half-width `0.206`, torso `0.160`); already faces **`+X`** (`rotY = 0`).
- **Scale & Shading Tuning:** `COCO_LOCAL_SCALE = 59` (with `BREEDS.coco.scale = 1.08`, placing Coco cleanly between calico Hana `60 × 1.05` and fluffy Maki `57 × 1.2`), `COCO_KO_LIFT = 0.18 * 59`, `sitFrontReach = 0.19`, `sitDrop = 0.225`, `bodyPivotY = 0.39`, `koPivotDrop = 0.34`, dielectric roughness `0.82`, linear albedo lift `RGB(1.16, 1.16, 1.16)`, `disableMipmaps: true`, and tuned `faceRound` (`centerX: 0.355`, `centerY: 0.55`, `headScaleX: 1.2`, `headScaleZ: 0.94`, `muzzleY: 0.484`).
- **Verified Bone Quirks:**
  - `tripoSpine_0` is the **pelvis/hub** carrying `tripoSpine_1`, both hind legs, and the tail; mapping `spine0 = tripoSpine_1` and `spine1 = tripo0_Right_Limb_0` (thoracic chest bridge) decouples forward spine flex from the hind hips and tail.
  - Front legs hang symmetrically from `tripo0_Right_Limb_0`: FL (`-Z`) = `bone_35..39`, FR (`+Z`) = `bone_40..44` (both complete 5-bone chains).
  - Hind legs hang symmetrically from `tripoSpine_0`: HL (`-Z`) = `tripo0_Left_Limb_0..3`, HR (`+Z`) = `tripo1_Right_Limb_0..3` (both complete 4-bone chains).
  - Neck / Head / Nose map to `tripoHead_0` / `tripoHead_1` / `bone_19` (interior muzzle anchor so the licking tongue emerges cleanly from the mouth).
  - Tail (`tripoTail_0..2`, **`tripo1_Left_Limb_0`**) has its tip mislabeled as a hind limb just like Milky.

> The stylized v1 above is no longer loaded in game (`coco.glb` stays in the repo); see §8b.

### 8b. Coco v9 — Fawn-Chest Ragdoll (Current In-Game Model)

Coco uses `public/models/coco-anim.glb` and the [Milky v8 animation pipeline](cat-keyframe-rig-playbook.md). Her fawn ruff, seal mask, white blaze and blue eyes distinguish her from Maki on the selection screen.

**Source and alignment.** The multiview Tripo model uses the v9 concept set in `references/cats/coco/concepts/v9/`. Keep the original left and right UVs. Mirroring the left half duplicated eye highlights, cheek markings and every tuft in the ruff. In the local `references/cats/coco/blender/` workspace, `zsh build.sh` starts from `src/v8/coco_v9_rest_raw.blend` and the baked clip JSON. The v8 working filenames are retained for script compatibility.

- `scripts/center.py` recentres the head and chest by cross-section. The right forepaw and hind paw move forward by 0.072 and 0.117 model units respectively, fading to zero above the lower legs. The tail keeps its original lift.
- `v8_01c_cleanup.py --ear-r 0.094 --thin 0.014` protects the ear rims during strand removal. The export script fills small openings and validates the resulting triangles.
- `coco_v9_joints()` and `tail_points_coco_v9()` define the 41-bone rig. The final mesh has 45,721 triangles. The compressed GLB is 4.31 MB.
- `05_clips.py` uses front and hind X positions of 0.42 and −0.12, a body pivot of (0.08, 0, 0.58) and zero additional tail lift. The five-second `sit_idle` loop uses 58° pelvis pitch, 18° spine flex, 35° scapula swing and 0.08 fur compression. The left forepaw sits 0.036 units ahead of the right at equal wrist height. A 2° lateral spine bend, 3.5° head turn, −2° head tilt and a slightly relaxed right ear soften the resting pose. The tail wraps around the right haunch. The other clips are `walk`, `trot`, `gallop`, `swat_L` and `swat_R`.

**Runtime.** `src/render3d/cocoGlb.ts` sets local scale 46.4 to preserve the earlier ear height. The procedural Bunny Kick rotates around a higher pivot than the original model. Coco uses `bunnyRollDrop: 0.3` during the roll and recovery. The shared default remains 0.09. The nose anchor is calibrated for eating and grooming.

**Portrait.** Render the 700×600 transparent sitting portrait with `node dev-harness/shoot.mjs public/models/coco-portrait.webp "cat=coco&yaw=0&elev=8&dist=182&ty=27" 5231` against the local Vite server.

---

## 9b. Pico v8 — Standard Skeleton + Keyframed Clips (Current In-Game Model)

Since 2026-12-12, in-game Pico loads **`public/models/pico-anim.glb`**, built with the Milky v8 pipeline ([playbook](cat-keyframe-rig-playbook.md)). `pico.glb` (the stylized v1 below) stays in the repo, and `public/models/pico-portrait.webp` was re-rendered from the v8 model (`700×600` Retina transparent WebGL render of the upright sit, `dist = 193`, `ty = 31.8`, `elev = 8`, `exp = 0.95`; ear tips `y = 51`, paws `y = 576`).

- **Concept** (agy / Nano Banana): `references/cats/pico/concepts/v8/` (`prompt.txt`; `pico_ref.jpg` for identity, `milky_v8a_front25.png` for pose and camera only). British Blue standing in the neutral rig pose, legs apart, tail out behind, no whiskers.
- **Tripo HD v3.5** image-to-model from `pico_v8a_front25.png` (`face_limit` 50,000, 4K PBR, `delight`): task `01a26883-534c-751a-9196-7882f6eb1446`, model `01a26884-573f-72a8-b0ca-c6c79607b0f5`, export `01a26886-5682-7931-8839-24aff1b4eff3`.
- **Rest pose** (`scripts/v8_01_rest_pose.py`): seams welded (29,113 → 23,521 vertices), torso yaw −0.75°, head straightened 40.2° → 0.6°, ear tips scaled to `z = 0.752` (same as `pico.glb`, so `localScale` stays 58). The script's Milky-tuned distances are multiplied by `K = 0.752 / 0.92`.
- **Joints** (`kb_skeleton.py` → `pico_v8_joints()`): torso top ~0.61, belly ~0.22, rump x −0.44, nose (0.469, 0, 0.563). The right front leg stands ~0.05 behind the left in the mesh; each side keeps its own joints. `scripts/check_inside.py` reports bones that leave the mesh (only the thin ear tips, the nose tip and toe tips touch the skin, the same as Milky).
- **Stress test** (`edges_over_2.5x`, Milky v8 in brackets): sit 303 (406), swat 1,242 (1,493), stand 752 (872), head turn 107 (141), tail 1 (0).
- **Clips** (`scripts/05_clips.py`): Milky's choreography with every distance multiplied by `LS = 0.78` (Pico's shoulder→wrist 0.33 and hip→hock 0.39, against Milky's 0.43 and 0.49). `FRONT_X = 0.24`, `HIND_X = −0.32`, `CZ = 0.030`, `BODY_PIVOT = (−0.13, 0, 0.485)`. Gaits: walk stride 0.2681 / speed 0.383, trot 0.4239 / 1.0174, gallop 0.78 / 2.6. They are in model units, so with Pico's larger `localScale` the switch between gaits happens at about the same in-game speed as for Milky. Every clip stretches the skin less than Milky's does.
- **Export:** 5.46 MB, 29,112 vertices, 47,246 triangles, 4096² base colour + normal.
- **Profile** (`src/render3d/picoGlb.ts`): no `rotY` and no `disableMipmaps`. `bodyPivotY 0.485`, `sitDrop 0.245`, `sitUpright` (Milky's values × 0.8), `koLift 0.165 × 58`, `koPivotDrop 0.37`, `noseOffset [−0.022, 0.029, 0]`, `albedoLift [0.9, 0.92, 0.98]`, `roughness 0.86`, `normalScale 0.9`.
- **Checked** in `dev-harness/anim` (stand, sit, sit-down, walk/trot/gallop, both swats, swat while running, eat, groom, jump, KO, plus a new `yowl` row for Zoomies Yowl: the "O" mouth sits on the muzzle) and in a real match against an AI cat.

## 9. Pico v1 (Seventh Stylized Real-Life Cat — British Shorthair / British Blue)

**Pico** (British Shorthair Blue) was built with the same stylized plush/vinyl-toy pipeline and shared `QuadrupedGlbRig` base (`src/render3d/picoGlb.ts`), preserving the reference photo's chubby British Shorthair jowls, glowing copper-amber eyes, dark charcoal-slate nose, solid cool blue-grey coat, and blunt-tipped upright tail.

### Provenance (Tripo Studio MCP)
- **Reference photo:** `references/cats/pico/pico_ref.jpg`
- **Stylized concept & cutout:** `references/cats/pico/concepts/concept_v1_plush.jpg` → macOS Vision cutout & square-padded PNG (`references/cats/pico/preprocessed/pico_v1_padded.png`, `1020×1020`).
- **Portrait (v1, replaced):** the original `350×300` plush render; `pico-portrait.webp` is now the v8 render (§9b).

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. Smart Mesh + PBR** | `tripo_image_to_model` | `family: "smart_mesh"`, `model_version: "Nexus-v2.0-20260801"`, `quad: false`, `face_limit: 25000`, `symmetry: true`, `texture: true`, `texture_quality: "standard"`, `pbr: true`, `delight: true` | `01a25e73-e937-7e43-aba9-ed282a62774c` | **Base Model ID:** `01a25e75-0b4f-78d5-a0d8-6807c720d8e7` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a25e76-01f6-7627-866c-b732ee0d6560` | **Rigged Model ID:** `01a25e78-d08d-7a47-a60e-c35d34230bb6` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "pico"` | `01a25e79-63f5-7e71-b86c-beed20c15257` | **Export ID:** `01a25e79-7fd2-736c-b53c-d21d44d29f77` (Meshopt `.glb`, downloaded to `public/models/pico.glb`) |

### Asset & Rig Specifications (`public/models/pico.glb`, `src/render3d/picoGlb.ts`)
- **File & Geometry:** `1.8 MB` (`1,865,636` bytes), `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh (`tripo_node_01a25e79-63f5-7e71-b86c-beed20c15257`), `24,264` vertices, `27,232` triangles, `51` bones, no baked clips.
- **Rest Bounding Box & Orientation:** `X ∈ [-0.500, +0.500]` (len `1.000`), `Y ∈ [0, 0.834]` (ear tips `0.752`, tail tip `0.834`), `Z ∈ [-0.194, +0.194]` (chubby cheek half-width `0.194`, cobby torso `0.172`); already faces **`+X`** (`rotY = 0`).
- **Scale & Shading Tuning:** `PICO_LOCAL_SCALE = 58` (with `BREEDS.pico.scale = 1.06`, matching Coco/Hana's medium-plush stature with stockier British Shorthair cheeks and torso), `PICO_KO_LIFT = 0.185 * 58`, `sitFrontReach = 0.21`, `sitDrop = 0.265`, `bodyPivotY = 0.36`, `koPivotDrop = 0.33`, dielectric roughness `0.82`, linear albedo lift `RGB(0.86, 0.90, 0.98)` (cool slate-blue multiplier keeping his blue-grey fur rich under ACES Filmic while preserving vivid copper-amber eyes), `disableMipmaps: true`. The generated head is already plump and round (`depth/width = 0.87`), so no `faceRound` override is needed.
- **Verified Bone Quirks:**
  - `tripoSpine_0` is the **pelvis/hub** carrying `tripoSpine_1`, both hind legs, the tail, and belly bones (`bone_47..50`); mapping `spine0 = tripoSpine_1` and `spine1 = tripoSpine_2` yields a clean mid-back S-curve decoupled from the hind hips and tail.
  - `tripoHead_0` is the chest bridge carrying both front legs (`tripo0_Left_Limb_0..4` FL `-Z`, `tripo0_Right_Limb_0..4` FR `+Z` — complete symmetric 5-bone chains) and the neck (`tripoHead_1`).
  - Neck / Head / Nose map to `tripoHead_1` / `tripoHead_2` / `tripoHead_5` (centered interior muzzle anchor for treat-licking tongue placement).
  - Hind legs hang symmetrically from `tripoSpine_0`: HL (`-Z`) = `tripo1_Left_Limb_0..3`, HR (`+Z`) = `tripo1_Right_Limb_0..3` (`*_4` rides along as child toe tip).
  - Tail (`bone_40`, `bone_41`, `tripoTail_0..4`) is a complete 7-bone chain from rump base to blunt tip.

---

## 10. Didi (Eighth Real-Life Cat — Bicolor Devon Rex; v1 Stylized, Replaced In-Game by v8, See §10b)

**Didi v1** (Devon Rex) was built with the same stylized plush/vinyl-toy pipeline and shared `QuadrupedGlbRig` base (`src/render3d/didiGlb.ts`), preserving the owner photo's oversized bat-like Devon Rex ears, large round slate-blue-grey eyes, crisp white inverted-V muzzle blaze, baby-pink nose, wavy espresso-black rex coat, white chest bib, and four plump white mittens.

### Provenance (Tripo Studio MCP)
- **Reference photo:** `references/cats/didi/didi_ref.jpg`
- **Stylized concept & cutout:** `references/cats/didi/concepts/concept_v1_plush.jpg` → macOS Vision cutout & square-padded PNG (`references/cats/didi/preprocessed/didi_v1_padded.png`, `1018×1018`).
- **Portrait (v1, replaced):** the original `350×300` plush render; `didi-portrait.webp` is now the v8 render (§10b).

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. Smart Mesh + PBR** | `tripo_image_to_model` | `family: "smart_mesh"`, `model_version: "Nexus-v2.0-20260801"`, `quad: false`, `face_limit: 25000`, `symmetry: true`, `texture: true`, `texture_quality: "standard"`, `pbr: true`, `delight: true` | `01a25f1d-b655-75a4-982d-41e016569e63` | **Base Model ID:** `01a25f1e-d37b-7c68-b1d3-8f9af0a34f28` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a25f20-87d9-7671-89f3-e370ad09854c` | **Rigged Model ID:** `01a25f21-140c-7677-aca1-9943275700f7` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "didi"` | `01a25f21-4a64-7950-a38a-cb514b5e679c` | **Export ID:** `01a25f21-6667-7eab-b15e-64b3539a6596` (Meshopt `.glb`, downloaded to `public/models/didi.glb`) |

### v1 Asset & Rig Specifications (`public/models/didi.glb`, kept in the repo but no longer loaded)
- **File & Geometry:** `2.0 MB` (`2,143,324` bytes), `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh (`tripo_node_01a25f21-4a64-7950-a38a-cb514b5e679c`), `23,959` vertices, `26,124` triangles, `42` bones, no baked clips.
- **Rest Bounding Box & Orientation:** `X ∈ [-0.500, +0.500]` (len `1.000`), `Y ∈ [0, 0.756]` (Devon Rex ear tips `0.732`, tail tip `0.756`), `Z ∈ [-0.212, +0.212]` (ear/cheek half-width `0.212`, sleek torso `0.149`); already faces **`+X`** (`rotY = 0`).
- **Scale & Shading Tuning:** `DIDI_LOCAL_SCALE = 59` (with `BREEDS.didi.scale = 1.0`, matching sleek Milky's height with a slimmer Devon Rex build), `DIDI_KO_LIFT = 0.162 * 59`, `sitFrontReach = 0.19`, `sitDrop = 0.24`, `bodyPivotY = 0.38`, `koPivotDrop = 0.32`, dielectric roughness `0.82`, warm linear albedo lift `RGB(1.36, 1.32, 1.28)` so her dark wavy espresso-black coat stays readable without blowing out the snow-white blaze, chest bib, or four mittens, `disableMipmaps: true`. The head is plump and spherical in side profile (`depth/width = 0.824`), so no `faceRound` override is required.
- **Verified Bone Quirks:**
  - `tripoSpine_0` is the **pelvis/hub** carrying both hind legs and the mislabeled mid-back/chest spine (`tripo0_Left_Limb_0` mid-back → `tripo0_Left_Limb_1` upper-chest bridge carrying both front legs and `tripoHead_0`).
  - `tripoHead_0` is the combined neck/skull pivot carrying all facial bones (`bone_7..19`) and both articulated Devon Rex ear chains (`earL = tripoHead_1`, `earR = bone_10`); mapping `spine0 = tripo0_Left_Limb_0`, `spine1 = tripo0_Left_Limb_1`, `neck = head = tripoHead_0`, and `nose = bone_8` (interior chin/mouth anchor) keeps gaze stabilization decoupled from the front legs and places the treat-licking tongue cleanly inside the mouth.
  - Front legs (`bone_20..23` FL `-Z`, `bone_24..27` FR `+Z`) are 4-bone `[scapula, shoulder, elbow, wrist]` chains omitting a terminal toe bone (mitten vertices are skinned to `bone_23` / `bone_27` at `y = 0.0522`), resolved via `virtualTipOffset: [0.05, -0.0522, ±0.002]`.
  - Hind legs (`tripo1_Left_Limb_0..3` HL `-Z`, `tripo0_Right_Limb_0..3` HR `+Z`) are complete symmetric 4-bone chains.
  - Tail (`tripoTail_0..4`) is a clean 5-bone chain parented to `tripoRoot`. Its unused child `bone_41` accidentally received stray skin weights on 117 left-ear vertices (`~0.81` model units away), so `DIDI_PROFILE.stripRemoteBoneWeights` strips `bone_41` influence beyond `0.35` model units and renormalizes the remaining ear weights on template load.

---

## 10b. Didi v8 — Photoreal Mesh + Standard Skeleton + Keyframed Clips (Current In-Game Model)

Since 2026-12, in-game Didi loads **`public/models/didi-anim.glb`**, built with the Milky v8 pipeline (§3b, [cat-keyframe-rig-playbook.md](cat-keyframe-rig-playbook.md)). The v1 plush `didi.glb` stays in the repo unused. `didi-portrait.webp` was re-rendered from the v8 model (still a static PNG on the Choose Your Kitty card). Work folder: `references/cats/didi/blender/` (gitignored).

### Mesh
1. **Concept** (Nano Banana via agy, prompt in `references/cats/didi/concepts/v8/prompt.txt`): Didi standing in the neutral rig pose (legs apart, tail straight out, head forward), no collar, no whiskers. Inputs: `didi_ref.jpg` for identity, Milky's `milky_v8a_front25.png` for pose/camera only. Three angles were made; `didi_v8a_front25.png` was used.
2. **Tripo HD v3.5** image-to-model (`face_limit` 50,000, 4K PBR, `delight`), task `01a2687e-d88b-7ce5-afb7-beca76f6b59e`, model `01a26880-0445-7255-8e91-0be0093d26c5`, export `01a26881-dc84-7b0e-97bc-83156d11588a`.
3. **Rest pose** (`scripts/v8_01_rest_pose.py`, ear tips at `z = 0.92`): welded 28,653 → 24,980 verts, torso yaw −19.9°, head straightened 49.4° → 0.2°.
4. **Whiskers** (`scripts/v8_01b_dewhisker.py`): HD v3.5 sculpted muzzle and brow whiskers again. Same shape-diameter scan as Maodie/Mocha (thin `< 0.012`, ≥ 2 thin verts per face), done in Blender on the rest mesh before rigging, with two extra rules because Didi's eyelid rims and big ear sheets are thin too:
   - a patch is removed only if it **protrudes** more than 0.015 from the nearest non-thin vertex (whisker tips do, eyelids don't);
   - large patches centred above `z = 0.775` (the brow tufts, which lie flatter) are removed too; the ear region above `z = 0.84` is not scanned.
   - 1,824 faces removed, then `scripts/v8_01d_islands.py` deleted 13 small loose fragments (171 verts).
5. **Forequarter straightening** (`scripts/v8_01c_unbend.py`): the concept cat turned her chest toward the camera, so from the mid-back forward the body (chest, head and both front paws) drifted 6 cm to her right. A lateral shear `y += 0.06 · smoothstep(−0.06, 0.20, x)` puts the midline within ±5 mm along the whole body and keeps the legs vertical.
6. **Left/right symmetry** (`scripts/v8_01e_symmetrize.py`): the concept only shows Didi's right side, so Tripo invented her left. The halves came out clearly different: the white bib was wide on her right and a thin strip on her left, the face halves differed, the front right leg stood 9 cm behind the left, and the tail curved right. The script:
   - measures the centre line per 2 cm slice (body: middle of the extent above `z = 0.45`; tail: cross-section centroid), smooths it, and shears it onto `y = 0`;
   - snaps vertices within 3 mm of the plane onto it (otherwise the cut slices faces into ~430 slivers along the belly, which stretched 100×+ in the stress poses);
   - runs `bmesh.ops.symmetrize`, keeping the right half (`--keep R`, the side the concept showed). Mirrored faces keep their loop UVs, so the texture mirrors with the geometry and nothing is re-baked;
   - merges doubles and dissolves degenerate faces (0.6 mm), collapses midline edges shorter than 0.3 × the median edge, and recalculates normals. **Without this clean-up, Blender's bone heat fails** ("failed to find solution for one or more bones", every vertex group empty).
   - The pre-symmetry mesh is kept as `src/v8/didi_v8_rest_asym.blend`; rerun with `--src v8/didi_v8_rest_asym.blend --out v8/didi_v8_rest.blend`. Result: 24,463 verts, 48,541 faces.
7. **Brow & cheek hole repair** (`scripts/v8_01f_fix_face_holes.py`): step 4 deleted the sculpted brow and muzzle whisker strands without closing the resulting holes or removing the thick white whisker-base crust, leaving two open 48-edge jagged craters with white stubs above the eyes (duplicated onto both brows by step 6) plus three pairs of spiky cheek craters and side whisker twigs. The repair script trims the ragged whisker-root rings (protecting the upper eyelid below `z = 0.742`), fills and subdivides each hole into isotropic triangles faired onto a local quadratic surface fitted to the clean surrounding forehead/cheek curvature, and projects the new patch UVs symmetrically at native texel density onto clean dark-espresso forehead fur / white muzzle fur donor regions on the existing 4K atlas. Result: 24,291 verts, 48,447 faces; rig, weights, clips, `public/models/didi-anim.glb`, and `public/models/didi-portrait.webp` rebuilt from this rest mesh.

### Rig, weights, clips
- **Joints:** `didi_v8_joints()` / `tail_points_didi_v8()` in `kb_skeleton.py`. Didi's proportions came out almost the same as Milky v8 (torso top ~0.75, belly ~0.31, rump −0.57, nose x 0.62, shoulder→wrist 0.39 vs 0.40), so Milky's placement rules carried over directly. After the symmetry step the joints are mirrored too (R side written out, L = `mirror()`); both front paws are at `x ≈ 0.20`.
- **Ears:** the default ear capsule (0.03 / 0.05) left the outer half of each big Devon Rex ear on the head bone, so `03_weights.py` now takes `--ear-cap`, default `0.075,0.11`.
- **Stress test** (`edges_over_2.5x`, Didi / Milky v8): sit 177 / 406, swat 1,304 / 1,493, stand 385 / 872, head turn 19 / 141, tail 1 / 0. The clips' worst frames: swat_L 768 vs swat_R 770 (symmetric).
- **Clips:** Milky's `05_clips.py` with `FRONT_X = 0.22`, `HIND_X = −0.41`, `BODY_PIVOT = (−0.13, 0, 0.61)`; gait timings, sweeps, sit and swat keys unchanged. Strides/speeds therefore equal Milky's (`walk 0.3438 / 0.4911`, `trot 0.5435 / 1.3043`, `gallop 1.0 / 3.3333`).
- **Export:** `3.9 MB` (meshopt + quantized), ~27k vertices, 48,447 triangles, 4096² base colour + normal, 6 clips.

### Profile (`src/render3d/didiGlb.ts`)
`DIDI_LOCAL_SCALE = 47` (ear tips 0.92 × 47 = 43.2 local units, the same in-game height as v1's 0.732 × 59), `koLift 0.19 × 47`, albedo lift `(0.94, 0.92, 0.94)` (keeps the coat dark espresso instead of chestnut), roughness 0.86, `normalScale` 0.9, and Milky's v8 sit / KO / nose / clip settings. No `rotY` / `headRestYaw` / `stripRemoteBoneWeights`.

### Verified
- Engine contact sheets (`dev-harness/anim-shot.mjs`, `cat=didi`): stand, sit, sit-down, walk/trot/gallop, swat L/R standing and running, eat (tongue at the mouth), groom, jump, KO.
- Real match (`dev-harness/game-shot.mjs`, `PORT=…`): Didi vs AI, movement, swats and the Space Heater placement (reach down, click on, bask sitting in the ring), no console errors.
- Portrait framing (before 2026-12-21; current in §5b): `dist = 188`, `ty = 39.3`, `elev = 8`, `exp = 0.95` (ear tips `y = 52`, paws `y = 574`). Didi sits taller than Milky because of her ears, so Milky's framing crops her.

---

## 11. Yolo v1 (Historical Stylized Black Shorthair, Replaced by §11b)

**Yolo** was built with the same stylized plush/vinyl-toy pipeline and shared `QuadrupedGlbRig` base (`src/render3d/yoloGlb.ts`), preserving the reference photo's chubby plush black cheeks, bright pale golden-yellow wide eyes, charcoal-black nose, dark muted inner ears, and solid deep obsidian-velvet coat.

### Provenance (Tripo Studio MCP)
- **Reference photo:** `references/cats/yolo/yolo_ref.jpg`.
- **Stylized concept & cutout:** `references/cats/yolo/concepts/concept_v1_plush.jpg` → macOS Vision cutout & square-padded PNG (`references/cats/yolo/preprocessed/yolo_v1_padded.png`, `1037×1037`).
- **Portrait:** `public/models/yolo-portrait.webp` (`350×300` transparent studio render sitting straight upright, matching `pico-portrait.webp` and `milky-portrait.webp`).

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. Smart Mesh + PBR** | `tripo_image_to_model` | `family: "smart_mesh"`, `model_version: "Nexus-v2.0-20260801"`, `quad: false`, `face_limit: 25000`, `symmetry: true`, `texture: true`, `texture_quality: "standard"`, `pbr: true`, `delight: true` | `01a25f1f-66e9-71f2-84e5-35e2e7209e7c` | **Base Model ID:** `01a25f20-8537-715d-9dac-3b84e722a34e` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a25f21-5bb1-7939-85d7-c973fc5e42ed` | **Rigged Model ID:** `01a25f22-378e-7249-8e57-a18e02b133ce` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "yolo"` | `01a25f22-bac4-7243-9b2b-ff2fe52fe563` | **Export ID:** `01a25f22-d072-7cab-9620-c4d84f3e7894` (Meshopt `.glb`, downloaded to `public/models/yolo.glb`) |

### Asset & Rig Specifications (`public/models/yolo.glb`, `src/render3d/yoloGlb.ts`)
- **File & Geometry:** `1.6 MB` (`1,631,616` bytes), `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh (`tripo_node_01a25f22-bac4-7243-9b2b-ff2fe52fe563`), `24,968` vertices, `26,567` triangles, `69` bones, no baked clips.
- **Rest Bounding Box & Orientation:** `X ∈ [-0.500, +0.500]` (len `1.000`), `Y ∈ [0, 0.856]` (ear tips `0.760`, tail tip `0.856`), `Z ∈ [-0.199, +0.199]` (chubby cheek half-width `0.199`, cobby torso `0.173`); already faces **`+X`** (`rotY = 0`).
- **Scale & Shading Tuning:** `YOLO_LOCAL_SCALE = 58` (with `BREEDS.yolo.scale = 1.04`, matching Pico/Hana's cobby plush stature), `YOLO_KO_LIFT = 0.185 * 58`, `sitFrontReach = 0.21`, `sitDrop = 0.255`, `bodyPivotY = 0.37`, `koPivotDrop = 0.33`, dielectric roughness `0.82`, linear albedo lift `RGB(1.15, 1.15, 1.18)` (preserves cheek, muzzle, and paw contours on the deep velvet-black coat under ACES Filmic while keeping the golden-yellow eyes vibrant), `disableMipmaps: true`. The generated head is already plump and spherical (`depth/width = 0.847`), so no `faceRound` override is required.
- **Verified Bone Quirks:**
  - `tripoRoot` directly parents `tripoSpine_0`, both hind legs (`tripo1_Left_Limb_0`, `tripo1_Right_Limb_0`), and the tail base (`bone_62`), so mapping `spine0 = tripoSpine_0` and `spine1 = tripoSpine_1` keeps lumbar/mid-back S-curve flex cleanly decoupled from the hind hips and tail.
  - `tripoSpine_2` is the chest bridge carrying both front legs and the neck (`tripoHead_0`). Tripo auto-rig labeled the Front Right scapula `tripoSpine_3` (`+0.2362, 0.4807, +0.0527`), symmetrically mirroring Front Left's `bone_44` (`+0.2362, 0.4807, -0.0527`), giving two complete symmetric 5-bone front chains (`FL`: `bone_44`, `tripo0_Left_Limb_0..3`; `FR`: `tripoSpine_3`, `tripo0_Right_Limb_0..3`).
  - Neck / Head / Nose map to `tripoHead_0` / `tripoHead_2` / `tripoHead_7`, with symmetric individual ear chains `earL = bone_28` and `earR = bone_7`.
  - Hind legs (`tripo1_Left_Limb_0..3`, `tripo1_Right_Limb_0..3`) and tail (`bone_62`, `tripoTail_0..4`, `bone_68`) are complete symmetric chains.

---

## 11b. Yolo v9 — Independent HD Black Shorthair (Current In-Game Model)

The game loads `public/models/yolo-anim.glb`. The 700×600 transparent selection portrait comes from this same rig. The original stylized `yolo.glb` is retained for provenance.

- **Source.** Yolo’s owner photograph (`references/cats/yolo/yolo_ref.jpg`) guided a new three-quarter standing reference (`references/cats/yolo/v9/src/yolo.png`). A single Tripo HD v3.5 (`v3.5-20261108`) generation used standard geometry, 50,000 target triangles, detailed 4K texture, PBR and delight. The mesh and textures were generated for Yolo. The shared Blender workflow supplies the rigging and motion algorithms.
- **Tripo IDs.** Image-to-model task `01a26bec-fbe5-70bd-8209-51120d2de9f4`, model `01a26bee-089e-7b77-bced-cc29cc69d0f0`, export `01a26bee-a3a4-72e2-8ddf-efc22ed48317`. Original GLB in `references/cats/yolo/v9/src/yolo_tripo.glb`.
- **Geometry and coat.** 32,423 exported vertices and 48,962 triangles. Blender straightens the head and tail, aligns the paws and softens creases around the elbows and lower jaw. The face uses Yolo’s photographed eyes. The coat retains the Tripo fur pattern and original 4096×4096 normal map. The game uses fixed roughness 0.86 and normal scale 0.9.
- **Rig and animation.** 41 joints fitted to the new mesh. All seven clips were baked on Yolo, including a 0.45 s sit transition, 5 s seated loop, walk, trot, gallop and left/right swats. Local scale 48 preserves ear height (44.16 local units, formerly 44.08). Shadow Clones use the same profile.

---

## 12. Momo (Classic Silver Tabby American Shorthair)

**Momo** replaces the procedural `american-shorthair` slot using the shared `QuadrupedGlbRig` base (`src/render3d/momoGlb.ts`). Saved player selections referencing `'american-shorthair'` transparently migrate to `'momo'` in `src/ui/pauseMenu.ts`, while `src/audio/index.ts` retains `'american-shorthair'` as the string key for `VOICE_FALLBACK_BREED` so existing voice clips in `public/audio/cats/american-shorthair/` continue working for all breeds.

### In-game model (`public/models/momo-anim.glb`)

Momo uses Milky's standard Blender skeleton with independent joint placement and weights. Both profiles use `src/render3d/standardCatSkeleton.ts`. The separate legs on the original Momo mesh allowed us to retain its flank markings. The rebuild reshapes the head, chest, limbs and tail, projects facial landmarks from the seated photo onto the original UVs and adds tapered whiskers. The second pass uses the generated standing reference in `references/cats/momo/concepts/v2/momo-standing.png` for proportions and flank texture. The single real photo only shows a seated front view. Side markings and tail length are inferred. The model faces +X at local scale 46. Its seven tail bones span 0.634 model units, down from 0.880 in the first pass. Match the resting pitch offsets in `momoGlb.ts` to the start of the Blender `sit_down` clip.

- `sit_down` tracks sit progress in both directions. The front paws step back in sequence and the tail curves around the left haunch. The five-second `sit_idle` loop takes over near the end.
- `walk`, `trot` and `gallop` cover 0.3125, 0.5 and 0.9333 model units per cycle. Keep the gait metadata in `momoGlb.ts` synchronized with the Blender bake.
- `swat_L` and `swat_R` use the same attack timing as Milky. The selection card uses the static portrait below, re-rendered from this remodel.

The ignored source folder is `references/cats/momo/blender/` in the worktree and `references/cats/momo/blender-v2/` in the main checkout, where the first pass remains archived separately. Run `npm ci --prefix tools` there, then `bash rebuild.sh all` to rebuild from the decoded mesh and photo. Run `bash rebuild.sh` to rebake only the animations and export. The scripts use Blender 5.3 on macOS.

### Provenance (Tripo Studio MCP)
- **Reference photo:** `references/cats/momo/momo_ref.jpg`
- **Stylized concept & cutout:** `references/cats/momo/concepts/concept_v1_plush.jpg` → macOS Vision cutout & square-padded PNG (`references/cats/momo/preprocessed/momo_v1_padded.png`, `1020×1020`).
- **Portrait:** `public/models/momo-portrait.webp` (`1400×1200` transparent WebGL render of the remodeled model, `dev-harness/portrait.ts` playing `sit_idle` at `t = 0.4`, sitting straight upright and matching `milky-portrait.webp`, `coco-portrait.webp` and `pico-portrait.webp`; framing in §5b, `elev = 8`, `exp = 0.95`). The first pass shipped a `350×300` portrait of the original Tripo model; it was replaced when the remodel landed.

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. Smart Mesh + PBR** | `tripo_image_to_model` | `family: "smart_mesh"`, `model_version: "Nexus-v2.0-20260801"`, `quad: false`, `face_limit: 25000`, `symmetry: true`, `texture: true`, `texture_quality: "standard"`, `pbr: true`, `delight: true` | `01a25f1f-9c54-7692-8d0a-b7d982f3e5a0` | **Base Model ID:** `01a25f20-a971-71c9-af54-dc5a5707f3d2` |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` (Tripo default spec) | `01a25f21-80c2-7a35-add4-b6ebf07f3d1f` | **Rigged Model ID:** `01a25f21-c94f-7c80-b170-d3168c885964` |
| **3. GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "momo"` | `01a25f22-2fc3-7d82-a6f1-50fe95d18d88` | **Export ID:** `01a25f22-4fe3-72b2-8a67-35048d2b84c3` (Meshopt `.glb`, downloaded to `public/models/momo.glb`) |

### Original mesh and retired auto-rig (`public/models/momo.glb`)
- **File & Geometry:** `2.6 MB` (`2,729,540` bytes), `KHR_mesh_quantization` + `EXT_meshopt_compression`, 1 skinned mesh (`tripo_node_01a25f22-2fc3-7d82-a6f1-50fe95d18d88`), `23,883` vertices, `25,198` triangles, `52` bones, no baked clips.
- **Rest Bounding Box & Orientation:** `X ∈ [-0.500, +0.500]` (len `1.000`), `Y ∈ [0, 0.807]` (ear tips `0.710`, tail tip `0.807`), `Z ∈ [-0.188, +0.188]` (chubby cheek half-width `0.188`, torso `0.146`); already faces **`+X`** (`rotY = 0`).
- **Scale & Shading Tuning:** `MOMO_LOCAL_SCALE = 60` (with `BREEDS.momo.scale = 1.02`, matching Milky's agile stature with classic American Shorthair plush cheeks), `MOMO_KO_LIFT = 0.178 * 60`, `sitFrontReach = 0.20`, `sitDrop = 0.25`, `bodyPivotY = 0.36`, `koPivotDrop = 0.33`, dielectric roughness `0.82`, linear albedo lift `RGB(1.12, 1.12, 1.12)` (keeps the frosty silver-white chest and paws crisp while keeping the high-contrast charcoal classic bull's-eye flank swirls bold under ACES Filmic), `disableMipmaps: true`. The generated head is already plump and spherical (`depth/width = 1.005`), so no `faceRound` override is needed.
- **Verified Bone Quirks:**
  - `tripoRoot` directly parents the lumbar spine (`tripoSpine_0`), both hind legs (`tripo1_Left/Right_Limb_0`), and the tail (`tripoTail_0`); mapping `spine0 = tripoSpine_0` and `spine1 = tripoSpine_1` keeps forward spine flex cleanly decoupled from the hips and tail.
  - `tripoSpine_2` is the chest bridge carrying both front legs and the neck (`tripoHead_0`); the front scapulae are labeled `tripoSpine_3` (FL, `-Z`) and `bone_33` (FR, `+Z`), followed by `tripo0_Left_Limb_0..3` and `tripo0_Right_Limb_0..3` (complete symmetric 5-bone front chains).
  - Neck / Head / Nose map to `tripoHead_0` / `tripoHead_2` / `bone_18` with `noseOffset: [-0.048, -0.015, -0.014]` so the virtual mouth/tongue anchor sits cleanly inside the snout `(0.430, 0.476, 0.000)` matching Milky and Pico. Individual ear bones map to `earL = bone_22` and `earR = tripoHead_3`.
  - Hind legs (`tripo1_Left_Limb_0..3`, `tripo1_Right_Limb_0..3`) and tail (`tripoTail_0..4`, `bone_51`) are complete symmetric chains.

---

## 13. Historical Provenance: Milky v1 (Original Tripo Account IDs)

The original photo-direct realistic Milky v1 assets remain in the connected **Tripo Studio personal account**:

| Stage | MCP Tool | Key Parameters | Task ID | Resulting Asset / Export ID |
|---|---|---|---|---|
| **1. 3D Mesh + PBR** | `tripo_image_to_model` | `family: "hd"`, `model_version: "v3.5-20261108"`, `geometry_quality: "standard"`, `face_limit: 30000`, `texture: true` (2K), `pbr: true`, `delight: true` | `01a25912-a8cc-7e4b-85d0-44251d1dbb42` | **Base Model ID:** `01a25913-eeea-7e66-bef7-b24d446c9cd9` (`18,196` verts) |
| **2. Quadruped Rig** | `tripo_rig_model` | `topology: "quadruped"` | `01a25915-5cd1-7502-9e01-373e2b9c7f6f` | **Rigged Model ID:** `01a25915-c682-73e1-9459-f704c46e36c4` (`49` joints) |
| **3. Walk Retarget** | `tripo_retarget_model` | `motion_id: "preset:quadruped:walk"` | `01a25916-b452-760b-87d6-f2b5e24baaf6` | Attached clip (`2.5667s`, `22` channels) |
| **4. Baked GLB Export** | `tripo_export_model` | `format: "glb"`, `name: "milky"` | `01a25917-59a8-75ee-a08d-f54381f77135` | **Export ID:** `01a25917-8886-765f-a8e1-06f2422104e6` (`2.61 MB`, replaced by v2) |

---

## 14. Playbook: Modeling & Adding Another Real-Life Cat

### Step 1 — Gather Reference Photos
- Collect 2–4 well-lit photos covering the coat markings from the side, face/eyes close-up, chest, and back/spine stripe.

### Step 2 — Generate a Neutral-Stance Stylized Concept (Recommended)
- Feed the reference photos into **Nano Banana 3** (or equivalent image generator) to produce a **single 3/4-view stylized plush/vinyl-toy concept** with:
  - All four legs **straight down, symmetric, and separated** (never mid-stride or sitting).
  - Smooth matte felt silhouette (no spiky fur tufts, no whiskers, no collar, no outlines).
  - Flat shadowless studio lighting on a pure white background, eyes looking straight ahead.
- Cut out the foreground onto a transparent PNG (e.g., macOS Vision `VNGenerateForegroundInstanceMaskRequest`) and square-pad with ~10–12% margin.

### Step 3 — Generate, Rig & Export in Tripo Studio MCP
1. Upload the padded PNG via `tripo_create_image_upload_grant` + HTTP `PUT`.
2. Run `tripo_image_to_model` (`pbr: true`, `delight: true`, `face_limit: 30000`, 2K texture; Smart Mesh or HD v3.5).
3. Inspect the preview via `tripo_get_model_asset`, then run `tripo_rig_model` (`topology: "quadruped"`).
4. Export to GLB via `tripo_export_model` (`format: "glb"`) and download via `curl --http2` to `public/models/<slug>.glb`.

### Step 4 — Verify Skeleton & Wire Into Kitty Brawl
1. **Inspect actual bone coordinates before writing code:** Never trust Tripo's `0_Left`/`0_Right`/`1_Left`/`1_Right` bone labels blindly—dump all bone world positions in rest pose to confirm which chain is FL/FR/HL/HR/Tail and whether the model faces `+X` or `-Z`.
2. **Use `MeshoptDecoder` + `SkeletonUtils.clone`:** Clone both skeleton and materials per player instance, force dielectric fur shading (`metalness = 0`, `metalnessMap = null`), and drive locomotion/jump via `MilkyGlbRig`'s stride-locked IK pattern rather than raw baked clips.
3. **Register the new playable cat in:**
   - `src/types.ts` — add `'<slug>'` to `CatBreed`
   - `src/render/cat.ts` — add `BREEDS['<slug>']`, add to `BREED_ORDER`, and register the portrait image in `drawCatPortrait`
   - `src/style.css` — update `.breed-row` `grid-template-columns` if adding a column
   - `src/audio/index.ts` — add voice pitch multiplier in `BREED_PITCH`
   - `src/render3d/cat3d.ts` & `src/render3d/overlay2d.ts` — route the breed to its GLB rig, disable plush squash-and-stretch during jump, and tune `overheadHeight` so the floating HP bar clears the tail/ears
4. **Verify visually before merging:** Check side-view walk/trot/gallop/sit/jump filmstrips and deterministic in-game Playwright captures (floor-to-table jump, table-to-chair jump, drop jump to floor, flat hop, claw swipe, throw, treat licking, KO) with zero console errors.

---

## Licking another cat (heal, revive, victory)

All three share one contact-based pose (`src/render3d/allyLick.ts` + `applyAllyLick` in `catGlbRig.ts`), so new cats need no tuning:

- **Contact:** ~1,300 skin points of the licked cat are re-skinned each frame. The muzzle goes to the first fur it meets: from above on a curled-up sleeper, from the side on a cat that is up. Everything else lies behind that plane, so the licking head always ends up on top.
- **Pose:** the body leans, the neck aims and the head turns to put the mouth on that spot, before the leg IK. The neck stays within `ALLY_LICK.neckLift` / `neckLower` of its rest angle. If the reach is awkward, the cat shuffles closer or back (`lickShift`, visual only).
- **Standing distance:** `SLEEPER_LICK_DIST` and `ALLY_LICK_DIST` in `src/engine.ts`.
- **Mouth position:** measured at load by `measureMuzzle`. Read rest vertices with `mesh.getVertexPosition` (through the bones); raw positions of the compressed GLBs are not at model scale.

## Wearing the Healing Pack and the shield vest

Both hang on one anchor on the spine (`backAccessoryAnchor`), and `src/render3d/backFit.ts` fits the pack to each breed:

- **Measure through the bones.** Compressed (meshopt) GLBs store normalized positions and keep their real size in the bind matrices. Reading `geometry.attributes.position` directly put the anchor 1.4-3.8 world units too high on Coco, Pico, Milky, Didi, Yolo and Momo, so the pack floated. Use `restSkin()` for any rest-pose measurement.
- **Underside.** The bag's bottom is molded to the measured back (or to the vest, when one is worn) and pressed 0.9 units into the fur. Only the bag bounces; the straps stay tight.
- **Straps.** Two closed loops around the whole torso. Rings measured on the rest pose move with the bones of the fur they lie on, the straps are read off those rings every frame, and live skin that bulges past them (a sitting cat's thighs, Milky's `SitRelax` morph) pushes them out, so they always lie on top of the fur.
- **Per-breed settings.** `packStrapX` moves the straps along the body: Coco's knees reach under the middle of the bag, so hers sit further forward. `sleepDrop` keeps the curled-up pose on the floor for breeds whose measured belly height would leave it hovering.

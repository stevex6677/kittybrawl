# Playbook: Standard Skeleton + Keyframed Clips for Another Cat

How to give another cat what Milky v8 has (see [cat-3d-modeling.md §3b](cat-3d-modeling.md#3b-milky-v8--standard-skeleton--keyframed-clips-current-in-game-model)):

- a clean hand-built skeleton instead of Tripo's auto-rig;
- keyframed `sit_idle` / `walk` / `trot` / `gallop` / `swat_L` / `swat_R` clips;
- the same runtime clip layer.

Everything else (jumps, KO, skills, eating, grooming) stays procedural.

The runtime side is already generic: any profile with `clips` gets the layer. Most of the work is in Blender. Done so far: Milky (the pilot), Pico ([cat-3d-modeling.md §9b](cat-3d-modeling.md#9b-pico-v8--standard-skeleton--keyframed-clips-current-in-game-model)) and Didi ([cat-3d-modeling.md §10b](cat-3d-modeling.md#10b-didi-v8--photoreal-mesh--standard-skeleton--keyframed-clips-current-in-game-model)). **Copy the scripts from `references/cats/didi/blender/scripts`**: that copy is cat-agnostic (see [§8](#8-making-the-scripts-cat-agnostic)) and has the whisker and straightening steps.

---

## 0. Before you start

| Check | Why |
|---|---|
| **Legs separated in the mesh** (daylight between all four legs, the tail clear of the hind legs) | Bone heat can't separate merged legs, so the skin tears or sticks together. Milky's v3 mesh failed this and had to be regenerated (§2). |
| **Head roughly straight, body roughly along one axis** | The rest-pose script straightens a modest yaw (Milky: 42°), not a twisted body. |
| **Existing in-game ear-tip height** (from `cat-3d-modeling.md`) | Scale the new mesh to the same ear height so `localScale` and the HP-bar offsets stay valid. |
| **Which skills the cat has** | Their poses stay procedural on the new skeleton and must be checked (§7). |

Rough effort for a realistic HD cat:

| Step | Time |
|---|---|
| Joint placement (the hand step) | 1–2 h |
| Tuning clips to its proportions | 1 h |
| Verifying in the engine | 1 h |
| Scripts | minutes each |

Short, round stylized cats (Pico, Yolo, Momo) need smaller strides, and probably their own motion style. Didi's regenerated photoreal mesh turned out to have Milky's proportions, so Milky's clip settings worked almost unchanged. See §10 for Coco’s seated pose and paw alignment.

---

## 1. Work folder

```
references/cats/<slug>/blender/            # gitignored, like all of /references/
  scripts/   (copy from references/cats/didi/blender/scripts)
  tools/     (npm i @gltf-transform/cli @gltf-transform/core @gltf-transform/extensions meshoptimizer)
  src/ out/ renders/
```

Before archiving a worktree, copy the folder to the main checkout. Exclude `tools/node_modules` and `renders/tmp`:

```
rsync -a --exclude tools/node_modules --exclude renders/tmp \
  references/cats/<slug>/blender/ ~/Projects/my-dart-game/references/cats/<slug>/blender/
```

Blender runs headless:

```
/Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/<x>.py -- <args>
```

---

## 2. Mesh (only if the legs are merged)

1. **Concept image (agy / Nano Banana).**
   - Inputs: the cat's portrait or owner photos.
   - Prompt: *"photorealistic <coat description> cat standing in a neutral rig pose, all four legs straight and clearly apart, tail held out behind clear of the legs, head straight, ~20° front-3/4 view, plain light background"*.
   - Milky's prompt is in `references/cats/milky/concepts/v8/prompt.txt`.
2. **Tripo Studio image-to-model, HD v3.5.** `face_limit` 50,000, 4K PBR. Documented cost ≈ 55 credits.
3. **Export as GLB, then decode the Meshopt/quantized file:**

   ```
   node scripts/decode.mjs src/<slug>_tripo.glb src/<slug>_decoded.glb
   ```

## 3. Rest pose — `v8_01_rest_pose.py`

The script:
- turns the mesh to +X forward (Tripo exports face +Y, hence the −90° turn);
- welds UV seams;
- fits the torso level;
- scales the ear tips to `EAR_TIP_Z`;
- puts it on the floor;
- straightens the head iteratively.

Per cat, change the input/output paths, `EAR_TIP_Z` and the object name.

**Check:** the `renders/*_rest_sheet.png` views should show:
- nose on +X;
- head yaw under 1°;
- feet at z = 0;
- symmetric from the front.

## 4. Skeleton joints — the hand step (`kb_skeleton.py`)

Write `<slug>_joints()` and `tail_points_<slug>()` next to `milky_v8_joints()`, and add a `VARIANTS` entry. Coordinates are Blender world: X forward, Y = cat's left, Z up. `scripts/v8_landmarks.py` prints geometric landmarks (nose, ear tips, paw centroids, rump, tail centre line) to start from.

Placement rules that mattered for Milky:

- **Spine:** 7 points from the rump (pelvis head) to the withers. Keep them inside the upper third of the torso, not at the belly centre, or the back folds.
- **Scapula:** runs from above and behind the shoulder down to the shoulder joint, at the front of the ribcage.
- **Elbow:** behind and below the shoulder, at the back of the forearm mass, at roughly chest-bottom height. A high elbow drags chest skin.
- **Wrist (`front_paw` head):** at the carpal pad, about 0.09 above the floor.
- **Toe joint:** at the pads, z ≈ 0.035, with the toe tail at the toe tips.
- **Hip:** inside the thigh mass, ahead of the rump.
- **Knee:** forward.
- **Hock:** back, at about 0.14.
- **Foot and toe:** the same pad rules as the front paw.
- **Tail:** follow the tail's centre line, resampled to 7 bones.
- **Ears:** base inside the skull, 2 bones along the ear.
- **Asymmetric meshes:** keep each side's own joints. Clips are posed from each leg's own joints, so the asymmetry doesn't matter.

Run `02_build_rig.py --variant <v> --xray` and inspect `renders/p2_xray_<v>_sheet.png`. Iterate until every bone sits inside its limb.

## 5. Rig, weights, stress test

```
Blender ... scripts/02_build_rig.py -- --variant <v>          # armature + IK/pole controls + bone heat
Blender ... scripts/03_weights.py   -- --variant <v>          # fixes B,E,F,S,K (the defaults)
Blender ... scripts/04_stress_poses.py -- --rigs <v> --tag _<v>
```

- **Weights:** keep the default fix set. On Milky, the other fixes (A/C/D) and hard trimming made the result worse.
- **Pass bar:** compare `edges_over_2.5x` per pose in `renders/stress_metrics_<v>.json` with Milky v8: sit 406, swat 1,493, stand 872, head turn 141, tail 0. Look at the heat renders too: red patches are fine at armpits under extreme reach, and not fine on the face, back or haunch.

## 6. Clips — `05_clips.py`

```
Blender ... scripts/05_clips.py -- [--clips walk,gallop] [--close] [--frames 8]
```

Writes `out/<slug>_clips.json` and filmstrips `renders/clip_<name>.png`.

Per-cat tunables (all near the top of the script):

| Name | What | Milky v8 | Scale with |
|---|---|---|---|
| `FRONT_X`, `HIND_X` | Neutral standing pad x | 0.30 / −0.386 | The mesh's resting paw positions |
| `BODY_PIVOT` | Body pitch/roll pivot | (−0.13, 0, 0.60) | Mid-back |
| `GAITS[*].sweep` | Stance travel per step | 0.22 / 0.25 / 0.30 | Leg length (shoulder→wrist) |
| `GAITS[*].lift`, `wristLift` | Paw lift in swing | — | Leg length |
| `GAITS[*].T`, `duty`, `off` | Cycle time, stance fraction, footfall order | — | Keep. `T × 60` must be an integer, or the loop seam drops a frame. |
| Gallop `flex` / `pitch` | Spine gather/extend, body pitch | ±15° flex (±7.5° per side), ±5° pitch | More compresses the front legs (§9). |
| Sit: `D(-56)` pelvis pitch | Sitting angle (drop to the floor is automatic) | 56° | Cats with long backs may need more |
| Swat `keysW` | Wrist keys relative to the shoulder | Strike at face height | Leg length |

Always check the filmstrips. Use `--close` for leg close-ups. Look for:
- paws sinking or floating in stance;
- paws bent backwards in swing;
- the elbow popping forward;
- the tail poking into the floor;
- a seam pop at the loop point (the last frame should equal the first).

## 7. Export and game integration

1. **Export:**

   ```
   Blender ... scripts/06_export.py
   tools/node_modules/.bin/gltf-transform resample out/<slug>-anim-raw.glb /tmp/a.glb
   tools/node_modules/.bin/gltf-transform meshopt /tmp/a.glb out/<slug>-anim.glb --level medium
   cp out/<slug>-anim.glb <repo>/public/models/<slug>-anim.glb
   ```

   Use a **new** file name. Keep the old GLB and portrait PNG; the Choose Your Kitty card stays a static PNG. Target size is ≤ 8 MB (Milky: 5.4 MB).

2. **Profile (`src/render3d/<slug>Glb.ts`):** copy `MILKY_PROFILE`'s v8 shape.
   - No `rotY` / `offsetZ` / `headRestYaw` / `stripRemoteBoneWeights` / `torsoStretch` (the GLB is already aligned and clean).
   - Use the standard `bones` map and 5-bone front / 4-bone hind `legDefs`.
   - Set `clips.gaits` with `stride` / `speed` copied from the `GAITS` line that `05_clips.py` prints. They **must** match, or the paws skate.
   - Re-tune these against the new mesh: `sitPitch` / `sitDrop` / `sitUpright` (still used for the sit-down blend and seated skills), `koLift`, `koPivotDrop`, `noseOffset` (treat-licking tongue).

3. **Skills:** the clip layer already backs off for Mocha's rampage (`rStand`), Hana's laser (`lHold` / `lSit`), the hunt, Hairball Storm, peeing, hissing and yowling. Bunny Kick takes over the whole body before clips run. Any **new** full-body skill pose needs its own gate in the `wSit` / `wLoco` terms in `catGlbRig.ts` (section E2).

## 8. Making the scripts cat-agnostic

Milky's own folder is still hard-coded to Milky. The following variants adapt it for other cats.

> **Pico (second cat, 2026-12-12)** was done by copying the folder and renaming instead (`sed` of `'Milky'`/`MilkyRig`/`milky_v8`/`milky-anim`), then scaling the hard-coded distances. Two scale factors cover it: `K = new ear-tip height / 0.92` in `v8_01_rest_pose.py` (rump band, head-straightening armature, render framing), and `LS = new leg length / Milky leg length` in `05_clips.py` (gait sweeps and lifts, bobs, IK pole offsets, sit placement, swat wrist keys). See `references/cats/pico/blender/scripts` and [cat-3d-modeling.md §9b](cat-3d-modeling.md#9b-pico-v8--standard-skeleton--keyframed-clips-current-in-game-model).

> **Didi (2026-12-12)** went further and made the scripts cat-agnostic. **Prefer copying Didi's folder** (`references/cats/didi/blender/scripts`):

- **`kb_common.py`** takes the cat from the folder name (`references/cats/<slug>/blender`): `kb.CAT`, mesh object `kb.OBJ` (`'Didi'`), armature `kb.RIGOBJ` (`'DidiRig'`), and the paths `kb.V8_REST` / `kb.V8_RIG` / `kb.V8_WEIGHTED` (`src/v8/<slug>_v8_*.blend`), `kb.CLIPS_JSON`, `kb.EXPORT_RAW`. Every script uses these, so copying the folder is enough.
- **`kb_skeleton.py`:** the `v8` variant is the folder's cat; add `<slug>_joints()` / `tail_points_<slug>()` and point `VARIANTS['v8']` at them (Milky's are kept as `milky_v8`). `02_build_rig.py` / `03_weights.py` default to `--variant v8`, and `04_stress_poses.py` to `--rigs v8`.
- **Per-cat constants still to edit by hand:** `EAR_TIP_Z` in `v8_01_rest_pose.py`; `FRONT_X`, `HIND_X`, `BODY_PIVOT` and the sit pitch in `05_clips.py`; `--ear-cap` in `03_weights.py` (wide for big ears).
- **Mesh clean-up steps** (run after `v8_01_rest_pose.py`, all on the rest blend, before rigging), each with tunables at the top:
  - `v8_01b_dewhisker.py [--preview] [--apply]`: remove sculpted whiskers (renders the selection in red first).
  - `v8_01c_unbend.py`: shear a sideways-drifting forequarter back onto the midline (measure first; Didi needed 6 cm).
  - `v8_01d_islands.py [--apply]`: delete small loose fragments.
  - `v8_01e_symmetrize.py [--keep R|L] [--src/--out …]`: mirror the side the concept showed onto the other side (geometry and texture, through the shared UVs). Tripo invents the unseen side, so markings like a white bib come out lopsided. Keep its midline snap and clean-up: raw `symmetrize` slivers make bone heat fail. Afterwards, write the joints symmetric (L = `mirror()` of R).
  - `v8_render_rest.py`: re-render `renders/v8_rest_sheet.png` after any of them.

**Coco v9** uses a separate folder-based setup in `references/cats/coco/blender/scripts`. It preserves each side’s fur markings.

- **`kb_common.py`** derives `CAT` from the folder (`references/cats/<slug>/blender`), `NAME = CAT.capitalize()` (mesh object) and `RIG = NAME + 'Rig'`. All scripts use these and `src/v8/<slug>_v8_*`, `out/<slug>_v8_clips.json`, `out/<slug>-anim-raw.glb`.
- **`kb_skeleton.py`**: add `<slug>_v8_joints()` / `tail_points_<slug>_v8()` and point `VARIANTS['v8']` at them (the copy only carries its own cat's variant).
- **`05_clips.py` per-cat constants:** `FRONT_X`, `HIND_X`, `BODY_PIVOT`, `TAIL_LIFT`, `SIT_PITCH` / `SIT_FLEX` / `SIT_SCAP` / `SIT_SINK` / `SIT_TAIL_Z` / `SIT_TAIL_GAP` / `SIT_TAIL_END` / `SIT_PAW_AHEAD` / `SIT_PAW_GAP` (each also a `--sit-*` flag for sweeps), swat `keysW`. Coco’s sit staggers the front paw targets slightly along X while keeping both wrists level.
- **New flags:** `--sheet <clip>:<t,...>` (5-view stills), `--reach-only` (print target vs. reached wrists and the lowest vertex, no renders), `--dry` (don't write the JSON).
- **New helpers:** `whisker_diag.py` (thickness histogram + red highlight), `tail_line.py` (tail centre line with no z cut-off, for drooping tails).

## 9. Verify

**Engine contact sheets** (local `dev-harness/anim.{html,ts}` + `anim-shot.mjs`, with a dev server running):

```
node dev-harness/anim-shot.mjs out.png "cat=<slug>&rows=stand,sit,sitdown,walk,trot,gallop,swat,swatL,swatrun,eat,heal,jump,ko&cols=6&view=side" <port>
```

- Add the cat's profile to `profiles` in `dev-harness/anim.ts`.
- Views: `side`, `q34`, `front`, `game` (the top-down gameplay angle).
- Close-ups: `dist=120&tx=12&ty=18&cw=320&ch=260`.
- The grid scrolls with the distance travelled, so planted paws should stay on one grid spot.

**In-game:** `dev-harness/game-shot.mjs` with `DPR=2` and `STEPS` drives a real match: Enter through the menus, `]` adds a blue AI, WASD moves, H swats. Keep HP full from the page with:

```
window.__kittyBrawl.engine.players.forEach(p => p.hp = p.maxHp)
```

**Checklist:**
- sit loop has no pop;
- sit-down blend;
- walk / trot / gallop with no skating and no backwards paws;
- swat on both sides, standing and running;
- each of the cat's skills;
- jump, KO, eating (tongue at the mouth), grooming;
- `npm run build` passes.

## 10. Lessons from Milky

- **Bone names:** use only `[a-z0-9_]`. Three.js strips `.` from track names.
- **The four-influence limit causes most deformation damage.** Re-smooth after it (fix K). Don't hard-trim.
- **Swinging front legs** need an explicit wrist path, with the paw fold relative to the forearm. Folding relative to the ground plus lifting the wrist forward first looks like a backwards-bent paw.
- **Front IK poles:** keep them clearly behind the shoulder. A pole near the shoulder→wrist line flips the elbow forward.
- **Big gallop spine flex** drops the chest about 15 cm and crushes the front legs. Keep it around ±7.5°.
- **A cat's attack is a paw swat** (cock by the chin, slap ahead of the face, rake down), never a boxing punch.
- **Known limit:** the upper arm sits inside the chest, so full reach (swat) stretches the chest/armpit skin. A shoulder corrective or helper bone shared by all cats is the planned fix.
- **Export details:** NLA strips must start at the action's first frame. The roughness/metal texture can be dropped (the game overrides it). Mipmaps can stay on for a clean v3.5 atlas.

### Lessons from Coco

- **Check colour collisions with the roster first.** Her photo's white bib + white legs looked like Maki on the select page; a colour-only image edit of the rig-pose concept fixed it without changing the pose.
- **Preserve natural asymmetry.** Centre the torso and adjust displaced paws locally. Whole-body mirroring duplicates the fur pattern, muzzle and eye highlights. Compare front renders at the same camera angle before and after rigging.
- **Check seated paw reach** with `--reach-only`. A downward scapula swing brings the wrists closer to the ground while keeping the chest upright. Coco v9 uses 35° with 58° pelvis pitch and 18° spine flex.
- **Drooping tails:** use `tail_line.py` for joints and `TAIL_LIFT` in the clips; the rump finder in the rest-pose script must ignore the tail.
- **Whiskers:** HD v3.5 sculpts them anyway; the rest-pose script now strips them (exclude the ears, which are just as thin).
- **Procedural skills tuned on the old model** use model-unit offsets about the body pivot; re-check them (Coco needed `bunnyRollDrop`).
- **Vite caches the `public/` file list at startup:** restart the dev server after adding a new GLB, or it serves `index.html` for it.

# Front-end art (`public/ui/`)

Generated with Nano Banana via the Antigravity CLI (`agy`, `image-generator` subagent), using the
cat portraits in `public/models/*-portrait.webp` as references so every cat matches its 3D model.
Masters were 1344×756 PNGs; shipped files are resized WebP.
Stage cards are 1280×720 captures of the small arenas, taken from the running game.

| File | Used on | Notes |
| --- | --- | --- |
| `title-keyart.webp` | Title screen | All 7 cats mid pillow-fight in the living room; upper-centre kept calm for the logo. Walls repainted plum in a second pass to match `cat-wall.webp`; redo that from the tan-wall version in git history, not from an earlier repaint |
| `menu-bg.webp` | Main menu | Same room after the brawl, cats napping on the right; left 40% kept empty for the menu. Walls repainted the same way |
| `logo.webp` | Boot, title, main menu | Generated on flat #00FF00, chroma-keyed (soft edge + despill), trimmed |
| `cat-wall.webp` | Boot, every setup screen, results, pause menu, dialogs | Bare plum wall in the same golden-hour house, graded lighter than it was generated so black cats stand out, with dim sun patches so text stays readable. The UI's dark plums (`--wall-ink` etc.) follow it |
| `shelf.webp` | Everywhere cats are lined up: select, teams, VS, round over, results, pause score | One walnut plank, reused for every cat; the plain front face carries the name |
| `mystery-box.webp` | Choose Your Kitty | The Random pick |
| `arena-<id>.webp` | Stage select, VS | One capture per arena id in `src/arena.ts`. Retake it whenever that arena's scene changes |
| `landing/trailer-poster.webp` | Landing page TV | `title-keyart.webp` at 1440 px wide |
| `landing/shot-*.webp` | Landing page, framed pictures | Caption-free crops of trailer frames; retake them when a cat or arena changes a lot |
| `landing/phone-pad.webp` | Landing page, controllers | `trailer/assets/phone.png` without its top bar |

`shelf.webp` and `mystery-box.webp` were generated on flat #00FF00 and chroma-keyed like the logo.
The cats on the shelves are the portraits themselves (`drawCatPortrait`), and the arches and collar tags
are CSS (`.fe-wall` in `src/style.css`), so a new cat needs no extra art. `src/ui/catShelf.ts` builds a
cat on its shelf for every screen outside Choose Your Kitty.

## Regenerating

```sh
agy --mode auto --add-dir /tmp/kb-art -p 'Use your image-generator subagent ... save as PNG at /tmp/kb-art/out/<name>.png'
```

Prompt essentials that kept the set consistent:

- Style: "stylized 3D render, soft plush fur, Pixar / Party-Animals style, warm saturated colors".
- Always attach the previous key art as a style reference, and the portraits for any cat that appears.
- Backgrounds: say which part of the frame must stay calm / low-detail for UI overlays.
- Always end with "No text, no letters, no logo, no UI, no watermark" (except for the logo itself,
  which must say the exact spelling and sit on a perfectly flat #00FF00 background).

Then convert with `sharp` (WebP q≈82 at 1920 px wide for backgrounds).

## Sharper backgrounds

The image tool always returns 1344×756, whatever size the prompt asks for. `title-keyart.webp` is
3136×1764: the approved 1344×756 picture was cut into 3×3 overlapping crops (576×324, step 384×216),
each enlarged to 1344×756 and redrawn with "same picture, tack-sharp, overlay perfectly, do not move
anything", then aligned to the original, matched to its broad colors and blended along seams (OpenCV).
Ask for smooth sheer voile on the curtain crop, or it invents a blocky weave.

## Stage cards

Open `/play?test=1` in a 1920×1080 window at High quality. From the console,
`__kittyBrawl.engine.setArena('<id>', 'small', true)` picks the arena; pause, hide the HUD and move the
cat out of frame, then save the `.r3d-webgl-canvas` picture as a 1280×720 WebP (q 82).
A new arena needs a matching `arena-<id>.webp`, or its stage card shows no picture.

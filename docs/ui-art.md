# Front-end art (`public/ui/`)

Generated with Nano Banana via the Antigravity CLI (`agy`, `image-generator` subagent), using the
cat portraits in `public/models/*-portrait.png` as references so every cat matches its 3D model.
Masters were 1344×756 PNGs; shipped files are resized WebP.
Both stage cards are 960×540 renders of the small game arenas, showing the adjoining rooms.

| File | Used on | Notes |
| --- | --- | --- |
| `title-keyart.webp` | Title screen | All 7 cats mid pillow-fight in the living room; upper-centre kept calm for the logo |
| `menu-bg.webp` | Main menu | Same room after the brawl, cats napping on the right; left 40% kept empty for the menu |
| `logo.webp` | Boot, title, main menu | Generated on flat #00FF00, chroma-keyed (soft edge + despill), trimmed |
| `arena-<id>.webp` | Stage select | One scene render per arena id in `src/arena.ts` |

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

Then convert with `sharp` (WebP q≈82 at 1920 px wide for backgrounds, 960 px for arena cards).
A new arena needs a matching `arena-<id>.webp`, or its stage card shows no picture.

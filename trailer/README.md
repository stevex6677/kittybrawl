# Kitty Brawl promo trailer

A 92 s, 1080p60, 16:9 trailer with English on-screen text. All gameplay is the real game (real engine, renderer, HUD and sound effects), filmed frame by frame from scripted 3v3 shots and cut to a 128 BPM beat grid.

The finished film is `trailer/out/kitty-brawl-trailer.mp4`. It is about 150 MB, so it is git-ignored; rebuild it with the steps below.

## Script and timeline

Beat 0 is the music drop at 0:03.75; one beat is 0.46875 s. `timeline.mjs` is the source of truth. If you change it, update this table.

| Time | Beats | Clip (map) | What happens | On-screen text | Music |
| --- | --- | --- | --- | --- | --- |
| 0:00.0 | -8 to 4 | `open` (Treehouse Park) | Fake nature documentary: three cats sit calmly. A cat can hits the middle one on the drop and it all kicks off | *Cats are gentle, peaceful creatures.* / NOPE. | menu, then kitchen from the drop |
| 0:05.6 | 4 to 8 | `pillow` (bedroom) | Pillow swats on the bed | PILLOW FIGHTS. | kitchen |
| 0:07.5 | 8 to 12 | `snow` (snowy backyard) | Snowballs both ways | SNOWBALL FIGHTS. | kitchen |
| 0:09.4 | 12 to 16 | `bath` (bathroom) | Water guns both ways | BATH TIME FIGHTS. | kitchen |
| 0:11.3 | 16 to 20 | `mega` (living room) | Giant Mega Shot springs | JUST... FIGHTS. | kitchen |
| 0:13.1 | 20 to 25 | card: logo | Logo and all ten cats | KITTY BRAWL | kitchen |
| 0:15.5 | 25 to 36 | `standoff` (Sunny Kitchen) | Two teams stare each other down with plates and bowls, then all throw at once (hit on beat 32) | SUNNY KITCHEN / *Dinner is served.* / DON'T WASH 'EM. | kitchen |
| 0:20.6 | 36 to 43 | `rack` (Sunny Kitchen) | Coco empties the plate rack from the counter, one hit every two beats (37, 39, 41) | THROW 'EM. | kitchen |
| 0:23.9 | 43 to 48 | `pan` (Sunny Kitchen) | Maki lands a frying pan (45) | PAN! | kitchen |
| 0:26.3 | 48 to 55 | `mug` (living room) | Coco slowly taps a mug off the table | *Cats push things off tables.* | menu |
| 0:29.5 | 55 to 65 | `ledge` (Treehouse Park) | Coco swats Maodie off the deck (60, with the music drop) | *Also, other cats.* | menu, treehouse from 60 |
| 0:34.2 | 65 to 75 | `bridge` (Treehouse Park) | Wide shot; both teams charge along the sky bridges and brawl on the terrace (69) | TREEHOUSE PARK / NO CAT IS SAFE. | treehouse |
| 0:38.9 | 75 to 88 | `seesaw` (Treehouse Park) | Maodie slams the seesaw (80), Coco flies to the deck in slow motion and throws a cat can at a cat (86) | SEE SEESAW. / SLAM SEESAW. / *Majestic.* / BONK! | treehouse |
| 0:45.0 | 88 to 102 | `duck` (whirlpool) | Kayak brawl round the whirlpool and the giant ducks, ending in a KO (99) | *Cats hate water.* / RUBBER DUCK FIGHTS! / OVERBOARD! | waterpark |
| 0:51.6 | 102 to 111 | `bounce` (Purr Playground) | Momo takes the trampoline (104) up to the highest perch | PURR PLAYGROUND / BOUNCE. / CLAIM THE HIGH GROUND. | waterpark, playground from 104 |
| 0:55.8 | 111 to 124 | `rain` (Purr Playground) | Momo rains springs, then Mega Shots, on the cats below: triple KO (122) | ABUSE IT. | playground |
| 1:01.9 | 124 to 128 | card: ten | | 10 CATS. / 10 RIDICULOUS ULTIMATES. | kitchen |
| 1:03.8 | 128 to 138 | `u-momo` (living room) | Momo rides a robot vacuum through everyone | MOMO: ROOMBA RIDE | kitchen |
| 1:08.4 | 138 to 148 | `u-hana` (snowy backyard) | Hana leads three cats in circles with a laser pointer, then into a stone lantern (146) | HANA: LASER POINTER / BONK! | kitchen |
| 1:13.1 | 148 to 154 | card: players | Ten cats hop in one by one under a TV | UP TO 10 PLAYERS / ONE SCREEN. | kitchen |
| 1:15.9 | 154 to 160 | card: inputs | Pad, keys, phone, one per beat | CONTROLLERS / KEYBOARDS / PHONES / LOCAL PARTY CHAOS. | kitchen |
| 1:18.8 | 160 to 174 | `finale` (Treehouse Park) | 4:4. Mocha grows giant, stomps over and slams the whole blue team (168); the game's own GAME SET! finish | MATCH POINT. | kitchen, until the KO |
| 1:25.3 | 174 to end | card: end | Key art, then a cat gets the last word | KITTY BRAWL / NINE LIVES. ZERO MERCY. / LOCAL PARTY BRAWLER • RED VS BLUE TEAMS • UP TO 10 PLAYERS / *No cats were harmed. Several plates were.* | match-win stinger |

*Italic* text is the calm documentary voice (Playfair); capitals are the loud comic voice (Lilita One, or Titan One bursts). The jokes come from switching between the two.

### Creative brief (agreed with the user)

- All gameplay in 3v3, with the native HUD, and all on-screen text in English.
- Sell the fun and chaos of a party; don't teach rules.
- Must have: the Treehouse seesaw and cat cans, the Playground trampoline and springs from the top perch, kitchen plates.
- No rushing. Show two ultimates at 4 to 5 s each, not all ten. Give the duck scene 6 s or more.
- Don't put jump shots back to back; mix in swats, throws and brawls.
- Flow came before the original 60 s target. A shorter cut may be wanted later.

## Rebuild

Run everything from the repo root. macOS on Apple Silicon is what it was built on.

```sh
trailer/setup.sh                            # once: ffmpeg, playwright-core, fonts, headless Chromium
npm run dev -- --port 5861 --strictPort     # in another shell, needed for filming only
trailer/film.sh                             # film all 18 clips, about 5 min
trailer/build.sh                            # sound mix + picture + final mp4, about 3.5 min
```

Working files go to `$KB_TMP` (default `/private/tmp/kb-trailer`, about 2.6 GB). macOS may clear that folder; `setup.sh` and `film.sh` bring it all back. Two agents working at once should each set their own `KB_TMP`, and run the dev server on their own port with `KB_PORT` set to match.

## What to edit

| To change... | Edit | Then run |
| --- | --- | --- |
| Order, shot length, captions, map tags, music sections | `timeline.mjs` | `build.sh` |
| Look of captions, cards, wipes, end card | `edit.js` | `build.sh` |
| Sound levels, graphics foley, loudness (-14 LUFS) | `mix.mjs` | `build.sh` |
| What the cats or the camera do in a shot | `shots.ts` | `film.sh <clip>`, then `build.sh` |
| How much of a shot is filmed | `CLIPS` in `film.sh` | `film.sh <clip>`, then `build.sh` |

Each entry of `CLIPS` in `timeline.mjs` is `[clip, beat in, beat out, clip in-point, options]`. Write the in-point as `inFor(hitTime, onBeat, beatIn)`, which lands the moment `hitTime` of the clip exactly on `onBeat`. A clip must be filmed for longer than it is used. Cards sit in `CARDS`, the film length in `END`.

Handy checks:

```sh
node trailer/scout.mjs duck --seeds 1-60 --quiet     # dry-run a shot: when each hit and KO lands (no dev server)
trailer/preview.sh 3 5 5 duck@54:0.6:8 duck@5:0.6:8  # low-res contact sheets, shot@seed tries another take
node trailer/render.mjs --still 45.3,50.4            # finished frames at given seconds -> $KB_TMP/stills
node trailer/render.mjs --from 45 --to 52 --out /tmp/x.mp4   # one section, picture only
```

## Files

| File | Role |
| --- | --- |
| `timeline.mjs` | The edit, in beats. Shared by picture and sound |
| `shots.ts` | Every staged shot: map, cats, seed, scripts, camera |
| `director.ts` | Runs a shot on the real `GameEngine`: scripted cats, AI for the rest, camera helpers |
| `scout.mjs` | Runs shots without rendering |
| `capture.mjs`, `shim.js` | Film one shot from the dev server; the shim controls the page's clock and audio |
| `film.sh`, `preview.sh` | Film the final clips; make low-res contact sheets |
| `edit.html`, `edit.js`, `render.mjs` | Draw and encode the picture |
| `mix.mjs` | Music, recorded game sound, foley, loudness |
| `build.sh`, `setup.sh`, `env.mjs`, `tools/` | Final build, tool install, paths |
| `assets/phone.png` | Screenshot of the phone controller page for the inputs card |

`shots.ts` also holds unused shots: `cans`, `clash`, the eight other ultimates (`u-*`) and AI-only looks at every map (`x-*`). The game source is not modified; `capture.mjs` only exposes a few private handles in the page it films.

## Things to know

- **Film one clip at a time.** Parallel 1080p captures lose the WebGL context and give blank frames. Low-res previews in parallel are fine.
- **Takes are repeatable.** The same shot and seed give the same action at the same times; only particles vary. `capture.mjs` stops if a frame ever drifts from the simulation.
- **Gameplay changes move the hits.** The cut was timed against the game at commit `811771b`. After changes to physics, AI, maps or items, run `scout.mjs` on the affected shots and correct the hit times in `timeline.mjs` before refilming.
- **`duck` has no script**, only AI, so it is the first shot to break when the AI changes. Scout new seeds and pick one with action throughout and a KO near the end.
- **The round-result panel** appears about 1.1 s after a round-winning KO. Cut before it, as `rain` does.
- **Loudness and sync were measured, not judged by ear.** Have a person listen after changing music or levels.
- `setup.sh` installs Chromium in `$KB_TMP/browsers` on purpose: installing into Playwright's shared cache deletes builds it thinks are unused.

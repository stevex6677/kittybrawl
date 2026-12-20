# Kitty Brawl promo trailer

A 93 s, 1080p60, 16:9 trailer with English on-screen text. All gameplay is the real game (real engine, renderer, HUD and sound effects), filmed frame by frame from scripted 3v3 shots and cut to a 128 BPM beat grid.

The finished film is `trailer/out/kitty-brawl-trailer.mp4`. It is about 130 MB, so it is git-ignored; rebuild it with the steps below.

## Script and timeline

Beat 0 is the music drop at 0:03.75; one beat is 0.46875 s. `timeline.mjs` is the source of truth. If you change it, update this table.

| Time | Beats | Clip (map) | What happens | On-screen text | Music |
| --- | --- | --- | --- | --- | --- |
| 0:00.0 | -8 to 4 | `open` (Treehouse Park) | Fake nature documentary with letterbox bars: Milky, Maodie (centre) and Maki sit calmly. A cat can hits Maodie on the drop, the bars snap off, and chaos erupts | *Cats are gentle, peaceful creatures.* / NOPE. | menu, then kitchen from the drop |
| 0:05.6 | 4 to 8 | `pillow` (Bedroom) | Duel on the bed: Coco swats (5), Maodie throws the pillow back | PILLOW FIGHTS. | kitchen |
| 0:07.5 | 8 to 12 | `snow` (Snowy Backyard) | Snowball duel: Momo hits (9), Hana dashes and hits back | SNOWBALL FIGHTS. | kitchen |
| 0:09.4 | 12 to 16 | `watergun` (Bubble Bathroom) | Slippery marble tile duel: Didi charges a Water Gun Power Shot and blasts Coco sliding backward (13) | WATER GUN FIGHTS. | kitchen |
| 0:11.3 | 16 to 20 | card: logo | Logo and all ten cats | KITTY BRAWL | kitchen |
| 0:13.1 | 20 to 35 | `feeder` (Sunny Kitchen) | The auto feeder pours; Maodie eats. Mocha swats Maodie (25) and runs, Maodie gives chase, Didi sneaks in and empties the bowl. Maodie comes back to nothing | SUNNY KITCHEN / *Dinner is served.* / ONE DISTRACTS. / ONE DINES. | kitchen |
| 0:20.2 | 35 to 42 | `rack` (Sunny Kitchen) | Coco throws three plates from the counter, one every two beats. Momo dodges two; the third hits (40) | DON'T WASH 'EM. / THROW 'EM. | kitchen |
| 0:23.4 | 42 to 48 | `pan` (Sunny Kitchen) | Red light, green light: Maki creeps up with a frying pan, freezes when Maodie looks round, then swings (46) | PAN! | kitchen |
| 0:26.3 | 48 to 56 | `mug` (Living Room) | Coco taps a coffee mug off the table; it shatters (52), igniting blazing golden Zoomies fur, and Coco leaps off the table to swat Maodie (54) | *Cats push things off tables.* / FOR POWER-UPS! | menu (48–52), treehouse from 52 |
| 0:30.0 | 56 to 68 | `brawl3v3` (Treehouse Park) | Full 3v3 canopy brawl: both teams charge the sky bridges and smash head-on on the south terrace (60, brief slow-mo), sending cats flying and scoring back-to-back KOs (64–65) | TREEHOUSE PARK / 3v3 ALL-OUT BRAWL. / CLASH! | treehouse |
| 0:35.6 | 68 to 80 | `seesaw` (Treehouse Park) | Maodie slams the seesaw (72), Coco flies to the deck in slow motion and throws a cat can at Milky (78) | SEE SEESAW. / SLAM SEESAW. / *Majestic.* / BONK! | treehouse |
| 0:41.3 | 80 to 84 | `revive` (Sunny Backyard) | Pico knocks Maodie out (81); Coco runs in and starts licking | *Cats are solitary animals.* | backyard |
| 0:43.1 | 84 to 96 | `guard` (Sunny Backyard) | The same take, closer: Coco licks while Mocha mirrors Pico's feints and swats Pico away (88). Maodie gets up (94) | ONE LICKS. / ONE GUARDS. / NO CAT LEFT BEHIND. | backyard |
| 0:48.8 | 96 to 114 | `crew` (Whirlpool Park) | Tandem kayaks: Maodie paddles, Coco shoots (99, 100, 101). They hide behind a giant duck, come out with a Power Blast (107) that knocks the blue boat into the whirlpool, and a geyser spits it out (110) | WHIRLPOOL PARK / ONE PADDLES. / ONE SHOOTS. / DUCK! / *Cats hate water.* | waterpark |
| 0:57.2 | 114 to 122 | `bounce` (Purr Playground) | Momo takes the trampoline (116) up to the highest perch | PURR PLAYGROUND / BOUNCE. / CLAIM THE HIGH GROUND. | waterpark, playground from 116 |
| 1:00.9 | 122 to 132 | `rain` (Purr Playground) | Momo rains springs, then twin Mega Shots, on the cats below: triple KO (130) | ABUSE IT. | playground |
| 1:05.6 | 132 to 136 | card: ten | | 10 CATS. / 10 RIDICULOUS ULTIMATES. | kitchen |
| 1:07.5 | 136 to 142 | `u-momo` (Living Room) | Momo rides a robot vacuum straight through all three rivals | MOMO: ROOMBA RIDE | kitchen |
| 1:10.3 | 142 to 149 | `u-coco` (Sunny Kitchen) | Coco butt-wiggles, pounces, rapid-fire bunny-kicks Mocha's belly and launches her flying across the bench (147) | COCO: BUNNY KICK | kitchen |
| 1:13.6 | 149 to 158 | `u-hana` (Snowy Backyard) | Hana leads three cats in circles with a laser pointer, then straight into a stone lantern (156) | HANA: LASER POINTER / BONK! | kitchen |
| 1:17.8 | 158 to 163 | card: players | Ten cats hop in one by one under a TV showing the 3v3 canopy brawl | UP TO 10 PLAYERS / ONE SCREEN. | kitchen |
| 1:20.2 | 163 to 168 | card: inputs | Pad, keys, phone, one per beat | CONTROLLERS / KEYBOARDS / PHONES / LOCAL PARTY CHAOS. | kitchen |
| 1:22.5 | 168 to 180 | `finale` (Treehouse Park) | 4:4. Mocha grows giant; blue cats frantically fling springs as Mocha stomps over and slams the whole blue team (176); the game's own GAME SET! finish | MATCH POINT. | kitchen, until the KO |
| 1:28.1 | 180 to end | card: end | Key art, then a cat gets the last word | KITTY BRAWL / NINE LIVES. ZERO MERCY. / LOCAL PARTY BRAWLER • RED VS BLUE TEAMS • UP TO 10 PLAYERS / *No cats were harmed. Several plates were.* | match-win stinger |

*Italic* text is the calm documentary voice (Playfair); capitals are the loud comic voice (Lilita One, or Titan One bursts). The jokes come from switching between the two.

### Creative brief (agreed with the user)

- All gameplay in 3v3, with the native HUD, and all on-screen text in English.
- Sell the fun and chaos of a party; don't teach rules.
- Must have: the Treehouse seesaw and cat cans, the Playground trampoline and springs from the top perch, kitchen plates, the auto feeder, licking a teammate back to life, and a kayak crew of one paddler and one shooter.
- Open on Milky, Maodie (in the middle) and Maki.
- Keep fights readable: few full 3v3 brawls, more feints, dodges, baits and teamwork. Matches are still 3v3; cats who aren't in the gag wait off screen.
- No rushing. Show two ultimates at about 4 s each, not all ten. The duck scene was a favourite, so give the kayaks room.
- Don't put jump shots back to back; mix in swats, throws and brawls.
- About 90 s in total.

## Rebuild

Run everything from the repo root. macOS on Apple Silicon is what it was built on.

```sh
trailer/setup.sh                            # once: ffmpeg, playwright-core, fonts, headless Chromium
npm run dev -- --port 5861 --strictPort     # in another shell, needed for filming only
trailer/film.sh                             # film all 19 clips, about 5 min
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
node trailer/scout.mjs crew                          # dry-run a shot: when each hit and KO lands (no dev server)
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

`shots.ts` also holds unused shots: `bath`, `mega`, `standoff`, `bridge`, `duck` and `clash` (3v3 brawls from the second cut, `bath` now a duel), `cans`, the eight other ultimates (`u-*`) and AI-only looks at every map (`x-*`). The game source is not modified; `capture.mjs` only exposes a few private handles in the page it films.

## Things to know

- **Film one clip at a time.** Parallel 1080p captures lose the WebGL context and give blank frames. Low-res previews in parallel are fine.
- **Takes are repeatable.** The same shot and seed give the same action at the same times; only particles vary. `capture.mjs` stops if a frame ever drifts from the simulation.
- **Gameplay changes move the hits.** The cut was timed against the game at commit `4f3bdcd`. After changes to physics, AI, maps or items, run `scout.mjs` on the affected shots and correct the hit times in `timeline.mjs` before refilming.
- **`crew` is the touchiest shot.** The blue boat only gets swallowed if the Power Blast leaves it inside the whirlpool's eye. `tick` holds the current back until then. After any change to kayaks or currents, check with `scout.mjs crew` that a big splash follows about 1.35 s after the blast.
- **Snowballs home in**, so a sidestep doesn't dodge them. Plates fly straight and can be dodged.
- **The round-result panel** appears about 1.1 s after a round-winning KO. Cut before it, as `rain` does.
- **Loudness and sync were measured, not judged by ear.** Have a person listen after changing music or levels.
- `setup.sh` installs Chromium in `$KB_TMP/browsers` on purpose: installing into Playwright's shared cache deletes builds it thinks are unused.

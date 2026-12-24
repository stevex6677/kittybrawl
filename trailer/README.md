# Kitty Brawl promo trailer

A 66 s, 1080p60, 16:9 trailer with English on-screen text. All gameplay and menus are the real game (real engine, renderer, HUD and sound effects), filmed frame by frame from scripted 3v3 shots and cut to a 128 BPM beat grid.

The finished film is `trailer/out/kitty-brawl-trailer.mp4`. It is git-ignored; rebuild it with the steps below.

The Season 1 qualifier promo (60 s, real tournament matches, with cover) is a separate film in [`s1/`](s1/README.md); it shares this folder's renderer and tools.

## The idea

It sells two things: what the game is, and how much fun it is with friends on one couch. Six players join with whatever they have (keyboard, controllers, phones), then every scene is one readable gag from a real 3v3, ending on a match-point win and REMATCH?

## Script and timeline

Beat 0 is the music drop at 0:02.8; one beat is 0.46875 s. `timeline.mjs` is the source of truth. If you change it, update this table.

| Time | Beats | Clip (map) | What happens | On-screen text |
| --- | --- | --- | --- | --- |
| 0:00.0 | -6 to 4 | `open` (Treehouse Park) | Fake nature documentary; a cat can hits Maodie on the drop | *Cats are gentle, peaceful creatures.* / NOPE. |
| 0:04.7 | 4 to 20 | `pillow`, `snow`, `watergun`, `rack` | Four quick duels | PILLOW / SNOWBALL / WATER GUN / PLATE FIGHTS. |
| 0:12.2 | 20 to 24 | card: logo | Logo and all ten cats | COUCH PARTY BRAWLER / 2–10 PLAYERS |
| 0:14.1 | 24 to 36 | `lobby` twice (real menus) | P1 to P6 join on a television with a keyboard, controllers and phones, one per beat; cut (32) to the VS splash, skipping the team screen | GRAB A CONTROLLER. / OR JUST YOUR PHONE. / LAST TEAM STANDING WINS. |
| 0:19.7 | 36 to 48 | `feeder` (Sunny Kitchen) | Mocha baits Maodie away (40), Didi empties the bowl | *Dinner is served.* / ONE DISTRACTS. / ONE DINES. |
| 0:25.3 | 48 to 54 | `pan` (Sunny Kitchen) | Maki creeps up with a frying pan (52) | *Friendships will be tested.* / PAN! |
| 0:28.1 | 54 to 64 | `seesaw` (Treehouse Park) | Maodie slams the seesaw (56), Coco flies and throws a can (62) | SLAM SEESAW. / *Majestic.* / BONK! |
| 0:32.8 | 64 to 72 | `brawl` (Sunny Backyard) | 3v3 on open ground, all six cats visible; Maodie goes down (69) | 3 VS 3. ZERO MANNERS. / OUCH! |
| 0:36.6 | 72 to 80 | `guard` (Sunny Backyard) | Coco licks Maodie back up while Mocha holds off Pico (76) | ONE LICKS. / ONE GUARDS. |
| 0:40.3 | 80 to 92 | `crew` (Whirlpool Park) | Tandem kayaks, giant duck, Power Blast (86), whirlpool | ONE PADDLES. / ONE SHOOTS. / *Cats hate water.* |
| 0:45.9 | 92 to 99 | `u-momo` (Living Room) | Robot vacuum through all three rivals | 10 CATS. 10 RIDICULOUS ULTIMATES. / MOMO: VACUUM RIDE |
| 0:49.2 | 99 to 108 | `u-hana` (Snowy Backyard) | Laser pointer leads three cats into a stone lantern (106) | HANA: LASER POINTER / BONK! |
| 0:53.4 | 108 to 116 | `finale` (Treehouse Park) | 4:4. Giant Mocha slams the last three of Blue (112) while Milky, Maodie, Coco and Maki look on | MATCH POINT. |
| 0:57.2 | 116 to 123.5 | `win` (real menu) | The winners' shelf with confetti: Mocha, Milky, Maodie, Coco, Maki | REMATCH? |
| 1:00.7 | 123.5 to end | card: end | Key art and address | NINE LIVES. ZERO MERCY. / COUCH PARTY BRAWLER, RED VS BLUE, 2–10 PLAYERS / KITTYBRAWL.COM / *No cats were harmed. Several friendships were.* |

*Italic* text is the calm documentary voice (Playfair); capitals are the loud comic voice (Lilita One, or Titan One bursts). The jokes come from switching between the two.

### Creative brief (agreed with the user)

- Goal: viewers learn what the game is, and that local multiplayer with friends is a riot. Say so early.
- Show 3v3 (4v4 at the very most). Ten players is the limit, not the pitch: ten on screen looks crowded, so it only appears as "2–10 PLAYERS" text. The finale is a 5v5 because the user wanted five winners (Milky and Maki added), but two of Blue are already out and off screen, so at most eight cats are in view.
- All gameplay in 3v3, with the native HUD, and all on-screen text in English.
- Sell the fun and chaos of a party; don't teach rules.
- Must have: the Treehouse seesaw and cat cans, kitchen plates, the auto feeder, licking a teammate back to life, and a kayak crew of one paddler and one shooter.
- Open on Milky, Maodie (in the middle) and Maki.
- Keep fights readable: few full 3v3 brawls, more feints, dodges, baits and teamwork. Matches are still 3v3; cats who aren't in the gag wait off screen.
- No rushing. Show two ultimates at about 4 s each (Hana's laser pointer is a favourite), not all ten. The duck scene was a favourite, so give the kayaks room.
- Don't put jump shots back to back; mix in swats, throws and brawls.
- No made-up roles on the cats. An earlier cut tagged them YOU, ROOMMATE, GRANDMA and so on; it confused viewers because it isn't in the game. Only use names the game uses (P1 to P6, cat names, RED and BLUE).
- About 60 to 70 s, 80 s at most (the user found the 95 s cut too long). Save time by dropping whole gags, not by rushing the ones that stay.

## Rebuild

Run everything from the repo root. macOS on Apple Silicon is what it was built on.

```sh
trailer/setup.sh                            # once: ffmpeg, playwright-core, fonts, headless Chromium
npm run dev -- --port 5861 --strictPort     # in another shell, needed for filming only
trailer/film.sh                             # film all 20 clips, about 5 min
trailer/build.sh                            # sound mix + picture + final mp4, drawn in four parallel parts
```

Working files go to `$KB_TMP` (default `/private/tmp/kb-trailer`, about 2.6 GB). macOS may clear that folder; `setup.sh` and `film.sh` bring it all back. Two agents working at once should each set their own `KB_TMP`, and run the dev server on their own port with `KB_PORT` set to match.

## What to edit

| To change... | Edit | Then run |
| --- | --- | --- |
| Order, shot length, captions, map tags, music sections | `timeline.mjs` | `build.sh` |
| Look of captions, cards, wipes, end card | `edit.js` | `build.sh` |
| Sound levels, graphics foley, loudness (-14 LUFS) | `mix.mjs` | `build.sh` |
| What the cats or the camera do in a shot | `shots.ts` | `film.sh <clip>`, then `build.sh` |
| Who joins in the lobby, with which cat and controls | `LOBBY.cast` in `timeline.mjs` | `film.sh lobby`, then `build.sh` |
| The lobby and victory clips | `menus.mjs` | `film.sh lobby win`, then `build.sh` |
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
| `menus.mjs` | Films the real lobby, team, VS and victory screens with pretend controllers |
| `film.sh`, `preview.sh` | Film the final clips; make low-res contact sheets |
| `edit.html`, `edit.js`, `render.mjs` | Draw and encode the picture |
| `mix.mjs` | Music, recorded game sound, foley, loudness |
| `build.sh`, `setup.sh`, `env.mjs`, `tools/` | Final build, tool install, paths |
| `assets/phone.png` | Screenshot of the phone controller page for the inputs card |

`film.sh` also films clips that only the 95 s cut used: `mug`, `revive`, `bounce`, `rain`. `shots.ts` holds more unused shots: `bath`, `mega`, `standoff`, `bridge`, `brawl3v3`, `duck` and `clash` (3v3 brawls from earlier cuts, `bath` now a duel), `cans`, the other ultimates (`u-*`) and AI-only looks at every map (`x-*`). The game source is not modified; `capture.mjs` only exposes a few private handles in the page it films.

## Things to know

- **Film one clip at a time.** Parallel 1080p captures lose the WebGL context and give blank frames. Low-res previews in parallel are fine.
- **Don't edit `shots.ts` or the game while filming.** The dev server reloads the page and the running clip fails. Check that every clip printed its line, and refilm any that didn't.
- **Takes are repeatable.** The same shot and seed give the same action at the same times; only particles vary. `capture.mjs` stops if a frame ever drifts from the simulation.
- **Gameplay changes move the hits.** The cut was timed against rules version 7. After changes to physics, AI, maps or items, run `scout.mjs` on the affected shots and correct the hit times in `timeline.mjs` before refilming.
- **`crew` is the touchiest shot.** The blue boat only gets swallowed if the Power Blast leaves it inside the whirlpool's eye. `tick` holds the current back until then. After any change to kayaks or currents, check with `scout.mjs crew` that a big splash follows about 1.35 s after the blast.
- **The mug's prize is random.** The `mug` seed is picked so that it is Zoomies (golden fur). After a rules change, look for `onTomePickup zoomies` in `scout.mjs mug --seeds 1-60`.
- **Snowballs home in**, so a sidestep doesn't dodge them. Plates fly straight and can be dodged.
- **The round-result panel** appears about 1.1 s after a round-winning KO. Cut before it.
- **The victory tune is 136 BPM**, unlike the 128 BPM map tunes. Everything after the `win` cut is timed with `VBEAT`.
- **Loudness and sync were measured, not judged by ear.** Have a person listen after changing music or levels.
- `setup.sh` installs Chromium in `$KB_TMP/browsers` on purpose: installing into Playwright's shared cache deletes builds it thinks are unused.

# Season 1 qualifier promo

A 60 s, 1080p60, 16:9 promo for the AI tournament: hook, how it works, three highlights, the ranking of all ten AIs, an upset, the knockout bracket (COMING SOON), and FOLLOW TO FIND OUT. English on-screen text. Finished film: `trailer/out/kitty-brawl-s1-qualifiers.mp4` (git-ignored).

All fights are real qualifier matches, filmed frame by frame in the game's own replay viewer; `capture.mjs` prints whether each one ended exactly as recorded. Ranking and pairings are read from `src/landing/tournamentData.ts`.

| Time | What | Match |
| --- | --- | --- |
| first 2 frames | Cover picture (`cover()` in `edit.js`), also saved as `trailer/out/kitty-brawl-s1-cover.png` | |
| 0:00 | WE ASKED 10 AIs TO TEACH CATS TO FIGHT. | Opus 5.6 v Carbon, Opus 5.5 v Carbon |
| 0:03.8 | Title card, ten logos in alphabetical order | |
| 0:06.6 | EACH AI CODED ITS OWN TEAM. / 10,800 MATCHES. ZERO HUMANS. | Neon v Helium, Sonnet 5.6 v Neon |
| 0:12.2 | 1 VS 3. | Opus 5.6 beats Neon, R2 |
| 0:17.3 | 3 KOs IN 0.55 SECONDS! | Helium beats Opus 5.5, R1 |
| 0:22.0 | BUZZER BEATER! (0.48 s left) | Carbon beats Sol 6.2, R2 |
| 0:27.2 | Ranking, #10 to #1, then the top 8 cut | |
| 0:38.4 | BUT EVEN #1 CAN LOSE. | DeepSeek beats Astra 6.3, R1 |
| 0:43.1 | Bracket, COMING SOON | |
| 0:52.5 | WHICH AI TAKES THE CROWN? FOLLOW TO FIND OUT | |

## Rebuild

The eight filmed matches are in `replays/`, so nothing outside the repo is needed. A replay only plays out as recorded on matching game code: this film was shot on commit `d1f7262`. If `capture.mjs` prints DRIFTED after gameplay changes, film from that commit. Run from the repo root:

```sh
export KB_TMP=/private/tmp/kb-s1
trailer/setup.sh                            # once
npx vite --port 5871 --strictPort           # in another shell, for filming only
trailer/s1/film.sh                          # or film.sh <clip>
trailer/s1/build.sh                         # under a minute
trailer/s1/stills.sh 14.7,33.5 /tmp/s.jpg   # finished frames at given seconds
```

Captions, timing and music are in `timeline.mjs`, matches and cameras in `shots.mjs`, the look in `edit.js`, sound in `mix.mjs`. If a clip's `from` changes, update `KO` in `timeline.mjs` with the times `capture.mjs` prints.

## Make the next one (knockouts)

1. Find matches worth filming: `node trailer/s1/highlights.mjs <run folder> [--against <agent id>]`. It lists comebacks, fast triple KOs, clutch wins, buzzer beaters and one AI's losses, with the second each starts. A run folder holds `league.json` and `replays/`; without one it scans both Season 1 qualifier rounds (1,047 close games, about 20 s).
2. Put them in `shots.mjs`. `capture.mjs` copies each newly filmed match into `replays/`; commit those copies, since `tournament/results` is git-ignored.
3. Film (for quick tests lower `--fps` or `--dpr`, not the window size: at 640×360 the capture never starts), then change captions and timing in `timeline.mjs`.

**Cover only:** edit `COVER` in `timeline.mjs` and run `build.sh`. It saves the PNG and puts the same picture in the film's first two frames.

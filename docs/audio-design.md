# Body Brawl: Audio Design

## Pillars

1. **Playful squabbling, not violence.** Hits sound like plush toys and cushions, the cats sound offended rather than hurt, and water balloons are the scariest thing in the game (cats hate water).
2. **Sound fills the body-control delay.** Every gesture the camera recognises plays its sound at once, on recognition rather than on contact, so players trust the webcam controls.
3. **Two clear voices.** Each cat sounds from its side of the stereo field, following its x position, with its own pitch range. When the mix is busy the order is hits, then cat voices, then movement, then ambience.

## Playback rules

- **Volume groups:** `music`, `sfx`, `voice` (cats + announcer), `ambience`, `ui`, each with its own setting. A master mute is already in the menu.
- **Variation:** each sound has several clips. Play one at random, never the same as last time, and shift pitch and speed by ±5% (cat voices ±3%, so each cat keeps its range).
- **Limits:** at most 2 voice clips per cat at once, and at most 3 copies of any one sound. A new copy replaces the oldest.
- **Music ducking:** music drops 4 dB for 300 ms on big hits and splashes, and 8 dB under knockouts and stingers.
- **Hit-stop sync:** when the game freezes for a hit, the impact sound plays on the first frozen frame.
- **Loudness:** the generation script measures each clip and stores a gain value in `public/audio/index.json`, and playback applies it. Targets: sfx peaks around −6 dBFS, music around −18 dBFS RMS.
- **Files:** mp3 at 44.1 kHz. Each arena's music and ambience loads when the arena loads, and everything else at startup.

## Sound effects

Source key: **EL** = ElevenLabs Sound Effects (`scripts/sfx-manifest.json`); **code** = synthesised in `src/audio.ts`. The number in brackets is how many clips to keep.

### Combat

| Event (engine hook) | Sound | Clips | Source |
|---|---|---|---|
| Melee swipe (`onMelee`) | Quick paw whoosh with a faint claw "fft" | 4 | EL |
| Melee connects (new `onMeleeHit`) | Fabric scratch with a soft plush thump | 3 | EL |
| Any knockback (`onHitPlayer`) | Cushion thump layered with a short low thud | 3 | EL + code |
| Spring throw (`onDartThrow`) | Toy spring "sproing" launch | 3 | EL |
| Spring hits a wall (`onSpringBounce`) | Bright "boing-tink" ricochet | 3 | EL |
| Spring hits a cat (new `onSpringHit`) | "Bonk" with a springy wobble | 3 | EL |
| Spent spring wobbling on the floor | Small fading "wubwubwub" | 2 | EL |
| Water balloon appears (new `onBombSpawn`) | Rubbery squeak and water slosh | 2 | EL |
| ~~Balloon about to burst~~ | Generated but **unused**: balloons burst on contact, with no fuse | 1 | EL |
| Balloon bursts (`onBombExplode`) | Big wet pop with a splash and patter | 3 | EL |
| Cat splashed (new `onBombSplashCat`) | Hurt voice for that cat, plus a short "shake-off" | 2 | EL |
| Knockout (new `onKO`) | Big soft impact, then cartoon dizzy chirps | 2 | EL |
| Hard wall bump (new `onWallBump`) | Muffled furniture bump | 2 | EL |

### Movement (each arena has a floor surface)

| Event | Sound | Clips | Source |
|---|---|---|---|
| Step (`onMoveTap`) | Paw step on carpet / tile / wood / snow / wet tile / planks | 4 per surface (24) | EL |
| Brake (`onBrake`) | Paws skidding (one set for indoor floors, one for snow) | 2 + 2 | EL |

### Round flow and announcer

| Event | Sound | Clips | Source |
|---|---|---|---|
| Countdown 3-2-1 | Not built yet: the game has no countdown | – | – |
| Fight start (new `onRoundStart`) | Cat-toy bell jingle, then the announcer says "Pounce!" | 1 + 1 | EL + TTS |
| Low HP (either cat < 30%, new `onLowHp`) | Starts the intense music. No extra sound. | – | – |
| Round / match result | Music stingers (below), then the announcer says "Round to Player 1!" / "Draw!" | ~4 lines | TTS |

The announcer is optional. It would use ElevenLabs Text to Speech with a warm, playful voice. It could also be skipped, leaving the stingers.

### Interface

Hover, click, menu open/close, toggle, error: short, crisp and consistent, so they're **made in code** and cost no credits.

### Cats (agreed earlier)

Per cat: hiss 4, hurt 3, ko 2, win 2. The American Shorthair test set is done. The other 7 cats are generated once their names and personalities are known.

## Background sound per arena (EL with `loop: true`, 20 s, 1 each)

| Arena | Floor | Background |
|---|---|---|
| Cozy Living Room | carpet | Fireplace crackle, slow clock tick, faint rain on the window |
| Kitchen Crossroads | tile | Fridge hum, occasional tap drip, distant kettle |
| Moonlit Bedroom | wood | Crickets outside, soft night breeze, very quiet |
| Snowy Backyard | snow | Gentle wind, muffled snowy quiet, distant wind chime |
| Bubbly Laundry Room | wet tile | Washing-machine churn, bubbles, dryer tumble |
| Sunset Fish Pier | planks | Lapping waves, seagulls, creaking wood and rope |

## Music (ElevenLabs Music, `music_v2_5`, instrumental)

**Main theme, "Paws & Mischief":** a sneaky, playful jazz caper at 128 BPM in D minor, with plucked strings, upright bass, brushed drums and clarinet. All tracks share the tempo, key and core instruments so they sound like one score. The generator can't reliably repeat an exact melody across tracks, so the arrangements share a strong family resemblance rather than quoting the theme. A later option is to train ElevenLabs' fine-tuning on the menu theme (about $1.50) so later tracks stay closer to it.

| Track | Length | Arrangement |
|---|---|---|
| Menu | 90 s loop | Relaxed theme, light brushes, vibraphone |
| Living Room battle | 120 s | Swing jazz trio |
| Kitchen battle | 120 s | Latin mambo, pot-and-pan percussion |
| Bedroom battle | 120 s | Sneaky celesta lullaby, pizzicato strings |
| Snowy Backyard battle | 120 s | Sleigh bells, glockenspiel, bouncy bass |
| Laundry battle | 120 s | Bubbly funk, synth bass, clavinet |
| Fish Pier battle | 120 s | Accordion and ukulele, sea-shanty swing |
| Stingers | 3–10 s each | Round start, KO, round won, draw, match won (match won is unused until the game has a match length) |

**Intensity:** each battle track also gets an **intense version**, made from the same plan and seed with full drums and brass added. When either cat drops below 30% HP, the game crossfades to it over 1.5 s. The music API has no separate instrument tracks or loop setting, so loops use a 2 s crossfade at the end of the track.

## Implementation order

1. Audio system in `src/audio.ts` (volume groups, variation, stereo placement, ducking, loudness gains, sound index) and the new engine hooks.
2. Combat, movement and interface sound effects, then playtest.
3. Background loops and music, then playtest.
4. The other 7 cats' voices and the announcer.

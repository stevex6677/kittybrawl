<p align="center">
  <img src="public/ui/logo.webp" alt="Kitty Brawl" width="320" />
</p>

<p align="center">
  <strong>A 3D couch party cat brawler for desktops, tablets, and TV screens — with keyboard, gamepad, and phone controllers.</strong>
</p>

<p align="center">
  <a href="https://kittybrawl.com/"><strong>Play Live at kittybrawl.com</strong></a>
</p>

<p align="center">
  <img src="public/ui/title-keyart.webp" alt="Kitty Brawl Key Art" width="840" />
</p>

---

## Highlights

- **Up to 5v5 Team Brawls** — Red vs. Blue local multiplayer for up to 10 players with any mix of human players and AI cats (`Easy`, `Medium`, `Difficult`), supporting First-to-5 Random Stage sets or single-stage matches in **Small** and **Large** layouts, plus an interactive **How to Play** tutorial and English / Chinese UI localization.
- **10 Playable Cats with Signature Skills** — Every cat has distinct stats, an archetype, and a unique ultimate skill triggered by holding **Jump** once the skill meter is full.
- **10 Interactive 3D Arenas** — From slippery bathroom tiles and throwable living-room pillows to multi-tier treehouse seesaws, freezing snowballs, and solo/tandem kayak combat in Water Park & Whirlpool Park.
- **Play With Any Controller** — Supports keyboards, Xbox/PlayStation/Nintendo Switch Pro & sideways Joy-Con gamepads (including a direct **WebHID** driver for Switch controllers), and **Phone Controllers** via an in-game QR code over WebRTC (`PeerJS`, no game server required).
- **Deterministic 3v3 AI Tournament Suite** — Includes a headless 60 Hz match simulator, Ban/Pick (BP) league runner, multi-core benchmarking, telemetry analysis CLI, and an in-browser 3D Replay Viewer.

---

## Cat Roster

Each fighter brings a distinct stat profile and signature move:

| Cat | Archetype | Signature Skill | Highlights |
| --- | --- | --- | --- |
| **Milky** | All-Rounder | **Hairball Storm** | Balanced dark grey tabby; rains hairballs across the entire room |
| **Maki** | Bruiser | **Scaredy Pee** | Sturdy fluffy tabby; taking hits drops hazardous puddles around the arena |
| **Maodie** | Brawler | **Hissteria** | Heavy melee folded-ear ginger; cone roar that reverses enemy controls |
| **Hana** | Sniper | **Laser Pointer** | Calico marksman; steers a red dot that hypnotizes nearby rivals into chasing it |
| **Mocha** | Heavy Giant | **Scratcher Rampage** | Maine Coon tank; grows giant with a cardboard scratcher and shockwave slam |
| **Coco** | Plush Tank | **Bunny Kick** | Resilient Ragdoll; pounces onto a target for rapid-fire kicks and a big launch |
| **Pico** | Stamina | **Zoomies Yowl** | High-energy British Shorthair; knockback battle cry granting team-wide Zoomies Fury |
| **Didi** | Speedster | **Space Heater** | Fastest Devon Rex; deploys a warm zone that heals HP & Energy for teammates |
| **Yolo** | Assassin | **Shadow Clones** | High-damage velvet black cat; splits into 3 identical cats with explosive decoys |
| **Momo** | Nimble | **Vacuum Ride** | Agile silver tabby; rides a robot vacuum that clears puddles, boxes, and rivals |

---

## Arenas

All 10 arenas support both **Small** and **Large** layouts:

| Arena | Theme & Signature Mechanics |
| --- | --- |
| **Cozy Living Room** | Stepped cat lofts for high-ground throw bonuses, throwable sofa pillows with Wall Splat stun, and knockable props |
| **Cozy Bedroom** | Multi-height beds, throwable pillows, and tight indoor sightlines |
| **Sunny Kitchen** | Throwable bowls & plates from restocking drying racks, heavy Frying Pan melee, and tall Pantry/Fridge perches |
| **Bubble Bathroom** | Slippery tile floor, Water Gun with charged Power Shots, stacking wetness HP drain, refill rings & Hair Dryers |
| **Purr Playground** | 3D Express Cat Tunnels, Bouncy Hammocks launching onto Sky Sniper Towers, and throwable/shareable Cat Cans |
| **Sunny Backyard** | Sweeping Lawn Sprinkler that soaks cats on contact, ready-to-eat Cat Grass, and a warm BBQ Grill to dry off |
| **Snowy Backyard** | Freezing snow that drains HP, hand-packed Snowballs, warm cedar porch & melted-stone BBQ Grill safe zone |
| **Treehouse Park** | 360° treetop canopy ring, team Giant Seesaws with shield shockwaves, Vine Ladder, Cat Cans & Mega Springs |
| **Water Park** | Solo & tandem kayak water-gun combat, anti-gravity waterfall loop, express rapid lanes, leaping fish & sea mines |
| **Whirlpool Park** | Sunken 3D whirlpool funnel with reversing currents, orbiting rubber ducks, Crystal Geyser & tiered blind boxes |

---

## Controllers & Input

- **Keyboard** — Multiple presets and fully rebindable keys (`Move`, `Jump / Skill`, `Paw`, `Spring`, `Dash`).
- **Gamepads** — Standard Gamepad API support for Xbox, PlayStation, Nintendo Switch Pro Controller, dual Joy-Con, and sideways single Joy-Con (L/R), plus a direct **WebHID** driver for Switch & third-party Switch-compatible controllers.
- **Phone Controllers (Zero-Install)** — Open the **Phone QR** modal in the menu and scan with any phone. Phones connect directly to the host browser via WebRTC (`controller.html`) and appear as virtual gamepads with live HP/skill status and rumble feedback.
- **Phone Game View (prototype)** — The first time a phone joins it asks what to show during matches, **Only the buttons** or **The game** (`src/controller/padMode.ts`); a card on the controller changes it before a match, a button at the top during one. **The game** draws a close-up of that player's own cat behind the buttons. Cats outside the picture show as heads at its edge, ringed in their team color and bigger the closer they are. The host streams match state (`src/phoneView/`), and the phone renders it with light cat models from `public/models/mobile/`. All maps work. After replacing a cat GLB, a portrait or a map photo run `node scripts/build-mobile-models.mjs`; after changing game state run `node scripts/check-phone-view.mjs`. With the game on the phone the buttons form a tight diamond in the bottom right corner; the plain controller spreads them wider. **⚙** changes and saves each layout separately.
- **Solo on the Phone (prototype)** — `controller.html?solo=1` runs the whole game on the phone itself: no computer, no QR code. It goes through the big screen's flow (title, main menu, cat, teams, map, VS, match, results) with the same art and wording, laid out for touch, and has the same hands-on **How to Play**. Up to 3v3 against AI, first to 2 wins, on one map or a new random one every round. A loading screen at the start fetches every menu picture (`src/controller/phoneBoot.ts`; add new ones there), and a match only starts once its map is ready. When a menu step changes in `src/ui/frontEnd.ts`, change it in `src/controller/hostGame.ts` too. On phones, **Play now** on the landing page opens it, and so do the small-screen notice on `/play` and the controller's waiting screen.
- **Two Phones, No Computer (prototype)** — **Play with a friend** (main menu, cat select and teams) shows a QR code and a room code. The first phone runs the match and streams it to the second (`src/controller/hostGame.ts`, `guestGame.ts`, `friendLink.ts`). Same team or rivals: the host moves cats between sides on the teams screen. Every round waits until both phones have the map. If the friend drops out, AI plays their cat until they are back.

---

## Getting Started

### Prerequisites

- **Node.js 22** (see [`.nvmrc`](.nvmrc))

### Local Development

```bash
npm install
npm run dev
```

`npm run dev` builds the audio index automatically (`predev`) and starts Vite bound to your local network (`host: true`) so phones on the same Wi-Fi can connect via the QR code.

### Production Build & Preview

```bash
npm run build
npm run preview
```

Production deployments to **kittybrawl.com** are automated via Cloudflare Pages in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

---

## 3v3 AI Tournament & Replay Suite

Kitty Brawl includes a deterministic 60 Hz 3v3 AI competition harness featuring a 6-map pool, snake-draft Ban/Pick, multi-core league execution, and post-match telemetry analysis.

```bash
# List registered tournament bots
npm run tournament:list

# Run a symmetric Plan-A 3v3 series against the built-in benchmark
npm run tournament:match -- --a <bot-id> --b builtin-difficult --series 1 --no-replay

# Run a round-robin league across entries (multi-core)
npm run tournament:league -- --include-benchmark --series 1 --workers auto --save-replays

# Generate post-match diagnostics, BP stats, profiles, or event timelines
npm run tournament:analyze -- digest --source tournament/results/<run-id> --team <bot-id>

# Verify replay determinism
npm run verify:replays
```

Watch saved tournament matches in 3D with draft info and timeline scrubbing by running `npm run dev` and opening `http://localhost:5173/play?replay=1` (or via **Options → Advanced → Developer → AI Replay Mode**).

See [`tournament/COMPETITION_GUIDE.md`](tournament/COMPETITION_GUIDE.md) for the full SDK contract, rules, and bot development workflow, and [`docs/tournament-publishing.md`](docs/tournament-publishing.md) for publishing replays to Cloudflare R2 and deploying frozen per-season replay snapshots.

---

## Tech Stack

- **3D Rendering**: [Three.js](https://threejs.org/)
- **Language & Build**: TypeScript, [Vite](https://vite.dev/)
- **Phone Controllers**: [PeerJS](https://peerjs.com/) (WebRTC DataChannels) & `qrcode`
- **Audio Generation Tools**: ElevenLabs SDK (`npm run gen:sfx`, `npm run gen:music`)
- **Hosting**: Cloudflare Pages

---

## Project Structure

```text
├── config/                 # Runtime gameplay settings (settings.json)
├── docs/                   # 3D modeling, arena materials, UI art & audio design docs
├── public/                 # Static models, textures, audio assets & UI artwork
├── scripts/                # Tournament runners, analyzers, asset/audio scripts & checks
├── src/
│   ├── core/               # Deterministic 60Hz game engine, physics, combat, skills & tournament maps
│   ├── maps/               # Additional arena layouts & runtime mechanics (Water Park, Playground, etc.)
│   ├── render3d/           # Three.js 3D arenas, cat rigs, animations & VFX
│   ├── input/              # Keyboard, Gamepad profiles, Switch WebHID & PeerJS phone bridge
│   ├── phoneView/          # Match state streaming & close-up rendering for the phone game view
│   ├── landing/            # Landing page script, styles & content (trailer ID, cat blurbs)
│   ├── controller/         # Mobile web controller UI (controller.html)
│   ├── ui/                 # Menus, tutorial, fighter/team/stage select, HUD, replay & test panels
│   ├── i18n/               # English & Chinese UI localization
│   ├── ai/                 # Built-in bot AI & navigation helpers
│   ├── audio/              # Spatial/dynamic SFX and music playback
│   └── tournament/         # Headless match runner, observation snapshots, replay codec & analyzer
├── tournament/             # 3v3 AI competition guide, bot entries & balance lab
├── index.html              # Landing page: trailer, cats, arenas, AI tournament tab (/)
├── play.html               # Main game entry (/play)
├── controller.html         # Phone virtual gamepad entry
└── gamepad-test.html       # Controller diagnostic utility
```

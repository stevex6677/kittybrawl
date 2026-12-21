/** Purr Playground (playground) non-tournament arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, outerWalls } from '../core/arenaGeometry';
import type { ArenaMap, CatTrampoline, CatTunnel, RectObstacle } from '../core/types';

export function createPlaygroundArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.SQRT2 : 1) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, false);

  function addMirror(o: RectObstacle) {
    obstacles.push(o, { ...o, x: width - o.x - o.w });
  }

  // --- MULTI-TIER STEPPED CAT TREES (NW & NE corners: 0 -> 46 -> 94 -> 140!) ---
  addMirror({
    x: 40, y: 38, w: 106, h: 100,
    kind: 'pillar', prop: 'cat-tree-top', jumpable: true, surfaceHeight: 140,
  });
  addMirror({
    x: 146, y: 66, w: 96, h: 90,
    kind: 'crate', prop: 'cat-tree-mid', jumpable: true, surfaceHeight: 94,
  });
  addMirror({
    x: 48, y: 144, w: 88, h: 72,
    kind: 'crate', prop: 'cat-tree-step', jumpable: true, surfaceHeight: 46,
  });

  // --- TRAMPOLINE-ONLY ULTRA-HIGH SKY SNIPER TOWERS (h = 192, placed cleanly along the north wall so they occlude NOTHING behind them!) ---
  addMirror({
    x: Math.round((large ? 488 : 344) * k), y: large ? 62 : 56, w: 96, h: 86,
    kind: 'pillar', prop: 'sky-perch', jumpable: true, surfaceHeight: 192, trampolineOnly: true,
  });

  // --- CENTER STEPPED CARDBOARD CAT CASTLE (0 -> 46 -> 94, Cat Can #1 on top!) ---
  const castleW = large ? 220 : 180;
  const castleH = large ? 152 : 130;
  const castleY = large ? height * 0.46 - castleH / 2 : Math.round(378 * k);
  obstacles.push({
    x: cx - castleW / 2, y: castleY, w: castleW, h: castleH,
    kind: 'crate', prop: 'play-tower', jumpable: true, surfaceHeight: 94,
  });
  // Flanking step blocks on left & right of Center Castle so cats climb step-by-step (0 -> 46 -> 94)!
  addMirror({
    x: cx - castleW / 2 - 64, y: castleY + castleH * 0.5 - 38, w: 64, h: 76,
    kind: 'crate', prop: 'castle-step', jumpable: true, surfaceHeight: 46,
  });

  // --- ELEVATED 2ND-TIER TUNNEL LOFTS (Point-symmetric! Step 46 -> Loft 94, well clear of corner cat trees!) ---
  // East Upper Loft (docks North Rising Express Tunnel at z = 94!)
  const eastLoftX = width - Math.round((large ? 294 : 226) * k);
  const eastLoftY = Math.round((large ? 378 : 335) * k);
  obstacles.push(
    {
      x: eastLoftX, y: eastLoftY, w: 112, h: 88,
      kind: 'crate', prop: 'loft-deck', jumpable: true, surfaceHeight: 94,
    },
    {
      x: eastLoftX + 112, y: eastLoftY + 8, w: 66, h: 72,
      kind: 'crate', prop: 'loft-step', jumpable: true, surfaceHeight: 46,
    }
  );
  // West South Loft (docks South Rising Express Tunnel at z = 94!)
  const westLoftX = Math.round((large ? 182 : 116) * k);
  const westLoftY = Math.round((large ? 1068 : 645) * k);
  obstacles.push(
    {
      x: westLoftX, y: westLoftY, w: 112, h: 88,
      kind: 'crate', prop: 'loft-deck', jumpable: true, surfaceHeight: 94,
    },
    {
      x: westLoftX - 66, y: westLoftY + 8, w: 66, h: 72,
      kind: 'crate', prop: 'loft-step', jumpable: true, surfaceHeight: 46,
    }
  );

  // --- SOUTH PLUSH LOUNGE BED (centered, Tier 1 height 44, Cat Can #2 on Small!) ---
  const bedW = large ? 256 : 204;
  const bedH = large ? 114 : 96;
  const bedY = Math.round((large ? 956 : 622) * k);
  obstacles.push({
    x: cx - bedW / 2, y: bedY, w: bedW, h: bedH,
    kind: 'crate', prop: 'plush-bed', jumpable: true, surfaceHeight: 44,
  });

  // Extra stepped cat-lofts for Large (0 -> 46 -> 94)
  if (large) {
    addMirror({
      x: Math.round(244 * k), y: Math.round(556 * k), w: 84, h: 84,
      shape: 'ellipse', kind: 'crate', prop: 'paw-cushion', jumpable: true, surfaceHeight: 44,
    });
    const playBoxX = Math.round(258 * k);
    const playBoxY = Math.round(794 * k);
    addMirror({
      x: playBoxX, y: playBoxY, w: 96, h: 78,
      kind: 'crate', prop: 'play-box', jumpable: true, surfaceHeight: 46,
    });
    addMirror({
      x: playBoxX + 96, y: playBoxY, w: 92, h: 78,
      kind: 'crate', prop: 'cat-tree-mid', jumpable: true, surfaceHeight: 94,
    });
  }

  // --- SIGNATURE TERRAIN #1: 3D RISING CROSS-ARENA EXPRESS CAT TUNNELS (Ground z=0 <-> 2nd-Tier Loft z=94!) ---
  const tunnels: CatTunnel[] = large
    ? [
        {
          id: 'tunnel-north',
          a: { x: Math.round(158 * k), y: Math.round(416 * k) },
          b: { x: eastLoftX + 24, y: eastLoftY + 44 },
          ctrl: { x: cx - 30, y: Math.round(318 * k) },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 28,
          color: 0xf49a5d,
          accentColor: 0xfff3d6,
        },
        {
          id: 'tunnel-south',
          a: { x: width - Math.round(158 * k), y: Math.round(1120 * k) },
          b: { x: westLoftX + 88, y: westLoftY + 44 },
          ctrl: { x: cx + 30, y: Math.round(1208 * k) },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 28,
          color: 0x67c2b4,
          accentColor: 0xfff3d6,
        },
      ]
    : [
        {
          id: 'tunnel-north',
          a: { x: Math.round(132 * k), y: Math.round(342 * k) },
          b: { x: eastLoftX + 24, y: eastLoftY + 44 },
          ctrl: { x: cx - 24, y: Math.round(276 * k) },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 25,
          color: 0xf49a5d,
          accentColor: 0xfff3d6,
        },
        {
          id: 'tunnel-south',
          a: { x: width - Math.round(132 * k), y: Math.round(710 * k) },
          b: { x: westLoftX + 88, y: westLoftY + 44 },
          ctrl: { x: cx + 24, y: Math.round(825 * k) },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 25,
          color: 0x67c2b4,
          accentColor: 0xfff3d6,
        },
      ];

  // --- SIGNATURE TERRAIN #2: BOUNCY CAT HAMMOCKS (Launch straight up onto h=192 Sky Sniper Towers!) ---
  const trampolines: CatTrampoline[] = large
    ? [
        {
          id: 'hammock-nw',
          pos: { x: Math.round(504 * k), y: Math.round(492 * k) },
          radius: 50,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 420,
          color: 0xf27d65,
        },
        {
          id: 'hammock-ne',
          pos: { x: width - Math.round(504 * k), y: Math.round(492 * k) },
          radius: 50,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 420,
          color: 0x5ec5b4,
        },
        {
          id: 'hammock-sw',
          pos: { x: Math.round(560 * k), y: Math.round(896 * k) },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 780,
          launchSpeed: 390,
          color: 0xf6c34f,
        },
        {
          id: 'hammock-se',
          pos: { x: width - Math.round(560 * k), y: Math.round(896 * k) },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 780,
          launchSpeed: 390,
          color: 0xb188e8,
        },
      ]
    : [
        {
          id: 'hammock-west',
          pos: { x: Math.round(340 * k), y: Math.round(444 * k) },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 410,
          color: 0xf27d65,
        },
        {
          id: 'hammock-east',
          pos: { x: width - Math.round(340 * k), y: Math.round(444 * k) },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 410,
          color: 0x5ec5b4,
        },
      ];

  const spawns = (large
    ? [[118, 636], [286, 224], [620, 210], [640, 740], [340, 1020]]
    : [[112, 530], [278, 530], [260, 214], [430, 580], [490, 174]]
  ).flatMap(([x, y]) => [
    { x: Math.round(x * k), y: Math.round(y * k) },
    { x: width - Math.round(x * k), y: Math.round(y * k) },
  ]);

  return {
    id: 'playground',
    name: 'Purr Playground',
    size,
    width,
    height,
    spawns,
    facing: spawns.map(p => (p.x < cx ? 0 : Math.PI)),
    feeder: { pos: { x: cx, y: 54 }, facingAngle: Math.PI / 2 },
    tunnels,
    trampolines,
    obstacles,
  };
}

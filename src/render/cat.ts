import { CatBreed } from '../types';
import { TILT, mixColor, shade } from './view';

type Ctx = CanvasRenderingContext2D;

/**
 * Procedural cat fighters drawn in the arena's 2.5D three-quarter view.
 *
 * Everything is painted with canvas paths and gradients (no bitmaps): a body
 * made of three overlapping fur "spheres" along the spine, legs, a sampled
 * bezier tail, and a big expressive head. Parts are depth-sorted by their
 * world-space y so the cat reads correctly from every facing angle.
 */

export interface CatPose {
  /** Projected feet position */
  x: number;
  y: number;
  /** Hop / airborne height */
  z: number;
  facing: number;
  breed: CatBreed;
  /** Team color (collar) */
  color: string;
  accent: string;
  walkPhase: number;
  speedRatio: number;
  /** 0..1 hit reaction: fur poofs up and eyes squeeze shut */
  hurt: number;
  ko: boolean;
  /** 0..1 progress of an active paw swipe, or null */
  swipe: number | null;
  /** 0..1 progress of a toy spring bat, or null */
  toss: number | null;
  /** 0..1 how deeply the cat is hunkered into a braking "loaf" */
  loaf: number;
  /** 0..1 freshly splashed by a water balloon */
  wet: number;
  time: number;
  blink: boolean;
}

export interface BreedLook {
  name: string;
  blurb: string;
  scale: number;
  /** 0 = sleek short coat .. 1 = long fluffy coat (silhouette tufts) */
  fluff: number;
  furLight: string;
  furMid: string;
  furDark: string;
  belly: string;
  /** Tabby stripe color, or null for no stripes */
  stripe: string | null;
  /** Colorpoint color for ears, mask, legs & tail (Ragdoll), or null */
  point: string | null;
  /** White "mittens" on the paws */
  mitts: boolean;
  eye: string;
  eyeDark: string;
  nose: string;
  earTufts: boolean;
  tailRadius: number;
  /** Fluffy mane under the chin */
  ruff: boolean;
}

export const BREEDS: Record<CatBreed, BreedLook> = {
  milky: {
    name: 'Milky',
    blurb: 'Real-life dark grey tabby star. Golden-green eyes, zero collar.',
    scale: 1.0,
    fluff: 0.16,
    furLight: '#9d9a96',
    furMid: '#555558',
    furDark: '#333438',
    belly: '#c9c3b9',
    stripe: '#222326',
    point: null,
    mitts: false,
    eye: '#b5c852',
    eyeDark: '#5b6b1e',
    nose: '#b9786d',
    earTufts: false,
    tailRadius: 4.0,
    ruff: false,
  },
  maki: {
    name: 'Maki',
    blurb: 'Real-life fluffy brown tabby. Snow-white ruff, sage-green eyes.',
    scale: 1.2,
    fluff: 0.65,
    furLight: '#f6f3ee',
    furMid: '#7c5a3e',
    furDark: '#473223',
    belly: '#ffffff',
    stripe: '#2d1e14',
    point: null,
    mitts: true,
    eye: '#9dc08b',
    eyeDark: '#4a6b3d',
    nose: '#ef869b',
    earTufts: false,
    tailRadius: 5.8,
    ruff: true,
  },
  maodie: {
    name: 'Maodie',
    blurb: 'Stoic folded-ear ginger tabby. Airplane ears, unimpressed glare.',
    scale: 1.0,
    fluff: 0.2,
    furLight: '#f5dfc1',
    furMid: '#d99e63',
    furDark: '#a66832',
    belly: '#faeedb',
    stripe: '#9b5c2a',
    point: null,
    mitts: false,
    eye: '#c68a32',
    eyeDark: '#4e2b0d',
    nose: '#c8725e',
    earTufts: false,
    tailRadius: 4.3,
    ruff: false,
  },
  hana: {
    name: 'Hana',
    blurb: 'Fluffy tricolor calico. Snow-white ruff, warm amber eyes.',
    scale: 1.05,
    fluff: 0.62,
    furLight: '#faf5ec',
    furMid: '#d9843b',
    furDark: '#2a2220',
    belly: '#ffffff',
    stripe: '#231b19',
    point: null,
    mitts: true,
    eye: '#d6a43e',
    eyeDark: '#7a5414',
    nose: '#f0879e',
    earTufts: false,
    tailRadius: 5.6,
    ruff: true,
  },
  momo: {
    name: 'Momo',
    blurb: 'Classic silver tabby American Shorthair. Chubby cheeks, sage-green eyes, bold swirl coat.',
    scale: 1.02,
    fluff: 0.2,
    furLight: '#f1f3f5',
    furMid: '#c4c9cf',
    furDark: '#696f78',
    belly: '#f8f9fa',
    stripe: '#23262b',
    point: null,
    mitts: true,
    eye: '#9dc08b',
    eyeDark: '#476139',
    nose: '#c86a58',
    earTufts: false,
    tailRadius: 4.5,
    ruff: false,
  },
  mocha: {
    name: 'Mocha',
    blurb: 'Real-life Maine Coon gentle giant. Golden-caramel mane, lynx ear tufts.',
    scale: 1.22,
    fluff: 0.85,
    furLight: '#f0cf9f',
    furMid: '#b57b42',
    furDark: '#5b361a',
    belly: '#f7e4c4',
    stripe: '#2f1c0e',
    point: null,
    mitts: false,
    eye: '#b9ca5c',
    eyeDark: '#5b6c20',
    nose: '#c46c5e',
    earTufts: true,
    tailRadius: 6.4,
    ruff: true,
  },
  coco: {
    name: 'Coco',
    blurb: 'Seal bicolor Ragdoll. Sapphire-blue eyes, snow-white ruff, plush plume tail.',
    scale: 1.08,
    fluff: 0.64,
    furLight: '#fffcf6',
    furMid: '#e6d6c3',
    furDark: '#6b4d3a',
    belly: '#ffffff',
    stripe: null,
    point: '#5a4033',
    mitts: true,
    eye: '#4db8ff',
    eyeDark: '#1b64b5',
    nose: '#ef8ea3',
    earTufts: false,
    tailRadius: 5.8,
    ruff: true,
  },
  pico: {
    name: 'Pico',
    blurb: 'Plush British Shorthair (British Blue). Chubby cheeks, copper-amber eyes, solid blue-grey coat.',
    scale: 1.06,
    fluff: 0.28,
    furLight: '#9ca5b2',
    furMid: '#6f7886',
    furDark: '#474f5c',
    belly: '#8a94a2',
    stripe: null,
    point: null,
    mitts: false,
    eye: '#e08b24',
    eyeDark: '#874308',
    nose: '#3a404a',
    earTufts: false,
    tailRadius: 4.8,
    ruff: false,
  },
  didi: {
    name: 'Didi',
    blurb: 'Bicolor Devon Rex pixie. Giant bat ears, wavy espresso-black coat, four white mittens.',
    scale: 0.9,
    fluff: 0.14,
    furLight: '#f8f6f2',
    furMid: '#3a302c',
    furDark: '#231d1a',
    belly: '#ffffff',
    stripe: null,
    point: null,
    mitts: true,
    eye: '#6d879b',
    eyeDark: '#2d3f4d',
    nose: '#f398a9',
    earTufts: false,
    tailRadius: 3.4,
    ruff: false,
  },
  yolo: {
    name: 'Yolo',
    blurb: 'Velvet black plush cat. Round cheeks, bright golden-yellow eyes, sleek obsidian coat.',
    scale: 1.04,
    fluff: 0.24,
    furLight: '#3b3c42',
    furMid: '#232428',
    furDark: '#121316',
    belly: '#2c2d33',
    stripe: null,
    point: null,
    mitts: false,
    eye: '#ebd052',
    eyeDark: '#8a6b12',
    nose: '#202126',
    earTufts: false,
    tailRadius: 4.6,
    ruff: false,
  },
};

export const BREED_ORDER: CatBreed[] = [
  'milky',
  'maki',
  'maodie',
  'hana',
  'mocha',
  'coco',
  'pico',
  'didi',
  'yolo',
  'momo',
];

const OUTLINE = '#3a2a33';
/** Global on-screen size of the cats relative to their collision circle */
const CAT_SCALE = 1.22;
const PINK = '#ffb2c2';

interface Pt {
  x: number;
  y: number;
}

/** Projects body-relative coordinates (u = forward, v = right-lateral, h = height). */
type Projector = (u: number, v: number, h: number) => Pt;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

// Deterministic fur-texture scatter, shared by all cats
const FUR_STROKES: [number, number, number][] = Array.from({ length: 22 }, (_, i) => {
  const a = Math.sin(i * 12.9898) * 43758.5453;
  const b = Math.sin(i * 78.233) * 12543.123;
  const c = Math.sin(i * 39.425) * 9631.77;
  return [a - Math.floor(a), b - Math.floor(b), c - Math.floor(c)];
});

export function drawCat(ctx: Ctx, p: CatPose): void {
  const look = BREEDS[p.breed];
  ctx.save();
  ctx.translate(p.x, p.y - p.z);
  if (p.ko) {
    drawKnockedOut(ctx, p, look);
    ctx.restore();
    return;
  }

  const poof = 1 + p.hurt * 0.12;
  const S = look.scale * poof * CAT_SCALE;
  const fx = Math.cos(p.facing);
  const fy = Math.sin(p.facing);
  const P: Projector = (u, v, h) => ({
    x: (fx * u - fy * v) * S,
    y: ((fy * u + fx * v) * TILT - h) * S,
  });

  const run = p.speedRatio;
  const bob = Math.abs(Math.sin(p.walkPhase)) * 1.6 * run;
  const loaf = p.loaf;
  const bodyH = 12.5 - 4.5 * loaf + bob;

  // Paw action: swipes reach far, spring tosses are a quick bat
  const action = p.swipe !== null ? p.swipe : p.toss;
  const reach = p.swipe !== null ? 1 : 0.65;
  const ext = action !== null ? Math.sin(Math.min(1, action * 1.35) * Math.PI) * reach : 0;
  const angry = p.swipe !== null || p.hurt > 0.05;

  const parts: { depth: number; draw: () => void }[] = [];
  const depthOf = (u: number, v: number) => fy * u + fx * v;

  // Legs (skipped while fully loafed — paws tucked under)
  const legLen = 1 - 0.75 * loaf;
  const legs: { u: number; v: number; phase: number; front: boolean }[] = [
    { u: 6, v: -4.6, phase: 0, front: true },
    { u: 6, v: 4.6, phase: Math.PI, front: true },
    { u: -8, v: -4.8, phase: Math.PI, front: false },
    { u: -8, v: 4.8, phase: 0, front: false },
  ];
  // The front leg closest to the camera does the swiping
  const swipeLeg =
    action !== null
      ? legs.filter((l) => l.front).sort((a, b) => depthOf(b.u, b.v) - depthOf(a.u, a.v))[0]
      : null;
  for (const leg of legs) {
    if (leg === swipeLeg) continue;
    if (legLen < 0.3) continue;
    const ph = p.walkPhase + leg.phase;
    const stride = Math.sin(ph) * 4.5 * run;
    const lift = Math.max(0, Math.cos(ph)) * 2.6 * run;
    parts.push({
      depth: depthOf(leg.u + stride, leg.v),
      draw: () => {
        const hip = P(leg.u, leg.v * 0.9, bodyH - 4);
        const foot = P(leg.u + stride, leg.v, lift);
        drawLeg(ctx, look, hip, foot, S, legLen);
      },
    });
  }

  // Tail
  parts.push({
    depth: depthOf(-16, 0) - 0.5,
    draw: () => drawTail(ctx, p, look, P, S, bodyH),
  });

  // Body
  parts.push({
    depth: 0,
    draw: () => drawBody(ctx, p, look, P, S, bodyH),
  });

  // Head group (ruff, ears, head, face, collar)
  const headU = 12 + 2.5 * ext - 2 * loaf;
  const headH = 23.5 - 5 * loaf + bob * 0.6 + p.hurt * 1.5;
  parts.push({
    depth: depthOf(headU, 0) + 0.5,
    draw: () => drawHead(ctx, p, look, P, S, headU, headH, angry),
  });

  // Swiping paw: reaches forward and shows its toe beans
  if (swipeLeg) {
    const pawU = 8 + 14 * ext;
    const pawV = swipeLeg.v * (1 - 0.6 * ext);
    const pawH = 8 + 9 * ext;
    parts.push({
      depth: fy > -0.3 ? 99 : depthOf(pawU, pawV),
      draw: () => {
        const shoulder = P(6, swipeLeg.v * 0.8, bodyH - 2);
        const paw = P(pawU, pawV, pawH);
        drawLeg(ctx, look, shoulder, paw, S, 1, ext > 0.25 ? ext : 0);
      },
    });
  }

  parts.sort((a, b) => a.depth - b.depth);
  for (const part of parts) part.draw();

  if (p.wet > 0) drawDrips(ctx, p, P, S, bodyH);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

function bodySpheres(P: Projector, S: number, bodyH: number): { c: Pt; r: number }[] {
  return [
    { c: P(-8, 0, bodyH - 0.5), r: 9.4 * S },
    { c: P(-1, 0, bodyH), r: 9.6 * S },
    { c: P(6, 0, bodyH + 0.6), r: 9.2 * S },
  ];
}

/** Circle with small fur tufts around the rim (long-haired breeds). */
function fluffyCircle(ctx: Ctx, cx: number, cy: number, r: number, fluff: number, seed: number): void {
  if (fluff < 0.2) {
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    return;
  }
  const n = 16;
  const amp = r * 0.09 * fluff;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const a2 = ((i + 0.5) / n) * Math.PI * 2;
    const jitter = 1 + Math.sin(seed + i * 2.7) * 0.35;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else {
      const tx = cx + Math.cos(a2 - Math.PI / n) * (r + amp * 2 * jitter);
      const ty = cy + Math.sin(a2 - Math.PI / n) * (r + amp * 2 * jitter);
      ctx.quadraticCurveTo(tx, ty, x, y);
    }
  }
  ctx.closePath();
}

function drawBody(ctx: Ctx, p: CatPose, look: BreedLook, P: Projector, S: number, bodyH: number): void {
  const spheres = bodySpheres(P, S, bodyH);
  const fluff = look.fluff + p.hurt * 0.8;
  const path = (grow: number) => {
    ctx.beginPath();
    spheres.forEach((s, i) => fluffyCircle(ctx, s.c.x, s.c.y, s.r + grow, fluff, i * 3.1));
  };

  // Outline pass
  ctx.fillStyle = OUTLINE;
  path(1.25 * S);
  ctx.fill();

  // Fur gradient, lit from the upper-left
  const mid = spheres[1].c;
  const grad = ctx.createRadialGradient(mid.x - 7 * S, mid.y - 9 * S, 1, mid.x, mid.y, 24 * S);
  grad.addColorStop(0, look.furLight);
  grad.addColorStop(0.55, look.furMid);
  grad.addColorStop(1, look.furDark);
  ctx.fillStyle = grad;
  path(0);
  ctx.fill();

  ctx.save();
  path(0);
  ctx.clip();

  // Paler underside
  const low = ctx.createLinearGradient(0, mid.y - 2 * S, 0, mid.y + 10 * S);
  low.addColorStop(0, 'rgba(255,255,255,0)');
  low.addColorStop(1, look.belly);
  ctx.fillStyle = low;
  ctx.fillRect(mid.x - 40 * S, mid.y - 2 * S, 80 * S, 14 * S);

  // Ragdoll colorpoint saddle shading toward the tail
  if (look.point) {
    const rump = spheres[0].c;
    const pg = ctx.createRadialGradient(rump.x, rump.y, 0, rump.x, rump.y, 14 * S);
    pg.addColorStop(0, `rgba(120, 90, 70, 0.35)`);
    pg.addColorStop(1, 'rgba(120, 90, 70, 0)');
    ctx.fillStyle = pg;
    ctx.fillRect(rump.x - 16 * S, rump.y - 16 * S, 32 * S, 32 * S);
  }

  // Tabby stripes wrapping over the back, plus a dark dorsal line
  if (look.stripe) {
    ctx.strokeStyle = look.stripe;
    ctx.lineCap = 'round';
    // Wavy, uneven mackerel bands that fade out toward the belly
    ctx.globalAlpha = 0.5;
    const bands: [number, number, number][] = [
      [-11, 2.6, 1.2],
      [-5.5, 3.4, -1],
      [0.5, 2.8, 1],
      [6, 2.2, -0.6],
    ];
    for (const [u, w, wig] of bands) {
      for (const side of [-1, 1]) {
        const a = P(u + 1.5, side * 9, bodyH - 2);
        const m = P(u - 1 + wig, side * 5, bodyH + 6);
        const top = P(u - 1.5, 0, bodyH + 10);
        ctx.lineWidth = w * S;
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.quadraticCurveTo(m.x, m.y, a.x, a.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 3.6 * S;
    const d0 = P(-14, 0, bodyH + 8.6);
    const d1 = P(9, 0, bodyH + 9.4);
    ctx.beginPath();
    ctx.moveTo(d0.x, d0.y);
    ctx.lineTo(d1.x, d1.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Fur texture flecks following the spine
  const spineDx = P(1, 0, 0).x - P(0, 0, 0).x;
  const spineDy = P(1, 0, 0).y - P(0, 0, 0).y;
  const sl = Math.hypot(spineDx, spineDy) || 1;
  ctx.lineWidth = 0.8 * S;
  ctx.lineCap = 'round';
  for (const [a, b, c] of FUR_STROKES) {
    const pt = P(-14 + a * 24, (b - 0.5) * 16, bodyH - 3 + c * 12);
    ctx.strokeStyle = c > 0.5 ? 'rgba(255,255,255,0.28)' : 'rgba(40,25,20,0.14)';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x - (spineDx / sl) * 2.6 * S, pt.y - (spineDy / sl) * 2.6 * S + 0.4 * S);
    ctx.stroke();
  }

  // Soft sheen on the back
  const top = P(-1, 0, bodyH + 7);
  const sheen = ctx.createRadialGradient(top.x - 3 * S, top.y, 0, top.x - 3 * S, top.y, 9 * S);
  sheen.addColorStop(0, 'rgba(255,255,255,0.35)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(top.x - 14 * S, top.y - 10 * S, 22 * S, 20 * S);

  if (p.wet > 0) {
    ctx.fillStyle = `rgba(70, 140, 220, ${0.22 * p.wet})`;
    ctx.fillRect(mid.x - 40 * S, mid.y - 30 * S, 80 * S, 60 * S);
  }
  if (p.hurt > 0) {
    ctx.fillStyle = `rgba(255,255,255,${0.45 * p.hurt})`;
    ctx.fillRect(mid.x - 40 * S, mid.y - 30 * S, 80 * S, 60 * S);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Legs & paws
// ---------------------------------------------------------------------------

function legColor(look: BreedLook): string {
  return look.point ? mixColor(look.furMid, look.point, 0.55) : look.furMid;
}

function pawColor(look: BreedLook): string {
  return look.mitts ? '#ffffff' : shade(look.furMid, 0.25);
}

/**
 * A leg from `hip` to `foot`. When `beans` > 0 the paw is turned toward the
 * camera mid-swipe, showing pink toe beans and little claws.
 */
function drawLeg(ctx: Ctx, look: BreedLook, hip: Pt, foot: Pt, S: number, len: number, beans = 0): void {
  const fx = hip.x + (foot.x - hip.x) * len;
  const fy = hip.y + (foot.y - hip.y) * len;
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 7.6 * S;
  ctx.beginPath();
  ctx.moveTo(hip.x, hip.y);
  ctx.lineTo(fx, fy);
  ctx.stroke();
  const lg = ctx.createLinearGradient(hip.x, hip.y, fx, fy);
  lg.addColorStop(0, look.furMid);
  lg.addColorStop(1, legColor(look));
  ctx.strokeStyle = lg;
  ctx.lineWidth = 5.4 * S;
  ctx.beginPath();
  ctx.moveTo(hip.x, hip.y);
  ctx.lineTo(fx, fy);
  ctx.stroke();

  const pr = (beans > 0 ? 4.4 : 3.5) * S;
  ctx.fillStyle = OUTLINE;
  ctx.beginPath();
  ctx.ellipse(fx, fy, pr + 1.1 * S, pr * 0.72 + 1.1 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pawColor(look);
  ctx.beginPath();
  ctx.ellipse(fx, fy, pr, pr * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  if (beans > 0) {
    ctx.globalAlpha = clamp01(beans * 2);
    // Toe beans!
    ctx.fillStyle = PINK;
    ctx.beginPath();
    ctx.ellipse(fx, fy + pr * 0.18, pr * 0.42, pr * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [dx, dy] of [
      [-0.55, -0.28],
      [-0.2, -0.5],
      [0.2, -0.5],
      [0.55, -0.28],
    ]) {
      ctx.beginPath();
      ctx.ellipse(fx + dx * pr, fy + dy * pr, pr * 0.16, pr * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Claws out
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.9 * S;
    ctx.beginPath();
    for (const dx of [-0.45, 0, 0.45]) {
      const cx = fx + dx * pr;
      const cy = fy - pr * 0.72;
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx + 0.6 * S, cy - 2 * S, cx + 1.6 * S, cy - 2.4 * S);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------
// Tail
// ---------------------------------------------------------------------------

function drawTail(ctx: Ctx, p: CatPose, look: BreedLook, P: Projector, S: number, bodyH: number): void {
  const swaySpeed = 2.2 + p.speedRatio * 4;
  const sway = Math.sin(p.time * swaySpeed) * (5 + p.speedRatio * 2) * (1 - p.hurt);
  const bristle = p.hurt;
  const lowTail = p.speedRatio * 7 + p.loaf * 10;
  // Curves off to the cat's side and hooks at the tip like a question mark
  const b0 = { u: -14, v: 0, h: bodyH };
  const c1 = { u: -23, v: 2 + sway * 0.3, h: bodyH - 2 };
  const c2 = { u: -28, v: 8 + sway * 0.7, h: bodyH + 8 - lowTail * 0.5 + bristle * 6 };
  const tip = { u: -23 + bristle * 4, v: 12 + sway, h: bodyH + 13 - lowTail * 0.8 + bristle * 10 };
  const N = 16;
  const pts: { pt: Pt; r: number; t: number }[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const m = 1 - t;
    const k0 = m * m * m;
    const k1 = 3 * m * m * t;
    const k2 = 3 * m * t * t;
    const k3 = t * t * t;
    const u = b0.u * k0 + c1.u * k1 + c2.u * k2 + tip.u * k3;
    const v = b0.v * k0 + c1.v * k1 + c2.v * k2 + tip.v * k3;
    const h = b0.h * k0 + c1.h * k1 + c2.h * k2 + tip.h * k3;
    const taper = look.fluff > 0.5 ? 1 - 0.15 * t : 1 - 0.4 * t;
    pts.push({ pt: P(u, v, h), r: look.tailRadius * taper * S * (1 + bristle * 0.7), t });
  }
  ctx.fillStyle = OUTLINE;
  for (const s of pts) {
    ctx.beginPath();
    ctx.arc(s.pt.x, s.pt.y, s.r + 1.15 * S, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const s of pts) {
    let col = mixColor(look.furMid, look.furLight, 0.25 * (1 - s.t));
    if (look.point) col = mixColor(look.furDark, look.point, 0.4 + 0.6 * s.t);
    if (look.stripe && Math.floor(s.t * 8) % 2 === 1) col = mixColor(look.furDark, look.stripe, 0.75);
    if (look.stripe && s.t > 0.88) col = look.stripe;
    const g = ctx.createRadialGradient(s.pt.x - s.r * 0.35, s.pt.y - s.r * 0.4, 0, s.pt.x, s.pt.y, s.r);
    g.addColorStop(0, shade(rgbToHex(col), 0.22));
    g.addColorStop(1, col);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(s.pt.x, s.pt.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Wispy fur along the plume
  if (look.fluff > 0.4) {
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 0.7 * S;
    for (let i = 2; i < pts.length; i += 2) {
      const s = pts[i];
      ctx.beginPath();
      ctx.moveTo(s.pt.x - s.r * 0.5, s.pt.y - s.r * 0.6);
      ctx.lineTo(s.pt.x - s.r * 0.1, s.pt.y - s.r * 0.95);
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------------------
// Head & face
// ---------------------------------------------------------------------------

function drawHead(
  ctx: Ctx,
  p: CatPose,
  look: BreedLook,
  P: Projector,
  S: number,
  headU: number,
  headH: number,
  angry: boolean
): void {
  const fx = Math.cos(p.facing);
  const fy = Math.sin(p.facing);
  const c = P(headU, 0, headH);
  const rx = 11.6 * S;
  const ry = 10.2 * S;
  const faceVis = clamp01((fy + 0.45) / 0.5);
  const fluff = look.fluff + p.hurt * 0.8;

  // Fluffy ruff under the chin
  if (look.ruff && faceVis > 0) {
    ctx.globalAlpha = faceVis;
    const rc = { x: c.x + fx * 2 * S, y: c.y + ry * 0.85 };
    ctx.fillStyle = OUTLINE;
    ctx.beginPath();
    fluffyCircle(ctx, rc.x, rc.y, 8.4 * S, 1, 7);
    ctx.fill();
    const rg = ctx.createRadialGradient(rc.x, rc.y - 3 * S, 0, rc.x, rc.y, 8 * S);
    rg.addColorStop(0, '#ffffff');
    rg.addColorStop(1, look.belly);
    ctx.fillStyle = rg;
    ctx.beginPath();
    fluffyCircle(ctx, rc.x, rc.y, 7.4 * S, 1, 7);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Ears
  const spread = 6.6 * S * (0.45 + 0.55 * Math.abs(fy));
  const flat = angry ? 1 : 0;
  for (const side of [-1, 1]) {
    const bx = c.x + side * spread - fx * 1.2 * S;
    const by = c.y - ry * 0.55;
    const tipX = bx + side * (2.4 + 4.5 * flat) * S * (0.4 + 0.6 * Math.abs(fy)) - fx * 1.5 * S;
    const tipY = by - (10 - 4.5 * flat) * S;
    drawEar(ctx, look, bx, by, tipX, tipY, S, faceVis);
  }

  // Head shape
  ctx.fillStyle = OUTLINE;
  ctx.beginPath();
  headPath(ctx, c.x, c.y, rx + 1.25 * S, ry + 1.25 * S, fluff);
  ctx.fill();
  const hg = ctx.createRadialGradient(c.x - 4 * S, c.y - 5 * S, 1, c.x, c.y, rx * 1.25);
  hg.addColorStop(0, look.furLight);
  hg.addColorStop(0.6, look.furMid);
  hg.addColorStop(1, look.furDark);
  ctx.fillStyle = hg;
  ctx.beginPath();
  headPath(ctx, c.x, c.y, rx, ry, fluff);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  headPath(ctx, c.x, c.y, rx, ry, fluff);
  ctx.clip();

  const face = { x: c.x + fx * 5.4 * S, y: c.y + (1 + fy * 0.8) * S };

  // Ragdoll seal mask, centered on the face
  if (look.point && faceVis > 0) {
    const mg = ctx.createRadialGradient(face.x, face.y + 1.5 * S, 0, face.x, face.y + 1.5 * S, 10 * S);
    mg.addColorStop(0, rgba(look.point, 0.95 * faceVis));
    mg.addColorStop(0.55, rgba(look.point, 0.55 * faceVis));
    mg.addColorStop(1, rgba(look.point, 0));
    ctx.fillStyle = mg;
    ctx.fillRect(c.x - rx * 1.5, c.y - ry * 1.5, rx * 3, ry * 3);
  }

  // Tabby forehead "M" and cheek stripes
  if (look.stripe) {
    ctx.strokeStyle = rgba(look.stripe, 0.75);
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.5 * S;
    const fhX = faceVis > 0 ? face.x : c.x - fx * 2 * S;
    const fhY = c.y - ry * 0.55;
    ctx.beginPath();
    for (const dx of [-3.2, 0, 3.2]) {
      ctx.moveTo(fhX + dx * S, fhY - 2.5 * S);
      ctx.lineTo(fhX + dx * 0.7 * S, fhY + 2.4 * S);
    }
    if (faceVis <= 0) {
      for (const dy of [3.5, 7]) {
        ctx.moveTo(c.x - 6 * S, c.y + dy * S - 3 * S);
        ctx.quadraticCurveTo(c.x, c.y + dy * S, c.x + 6 * S, c.y + dy * S - 3 * S);
      }
    }
    ctx.stroke();
  }

  if (faceVis > 0) {
    ctx.globalAlpha = faceVis;
    drawFace(ctx, p, look, face, S, fx, fy, angry);
    ctx.globalAlpha = 1;
  }

  if (p.wet > 0) {
    ctx.fillStyle = `rgba(70, 140, 220, ${0.22 * p.wet})`;
    ctx.fillRect(c.x - rx * 1.5, c.y - ry * 1.5, rx * 3, ry * 3);
  }
  if (p.hurt > 0) {
    ctx.fillStyle = `rgba(255,255,255,${0.4 * p.hurt})`;
    ctx.fillRect(c.x - rx * 1.5, c.y - ry * 1.5, rx * 3, ry * 3);
  }
  ctx.restore();

  // Soft rim highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.3 * S;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, rx - 2.5 * S, ry - 2.5 * S, 0, Math.PI * 1.1, Math.PI * 1.42);
  ctx.stroke();

  // Team collar with a little bell
  const ny = c.y + ry * 0.88;
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3.6 * S;
  ctx.beginPath();
  ctx.ellipse(c.x + fx * 1.5 * S, ny - 2 * S, 7.4 * S, 3 * S, 0, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = p.color;
  ctx.lineWidth = 2.3 * S;
  ctx.beginPath();
  ctx.ellipse(c.x + fx * 1.5 * S, ny - 2 * S, 7.4 * S, 3 * S, 0, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  if (faceVis > 0.2) {
    const bx = c.x + fx * 4 * S;
    const by = ny + 1.6 * S;
    const bell = ctx.createRadialGradient(bx - 0.8 * S, by - 0.8 * S, 0, bx, by, 2.4 * S);
    bell.addColorStop(0, '#fff6c4');
    bell.addColorStop(0.5, '#ffcf3f');
    bell.addColorStop(1, '#c78a12');
    ctx.fillStyle = OUTLINE;
    ctx.beginPath();
    ctx.arc(bx, by, 2.6 * S, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bell;
    ctx.beginPath();
    ctx.arc(bx, by, 2.1 * S, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(90, 55, 10, 0.8)';
    ctx.lineWidth = 0.6 * S;
    ctx.beginPath();
    ctx.moveTo(bx - 1.2 * S, by + 0.5 * S);
    ctx.lineTo(bx + 1.2 * S, by + 0.5 * S);
    ctx.stroke();
  }
}

function headPath(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, fluff: number): void {
  // Slightly wider at the cheeks than the crown
  const n = 20;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const cheek = 1 + 0.06 * Math.max(0, Math.sin(a)) + (fluff > 0.3 ? 0.05 * fluff * Math.abs(Math.sin(a * 5 + 1)) * Math.max(0, Math.sin(a)) : 0);
    const x = cx + Math.cos(a) * rx * cheek;
    const y = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawEar(
  ctx: Ctx,
  look: BreedLook,
  bx: number,
  by: number,
  tipX: number,
  tipY: number,
  S: number,
  faceVis: number
): void {
  const hw = 4.8 * S;
  const ear = (grow: number) => {
    ctx.beginPath();
    ctx.moveTo(bx - hw - grow, by + 2 * S + grow);
    ctx.quadraticCurveTo(bx - hw * 0.6, tipY + 3 * S, tipX, tipY - grow);
    ctx.quadraticCurveTo(bx + hw * 0.6, tipY + 3 * S, bx + hw + grow, by + 2 * S + grow);
    ctx.closePath();
  };
  ctx.fillStyle = OUTLINE;
  ear(1.2 * S);
  ctx.fill();
  const earCol = look.point ?? look.furMid;
  const eg = ctx.createLinearGradient(bx, by, tipX, tipY);
  eg.addColorStop(0, look.point ? mixColor(look.furMid, look.point, 0.5) : look.furMid);
  eg.addColorStop(1, look.point ? look.point : look.furDark);
  ctx.fillStyle = eg;
  ear(0);
  ctx.fill();
  if (faceVis > 0) {
    // Pink inner ear with fur wisps
    ctx.globalAlpha = faceVis;
    const ix = bx + (tipX - bx) * 0.15;
    const iy = by + 0.5 * S;
    const ig = ctx.createLinearGradient(ix, iy, tipX, tipY);
    ig.addColorStop(0, PINK);
    ig.addColorStop(1, shade(PINK, -0.15));
    ctx.fillStyle = ig;
    ctx.beginPath();
    ctx.moveTo(ix - hw * 0.55, iy + 1 * S);
    ctx.quadraticCurveTo(ix - hw * 0.25, tipY + 4 * S, tipX + (bx - tipX) * 0.12, tipY + 2.4 * S);
    ctx.quadraticCurveTo(ix + hw * 0.25, tipY + 4 * S, ix + hw * 0.55, iy + 1 * S);
    ctx.closePath();
    ctx.fill();
    if (look.fluff > 0.4) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 0.7 * S;
      ctx.beginPath();
      for (const dx of [-1.6, 0, 1.6]) {
        ctx.moveTo(ix + dx * S, iy + 1 * S);
        ctx.lineTo(ix + dx * 0.4 * S + (tipX - ix) * 0.35, iy - 4 * S);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (look.earTufts) {
    ctx.strokeStyle = look.stripe ?? earCol;
    ctx.lineWidth = 1.1 * S;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(tipX + 0.5 * S, tipY - 3 * S, tipX + 1.6 * S, tipY - 4.8 * S);
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - 0.6 * S, tipY - 3.6 * S);
    ctx.stroke();
  }
}

function drawFace(
  ctx: Ctx,
  p: CatPose,
  look: BreedLook,
  face: Pt,
  S: number,
  fx: number,
  fy: number,
  angry: boolean
): void {
  const sep = 4.7 * S * (0.5 + 0.5 * Math.max(0, fy));
  const eyeY = face.y - 1.2 * S;
  const muzzleY = face.y + 3.6 * S;

  // Whisker pads and chin
  ctx.fillStyle = look.point ? mixColor(look.point, look.belly, 0.25) : look.belly;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(face.x + side * 2.2 * S, muzzleY, 2.9 * S, 2.2 * S, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(face.x, muzzleY + 2.4 * S, 2.4 * S, 1.6 * S, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rosy cheeks
  ctx.fillStyle = 'rgba(255, 120, 150, 0.28)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(face.x + side * (sep + 2.8 * S), face.y + 2.4 * S, 2.6 * S, 1.6 * S, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Eyes
  for (const side of [-1, 1]) {
    const ex = face.x + side * sep + fx * 0.6 * S;
    drawEye(ctx, p, look, ex, eyeY, S, side, fx, angry);
  }

  // Nose
  const nx = face.x + fx * 0.6 * S;
  const ny = face.y + 2.2 * S;
  ctx.fillStyle = look.nose;
  ctx.beginPath();
  ctx.moveTo(nx - 1.6 * S, ny - 0.8 * S);
  ctx.quadraticCurveTo(nx, ny - 1.6 * S, nx + 1.6 * S, ny - 0.8 * S);
  ctx.quadraticCurveTo(nx + 0.4 * S, ny + 1.2 * S, nx, ny + 1.3 * S);
  ctx.quadraticCurveTo(nx - 0.4 * S, ny + 1.2 * S, nx - 1.6 * S, ny - 0.8 * S);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.ellipse(nx - 0.5 * S, ny - 0.6 * S, 0.6 * S, 0.3 * S, 0, 0, Math.PI * 2);
  ctx.fill();

  // Mouth: little "w", or an open hiss with tiny fangs
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.8 * S;
  ctx.lineCap = 'round';
  if (angry && p.hurt <= 0.05) {
    ctx.fillStyle = '#7a2638';
    ctx.beginPath();
    ctx.ellipse(nx, ny + 3.2 * S, 2.2 * S, 1.7 * S, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(nx + side * 1.4 * S, ny + 1.8 * S);
      ctx.lineTo(nx + side * 0.9 * S, ny + 3.1 * S);
      ctx.lineTo(nx + side * 0.5 * S, ny + 1.9 * S);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(nx, ny + 1.2 * S);
    ctx.lineTo(nx, ny + 2 * S);
    ctx.quadraticCurveTo(nx - 0.9 * S, ny + 3.1 * S, nx - 2 * S, ny + 2.2 * S);
    ctx.moveTo(nx, ny + 2 * S);
    ctx.quadraticCurveTo(nx + 0.9 * S, ny + 3.1 * S, nx + 2 * S, ny + 2.2 * S);
    ctx.stroke();
  }

  // Whiskers
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 0.55 * S;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (const k of [-1, 0, 1]) {
      const sx = face.x + side * 3.4 * S;
      const sy = muzzleY + k * 0.8 * S;
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(
        sx + side * 5 * S,
        sy + k * 1.2 * S - 0.6 * S,
        sx + side * 10 * S,
        sy + k * 2.6 * S + 0.6 * S
      );
    }
  }
  ctx.stroke();
}

function drawEye(
  ctx: Ctx,
  p: CatPose,
  look: BreedLook,
  ex: number,
  ey: number,
  S: number,
  side: number,
  fx: number,
  angry: boolean
): void {
  const rx = 2.75 * S;
  const ry = 3.15 * S;
  ctx.strokeStyle = OUTLINE;
  ctx.lineCap = 'round';
  if (p.hurt > 0.05) {
    // Squeezed shut: > <
    ctx.lineWidth = 1.1 * S;
    ctx.beginPath();
    ctx.moveTo(ex - side * 2 * S, ey - 2 * S);
    ctx.lineTo(ex + side * 1.6 * S, ey);
    ctx.lineTo(ex - side * 2 * S, ey + 2 * S);
    ctx.stroke();
    return;
  }
  if (p.blink) {
    // Content "^" closed eyes
    ctx.lineWidth = 1.1 * S;
    ctx.beginPath();
    ctx.moveTo(ex - 2.2 * S, ey + 0.6 * S);
    ctx.quadraticCurveTo(ex, ey - 1.8 * S, ex + 2.2 * S, ey + 0.6 * S);
    ctx.stroke();
    return;
  }
  ctx.fillStyle = OUTLINE;
  ctx.beginPath();
  ctx.ellipse(ex, ey, rx + 0.7 * S, ry + 0.7 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  const iris = ctx.createRadialGradient(ex, ey + ry * 0.35, 0, ex, ey, ry * 1.1);
  iris.addColorStop(0, shade(look.eye, 0.35));
  iris.addColorStop(0.6, look.eye);
  iris.addColorStop(1, look.eyeDark);
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  // Pupil: big and round when calm, a sharp slit when swiping
  const pw = angry ? 0.55 * S : 1.6 * S;
  ctx.fillStyle = '#120c14';
  ctx.beginPath();
  ctx.ellipse(ex + fx * 0.5 * S, ey + 0.2 * S, pw, ry * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();
  // Sparkly highlights
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(ex - 0.9 * S, ey - 1.3 * S, 1.05 * S, 1.2 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ex + 1 * S, ey + 1.3 * S, 0.5 * S, 0, Math.PI * 2);
  ctx.fill();
  if (angry) {
    // Furrowed brow
    ctx.lineWidth = 1 * S;
    ctx.beginPath();
    ctx.moveTo(ex - side * 2.6 * S, ey - ry - 1.6 * S);
    ctx.lineTo(ex + side * 1.8 * S, ey - ry - 0.2 * S);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// Wet drips, KO pose, ghosts
// ---------------------------------------------------------------------------

function drawDrips(ctx: Ctx, p: CatPose, P: Projector, S: number, bodyH: number): void {
  const anchors: [number, number, number][] = [
    [-8, -6, bodyH - 6],
    [2, 7, bodyH - 6],
    [10, -3, bodyH + 2],
    [-14, 2, bodyH + 4],
  ];
  ctx.fillStyle = `rgba(120, 200, 255, ${0.9 * p.wet})`;
  anchors.forEach(([u, v, h], i) => {
    const phase = (p.time * 1.6 + i * 0.37) % 1;
    const a = P(u, v, h);
    const y = a.y + phase * 10 * S;
    const r = 1.2 * S;
    ctx.beginPath();
    ctx.moveTo(a.x, y - r * 2.2);
    ctx.quadraticCurveTo(a.x + r, y, a.x, y + r);
    ctx.quadraticCurveTo(a.x - r, y, a.x, y - r * 2.2);
    ctx.fill();
  });
}

function drawKnockedOut(ctx: Ctx, p: CatPose, look: BreedLook): void {
  const S = look.scale * CAT_SCALE;
  const dir = Math.cos(p.facing) < 0 ? -1 : 1;
  ctx.save();
  ctx.scale(dir, 1);
  const wiggle = Math.sin(p.time * 9) * 0.6;

  // Flopped on its back, paws in the air
  const legPts: [number, number, number][] = [
    [-8, -10, -0.25],
    [-3, -9, -0.1],
    [4, -10, 0.15],
    [9, -9, 0.3],
  ];
  for (const [lx, ly, tilt] of legPts) {
    const hip = { x: lx * S, y: ly * S + 4 * S };
    const foot = { x: (lx + tilt * 10 + wiggle) * S, y: (ly - 9) * S };
    drawLeg(ctx, look, hip, foot, S, 1);
  }

  // Limp tail
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = (look.tailRadius * 2 + 2.2) * S;
  ctx.beginPath();
  ctx.moveTo(-14 * S, -5 * S);
  ctx.quadraticCurveTo(-24 * S, -2 * S, -28 * S, -6 * S);
  ctx.stroke();
  ctx.strokeStyle = look.point ?? (look.stripe ? mixColor(look.furMid, look.stripe, 0.35) : look.furMid);
  ctx.lineWidth = look.tailRadius * 2 * S;
  ctx.stroke();

  // Body (belly up)
  ctx.fillStyle = OUTLINE;
  ctx.beginPath();
  ctx.ellipse(-1 * S, -6 * S, 17.2 * S, 9 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  const bg = ctx.createLinearGradient(0, -15 * S, 0, 3 * S);
  bg.addColorStop(0, look.belly);
  bg.addColorStop(0.55, look.furMid);
  bg.addColorStop(1, look.furDark);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(-1 * S, -6 * S, 16 * S, 7.9 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  if (look.stripe) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(-1 * S, -6 * S, 16 * S, 7.9 * S, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = rgba(look.stripe, 0.6);
    ctx.lineWidth = 2 * S;
    for (const x of [-10, -5, 0, 5]) {
      ctx.beginPath();
      ctx.moveTo(x * S, 2 * S);
      ctx.quadraticCurveTo((x + 1.5) * S, -3 * S, x * S, -5 * S);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Head lying sideways
  const hx = 17 * S;
  const hy = -7 * S;
  for (const ey of [-1, 1]) {
    drawEar(ctx, look, hx + 7 * S, hy + ey * 5 * S, hx + 16 * S, hy + ey * 8 * S, S, 1);
  }
  ctx.fillStyle = OUTLINE;
  ctx.beginPath();
  ctx.ellipse(hx, hy, 11.4 * S, 10.2 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  const hg = ctx.createRadialGradient(hx - 3 * S, hy - 4 * S, 1, hx, hy, 12 * S);
  hg.addColorStop(0, look.furLight);
  hg.addColorStop(1, look.furMid);
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.ellipse(hx, hy, 10.2 * S, 9 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  if (look.point) {
    const mg = ctx.createRadialGradient(hx, hy + 1 * S, 0, hx, hy + 1 * S, 8.5 * S);
    mg.addColorStop(0, rgba(look.point, 0.9));
    mg.addColorStop(1, rgba(look.point, 0));
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.ellipse(hx, hy, 10.2 * S, 9 * S, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // X_X eyes
  ctx.strokeStyle = look.point ? '#ffffff' : OUTLINE;
  ctx.lineWidth = 1.3 * S;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const ex of [-3.6, 3.6]) {
    const cx = hx + ex * S;
    const cy = hy - 1.5 * S;
    ctx.moveTo(cx - 1.6 * S, cy - 1.6 * S);
    ctx.lineTo(cx + 1.6 * S, cy + 1.6 * S);
    ctx.moveTo(cx + 1.6 * S, cy - 1.6 * S);
    ctx.lineTo(cx - 1.6 * S, cy + 1.6 * S);
  }
  ctx.stroke();
  // Blep
  ctx.fillStyle = '#ff7f9f';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.7 * S;
  ctx.beginPath();
  ctx.moveTo(hx - 1.6 * S, hy + 3.4 * S);
  ctx.lineTo(hx - 1.6 * S, hy + 5.6 * S);
  ctx.quadraticCurveTo(hx, hy + 7.6 * S, hx + 1.6 * S, hy + 5.6 * S);
  ctx.lineTo(hx + 1.6 * S, hy + 3.4 * S);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = look.nose;
  ctx.beginPath();
  ctx.ellipse(hx, hy + 2.2 * S, 1.5 * S, 1 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Dizzy stars and a fish bone orbiting
  for (let i = 0; i < 4; i++) {
    const a = p.time * 3 + (i * Math.PI * 2) / 4;
    const sx = dir * 14 * S + Math.cos(a) * 17 * S;
    const sy = -27 * S + Math.sin(a) * 5 * S;
    if (i === 3) drawFishBone(ctx, sx, sy, 4.5 * S);
    else drawStar(ctx, sx, sy, 4 * S, '#ffe066');
  }
}

function drawFishBone(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - s, y);
  ctx.lineTo(x + s, y);
  for (const k of [-0.5, 0, 0.5]) {
    ctx.moveTo(x + k * s, y - s * 0.5);
    ctx.lineTo(x + k * s, y + s * 0.5);
  }
  ctx.moveTo(x - s, y);
  ctx.lineTo(x - s * 1.5, y - s * 0.5);
  ctx.moveTo(x - s, y);
  ctx.lineTo(x - s * 1.5, y + s * 0.5);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x + s * 1.3, y, s * 0.45, 0, Math.PI * 2);
  ctx.fill();
}

function drawStar(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function rgba(hex: string, a: number): string {
  const h = rgbToHex(hex).replace('#', '');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Normalizes "rgb(r,g,b)" (as produced by mixColor) to "#rrggbb". */
function rgbToHex(color: string): string {
  if (color.startsWith('#')) return color;
  const m = color.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0'];
  const to = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, '0');
  return `#${to(m[0])}${to(m[1])}${to(m[2])}`;
}

const PHOTO_PORTRAIT_FILES: Partial<Record<CatBreed, string>> = {
  milky: 'models/milky-portrait.webp',
  maki: 'models/maki-portrait.webp',
  maodie: 'models/maodie-portrait.webp',
  hana: 'models/hana-portrait.webp',
  mocha: 'models/mocha-portrait.webp',
  coco: 'models/coco-portrait.webp',
  pico: 'models/pico-portrait.webp',
  didi: 'models/didi-portrait.webp',
  yolo: 'models/yolo-portrait.webp',
  momo: 'models/momo-portrait.webp',
};

const MAX_BREED_SCALE = Math.max(...BREED_ORDER.map((b) => BREEDS[b].scale));

interface PortraitBounds {
  topFrac: number;
  botFrac: number;
  visHeightFrac: number;
  visWidthFrac: number;
  centerXFrac: number;
}

const DEFAULT_PORTRAIT_BOUNDS: PortraitBounds = {
  topFrac: 0.08,
  botFrac: 0.96,
  visHeightFrac: 0.88,
  visWidthFrac: 0.36,
  centerXFrac: 0.5,
};

const portraitImages = new Map<CatBreed, HTMLImageElement>();
const portraitLoaded = new Set<CatBreed>();
const portraitBounds = new Map<CatBreed, PortraitBounds>();
/** Canvases waiting for their breed's portrait file, with the draw call to repeat once it loads. */
const pendingPortraitCanvases = new Map<CatBreed, Map<HTMLCanvasElement, () => void>>();

function redrawWhenLoaded(breed: CatBreed, canvas: HTMLCanvasElement, draw: () => void): void {
  let pending = pendingPortraitCanvases.get(breed);
  if (!pending) {
    pending = new Map();
    pendingPortraitCanvases.set(breed, pending);
  }
  pending.set(canvas, draw);
}

function measurePortraitBounds(img: HTMLImageElement): PortraitBounds {
  if (typeof document === 'undefined' || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return DEFAULT_PORTRAIT_BOUNDS;
  }
  try {
    const sampleH = Math.min(120, img.naturalHeight);
    const sampleW = Math.max(1, Math.round((img.naturalWidth / img.naturalHeight) * sampleH));
    const probe = document.createElement('canvas');
    probe.width = sampleW;
    probe.height = sampleH;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    if (!pctx) return DEFAULT_PORTRAIT_BOUNDS;
    pctx.drawImage(img, 0, 0, sampleW, sampleH);
    const data = pctx.getImageData(0, 0, sampleW, sampleH).data;
    let minX = sampleW;
    let minY = sampleH;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < sampleH; y++) {
      for (let x = 0; x < sampleW; x++) {
        if (data[(y * sampleW + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return DEFAULT_PORTRAIT_BOUNDS;
    return {
      topFrac: minY / sampleH,
      botFrac: (maxY + 1) / sampleH,
      visHeightFrac: (maxY - minY + 1) / sampleH,
      visWidthFrac: (maxX - minX + 1) / sampleW,
      centerXFrac: (minX + maxX + 1) / (2 * sampleW),
    };
  } catch {
    return DEFAULT_PORTRAIT_BOUNDS;
  }
}

function ensureBreedPortraitImage(breed: CatBreed): HTMLImageElement | null {
  const file = PHOTO_PORTRAIT_FILES[breed];
  if (!file || typeof Image === 'undefined') return null;
  let img = portraitImages.get(breed);
  if (!img) {
    img = new Image();
    const base =
      (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ??
      '/';
    img.src = `${base}${file}`;
    img.onload = () => {
      portraitLoaded.add(breed);
      portraitBounds.set(breed, measurePortraitBounds(img!));
      const pending = pendingPortraitCanvases.get(breed);
      if (pending) {
        for (const [cv, draw] of pending.entries()) {
          if (cv.isConnected) draw();
        }
        pending.clear();
      }
    };
    portraitImages.set(breed, img);
  }
  return portraitLoaded.has(breed) ? img : null;
}

/**
 * Renders a breed portrait (3/4 view, idle) for the cat picker,
 * scaled proportionally to each breed's in-game size (`BREEDS[breed].scale`).
 * The cat fills the canvas and its paws touch the bottom edge, so the page can stand it on a shelf.
 */
export function drawCatPortrait(
  canvas: HTMLCanvasElement,
  breed: CatBreed,
  color: string,
  accent: string,
  time = 0
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (PHOTO_PORTRAIT_FILES[breed]) {
    const photo = ensureBreedPortraitImage(breed);
    if (photo && photo.naturalWidth > 0) {
      const cw = canvas.width;
      const ch = canvas.height;
      const sizeRatio = BREEDS[breed].scale / MAX_BREED_SCALE;
      const bounds = portraitBounds.get(breed) ?? DEFAULT_PORTRAIT_BOUNDS;

      // Anchor paws on the same floor baseline and scale visible cat height by BREEDS[breed].scale
      const groundY = ch * 0.985;
      const maxVisH = ch * 0.975;
      const targetVisH = maxVisH * sizeRatio;
      const scaleByH = targetVisH / (photo.naturalHeight * bounds.visHeightFrac);
      const maxScaleByW = (cw * 0.92) / (photo.naturalWidth * bounds.visWidthFrac);
      const scale = Math.min(scaleByH, maxScaleByW);
      const dw = photo.naturalWidth * scale;
      const dh = photo.naturalHeight * scale;
      const dx = cw * 0.5 - dw * bounds.centerXFrac;
      const dy = groundY - dh * bounds.botFrac;
      // Soft contact shadow: a squashed radial gradient just behind the front paws
      const r = dw * bounds.visWidthFrac * 0.62;
      ctx.save();
      ctx.translate(cw * 0.5, groundY - ch * 0.03);
      ctx.scale(1, 0.16);
      const shade = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
      shade.addColorStop(0, 'rgba(24,10,4,0.62)');
      shade.addColorStop(1, 'rgba(24,10,4,0)');
      ctx.fillStyle = shade;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(photo, dx, dy, dw, dh);
      return;
    }
    redrawWhenLoaded(breed, canvas, () => drawCatPortrait(canvas, breed, color, accent, time));
  }

  const s = Math.min(canvas.width / 86, canvas.height / 74);
  ctx.setTransform(s, 0, 0, s, canvas.width / 2 + 2 * s, canvas.height * 0.86);
  // Soft floor shadow
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 26, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  drawCat(ctx, {
    x: 0,
    y: 0,
    z: 0,
    facing: Math.PI / 2 - 0.62,
    breed,
    color,
    accent,
    walkPhase: 0,
    speedRatio: 0,
    hurt: 0,
    ko: false,
    swipe: null,
    toss: null,
    loaf: 0,
    wet: 0,
    time,
    blink: false,
  });
}

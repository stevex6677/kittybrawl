import { TILT, shade } from './view';

type Ctx = CanvasRenderingContext2D;

export interface NinjaPose {
  /** Projected feet position */
  x: number;
  y: number;
  /** Hop / airborne height */
  z: number;
  facing: number;
  color: string;
  accent: string;
  walkPhase: number;
  speedRatio: number;
  /** Direction of travel (world angle), used for scarf tails */
  velAngle: number;
  /** -1..1, how hard the body leans into its motion */
  lean: number;
  /** 0..1 white hurt flash */
  hurt: number;
  ko: boolean;
  /** 0..1 progress of an active melee swing, or null */
  slash: number | null;
  slashArc: number;
  dashing: boolean;
  holdingDart: boolean;
  time: number;
  blink: boolean;
}

const OUTLINE = '#1b1d2a';
const SKIN = '#f8d9bb';
const HEAD_Y = -36;
const HEAD_R = 14.5;
const BODY_Y = -16;

export function drawNinja(ctx: Ctx, p: NinjaPose): void {
  ctx.save();
  ctx.translate(p.x, p.y - p.z);

  if (p.ko) {
    drawKnockedOut(ctx, p);
    ctx.restore();
    return;
  }

  const fx = Math.cos(p.facing);
  const fy = Math.sin(p.facing);
  const bob = Math.abs(Math.sin(p.walkPhase)) * 3 * p.speedRatio;
  const squash = 1 + p.hurt * 0.12;

  // Lean: shear the upper body toward the direction of travel
  ctx.transform(1, 0, -p.lean * 0.28, 1, 0, 0);
  ctx.scale(squash, 1 / squash);
  ctx.translate(0, -bob);

  const backFacing = fy < -0.15;
  const weaponAngle = computeWeaponHandAngle(p);
  const offAngle = p.facing - 1.25;

  // Things that sit behind the body
  if (!backFacing) drawScarfTails(ctx, p, fx, fy);
  if (Math.sin(offAngle) < 0) drawHand(ctx, p, offAngle, false);
  if (Math.sin(weaponAngle) < 0) drawHand(ctx, p, weaponAngle, true);

  drawFeet(ctx, p, fx, fy, bob);
  drawBody(ctx, p, fx, fy);
  drawHead(ctx, p, fx, fy);

  if (backFacing) drawScarfTails(ctx, p, fx, fy);
  if (Math.sin(offAngle) >= 0) drawHand(ctx, p, offAngle, false);
  if (Math.sin(weaponAngle) >= 0) drawHand(ctx, p, weaponAngle, true);

  ctx.restore();
}

function computeWeaponHandAngle(p: NinjaPose): number {
  if (p.slash !== null) {
    const t = easeOutCubic(Math.min(1, p.slash * 1.6));
    return p.facing - p.slashArc * 0.6 + p.slashArc * 1.2 * t;
  }
  return p.facing + 0.95;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function fillFor(p: NinjaPose, base: string): string {
  return p.hurt > 0 ? shade(base, 0.75 * p.hurt) : base;
}

function drawFeet(ctx: Ctx, p: NinjaPose, fx: number, fy: number, bob: number): void {
  const px = -fy;
  const py = fx;
  const stride = Math.sin(p.walkPhase) * 6.5 * p.speedRatio;
  const feet = [
    { side: 1, s: stride },
    { side: -1, s: -stride },
  ];
  // Back foot first
  feet.sort((a, b) => a.side * py - b.side * py);
  for (const f of feet) {
    const lift = Math.max(0, Math.sin(p.walkPhase * (f.side > 0 ? 1 : -1))) * 3 * p.speedRatio;
    const x = px * f.side * 6.5 + fx * f.s;
    const y = (py * f.side * 6.5 + fy * f.s) * TILT - 2 + bob - lift;
    ctx.fillStyle = fillFor(p, '#2b2d3e');
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x + fx * 2, y, 5.6, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawBody(ctx: Ctx, p: NinjaPose, fx: number, fy: number): void {
  const grad = ctx.createLinearGradient(-12, BODY_Y - 12, 10, BODY_Y + 12);
  grad.addColorStop(0, fillFor(p, shade(p.color, 0.22)));
  grad.addColorStop(0.55, fillFor(p, p.color));
  grad.addColorStop(1, fillFor(p, shade(p.color, -0.35)));
  ctx.fillStyle = grad;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-12.5, BODY_Y + 9);
  ctx.quadraticCurveTo(-14, BODY_Y - 8, -6, BODY_Y - 12);
  ctx.lineTo(6, BODY_Y - 12);
  ctx.quadraticCurveTo(14, BODY_Y - 8, 12.5, BODY_Y + 9);
  ctx.quadraticCurveTo(0, BODY_Y + 14, -12.5, BODY_Y + 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Gi lapel cross when facing the camera
  if (fy > -0.2) {
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = fillFor(p, shade(p.color, -0.45));
    ctx.lineWidth = 2;
    const lx = fx * 4;
    ctx.beginPath();
    ctx.moveTo(lx - 6, BODY_Y - 12);
    ctx.lineTo(lx + 2, BODY_Y + 1);
    ctx.moveTo(lx + 6, BODY_Y - 12);
    ctx.lineTo(lx - 2, BODY_Y + 1);
    ctx.stroke();
    ctx.restore();
  }

  // Belt
  ctx.fillStyle = fillFor(p, p.accent);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-13, BODY_Y + 1, 26, 5, 2);
  ctx.fill();
  ctx.stroke();
  if (fy > -0.2) {
    ctx.beginPath();
    ctx.roundRect(fx * 5 - 3, BODY_Y, 6, 7, 1.5);
    ctx.fill();
    ctx.stroke();
  }
}

function drawHead(ctx: Ctx, p: NinjaPose, fx: number, fy: number): void {
  const grad = ctx.createRadialGradient(-5, HEAD_Y - 6, 2, 0, HEAD_Y, HEAD_R + 2);
  grad.addColorStop(0, fillFor(p, shade(p.color, 0.35)));
  grad.addColorStop(0.6, fillFor(p, p.color));
  grad.addColorStop(1, fillFor(p, shade(p.color, -0.3)));
  ctx.fillStyle = grad;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.arc(0, HEAD_Y, HEAD_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, HEAD_Y, HEAD_R - 1.4, 0, Math.PI * 2);
  ctx.clip();

  // Headband wraps around the forehead
  const bandY = HEAD_Y - 7.5;
  ctx.fillStyle = fillFor(p, p.accent);
  ctx.fillRect(-HEAD_R, bandY - 3, HEAD_R * 2, 5.5);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-HEAD_R, bandY - 3, HEAD_R * 2, 1.2);
  if (fy > -0.25) {
    // Metal plate on the headband
    ctx.fillStyle = fillFor(p, '#d7dde8');
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(fx * 8 - 4.5, bandY - 2.6, 9, 4.8, 1.2);
    ctx.fill();
    ctx.stroke();
  }

  // Mask eye-slit and eyes (only visible from the front & sides)
  if (fy > -0.4) {
    const faceX = fx * 7.5;
    const slitY = HEAD_Y + 0.5 + fy * 0.8;
    const vis = Math.min(1, (fy + 0.4) / 0.6);
    ctx.globalAlpha = vis;
    ctx.fillStyle = SKIN;
    ctx.beginPath();
    ctx.ellipse(faceX, slitY, 8.5 + Math.max(0, fy) * 2.5, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();

    const sep = 2.6 + Math.max(0, fy) * 2.6;
    ctx.fillStyle = OUTLINE;
    ctx.strokeStyle = OUTLINE;
    if (p.hurt > 0) {
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (const s of [-1, 1]) {
        const ex = faceX + s * sep;
        ctx.moveTo(ex - 2, slitY - 2);
        ctx.lineTo(ex + 2, slitY + 2);
        ctx.moveTo(ex + 2, slitY - 2);
        ctx.lineTo(ex - 2, slitY + 2);
      }
      ctx.stroke();
    } else if (p.blink) {
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(faceX - sep - 2, slitY);
      ctx.lineTo(faceX - sep + 2, slitY);
      ctx.moveTo(faceX + sep - 2, slitY);
      ctx.lineTo(faceX + sep + 2, slitY);
      ctx.stroke();
    } else {
      for (const s of [-1, 1]) {
        const ex = faceX + s * sep + fx * 1.2;
        ctx.fillStyle = OUTLINE;
        ctx.beginPath();
        ctx.ellipse(ex, slitY, 2, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex + 0.7, slitY - 1.1, 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      // Determined brows
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(faceX - sep - 2.4, slitY - 4.6);
      ctx.lineTo(faceX - sep + 1.8, slitY - 3.6);
      ctx.moveTo(faceX + sep + 2.4, slitY - 4.6);
      ctx.lineTo(faceX + sep - 1.8, slitY - 3.6);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // Specular rim highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, HEAD_Y, HEAD_R - 3.5, Math.PI * 1.08, Math.PI * 1.42);
  ctx.stroke();
}

function drawScarfTails(ctx: Ctx, p: NinjaPose, fx: number, fy: number): void {
  // Knot sits on the back of the head
  const kx = -fx * 11;
  const ky = HEAD_Y - 7.5 - fy * 2;
  const flowAngle = p.speedRatio > 0.1 ? p.velAngle + Math.PI : p.facing + Math.PI;
  const dx = Math.cos(flowAngle);
  const dy = Math.sin(flowAngle) * TILT;
  const len = 14 + p.speedRatio * 10 + (p.dashing ? 8 : 0);
  const t = p.time * (7 + p.speedRatio * 10);

  ctx.strokeStyle = fillFor(p, p.accent);
  ctx.lineCap = 'round';
  for (const [k, spread] of [
    [0, -0.35],
    [1.7, 0.3],
  ] as const) {
    const wave = Math.sin(t + k) * 4;
    const ex = kx + dx * len + (-dy) * spread * 22 + -dy * wave * 0.6;
    const ey = ky + dy * len + 6 + dx * spread * 12 + wave * 0.5;
    const mx = kx + dx * len * 0.5 - dy * wave;
    const my = ky + dy * len * 0.5 + 2 + dx * wave;
    ctx.lineWidth = 6.5;
    ctx.strokeStyle = OUTLINE;
    ctx.beginPath();
    ctx.moveTo(kx, ky);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = fillFor(p, p.accent);
    ctx.beginPath();
    ctx.moveTo(kx, ky);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';

  ctx.fillStyle = fillFor(p, shade(p.accent, -0.1));
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(kx, ky, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawHand(ctx: Ctx, p: NinjaPose, angle: number, weapon: boolean): void {
  const reach = weapon && p.slash !== null ? 18 : 14.5;
  const hx = Math.cos(angle) * reach;
  const hy = BODY_Y - 2 + Math.sin(angle) * reach * TILT;

  if (weapon && (p.slash !== null || p.holdingDart)) {
    const bladeAng = p.slash !== null ? angle : p.facing;
    const sa = Math.atan2(Math.sin(bladeAng) * TILT, Math.cos(bladeAng));
    const fore = Math.hypot(Math.cos(bladeAng), Math.sin(bladeAng) * TILT);
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(sa);
    ctx.scale(Math.max(0.45, fore), 1);
    if (p.slash !== null) {
      // Short ninjato blade
      const bladeGrad = ctx.createLinearGradient(0, -2, 0, 2);
      bladeGrad.addColorStop(0, '#ffffff');
      bladeGrad.addColorStop(1, '#9aa6bd');
      ctx.fillStyle = bladeGrad;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(4, -2);
      ctx.lineTo(30, -1.4);
      ctx.lineTo(34, 0.8);
      ctx.lineTo(4, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2b2d3e';
      ctx.fillRect(1, -3.5, 3, 7);
    } else {
      drawKunai(ctx, p.accent);
    }
    ctx.restore();
  }

  ctx.fillStyle = fillFor(p, shade(p.color, -0.15));
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(hx, hy, 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/** Kunai drawn along +x, origin at the grip. */
export function drawKunai(ctx: Ctx, wrapColor: string): void {
  const blade = ctx.createLinearGradient(0, -3, 0, 3);
  blade.addColorStop(0, '#ffffff');
  blade.addColorStop(0.5, '#c9d2e3');
  blade.addColorStop(1, '#7c879e');
  ctx.fillStyle = blade;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(15, 0);
  ctx.lineTo(5, -3.4);
  ctx.lineTo(3, 0);
  ctx.lineTo(5, 3.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = wrapColor;
  ctx.fillRect(-6, -1.4, 9, 2.8);
  ctx.strokeRect(-6, -1.4, 9, 2.8);
  ctx.beginPath();
  ctx.arc(-8.5, 0, 2.4, 0, Math.PI * 2);
  ctx.stroke();
}

function drawKnockedOut(ctx: Ctx, p: NinjaPose): void {
  // Flattened body lying on the ground
  ctx.fillStyle = shade(p.color, -0.1);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(-4, -7, 17, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = p.accent;
  ctx.fillRect(-6, -14, 4, 14);

  const hg = ctx.createRadialGradient(10, -14, 2, 14, -10, 14);
  hg.addColorStop(0, shade(p.color, 0.3));
  hg.addColorStop(1, shade(p.color, -0.25));
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(16, -11, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.ellipse(18, -9, 7, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const ex of [15, 21]) {
    ctx.moveTo(ex - 1.8, -11);
    ctx.lineTo(ex + 1.8, -7);
    ctx.moveTo(ex + 1.8, -11);
    ctx.lineTo(ex - 1.8, -7);
  }
  ctx.stroke();

  // Orbiting dizzy stars
  for (let i = 0; i < 3; i++) {
    const a = p.time * 3.2 + (i * Math.PI * 2) / 3;
    const sx = 14 + Math.cos(a) * 15;
    const sy = -30 + Math.sin(a) * 5;
    drawStar(ctx, sx, sy, 4, '#ffe066');
  }
}

export function drawStar(ctx: Ctx, x: number, y: number, r: number, color: string): void {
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

/** Simple translucent silhouette used for x-ray when occluded, and dash afterimages. */
export function drawNinjaGhost(
  ctx: Ctx,
  x: number,
  y: number,
  color: string,
  alpha: number,
  outline: boolean
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y + BODY_Y, 13, 12, 0, 0, Math.PI * 2);
  ctx.arc(x, y + HEAD_Y, HEAD_R, 0, Math.PI * 2);
  ctx.fill();
  if (outline) {
    ctx.globalAlpha = Math.min(1, alpha * 1.8);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y + HEAD_Y, HEAD_R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x, y + BODY_Y, 13, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

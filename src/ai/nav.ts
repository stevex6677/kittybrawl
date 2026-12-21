import {
  circleIntersectsRect,
  getJumpableSurfaceAt,
  getMaxJumpStep,
  outsideArena,
  segmentIntersectsRect,
} from '../arena';
import { ArenaMap, RectObstacle, Vec2 } from '../types';

const CELL_SIZE = 30;
/** Cat radius (22) + small clearance so paths don't scrape wall corners. */
const CAT_NAV_RADIUS = 24;
const FEEDER_SOLID_RADIUS = 20;
const SQRT2 = Math.SQRT2;

export interface NavGrid {
  arenaId: string;
  cols: number;
  rows: number;
  cellSize: number;
  /** 0 = open floor, 1 = jumpable furniture, 2 = solid wall/obstacle */
  cells: Uint8Array;
  surfaceHeight: Float32Array;
}

const gridCache = new WeakMap<ArenaMap, NavGrid>();

function isSolidObstacle(obs: RectObstacle): boolean {
  return !obs.jumpable;
}

function hasClearSolidSegment(arena: ArenaMap, from: Vec2, to: Vec2): boolean {
  for (const obs of arena.obstacles) {
    if (
      (isSolidObstacle(obs) || (obs.trampolineOnly && !obs.passUnder)) &&
      segmentIntersectsRect(from, to, obs)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true if `goal` is inside the playable bounds and a cat can walk to (or stand within
 * `maxGap` of) it without crossing a solid wall or unpassable obstacle.
 */
export function isPointNavReachable(
  arena: ArenaMap,
  goal: Vec2,
  allowFurniture = true,
  maxGap = 36
): boolean {
  if (outsideArena(arena, goal, 0)) return false;
  const grid = getNavGrid(arena);
  const rawGoal = worldToCell(grid, goal);
  const g = findNearestWalkable(grid, rawGoal.c, rawGoal.r, allowFurniture);
  if (!g) return false;
  if (g.c === rawGoal.c && g.r === rawGoal.r) return true;
  const gPos = cellToWorld(grid, g.c, g.r);
  return (
    Math.hypot(gPos.x - goal.x, gPos.y - goal.y) <= maxGap &&
    hasClearSolidSegment(arena, gPos, goal)
  );
}

/** Builds (and caches) a lightweight navigation grid for an arena. */
export function getNavGrid(arena: ArenaMap): NavGrid {
  const cached = gridCache.get(arena);
  if (cached) return cached;

  const cols = Math.ceil(arena.width / CELL_SIZE);
  const rows = Math.ceil(arena.height / CELL_SIZE);
  const cells = new Uint8Array(cols * rows);
  const surfaceHeight = new Float32Array(cols * rows);

  // Skip baking the feeder into the static cached grid when its position mirrors randomly per round.
  const feederPos = arena.feeder && !arena.feeder.mirrorPos ? arena.feeder.pos : null;
  const feederBlockR = FEEDER_SOLID_RADIUS + CAT_NAV_RADIUS - 2;

  for (let r = 0; r < rows; r++) {
    const wy = (r + 0.5) * CELL_SIZE;
    for (let c = 0; c < cols; c++) {
      const wx = (c + 0.5) * CELL_SIZE;
      const idx = r * cols + c;
      const pt = { x: wx, y: wy };

      let blocked = false;
      if (
        outsideArena(arena, pt, 12) ||
        (feederPos !== null && Math.hypot(wx - feederPos.x, wy - feederPos.y) < feederBlockR)
      ) {
        blocked = true;
      } else {
        for (const obs of arena.obstacles) {
          if (
            (isSolidObstacle(obs) || (obs.trampolineOnly && !obs.passUnder)) &&
            circleIntersectsRect(pt, CAT_NAV_RADIUS, obs)
          ) {
            blocked = true;
            break;
          }
        }
      }

      if (blocked) {
        cells[idx] = 2;
        continue;
      }

      const h = getJumpableSurfaceAt(arena, pt, 2, 10);
      if (h > 0) {
        cells[idx] = 1;
        surfaceHeight[idx] = h;
      } else {
        cells[idx] = 0;
      }
    }
  }

  const grid: NavGrid = {
    arenaId: arena.id,
    cols,
    rows,
    cellSize: CELL_SIZE,
    cells,
    surfaceHeight,
  };
  gridCache.set(arena, grid);
  return grid;
}

function worldToCell(grid: NavGrid, pt: Vec2): { c: number; r: number } {
  const c = Math.max(0, Math.min(grid.cols - 1, Math.floor(pt.x / grid.cellSize)));
  const r = Math.max(0, Math.min(grid.rows - 1, Math.floor(pt.y / grid.cellSize)));
  return { c, r };
}

function cellToWorld(grid: NavGrid, c: number, r: number): Vec2 {
  return {
    x: (c + 0.5) * grid.cellSize,
    y: (r + 0.5) * grid.cellSize,
  };
}

/** Pick a safe piece of floor near the opening, avoiding furniture at the ends. */
export function boundaryReturnPoint(arena: ArenaMap, pos: Vec2): Vec2 {
  const grid = getNavGrid(arena);
  const { c, r } = worldToCell(grid, pos);
  const cell = findNearestWalkable(grid, c, r, false);
  return cell ? cellToWorld(grid, cell.c, cell.r) : { x: arena.width / 2, y: arena.height / 2 };
}

function findNearestWalkable(
  grid: NavGrid,
  startC: number,
  startR: number,
  allowFurniture: boolean
): { c: number; r: number } | null {
  const isOk = (c: number, r: number): boolean => {
    if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows) return false;
    const v = grid.cells[r * grid.cols + c];
    return v === 0 || (allowFurniture && v === 1);
  };

  if (isOk(startC, startR)) return { c: startC, r: startR };

  for (let rad = 1; rad <= 6; rad++) {
    let best: { c: number; r: number } | null = null;
    let bestDistSq = Infinity;
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
        const nc = startC + dc;
        const nr = startR + dr;
        if (isOk(nc, nr)) {
          const d2 = dc * dc + dr * dr;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            best = { c: nc, r: nr };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Combat line-of-sight matching GameEngine melee / general visibility.
 */
export function hasClearCombatLOS(arena: ArenaMap, from: Vec2, to: Vec2): boolean {
  for (const obs of arena.obstacles) {
    if (!obs.jumpable && segmentIntersectsRect(from, to, obs)) {
      return false;
    }
  }
  return true;
}

/**
 * Projectile line-of-sight matching GameEngine `hasClearSpringLOS`:
 * non-passUnder jumpable furniture taller than both endpoints' spring cruise height blocks flat shots.
 */
export function hasClearProjectileLOS(
  arena: ArenaMap,
  from: Vec2,
  to: Vec2,
  fromZ = 0,
  toZ = fromZ,
  cruiseHeight = 16
): boolean {
  const maxZ = Math.max(fromZ, toZ);
  const springClearZ = maxZ + cruiseHeight;
  for (const obs of arena.obstacles) {
    if (!segmentIntersectsRect(from, to, obs)) continue;
    if (!obs.jumpable) {
      if (!(obs.solidHeight !== undefined && maxZ > obs.solidHeight)) return false;
      continue;
    }
    if (!obs.passUnder && obs.surfaceHeight !== undefined && obs.surfaceHeight > springClearZ) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether walking straight from `from` to `to` stays clear of all solid obstacles,
 * the automatic feeder body, and optionally jumpable furniture ledges.
 */
export function hasClearWalkLine(
  arena: ArenaMap,
  from: Vec2,
  to: Vec2,
  avoidFurniture: boolean
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return true;

  const steps = Math.max(2, Math.ceil(dist / 16));
  // Skip baking the feeder into the static cached grid when its position mirrors randomly per round.
  const feederPos = arena.feeder && !arena.feeder.mirrorPos ? arena.feeder.pos : null;
  const feederR = FEEDER_SOLID_RADIUS + 20;
  const maxStep = getMaxJumpStep(arena);
  let prevH = Number.isFinite(maxStep) ? getJumpableSurfaceAt(arena, from, 2, 10) : 0;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const pt = { x: from.x + dx * t, y: from.y + dy * t };
    if (
      outsideArena(arena, pt) ||
      (feederPos !== null && Math.hypot(pt.x - feederPos.x, pt.y - feederPos.y) < feederR)
    ) {
      return false;
    }
    for (const obs of arena.obstacles) {
      if (obs.passUnder) continue;
      if (obs.jumpable && !obs.trampolineOnly) {
        if (avoidFurniture && circleIntersectsRect(pt, 20, obs)) return false;
      } else if (circleIntersectsRect(pt, 21, obs)) {
        return false;
      }
    }
    if (Number.isFinite(maxStep)) {
      const curH = getJumpableSurfaceAt(arena, pt, 2, 10);
      if (curH - prevH > maxStep) return false;
      prevH = curH;
    }
  }
  return true;
}

const DIRS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/**
 * Fast 8-way A* path from `start` to `goal` on the cached arena grid.
 * Returns a smoothed list of waypoints (ending at `goal`).
 */
export function findArenaPath(
  arena: ArenaMap,
  start: Vec2,
  goal: Vec2,
  options: { allowFurniture?: boolean; avoidPoints?: { pos: Vec2; radius: number }[] } = {}
): Vec2[] {
  const allowFurniture = options.allowFurniture ?? true;
  const avoidPoints = options.avoidPoints ?? [];

  // Fast path: clear straight floor walk line and no nearby hazard blocking it
  if (
    avoidPoints.length === 0 &&
    hasClearWalkLine(arena, start, goal, !allowFurniture)
  ) {
    return [goal];
  }

  const grid = getNavGrid(arena);
  const rawStart = worldToCell(grid, start);
  const rawGoal = worldToCell(grid, goal);
  const s = findNearestWalkable(grid, rawStart.c, rawStart.r, allowFurniture);
  const g = findNearestWalkable(grid, rawGoal.c, rawGoal.r, allowFurniture);
  if (!s || !g) return [goal];
  const gPos = cellToWorld(grid, g.c, g.r);
  const rawGoalBlocked = g.c !== rawGoal.c || g.r !== rawGoal.r;
  const goalBehindWall =
    rawGoalBlocked &&
    (outsideArena(arena, goal, 0) || !hasClearSolidSegment(arena, gPos, goal));
  const finalGoal = goalBehindWall ? gPos : goal;
  if (s.c === g.c && s.r === g.r) return [finalGoal];

  const total = grid.cols * grid.rows;
  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const fScore = new Float32Array(total);
  fScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  const startIdx = s.r * grid.cols + s.c;
  const goalIdx = g.r * grid.cols + g.c;

  // Small binary heap for A* open set
  const heap: number[] = [];
  const pushHeap = (idx: number) => {
    heap.push(idx);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fScore[heap[p]] <= fScore[heap[i]]) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const popHeap = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const n = heap.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
        if (r < n && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  const octile = (c: number, r: number) => {
    const dx = Math.abs(c - g.c);
    const dy = Math.abs(r - g.r);
    return dx + dy + (SQRT2 - 2) * Math.min(dx, dy);
  };

  const cellWalkable = (c: number, r: number): boolean => {
    if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows) return false;
    const v = grid.cells[r * grid.cols + c];
    return v === 0 || (allowFurniture && v === 1);
  };

  gScore[startIdx] = 0;
  fScore[startIdx] = octile(s.c, s.r);
  pushHeap(startIdx);
  inOpen[startIdx] = 1;

  let reached = false;
  let bestIdx = startIdx;
  let bestH = octile(s.c, s.r);

  const maxStep = getMaxJumpStep(arena);

  while (heap.length > 0) {
    const cur = popHeap();
    if (closed[cur]) continue;
    closed[cur] = 1;

    if (cur === goalIdx) {
      reached = true;
      break;
    }

    const cc = cur % grid.cols;
    const cr = (cur - cc) / grid.cols;
    const curH = octile(cc, cr);
    if (curH < bestH) {
      bestH = curH;
      bestIdx = cur;
    }

    for (const [dc, dr, stepDist] of DIRS) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (!cellWalkable(nc, nr)) continue;

      // Prevent diagonal corner cutting through solid walls
      if (dc !== 0 && dr !== 0) {
        if (!cellWalkable(cc + dc, cr) || !cellWalkable(cc, cr + dr)) {
          continue;
        }
      }

      const nIdx = nr * grid.cols + nc;
      if (closed[nIdx]) continue;
      if (grid.surfaceHeight[nIdx] - grid.surfaceHeight[cur] > maxStep) {
        continue;
      }

      let cost = stepDist;
      const curType = grid.cells[cur];
      const nextType = grid.cells[nIdx];
      // Mild penalty for stepping onto furniture so floor paths are preferred unless furniture saves real distance
      if (nextType === 1) cost *= 1.45;
      if (curType !== nextType) cost += 0.55;

      // Penalize cells overlapping hazards (water balloons, pee puddles)
      if (avoidPoints.length > 0) {
        const wx = (nc + 0.5) * grid.cellSize;
        const wy = (nr + 0.5) * grid.cellSize;
        for (const haz of avoidPoints) {
          const d = Math.hypot(wx - haz.pos.x, wy - haz.pos.y);
          if (d < haz.radius) {
            cost += 8.0 * (1 - d / haz.radius) + 2.5;
          }
        }
      }

      const tentativeG = gScore[cur] + cost;
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + octile(nc, nr);
        pushHeap(nIdx);
        inOpen[nIdx] = 1;
      }
    }
  }

  const endIdx = reached ? goalIdx : bestIdx;
  if (endIdx === startIdx) return [goal];

  // Reconstruct cell path
  const rawPoints: Vec2[] = [];
  let trace = endIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tc = trace % grid.cols;
    const tr = (trace - tc) / grid.cols;
    rawPoints.push(cellToWorld(grid, tc, tr));
    trace = cameFrom[trace];
  }
  rawPoints.reverse();
  if (reached && rawPoints.length > 0) {
    rawPoints[rawPoints.length - 1] = finalGoal;
  }

  // Smooth path by skipping unnecessary intermediate floor waypoints
  if (rawPoints.length <= 2) return rawPoints;
  const smoothed: Vec2[] = [];
  let anchor = start;
  let i = 0;
  while (i < rawPoints.length) {
    let farthest = i;
    const maxLook = Math.min(rawPoints.length - 1, i + 6);
    for (let j = maxLook; j > i; j--) {
      const cand = rawPoints[j];
      // Do not smooth across elevation transitions or near hazards
      const aH = getJumpableSurfaceAt(arena, anchor, 2, 10);
      const cH = getJumpableSurfaceAt(arena, cand, 2, 10);
      if (Math.abs(aH - cH) > 4) continue;
      if (!hasClearWalkLine(arena, anchor, cand, aH === 0)) continue;
      let nearHazard = false;
      for (const haz of avoidPoints) {
        const midX = (anchor.x + cand.x) * 0.5;
        const midY = (anchor.y + cand.y) * 0.5;
        if (Math.hypot(midX - haz.pos.x, midY - haz.pos.y) < haz.radius) {
          nearHazard = true;
          break;
        }
      }
      if (!nearHazard) {
        farthest = j;
        break;
      }
    }
    smoothed.push(rawPoints[farthest]);
    anchor = rawPoints[farthest];
    i = farthest + 1;
  }

  return smoothed;
}

/**
 * Checks whether a cat moving along `dir` from `pos` is about to encounter a jumpable furniture
 * rim (when grounded on floor) or a low backrest/vault barrier (when on furniture).
 */
export function shouldJumpAlongDirection(
  arena: ArenaMap,
  pos: Vec2,
  z: number,
  dir: Vec2
): boolean {
  const mag = Math.hypot(dir.x, dir.y);
  if (mag < 0.01) return false;
  const nx = dir.x / mag;
  const ny = dir.y / mag;
  const maxStep = getMaxJumpStep(arena);

  if (z < 6) {
    // Grounded on floor: require being right up close to the furniture rim (matches engine's 62px floor reach)
    for (const d of [36, 48, 60]) {
      const probe = { x: pos.x + nx * d, y: pos.y + ny * d };
      // Don't jump into an unvaultable solid wall
      const hardBlocked = arena.obstacles.some(
        (obs) =>
          !obs.jumpable &&
          obs.vaultHeight === undefined &&
          circleIntersectsRect(probe, 16, obs)
      );
      if (hardBlocked) return false;
      const canClimb = arena.obstacles.some(
        (obs) =>
          obs.jumpable &&
          !obs.trampolineOnly &&
          !obs.passUnder &&
          obs.surfaceHeight !== undefined &&
          obs.surfaceHeight > 10 &&
          obs.surfaceHeight - z <= maxStep &&
          circleIntersectsRect(probe, 6, obs)
      );
      if (canClimb) {
        return true;
      }
    }
    return false;
  }

  // On furniture: check if a vaultable armrest or higher stepped platform sits right ahead
  for (const d of [36, 52]) {
    const probe = { x: pos.x + nx * d, y: pos.y + ny * d };
    const hasVault = arena.obstacles.some(
      (obs) =>
        !obs.jumpable &&
        obs.vaultHeight !== undefined &&
        circleIntersectsRect(probe, 18, obs)
    );
    if (hasVault) return true;
    const canStepUp = arena.obstacles.some(
      (obs) =>
        obs.jumpable &&
        !obs.trampolineOnly &&
        !obs.passUnder &&
        obs.surfaceHeight !== undefined &&
        obs.surfaceHeight > z + 10 &&
        obs.surfaceHeight - z <= maxStep &&
        circleIntersectsRect(probe, 8, obs)
    );
    if (canStepUp) return true;
  }
  return false;
}

/** Clamps a point safely inside the arena's outer walls. */
export function clampToArena(arena: ArenaMap, pt: Vec2, margin = 56): Vec2 {
  return {
    x: Math.max(margin, Math.min(arena.width - margin, pt.x)),
    y: Math.max(margin, Math.min(arena.height - margin, pt.y)),
  };
}

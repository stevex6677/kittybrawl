/**
 * Small JSON diff used to mirror the live game state onto a phone.
 *
 * The big screen keeps a rounded copy of what the phones already know (`base`) and sends only what
 * changed. Lists of things with an `id` (cats, springs, boxes...) are matched by id and patched in
 * place, so an object on the phone stays the same object for as long as the thing exists.
 *
 * Patch shapes: a plain value or array replaces; `{ key: patch, $d: [removed keys] }` patches an
 * object; `{ $o: [ids in order], $p: { id: patch or new item } }` patches a list with ids;
 * `{ $i: { index: patch } }` patches a list without ids.
 */
export type Json = number | string | boolean | null | Json[] | { [key: string]: Json };
type Dict = { [key: string]: Json };
type Live = Record<string, unknown>;

/** Long input histories nobody draws. Sent once as empty lists. */
const EMPTY_KEYS = new Set(['moveTapTimestamps', 'brakeTapTimestamps']);
const INFINITE = 1e9;

function round(n: number): number {
  if (Number.isNaN(n)) return 0;
  if (n > INFINITE) return INFINITE;
  if (n < -INFINITE) return -INFINITE;
  const k = Math.abs(n) >= 50 ? 100 : 1000;
  return Math.round(n * k) / k || 0;
}

const isContainer = (v: unknown): v is object => typeof v === 'object' && v !== null;
const isMissing = (v: unknown): boolean => v === undefined || typeof v === 'function';
const hasId = (v: unknown): boolean => isContainer(v) && typeof (v as { id?: unknown }).id === 'number';
const allHaveIds = (list: readonly unknown[]): boolean => list.every(hasId);

/** Rounded deep copy that survives JSON. */
export function snapshot(v: unknown): Json {
  if (typeof v === 'number') return round(v);
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (!isContainer(v)) return null;
  if (Array.isArray(v)) return v.map(snapshot);
  const out: Dict = {};
  for (const key in v) {
    const child = (v as Live)[key];
    if (!isMissing(child)) out[key] = EMPTY_KEYS.has(key) ? [] : snapshot(child);
  }
  return out;
}

/** Updates `base` to match `live` and returns what changed (undefined = nothing). */
export function diffInto(base: Json, live: unknown): Json | undefined {
  return Array.isArray(live)
    ? diffList(base as Json[], live)
    : diffObject(base as Dict, live as Live);
}

/** Patch for one slot, or `undefined` when it is unchanged. `set` stores a replaced value in the base. */
function diffSlot(known: Json | undefined, live: unknown, set: (v: Json) => void): Json | undefined {
  if (isContainer(live)) {
    if (isContainer(known) && Array.isArray(known) === Array.isArray(live)) {
      if (!Array.isArray(live) || canPatch(known as Json[], live)) return diffInto(known, live);
    }
  } else if (known !== undefined && !isContainer(known)) {
    const next = snapshot(live);
    if (next === known) return undefined;
    set(next);
    return next;
  }
  const full = snapshot(live);
  set(full);
  return full;
}

function canPatch(known: Json[], live: unknown[]): boolean {
  if (allHaveIds(known) && allHaveIds(live)) return true;
  return known.length === live.length;
}

function diffObject(base: Dict, live: Live): Json | undefined {
  let patch: Dict | undefined;
  for (const key in live) {
    const value = live[key];
    if (isMissing(value) || EMPTY_KEYS.has(key)) continue;
    const change = diffSlot(base[key], value, (v) => (base[key] = v));
    if (change !== undefined) (patch ??= {})[key] = change;
  }
  for (const key in base) {
    if (!isMissing(live[key])) continue;
    delete base[key];
    patch ??= {};
    ((patch.$d ??= []) as Json[]).push(key);
  }
  return patch;
}

function diffList(base: Json[], live: unknown[]): Json | undefined {
  if (!allHaveIds(base) || !allHaveIds(live)) {
    let changed: Dict | undefined;
    for (let i = 0; i < live.length; i++) {
      const change = diffSlot(base[i], live[i], (v) => (base[i] = v));
      if (change !== undefined) (changed ??= {})[i] = change;
    }
    return changed && { $i: changed };
  }

  const items = live as { id: number }[];
  const sameOrder =
    base.length === items.length && items.every((item, i) => (base[i] as Dict).id === item.id);
  const known = new Map(base.map((item) => [(item as Dict).id as number, item]));
  let changed: Dict | undefined;
  const next = items.map((item) => {
    const old = known.get(item.id);
    if (old === undefined) {
      const full = snapshot(item);
      (changed ??= {})[item.id] = full;
      return full;
    }
    const change = diffInto(old, item);
    if (change !== undefined) (changed ??= {})[item.id] = change;
    return old;
  });
  if (sameOrder) return changed && { $p: changed };
  base.length = 0;
  base.push(...next);
  return { $o: items.map((item) => item.id), ...(changed ? { $p: changed } : {}) };
}

/** Applies a patch made by `diffInto`. `target` is changed in place. */
export function applyPatch(target: Json, patch: Json): void {
  if (Array.isArray(target)) applyToList(target, patch as Dict);
  else applyToObject(target as Dict, patch as Dict);
}

function applySlot(holder: Dict | Json[], key: string | number, patch: Json): void {
  const slots = holder as Dict;
  const old = slots[key];
  if (isContainer(old) && isContainer(patch) && !Array.isArray(patch)) applyPatch(old as Json, patch);
  else slots[key] = patch;
}

function applyToObject(target: Dict, patch: Dict): void {
  for (const key in patch) {
    if (key === '$d') for (const gone of patch.$d as string[]) delete target[gone];
    else applySlot(target, key, patch[key]);
  }
}

function applyToList(target: Json[], patch: Dict): void {
  if (patch.$i) {
    const changed = patch.$i as Dict;
    for (const i in changed) applySlot(target, Number(i), changed[i]);
    return;
  }
  const byId = new Map(target.map((item) => [(item as Dict).id as number, item]));
  const changed = (patch.$p ?? {}) as Dict;
  for (const key in changed) {
    const old = byId.get(Number(key));
    if (old === undefined) byId.set(Number(key), changed[key]);
    else applyPatch(old, changed[key]);
  }
  if (patch.$o) {
    const next = (patch.$o as number[]).map((id) => byId.get(id)!);
    target.length = 0;
    target.push(...next);
  }
}

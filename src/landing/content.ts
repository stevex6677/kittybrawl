import type { CatBreed } from '../types';

/**
 * YouTube video ID of the trailer: the part after `watch?v=` or `youtu.be/`.
 * While this is empty, the TV on the landing page shows "Trailer coming soon".
 */
export const TRAILER_YOUTUBE_ID = 'kNO__d5Tcfc';

export interface TournamentArchive {
  id: string;
  name: string;
  nameZh: string;
  /** Permanent URL of the frozen Cloudflare Pages snapshot for this season (e.g. `https://s1.kittybrawl.pages.dev/play?replay=1`). */
  url: string;
  note?: string;
  noteZh?: string;
}

/**
 * Frozen per-season replay libraries hosted on pinned Cloudflare Pages branches + R2.
 * Each entry points to an immutable snapshot of the exact game engine from that season
 * so future updates on `main` never break historical replays.
 */
export const TOURNAMENT_ARCHIVES: readonly TournamentArchive[] = [
  // Add each finished season after running `npm run tournament:publish` + `npm run tournament:deploy-snapshot`:
  // {
  //   id: 's1',
  //   name: 'Season 1 Replays',
  //   nameZh: '第一届锦标赛回放（S1）',
  //   url: 'https://s1.kittybrawl.pages.dev/play?replay=1',
  //   note: 'Frozen engine snapshot · Full qualifiers & playoffs',
  //   noteZh: '比赛原版引擎快照 · 完整资格赛与淘汰赛回放',
  // },
];

export interface RosterCat {
  id: CatBreed;
  name: string;
  archetypeZh: string;
  /** What the signature skill does, in one sentence. */
  skill: string;
  skillZh: string;
}

/** Shelf order, left to right. English archetypes and skill names come from the game's own data. */
export const ROSTER: readonly RosterCat[] = [
  { id: 'momo', name: 'Momo', archetypeZh: '灵巧型', skill: 'Rides a robot vacuum straight through everyone.', skillZh: '骑着扫地机器人横冲直撞。' },
  { id: 'hana', name: 'Hana', archetypeZh: '狙击手', skill: 'Rivals can’t help chasing the little red dot.', skillZh: '对手会忍不住去追那个小红点。' },
  { id: 'didi', name: 'Didi', archetypeZh: '速度型', skill: 'Sets up a heater that restores the team’s health and energy.', skillZh: '架起小太阳，给队友回血、回体力。' },
  { id: 'milky', name: 'Milky', archetypeZh: '全能型', skill: 'Rains hairballs across the whole room.', skillZh: '满屋子下毛球雨。' },
  { id: 'coco', name: 'Coco', archetypeZh: '毛绒坦克', skill: 'Pounces on a rival, kicks like mad, then launches them.', skillZh: '扑倒对手一顿猛蹬，再一脚踹飞。' },
  { id: 'maodie', name: 'Maodie', archetypeZh: '猛攻型', skill: 'A hiss so fierce it reverses the enemy’s controls.', skillZh: '一声哈气，吓得对手方向全反。' },
  { id: 'pico', name: 'Pico', archetypeZh: '耐力型', skill: 'A battle yowl that gives the whole team the zoomies.', skillZh: '一嗓子吼得全队一起疯跑。' },
  { id: 'maki', name: 'Maki', archetypeZh: '斗士', skill: 'Every hit taken leaves a puddle nobody wants to step in.', skillZh: '每挨一下打，就留下一滩谁都不想踩的水。' },
  { id: 'yolo', name: 'Yolo', archetypeZh: '刺客', skill: 'Splits into three identical cats. The fakes explode.', skillZh: '一只变三只，假的会爆炸。' },
  { id: 'mocha', name: 'Mocha', archetypeZh: '重量级', skill: 'Grows giant and slams the floor with a cardboard scratcher.', skillZh: '变成巨猫，抡起猫抓板砸地。' },
];

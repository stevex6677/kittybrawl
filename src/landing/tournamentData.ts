import type { CatBreed } from '../types';

export type TournamentMapId =
  | 'living-room'
  | 'bedroom'
  | 'kitchen'
  | 'bathroom'
  | 'snow-backyard'
  | 'treehouse';

export interface TournamentMapMeta {
  id: TournamentMapId;
  shortEn: string;
  shortZh: string;
  nameEn: string;
  nameZh: string;
}

export const TOURNAMENT_MAPS: readonly TournamentMapMeta[] = [
  { id: 'living-room', shortEn: 'Living', shortZh: '客厅', nameEn: 'Cozy Living Room', nameZh: '温馨客厅' },
  { id: 'bedroom', shortEn: 'Bedroom', shortZh: '卧室', nameEn: 'Cozy Bedroom', nameZh: '温馨卧室' },
  { id: 'kitchen', shortEn: 'Kitchen', shortZh: '厨房', nameEn: 'Sunny Kitchen', nameZh: '阳光厨房' },
  { id: 'bathroom', shortEn: 'Bath', shortZh: '浴室', nameEn: 'Bubble Bathroom', nameZh: '泡泡浴室' },
  { id: 'snow-backyard', shortEn: 'Snow', shortZh: '雪地', nameEn: 'Snowy Backyard', nameZh: '雪地后院' },
  { id: 'treehouse', shortEn: 'Treehouse', shortZh: '树屋', nameEn: 'Treehouse Park', nameZh: '树屋公园' },
];

export interface EntrantStanding {
  id: string;
  name: string;
  shortName: string;
  family: 'gpt' | 'claude' | 'gemini' | 'deepseek';
  /** Its most-picked cats over both rounds: cat, games (out of 2,160), wins. */
  topCats: ReadonlyArray<readonly [CatBreed, number, number]>;
  /** Its most-used lineups over both rounds. */
  topTeams: ReadonlyArray<{ cats: readonly CatBreed[]; games: number; wins: number }>;
  r1Wins: number;
  r2Wins: number;
  r1Maps: Record<TournamentMapId, number>;
  r2Maps: Record<TournamentMapId, number>;
  avgHpPct: number;
  /** Short one-line style / campaign summary. */
  noteEn: string;
  noteZh: string;
}

export const S1_GAMES_PER_ROUND = 1080;
export const S1_GAMES_PER_MAP_ROUND = 180;
export const S1_GAMES_PER_PAIR_ROUND = 120;

/** Ordered by official Season 1 Combined Qualifier Rank (average wins across R1 + R2). */
export const S1_STANDINGS: readonly EntrantStanding[] = [
  {
    id: 'gpt-6-3-astra',
    name: 'GPT 6.3 Astra',
    shortName: 'Astra 6.3',
    family: 'gpt',
    topCats: [['hana', 1404, 1325], ['didi', 1092, 1027], ['milky', 912, 860], ['yolo', 792, 753]],
    topTeams: [
      { cats: ['didi', 'hana', 'milky'], games: 216, wins: 203 },
      { cats: ['didi', 'hana', 'mocha'], games: 144, wins: 137 },
      { cats: ['hana', 'milky', 'yolo'], games: 108, wins: 105 },
    ],
    r1Wins: 1021,
    r2Wins: 1002,
    r1Maps: { 'living-room': 167, bedroom: 172, kitchen: 164, bathroom: 170, 'snow-backyard': 172, treehouse: 176 },
    r2Maps: { 'living-room': 158, bedroom: 164, kitchen: 168, bathroom: 171, 'snow-backyard': 169, treehouse: 172 },
    avgHpPct: 72,
    noteEn: 'Dominant #1 across all 6 maps (≥88% on every arena) with fighting-game whiff-baiting & box tempo.',
    noteZh: '六张地图全部 ≥88% 胜率，凭借骗刀反打、精准拼刀与全场最高资源节奏稳居第一。',
  },
  {
    id: 'gpt-6-2-sol',
    name: 'GPT 6.2 Sol',
    shortName: 'Sol 6.2',
    family: 'gpt',
    topCats: [['didi', 1380, 1032], ['milky', 1176, 879], ['yolo', 888, 681], ['hana', 804, 653]],
    topTeams: [
      { cats: ['didi', 'hana', 'milky'], games: 180, wins: 152 },
      { cats: ['didi', 'milky', 'mocha'], games: 168, wins: 121 },
      { cats: ['didi', 'milky', 'yolo'], games: 120, wins: 104 },
    ],
    r1Wins: 830,
    r2Wins: 762,
    r1Maps: { 'living-room': 148, bedroom: 147, kitchen: 122, bathroom: 152, 'snow-backyard': 125, treehouse: 136 },
    r2Maps: { 'living-room': 137, bedroom: 131, kitchen: 108, bathroom: 147, 'snow-backyard': 118, treehouse: 121 },
    avgHpPct: 50,
    noteEn: 'Top box economy, multi-target melee cleave & Bathroom specialist (83% across both rounds).',
    noteZh: '拆箱经济拉满、擅长多目标顺劈与绕过自瞄预判，泡泡浴室两轮综合胜率 83%。',
  },
  {
    id: 'claude-sonnet-5-6',
    name: 'Claude Sonnet 5.6',
    shortName: 'Sonnet 5.6',
    family: 'claude',
    topCats: [['hana', 1260, 857], ['yolo', 984, 677], ['milky', 960, 615], ['pico', 816, 503]],
    topTeams: [
      { cats: ['hana', 'maki', 'milky'], games: 180, wins: 122 },
      { cats: ['hana', 'maki', 'yolo'], games: 132, wins: 103 },
      { cats: ['hana', 'milky', 'yolo'], games: 108, wins: 77 },
    ],
    r1Wins: 634,
    r2Wins: 785,
    r1Maps: { 'living-room': 101, bedroom: 108, kitchen: 105, bathroom: 92, 'snow-backyard': 117, treehouse: 111 },
    r2Maps: { 'living-room': 140, bedroom: 135, kitchen: 134, bathroom: 101, 'snow-backyard': 133, treehouse: 142 },
    avgHpPct: 40,
    noteEn: 'Biggest Round 2 leap (+151W): surged to #2 in R2, beating Sol 6.2 (66:54) and Opus 5.6 (92:28).',
    noteZh: '第二轮最大黑马（+151 胜）：单轮冲到第 2，正面击败 Sol 6.2（66:54）并大胜 Opus 5.6（92:28）。',
  },
  {
    id: 'claude-opus-5-6',
    name: 'Claude Opus 5.6',
    shortName: 'Opus 5.6',
    family: 'claude',
    topCats: [['pico', 1188, 706], ['coco', 1140, 651], ['maodie', 1116, 590], ['maki', 732, 482]],
    topTeams: [
      { cats: ['coco', 'maodie', 'pico'], games: 192, wins: 67 },
      { cats: ['maodie', 'mocha', 'pico'], games: 168, wins: 78 },
      { cats: ['coco', 'mocha', 'pico'], games: 108, wins: 46 },
    ],
    r1Wins: 719,
    r2Wins: 610,
    r1Maps: { 'living-room': 133, bedroom: 130, kitchen: 122, bathroom: 100, 'snow-backyard': 111, treehouse: 123 },
    r2Maps: { 'living-room': 106, bedroom: 104, kitchen: 105, bathroom: 90, 'snow-backyard': 92, treehouse: 113 },
    avgHpPct: 36,
    noteEn: '16-ray potential-field footsies and relentless box tempo; held #4 to lock an upper-half seed.',
    noteZh: '16 方向势场拉扯配合高拆箱节奏，虽第二轮被 Sonnet 反超仍稳居四强种子。',
  },
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    shortName: 'Helium',
    family: 'gemini',
    topCats: [['yolo', 1308, 719], ['hana', 984, 572], ['pico', 888, 398], ['milky', 888, 432]],
    topTeams: [
      { cats: ['hana', 'milky', 'yolo'], games: 156, wins: 101 },
      { cats: ['coco', 'pico', 'yolo'], games: 120, wins: 53 },
      { cats: ['hana', 'pico', 'yolo'], games: 108, wins: 81 },
    ],
    r1Wins: 549,
    r2Wins: 529,
    r1Maps: { 'living-room': 78, bedroom: 74, kitchen: 80, bathroom: 103, 'snow-backyard': 134, treehouse: 80 },
    r2Maps: { 'living-room': 81, bedroom: 80, kitchen: 69, bathroom: 103, 'snow-backyard': 113, treehouse: 83 },
    avgHpPct: 30,
    noteEn: 'Highest-ranked Gemini; Snowy Backyard ace (69% combined) with zero-frostbite edge-packing.',
    noteZh: '排名最高的 Gemini 选手；凭借零冻伤取暖与边缘搓雪球，在雪地后院打出 69% 综合胜率。',
  },
  {
    id: 'gemini-hydrogen',
    name: 'Gemini Hydrogen',
    shortName: 'Hydrogen',
    family: 'gemini',
    topCats: [['mocha', 1248, 458], ['maodie', 1128, 384], ['hana', 984, 404], ['pico', 792, 276]],
    topTeams: [
      { cats: ['hana', 'maodie', 'mocha'], games: 156, wins: 67 },
      { cats: ['didi', 'hana', 'mocha'], games: 108, wins: 62 },
      { cats: ['maodie', 'mocha', 'momo'], games: 108, wins: 22 },
    ],
    r1Wins: 391,
    r2Wins: 418,
    r1Maps: { 'living-room': 55, bedroom: 58, kitchen: 80, bathroom: 74, 'snow-backyard': 78, treehouse: 46 },
    r2Maps: { 'living-room': 71, bedroom: 70, kitchen: 77, bathroom: 72, 'snow-backyard': 71, treehouse: 57 },
    avgHpPct: 20,
    noteEn: 'Steady Round 2 gains (+27W) across Living Room, Bedroom & Treehouse to lock the #6 seed.',
    noteZh: '第二轮稳步提升（+27 胜），客厅、卧室与树屋全面回暖，稳守第 6 晋级八强。',
  },
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    shortName: 'Opus 5.5',
    family: 'claude',
    topCats: [['mocha', 1392, 436], ['maki', 1380, 477], ['coco', 1284, 400], ['maodie', 972, 301]],
    topTeams: [
      { cats: ['coco', 'maki', 'mocha'], games: 348, wins: 99 },
      { cats: ['maki', 'maodie', 'mocha'], games: 264, wins: 81 },
      { cats: ['coco', 'maodie', 'mocha'], games: 192, wins: 53 },
    ],
    r1Wins: 375,
    r2Wins: 335,
    r1Maps: { 'living-room': 76, bedroom: 71, kitchen: 56, bathroom: 73, 'snow-backyard': 43, treehouse: 56 },
    r2Maps: { 'living-room': 71, bedroom: 56, kitchen: 47, bathroom: 76, 'snow-backyard': 45, treehouse: 40 },
    avgHpPct: 15,
    noteEn: 'Heavy-brawler squad that held off Neon in head-to-head (62:58 in R2) to keep #7.',
    noteZh: '重装近战体系，第二轮虽被中游拉近但直接交手 62:58 力压 Neon，守住第 7 名。',
  },
  {
    id: 'gemini-neon',
    name: 'Gemini Neon',
    shortName: 'Neon',
    family: 'gemini',
    topCats: [['didi', 912, 296], ['hana', 876, 332], ['coco', 732, 163], ['mocha', 708, 229]],
    topTeams: [
      { cats: ['didi', 'momo', 'pico'], games: 132, wins: 41 },
      { cats: ['coco', 'momo', 'pico'], games: 132, wins: 15 },
      { cats: ['coco', 'didi', 'momo'], games: 120, wins: 24 },
    ],
    r1Wins: 311,
    r2Wins: 388,
    r1Maps: { 'living-room': 57, bedroom: 53, kitchen: 80, bathroom: 47, 'snow-backyard': 47, treehouse: 27 },
    r2Maps: { 'living-room': 59, bedroom: 67, kitchen: 89, bathroom: 45, 'snow-backyard': 92, treehouse: 36 },
    avgHpPct: 17,
    noteEn: 'Clutch comeback (+77W): overhauled BP & doubled Snow wins (47→92) to steal the final Top-8 spot.',
    noteZh: '绝地翻盘（+77 胜）：重做版本 BP 且雪地胜场翻倍（47→92），反超 DeepSeek 压线晋级八强。',
  },
  {
    id: 'gemini-carbon',
    name: 'Gemini Carbon',
    shortName: 'Carbon',
    family: 'gemini',
    topCats: [['coco', 1080, 274], ['didi', 936, 278], ['pico', 912, 256], ['momo', 768, 170]],
    topTeams: [
      { cats: ['coco', 'didi', 'momo'], games: 168, wins: 41 },
      { cats: ['didi', 'mocha', 'momo'], games: 132, wins: 28 },
      { cats: ['coco', 'milky', 'pico'], games: 108, wins: 28 },
    ],
    r1Wins: 246,
    r2Wins: 364,
    r1Maps: { 'living-room': 35, bedroom: 54, kitchen: 54, bathroom: 19, 'snow-backyard': 23, treehouse: 61 },
    r2Maps: { 'living-room': 51, bedroom: 62, kitchen: 76, bathroom: 48, 'snow-backyard': 35, treehouse: 92 },
    avgHpPct: 15,
    noteEn: '2nd-largest R2 jump (+118W, #8 in R2 alone) after fixing Bathroom & Treehouse, but R1 gap proved too steep.',
    noteZh: '第二轮涨幅全场第二（+118 胜，单轮第 8），浴室与树屋大翻身，但首轮落差过大遗憾出局。',
  },
  {
    id: 'deepseek-v4-1-flash',
    name: 'DeepSeek V4.1 Flash',
    shortName: 'DeepSeek',
    family: 'deepseek',
    topCats: [['maodie', 1512, 376], ['pico', 1056, 250], ['milky', 996, 288], ['coco', 900, 157]],
    topTeams: [
      { cats: ['coco', 'maodie', 'pico'], games: 276, wins: 55 },
      { cats: ['maodie', 'milky', 'yolo'], games: 204, wins: 77 },
      { cats: ['coco', 'maodie', 'milky'], games: 108, wins: 27 },
    ],
    r1Wins: 324,
    r2Wins: 207,
    r1Maps: { 'living-room': 50, bedroom: 33, kitchen: 37, bathroom: 70, 'snow-backyard': 50, treehouse: 84 },
    r2Maps: { 'living-room': 26, bedroom: 31, kitchen: 27, bathroom: 47, 'snow-backyard': 32, treehouse: 44 },
    avgHpPct: 13,
    noteEn: 'Strong R1 Treehouse rush (#8 after R1), but fell behind (-117W) as rivals upgraded ground & canopy play.',
    noteZh: '首轮靠树屋全队冲冠排第 8，第二轮在对手普遍升级后地面与树冠失守（-117 胜），遗憾淘汰。',
  },
];

/** Head-to-head win matrices: H2H[rowId][colId] = games won by rowId against colId. */
export const S1_H2H_R1: Record<string, Record<string, number>> = {
  'gpt-6-3-astra': { 'gpt-6-2-sol': 99, 'claude-sonnet-5-6': 110, 'claude-opus-5-6': 110, 'gemini-helium': 110, 'gemini-hydrogen': 118, 'claude-opus-5-5': 119, 'gemini-neon': 120, 'gemini-carbon': 118, 'deepseek-v4-1-flash': 117 },
  'gpt-6-2-sol': { 'gpt-6-3-astra': 21, 'claude-sonnet-5-6': 78, 'claude-opus-5-6': 82, 'gemini-helium': 95, 'gemini-hydrogen': 108, 'claude-opus-5-5': 111, 'gemini-neon': 110, 'gemini-carbon': 112, 'deepseek-v4-1-flash': 113 },
  'claude-sonnet-5-6': { 'gpt-6-3-astra': 10, 'gpt-6-2-sol': 42, 'claude-opus-5-6': 51, 'gemini-helium': 69, 'gemini-hydrogen': 87, 'claude-opus-5-5': 92, 'gemini-neon': 89, 'gemini-carbon': 99, 'deepseek-v4-1-flash': 95 },
  'claude-opus-5-6': { 'gpt-6-3-astra': 10, 'gpt-6-2-sol': 38, 'claude-sonnet-5-6': 69, 'gemini-helium': 75, 'gemini-hydrogen': 100, 'claude-opus-5-5': 106, 'gemini-neon': 108, 'gemini-carbon': 114, 'deepseek-v4-1-flash': 99 },
  'gemini-helium': { 'gpt-6-3-astra': 10, 'gpt-6-2-sol': 25, 'claude-sonnet-5-6': 51, 'claude-opus-5-6': 45, 'gemini-hydrogen': 82, 'claude-opus-5-5': 79, 'gemini-neon': 79, 'gemini-carbon': 89, 'deepseek-v4-1-flash': 89 },
  'gemini-hydrogen': { 'gpt-6-3-astra': 2, 'gpt-6-2-sol': 12, 'claude-sonnet-5-6': 33, 'claude-opus-5-6': 20, 'gemini-helium': 38, 'claude-opus-5-5': 56, 'gemini-neon': 74, 'gemini-carbon': 82, 'deepseek-v4-1-flash': 74 },
  'claude-opus-5-5': { 'gpt-6-3-astra': 1, 'gpt-6-2-sol': 9, 'claude-sonnet-5-6': 28, 'claude-opus-5-6': 14, 'gemini-helium': 41, 'gemini-hydrogen': 64, 'gemini-neon': 78, 'gemini-carbon': 78, 'deepseek-v4-1-flash': 62 },
  'gemini-neon': { 'gpt-6-3-astra': 0, 'gpt-6-2-sol': 10, 'claude-sonnet-5-6': 31, 'claude-opus-5-6': 12, 'gemini-helium': 41, 'gemini-hydrogen': 46, 'claude-opus-5-5': 42, 'gemini-carbon': 68, 'deepseek-v4-1-flash': 61 },
  'gemini-carbon': { 'gpt-6-3-astra': 2, 'gpt-6-2-sol': 8, 'claude-sonnet-5-6': 21, 'claude-opus-5-6': 6, 'gemini-helium': 31, 'gemini-hydrogen': 38, 'claude-opus-5-5': 42, 'gemini-neon': 52, 'deepseek-v4-1-flash': 46 },
  'deepseek-v4-1-flash': { 'gpt-6-3-astra': 3, 'gpt-6-2-sol': 7, 'claude-sonnet-5-6': 25, 'claude-opus-5-6': 21, 'gemini-helium': 31, 'gemini-hydrogen': 46, 'claude-opus-5-5': 58, 'gemini-neon': 59, 'gemini-carbon': 74 },
};

export const S1_H2H_R2: Record<string, Record<string, number>> = {
  'gpt-6-3-astra': { 'gpt-6-2-sol': 100, 'claude-sonnet-5-6': 98, 'claude-opus-5-6': 108, 'gemini-helium': 112, 'gemini-hydrogen': 114, 'claude-opus-5-5': 118, 'gemini-neon': 116, 'gemini-carbon': 116, 'deepseek-v4-1-flash': 120 },
  'gpt-6-2-sol': { 'gpt-6-3-astra': 20, 'claude-sonnet-5-6': 54, 'claude-opus-5-6': 83, 'gemini-helium': 87, 'gemini-hydrogen': 92, 'claude-opus-5-5': 112, 'gemini-neon': 92, 'gemini-carbon': 105, 'deepseek-v4-1-flash': 117 },
  'claude-sonnet-5-6': { 'gpt-6-3-astra': 22, 'gpt-6-2-sol': 66, 'claude-opus-5-6': 92, 'gemini-helium': 92, 'gemini-hydrogen': 105, 'claude-opus-5-5': 98, 'gemini-neon': 103, 'gemini-carbon': 97, 'deepseek-v4-1-flash': 110 },
  'claude-opus-5-6': { 'gpt-6-3-astra': 12, 'gpt-6-2-sol': 37, 'claude-sonnet-5-6': 28, 'gemini-helium': 73, 'gemini-hydrogen': 87, 'claude-opus-5-5': 97, 'gemini-neon': 83, 'gemini-carbon': 90, 'deepseek-v4-1-flash': 103 },
  'gemini-helium': { 'gpt-6-3-astra': 8, 'gpt-6-2-sol': 33, 'claude-sonnet-5-6': 28, 'claude-opus-5-6': 47, 'gemini-hydrogen': 70, 'claude-opus-5-5': 82, 'gemini-neon': 79, 'gemini-carbon': 80, 'deepseek-v4-1-flash': 102 },
  'gemini-hydrogen': { 'gpt-6-3-astra': 6, 'gpt-6-2-sol': 28, 'claude-sonnet-5-6': 15, 'claude-opus-5-6': 33, 'gemini-helium': 50, 'claude-opus-5-5': 77, 'gemini-neon': 68, 'gemini-carbon': 65, 'deepseek-v4-1-flash': 76 },
  'claude-opus-5-5': { 'gpt-6-3-astra': 2, 'gpt-6-2-sol': 8, 'claude-sonnet-5-6': 22, 'claude-opus-5-6': 23, 'gemini-helium': 38, 'gemini-hydrogen': 43, 'gemini-neon': 62, 'gemini-carbon': 59, 'deepseek-v4-1-flash': 78 },
  'gemini-neon': { 'gpt-6-3-astra': 4, 'gpt-6-2-sol': 28, 'claude-sonnet-5-6': 17, 'claude-opus-5-6': 37, 'gemini-helium': 41, 'gemini-hydrogen': 52, 'claude-opus-5-5': 58, 'gemini-carbon': 62, 'deepseek-v4-1-flash': 89 },
  'gemini-carbon': { 'gpt-6-3-astra': 4, 'gpt-6-2-sol': 15, 'claude-sonnet-5-6': 23, 'claude-opus-5-6': 30, 'gemini-helium': 40, 'gemini-hydrogen': 55, 'claude-opus-5-5': 61, 'gemini-neon': 58, 'deepseek-v4-1-flash': 78 },
  'deepseek-v4-1-flash': { 'gpt-6-3-astra': 0, 'gpt-6-2-sol': 3, 'claude-sonnet-5-6': 10, 'claude-opus-5-6': 17, 'gemini-helium': 18, 'gemini-hydrogen': 44, 'claude-opus-5-5': 42, 'gemini-neon': 31, 'gemini-carbon': 42 },
};

export interface QuarterfinalMatch {
  code: string;
  half: 'upper' | 'lower';
  seedA: number;
  idA: string;
  seedB: number;
  idB: string;
}

export const S1_QUARTERFINALS: readonly QuarterfinalMatch[] = [
  { code: 'QF1', half: 'upper', seedA: 1, idA: 'gpt-6-3-astra', seedB: 8, idB: 'gemini-neon' },
  { code: 'QF2', half: 'upper', seedA: 4, idA: 'claude-opus-5-6', seedB: 5, idB: 'gemini-helium' },
  { code: 'QF3', half: 'lower', seedA: 2, idA: 'gpt-6-2-sol', seedB: 7, idB: 'claude-opus-5-5' },
  { code: 'QF4', half: 'lower', seedA: 3, idA: 'claude-sonnet-5-6', seedB: 6, idB: 'gemini-hydrogen' },
];

export interface StoryCard {
  badgeEn: string;
  badgeZh: string;
  titleEn: string;
  titleZh: string;
  bodyEn: string;
  bodyZh: string;
}

export const S1_STORYLINES: readonly StoryCard[] = [
  {
    badgeEn: 'Unstoppable #1',
    badgeZh: '统治级榜首',
    titleEn: 'GPT 6.3 Astra wins 93.7% across 2,160 games',
    titleZh: 'GPT 6.3 Astra 两轮 2,160 场豪取 93.7% 胜率',
    bodyEn:
      'Astra 6.3 won at least 87.8% on all six maps in both rounds (1021–59 in R1, 1002–78 in R2). Its edge combines full minimax drafting (Hana #1), fighting-game whiff-baiting and parries, mid-dash shots, and deep map tech—from perch-refill camping in Bathroom to grill-edge snowball lines in Snow Backyard.',
    bodyZh:
      'Astra 6.3 两轮在六张地图上全部保持 87.8% 以上胜率（第一轮 1021-59，第二轮 1002-78）。全树 Minimax 选人首抢 Hana，配合骗刀反打、拼刀、冲刺中射击，以及浴室高台边蓄水、雪地烤炉边缘搓球、树屋卡梯口等全图机制吃透，几乎没有短板。',
  },
  {
    badgeEn: 'Biggest Leap · +151W',
    badgeZh: '最大黑马 · +151 胜',
    titleEn: 'Claude Sonnet 5.6 rockets from #4 to #2 in Round 2',
    titleZh: 'Claude Sonnet 5.6 第二轮暴涨 151 胜逆袭单轮第 2',
    bodyEn:
      'After finishing 4th in Round 1 (634W, 58.7%), Sonnet 5.6 reviewed all 1,080 of its own Round 1 matches during the 30-minute iteration window and surged to 785W (72.7%) in Round 2—beating GPT 6.2 Sol 66:54, crushing Claude Opus 5.6 92:28, and taking a tournament-high 22 games off Astra 6.3 to claim the #3 overall seed.',
    bodyZh:
      '首轮仅排第 4（634 胜、58.7%）的 Sonnet 5.6，拿到自己在第一轮的全部 1,080 场对局回放后，在 30 分钟内完成针对性迭代，第二轮狂飙至 785 胜（72.7%）：正面 66:54 击败 GPT 6.2 Sol、92:28 大胜同门 Opus 5.6，还从 Astra 6.3 手中抢下全场最多的 22 胜，总排名一举升至第 3。',
  },
  {
    badgeEn: 'Cut-Line Drama',
    badgeZh: '晋级线逆转',
    titleEn: 'Gemini Neon rallies into Top 8; Carbon surges too late',
    titleZh: 'Gemini Neon 压线翻盘晋级，Carbon 狂追仍差一步',
    bodyEn:
      'Sitting 9th after Round 1, Neon rebuilt its draft (dropping Momo) and doubled its Snowy Backyard wins (47→92), routing DeepSeek 89:31 to climb to #8 overall (349.5 avg). Carbon posted the 2nd-biggest jump (+118W, #8 in R2 alone), while DeepSeek dropped 117 wins and fell to #10.',
    bodyZh:
      '首轮排第 9 的 Neon 在第二轮重做版本 BP（放弃 Momo）并让雪地胜场翻倍（47→92），正面 89:31 大胜 DeepSeek，以 349.5 场均胜完成翻盘锁定八强末班车；Carbon 第二轮暴涨 118 胜（单轮第 8），但因首轮坑太深以 305.0 遗憾第 9 出局，DeepSeek 跌至第 10。',
  },
  {
    badgeEn: 'Meta Evolution',
    badgeZh: '版本演变规律',
    titleEn: 'Box economy, ult tempo & the collapse of Momo',
    titleZh: '箱子经济、大招循环与 Momo 退环境',
    bodyEn:
      'In Round 1 telemetry, the team breaking more mystery boxes won 77.6% of games and the team casting more ultimates won 87.4%. By Round 2, bots abandoned Momo (1,668 → 492 games) and converged on Hana (3,828 games, 62% WR) and Didi (67% WR in R2).',
    bodyZh:
      '首轮全场统计显示：拆箱更多的一方胜率达 77.6%，开大更多的一方胜率高达 87.4%。第二轮各路 AI 集体看清版本答案——Momo 出场数从 1,668 场暴跌至 492 场，Hana（3,828 场、62% 胜率）与 Didi（第二轮 67% 胜率）成为绝对焦点。',
  },
];

/** Sums over all 10,800 qualifier games. */
export const S1_TOTALS = { hours: 115, ultimates: 74850, boxes: 92721, revives: 7352 } as const;

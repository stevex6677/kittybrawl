/**
 * Visual themes for each arena map. Purely cosmetic: gameplay never reads these.
 */

export type BackdropStyle = 'bamboo' | 'shoji' | 'night' | 'snowpeaks' | 'volcano' | 'sea';
export type FloorStyle = 'flagstone' | 'dojo' | 'temple' | 'snow' | 'basalt' | 'dock';
export type WallStyle = 'plaster' | 'timber' | 'stone' | 'palisade' | 'iron';
export type PillarStyle = 'stone' | 'lacquer' | 'rune' | 'ice' | 'brazier' | 'post';
export type AmbientStyle = 'leaves' | 'dust' | 'petals' | 'snow' | 'embers';

export interface ArenaTheme {
  backdrop: BackdropStyle;
  skyTop: string;
  skyBottom: string;

  floorStyle: FloorStyle;
  floorBase: string;
  floorAlt: string;
  floorGrout: string;
  floorAccent: string;
  floorDetail: string;

  wallStyle: WallStyle;
  wallTop: string;
  wallTopDark: string;
  wallFront: string;
  wallFrontDark: string;
  wallTrim: string;

  pillarStyle: PillarStyle;
  pillarTop: string;
  pillarFront: string;
  pillarFrontDark: string;
  pillarBand: string;
  flameColor: string;
  /** "r,g,b" triple used to build rgba() glow gradients */
  flameGlowRgb: string;

  crateTop: string;
  crateFront: string;
  crateDark: string;
  crateMetal: string;

  castShadow: string;
  ambient: AmbientStyle;
  ambientColors: string[];
  /** "r,g,b" triple for the global key light tint */
  sunRgb: string;
  sunStrength: number;
  vignette: number;
  smokeRgb: string;
  night: boolean;
  /** Pile snow on top of every solid object */
  snowCap?: boolean;
  /** Dusty diagonal light shafts across the arena */
  lightShafts?: boolean;
}

const COURTYARD: ArenaTheme = {
  backdrop: 'bamboo',
  skyTop: '#14261b',
  skyBottom: '#203c29',

  floorStyle: 'flagstone',
  floorBase: '#d9cdb1',
  floorAlt: '#c8b994',
  floorGrout: '#9d8f70',
  floorAccent: '#7d9b58',
  floorDetail: '#857658',

  wallStyle: 'plaster',
  wallTop: '#434a5c',
  wallTopDark: '#2a2f3c',
  wallFront: '#f1ead8',
  wallFrontDark: '#cdc2a6',
  wallTrim: '#6e4b31',

  pillarStyle: 'stone',
  pillarTop: '#a7ada7',
  pillarFront: '#8c938e',
  pillarFrontDark: '#5a625d',
  pillarBand: '#7a827d',
  flameColor: '#ffd27a',
  flameGlowRgb: '255,190,100',

  crateTop: '#dba467',
  crateFront: '#bb7d41',
  crateDark: '#7c4c22',
  crateMetal: '#5d6270',

  castShadow: 'rgba(48, 40, 18, 0.34)',
  ambient: 'leaves',
  ambientColors: ['#8fbf5a', '#b8cf62', '#e2b13f', '#d98b34'],
  sunRgb: '255,222,160',
  sunStrength: 0.22,
  vignette: 0.42,
  smokeRgb: '70,66,60',
  night: false,
};

const DOJO: ArenaTheme = {
  backdrop: 'shoji',
  skyTop: '#1c120d',
  skyBottom: '#2e1d14',

  floorStyle: 'dojo',
  floorBase: '#c99a63',
  floorAlt: '#b98953',
  floorGrout: '#80562f',
  floorAccent: '#d3c892',
  floorDetail: '#a06c3a',

  wallStyle: 'timber',
  wallTop: '#3e2c23',
  wallTopDark: '#271a14',
  wallFront: '#7c5437',
  wallFrontDark: '#573824',
  wallTrim: '#2c1d15',

  pillarStyle: 'lacquer',
  pillarTop: '#c94a3f',
  pillarFront: '#ab332c',
  pillarFrontDark: '#6c1c19',
  pillarBand: '#e3b54d',
  flameColor: '#ffcf6b',
  flameGlowRgb: '255,180,90',

  crateTop: '#d8a76c',
  crateFront: '#b57c45',
  crateDark: '#774923',
  crateMetal: '#4b4b55',

  castShadow: 'rgba(45, 22, 6, 0.38)',
  ambient: 'dust',
  ambientColors: ['#ffe6b0', '#ffd583', '#fff3d6'],
  sunRgb: '255,200,130',
  sunStrength: 0.2,
  vignette: 0.52,
  smokeRgb: '62,52,44',
  night: false,
  lightShafts: true,
};

const TEMPLE: ArenaTheme = {
  backdrop: 'night',
  skyTop: '#070b1c',
  skyBottom: '#18203d',

  floorStyle: 'temple',
  floorBase: '#46526b',
  floorAlt: '#3e4960',
  floorGrout: '#283043',
  floorAccent: '#7fd8ff',
  floorDetail: '#5a6782',

  wallStyle: 'stone',
  wallTop: '#55607d',
  wallTopDark: '#3a425b',
  wallFront: '#3f4862',
  wallFrontDark: '#2a3045',
  wallTrim: '#68749c',

  pillarStyle: 'rune',
  pillarTop: '#5f6a88',
  pillarFront: '#48516c',
  pillarFrontDark: '#2a3048',
  pillarBand: '#7fd8ff',
  flameColor: '#a8ecff',
  flameGlowRgb: '120,210,255',

  crateTop: '#a3825f',
  crateFront: '#836347',
  crateDark: '#4f3a28',
  crateMetal: '#3b4152',

  castShadow: 'rgba(6, 10, 26, 0.48)',
  ambient: 'petals',
  ambientColors: ['#ffb7d5', '#ffc8dd', '#ffd9e8', '#f4a6c7'],
  sunRgb: '150,185,255',
  sunStrength: 0.08,
  vignette: 0.62,
  smokeRgb: '40,44,60',
  night: true,
};

const FROST: ArenaTheme = {
  backdrop: 'snowpeaks',
  skyTop: '#86a9c8',
  skyBottom: '#d7e4ef',

  floorStyle: 'snow',
  floorBase: '#eaf0f6',
  floorAlt: '#dde7f0',
  floorGrout: '#c4d3e1',
  floorAccent: '#bfe2f6',
  floorDetail: '#8fa4b9',

  wallStyle: 'palisade',
  wallTop: '#7d5c3f',
  wallTopDark: '#4f3926',
  wallFront: '#8b6745',
  wallFrontDark: '#5b422c',
  wallTrim: '#cdb48d',

  pillarStyle: 'ice',
  pillarTop: '#e4f7ff',
  pillarFront: '#a8dbf4',
  pillarFrontDark: '#5b9fd0',
  pillarBand: '#ffffff',
  flameColor: '#eafcff',
  flameGlowRgb: '170,225,255',

  crateTop: '#caa274',
  crateFront: '#a88053',
  crateDark: '#6b4e30',
  crateMetal: '#5b6472',

  castShadow: 'rgba(60, 95, 140, 0.32)',
  ambient: 'snow',
  ambientColors: ['#ffffff', '#f0f7ff'],
  sunRgb: '255,246,232',
  sunStrength: 0.12,
  vignette: 0.34,
  smokeRgb: '95,100,118',
  night: false,
  snowCap: true,
};

const FORGE: ArenaTheme = {
  backdrop: 'volcano',
  skyTop: '#120707',
  skyBottom: '#2a0f0a',

  floorStyle: 'basalt',
  floorBase: '#3d3432',
  floorAlt: '#332b2a',
  floorGrout: '#191313',
  floorAccent: '#ff7a1a',
  floorDetail: '#4d423f',

  wallStyle: 'iron',
  wallTop: '#4d515a',
  wallTopDark: '#2c2f36',
  wallFront: '#3b3e46',
  wallFrontDark: '#23252b',
  wallTrim: '#ff8a2a',

  pillarStyle: 'brazier',
  pillarTop: '#3e4047',
  pillarFront: '#4b4e56',
  pillarFrontDark: '#26282e',
  pillarBand: '#9a7640',
  flameColor: '#ffb347',
  flameGlowRgb: '255,120,40',

  crateTop: '#8c6c4c',
  crateFront: '#6f5338',
  crateDark: '#3f2c1c',
  crateMetal: '#30333a',

  castShadow: 'rgba(0, 0, 0, 0.5)',
  ambient: 'embers',
  ambientColors: ['#ffb347', '#ff7a1a', '#ffd27a'],
  sunRgb: '255,110,40',
  sunStrength: 0.14,
  vignette: 0.6,
  smokeRgb: '34,30,30',
  night: true,
};

const DOCKS: ArenaTheme = {
  backdrop: 'sea',
  skyTop: '#2b2350',
  skyBottom: '#123a4a',

  floorStyle: 'dock',
  floorBase: '#b39270',
  floorAlt: '#9f7f5d',
  floorGrout: '#0f3440',
  floorAccent: '#dcc69d',
  floorDetail: '#6e563d',

  wallStyle: 'palisade',
  wallTop: '#8c6c4a',
  wallTopDark: '#5a4330',
  wallFront: '#806143',
  wallFrontDark: '#4f3b28',
  wallTrim: '#dcc69d',

  pillarStyle: 'post',
  pillarTop: '#7c5e42',
  pillarFront: '#6c5037',
  pillarFrontDark: '#3f2e20',
  pillarBand: '#dcc69d',
  flameColor: '#ffd27a',
  flameGlowRgb: '255,190,110',

  crateTop: '#d39c5e',
  crateFront: '#b17b41',
  crateDark: '#6e4824',
  crateMetal: '#4a5660',

  castShadow: 'rgba(50, 22, 45, 0.34)',
  ambient: 'dust',
  ambientColors: ['#ffd9a8', '#ffc28a', '#fff0d8'],
  sunRgb: '255,165,105',
  sunStrength: 0.28,
  vignette: 0.45,
  smokeRgb: '72,62,72',
  night: false,
};

const THEMES: Record<string, ArenaTheme> = {
  courtyard: COURTYARD,
  crossroads: DOJO,
  pillars: TEMPLE,
  frost: FROST,
  forge: FORGE,
  docks: DOCKS,
};

export function themeForArena(arenaId: string): ArenaTheme {
  return THEMES[arenaId] ?? COURTYARD;
}

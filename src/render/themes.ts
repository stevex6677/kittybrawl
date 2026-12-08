/**
 * Visual themes for each arena map. Purely cosmetic: gameplay never reads these.
 *
 * Every arena is a cozy cat-scale "home" setting. Obstacle kinds map to themed
 * props: walls become furniture / fences, pillars become cat trees, appliances
 * or posts, and crates become cardboard boxes, baskets, gifts or fish crates.
 */

export type BackdropStyle = 'livingroom' | 'kitchen' | 'bedroom' | 'backyard' | 'laundry' | 'sea';
export type FloorStyle = 'hardwood' | 'checker' | 'carpet' | 'snow' | 'tile' | 'dock';
/** Look of the arena's outer boundary walls */
export type PerimeterStyle = 'wainscot' | 'cabinet' | 'fence' | 'palisade';
/** Look of free-standing inner walls (cover pieces) */
export type FurnitureStyle = 'sofa' | 'cabinet' | 'fence' | 'palisade';
export type PillarStyle = 'cattree' | 'fridge' | 'nightstand' | 'snowman' | 'washer' | 'post';
export type CrateStyle = 'box' | 'basket' | 'gift' | 'fishcrate';
export type AmbientStyle = 'dust' | 'snow' | 'bubbles' | 'sparkles';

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

  perimeterStyle: PerimeterStyle;
  furnitureStyle: FurnitureStyle;
  wallTop: string;
  wallTopDark: string;
  wallFront: string;
  wallFrontDark: string;
  wallTrim: string;
  /** Upholstery / cabinet color for inner furniture walls */
  furnitureMain: string;
  furnitureDark: string;
  furnitureAccent: string;

  pillarStyle: PillarStyle;
  pillarTop: string;
  pillarFront: string;
  pillarFrontDark: string;
  pillarBand: string;
  /** Pillar toppers that emit light (lamps, lanterns) cast a glow pool on the floor */
  pillarGlow: boolean;
  glowColor: string;
  /** "r,g,b" triple used to build rgba() glow gradients */
  glowRgb: string;

  crateStyle: CrateStyle;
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
  /** "r,g,b" of the mist puffs thrown up by water balloon splashes */
  mistRgb: string;
  night: boolean;
  /** Pile snow on top of every solid object */
  snowCap?: boolean;
  /** Warm sunbeams slanting in through a window */
  lightShafts?: boolean;
}

const LIVING_ROOM: ArenaTheme = {
  backdrop: 'livingroom',
  skyTop: '#f6d9b8',
  skyBottom: '#e8bf95',

  floorStyle: 'hardwood',
  floorBase: '#c98f58',
  floorAlt: '#b57a45',
  floorGrout: '#7e4f2a',
  floorAccent: '#e86f6f',
  floorDetail: '#f7c873',

  perimeterStyle: 'wainscot',
  furnitureStyle: 'sofa',
  wallTop: '#fff6e8',
  wallTopDark: '#e9d6bc',
  wallFront: '#f9e7cf',
  wallFrontDark: '#e5c9a5',
  wallTrim: '#ffffff',
  furnitureMain: '#4fb3a9',
  furnitureDark: '#2f7f78',
  furnitureAccent: '#ffd36e',

  pillarStyle: 'cattree',
  pillarTop: '#c8a0f0',
  pillarFront: '#d9b98d',
  pillarFrontDark: '#a9845a',
  pillarBand: '#b78ae6',
  pillarGlow: false,
  glowColor: '#fff2c4',
  glowRgb: '255,232,170',

  crateStyle: 'box',
  crateTop: '#d9a66b',
  crateFront: '#c48d52',
  crateDark: '#8c5d2e',
  crateMetal: '#e9d2a8',

  castShadow: 'rgba(92, 52, 20, 0.30)',
  ambient: 'dust',
  ambientColors: ['#fff4d1', '#ffe7a8', '#ffffff'],
  sunRgb: '255,226,170',
  sunStrength: 0.24,
  vignette: 0.32,
  mistRgb: '214,238,255',
  night: false,
  lightShafts: true,
};

const KITCHEN: ArenaTheme = {
  backdrop: 'kitchen',
  skyTop: '#d7f1ec',
  skyBottom: '#b9e2da',

  floorStyle: 'checker',
  floorBase: '#fdf8ef',
  floorAlt: '#ef8f8f',
  floorGrout: '#d9cfc0',
  floorAccent: '#ffffff',
  floorDetail: '#c96d6d',

  perimeterStyle: 'cabinet',
  furnitureStyle: 'cabinet',
  wallTop: '#f4efe8',
  wallTopDark: '#d6cfc5',
  wallFront: '#8fd3c7',
  wallFrontDark: '#5faea1',
  wallTrim: '#f2c14e',
  furnitureMain: '#8fd3c7',
  furnitureDark: '#5faea1',
  furnitureAccent: '#f2c14e',

  pillarStyle: 'fridge',
  pillarTop: '#f7fbfb',
  pillarFront: '#ffd9e2',
  pillarFrontDark: '#f0a9bb',
  pillarBand: '#c7c9d1',
  pillarGlow: false,
  glowColor: '#ffffff',
  glowRgb: '255,255,255',

  crateStyle: 'box',
  crateTop: '#d9a66b',
  crateFront: '#c48d52',
  crateDark: '#8c5d2e',
  crateMetal: '#e9d2a8',

  castShadow: 'rgba(40, 70, 70, 0.26)',
  ambient: 'dust',
  ambientColors: ['#ffffff', '#fff6d8'],
  sunRgb: '255,246,220',
  sunStrength: 0.18,
  vignette: 0.3,
  mistRgb: '220,244,255',
  night: false,
};

const BEDROOM: ArenaTheme = {
  backdrop: 'bedroom',
  skyTop: '#1d1a45',
  skyBottom: '#2e2766',

  floorStyle: 'carpet',
  floorBase: '#7d6bc2',
  floorAlt: '#7262b6',
  floorGrout: '#5d4f9c',
  floorAccent: '#ffd9f2',
  floorDetail: '#9b8ad8',

  perimeterStyle: 'wainscot',
  furnitureStyle: 'sofa',
  wallTop: '#4b4392',
  wallTopDark: '#37307a',
  wallFront: '#5a51a8',
  wallFrontDark: '#3f3889',
  wallTrim: '#c8bff5',
  furnitureMain: '#f29cc2',
  furnitureDark: '#c46c95',
  furnitureAccent: '#ffe08a',

  pillarStyle: 'nightstand',
  pillarTop: '#e3b98a',
  pillarFront: '#d7a774',
  pillarFrontDark: '#9e6f43',
  pillarBand: '#f6d2a5',
  pillarGlow: true,
  glowColor: '#ffd98a',
  glowRgb: '255,196,110',

  crateStyle: 'basket',
  crateTop: '#e2b672',
  crateFront: '#c99a55',
  crateDark: '#8e6530',
  crateMetal: '#ff8fb8',

  castShadow: 'rgba(16, 10, 48, 0.42)',
  ambient: 'sparkles',
  ambientColors: ['#fff3b0', '#ffd6f5', '#c9f2ff'],
  sunRgb: '170,160,255',
  sunStrength: 0.1,
  vignette: 0.55,
  mistRgb: '200,220,255',
  night: true,
};

const BACKYARD: ArenaTheme = {
  backdrop: 'backyard',
  skyTop: '#86b6e0',
  skyBottom: '#d6e8f5',

  floorStyle: 'snow',
  floorBase: '#f1f6fb',
  floorAlt: '#e3edf6',
  floorGrout: '#c9d8e7',
  floorAccent: '#cfe8f8',
  floorDetail: '#94aac0',

  perimeterStyle: 'fence',
  furnitureStyle: 'fence',
  wallTop: '#ffffff',
  wallTopDark: '#dfe6ee',
  wallFront: '#ffffff',
  wallFrontDark: '#d5dee9',
  wallTrim: '#c3ccd8',
  furnitureMain: '#ffffff',
  furnitureDark: '#d5dee9',
  furnitureAccent: '#e74c5b',

  pillarStyle: 'snowman',
  pillarTop: '#ffffff',
  pillarFront: '#eef5fb',
  pillarFrontDark: '#b9cde0',
  pillarBand: '#ffffff',
  pillarGlow: false,
  glowColor: '#ffffff',
  glowRgb: '255,255,255',

  crateStyle: 'gift',
  crateTop: '#ef5466',
  crateFront: '#e23d52',
  crateDark: '#a8243a',
  crateMetal: '#ffd25e',

  castShadow: 'rgba(70, 110, 160, 0.28)',
  ambient: 'snow',
  ambientColors: ['#ffffff', '#f0f7ff'],
  sunRgb: '255,248,236',
  sunStrength: 0.14,
  vignette: 0.28,
  mistRgb: '230,244,255',
  night: false,
  snowCap: true,
};

const LAUNDRY: ArenaTheme = {
  backdrop: 'laundry',
  skyTop: '#cfeefa',
  skyBottom: '#a8dcef',

  floorStyle: 'tile',
  floorBase: '#e9f6fb',
  floorAlt: '#d3eef7',
  floorGrout: '#a9cfdc',
  floorAccent: '#7fd0ec',
  floorDetail: '#5fb7d6',

  perimeterStyle: 'wainscot',
  furnitureStyle: 'cabinet',
  wallTop: '#ffffff',
  wallTopDark: '#d8e9ef',
  wallFront: '#bfe6f3',
  wallFrontDark: '#8ccbe0',
  wallTrim: '#ffffff',
  furnitureMain: '#ffe8a3',
  furnitureDark: '#e8c36a',
  furnitureAccent: '#ff9bb5',

  pillarStyle: 'washer',
  pillarTop: '#ffffff',
  pillarFront: '#f8fbfc',
  pillarFrontDark: '#c9d8de',
  pillarBand: '#7fc8e6',
  pillarGlow: false,
  glowColor: '#ffffff',
  glowRgb: '255,255,255',

  crateStyle: 'basket',
  crateTop: '#f5f5f5',
  crateFront: '#9ad5ea',
  crateDark: '#5aa9c6',
  crateMetal: '#ffb3c7',

  castShadow: 'rgba(30, 90, 120, 0.24)',
  ambient: 'bubbles',
  ambientColors: ['#bfefff', '#ffd6f2', '#e6ffd6', '#fff4c2'],
  sunRgb: '240,252,255',
  sunStrength: 0.16,
  vignette: 0.28,
  mistRgb: '235,248,255',
  night: false,
};

const FISH_PIER: ArenaTheme = {
  backdrop: 'sea',
  skyTop: '#3b2d6e',
  skyBottom: '#164a5e',

  floorStyle: 'dock',
  floorBase: '#c49a6c',
  floorAlt: '#b08658',
  floorGrout: '#0f3a48',
  floorAccent: '#ead2a8',
  floorDetail: '#7a5b3e',

  perimeterStyle: 'palisade',
  furnitureStyle: 'palisade',
  wallTop: '#9a7350',
  wallTopDark: '#634830',
  wallFront: '#8c6845',
  wallFrontDark: '#56402a',
  wallTrim: '#ead2a8',
  furnitureMain: '#8c6845',
  furnitureDark: '#56402a',
  furnitureAccent: '#ead2a8',

  pillarStyle: 'post',
  pillarTop: '#86664a',
  pillarFront: '#765639',
  pillarFrontDark: '#442f1f',
  pillarBand: '#e0c79a',
  pillarGlow: true,
  glowColor: '#ffd27a',
  glowRgb: '255,190,110',

  crateStyle: 'fishcrate',
  crateTop: '#d9a265',
  crateFront: '#bb8146',
  crateDark: '#734b25',
  crateMetal: '#4a5660',

  castShadow: 'rgba(50, 22, 45, 0.34)',
  ambient: 'dust',
  ambientColors: ['#ffd9a8', '#ffc28a', '#fff0d8'],
  sunRgb: '255,165,105',
  sunStrength: 0.28,
  vignette: 0.45,
  mistRgb: '210,236,245',
  night: false,
};

const THEMES: Record<string, ArenaTheme> = {
  courtyard: LIVING_ROOM,
  crossroads: KITCHEN,
  pillars: BEDROOM,
  frost: BACKYARD,
  forge: LAUNDRY,
  docks: FISH_PIER,
};

export function themeForArena(arenaId: string): ArenaTheme {
  return THEMES[arenaId] ?? LIVING_ROOM;
}

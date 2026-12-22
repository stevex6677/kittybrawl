/** Cosmetic theme defaults for the living room, kitchen, and playground. */
export type BackdropStyle = 'livingroom' | 'kitchen' | 'playground';
export type FloorStyle = 'hardwood' | 'checker';
/** Look of the arena's outer boundary walls */
export type PerimeterStyle = 'wainscot' | 'cabinet';
/** Look of free-standing inner walls (cover pieces) */
export type FurnitureStyle = 'sofa' | 'cabinet';
export type PillarStyle = 'cattree' | 'fridge';
export type CrateStyle = 'box';
export type AmbientStyle = 'dust';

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
  floorBase: '#f1e4c7',
  floorAlt: '#abcbba',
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
  pillarFront: '#79b6a0',
  pillarFrontDark: '#306762',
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

const PLAYGROUND: ArenaTheme = {
  backdrop: 'playground',
  skyTop: '#fce4c0',
  skyBottom: '#f2cfa0',

  floorStyle: 'hardwood',
  floorBase: '#e8ca9c',
  floorAlt: '#edd1a8',
  floorGrout: '#c59d6d',
  floorAccent: '#f27d65',
  floorDetail: '#6ac6b6',

  perimeterStyle: 'wainscot',
  furnitureStyle: 'sofa',
  wallTop: '#fff8ec',
  wallTopDark: '#f0dec2',
  wallFront: '#fcf1df',
  wallFrontDark: '#e8c494',
  wallTrim: '#ffffff',
  furnitureMain: '#f27d65',
  furnitureDark: '#d25f49',
  furnitureAccent: '#f7cf65',

  pillarStyle: 'cattree',
  pillarTop: '#fff6e5',
  pillarFront: '#e3c89a',
  pillarFrontDark: '#c2935e',
  pillarBand: '#6ac6b6',
  pillarGlow: false,
  glowColor: '#fff4d4',
  glowRgb: '255,240,196',

  crateStyle: 'box',
  crateTop: '#d7a670',
  crateFront: '#c69058',
  crateDark: '#87583b',
  crateMetal: '#f6e6c4',

  castShadow: 'rgba(84, 52, 34, 0.28)',
  ambient: 'dust',
  ambientColors: ['#fff4d4', '#ffe49e', '#ffffff'],
  sunRgb: '255,236,192',
  sunStrength: 0.24,
  vignette: 0.26,
  mistRgb: '220,244,255',
  night: false,
  lightShafts: true,
};

const BEDROOM: ArenaTheme = {
  ...LIVING_ROOM,
  skyTop: '#f8dfd0',
  skyBottom: '#ebd0bf',
  floorBase: '#d69f6b',
  floorAlt: '#c9905c',
  floorAccent: '#d47c71',
  furnitureMain: '#e4968c',
  furnitureDark: '#c96552',
  furnitureAccent: '#84b59f',
};

const BACKYARD_THEME: ArenaTheme = {
  ...LIVING_ROOM,
  skyTop: '#d7f3ff',
  skyBottom: '#b8e8c8',
  floorBase: '#78b856',
  floorAlt: '#6aa94a',
  floorGrout: '#4d7f36',
  floorAccent: '#e28858',
  floorDetail: '#fff2b2',
  furnitureMain: '#c9884c',
  furnitureDark: '#8b572c',
  furnitureAccent: '#63b86b',
  ambientColors: ['#ffffff', '#fff7cc', '#eaffd0'],
  sunRgb: '255,244,205',
  sunStrength: 0.22,
};

const WATERPARK_THEME: ArenaTheme = {
  ...KITCHEN,
  skyTop: '#8de2f7',
  skyBottom: '#34b7dc',
  floorBase: '#22a8cc',
  floorAlt: '#1b93b8',
  floorGrout: '#127394',
  floorAccent: '#ff8a4c',
  floorDetail: '#fff2b2',
  furnitureMain: '#d99a5b',
  furnitureDark: '#9e6734',
  furnitureAccent: '#ff7058',
  ambientColors: ['#ffffff', '#d8fbff', '#fff7d4'],
  sunRgb: '255,248,225',
  sunStrength: 0.22,
};

const TREEHOUSE_THEME: ArenaTheme = {
  ...BACKYARD_THEME,
  skyTop: '#d4f2e2',
  skyBottom: '#a7dba8',
  floorBase: '#6fae4d',
  floorAlt: '#5f9c41',
  floorGrout: '#436e2d',
  floorAccent: '#cf8e52',
  floorDetail: '#ffe885',
  furnitureMain: '#b87a42',
  furnitureDark: '#754621',
  furnitureAccent: '#7ef287',
  ambientColors: ['#fff6cc', '#d4f5a8', '#ffe296'],
  sunRgb: '255,238,196',
  sunStrength: 0.24,
};

const SNOW_BACKYARD_THEME: ArenaTheme = {
  ...BACKYARD_THEME,
  skyTop: '#d7ebfc',
  skyBottom: '#b8d4ee',
  floorBase: '#eef5fc',
  floorAlt: '#e0ecf8',
  floorGrout: '#b4cce4',
  floorAccent: '#c48148',
  floorDetail: '#ffcf72',
  furnitureMain: '#b87642',
  furnitureDark: '#754621',
  furnitureAccent: '#6bc4f5',
  ambientColors: ['#ffffff', '#e8f5ff', '#cfe8ff'],
  sunRgb: '255,232,194',
  sunStrength: 0.2,
};

const THEMES: Record<string, ArenaTheme> = {
  'living-room': LIVING_ROOM,
  kitchen: KITCHEN,
  playground: PLAYGROUND,
  bathroom: KITCHEN,
  bedroom: BEDROOM,
  backyard: BACKYARD_THEME,
  'snow-backyard': SNOW_BACKYARD_THEME,
  waterpark: WATERPARK_THEME,
  whirlpool: WATERPARK_THEME,
  treehouse: TREEHOUSE_THEME,
};

export function themeForArena(arenaId: string): ArenaTheme {
  return THEMES[arenaId] ?? LIVING_ROOM;
}

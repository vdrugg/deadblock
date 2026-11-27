/**
 * Cohesive post-Soviet dusk & shelter HD pixel palette (zero neon AI-slop).
 */
export const PALETTE = {
  bgDeep: '#0c1014',
  panelBg: 'rgba(17, 22, 27, 0.94)',
  panelBorder: '#35414c',
  textMain: '#eae2cf',
  textMuted: '#99a3ad',

  // Exterior & vegetation
  grassA: '#233423',
  grassB: '#1d2b1d',
  grassC: '#2b3e28',
  grassTip: '#395134',
  roadA: '#2d333b',
  roadB: '#262b33',
  roadCurb: '#525b66',
  roadLine: '#b18f3d',
  sidewalk: '#3c424b',

  // Interior floors & shelter concrete
  floorIntA: '#544333',
  floorIntB: '#463729',
  floorPlank: '#65513d',
  clinicTileA: '#525e5c',
  clinicTileB: '#475250',
  depotConcA: '#363b40',
  depotConcB: '#2d3237',
  bunkerFloorA: '#343c44',
  bunkerFloorB: '#2c343b',
  bunkerSeam: '#21272d',
  bunkerHazard: '#c78c34',

  // Walls, windows, doors & roofs
  wallTop: '#6c747e',
  wallLight: '#87919c',
  wallFace: '#464d55',
  wallDark: '#23282e',

  windowGlass: '#537687',
  windowFrame: '#323942',
  boardWood: '#7d5636',
  boardDark: '#523620',

  doorClosed: '#7d5434',
  doorTrim: '#472d19',
  doorOpen: '#3a424a',
  doorSteel: '#525d69',

  roofBase: '#2b333b',
  roofShingle: '#222830',
  roofEdge: '#4c5864',

  // Special zones
  extractGreen: '#469e5c',
  extractGold: '#d19d3d',
  beaconAmber: '#df9c38',

  // Status accents
  healthGreen: '#59b26a',
  healthWarn: '#d49a3a',
  healthCrit: '#c9433a',
  ammoAmber: '#d9a441',
  radGlow: '#75b858',
  acidGlow: '#91c93e',
} as const;

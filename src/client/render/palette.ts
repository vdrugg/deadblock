/**
 * Cohesive post-Soviet dusk & shelter pixel-art color palette (zero neon AI-slop).
 * Tuned for high readability at 54% dusk ambient + flashlight cones + warm lamps.
 */
export const PALETTE = {
  bgDeep: '#0d1115',
  panelBg: 'rgba(17, 22, 27, 0.94)',
  panelBorder: '#35414c',
  textMain: '#eae2cf',
  textMuted: '#99a3ad',

  // Exterior & vegetation
  grassA: '#263726',
  grassB: '#202e20',
  grassTip: '#344b33',
  roadA: '#2f353d',
  roadB: '#292e36',
  roadCurb: '#4a535e',
  roadLine: '#a38741',
  sidewalk: '#3c424b',

  // Interior floor & shelter concrete
  floorIntA: '#4f3f30',
  floorIntB: '#423326',
  floorPlank: '#5e4b3a',
  bunkerFloorA: '#363f47',
  bunkerFloorB: '#2f373f',
  bunkerSeam: '#232930',
  bunkerHazard: '#c78c34',

  // Walls, windows, doors & roofs
  wallTop: '#6c747e',
  wallLight: '#858e99',
  wallFace: '#484f57',
  wallDark: '#262b31',

  windowGlass: '#537687',
  windowFrame: '#323942',
  boardWood: '#7d5636',
  boardDark: '#523620',

  doorClosed: '#7d5434',
  doorTrim: '#472d19',
  doorOpen: '#3a424a',

  roofBase: '#2d353d',
  roofShingle: '#232a31',
  roofEdge: '#485460',

  // Special zones
  extractGreen: '#469e5c',
  extractGold: '#d19d3d',
  beaconAmber: '#df9c38',

  // Status accents
  healthGreen: '#59b26a',
  healthWarn: '#d49a3a',
  healthCrit: '#c9433a',
  ammoAmber: '#d9a441',
} as const;

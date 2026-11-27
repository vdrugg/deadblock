/**
 * Hand-crafted 16x16 pixel-art item icons with outlines, highlights & shadows.
 * Rendered to cached PNG Data URLs for sharp pixelated <img> UI slots and offscreen canvases for world/HUD use.
 */

const PAL: Record<string, string> = {
  '#': '#101419', // deep outline
  w: '#e8edf2', // crisp white highlight
  s: '#aab7c4', // bright steel
  d: '#637180', // dark steel
  k: '#2c343d', // gunmetal dark
  b: '#8b5733', // wood / bakelite warm
  B: '#59341d', // dark wood shadow
  o: '#d6742b', // orange bakelite / flare tip
  y: '#e8b84b', // brass / gold
  Y: '#9e7526', // dark brass
  r: '#d64137', // crimson / med cross
  R: '#82221c', // dark red
  g: '#5c7c48', // military olive
  G: '#384d2c', // dark olive
  e: '#44ad6e', // emerald / PCB / stim
  E: '#22613b', // dark green
  c: '#5fb8d9', // cyan glass / visor
  t: '#c9b38c', // bandage linen / parchment
  T: '#8a7659', // dark cloth / leather
};

interface SpriteDef {
  rows: string[];
  extra?: Record<string, string>;
}

const ITEM_SPRITES: Record<string, SpriteDef> = {
  knife: {
    rows: [
      '.............##.',
      '............#ws#',
      '...........#ws#.',
      '..........#wsd#.',
      '.........#wsd#..',
      '........#wsd#...',
      '.......#wsd#....',
      '......#wsd#.....',
      '.....#y##d#.....',
      '....#yY#........',
      '...#gG#.........',
      '..#gG#..........',
      '.#gG#...........',
      '#k##............',
      '.#..............',
      '................',
    ],
  },
  crowbar: {
    rows: [
      '..........#####.',
      '.........#swwws#',
      '........#ds##ds#',
      '........#r#..###',
      '.......#rR#.....',
      '......#rR#......',
      '.....#rR#.......',
      '....#rR#........',
      '...#rR#.........',
      '..#rR#..........',
      '.#rR#...........',
      '#sR#............',
      '#w#.............',
      '##..............',
      '................',
      '................',
    ],
  },
  pistol: {
    rows: [
      '................',
      '................',
      '..############..',
      '.#ssssssssssss#.',
      '.#dddddddddkkk#.',
      '..########kk###.',
      '..#Bbb#.#d#.....',
      '..#bBb###.......',
      '..#bBb#.........',
      '.#bBb#..........',
      '.#bBb#..........',
      '.#BB#...........',
      '..##............',
      '................',
      '................',
      '................',
    ],
  },
  silenced_pistol: {
    rows: [
      '................',
      '................',
      '.......########.',
      '.######kkkkkkkk#',
      '#skdskdssssssss#',
      '#kdkdkddddddkkk#',
      '.#######Bbb#kk#.',
      '.......#bBb#....',
      '.......#bBb#....',
      '......#bBb#.....',
      '......#bBb#.....',
      '......#BB#......',
      '.......##.......',
      '................',
      '................',
      '................',
    ],
  },
  pp_kedr: {
    rows: [
      '................',
      '................',
      '.....########...',
      '..###ssssssss##.',
      '.#kkkdddddddddk#',
      '###kk#########k#',
      '..#k#.#kkk#..#k#',
      '.....#kddk#..##.',
      '.....#kddk#.....',
      '.....#kdk#......',
      '.....#kdk#......',
      '.....#kdk#......',
      '.....#kk#.......',
      '......##........',
      '................',
      '................',
    ],
  },
  shotgun: {
    rows: [
      '................',
      '................',
      '......#########.',
      '.#####ssssssssw#',
      '#Bbbbbdddddddd#.',
      '#bBbb#BbbB######',
      '#bBb##bBbb#.....',
      '#bBb#.#k#.......',
      '#BB#............',
      '.##.............',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  aksu: {
    rows: [
      '................',
      '..........##....',
      '....######k###..',
      '.###sssssskkkk#.',
      '#kkbBbbbdddddd#.',
      '#kbBbbbb#####k#.',
      '.###k#k#oo###...',
      '....#k#ooo#.....',
      '....##.#ooo#....',
      '........#ooO#...',
      '........#ooO#...',
      '.........#OO#...',
      '..........##....',
      '................',
      '................',
      '................',
    ],
    extra: { O: '#994718' },
  },
  jacket: {
    rows: [
      '....###..###....',
      '...#ggG##Ggg#...',
      '..#ggggssgggg#..',
      '.#gggggddggggg#.',
      '#gg##ggssgg##gg#',
      '#gG#.gggggg.#Gg#',
      '#gG#.ggGggg.#Gg#',
      '.##..gggggg..##.',
      '.....ggGggg.....',
      '.....ggssgg.....',
      '.....gGGGGg.....',
      '.....gGggGg.....',
      '.....gGGGGg.....',
      '.....######.....',
      '................',
      '................',
    ],
  },
  vest: {
    rows: [
      '...###....###...',
      '..#kdk#..#kdk#..',
      '..#dkd####dkd#..',
      '..#dddddddddd#..',
      '..#dkkkddkkkd#..',
      '..#dooodddood#..',
      '..#dddddddddd#..',
      '..#dkkkkkkkkd#..',
      '..#dddddddddd#..',
      '..#dssssssssd#..',
      '..#dkkkkkkkkd#..',
      '..#dddddddddd#..',
      '...#kkkkkkkk#...',
      '....########....',
      '................',
      '................',
    ],
  },
  bandage: {
    rows: [
      '................',
      '....#######.....',
      '...#wwwwwww#....',
      '..#wwtttttww#...',
      '..#wtwwrrwwt#...',
      '..#wtwrrrrwt#...',
      '..#wtwwrrwwt#...',
      '..#wwtttttww#...',
      '..#wwwwwwwww###.',
      '..#tttttttttttw#',
      '...#tttttttttt#.',
      '....##########..',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  medkit: {
    rows: [
      '.....######.....',
      '....#k####k#....',
      '..###rrrrrr###..',
      '.#rrrrrrrrrrrr#.',
      '.#rrrwwrrwwrrr#.',
      '.#rrwwwwwwwwrr#.',
      '.#rrrrrwwrrrrr#.',
      '.#rrwwwwwwwwrr#.',
      '.#rrrwwrrwwrrr#.',
      '.#rrrrrrrrrrrr#.',
      '.#RyyRRRRRRyyR#.',
      '.#RRRRRRRRRRRR#.',
      '..############..',
      '................',
      '................',
      '................',
    ],
  },
  stim: {
    rows: [
      '.............#..',
      '............#s#.',
      '...........#s#..',
      '.........##k#...',
      '........#kcc#...',
      '.......#ceec#...',
      '......#ceee#....',
      '.....#ceee#.....',
      '....#kccc#......',
      '...#yyyy#.......',
      '..#yY##.........',
      '.#yY#...........',
      '#s##............',
      '.#..............',
      '................',
      '................',
    ],
  },
  lockpick: {
    rows: [
      '..........#####.',
      '.........#wwwww#',
      '........#ss###s#',
      '.......#ss#.....',
      '......#ss#...##.',
      '.....#ss#...#sw#',
      '....#TT#...#s#..',
      '...#bBb#..#s#...',
      '..#bBb#..#s#....',
      '.#bBb#..#ss#....',
      '#bBb#...#bB#....',
      '#TT#...#bBb#....',
      '.##....#bB#.....',
      '........##......',
      '................',
      '................',
    ],
  },
  battery_cell: {
    rows: [
      '....##....##....',
      '...#ss#..#ss#...',
      '..############..',
      '..#kkkkkkkkkk#..',
      '..#yyyyyyyyyy#..',
      '..#yyyywyyyyy#..',
      '..#yyywwyyyyy#..',
      '..#yywwwwwyyy#..',
      '..#yyyywwyyyy#..',
      '..#yyyywyyyyy#..',
      '..#kkkkkkkkkk#..',
      '..#kddddddddk#..',
      '..#kkkkkkkkkk#..',
      '...##########...',
      '................',
      '................',
    ],
  },
  flare: {
    rows: [
      '...........#w#..',
      '.........#woow#.',
      '..........#yy#..',
      '........##rRr##.',
      '.......#rrrrr#..',
      '......#rwwwr#...',
      '.....#rrRrr#....',
      '....#rrrrr#.....',
      '...#rwwwr#......',
      '..#rrRrr#.......',
      '.#rrrrr#........',
      '#kRrrR#.........',
      '#kkk##..........',
      '.###............',
      '................',
      '................',
    ],
  },
  ammo_pistol: {
    rows: [
      '....##....##....',
      '...#oo#..#oo#...',
      '...#yy#..#yy#...',
      '..#yYY#..#yYY#..',
      '.#####yYY#####..',
      '.#gGGGGGGGGGGg#.',
      '.#gGggggggggGg#.',
      '.#gGgyyyyyygGg#.',
      '.#gGgywyyyygGg#.',
      '.#gGggggggggGg#.',
      '.#gGttttttttGg#.',
      '.#GGGGGGGGGGGG#.',
      '..############..',
      '................',
      '................',
      '................',
    ],
  },
  ammo_shotgun: {
    rows: [
      '..####....####..',
      '.#rrrr#..#rrrr#.',
      '.#rwwr#..#rwwr#.',
      '.#rrrr#..#rrrr#.',
      '.#rrrr#..#rrrr#.',
      '.#rRRr#..#rRRr#.',
      '.#rRRr#..#rRRr#.',
      '.#rRRr#..#rRRr#.',
      '.#yyyy#..#yyyy#.',
      '.#yYYy#..#yYYy#.',
      '.#yyyy#..#yyyy#.',
      '..####....####..',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  ammo_rifle: {
    rows: [
      '...#...#...#....',
      '..#o#.#o#.#o#...',
      '..#o#.#o#.#o#...',
      '.#yYy#yYy#yYy#..',
      '.#yYy#yYy#yYy#..',
      '.#yYy#yYy#yYy#..',
      '.#gGGGGGGGGGG#..',
      '.#gGggggggggG#..',
      '.#gGgywyyyygG#..',
      '.#gGggggggggG#..',
      '.#GGGGGGGGGGG#..',
      '..###########...',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  scrap: {
    rows: [
      '................',
      '.....######.....',
      '...##ssssss##...',
      '..#ssddddddss#..',
      '..#sd##dd##ds#..',
      '.#dd#......#dd#.',
      '.#d#..####..#d#.',
      '.#d#.#yyyy#.#d#.',
      '.#dd#.#yy#.#dd#.',
      '..#sd######ds#..',
      '..#ssddddddss#..',
      '...##ssssss##...',
      '.....######.....',
      '................',
      '................',
      '................',
    ],
  },
  med_parts: {
    rows: [
      '......####......',
      '.....#wwww#.....',
      '.....######.....',
      '....#o####o#....',
      '...#oooooooo#...',
      '...#oowwwwoo#...',
      '...#oowrrwoo#...',
      '...#oowwwwoo#...',
      '...#ooOOOOoo#...',
      '....#OOOOOO#....',
      '.####cccccc####.',
      '#wwwcceecccwww#.',
      '.#############..',
      '................',
      '................',
      '................',
    ],
    extra: { O: '#a34d19' },
  },
  electronics: {
    rows: [
      '................',
      '..############..',
      '.#EEEEEEEEEEEE#.',
      '.#Ee##kkkk##eE#.',
      '.#Ee#kssssk#eE#.',
      '.#Ee#kskksk#eE#.',
      '.#Ee##kkkk##eE#.',
      '.#EeyyeEEeyyeE#.',
      '.#EeeeE##EeeeE#.',
      '.#Eee#crr#EeeE#.',
      '.#EEEEEEEEEEEE#.',
      '..#y#y#y#y#y#...',
      '..###########...',
      '................',
      '................',
      '................',
    ],
  },
  weapon_parts: {
    rows: [
      '................',
      '..############..',
      '.#ssssssssssss#.',
      '.#kdddddddddkk#.',
      '..########k##...',
      '...#ssssss#.....',
      '..#sksksksk#....',
      '...########.....',
      '.####dddd####...',
      '#ssssddddssss#..',
      '#kddddddddddk#..',
      '.############...',
      '................',
      '................',
      '................',
      '................',
    ],
  },
};

const FALLBACK_SPRITE: SpriteDef = {
  rows: [
    '................',
    '...##########...',
    '..#tttttttttt#..',
    '.#tTTttttttTTt#.',
    '.#tTttttttttTt#.',
    '.#ttttsssssttt#.',
    '.#tttssdddssst#.',
    '.#tttssdddssst#.',
    '.#ttttsssssttt#.',
    '.#tTttttttttTt#.',
    '.#tTTttttttTTt#.',
    '..#TTTTTTTTTT#..',
    '...##########...',
    '................',
    '................',
    '................',
  ],
};

const canvasCache = new Map<string, HTMLCanvasElement>();
const dataUrlCache = new Map<string, string>();

export function getItemIconCanvas(itemId: string): HTMLCanvasElement {
  const existing = canvasCache.get(itemId);
  if (existing) return existing;

  const def = ITEM_SPRITES[itemId] ?? FALLBACK_SPRITE;
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d');
  if (ctx) {
    for (let y = 0; y < 16; y++) {
      const row = def.rows[y] ?? '';
      for (let x = 0; x < 16; x++) {
        const ch = row[x];
        if (!ch || ch === '.') continue;
        const color = def.extra?.[ch] ?? PAL[ch];
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  canvasCache.set(itemId, c);
  return c;
}

export function getItemIconUrl(itemId: string): string {
  const cached = dataUrlCache.get(itemId);
  if (cached) return cached;
  const src = getItemIconCanvas(itemId);
  // Pre-scale 2x with crisp nearest-neighbor so crispness holds across all zoom levels
  const scaled = document.createElement('canvas');
  scaled.width = 32;
  scaled.height = 32;
  const ctx = scaled.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0, 32, 32);
  }
  const url = scaled.toDataURL('image/png');
  dataUrlCache.set(itemId, url);
  return url;
}

export function itemIconImg(itemId: string, alt = '', cls = 'item-icon'): string {
  const url = getItemIconUrl(itemId);
  const safeAlt = alt.replace(/"/g, '&quot;');
  return `<img class="${cls}" src="${url}" alt="${safeAlt}" width="24" height="24" />`;
}

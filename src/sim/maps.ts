import {
  DISTRICTS,
  MAP_SIZE,
  TILE_SIZE,
  TileKind,
  type BaseInteractId,
  type ContainerArchetype,
  type DistrictId,
  type EnemyKind,
  type InventoryEntry,
} from '../protocol';
import { Rng } from './rng';

export interface MapContainerDef {
  id: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  kind: ContainerArchetype;
  locked: boolean;
  items: (InventoryEntry | null)[];
}

export interface EnemySpawnPoint {
  tx: number;
  ty: number;
  x: number;
  y: number;
  kind: EnemyKind;
}

export interface WorldProp {
  kind: 'car' | 'ambulance' | 'truck' | 'tree' | 'bush' | 'lamp' | 'bed' | 'table' | 'sofa' | 'med_cabinet' | 'crate_stack';
  x: number;
  y: number;
  angle: number;
  colorVariant: number;
}

export interface DistrictMap {
  districtId: DistrictId;
  tiles: Uint8Array;
  buildingIds: Int16Array;
  spawnPoints: { x: number; y: number }[];
  extractCenters: { x: number; y: number; bonus: boolean }[];
  beaconTile: { tx: number; ty: number; x: number; y: number };
  containers: MapContainerDef[];
  enemySpawns: EnemySpawnPoint[];
  buildings: { id: number; name: string; x: number; y: number; w: number; h: number }[];
  props: WorldProp[];
  streetLamps: { x: number; y: number }[];
}

export interface BaseStationProp {
  id: BaseInteractId;
  label: string;
  tx: number;
  ty: number;
  x: number;
  y: number;
}

export interface BaseHubMap {
  w: number;
  h: number;
  tiles: Uint8Array;
  spawnPoints: { x: number; y: number }[];
  stations: BaseStationProp[];
  props: WorldProp[];
  lights: { x: number; y: number; radius: number }[];
}

export function buildBaseHubMap(): BaseHubMap {
  const w = 28;
  const h = 18;
  const tiles = new Uint8Array(MAP_SIZE * MAP_SIZE);
  tiles.fill(TileKind.WALL_SOLID);

  for (let y = 2; y < h - 1; y++) {
    for (let x = 2; x < w - 1; x++) {
      const border = x === 2 || x === w - 2 || y === 2 || y === h - 2;
      tiles[y * MAP_SIZE + x] = border ? TileKind.WALL_SOLID : TileKind.FLOOR_INT;
    }
  }

  // Interior partition walls dividing medbay & generator corners with wide doorways
  for (let y = 3; y <= 8; y++) {
    tiles[y * MAP_SIZE + 18] = y === 6 || y === 7 ? TileKind.FLOOR_INT : TileKind.WALL_SOLID;
  }
  for (let x = 3; x <= 9; x++) {
    tiles[11 * MAP_SIZE + x] = x === 7 || x === 8 ? TileKind.FLOOR_INT : TileKind.WALL_SOLID;
  }

  // Garage gate on East wall
  tiles[9 * MAP_SIZE + (w - 2)] = TileKind.EXTRACT_ZONE;
  tiles[10 * MAP_SIZE + (w - 2)] = TileKind.EXTRACT_ZONE;

  const stations: BaseStationProp[] = [
    { id: 'stash', label: 'Сейф и Склад', tx: 5, ty: 4, x: 5 * 16 + 8, y: 4 * 16 + 8 },
    { id: 'workbench', label: 'Верстак', tx: 12, ty: 4, x: 12 * 16 + 8, y: 4 * 16 + 8 },
    { id: 'medbay', label: 'Медстанция', tx: 22, ty: 4, x: 22 * 16 + 8, y: 4 * 16 + 8 },
    { id: 'generator', label: 'Генератор', tx: 5, ty: 14, x: 5 * 16 + 8, y: 14 * 16 + 8 },
    { id: 'radio', label: 'Радиостол', tx: 14, ty: 14, x: 14 * 16 + 8, y: 14 * 16 + 8 },
    { id: 'map_gate', label: 'Карта Зоны', tx: 23, ty: 10, x: 23 * 16 + 8, y: 10 * 16 + 8 },
  ];

  // Put low-cover collision footprints only at the core machine spots (never blocking doorways)
  for (const s of stations) {
    if (s.id !== 'map_gate') {
      tiles[s.ty * MAP_SIZE + s.tx] = TileKind.LOW_COVER;
    }
  }
  tiles[9 * MAP_SIZE + 13] = TileKind.LOW_COVER; // central briefing table

  const props: WorldProp[] = [
    { kind: 'table', x: 13 * 16 + 8, y: 9 * 16 + 8, angle: 0, colorVariant: 0 },
    { kind: 'sofa', x: 11 * 16 + 8, y: 11 * 16 + 8, angle: 0, colorVariant: 1 },
    { kind: 'bed', x: 25 * 16 + 8, y: 5 * 16 + 8, angle: 0, colorVariant: 0 },
    { kind: 'med_cabinet', x: 20 * 16 + 8, y: 4 * 16 + 8, angle: 0, colorVariant: 0 },
    { kind: 'crate_stack', x: 3 * 16 + 8, y: 8 * 16 + 8, angle: 0, colorVariant: 0 },
  ];

  const lights = [
    { x: 14 * 16, y: 9 * 16, radius: 135 },
    { x: 6 * 16, y: 5 * 16, radius: 95 },
    { x: 22 * 16, y: 6 * 16, radius: 95 },
    { x: 6 * 16, y: 14 * 16, radius: 90 },
    { x: 24 * 16, y: 10 * 16, radius: 105 },
  ];

  const spawnPoints = [
    { x: 11 * 16 + 8, y: 8 * 16 + 8 },
    { x: 15 * 16 + 8, y: 8 * 16 + 8 },
    { x: 11 * 16 + 8, y: 10 * 16 + 8 },
    { x: 15 * 16 + 8, y: 10 * 16 + 8 },
  ];

  return { w, h, tiles, spawnPoints, stations, props, lights };
}

interface DoorPlacement {
  tx: number;
  ty: number;
  lockedChance?: number;
}

interface LootSpec {
  tx: number;
  ty: number;
  kind: ContainerArchetype;
}

class MapBuilder {
  tiles = new Uint8Array(MAP_SIZE * MAP_SIZE);
  buildingIds = new Int16Array(MAP_SIZE * MAP_SIZE);
  buildings: { id: number; name: string; x: number; y: number; w: number; h: number }[] = [];
  extractCenters: { x: number; y: number; bonus: boolean }[] = [];
  beaconTile = { tx: 30, ty: 30, x: 30 * TILE_SIZE + 8, y: 30 * TILE_SIZE + 8 };
  lootPool: LootSpec[] = [];
  props: WorldProp[] = [];
  streetLamps: { x: number; y: number }[] = [];

  constructor() {
    this.tiles.fill(TileKind.FLOOR_EXT);
    this.buildingIds.fill(-1);
  }

  setTile(tx: number, ty: number, tile: TileKind, bId?: number): void {
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return;
    const idx = ty * MAP_SIZE + tx;
    this.tiles[idx] = tile;
    if (bId !== undefined) this.buildingIds[idx] = bId;
  }

  addBorderWalls(): void {
    for (let i = 0; i < MAP_SIZE; i++) {
      this.setTile(i, 0, TileKind.WALL_SOLID);
      this.setTile(i, MAP_SIZE - 1, TileKind.WALL_SOLID);
      this.setTile(0, i, TileKind.WALL_SOLID);
      this.setTile(MAP_SIZE - 1, i, TileKind.WALL_SOLID);
    }
  }

  addBuilding(
    id: number,
    name: string,
    bx: number,
    by: number,
    bw: number,
    bh: number,
    doors: DoorPlacement[],
    windows: { tx: number; ty: number }[],
    internalWalls: { x1: number; y1: number; x2: number; y2: number; doorAt?: { tx: number; ty: number; locked?: boolean } }[],
    furniture: { tx: number; ty: number; kind?: WorldProp['kind'] }[],
    rng: Rng,
  ): void {
    this.buildings.push({ id, name, x: bx, y: by, w: bw, h: bh });
    for (let y = by; y < by + bh; y++) {
      for (let x = bx; x < bx + bw; x++) {
        const isWall = x === bx || x === bx + bw - 1 || y === by || y === by + bh - 1;
        this.setTile(x, y, isWall ? TileKind.WALL_SOLID : TileKind.FLOOR_INT, id);
      }
    }
    for (const iw of internalWalls) {
      const minX = Math.min(iw.x1, iw.x2);
      const maxX = Math.max(iw.x1, iw.x2);
      const minY = Math.min(iw.y1, iw.y2);
      const maxY = Math.max(iw.y1, iw.y2);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          this.setTile(x, y, TileKind.WALL_SOLID, id);
        }
      }
      if (iw.doorAt) {
        const tile = iw.doorAt.locked ? TileKind.DOOR_LOCKED : TileKind.DOOR_CLOSED;
        this.setTile(iw.doorAt.tx, iw.doorAt.ty, tile, id);
      }
    }
    for (const d of doors) {
      const locked = d.lockedChance ? rng.next() < d.lockedChance : false;
      this.setTile(d.tx, d.ty, locked ? TileKind.DOOR_LOCKED : TileKind.DOOR_CLOSED, id);
    }
    for (const w of windows) {
      this.setTile(w.tx, w.ty, TileKind.WINDOW, id);
    }
    for (const f of furniture) {
      this.setTile(f.tx, f.ty, TileKind.LOW_COVER, id);
      this.props.push({
        kind: f.kind ?? 'table',
        x: f.tx * TILE_SIZE + 8,
        y: f.ty * TILE_SIZE + 8,
        angle: 0,
        colorVariant: (f.tx + f.ty) & 3,
      });
    }
  }

  addVehicle(tx: number, ty: number, horizontal: boolean, kind: 'car' | 'ambulance' | 'truck', variant = 0): void {
    if (horizontal) {
      this.setTile(tx, ty, TileKind.LOW_COVER);
      this.setTile(tx + 1, ty, TileKind.LOW_COVER);
      this.props.push({ kind, x: (tx + 1) * TILE_SIZE, y: ty * TILE_SIZE + 8, angle: 0, colorVariant: variant });
    } else {
      this.setTile(tx, ty, TileKind.LOW_COVER);
      this.setTile(tx, ty + 1, TileKind.LOW_COVER);
      this.props.push({ kind, x: tx * TILE_SIZE + 8, y: (ty + 1) * TILE_SIZE, angle: Math.PI / 2, colorVariant: variant });
    }
  }

  addTree(tx: number, ty: number, kind: 'tree' | 'bush' = 'tree'): void {
    if (kind === 'tree') this.setTile(tx, ty, TileKind.LOW_COVER);
    this.props.push({ kind, x: tx * TILE_SIZE + 8, y: ty * TILE_SIZE + 8, angle: 0, colorVariant: (tx + ty) & 3 });
  }

  addLamp(tx: number, ty: number): void {
    const x = tx * TILE_SIZE + 8;
    const y = ty * TILE_SIZE + 8;
    this.streetLamps.push({ x, y });
    this.props.push({ kind: 'lamp', x, y, angle: 0, colorVariant: 0 });
  }

  addCoverRect(x: number, y: number, w: number, h: number): void {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        this.setTile(xx, yy, TileKind.LOW_COVER);
        this.props.push({ kind: 'crate_stack', x: xx * 16 + 8, y: yy * 16 + 8, angle: 0, colorVariant: (xx + yy) & 3 });
      }
    }
  }

  addExtractZone(cx: number, cy: number, bonus: boolean, unlocked: boolean): void {
    this.extractCenters.push({
      x: cx * TILE_SIZE + TILE_SIZE * 0.5,
      y: cy * TILE_SIZE + TILE_SIZE * 0.5,
      bonus,
    });
    if (bonus && !unlocked) return;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.setTile(cx + dx, cy + dy, TileKind.EXTRACT_ZONE);
      }
    }
  }

  setBeacon(tx: number, ty: number): void {
    this.beaconTile = {
      tx,
      ty,
      x: tx * TILE_SIZE + TILE_SIZE * 0.5,
      y: ty * TILE_SIZE + TILE_SIZE * 0.5,
    };
    this.setTile(tx, ty, TileKind.REVIVE_BEACON);
  }
}

const LOOT_TABLES: Record<ContainerArchetype, { itemId: string; min: number; max: number; weight: number }[]> = {
  kitchen: [
    { itemId: 'scrap', min: 1, max: 3, weight: 28 },
    { itemId: 'bandage', min: 1, max: 2, weight: 20 },
    { itemId: 'med_parts', min: 1, max: 2, weight: 16 },
    { itemId: 'lockpick', min: 1, max: 1, weight: 12 },
    { itemId: 'ammo_pistol', min: 5, max: 10, weight: 14 },
    { itemId: 'flare', min: 1, max: 1, weight: 8 },
    { itemId: 'battery_cell', min: 1, max: 1, weight: 8 },
  ],
  med: [
    { itemId: 'med_parts', min: 2, max: 4, weight: 32 },
    { itemId: 'bandage', min: 1, max: 2, weight: 24 },
    { itemId: 'medkit', min: 1, max: 1, weight: 14 },
    { itemId: 'stim', min: 1, max: 1, weight: 16 },
    { itemId: 'electronics', min: 1, max: 2, weight: 10 },
    { itemId: 'battery_cell', min: 1, max: 1, weight: 8 },
  ],
  armory: [
    { itemId: 'ammo_pistol', min: 6, max: 14, weight: 24 },
    { itemId: 'weapon_parts', min: 1, max: 3, weight: 22 },
    { itemId: 'ammo_shotgun', min: 3, max: 6, weight: 16 },
    { itemId: 'ammo_rifle', min: 8, max: 16, weight: 14 },
    { itemId: 'pistol', min: 1, max: 1, weight: 6 },
    { itemId: 'jacket', min: 1, max: 1, weight: 5 },
    { itemId: 'pp_kedr', min: 1, max: 1, weight: 5 },
    { itemId: 'silenced_pistol', min: 1, max: 1, weight: 4 },
    { itemId: 'aksu', min: 1, max: 1, weight: 3 },
  ],
  industrial: [
    { itemId: 'scrap', min: 2, max: 5, weight: 30 },
    { itemId: 'electronics', min: 1, max: 3, weight: 26 },
    { itemId: 'weapon_parts', min: 1, max: 3, weight: 18 },
    { itemId: 'battery_cell', min: 1, max: 1, weight: 12 },
    { itemId: 'flare', min: 1, max: 2, weight: 10 },
    { itemId: 'lockpick', min: 1, max: 2, weight: 8 },
  ],
  death_bag: [],
};

function rollLootItem(kind: ContainerArchetype, rng: Rng): InventoryEntry {
  const table = LOOT_TABLES[kind];
  let total = 0;
  for (const row of table) total += row.weight;
  let roll = rng.next() * total;
  for (const row of table) {
    roll -= row.weight;
    if (roll <= 0) {
      const entry: InventoryEntry = { itemId: row.itemId, qty: rng.int(row.min, row.max) };
      if (row.itemId === 'pistol' || row.itemId === 'silenced_pistol') entry.ammoInMag = 6;
      if (row.itemId === 'pp_kedr') entry.ammoInMag = 14;
      if (row.itemId === 'aksu') entry.ammoInMag = 20;
      if (row.itemId === 'jacket') entry.durability = 70;
      return entry;
    }
  }
  return { itemId: 'scrap', qty: 2 };
}

export function buildDistrictMap(
  districtId: DistrictId,
  raidSeed: number,
  extraExtractUnlocked: boolean,
): DistrictMap {
  const rng = new Rng(raidSeed ^ (districtId.charCodeAt(0) * 997 + districtId.length * 131));
  const b = new MapBuilder();
  b.addBorderWalls();

  let spawnPoints: { x: number; y: number }[] = [];
  let indoorPools: { tx: number; ty: number }[] = [];
  let yardPools: { tx: number; ty: number }[] = [];
  let mutantPools: { tx: number; ty: number }[] = [];

  if (districtId === 'suburb_01') {
    spawnPoints = [
      { x: 5 * 16 + 8, y: 57 * 16 + 8 },
      { x: 7 * 16 + 8, y: 57 * 16 + 8 },
      { x: 5 * 16 + 8, y: 59 * 16 + 8 },
      { x: 7 * 16 + 8, y: 59 * 16 + 8 },
    ];
    b.addBuilding(0, 'Жилой дом №1', 10, 38, 14, 12, [{ tx: 14, ty: 49 }, { tx: 23, ty: 43 }], [{ tx: 10, ty: 42 }, { tx: 18, ty: 38 }],
      [{ x1: 16, y1: 39, x2: 16, y2: 48, doorAt: { tx: 16, ty: 44 } }],
      [{ tx: 12, ty: 41, kind: 'sofa' }, { tx: 19, ty: 41, kind: 'bed' }, { tx: 20, ty: 46, kind: 'table' }], rng);
    b.addBuilding(1, 'Аптека «Заря»', 8, 10, 16, 13, [{ tx: 15, ty: 22 }, { tx: 23, ty: 15 }], [{ tx: 11, ty: 22 }, { tx: 8, ty: 16 }],
      [{ x1: 15, y1: 11, x2: 15, y2: 21, doorAt: { tx: 15, ty: 16, locked: true } }],
      [{ tx: 10, ty: 13, kind: 'med_cabinet' }, { tx: 18, ty: 13, kind: 'table' }, { tx: 19, ty: 19, kind: 'med_cabinet' }], rng);
    b.addBuilding(2, 'Коттедж с гаражом', 38, 8, 18, 15, [{ tx: 38, ty: 15 }, { tx: 46, ty: 22, lockedChance: 0.7 }], [{ tx: 42, ty: 8 }, { tx: 55, ty: 14 }],
      [{ x1: 47, y1: 9, x2: 47, y2: 21, doorAt: { tx: 47, ty: 16, locked: true } }],
      [{ tx: 41, ty: 12, kind: 'sofa' }, { tx: 42, ty: 18, kind: 'bed' }, { tx: 51, ty: 12, kind: 'crate_stack' }], rng);
    b.addBuilding(3, 'Гараж-СТО', 38, 36, 16, 14, [{ tx: 38, ty: 42 }, { tx: 45, ty: 36 }], [{ tx: 53, ty: 41 }, { tx: 46, ty: 49 }],
      [{ x1: 46, y1: 37, x2: 46, y2: 48, doorAt: { tx: 46, ty: 43 } }],
      [{ tx: 41, ty: 40, kind: 'crate_stack' }, { tx: 49, ty: 40, kind: 'table' }, { tx: 49, ty: 46, kind: 'crate_stack' }], rng);

    b.addVehicle(27, 24, true, 'car', 0);
    b.addVehicle(29, 44, false, 'car', 1);
    b.addVehicle(18, 28, true, 'truck', 2);
    b.addVehicle(48, 28, false, 'car', 3);
    for (const [tx, ty] of [[6, 30], [26, 10], [35, 18], [58, 22], [35, 50], [16, 55]]) {
      b.addTree(tx, ty, 'tree');
    }
    for (const [tx, ty] of [[28, 30], [16, 26], [42, 27], [30, 50], [32, 12]]) {
      b.addLamp(tx, ty);
    }

    b.setBeacon(31, 31);
    b.addExtractZone(57, 6, false, true);
    b.addExtractZone(57, 57, false, true);
    b.addExtractZone(5, 6, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 12, ty: 45, kind: 'kitchen' }, { tx: 21, ty: 41, kind: 'kitchen' }, { tx: 21, ty: 47, kind: 'industrial' },
      { tx: 10, ty: 19, kind: 'med' }, { tx: 12, ty: 12, kind: 'med' }, { tx: 20, ty: 12, kind: 'med' },
      { tx: 21, ty: 20, kind: 'kitchen' }, { tx: 40, ty: 10, kind: 'kitchen' }, { tx: 43, ty: 20, kind: 'industrial' },
      { tx: 52, ty: 11, kind: 'armory' }, { tx: 52, ty: 20, kind: 'armory' }, { tx: 41, ty: 46, kind: 'industrial' },
      { tx: 51, ty: 38, kind: 'industrial' }, { tx: 51, ty: 46, kind: 'armory' },
    ];
    indoorPools = [
      { tx: 13, ty: 44 }, { tx: 20, ty: 44 }, { tx: 11, ty: 15 }, { tx: 19, ty: 16 },
      { tx: 42, ty: 14 }, { tx: 50, ty: 15 }, { tx: 42, ty: 44 }, { tx: 50, ty: 43 },
      { tx: 18, ty: 42 }, { tx: 21, ty: 16 }, { tx: 45, ty: 12 }, { tx: 44, ty: 40 },
    ];
    yardPools = [
      { tx: 28, ty: 19 }, { tx: 34, ty: 25 }, { tx: 30, ty: 52 },
      { tx: 56, ty: 31 }, { tx: 26, ty: 36 }, { tx: 34, ty: 12 },
    ];
    mutantPools = [{ tx: 52, ty: 28 }, { tx: 45, ty: 54 }];
  } else if (districtId === 'clinic_01') {
    spawnPoints = [
      { x: 5 * 16 + 8, y: 5 * 16 + 8 },
      { x: 7 * 16 + 8, y: 5 * 16 + 8 },
      { x: 5 * 16 + 8, y: 7 * 16 + 8 },
      { x: 7 * 16 + 8, y: 7 * 16 + 8 },
    ];
    // Large central Hospital Wing + Lab + Morgue
    b.addBuilding(0, 'Приёмный покой', 14, 14, 22, 16, [{ tx: 14, ty: 21 }, { tx: 24, ty: 29 }, { tx: 35, ty: 21 }],
      [{ tx: 19, ty: 14 }, { tx: 30, ty: 14 }, { tx: 19, ty: 29 }],
      [{ x1: 24, y1: 15, x2: 24, y2: 28, doorAt: { tx: 24, ty: 21, locked: true } }],
      [{ tx: 17, ty: 17, kind: 'bed' }, { tx: 17, ty: 24, kind: 'bed' }, { tx: 28, ty: 17, kind: 'med_cabinet' }, { tx: 31, ty: 25, kind: 'table' }], rng);
    b.addBuilding(1, 'Лаборатория', 40, 12, 16, 15, [{ tx: 40, ty: 19 }, { tx: 47, ty: 26 }],
      [{ tx: 48, ty: 12 }, { tx: 55, ty: 20 }],
      [{ x1: 48, y1: 13, x2: 48, y2: 25, doorAt: { tx: 48, ty: 19, locked: true } }],
      [{ tx: 43, ty: 16, kind: 'med_cabinet' }, { tx: 52, ty: 16, kind: 'table' }, { tx: 52, ty: 22, kind: 'med_cabinet' }], rng);
    b.addBuilding(2, 'Склад медикаментов', 14, 38, 18, 15, [{ tx: 22, ty: 38 }, { tx: 31, ty: 45 }],
      [{ tx: 14, ty: 44 }, { tx: 22, ty: 52 }],
      [{ x1: 22, y1: 39, x2: 22, y2: 51, doorAt: { tx: 22, ty: 46 } }],
      [{ tx: 17, ty: 42, kind: 'crate_stack' }, { tx: 18, ty: 49, kind: 'med_cabinet' }, { tx: 27, ty: 42, kind: 'bed' }], rng);

    b.addVehicle(10, 32, false, 'ambulance', 0);
    b.addVehicle(36, 36, true, 'ambulance', 1);
    b.addVehicle(45, 44, true, 'car', 2);
    for (const [tx, ty] of [[8, 16], [8, 48], [56, 36], [38, 54], [54, 52]]) b.addTree(tx, ty, 'tree');
    for (const [tx, ty] of [[12, 12], [38, 30], [28, 34], [50, 30]]) b.addLamp(tx, ty);

    b.setBeacon(33, 33);
    b.addExtractZone(57, 57, false, true);
    b.addExtractZone(6, 57, false, true);
    b.addExtractZone(57, 6, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 16, ty: 26, kind: 'med' }, { tx: 21, ty: 17, kind: 'med' }, { tx: 27, ty: 26, kind: 'med' },
      { tx: 32, ty: 17, kind: 'med' }, { tx: 42, ty: 23, kind: 'med' }, { tx: 52, ty: 19, kind: 'armory' },
      { tx: 51, ty: 14, kind: 'med' }, { tx: 16, ty: 45, kind: 'industrial' }, { tx: 17, ty: 50, kind: 'med' },
      { tx: 26, ty: 49, kind: 'med' }, { tx: 28, ty: 40, kind: 'kitchen' }, { tx: 44, ty: 14, kind: 'industrial' },
      { tx: 42, ty: 14, kind: 'med' }, { tx: 20, ty: 26, kind: 'med' },
    ];
    indoorPools = [
      { tx: 19, ty: 21 }, { tx: 29, ty: 21 }, { tx: 44, ty: 20 }, { tx: 51, ty: 21 },
      { tx: 19, ty: 45 }, { tx: 27, ty: 46 }, { tx: 21, ty: 19 }, { tx: 31, ty: 22 },
      { tx: 45, ty: 16 }, { tx: 25, ty: 43 }, { tx: 17, ty: 22 }, { tx: 29, ty: 18 },
    ];
    yardPools = [{ tx: 37, ty: 31 }, { tx: 52, ty: 38 }, { tx: 10, ty: 38 }, { tx: 34, ty: 50 }, { tx: 40, ty: 46 }];
    mutantPools = [{ tx: 46, ty: 36 }, { tx: 28, ty: 34 }];
  } else if (districtId === 'depot_01') {
    spawnPoints = [
      { x: 4 * 16 + 8, y: 30 * 16 + 8 },
      { x: 4 * 16 + 8, y: 32 * 16 + 8 },
      { x: 6 * 16 + 8, y: 30 * 16 + 8 },
      { x: 6 * 16 + 8, y: 32 * 16 + 8 },
    ];
    b.addBuilding(0, 'КПП Охраны', 10, 24, 11, 14, [{ tx: 10, ty: 31 }, { tx: 20, ty: 31 }], [{ tx: 15, ty: 24 }, { tx: 15, ty: 37 }],
      [{ x1: 15, y1: 25, x2: 15, y2: 36, doorAt: { tx: 15, ty: 28, locked: true } }],
      [{ tx: 12, ty: 27, kind: 'table' }, { tx: 18, ty: 34, kind: 'crate_stack' }], rng);
    b.addBuilding(1, 'Ангар «Север»', 26, 7, 26, 15, [{ tx: 26, ty: 14 }, { tx: 39, ty: 21 }, { tx: 51, ty: 14 }], [{ tx: 33, ty: 7 }, { tx: 45, ty: 7 }],
      [{ x1: 39, y1: 8, x2: 39, y2: 20, doorAt: { tx: 39, ty: 13 } }],
      [{ tx: 30, ty: 11, kind: 'crate_stack' }, { tx: 31, ty: 17, kind: 'crate_stack' }, { tx: 43, ty: 11, kind: 'crate_stack' }, { tx: 47, ty: 17, kind: 'table' }], rng);
    b.addBuilding(2, 'Медблок С-7', 14, 44, 16, 13, [{ tx: 21, ty: 44 }, { tx: 29, ty: 50, lockedChance: 0.6 }], [{ tx: 14, ty: 50 }, { tx: 22, ty: 56 }],
      [{ x1: 22, y1: 45, x2: 22, y2: 55, doorAt: { tx: 22, ty: 51, locked: true } }],
      [{ tx: 17, ty: 47, kind: 'bed' }, { tx: 25, ty: 47, kind: 'med_cabinet' }, { tx: 26, ty: 53, kind: 'table' }], rng);
    b.addBuilding(3, 'Рембокс', 38, 38, 18, 16, [{ tx: 38, ty: 45 }, { tx: 47, ty: 38 }], [{ tx: 55, ty: 45 }, { tx: 47, ty: 53 }],
      [{ x1: 47, y1: 39, x2: 47, y2: 52, doorAt: { tx: 47, ty: 46 } }],
      [{ tx: 41, ty: 42, kind: 'crate_stack' }, { tx: 42, ty: 50, kind: 'table' }, { tx: 51, ty: 42, kind: 'crate_stack' }], rng);

    b.addVehicle(27, 28, true, 'truck', 0);
    b.addVehicle(44, 26, true, 'truck', 1);
    b.addCoverRect(35, 32, 2, 2);
    b.addCoverRect(23, 19, 2, 1);
    for (const [tx, ty] of [[24, 30], [39, 25], [32, 36], [52, 26]]) b.addLamp(tx, ty);

    b.setBeacon(32, 30);
    b.addExtractZone(58, 12, false, true);
    b.addExtractZone(58, 31, false, true);
    b.addExtractZone(32, 58, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 12, ty: 34, kind: 'armory' }, { tx: 18, ty: 27, kind: 'armory' }, { tx: 18, ty: 35, kind: 'industrial' },
      { tx: 29, ty: 19, kind: 'industrial' }, { tx: 35, ty: 18, kind: 'industrial' }, { tx: 43, ty: 18, kind: 'industrial' },
      { tx: 49, ty: 10, kind: 'armory' }, { tx: 49, ty: 19, kind: 'industrial' }, { tx: 16, ty: 53, kind: 'med' },
      { tx: 19, ty: 47, kind: 'med' }, { tx: 27, ty: 47, kind: 'med' }, { tx: 27, ty: 54, kind: 'industrial' },
      { tx: 41, ty: 51, kind: 'industrial' }, { tx: 52, ty: 41, kind: 'armory' }, { tx: 53, ty: 51, kind: 'industrial' },
    ];
    indoorPools = [
      { tx: 13, ty: 30 }, { tx: 31, ty: 14 }, { tx: 45, ty: 14 }, { tx: 48, ty: 16 },
      { tx: 19, ty: 51 }, { tx: 25, ty: 50 }, { tx: 43, ty: 45 }, { tx: 51, ty: 46 },
      { tx: 33, ty: 15 }, { tx: 41, ty: 48 },
    ];
    yardPools = [{ tx: 25, ty: 35 }, { tx: 39, ty: 28 }, { tx: 52, ty: 31 }, { tx: 23, ty: 12 }, { tx: 35, ty: 44 }, { tx: 48, ty: 32 }];
    mutantPools = [{ tx: 46, ty: 24 }, { tx: 50, ty: 45 }, { tx: 35, ty: 20 }];
  } else {
    // checkpoint_01 — Блокпост «Север»
    spawnPoints = [
      { x: 30 * 16 + 8, y: 57 * 16 + 8 },
      { x: 32 * 16 + 8, y: 57 * 16 + 8 },
      { x: 30 * 16 + 8, y: 59 * 16 + 8 },
      { x: 32 * 16 + 8, y: 59 * 16 + 8 },
    ];
    b.addBuilding(0, 'Штабной бункер', 12, 12, 16, 14, [{ tx: 19, ty: 25 }, { tx: 27, ty: 18, lockedChance: 0.8 }], [{ tx: 16, ty: 12 }],
      [{ x1: 20, y1: 13, x2: 20, y2: 24, doorAt: { tx: 20, ty: 18, locked: true } }],
      [{ tx: 15, ty: 16, kind: 'table' }, { tx: 23, ty: 15, kind: 'crate_stack' }, { tx: 24, ty: 22, kind: 'bed' }], rng);
    b.addBuilding(1, 'Арсенал КПП', 38, 10, 16, 14, [{ tx: 38, ty: 17 }, { tx: 46, ty: 23 }], [{ tx: 44, ty: 10 }, { tx: 53, ty: 16 }],
      [{ x1: 46, y1: 11, x2: 46, y2: 22, doorAt: { tx: 46, ty: 16, locked: true } }],
      [{ tx: 41, ty: 14, kind: 'crate_stack' }, { tx: 50, ty: 14, kind: 'crate_stack' }, { tx: 50, ty: 20, kind: 'table' }], rng);
    b.addBuilding(2, 'Казарма', 10, 36, 14, 14, [{ tx: 23, ty: 42 }, { tx: 17, ty: 36 }], [{ tx: 10, ty: 42 }],
      [{ x1: 17, y1: 37, x2: 17, y2: 48, doorAt: { tx: 17, ty: 43 } }],
      [{ tx: 12, ty: 40, kind: 'bed' }, { tx: 12, ty: 46, kind: 'bed' }, { tx: 20, ty: 46, kind: 'table' }], rng);
    b.addBuilding(3, 'Медпалатка', 40, 36, 14, 13, [{ tx: 40, ty: 42 }, { tx: 47, ty: 36 }], [{ tx: 53, ty: 42 }],
      [],
      [{ tx: 44, ty: 40, kind: 'bed' }, { tx: 49, ty: 40, kind: 'med_cabinet' }, { tx: 49, ty: 45, kind: 'bed' }], rng);

    b.addVehicle(27, 30, true, 'truck', 0);
    b.addVehicle(34, 45, false, 'truck', 1);
    b.addVehicle(29, 18, true, 'car', 2);
    b.addCoverRect(27, 40, 3, 1);
    b.addCoverRect(33, 24, 3, 1);
    for (const [tx, ty] of [[6, 20], [58, 28], [6, 52], [58, 52]]) b.addTree(tx, ty, 'tree');
    for (const [tx, ty] of [[31, 48], [31, 28], [22, 30], [42, 30], [32, 12]]) b.addLamp(tx, ty);

    b.setBeacon(31, 34);
    b.addExtractZone(6, 6, false, true);
    b.addExtractZone(57, 6, false, true);
    b.addExtractZone(57, 57, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 14, ty: 22, kind: 'armory' }, { tx: 24, ty: 14, kind: 'armory' }, { tx: 24, ty: 23, kind: 'industrial' },
      { tx: 40, ty: 21, kind: 'armory' }, { tx: 51, ty: 12, kind: 'armory' }, { tx: 51, ty: 21, kind: 'armory' },
      { tx: 12, ty: 38, kind: 'kitchen' }, { tx: 21, ty: 39, kind: 'armory' }, { tx: 21, ty: 47, kind: 'industrial' },
      { tx: 42, ty: 46, kind: 'med' }, { tx: 51, ty: 38, kind: 'med' }, { tx: 51, ty: 46, kind: 'med' },
      { tx: 14, ty: 14, kind: 'armory' }, { tx: 42, ty: 12, kind: 'industrial' },
    ];
    indoorPools = [
      { tx: 16, ty: 19 }, { tx: 24, ty: 18 }, { tx: 42, ty: 17 }, { tx: 49, ty: 17 },
      { tx: 14, ty: 43 }, { tx: 20, ty: 42 }, { tx: 45, ty: 42 }, { tx: 48, ty: 44 },
      { tx: 18, ty: 22 }, { tx: 44, ty: 20 }, { tx: 19, ty: 45 }, { tx: 46, ty: 39 },
    ];
    yardPools = [{ tx: 28, ty: 25 }, { tx: 36, ty: 29 }, { tx: 32, ty: 42 }, { tx: 26, ty: 35 }, { tx: 50, ty: 30 }, { tx: 12, ty: 29 }];
    mutantPools = [{ tx: 31, ty: 15 }, { tx: 34, ty: 32 }, { tx: 48, ty: 28 }];
  }

  const cfg = DISTRICTS[districtId];
  const shuffledLoot = rng.shuffle([...b.lootPool]).slice(0, Math.min(cfg.containerCount, b.lootPool.length));
  const containers: MapContainerDef[] = shuffledLoot.map((spec, idx) => {
    const count = rng.int(2, 4);
    const items: (InventoryEntry | null)[] = [];
    for (let i = 0; i < count; i++) items.push(rollLootItem(spec.kind, rng));
    return {
      id: idx + 1,
      tx: spec.tx,
      ty: spec.ty,
      x: spec.tx * TILE_SIZE + TILE_SIZE * 0.5,
      y: spec.ty * TILE_SIZE + TILE_SIZE * 0.5,
      kind: spec.kind,
      locked: false,
      items,
    };
  });

  const enemySpawns: EnemySpawnPoint[] = [];
  const pushSpawns = (pool: { tx: number; ty: number }[], count: number, kind: EnemyKind) => {
    const shuffled = rng.shuffle([...pool]);
    for (let i = 0; i < Math.min(count, shuffled.length); i++) {
      const p = shuffled[i];
      enemySpawns.push({
        tx: p.tx,
        ty: p.ty,
        x: p.tx * TILE_SIZE + TILE_SIZE * 0.5,
        y: p.ty * TILE_SIZE + TILE_SIZE * 0.5,
        kind,
      });
    }
  };

  pushSpawns(indoorPools, cfg.enemyCounts.infected, 'infected');
  pushSpawns(indoorPools.slice(3).concat(yardPools), cfg.enemyCounts.runner, 'runner');
  pushSpawns(yardPools, cfg.enemyCounts.beast, 'beast');
  pushSpawns(mutantPools, cfg.enemyCounts.mutant, 'mutant');

  return {
    districtId,
    tiles: b.tiles,
    buildingIds: b.buildingIds,
    spawnPoints,
    extractCenters: b.extractCenters,
    beaconTile: b.beaconTile,
    containers,
    enemySpawns,
    buildings: b.buildings,
    props: b.props,
    streetLamps: b.streetLamps,
  };
}

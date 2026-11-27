import {
  DISTRICTS,
  MAP_SIZE,
  TILE_SIZE,
  TileKind,
  type ContainerArchetype,
  type DistrictId,
  type EnemyKind,
  type InventoryEntry,
} from '../../protocol';
import { Rng } from '../rng';
import type { BaseWorldProp } from './baseHubMap';
import { rollLootItem } from './lootTables';

export type WorldProp = BaseWorldProp;

export interface MapContainerDef {
  id: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  kind: ContainerArchetype;
  locked: boolean;
  lockLevel?: number;
  items: (InventoryEntry | null)[];
}

export interface EnemySpawnPoint {
  tx: number;
  ty: number;
  x: number;
  y: number;
  kind: EnemyKind;
  isBossGuard?: boolean;
}

export interface RadZoneDef {
  x: number;
  y: number;
  radiusPx: number;
  radPerSec: number;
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
  bossSpawn: { tx: number; ty: number; x: number; y: number; kind: EnemyKind } | null;
  airdropSpot: { tx: number; ty: number; x: number; y: number };
  radZones: RadZoneDef[];
  buildings: { id: number; name: string; x: number; y: number; w: number; h: number }[];
  props: WorldProp[];
  streetLamps: { x: number; y: number }[];
}

interface DoorPlacement {
  tx: number;
  ty: number;
  lockedChance?: number;
  keycard?: boolean;
}

interface LootSpec {
  tx: number;
  ty: number;
  kind: ContainerArchetype;
  lockLevel?: number;
}

const pt = (tx: number, ty: number) => ({
  tx,
  ty,
  x: tx * TILE_SIZE + TILE_SIZE * 0.5,
  y: ty * TILE_SIZE + TILE_SIZE * 0.5,
});

class MapBuilder {
  tiles = new Uint8Array(MAP_SIZE * MAP_SIZE);
  buildingIds = new Int16Array(MAP_SIZE * MAP_SIZE);
  buildings: { id: number; name: string; x: number; y: number; w: number; h: number }[] = [];
  extractCenters: { x: number; y: number; bonus: boolean }[] = [];
  beaconTile = pt(39, 39);
  lootPool: LootSpec[] = [];
  props: WorldProp[] = [];
  streetLamps: { x: number; y: number }[] = [];
  radZones: RadZoneDef[] = [];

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

  addRoadBand(x1: number, y1: number, x2: number, y2: number): void {
    for (let y = Math.max(1, y1); y <= Math.min(MAP_SIZE - 2, y2); y++) {
      for (let x = Math.max(1, x1); x <= Math.min(MAP_SIZE - 2, x2); x++) {
        if (this.tiles[y * MAP_SIZE + x] === TileKind.FLOOR_EXT) {
          this.setTile(x, y, TileKind.ROAD);
        }
      }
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
    internalWalls: { x1: number; y1: number; x2: number; y2: number; doorAt?: DoorPlacement }[],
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
        const tile = iw.doorAt.keycard
          ? TileKind.DOOR_KEYCARD
          : iw.doorAt.lockedChance && rng.next() < iw.doorAt.lockedChance
            ? TileKind.DOOR_LOCKED
            : TileKind.DOOR_CLOSED;
        this.setTile(iw.doorAt.tx, iw.doorAt.ty, tile, id);
      }
    }
    for (const d of doors) {
      const tile = d.keycard
        ? TileKind.DOOR_KEYCARD
        : d.lockedChance && rng.next() < d.lockedChance
          ? TileKind.DOOR_LOCKED
          : TileKind.DOOR_CLOSED;
      this.setTile(d.tx, d.ty, tile, id);
    }
    for (const w of windows) {
      this.setTile(w.tx, w.ty, TileKind.WINDOW, id);
    }
    for (const f of furniture) {
      this.setTile(f.tx, f.ty, TileKind.LOW_COVER, id);
      this.props.push({
        kind: f.kind ?? 'table',
        x: f.tx * TILE_SIZE + TILE_SIZE * 0.5,
        y: f.ty * TILE_SIZE + TILE_SIZE * 0.5,
        angle: 0,
        colorVariant: (f.tx + f.ty) & 3,
      });
    }
  }

  addVehicle(tx: number, ty: number, horizontal: boolean, kind: 'car' | 'ambulance' | 'truck', variant = 0): void {
    if (horizontal) {
      this.setTile(tx, ty, TileKind.LOW_COVER);
      this.setTile(tx + 1, ty, TileKind.LOW_COVER);
      this.props.push({
        kind,
        x: (tx + 1) * TILE_SIZE,
        y: ty * TILE_SIZE + TILE_SIZE * 0.5,
        angle: 0,
        colorVariant: variant,
      });
    } else {
      this.setTile(tx, ty, TileKind.LOW_COVER);
      this.setTile(tx, ty + 1, TileKind.LOW_COVER);
      this.props.push({
        kind,
        x: tx * TILE_SIZE + TILE_SIZE * 0.5,
        y: (ty + 1) * TILE_SIZE,
        angle: Math.PI / 2,
        colorVariant: variant,
      });
    }
  }

  addTree(tx: number, ty: number, kind: 'tree' | 'bush' = 'tree'): void {
    if (kind === 'tree') this.setTile(tx, ty, TileKind.LOW_COVER);
    this.props.push({
      kind,
      x: tx * TILE_SIZE + TILE_SIZE * 0.5,
      y: ty * TILE_SIZE + TILE_SIZE * 0.5,
      angle: 0,
      colorVariant: (tx + ty) & 3,
    });
  }

  addLamp(tx: number, ty: number): void {
    const p = pt(tx, ty);
    this.streetLamps.push({ x: p.x, y: p.y });
    this.props.push({ kind: 'lamp', x: p.x, y: p.y, angle: 0, colorVariant: 0 });
  }

  addCoverRect(x: number, y: number, w: number, h: number): void {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        this.setTile(xx, yy, TileKind.LOW_COVER);
        this.props.push({
          kind: 'crate_stack',
          x: xx * TILE_SIZE + TILE_SIZE * 0.5,
          y: yy * TILE_SIZE + TILE_SIZE * 0.5,
          angle: 0,
          colorVariant: (xx + yy) & 3,
        });
      }
    }
  }

  addExtractZone(cx: number, cy: number, bonus: boolean, unlocked: boolean): void {
    const c = pt(cx, cy);
    this.extractCenters.push({ x: c.x, y: c.y, bonus });
    if (bonus && !unlocked) return;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.setTile(cx + dx, cy + dy, TileKind.EXTRACT_ZONE);
      }
    }
  }

  setBeacon(tx: number, ty: number): void {
    this.beaconTile = pt(tx, ty);
    this.setTile(tx, ty, TileKind.REVIVE_BEACON);
  }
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
  let bossSpawn: DistrictMap['bossSpawn'] = null;
  let airdropSpot = pt(40, 40);

  if (districtId === 'suburb_01') {
    b.addRoadBand(36, 2, 43, 77);
    b.addRoadBand(2, 36, 77, 43);
    spawnPoints = [pt(6, 72), pt(8, 72), pt(6, 74), pt(8, 74)].map(({ x, y }) => ({ x, y }));

    b.addBuilding(0, 'Жилой дом №1', 12, 47, 16, 14, [{ tx: 19, ty: 60 }, { tx: 27, ty: 53 }], [{ tx: 12, ty: 53 }, { tx: 22, ty: 47 }],
      [{ x1: 20, y1: 48, x2: 20, y2: 59, doorAt: { tx: 20, ty: 54 } }],
      [{ tx: 15, ty: 50, kind: 'sofa' }, { tx: 23, ty: 50, kind: 'bed' }, { tx: 24, ty: 56, kind: 'table' }], rng);

    b.addBuilding(1, 'Аптека «Заря»', 10, 12, 18, 15, [{ tx: 19, ty: 26 }, { tx: 27, ty: 19 }], [{ tx: 14, ty: 26 }, { tx: 10, ty: 19 }],
      [{ x1: 19, y1: 13, x2: 19, y2: 25, doorAt: { tx: 19, ty: 19, lockedChance: 0.7 } }],
      [{ tx: 13, ty: 16, kind: 'med_cabinet' }, { tx: 23, ty: 16, kind: 'table' }, { tx: 24, ty: 23, kind: 'med_cabinet' }], rng);

    b.addBuilding(2, 'Коттедж с гаражом', 48, 10, 20, 17, [{ tx: 48, ty: 18 }, { tx: 57, ty: 26, lockedChance: 0.7 }], [{ tx: 53, ty: 10 }, { tx: 67, ty: 17 }],
      [{ x1: 58, y1: 11, x2: 58, y2: 25, doorAt: { tx: 58, ty: 18, lockedChance: 1 } }],
      [{ tx: 51, ty: 14, kind: 'sofa' }, { tx: 52, ty: 22, kind: 'bed' }, { tx: 63, ty: 14, kind: 'crate_stack' }], rng);

    b.addBuilding(3, 'Автосервис СТО', 48, 46, 18, 16, [{ tx: 48, ty: 53 }, { tx: 56, ty: 46 }], [{ tx: 65, ty: 53 }, { tx: 57, ty: 61 }],
      [{ x1: 57, y1: 47, x2: 57, y2: 60, doorAt: { tx: 57, ty: 54 } }],
      [{ tx: 51, ty: 50, kind: 'crate_stack' }, { tx: 60, ty: 50, kind: 'table' }, { tx: 61, ty: 58, kind: 'crate_stack' }], rng);

    b.addVehicle(34, 30, true, 'car', 0);
    b.addVehicle(37, 56, false, 'car', 1);
    b.addVehicle(24, 35, true, 'truck', 2);
    b.addVehicle(59, 34, false, 'car', 3);
    for (const [tx, ty] of [[7, 34], [32, 12], [45, 22], [72, 27], [45, 65], [19, 69], [31, 65], [70, 68]]) {
      b.addTree(tx, ty, 'tree');
    }
    for (const [tx, ty] of [[35, 35], [20, 32], [53, 33], [37, 62], [41, 16]]) {
      b.addLamp(tx, ty);
    }

    b.setBeacon(39, 39);
    b.addExtractZone(73, 7, false, true);
    b.addExtractZone(73, 73, false, true);
    b.addExtractZone(7, 7, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 14, ty: 56, kind: 'kitchen' }, { tx: 24, ty: 52, kind: 'kitchen' }, { tx: 25, ty: 58, kind: 'industrial' },
      { tx: 13, ty: 22, kind: 'med' }, { tx: 15, ty: 15, kind: 'med' }, { tx: 24, ty: 14, kind: 'med' },
      { tx: 25, ty: 24, kind: 'kitchen' }, { tx: 50, ty: 12, kind: 'kitchen' }, { tx: 54, ty: 24, kind: 'industrial' },
      { tx: 64, ty: 13, kind: 'armory' }, { tx: 64, ty: 23, kind: 'safe', lockLevel: 1 }, { tx: 51, ty: 58, kind: 'industrial' },
      { tx: 63, ty: 49, kind: 'industrial' }, { tx: 62, ty: 59, kind: 'armory' }, { tx: 16, ty: 49, kind: 'kitchen' },
      { tx: 55, ty: 56, kind: 'industrial' },
    ];
    indoorPools = [
      { tx: 16, ty: 54 }, { tx: 23, ty: 54 }, { tx: 14, ty: 19 }, { tx: 23, ty: 19 },
      { tx: 53, ty: 17 }, { tx: 62, ty: 19 }, { tx: 52, ty: 54 }, { tx: 62, ty: 53 },
    ];
    yardPools = [
      { tx: 34, ty: 24 }, { tx: 42, ty: 31 }, { tx: 37, ty: 65 },
      { tx: 70, ty: 39 }, { tx: 32, ty: 45 }, { tx: 43, ty: 14 },
    ];
    mutantPools = [{ tx: 64, ty: 35 }, { tx: 56, ty: 68 }];
  } else if (districtId === 'clinic_01') {
    b.addRoadBand(10, 2, 16, 77);
    b.addRoadBand(2, 34, 77, 41);
    spawnPoints = [pt(6, 6), pt(8, 6), pt(6, 8), pt(8, 8)].map(({ x, y }) => ({ x, y }));

    b.addBuilding(0, 'Приёмный покой', 20, 14, 24, 18, [{ tx: 20, ty: 22 }, { tx: 31, ty: 31 }, { tx: 43, ty: 22 }],
      [{ tx: 25, ty: 14 }, { tx: 36, ty: 14 }, { tx: 25, ty: 31 }],
      [{ x1: 31, y1: 15, x2: 31, y2: 30, doorAt: { tx: 31, ty: 23, lockedChance: 0.7 } }],
      [{ tx: 23, ty: 18, kind: 'bed' }, { tx: 23, ty: 26, kind: 'bed' }, { tx: 35, ty: 18, kind: 'med_cabinet' }, { tx: 39, ty: 27, kind: 'table' }], rng);

    b.addBuilding(1, 'Секретная лаборатория', 50, 12, 18, 17, [{ tx: 50, ty: 20, keycard: true }, { tx: 58, ty: 28 }],
      [{ tx: 58, ty: 12 }, { tx: 67, ty: 21 }],
      [{ x1: 58, y1: 13, x2: 58, y2: 27, doorAt: { tx: 58, ty: 20, keycard: true } }],
      [{ tx: 53, ty: 16, kind: 'med_cabinet' }, { tx: 63, ty: 16, kind: 'table' }, { tx: 63, ty: 24, kind: 'med_cabinet' }], rng);

    b.addBuilding(2, 'Склад медикаментов', 20, 46, 20, 17, [{ tx: 28, ty: 46 }, { tx: 39, ty: 54 }],
      [{ tx: 20, ty: 53 }, { tx: 29, ty: 62 }],
      [{ x1: 29, y1: 47, x2: 29, y2: 61, doorAt: { tx: 29, ty: 54 } }],
      [{ tx: 23, ty: 50, kind: 'crate_stack' }, { tx: 24, ty: 59, kind: 'med_cabinet' }, { tx: 35, ty: 50, kind: 'bed' }], rng);

    b.addVehicle(13, 38, false, 'ambulance', 0);
    b.addVehicle(45, 36, true, 'ambulance', 1);
    b.addVehicle(56, 54, true, 'car', 2);
    for (const [tx, ty] of [[6, 22], [6, 58], [69, 44], [47, 68], [68, 64], [38, 8]]) b.addTree(tx, ty, 'tree');
    for (const [tx, ty] of [[15, 13], [46, 33], [33, 41], [62, 33], [15, 58]]) b.addLamp(tx, ty);

    b.radZones.push({ ...pt(58, 48), radiusPx: 260, radPerSec: 4.5 });
    b.radZones.push({ ...pt(36, 23), radiusPx: 180, radPerSec: 3.0 });

    const bossP = pt(37, 22);
    bossSpawn = { ...bossP, kind: 'boss_chemist' };
    airdropSpot = pt(56, 58);

    b.setBeacon(41, 41);
    b.addExtractZone(73, 73, false, true);
    b.addExtractZone(7, 73, false, true);
    b.addExtractZone(73, 7, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 22, ty: 28, kind: 'med' }, { tx: 27, ty: 17, kind: 'med' }, { tx: 34, ty: 28, kind: 'med' },
      { tx: 41, ty: 17, kind: 'boss_chest' }, { tx: 53, ty: 25, kind: 'safe', lockLevel: 2 }, { tx: 64, ty: 21, kind: 'armory' },
      { tx: 63, ty: 15, kind: 'med' }, { tx: 22, ty: 55, kind: 'industrial' }, { tx: 23, ty: 60, kind: 'med' },
      { tx: 34, ty: 59, kind: 'med' }, { tx: 36, ty: 49, kind: 'kitchen' }, { tx: 54, ty: 15, kind: 'industrial' },
      { tx: 52, ty: 14, kind: 'safe', lockLevel: 2 }, { tx: 25, ty: 28, kind: 'med' }, { tx: 65, ty: 26, kind: 'med' },
      { tx: 37, ty: 57, kind: 'industrial' },
    ];
    indoorPools = [
      { tx: 25, ty: 22 }, { tx: 37, ty: 24 }, { tx: 54, ty: 21 }, { tx: 63, ty: 22 },
      { tx: 24, ty: 54 }, { tx: 34, ty: 55 }, { tx: 26, ty: 19 }, { tx: 38, ty: 20 },
    ];
    yardPools = [{ tx: 46, ty: 38 }, { tx: 65, ty: 46 }, { tx: 13, ty: 47 }, { tx: 43, ty: 62 }, { tx: 50, ty: 57 }];
    mutantPools = [{ tx: 58, ty: 43 }, { tx: 35, ty: 42 }];
  } else if (districtId === 'depot_01') {
    b.addRoadBand(36, 2, 44, 77);
    b.addRoadBand(2, 40, 77, 46);
    spawnPoints = [pt(72, 69), pt(70, 69), pt(72, 71), pt(70, 71)].map(({ x, y }) => ({ x, y }));

    b.addBuilding(0, 'Ангар №1 (Склад-7)', 12, 10, 26, 20, [{ tx: 12, ty: 19 }, { tx: 24, ty: 29 }, { tx: 37, ty: 20 }],
      [{ tx: 19, ty: 10 }, { tx: 30, ty: 10 }, { tx: 12, ty: 25 }],
      [{ x1: 25, y1: 11, x2: 25, y2: 28, doorAt: { tx: 25, ty: 19, lockedChance: 0.7 } }],
      [{ tx: 16, ty: 14, kind: 'crate_stack' }, { tx: 16, ty: 22, kind: 'crate_stack' }, { tx: 31, ty: 14, kind: 'table' }, { tx: 33, ty: 25, kind: 'crate_stack' }], rng);

    b.addBuilding(1, 'Админкорпус КПП', 52, 10, 18, 16, [{ tx: 52, ty: 17, keycard: true }, { tx: 60, ty: 25 }],
      [{ tx: 60, ty: 10 }, { tx: 69, ty: 18 }],
      [{ x1: 60, y1: 11, x2: 60, y2: 24, doorAt: { tx: 60, ty: 17, lockedChance: 0.7 } }],
      [{ tx: 55, ty: 14, kind: 'table' }, { tx: 64, ty: 14, kind: 'med_cabinet' }, { tx: 64, ty: 22, kind: 'table' }], rng);

    b.addBuilding(2, 'Рембокс Техники', 14, 48, 22, 18, [{ tx: 24, ty: 48 }, { tx: 35, ty: 56 }],
      [{ tx: 14, ty: 55 }, { tx: 25, ty: 65 }],
      [{ x1: 24, y1: 49, x2: 24, y2: 64, doorAt: { tx: 24, ty: 57 } }],
      [{ tx: 18, ty: 53, kind: 'crate_stack' }, { tx: 29, ty: 53, kind: 'crate_stack' }, { tx: 31, ty: 61, kind: 'table' }], rng);

    b.addCoverRect(44, 34, 4, 2);
    b.addCoverRect(38, 47, 5, 2);
    b.addVehicle(33, 39, true, 'truck', 0);
    b.addVehicle(46, 26, false, 'truck', 1);
    b.addVehicle(48, 60, true, 'car', 2);
    for (const [tx, ty] of [[6, 36], [7, 62], [72, 34], [58, 68], [46, 10]]) b.addTree(tx, ty, 'tree');
    for (const [tx, ty] of [[39, 32], [12, 32], [49, 28], [38, 63], [60, 40]]) b.addLamp(tx, ty);

    b.radZones.push({ ...pt(45, 55), radiusPx: 270, radPerSec: 5.5 });
    airdropSpot = pt(50, 39);

    b.setBeacon(41, 41);
    b.addExtractZone(7, 7, false, true);
    b.addExtractZone(73, 7, false, true);
    b.addExtractZone(7, 73, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 14, ty: 13, kind: 'industrial' }, { tx: 14, ty: 27, kind: 'industrial' }, { tx: 22, ty: 13, kind: 'armory' },
      { tx: 22, ty: 27, kind: 'industrial' }, { tx: 29, ty: 13, kind: 'industrial' }, { tx: 35, ty: 13, kind: 'armory' },
      { tx: 29, ty: 27, kind: 'safe', lockLevel: 2 }, { tx: 54, ty: 23, kind: 'safe', lockLevel: 2 }, { tx: 66, ty: 13, kind: 'armory' },
      { tx: 66, ty: 23, kind: 'med' }, { tx: 54, ty: 13, kind: 'kitchen' }, { tx: 17, ty: 63, kind: 'industrial' },
      { tx: 21, ty: 51, kind: 'industrial' }, { tx: 27, ty: 63, kind: 'armory' }, { tx: 33, ty: 51, kind: 'industrial' },
      { tx: 33, ty: 63, kind: 'safe', lockLevel: 2 },
    ];
    indoorPools = [
      { tx: 18, ty: 20 }, { tx: 31, ty: 20 }, { tx: 56, ty: 20 }, { tx: 64, ty: 18 },
      { tx: 19, ty: 57 }, { tx: 30, ty: 57 }, { tx: 21, ty: 16 }, { tx: 27, ty: 54 },
    ];
    yardPools = [
      { tx: 46, ty: 40 }, { tx: 46, ty: 54 }, { tx: 39, ty: 38 },
      { tx: 65, ty: 55 }, { tx: 54, ty: 47 }, { tx: 35, ty: 32 },
    ];
    mutantPools = [{ tx: 44, ty: 39 }, { tx: 56, ty: 52 }];
  } else {
    // checkpoint_01: Армейский блокпост «Север» + БОСС КОМЕНДАНТ
    b.addRoadBand(36, 2, 44, 77);
    b.addRoadBand(2, 36, 77, 43);
    spawnPoints = [pt(38, 72), pt(40, 72), pt(38, 74), pt(40, 74)].map(({ x, y }) => ({ x, y }));

    b.addBuilding(0, 'Штабной бункер', 24, 12, 28, 18, [{ tx: 24, ty: 20 }, { tx: 38, ty: 29 }, { tx: 51, ty: 20 }],
      [{ tx: 31, ty: 12 }, { tx: 44, ty: 12 }],
      [{ x1: 38, y1: 13, x2: 38, y2: 28, doorAt: { tx: 38, ty: 20, keycard: true } }],
      [{ tx: 28, ty: 16, kind: 'crate_stack' }, { tx: 28, ty: 24, kind: 'table' }, { tx: 43, ty: 16, kind: 'crate_stack' }, { tx: 47, ty: 25, kind: 'med_cabinet' }], rng);

    b.addBuilding(1, 'Казарма Запада', 8, 28, 15, 22, [{ tx: 22, ty: 36 }, { tx: 15, ty: 49 }],
      [{ tx: 8, ty: 38 }, { tx: 15, ty: 28 }],
      [{ x1: 9, y1: 39, x2: 21, y2: 39, doorAt: { tx: 15, ty: 39 } }],
      [{ tx: 11, ty: 32, kind: 'bed' }, { tx: 18, ty: 32, kind: 'bed' }, { tx: 12, ty: 44, kind: 'table' }], rng);

    b.addBuilding(2, 'Склад БК Востока', 54, 28, 17, 22, [{ tx: 54, ty: 38 }, { tx: 62, ty: 49 }],
      [{ tx: 70, ty: 39 }, { tx: 62, ty: 28 }],
      [{ x1: 55, y1: 39, x2: 69, y2: 39, doorAt: { tx: 62, ty: 39, lockedChance: 0.7 } }],
      [{ tx: 57, ty: 33, kind: 'crate_stack' }, { tx: 66, ty: 33, kind: 'crate_stack' }, { tx: 66, ty: 45, kind: 'crate_stack' }], rng);

    b.addCoverRect(33, 35, 3, 2);
    b.addCoverRect(44, 35, 3, 2);
    b.addCoverRect(33, 52, 4, 2);
    b.addCoverRect(45, 52, 4, 2);
    b.addVehicle(36, 41, false, 'truck', 0);
    b.addVehicle(44, 62, true, 'truck', 1);
    b.addVehicle(15, 62, true, 'car', 2);
    for (const [tx, ty] of [[12, 12], [66, 12], [10, 62], [68, 65], [29, 64], [53, 64]]) b.addTree(tx, ty, 'tree');
    for (const [tx, ty] of [[38, 34], [24, 34], [52, 34], [38, 56], [42, 10]]) b.addLamp(tx, ty);

    b.radZones.push({ ...pt(25, 60), radiusPx: 260, radPerSec: 6.5 });
    b.radZones.push({ ...pt(58, 60), radiusPx: 260, radPerSec: 6.5 });
    b.radZones.push({ ...pt(45, 22), radiusPx: 190, radPerSec: 5.0 });

    const bossP = pt(39, 38);
    bossSpawn = { ...bossP, kind: 'boss_warden' };
    airdropSpot = pt(39, 55);

    b.setBeacon(39, 44);
    b.addExtractZone(7, 7, false, true);
    b.addExtractZone(73, 7, false, true);
    b.addExtractZone(73, 72, true, extraExtractUnlocked);

    b.lootPool = [
      { tx: 27, ty: 27, kind: 'armory' }, { tx: 33, ty: 15, kind: 'armory' }, { tx: 42, ty: 26, kind: 'safe', lockLevel: 3 },
      { tx: 48, ty: 15, kind: 'boss_chest' }, { tx: 48, ty: 27, kind: 'med' }, { tx: 11, ty: 46, kind: 'armory' },
      { tx: 19, ty: 46, kind: 'kitchen' }, { tx: 11, ty: 35, kind: 'med' }, { tx: 19, ty: 35, kind: 'armory' },
      { tx: 57, ty: 46, kind: 'armory' }, { tx: 67, ty: 46, kind: 'safe', lockLevel: 3 }, { tx: 57, ty: 36, kind: 'industrial' },
      { tx: 67, ty: 36, kind: 'armory' }, { tx: 35, ty: 25, kind: 'med' }, { tx: 31, ty: 25, kind: 'safe', lockLevel: 2 },
      { tx: 14, ty: 42, kind: 'industrial' }, { tx: 60, ty: 34, kind: 'industrial' }, { tx: 44, ty: 16, kind: 'armory' },
    ];
    indoorPools = [
      { tx: 31, ty: 20 }, { tx: 44, ty: 20 }, { tx: 15, ty: 35 }, { tx: 15, ty: 45 },
      { tx: 62, ty: 35 }, { tx: 62, ty: 45 }, { tx: 33, ty: 23 }, { tx: 46, ty: 23 },
    ];
    yardPools = [
      { tx: 38, ty: 36 }, { tx: 39, ty: 49 }, { tx: 29, ty: 41 }, { tx: 51, ty: 41 }, { tx: 30, ty: 58 }, { tx: 50, ty: 58 },
    ];
    mutantPools = [{ tx: 36, ty: 33 }, { tx: 44, ty: 47 }, { tx: 44, ty: 33 }];
  }

  // Fill deterministic containers up to district containerCount
  const shuffledLoot = [...b.lootPool];
  rng.shuffle(shuffledLoot);
  const selected = shuffledLoot.slice(0, DISTRICTS[districtId].containerCount);
  const containers: MapContainerDef[] = selected.map((spec, idx) => {
    const count = spec.kind === 'safe' || spec.kind === 'boss_chest' ? rng.int(3, 5) : rng.int(2, 4);
    const items: (InventoryEntry | null)[] = Array(6).fill(null);
    for (let i = 0; i < count; i++) {
      items[i] = rollLootItem(spec.kind, rng);
    }
    const lockLv = spec.lockLevel ?? (spec.kind === 'safe' ? 2 : 0);
    return {
      id: idx + 1,
      tx: spec.tx,
      ty: spec.ty,
      x: spec.tx * TILE_SIZE + TILE_SIZE * 0.5,
      y: spec.ty * TILE_SIZE + TILE_SIZE * 0.5,
      kind: spec.kind,
      locked: lockLv > 0,
      lockLevel: lockLv > 0 ? lockLv : undefined,
      items,
    };
  });

  // Deterministic non-boss enemies
  const enemySpawns: EnemySpawnPoint[] = [];
  const counts = DISTRICTS[districtId].enemyCounts;
  const pickFree = (pool: { tx: number; ty: number }[], fallbackIdx: number) => {
    const p = pool[fallbackIdx % pool.length];
    return pt(p.tx, p.ty);
  };

  rng.shuffle(indoorPools);
  rng.shuffle(yardPools);
  rng.shuffle(mutantPools);

  let inIdx = 0;
  let yardIdx = 0;
  let mutIdx = 0;

  for (const kind of ['crawler', 'infected', 'runner', 'spitter', 'beast', 'raider', 'mutant'] as EnemyKind[]) {
    const n = counts[kind] ?? 0;
    for (let i = 0; i < n; i++) {
      if (kind === 'mutant') {
        const p = pickFree(mutantPools, mutIdx++);
        enemySpawns.push({ ...p, kind });
      } else if (kind === 'beast' || kind === 'raider' || (kind === 'runner' && i % 2 === 0)) {
        const p = pickFree(yardPools, yardIdx++);
        enemySpawns.push({ ...p, kind, isBossGuard: kind === 'raider' && i < 2 });
      } else {
        const p = pickFree(indoorPools, inIdx++);
        enemySpawns.push({ ...p, kind });
      }
    }
  }

  return {
    districtId,
    tiles: b.tiles,
    buildingIds: b.buildingIds,
    spawnPoints,
    extractCenters: b.extractCenters,
    beaconTile: b.beaconTile,
    containers,
    enemySpawns,
    bossSpawn,
    airdropSpot,
    radZones: b.radZones,
    buildings: b.buildings,
    props: b.props,
    streetLamps: b.streetLamps,
  };
}

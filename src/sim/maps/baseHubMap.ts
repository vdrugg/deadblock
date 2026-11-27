import {
  BASE_H,
  BASE_W,
  MAP_SIZE,
  TILE_SIZE,
  TileKind,
  type BaseInteractId,
  type RubbleZoneId,
} from '../../protocol';

export interface BaseWorldProp {
  kind:
    | 'car'
    | 'ambulance'
    | 'truck'
    | 'tree'
    | 'bush'
    | 'lamp'
    | 'bed'
    | 'table'
    | 'sofa'
    | 'med_cabinet'
    | 'crate_stack'
    | 'rubble_pile'
    | 'target_dummy'
    | 'hydro_rack'
    | 'barrel_fire';
  x: number;
  y: number;
  angle: number;
  colorVariant: number;
  armorClass?: number;
}

export interface BaseStationProp {
  id: BaseInteractId;
  label: string;
  tx: number;
  ty: number;
  x: number;
  y: number;
}

export interface ShootingTargetDef {
  id: number;
  label: string;
  armorClass: 0 | 2 | 4;
  mitigation: number;
  x: number;
  y: number;
}

export interface BaseHubMap {
  w: number;
  h: number;
  tiles: Uint8Array;
  spawnPoints: { x: number; y: number }[];
  stations: BaseStationProp[];
  props: BaseWorldProp[];
  lights: { x: number; y: number; radius: number; emergency?: boolean }[];
  rangeZone: { minX: number; minY: number; maxX: number; maxY: number };
  targets: ShootingTargetDef[];
}

const RUBBLE_TILES: Record<RubbleZoneId, { tx: number; ty: number }[]> = {
  west_wing: [
    { tx: 10, ty: 11 },
    { tx: 10, ty: 12 },
    { tx: 10, ty: 13 },
  ],
  east_wing: [
    { tx: 24, ty: 6 },
    { tx: 24, ty: 7 },
    { tx: 24, ty: 17 },
    { tx: 24, ty: 18 },
  ],
  range_bay: [
    { tx: 16, ty: 7 },
    { tx: 17, ty: 7 },
    { tx: 18, ty: 7 },
  ],
  vault_alcove: [
    { tx: 10, ty: 8 },
    { tx: 10, ty: 9 },
  ],
};

export function applyBaseRubbleToTiles(tiles: Uint8Array, cleared: readonly RubbleZoneId[]): void {
  const clearedSet = new Set(cleared);
  for (const [zone, coords] of Object.entries(RUBBLE_TILES) as [RubbleZoneId, { tx: number; ty: number }[]][]) {
    const tile = clearedSet.has(zone) ? TileKind.FLOOR_INT : TileKind.RUBBLE;
    for (const c of coords) {
      tiles[c.ty * MAP_SIZE + c.tx] = tile;
    }
  }
}

export function buildBaseHubMap(clearedRubble: readonly RubbleZoneId[] = []): BaseHubMap {
  const w = BASE_W;
  const h = BASE_H;
  const tiles = new Uint8Array(MAP_SIZE * MAP_SIZE);
  tiles.fill(TileKind.WALL_SOLID);

  for (let y = 2; y < h - 1; y++) {
    for (let x = 2; x < w - 1; x++) {
      const border = x === 2 || x === w - 2 || y === 2 || y === h - 2;
      tiles[y * MAP_SIZE + x] = border ? TileKind.WALL_SOLID : TileKind.FLOOR_INT;
    }
  }

  // Interior wing partition walls
  // West Wing wall at tx=10 (passage at ty=11..13 rubble, ty=8..9 vault_alcove rubble)
  for (let y = 3; y <= h - 3; y++) {
    tiles[y * MAP_SIZE + 10] = TileKind.WALL_SOLID;
  }
  // North Shooting Range gallery wall at ty=7 (tx=11..23, passage at tx=16..18)
  for (let x = 11; x <= 23; x++) {
    tiles[7 * MAP_SIZE + x] = TileKind.WALL_SOLID;
  }
  // East Wing wall at tx=24 (ty=3..9 Medbay/Greenhouse, ty=10..15 Zone Gate open, ty=16..21 Scrubber)
  for (let y = 3; y <= h - 3; y++) {
    const isGateHall = y >= 10 && y <= 14;
    tiles[y * MAP_SIZE + 24] = isGateHall ? TileKind.FLOOR_INT : TileKind.WALL_SOLID;
  }
  // South Generator & Water partition at ty=17 (tx=11..23 with wide doorway at tx=16..18)
  for (let x = 11; x <= 23; x++) {
    tiles[17 * MAP_SIZE + x] = x >= 16 && x <= 18 ? TileKind.FLOOR_INT : TileKind.WALL_SOLID;
  }

  // Garage exit airlock on East wall
  tiles[11 * MAP_SIZE + (w - 2)] = TileKind.EXTRACT_ZONE;
  tiles[12 * MAP_SIZE + (w - 2)] = TileKind.EXTRACT_ZONE;
  tiles[13 * MAP_SIZE + (w - 2)] = TileKind.EXTRACT_ZONE;

  applyBaseRubbleToTiles(tiles, clearedRubble);

  const c = (tx: number, ty: number) => ({
    tx,
    ty,
    x: tx * TILE_SIZE + TILE_SIZE * 0.5,
    y: ty * TILE_SIZE + TILE_SIZE * 0.5,
  });

  const stations: BaseStationProp[] = [
    { id: 'stash', label: 'Сейф и Снаряга', ...c(12, 9) },
    { id: 'workbench', label: 'Оружейный верстак', ...c(16, 9) },
    { id: 'campfire', label: 'Бочка-печь / Кухня', ...c(14, 13) },
    { id: 'radio', label: 'Радио и Торговцы', ...c(21, 15) },
    { id: 'generator', label: 'Дизель-генератор', ...c(13, 20) },
    { id: 'water_filter', label: 'Водоочиститель', ...c(21, 20) },
    { id: 'gunsmith', label: 'Стенд моддинга', ...c(5, 6) },
    { id: 'tailor', label: 'Бронецех и Пошив', ...c(5, 17) },
    { id: 'medbay', label: 'Медблок / Химлаб', ...c(27, 5) },
    { id: 'greenhouse', label: 'Парник', ...c(32, 6) },
    { id: 'air_scrubber', label: 'Вентиляция и Фильтры', ...c(28, 19) },
    { id: 'shooting_range', label: 'Терминал Тира', ...c(12, 5) },
    { id: 'map_gate', label: 'Карта Зоны и Выход', ...c(31, 12) },
    { id: 'rubble_west_wing', label: 'Завал: Западный цех', ...c(11, 12) },
    { id: 'rubble_east_wing', label: 'Завал: Восточный отсек', ...c(23, 7) },
    { id: 'rubble_range_bay', label: 'Завал: Тир', ...c(17, 8) },
    { id: 'rubble_vault_alcove', label: 'Завал: Хранилище', ...c(11, 9) },
  ];

  // Low-cover footprints on physical benches (never on doorways or rubble prompts)
  const solidStations = new Set<BaseInteractId>([
    'stash',
    'workbench',
    'campfire',
    'radio',
    'generator',
    'water_filter',
    'gunsmith',
    'tailor',
    'medbay',
    'greenhouse',
    'air_scrubber',
  ]);
  for (const s of stations) {
    if (solidStations.has(s.id)) {
      tiles[s.ty * MAP_SIZE + s.tx] = TileKind.LOW_COVER;
    }
  }
  tiles[12 * MAP_SIZE + 17] = TileKind.LOW_COVER; // center table

  const props: BaseWorldProp[] = [
    { kind: 'table', ...c(17, 12), angle: 0, colorVariant: 0 },
    { kind: 'sofa', ...c(19, 13), angle: 0, colorVariant: 1 },
    { kind: 'barrel_fire', ...c(14, 13), angle: 0, colorVariant: 0 },
    { kind: 'crate_stack', ...c(12, 15), angle: 0, colorVariant: 0 },
    { kind: 'bed', ...c(30, 4), angle: 0, colorVariant: 0 },
    { kind: 'med_cabinet', ...c(29, 4), angle: 0, colorVariant: 0 },
    { kind: 'hydro_rack', ...c(32, 4), angle: 0, colorVariant: 0 },
    { kind: 'crate_stack', ...c(4, 12), angle: 0, colorVariant: 1 },
  ];

  const targets: ShootingTargetDef[] = [
    { id: 1, label: 'Без брони (Кл.0)', armorClass: 0, mitigation: 0, ...c(21, 3) },
    { id: 2, label: 'Жилет (Кл.2)', armorClass: 2, mitigation: 0.36, ...c(21, 4) },
    { id: 3, label: 'Тяж. броня (Кл.4)', armorClass: 4, mitigation: 0.66, ...c(21, 5) },
  ];
  for (const t of targets) {
    const tx = Math.floor(t.x / TILE_SIZE);
    const ty = Math.floor(t.y / TILE_SIZE);
    props.push({ kind: 'target_dummy', x: t.x, y: t.y, angle: Math.PI, colorVariant: t.armorClass, armorClass: t.armorClass });
    tiles[ty * MAP_SIZE + tx] = TileKind.LOW_COVER;
  }

  const lights = [
    { ...c(14, 13), radius: 310, emergency: true }, // warm barrel fire always lit even without diesel
    { ...c(17, 12), radius: 360, emergency: false },
    { ...c(21, 15), radius: 240, emergency: true },
    { ...c(31, 12), radius: 300, emergency: true },
    { ...c(17, 20), radius: 290, emergency: false },
    { ...c(6, 12), radius: 340, emergency: false },
    { ...c(29, 6), radius: 320, emergency: false },
    { ...c(17, 5), radius: 350, emergency: false },
  ];

  const spawnPoints = [c(15, 11), c(19, 11), c(15, 14), c(19, 14)].map(({ x, y }) => ({ x, y }));

  return {
    w,
    h,
    tiles,
    spawnPoints,
    stations,
    props,
    lights,
    rangeZone: {
      minX: 11 * TILE_SIZE,
      minY: 3 * TILE_SIZE,
      maxX: 23 * TILE_SIZE,
      maxY: 7 * TILE_SIZE,
    },
    targets,
  };
}

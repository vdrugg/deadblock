export const PROTOCOL_VERSION = 3;
export const SCHEMA_VERSION = 2;
export const TICK_RATE = 20;
export const TICK_MS = 50;
export const TICK_DT = 1 / TICK_RATE;

export const TILE_SIZE = 48;
export const MAP_SIZE = 80;
export const WORLD_PX = MAP_SIZE * TILE_SIZE; // 3840 px
export const BASE_W = 36;
export const BASE_H = 24;

export const VIEWPORT_WORLD_H = 864; // 18 tiles tall
export const VIRTUAL_W = 1536; // 32 tiles wide at 16:9
export const VIRTUAL_H = 864;

export const PLAYER_RADIUS = 15.5;
export const ENEMY_RADIUS = 15.5;
export const HOUND_RADIUS = 13.5;
export const BRUTE_RADIUS = 20.5;
export const BOSS_RADIUS_MAX = 21.0;
export const ENEMY_HITBOX_BONUS = 5.5;

export const PLAYER_WALK_SPEED = 220;
export const PLAYER_SPRINT_SPEED = 330;
export const PLAYER_SNEAK_SPEED = 130;
export const PLAYER_DOWNED_SPEED = 70;
export const BASE_WALK_SPEED = 246;
export const BASE_SPRINT_SPEED = 345;

export const FOOTSTEP_NOISE_SPRINT = 330;
export const FOOTSTEP_NOISE_WALK = 144;
export const FOOTSTEP_NOISE_SNEAK = 48;

export const INTERACT_TILE_RADIUS = 72;
export const CONTAINER_REACH_RADIUS = 78;
export const CONTAINER_OPEN_MAX_DIST = 128;
export const REVIVE_DOWNED_RADIUS = 78;
export const BEACON_USE_RADIUS = 88;
export const BASE_STATION_RADIUS = 96;
export const DOOR_BLOCK_RADIUS = 34;
export const PREDICT_SNAP_TOLERANCE_PX = 14;
export const DEFAULT_RESPAWN_HP = 50;

export const BACKPACK_BASE_SLOTS = 8;
export const BACKPACK_MAX_SLOTS = 20;
export const BELT_SLOTS = 4;
export const SAFEBOX_SLOTS = 4;
export const STASH_BASE_SLOTS = 16;
export const STASH_MAX_SLOTS = 80;
export const RECONNECT_GRACE_MS = 90_000;
export const SNAPSHOT_CULL_RADIUS = 1480;
export const HIT_REWIND_MAX_TICKS = 6;

export const TileKind = {
  FLOOR_EXT: 0,
  FLOOR_INT: 1,
  WALL_SOLID: 2,
  WINDOW: 3,
  WINDOW_BROKEN: 4,
  DOOR_CLOSED: 5,
  DOOR_OPEN: 6,
  DOOR_LOCKED: 7,
  LOW_COVER: 8,
  EXTRACT_ZONE: 9,
  REVIVE_BEACON: 10,
  RUBBLE: 11,
  DOOR_KEYCARD: 12,
  ROAD: 13,
} as const;
export type TileKind = (typeof TileKind)[keyof typeof TileKind];

export const InputMask = {
  SPRINT: 1 << 0,
  SNEAK: 1 << 1,
  FIRE: 1 << 2,
  MELEE: 1 << 3,
  FLASHLIGHT: 1 << 4,
  INTERACT: 1 << 5,
  RELOAD: 1 << 6,
  USE_HEAL: 1 << 7,
  ECHO_DECOY: 1 << 8,
  THROW_FLARE: 1 << 9,
  CYCLE_AMMO: 1 << 10,
  TOGGLE_LASER: 1 << 11,
  AIM_OPTIC: 1 << 12,
  CYCLE_ORDNANCE: 1 << 13,
} as const;

export const INPUT_MASK_ALL = 0x3fff;

export const StatusFlag = {
  LIGHT_BLEED: 1 << 0,
  HEAVY_BLEED: 1 << 1,
  FRACTURE: 1 << 2,
  RAD_SICK: 1 << 3,
  GAS_CHOKE: 1 << 4,
  PAINKILLER: 1 << 5,
  OVERWEIGHT: 1 << 6,
  ENCUMBERED: 1 << 7,
} as const;

export const WeaponVisualFlag = {
  SUPPRESSED: 1 << 0,
  OPTIC: 1 << 1,
  LASER_ON: 1 << 2,
  TACLIGHT_ON: 1 << 3,
  EXT_MAG: 1 << 4,
  JAMMED: 1 << 5,
  MUZZLE_FLASH: 1 << 6,
} as const;

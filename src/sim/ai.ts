import {
  ENEMIES,
  ENEMY_RADIUS,
  PLAYER_RADIUS,
  TileKind,
  type EnemyAlertState,
  type EnemyKind,
} from '../protocol';
import {
  computeFlowField,
  findNextStepAStar,
  resolveCircleTileCollisions,
  sampleFlowDirection,
  type FlowField,
} from './pathfinding';
import type { Rng } from './rng';
import { attenuatedSoundRadius, hasLineOfSight } from './vision';

export interface SimEnemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  angle: number;
  moving: boolean;
  hp: number;
  maxHp: number;
  alert: EnemyAlertState;
  targetPlayerId: number | null;
  investigateX: number;
  investigateY: number;
  investigateIsDecoy: boolean;
  timerSec: number;
  attackCooldownMs: number;
  patrolAngle: number;
}

export interface EnemyTargetPlayer {
  id: number;
  x: number;
  y: number;
  flashlightOn: boolean;
  alive: boolean;
}

export interface SimNoise {
  x: number;
  y: number;
  radius: number;
  isDecoy: boolean;
}

export interface EnemyStepContext {
  tiles: Uint8Array;
  tick: number;
  dtSec: number;
  dtMs: number;
  rng: Rng;
  enemies: SimEnemy[];
  players: EnemyTargetPlayer[];
  noises: SimNoise[];
  cachedNormalField: FlowField | null;
  cachedMutantField: FlowField | null;
  onDoorSmashed: (tx: number, ty: number) => void;
  onAttackPlayer: (playerId: number, enemy: SimEnemy, dmg: number) => void;
}

function angleDiff(a: number, b: number): number {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function stepEnemies(ctx: EnemyStepContext): {
  normalField: FlowField;
  mutantField: FlowField;
} {
  const { tiles, tick, dtSec, dtMs, rng, enemies, players, noises } = ctx;
  const activeTargets = players.filter((p) => p.alive);

  let normalField = ctx.cachedNormalField;
  let mutantField = ctx.cachedMutantField;
  if (!normalField || !mutantField || tick % 4 === 0) {
    normalField = computeFlowField(tiles, activeTargets, false);
    mutantField = computeFlowField(tiles, activeTargets, true);
  }

  for (const e of enemies) {
    if (e.hp <= 0) continue;
    const def = ENEMIES[e.kind];
    e.moving = false;
    if (e.attackCooldownMs > 0) e.attackCooldownMs = Math.max(0, e.attackCooldownMs - dtMs);

    let spottedPlayer: EnemyTargetPlayer | null = null;
    if (def.sightConeDeg > 0) {
      let bestDist = 1e9;
      for (const p of activeTargets) {
        const dist = Math.hypot(p.x - e.x, p.y - e.y);
        const maxSight = p.flashlightOn ? def.sightLightPx : def.sightDarkPx;
        if (dist > maxSight) continue;
        const dirAngle = Math.atan2(p.y - e.y, p.x - e.x);
        const inCone = Math.abs(angleDiff(e.angle, dirAngle)) <= ((def.sightConeDeg * Math.PI) / 180) * 0.5;
        if (!inCone && dist > 22) continue;
        if (hasLineOfSight(tiles, e.x, e.y, p.x, p.y) && dist < bestDist) {
          bestDist = dist;
          spottedPlayer = p;
        }
      }
    }

    if (spottedPlayer && !(e.alert === 'investigate' && e.investigateIsDecoy && e.timerSec > 4.5)) {
      e.alert = 'chase';
      e.targetPlayerId = spottedPlayer.id;
      e.investigateX = spottedPlayer.x;
      e.investigateY = spottedPlayer.y;
      e.investigateIsDecoy = false;
      e.timerSec = 5.5;
    }

    for (const n of noises) {
      const dist = Math.hypot(n.x - e.x, n.y - e.y);
      const eff = attenuatedSoundRadius(tiles, n.x, n.y, e.x, e.y, n.radius) * def.hearingMult;
      if (eff < def.minNoiseTriggerPx) continue;
      if (dist <= eff) {
        if (n.isDecoy || e.alert !== 'chase') {
          e.alert = 'investigate';
          e.investigateX = n.x;
          e.investigateY = n.y;
          e.investigateIsDecoy = n.isDecoy;
          e.targetPlayerId = null;
          e.timerSec = 7.0;
        }
      }
    }

    let moveDx = 0;
    let moveDy = 0;
    let speed = def.walkSpeed;

    if (e.alert === 'chase') {
      const target = activeTargets.find((p) => p.id === e.targetPlayerId) ?? null;
      if (!target) {
        e.alert = 'search';
        e.timerSec = 3.5;
      } else {
        const dist = Math.hypot(target.x - e.x, target.y - e.y);
        const los = hasLineOfSight(tiles, e.x, e.y, target.x, target.y);
        if (los) {
          e.investigateX = target.x;
          e.investigateY = target.y;
          e.timerSec = 5.5;
        } else {
          e.timerSec -= dtSec;
        }

        if (e.timerSec <= 0) {
          e.alert = 'search';
          e.timerSec = 4.0;
        } else {
          speed = def.chaseSpeed;
          if (dist <= def.attackRangePx + PLAYER_RADIUS) {
            e.angle = Math.atan2(target.y - e.y, target.x - e.x);
            if (e.attackCooldownMs <= 0) {
              e.attackCooldownMs = def.attackCooldownMs;
              ctx.onAttackPlayer(target.id, e, def.damage);
            }
          } else if (los) {
            moveDx = (target.x - e.x) / dist;
            moveDy = (target.y - e.y) / dist;
          } else {
            const field = def.breaksDoors ? mutantField : normalField;
            const step = sampleFlowDirection(field, e.x, e.y);
            if (step) {
              moveDx = step.dx;
              moveDy = step.dy;
            } else {
              const aStep = findNextStepAStar(tiles, e.x, e.y, e.investigateX, e.investigateY, def.breaksDoors, 64);
              if (aStep) {
                moveDx = aStep.dx;
                moveDy = aStep.dy;
              }
            }
          }
        }
      }
    } else if (e.alert === 'investigate') {
      e.timerSec -= dtSec;
      const dist = Math.hypot(e.investigateX - e.x, e.investigateY - e.y);
      speed = e.kind === 'mutant' ? def.chaseSpeed : def.walkSpeed * 1.15;

      for (const p of activeTargets) {
        const pd = Math.hypot(p.x - e.x, p.y - e.y);
        if (pd <= def.attackRangePx + PLAYER_RADIUS && e.attackCooldownMs <= 0) {
          e.attackCooldownMs = def.attackCooldownMs;
          ctx.onAttackPlayer(p.id, e, def.damage);
          break;
        }
      }

      if (dist <= 12 || e.timerSec <= 0) {
        e.alert = 'search';
        e.investigateIsDecoy = false;
        e.timerSec = 4.0;
      } else if (hasLineOfSight(tiles, e.x, e.y, e.investigateX, e.investigateY)) {
        moveDx = (e.investigateX - e.x) / dist;
        moveDy = (e.investigateY - e.y) / dist;
      } else {
        const aStep = findNextStepAStar(tiles, e.x, e.y, e.investigateX, e.investigateY, def.breaksDoors, 64);
        if (aStep) {
          moveDx = aStep.dx;
          moveDy = aStep.dy;
        }
      }
    } else if (e.alert === 'search') {
      e.timerSec -= dtSec;
      e.angle += dtSec * 2.2;
      if (e.timerSec <= 0) {
        e.alert = 'patrol';
        e.timerSec = rng.range(1.5, 4.0);
      }
    } else {
      e.timerSec -= dtSec;
      if (e.timerSec <= 0) {
        e.patrolAngle = rng.range(-Math.PI, Math.PI);
        e.timerSec = rng.range(2.0, 4.5);
      }
      const homeDist = Math.hypot(e.homeX - e.x, e.homeY - e.y);
      if (homeDist > 42) {
        moveDx = (e.homeX - e.x) / homeDist;
        moveDy = (e.homeY - e.y) / homeDist;
      } else {
        moveDx = Math.cos(e.patrolAngle);
        moveDy = Math.sin(e.patrolAngle);
      }
      speed = def.walkSpeed * 0.45;
    }

    if (moveDx !== 0 || moveDy !== 0) {
      e.moving = true;
      e.angle = Math.atan2(moveDy, moveDx);
      const nextX = e.x + moveDx * speed * dtSec;
      const nextY = e.y + moveDy * speed * dtSec;

      if (def.breaksDoors) {
        const probeTx = Math.floor((nextX + moveDx * (ENEMY_RADIUS + 2)) / 16);
        const probeTy = Math.floor((nextY + moveDy * (ENEMY_RADIUS + 2)) / 16);
        if (probeTx >= 0 && probeTy >= 0 && probeTx < 64 && probeTy < 64) {
          const tile = tiles[probeTy * 64 + probeTx] as TileKind;
          if (tile === TileKind.DOOR_CLOSED || tile === TileKind.DOOR_LOCKED) {
            ctx.onDoorSmashed(probeTx, probeTy);
          }
        }
      }

      e.x = nextX;
      e.y = nextY;
    }
  }

  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    if (a.hp <= 0) continue;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      if (b.hp <= 0) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const minD = ENEMY_RADIUS * 1.9;
      if (d > 0.001 && d < minD) {
        const push = (minD - d) * 0.5;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
      }
    }
    const resolved = resolveCircleTileCollisions(tiles, a.x, a.y, ENEMY_RADIUS);
    a.x = resolved.x;
    a.y = resolved.y;
  }

  return { normalField, mutantField };
}

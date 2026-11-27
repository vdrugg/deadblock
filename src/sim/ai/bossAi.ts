import type { EnemyDef } from '../../protocol';
import type { SimEnemy } from './enemyAi';

export interface BossActionOutcome {
  speedMult: number;
  rangedAttack?: {
    targetX: number;
    targetY: number;
    damage: number;
    isAcid: boolean;
  };
  chargeBurst?: { dx: number; dy: number; speed: number };
}

/**
 * Multi-phase Boss state machine:
 * - Phase 1 (>=50% HP): steady pressure + ranged acid/rifle burst with visible windup
 * - Phase 2 (<50% HP): enraged sprint / telegraphed dash slam
 * Territory-leashed within ~864px (18 tiles) of compound home anchor.
 */
export function evaluateBossBehavior(
  e: SimEnemy,
  def: EnemyDef,
  target: { id: number; x: number; y: number } | undefined,
  distToTarget: number,
  hasLos: boolean,
  dtSec: number,
): BossActionOutcome {
  if (!e.bossWindupSec) e.bossWindupSec = 0;

  const hpPct = e.hp / Math.max(1, e.maxHp);
  const phase2 = hpPct < 0.52;
  const speedMult = phase2 ? 1.16 : 1.0;

  const homeDist = Math.hypot(e.homeX - e.x, e.homeY - e.y);
  if (homeDist > 900 && (!target || distToTarget > 320)) {
    // Leash back to compound
    e.alert = 'investigate';
    e.targetPlayerId = null;
    e.investigateX = e.homeX;
    e.investigateY = e.homeY;
    e.bossWindupSec = 0;
    return { speedMult: 1.0 };
  }

  if (!target || !hasLos) {
    e.bossWindupSec = 0;
    return { speedMult };
  }

  // Telegraph attack windup cleanly so players can dodge into cover
  if (e.bossWindupSec > 0) {
    e.bossWindupSec = Math.max(0, e.bossWindupSec - dtSec);
    if (e.bossWindupSec === 0) {
      if (def.kind === 'boss_chemist') {
        e.attackCooldownMs = def.attackCooldownMs;
        return {
          speedMult,
          rangedAttack: { targetX: target.x, targetY: target.y, damage: 24, isAcid: true },
        };
      }
      // Warden telegraphed heavy surge slam / suppression burst
      const dx = (target.x - e.x) / Math.max(1, distToTarget);
      const dy = (target.y - e.y) / Math.max(1, distToTarget);
      e.attackCooldownMs = def.attackCooldownMs;
      return {
        speedMult,
        chargeBurst: { dx, dy, speed: phase2 ? 420 : 340 },
        rangedAttack: { targetX: target.x, targetY: target.y, damage: 22, isAcid: false },
      };
    }
    return { speedMult: 0.25 }; // slowing cleanly during windup animation
  }

  if (e.attackCooldownMs <= 0 && distToTarget > def.attackRangePx + 18 && distToTarget <= 330) {
    e.bossWindupSec = phase2 ? 0.55 : 0.75;
    return { speedMult: 0.3 };
  }

  return { speedMult };
}

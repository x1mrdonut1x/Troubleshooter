import type { Enemies } from '../Enemies';
import type { Players } from '../Players';
import type { EnemyAttack } from './EnemyType';

/**
 * The turn of an enemy that fights hand to hand: it walks toward the nearest living player and
 * hits that player once it is in reach.
 */
export function chaseAndHit(
  enemies: Enemies,
  index: number,
  players: Players,
  tick: number,
  stepDistance: number,
  attack: EnemyAttack
) {
  const target = players.nearestLiving(enemies.x[index], enemies.y[index]);
  if (!target) return;

  if (!enemies.isInReachOf(index, target)) {
    enemies.walkToward(index, target, stepDistance, tick, attack);
  } else if (enemies.tryAttack(index, attack.attackIntervalTicks)) {
    players.damage(target, enemies.attackDamage(index, attack));
  }
}

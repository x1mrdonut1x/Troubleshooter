import {
  SLIME_AIRBORNE_SPEED_MULTIPLIER,
  TICK_DT,
  TICK_RATE,
  slimeJumpHeight,
  slimeJumpProgress,
} from '@troubleshooter/shared';
import type { Enemies } from '../Enemies';
import type { Players } from '../Players';
import type { EnemyType } from './EnemyType';
import { chaseAndHit } from './melee';

/** Goes after the players in jumps, and covers ground faster while one of them has it in the air. */
export class Slime implements EnemyType {
  readonly maxHealth = 40;
  readonly damage = 10;
  readonly attackIntervalTicks = TICK_RATE;
  readonly knockback = 20;
  readonly speed = 75;

  act(enemies: Enemies, index: number, players: Players, tick: number) {
    const airborne = slimeJumpHeight(slimeJumpProgress(tick, enemies.id[index])) > 0;
    const stepDistance = this.speed * TICK_DT * (airborne ? SLIME_AIRBORNE_SPEED_MULTIPLIER : 1);
    chaseAndHit(enemies, index, players, tick, stepDistance, this);
  }
}

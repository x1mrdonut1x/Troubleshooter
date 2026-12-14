import { TICK_DT, TICK_RATE } from '@troubleshooter/shared';
import type { Enemies } from '../Enemies';
import type { Players } from '../Players';
import type { EnemyType } from './EnemyType';
import { chaseAndHit } from './melee';

/** A proboscis monkey, the boss at the end of every wave. Slow, and it takes many shots and hits hard. */
export class Monkey implements EnemyType {
  readonly maxHealth = 600;
  readonly damage = 30;
  readonly attackIntervalTicks = TICK_RATE;
  readonly knockback = 4;
  readonly speed = 60;

  act(enemies: Enemies, index: number, players: Players, tick: number) {
    chaseAndHit(enemies, index, players, tick, this.speed * TICK_DT, this);
  }
}

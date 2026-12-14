import { TICK_DT, TICK_RATE } from '@troubleshooter/shared';
import type { Enemies } from '../Enemies';
import type { Players } from '../Players';
import type { EnemyType } from './EnemyType';
import { chaseAndHit } from './melee';

/** Walks at the players at a steady pace and hits them. Frailer than a slime, and comes in greater numbers. */
export class Monster implements EnemyType {
  readonly maxHealth = 25;
  readonly damage = 10;
  readonly attackIntervalTicks = TICK_RATE;
  readonly knockback = 20;
  readonly speed = 100;

  act(enemies: Enemies, index: number, players: Players, tick: number) {
    chaseAndHit(enemies, index, players, tick, this.speed * TICK_DT, this);
  }
}

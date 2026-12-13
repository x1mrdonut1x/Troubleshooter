import {
  HEART_PICKUP,
  MAX_PICKUPS,
  MAX_POWERUP_LEVEL,
  PICKUP_RADIUS,
  PLAYER_MAX_HEALTH,
  PLAYER_RADIUS,
  POWERUP_TYPES,
  TICK_RATE,
} from '@troubleshooter/shared';
import { Columns } from './Columns';
import type { Players } from './Players';

// The first drop comes quickly and each later one takes more kills, fewer the more players share them.
const KILLS_PER_DROP = 8;
const KILLS_PER_DROP_GROWTH = 3;
const LIFETIME_TICKS = 30 * TICK_RATE;
// Any killed enemy may leave a heart behind, which gives back this much health.
const HEART_DROP_CHANCE = 0.04;
const HEART_HEALTH = 25;
const REACH = PLAYER_RADIUS + PICKUP_RADIUS;

/**
 * Powerups and hearts lying on the ground: killed enemies leave them behind, and the first player
 * to walk over one keeps it. One that nobody wants disappears after a while.
 */
export class Pickups {
  count = 0;
  private readonly columns = new Columns();
  readonly type = this.columns.add(new Uint8Array(MAX_PICKUPS));
  readonly x = this.columns.add(new Float32Array(MAX_PICKUPS));
  readonly y = this.columns.add(new Float32Array(MAX_PICKUPS));
  /** Raised whenever a pickup appears or disappears. Whoever passes that on to the clients lowers it. */
  changed = false;
  private readonly remainingTicks = this.columns.add(new Uint16Array(MAX_PICKUPS));
  private drops = 0;
  private killsUntilDrop = KILLS_PER_DROP;

  constructor(
    private readonly players: Players,
    private readonly random: () => number
  ) {}

  spawn(type: number, x: number, y: number) {
    if (this.count === MAX_PICKUPS) return;

    const index = this.count++;
    this.type[index] = type;
    this.x[index] = x;
    this.y[index] = y;
    this.remainingTicks[index] = LIFETIME_TICKS;
    this.changed = true;
  }

  /**
   * Counts a kill, and leaves a random powerup where the enemy died when a drop is due. A heart
   * may come with it or without it.
   */
  dropFromEnemy(x: number, y: number) {
    if (this.random() < HEART_DROP_CHANCE) this.spawn(HEART_PICKUP, x, y);
    if (--this.killsUntilDrop > 0) return;

    this.drops++;
    this.killsUntilDrop =
      KILLS_PER_DROP + (KILLS_PER_DROP_GROWTH * this.drops) / Math.max(1, this.players.count);
    this.spawn(Math.floor(this.random() * POWERUP_TYPES), x, y);
  }

  collect() {
    for (let i = this.count - 1; i >= 0; i--) {
      if (--this.remainingTicks[i] === 0 || this.giveToPlayerInReach(i)) this.remove(i);
    }
  }

  /**
   * A player who already has all there is of a powerup leaves it for the others, and one who is
   * not hurt leaves a heart.
   */
  private giveToPlayerInReach(index: number): boolean {
    const type = this.type[index];
    const heart = type === HEART_PICKUP;

    for (const player of this.players.slots) {
      if (!player?.alive) continue;
      if (
        heart ? player.health >= PLAYER_MAX_HEALTH : player.powerups[type] === MAX_POWERUP_LEVEL
      ) {
        continue;
      }

      const dx = player.x - this.x[index];
      const dy = player.y - this.y[index];
      if (dx * dx + dy * dy > REACH * REACH) continue;

      if (heart) player.health = Math.min(PLAYER_MAX_HEALTH, player.health + HEART_HEALTH);
      else player.powerups[type]++;
      return true;
    }
    return false;
  }

  private remove(index: number) {
    this.columns.copy(--this.count, index);
    this.changed = true;
  }
}

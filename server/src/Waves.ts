import { EnemyKind, MAX_ENEMIES, TICK_RATE } from '@troubleshooter/shared';
import type { Enemies } from './Enemies';
import type { Players } from './Players';

const WAVE_BASE_SIZE = 30;
const WAVE_GROWTH = 20;
const WAVE_DELAY_TICKS = 3 * TICK_RATE;
// A wave trickles in over this long instead of surrounding the players all at once.
const WAVE_SPAWN_TICKS = 10 * TICK_RATE;
const MAX_SPAWNS_PER_TICK = 4;
const ENEMY_HEALTH_GROWTH_PER_WAVE = 1.12;
// The kinds a wave is made of, in the order it sends them out, over and over.
const SPAWN_ORDER: readonly EnemyKind[] = [EnemyKind.Slime, EnemyKind.Monster, EnemyKind.Monster];

/** Starts the next, larger and tougher wave a moment after the last enemy of the current one dies. */
export class Waves {
  wave = 0;
  private pendingSpawns = 0;
  private spawnsPerTick = 0;
  private spawnCredit = 0;
  private delayTicks = WAVE_DELAY_TICKS;

  constructor(
    private readonly enemies: Enemies,
    private readonly players: Players
  ) {}

  get enemiesRemaining() {
    return this.enemies.count + this.pendingSpawns;
  }

  advance() {
    const { enemies } = this;

    if (this.pendingSpawns === 0 && enemies.count === 0) {
      if (this.delayTicks > 0) {
        this.delayTicks--;
        return;
      }
      this.wave++;
      this.pendingSpawns = Math.min(WAVE_BASE_SIZE + (this.wave - 1) * WAVE_GROWTH, MAX_ENEMIES);
      this.spawnsPerTick = this.pendingSpawns / WAVE_SPAWN_TICKS;
      this.delayTicks = WAVE_DELAY_TICKS;
    }
    if (this.pendingSpawns === 0) return;

    // Capped, so that spawns held back while nobody is alive do not all arrive in one tick.
    this.spawnCredit = Math.min(this.spawnCredit + this.spawnsPerTick, MAX_SPAWNS_PER_TICK);
    const healthScale = ENEMY_HEALTH_GROWTH_PER_WAVE ** (this.wave - 1);
    while (this.spawnCredit >= 1 && this.pendingSpawns > 0) {
      const kind = SPAWN_ORDER[this.pendingSpawns % SPAWN_ORDER.length];
      if (!enemies.spawnNear(this.players, kind, healthScale)) break;
      this.spawnCredit--;
      this.pendingSpawns--;
    }
  }
}

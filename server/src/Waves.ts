import { EnemyKind, MAX_ENEMIES, TICK_RATE } from '@troubleshooter/shared';
import type { Enemies } from './Enemies';
import type { Players } from './Players';

const WAVE_BASE_SIZE = 50;
const WAVE_GROWTH = 33;
const FIRST_WAVE_DELAY_TICKS = 3 * TICK_RATE;
export const WAVE_INTERVAL_TICKS = 3 * 60 * TICK_RATE;
// Once every enemy of a wave is dead the next one comes this soon, unless it was due sooner.
const CLEARED_WAVE_DELAY_TICKS = 10 * TICK_RATE;
// A wave trickles in over this long instead of surrounding the players all at once.
const WAVE_SPAWN_TICKS = 10 * TICK_RATE;
const MAX_SPAWNS_PER_TICK = 4;
const ENEMY_HEALTH_GROWTH_PER_WAVE = 1.12;
// Every player beyond the first adds this share of a lone player's wave in enemies, and of
// their health.
const EXTRA_ENEMIES_PER_PLAYER = 1;
const EXTRA_HEALTH_PER_PLAYER = 0.25;
// The kinds a wave is made of, in the order it sends them out, over and over.
const SPAWN_ORDER: readonly EnemyKind[] = [
  EnemyKind.Slime,
  EnemyKind.Monster,
  EnemyKind.Monster,
  EnemyKind.Monster,
  EnemyKind.Monster,
];

/**
 * Sends a new wave on a fixed clock: the first a moment after the game starts, then one every
 * few minutes, or a few seconds after the players kill every enemy there is. Each is larger and
 * tougher than the one before, and more so the more players there are.
 */
export class Waves {
  wave = 0;
  ticksUntilNextWave = FIRST_WAVE_DELAY_TICKS;
  private pendingSpawns = 0;
  private spawnsPerTick = 0;
  private spawnCredit = 0;
  private healthScale = 1;

  constructor(
    private readonly enemies: Enemies,
    private readonly players: Players
  ) {}

  get enemiesRemaining() {
    return this.enemies.count + this.pendingSpawns;
  }

  advance() {
    if (this.wave > 0 && this.enemiesRemaining === 0) {
      this.ticksUntilNextWave = Math.min(this.ticksUntilNextWave, CLEARED_WAVE_DELAY_TICKS);
    }
    if (--this.ticksUntilNextWave === 0) this.startNextWave();
    if (this.pendingSpawns === 0) return;

    // Capped, so that spawns held back while nobody is alive do not all arrive in one tick.
    this.spawnCredit = Math.min(this.spawnCredit + this.spawnsPerTick, MAX_SPAWNS_PER_TICK);
    while (this.spawnCredit >= 1 && this.pendingSpawns > 0) {
      const kind = SPAWN_ORDER[this.pendingSpawns % SPAWN_ORDER.length];
      if (!this.enemies.spawnNear(this.players, kind, this.healthScale)) break;
      this.spawnCredit--;
      this.pendingSpawns--;
    }
  }

  private startNextWave() {
    this.wave++;
    this.ticksUntilNextWave = WAVE_INTERVAL_TICKS;

    const extraPlayers = Math.max(0, this.players.count - 1);
    const size =
      (WAVE_BASE_SIZE + (this.wave - 1) * WAVE_GROWTH) *
      (1 + EXTRA_ENEMIES_PER_PLAYER * extraPlayers);
    this.pendingSpawns = Math.min(this.pendingSpawns + Math.round(size), MAX_ENEMIES);
    this.spawnsPerTick = this.pendingSpawns / WAVE_SPAWN_TICKS;
    this.healthScale =
      ENEMY_HEALTH_GROWTH_PER_WAVE ** (this.wave - 1) *
      (1 + EXTRA_HEALTH_PER_PLAYER * extraPlayers);
  }
}

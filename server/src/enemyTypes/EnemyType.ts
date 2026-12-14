import type { Enemies } from '../Enemies';
import type { Players } from '../Players';

/** What an enemy's blow does, to a player or to a wall in its way. */
export interface EnemyAttack {
  readonly damage: number;
  readonly attackIntervalTicks: number;
}

/**
 * One kind of enemy: what it is made of and what it does on its turn. `Enemies` holds the state
 * of every enemy of every kind and offers the moves they share, a kind decides which to make.
 */
export interface EnemyType {
  /** The health of one in the first wave, later waves are tougher. */
  readonly maxHealth: number;
  /** How far a hit pushes it back. */
  readonly knockback: number;
  /** One tick of the enemy at `index`. */
  act(enemies: Enemies, index: number, players: Players, tick: number): void;
}

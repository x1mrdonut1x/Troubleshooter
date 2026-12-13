import {
  BULLET_DAMAGE,
  BULLET_RADIUS,
  PLAYER_FIRE_INTERVAL_TICKS,
  PLAYER_SPEED,
} from './constants';

export const Powerup = { FireRate: 0, Damage: 1, Blast: 2, Speed: 3, Projectiles: 4 } as const;
export type Powerup = (typeof Powerup)[keyof typeof Powerup];
export const POWERUP_TYPES = Object.keys(Powerup).length;
export const MAX_POWERUP_LEVEL = 8;
/** The pickup type of a heart, which heals instead of giving a powerup. Every other type is a `Powerup`. */
export const HEART_PICKUP = POWERUP_TYPES;

const FIRE_INTERVAL_FACTOR_PER_LEVEL = 0.8;
const DAMAGE_PER_LEVEL = 10;
const SPEED_PER_LEVEL = 12;
const BULLET_GROWTH_PER_LEVEL = 0.2;
const BLAST_BASE_RADIUS = 25;
const BLAST_RADIUS_PER_LEVEL = 10;
// What is left of a bullet's damage where its blast ends.
const BLAST_EDGE_DAMAGE_SHARE = 0.25;

/** How many of each powerup a player has collected, indexed by `Powerup`. */
export type PowerupLevels = Uint8Array;
export const createPowerupLevels = (): PowerupLevels => new Uint8Array(POWERUP_TYPES);

export const fireIntervalTicks = (levels: PowerupLevels) =>
  Math.round(
    PLAYER_FIRE_INTERVAL_TICKS * FIRE_INTERVAL_FACTOR_PER_LEVEL ** levels[Powerup.FireRate]
  );

export const playerSpeed = (levels: PowerupLevels) =>
  PLAYER_SPEED + levels[Powerup.Speed] * SPEED_PER_LEVEL;

/** How many bullets each shot fires: one, and one more for every level of the powerup. */
export const projectileCount = (levels: PowerupLevels) => 1 + levels[Powerup.Projectiles];

export const bulletDamage = (levels: PowerupLevels) =>
  BULLET_DAMAGE + levels[Powerup.Damage] * DAMAGE_PER_LEVEL;

/** How much larger than a plain bullet one fired at this blast level is drawn and collides. */
export const bulletScale = (blastLevel: number) => 1 + blastLevel * BULLET_GROWTH_PER_LEVEL;
export const bulletRadius = (blastLevel: number) => BULLET_RADIUS * bulletScale(blastLevel);

/** Everything this close to the point of impact is hit as well. Without the powerup nothing explodes. */
export const blastRadius = (blastLevel: number) =>
  blastLevel === 0 ? 0 : BLAST_BASE_RADIUS + blastLevel * BLAST_RADIUS_PER_LEVEL;

/**
 * What a blast does to an enemy this far from its middle: all of the bullet's damage there,
 * falling evenly to a part of it at `reach`, where the blast ends.
 */
export const blastDamage = (damage: number, distance: number, reach: number) =>
  Math.round(damage * (1 - (1 - BLAST_EDGE_DAMAGE_SHARE) * Math.min(1, distance / reach)));

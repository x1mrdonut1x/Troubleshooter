export const MAX_ORBS = 1024;
export const ORB_RADIUS = 8;
/** A living player this close to an orb, center to center, draws it in. */
export const ORB_PULL_RADIUS = 64;
// Faster than the fastest player, so an orb always catches up with whoever draws it in.
const ORB_PULL_SPEED = 400;

/**
 * The share of the way to a player `distance` away that an orb travels in `seconds`: 0 while the
 * player is out of pull reach, 1 once it gets there.
 */
export function orbPullShare(distance: number, seconds: number): number {
  if (distance > ORB_PULL_RADIUS) return 0;
  if (distance === 0) return 1;
  return Math.min(1, (ORB_PULL_SPEED * seconds) / distance);
}

// An enemy is worth one point of experience for every this much health it started with, so
// tougher kinds and later waves drop more.
const HEALTH_PER_XP = 20;
export const RARE_ORB_CHANCE = 0.08;
export const RARE_ORB_XP_MULTIPLIER = 5;

const FIRST_LEVEL_XP = 10;
const LEVEL_XP_GROWTH = 5;

/** The experience in the orb an enemy with this much health leaves behind. */
export const orbXp = (enemyMaxHealth: number, rare: boolean) =>
  Math.max(1, Math.round(enemyMaxHealth / HEALTH_PER_XP)) * (rare ? RARE_ORB_XP_MULTIPLIER : 1);

/** The experience it takes to get from `level` to the next one. */
export const xpToNextLevel = (level: number) => FIRST_LEVEL_XP + LEVEL_XP_GROWTH * (level - 1);

/**
 * The level that this much experience in total reaches, starting from 1, and how far it is to the
 * next one, from 0 to 1.
 */
export function levelOf(xp: number): { level: number; progress: number } {
  let level = 1;
  let left = xp;
  while (left >= xpToNextLevel(level)) {
    left -= xpToNextLevel(level);
    level++;
  }
  return { level, progress: left / xpToNextLevel(level) };
}

import { TICK_RATE } from './constants';

export const EnemyKind = { Monster: 0, Slime: 1, Monkey: 2 } as const;
export type EnemyKind = (typeof EnemyKind)[keyof typeof EnemyKind];

export const SLIME_JUMP_INTERVAL_TICKS = 2 * TICK_RATE;
export const SLIME_JUMP_TICKS = 0.6 * TICK_RATE;
// The middle of a jump is spent in the air, the rest crouching before it and landing after.
export const SLIME_AIRBORNE_FROM = 0.25;
export const SLIME_AIRBORNE_UNTIL = 0.75;
export const SLIME_AIRBORNE_SPEED_MULTIPLIER = 3;
// Spreads the jumps of different slimes over the interval, so a horde does not jump in unison.
const JUMP_OFFSET_PER_ID = 37;

/**
 * How far through its current jump a slime is, from 0 to 1, or -1 between jumps. The jumps follow
 * the clock alone, so server and client agree on them without sending anything. `tick` may be
 * fractional.
 */
export function slimeJumpProgress(tick: number, id: number): number {
  const phase = (tick + id * JUMP_OFFSET_PER_ID) % SLIME_JUMP_INTERVAL_TICKS;
  return phase < SLIME_JUMP_TICKS ? phase / SLIME_JUMP_TICKS : -1;
}

/** How high a slime is in the air at this point of a jump, from 0 on the ground to 1 at the top. */
export function slimeJumpHeight(progress: number): number {
  if (progress <= SLIME_AIRBORNE_FROM || progress >= SLIME_AIRBORNE_UNTIL) return 0;
  const airborne = (progress - SLIME_AIRBORNE_FROM) / (SLIME_AIRBORNE_UNTIL - SLIME_AIRBORNE_FROM);
  return Math.sin(airborne * Math.PI);
}

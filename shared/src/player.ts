import { pushOutOfWalls, type WallGrid } from './buildings';
import { MAP_HEIGHT, MAP_WIDTH, PLAYER_RADIUS, TICK_DT, clamp } from './constants';
import { fireIntervalTicks, playerSpeed, projectileCount, type PowerupLevels } from './powerups';

export const Button = { Up: 1, Down: 2, Left: 4, Right: 8, Shoot: 16 } as const;
export const BUTTON_MASK = 31;

const AIM_UNITS_PER_RADIAN = 32767 / Math.PI;
const SHOT_SEQUENCE_BITS = 14;
const SHOT_SEQUENCE_MASK = (1 << SHOT_SEQUENCE_BITS) - 1;
// The bullets of one shot fan out this far apart, in radians, around where the player aims.
const PROJECTILE_SPREAD = 0.14;

export interface PlayerInput {
  seq: number;
  buttons: number;
  aim: number;
}

// Everything stepPlayer reads or writes. The server and the predicting client must agree on it exactly.
export interface PlayerState {
  x: number;
  y: number;
  fireCooldown: number;
  shotSequence: number;
  alive: boolean;
  powerups: PowerupLevels;
}

export const encodeAim = (radians: number) => Math.round(radians * AIM_UNITS_PER_RADIAN);
export const decodeAim = (aim: number) => aim / AIM_UNITS_PER_RADIAN;

// Deterministic ids let a client match the bullets it predicted with the ones the server reports.
export const bulletIdOf = (slot: number, shotSequence: number) =>
  (slot << SHOT_SEQUENCE_BITS) | shotSequence;
export const bulletOwnerOf = (bulletId: number) => bulletId >> SHOT_SEQUENCE_BITS;

/**
 * Calls `visit` with the id and aim of every bullet of the shot that just took the shot sequence
 * to `shotSequence`. A shot of `count` bullets advances it by that many, one id each, and fans
 * them out evenly around `aim`.
 */
export function forEachBulletOfShot(
  slot: number,
  shotSequence: number,
  aim: number,
  count: number,
  visit: (bulletId: number, aim: number) => void
) {
  const angle = decodeAim(aim);
  for (let k = 0; k < count; k++) {
    const sequence = (shotSequence - count + 1 + k) & SHOT_SEQUENCE_MASK;
    const offset = (k - (count - 1) / 2) * PROJECTILE_SPREAD;
    visit(
      bulletIdOf(slot, sequence),
      encodeAim(Math.atan2(Math.sin(angle + offset), Math.cos(angle + offset)))
    );
  }
}

/**
 * Advances a player by one tick. Walls stop a player, so both sides have to pass the same ones.
 * Returns true when the player fired a shot on this tick, of `projectileCount` bullets.
 */
export function stepPlayer(state: PlayerState, input: PlayerInput, walls: WallGrid): boolean {
  if (!state.alive) return false;

  const { buttons } = input;
  const dx = (buttons & Button.Right ? 1 : 0) - (buttons & Button.Left ? 1 : 0);
  const dy = (buttons & Button.Down ? 1 : 0) - (buttons & Button.Up ? 1 : 0);

  if (dx !== 0 || dy !== 0) {
    const speed = playerSpeed(state.powerups);
    const distance = speed * TICK_DT * (dx !== 0 && dy !== 0 ? Math.SQRT1_2 : 1);
    state.x += dx * distance;
    state.y += dy * distance;
    pushOutOfWalls(walls, state, PLAYER_RADIUS);
    state.x = clamp(state.x, PLAYER_RADIUS, MAP_WIDTH - PLAYER_RADIUS);
    state.y = clamp(state.y, PLAYER_RADIUS, MAP_HEIGHT - PLAYER_RADIUS);
  }

  if (state.fireCooldown > 0) state.fireCooldown--;
  if (buttons & Button.Shoot && state.fireCooldown === 0) {
    state.fireCooldown = fireIntervalTicks(state.powerups);
    state.shotSequence =
      (state.shotSequence + projectileCount(state.powerups)) & SHOT_SEQUENCE_MASK;
    return true;
  }

  return false;
}

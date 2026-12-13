import { ENEMY_MAP_CELL_SIZE, ENEMY_MAP_COLUMNS, ENEMY_MAP_ROWS, clamp } from '../constants';
import { ServerMessage } from './messages';

const ENEMY_MAP_HEADER_BYTES = 1;
const ENEMY_MAP_CELLS = ENEMY_MAP_COLUMNS * ENEMY_MAP_ROWS;

/**
 * Where the enemies are across the whole map, far coarser than a snapshot: one bit per cell, set
 * when at least one enemy stands in it. The message is complete in itself and the same for every
 * client, so a room encodes it once and a client that misses one loses nothing.
 */
export function encodeEnemyMap(
  x: ArrayLike<number>,
  y: ArrayLike<number>,
  count: number
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(ENEMY_MAP_HEADER_BYTES + Math.ceil(ENEMY_MAP_CELLS / 8));
  bytes[0] = ServerMessage.EnemyMap;
  for (let i = 0; i < count; i++) {
    const column = clamp(Math.floor(x[i] / ENEMY_MAP_CELL_SIZE), 0, ENEMY_MAP_COLUMNS - 1);
    const row = clamp(Math.floor(y[i] / ENEMY_MAP_CELL_SIZE), 0, ENEMY_MAP_ROWS - 1);
    const cell = row * ENEMY_MAP_COLUMNS + column;
    bytes[ENEMY_MAP_HEADER_BYTES + (cell >> 3)] |= 1 << (cell & 7);
  }
  return bytes;
}

/** Fills `occupied`, one entry per cell row by row, with 1 where enemies stand and 0 elsewhere. */
export function decodeEnemyMap(data: ArrayBuffer, occupied: Uint8Array) {
  const bytes = new Uint8Array(data, ENEMY_MAP_HEADER_BYTES);
  for (let cell = 0; cell < ENEMY_MAP_CELLS; cell++) {
    occupied[cell] = (bytes[cell >> 3] >> (cell & 7)) & 1;
  }
}

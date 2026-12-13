import type { WallGrid } from '../buildings';
import { BUILD_CELLS } from '../constants';
import { ByteReader, ByteWriter } from './bytes';
import { ClientMessage, ServerMessage } from './messages';

const WALL_REQUEST_BYTES = 3;
const WALLS_HEADER_BYTES = 1;
const WALL_RECORD_BYTES = 4;

/** What a player asks for in one cell of the build grid: a wall bought and built there, or the wall there sold. */
export interface WallRequest {
  cell: number;
  sell: boolean;
}

export function encodeWallRequest({ cell, sell }: WallRequest): Uint8Array<ArrayBuffer> {
  const writer = new ByteWriter(WALL_REQUEST_BYTES);
  writer.u8(sell ? ClientMessage.SellWall : ClientMessage.BuyWall);
  writer.u16(cell);
  return writer.bytes;
}

/** Returns undefined for anything that is not a well formed request to buy or sell a wall. */
export function decodeWallRequest(data: Uint8Array): WallRequest | undefined {
  if (data.byteLength !== WALL_REQUEST_BYTES) return undefined;

  const reader = new ByteReader(data);
  const type = reader.u8();
  const cell = reader.u16();
  const known = type === ClientMessage.BuyWall || type === ClientMessage.SellWall;
  return known && cell < BUILD_CELLS ? { cell, sell: type === ClientMessage.SellWall } : undefined;
}

function encodeWallRecords(
  type: number,
  walls: WallGrid,
  cells: ArrayLike<number>,
  count: number
): Uint8Array<ArrayBuffer> {
  const writer = new ByteWriter(WALLS_HEADER_BYTES + count * WALL_RECORD_BYTES);
  writer.u8(type);
  for (let i = 0; i < count; i++) {
    writer.u16(cells[i]);
    writer.u16(walls[cells[i]]);
  }
  return writer.bytes;
}

/** Every wall there is. A client that receives this forgets the walls it knew before. */
export function encodeWalls(walls: WallGrid): Uint8Array<ArrayBuffer> {
  const cells: number[] = [];
  for (let cell = 0; cell < walls.length; cell++) {
    if (walls[cell] > 0) cells.push(cell);
  }
  return encodeWallRecords(ServerMessage.Walls, walls, cells, cells.length);
}

/**
 * Walls change rarely, so after the first full set only the cells that changed travel, with the
 * health their wall has now. Zero means the wall is gone.
 */
export function encodeWallChanges(
  walls: WallGrid,
  changedCells: ArrayLike<number>,
  count: number
): Uint8Array<ArrayBuffer> {
  return encodeWallRecords(ServerMessage.WallChanges, walls, changedCells, count);
}

/** Reads either wall message and reports the health of each cell in it. */
export function decodeWalls(data: ArrayBuffer, onWall: (cell: number, health: number) => void) {
  const reader = new ByteReader(data);
  reader.u8();
  while (reader.remaining >= WALL_RECORD_BYTES) {
    const cell = reader.u16();
    const health = reader.u16();
    if (cell < BUILD_CELLS) onWall(cell, health);
  }
}

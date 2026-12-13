import {
  BUILD_CELLS,
  BUILD_CELL_SIZE,
  BUILD_COLUMNS,
  BUILD_ROWS,
  WALL_COST,
  clamp,
} from './constants';

/** The health of the wall in every cell of the build grid, row by row. Zero where nothing is built. */
export type WallGrid = Uint16Array;
export const createWallGrid = (): WallGrid => new Uint16Array(BUILD_CELLS);

export const buildColumnAt = (x: number) =>
  clamp(Math.floor(x / BUILD_CELL_SIZE), 0, BUILD_COLUMNS - 1);
export const buildRowAt = (y: number) => clamp(Math.floor(y / BUILD_CELL_SIZE), 0, BUILD_ROWS - 1);
export const buildCellAt = (x: number, y: number) =>
  buildRowAt(y) * BUILD_COLUMNS + buildColumnAt(x);

export const buildCellLeft = (cell: number) => (cell % BUILD_COLUMNS) * BUILD_CELL_SIZE;
export const buildCellTop = (cell: number) => Math.floor(cell / BUILD_COLUMNS) * BUILD_CELL_SIZE;

/** How far a point is from the nearest point of a cell, zero inside the cell. */
export function distanceToBuildCell(cell: number, x: number, y: number): number {
  const left = buildCellLeft(cell);
  const top = buildCellTop(cell);
  const dx = x - clamp(x, left, left + BUILD_CELL_SIZE);
  const dy = y - clamp(y, top, top + BUILD_CELL_SIZE);
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * The rules for a new wall that the builder's own client can check as well: it is paid for and
 * the cell is free. On top of these the server refuses a cell that somebody stands in.
 */
export const canBuildAt = (walls: WallGrid, cell: number, money: number) =>
  money >= WALL_COST && walls[cell] === 0;

/** Whether a circle overlaps a wall. */
export function isTouchingWall(walls: WallGrid, x: number, y: number, radius: number): boolean {
  const firstColumn = buildColumnAt(x - radius);
  const lastColumn = buildColumnAt(x + radius);
  const lastRow = buildRowAt(y + radius);

  for (let row = buildRowAt(y - radius); row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      const cell = row * BUILD_COLUMNS + column;
      if (walls[cell] > 0 && distanceToBuildCell(cell, x, y) < radius) return true;
    }
  }
  return false;
}

/**
 * Moves a circle that overlaps walls back out of them, which lets it slide along a wall and
 * around its corners. A circle whose centre is inside a wall leaves through the nearest side.
 */
export function pushOutOfWalls(walls: WallGrid, body: { x: number; y: number }, radius: number) {
  const firstColumn = buildColumnAt(body.x - radius);
  const lastColumn = buildColumnAt(body.x + radius);
  const lastRow = buildRowAt(body.y + radius);

  for (let row = buildRowAt(body.y - radius); row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      if (walls[row * BUILD_COLUMNS + column] === 0) continue;

      const left = column * BUILD_CELL_SIZE;
      const top = row * BUILD_CELL_SIZE;
      const right = left + BUILD_CELL_SIZE;
      const bottom = top + BUILD_CELL_SIZE;
      const dx = body.x - clamp(body.x, left, right);
      const dy = body.y - clamp(body.y, top, bottom);
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared >= radius * radius) continue;

      if (distanceSquared > 0) {
        const distance = Math.sqrt(distanceSquared);
        const push = (radius - distance) / distance;
        body.x += dx * push;
        body.y += dy * push;
        continue;
      }

      const nearestSide = Math.min(body.x - left, right - body.x, body.y - top, bottom - body.y);
      if (nearestSide === body.x - left) body.x = left - radius;
      else if (nearestSide === right - body.x) body.x = right + radius;
      else if (nearestSide === body.y - top) body.y = top - radius;
      else body.y = bottom + radius;
    }
  }
}

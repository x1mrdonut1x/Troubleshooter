import {
  BUILD_CELLS,
  BUILD_CELL_SIZE,
  BUILD_COLUMNS,
  BUILD_ROWS,
  ENEMY_RADIUS,
  WALL_COST,
  WALL_MAX_HEALTH,
  WALL_SELL_PRICE,
  buildColumnAt,
  buildRowAt,
  canBuildAt,
  createWallGrid,
  distanceToBuildCell,
} from '@troubleshooter/shared';
import type { Enemies } from './Enemies';
import type { Player, Players } from './Players';

// Half the width of the lane that has to be free for an enemy to walk straight at its target.
// A hair narrower than the enemy, so that one sliding along a wall does not count as blocked by
// it, and still too wide for a gap of a single cell, which no enemy fits through.
const WAY_HALF_WIDTH = ENEMY_RADIUS - 1;
const NONE = -1;
// Clients draw a wall's health as a short bar, which this many steps fill smoothly enough. Telling
// them of every single hit would cost a horde at a long wall several times the bytes.
const HEALTH_STEPS_REPORTED = 8;
const HEALTH_PER_STEP = WALL_MAX_HEALTH / HEALTH_STEPS_REPORTED;

/**
 * What the players have built, for now only walls, one per cell of the build grid. A wall stops
 * enemies, players and bullets until enemies have broken it down. Bullets do it no harm.
 */
export class Buildings {
  count = 0;
  readonly health = createWallGrid();
  /** Goes up whenever a wall appears or disappears, which is when routes around the walls go stale. */
  layoutVersion = 0;
  /** The cells whose wall changed since `forgetChanges`, each of them once. Whoever passes them on to the clients forgets them. */
  readonly changedCells = new Uint16Array(BUILD_CELLS);
  changedCount = 0;
  private readonly isChanged = new Uint8Array(BUILD_CELLS);

  /** Sells the player a wall for this cell. Returns false, and takes no money, when it cannot stand there. */
  buy(builder: Player, cell: number, players: Players, enemies: Enemies): boolean {
    if (!builder.alive || !canBuildAt(this.health, cell, builder.money)) return false;
    if (players.isAnyTouchingCell(cell) || enemies.isAnyTouchingCell(cell)) return false;

    builder.money -= WALL_COST;
    this.add(cell);
    return true;
  }

  /** Takes the wall in this cell down and pays the player for it, however damaged it is. Returns false when there is none. */
  sell(seller: Player, cell: number, players: Players): boolean {
    if (!seller.alive || !(this.health[cell] > 0)) return false;

    this.damage(cell, this.health[cell]);
    players.pay(seller.slot, WALL_SELL_PRICE);
    return true;
  }

  /** Puts a new wall into the cell, or repairs the one that is there. */
  add(cell: number) {
    if (this.health[cell] === 0) {
      this.count++;
      this.layoutVersion++;
    }
    this.health[cell] = WALL_MAX_HEALTH;
    this.markChanged(cell);
  }

  damage(cell: number, amount: number) {
    const health = this.health[cell];
    if (health === 0) return;

    const left = Math.max(0, health - amount);
    this.health[cell] = left;
    if (left === 0) {
      this.count--;
      this.layoutVersion++;
    }
    if (Math.ceil(left / HEALTH_PER_STEP) !== Math.ceil(health / HEALTH_PER_STEP)) {
      this.markChanged(cell);
    }
  }

  /** Removes every wall that a circle overlaps. */
  knockDownAround(x: number, y: number, radius: number) {
    if (this.count === 0) return;

    const firstColumn = buildColumnAt(x - radius);
    const lastColumn = buildColumnAt(x + radius);
    const lastRow = buildRowAt(y + radius);
    for (let row = buildRowAt(y - radius); row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const cell = row * BUILD_COLUMNS + column;
        if (distanceToBuildCell(cell, x, y) < radius) this.damage(cell, this.health[cell]);
      }
    }
  }

  /**
   * Of the up to four walls that meet at a corner of the grid, the one nearest to a point.
   * Returns -1 when none of the cells around the corner holds a wall.
   */
  nearestWallAtCorner(column: number, row: number, x: number, y: number): number {
    let nearest = NONE;
    let nearestDistance = Infinity;

    for (let cellRow = row - 1; cellRow <= row; cellRow++) {
      for (let cellColumn = column - 1; cellColumn <= column; cellColumn++) {
        if (cellRow < 0 || cellRow >= BUILD_ROWS || cellColumn < 0 || cellColumn >= BUILD_COLUMNS) {
          continue;
        }
        const cell = cellRow * BUILD_COLUMNS + cellColumn;
        if (this.health[cell] === 0) continue;

        const distance = distanceToBuildCell(cell, x, y);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearest = cell;
        }
      }
    }
    return nearest;
  }

  forgetChanges() {
    for (let i = 0; i < this.changedCount; i++) this.isChanged[this.changedCells[i]] = 0;
    this.changedCount = 0;
  }

  /** Whether an enemy can walk in a straight line from one point to the other without meeting a wall. */
  isWayClear(fromX: number, fromY: number, toX: number, toY: number): boolean {
    if (this.count === 0) return true;

    const dx = toX - fromX;
    const dy = toY - fromY;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length === 0) return true;

    // The lane's edges and its middle are less than a wall apart, so a wall that reaches into
    // the lane crosses one of the three.
    const sideX = (-dy / length) * WAY_HALF_WIDTH;
    const sideY = (dx / length) * WAY_HALF_WIDTH;
    return (
      this.isLineClear(fromX, fromY, toX, toY) &&
      this.isLineClear(fromX + sideX, fromY + sideY, toX + sideX, toY + sideY) &&
      this.isLineClear(fromX - sideX, fromY - sideY, toX - sideX, toY - sideY)
    );
  }

  /** Visits the cells a line passes through one by one, stepping across whichever cell border comes first. */
  private isLineClear(fromX: number, fromY: number, toX: number, toY: number): boolean {
    const { health } = this;
    let column = buildColumnAt(fromX);
    let row = buildRowAt(fromY);
    let steps = Math.abs(buildColumnAt(toX) - column) + Math.abs(buildRowAt(toY) - row);

    const dx = toX - fromX;
    const dy = toY - fromY;
    const columnStep = dx > 0 ? 1 : -1;
    const rowStep = dy > 0 ? 1 : -1;
    // All in fractions of the line: how much of it one cell takes, and where it leaves the first cell.
    const perColumn = dx === 0 ? Infinity : BUILD_CELL_SIZE / Math.abs(dx);
    const perRow = dy === 0 ? Infinity : BUILD_CELL_SIZE / Math.abs(dy);
    const left = column * BUILD_CELL_SIZE;
    const top = row * BUILD_CELL_SIZE;
    let nextColumnAt =
      dx === 0 ? Infinity : (dx > 0 ? left + BUILD_CELL_SIZE - fromX : fromX - left) / Math.abs(dx);
    let nextRowAt =
      dy === 0 ? Infinity : (dy > 0 ? top + BUILD_CELL_SIZE - fromY : fromY - top) / Math.abs(dy);

    for (;;) {
      if (health[row * BUILD_COLUMNS + column] > 0) return false;
      if (steps-- === 0) return true;

      if (nextColumnAt < nextRowAt) {
        nextColumnAt += perColumn;
        column += columnStep;
      } else {
        nextRowAt += perRow;
        row += rowStep;
      }
    }
  }

  private markChanged(cell: number) {
    if (this.isChanged[cell]) return;

    this.isChanged[cell] = 1;
    this.changedCells[this.changedCount++] = cell;
  }
}

import { clamp } from '@troubleshooter/shared';

/**
 * Uniform grid over point positions, rebuilt from scratch every tick with a counting sort.
 * Rebuilding is O(n) and allocation free, which beats maintaining a tree when everything moves every tick.
 */
export class SpatialGrid {
  private readonly columns: number;
  private readonly rows: number;
  private readonly cellStart: Uint32Array;
  private readonly cellItems: Uint16Array;
  private readonly itemCell: Uint32Array;

  constructor(
    width: number,
    height: number,
    private readonly cellSize: number,
    capacity: number
  ) {
    this.columns = Math.ceil(width / cellSize);
    this.rows = Math.ceil(height / cellSize);
    this.cellStart = new Uint32Array(this.columns * this.rows + 1);
    this.cellItems = new Uint16Array(capacity);
    this.itemCell = new Uint32Array(capacity);
  }

  build(xs: Float32Array, ys: Float32Array, count: number) {
    const { cellStart, cellItems, itemCell } = this;
    const cellCount = cellStart.length - 1;

    cellStart.fill(0);
    for (let i = 0; i < count; i++) {
      const cell = this.row(ys[i]) * this.columns + this.column(xs[i]);
      itemCell[i] = cell;
      cellStart[cell]++;
    }

    let total = 0;
    for (let cell = 0; cell < cellCount; cell++) {
      total += cellStart[cell];
      cellStart[cell] = total;
    }
    cellStart[cellCount] = total;

    for (let i = count - 1; i >= 0; i--) {
      cellItems[--cellStart[itemCell[i]]] = i;
    }
  }

  /**
   * Writes the indices of every item whose cell overlaps the given circle into `out`.
   * Returns how many were written. Callers still have to do the exact distance test.
   */
  query(x: number, y: number, radius: number, out: Uint16Array): number {
    const { cellStart, cellItems, columns } = this;
    const firstColumn = this.column(x - radius);
    const lastColumn = this.column(x + radius);
    const lastRow = this.row(y + radius);

    let found = 0;
    for (let row = this.row(y - radius); row <= lastRow; row++) {
      const rowStart = row * columns;
      const end = cellStart[rowStart + lastColumn + 1];
      for (let k = cellStart[rowStart + firstColumn]; k < end; k++) {
        out[found++] = cellItems[k];
      }
    }
    return found;
  }

  private column(x: number) {
    return clamp(Math.floor(x / this.cellSize), 0, this.columns - 1);
  }

  private row(y: number) {
    return clamp(Math.floor(y / this.cellSize), 0, this.rows - 1);
  }
}

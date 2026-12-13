type Column = Uint8Array | Int8Array | Uint16Array | Float32Array;

/**
 * The fields of a set of records as parallel typed arrays (struct of arrays), one record per
 * index. A field that is added here is covered whenever a record is reset or moved, so a new one
 * cannot be forgotten in either.
 */
export class Columns {
  private readonly all: Column[] = [];

  add<T extends Column>(column: T): T {
    this.all.push(column);
    return column;
  }

  /** Zeroes every field of the record at `index`, for a new record to start from. */
  clear(index: number) {
    for (const column of this.all) column[index] = 0;
  }

  /**
   * Overwrites the record at `to` with the one at `from`. Records are removed that way: the last
   * one takes the place of the one that goes.
   */
  copy(from: number, to: number) {
    for (const column of this.all) column[to] = column[from];
  }
}

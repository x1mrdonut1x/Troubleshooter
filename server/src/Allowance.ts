/**
 * How many more messages of one kind a client may send right now. It fills up at a steady rate
 * to a limit. A connection that stalled delivers all it held back in one burst, which the limit
 * lets through, while a client that keeps sending faster than the rate runs the allowance dry.
 */
export class Allowance {
  private left: number;

  constructor(
    private readonly limit: number,
    private readonly perTick: number
  ) {
    this.left = limit;
  }

  /** Call once per tick. */
  refill() {
    this.left = Math.min(this.left + this.perTick, this.limit);
  }

  /** Whether one more message is within the allowance, which it then counts against. */
  take(): boolean {
    if (this.left < 1) return false;

    this.left--;
    return true;
  }
}

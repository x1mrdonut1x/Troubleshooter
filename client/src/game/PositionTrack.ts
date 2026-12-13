import { clamp } from '@troubleshooter/shared';

const CAPACITY = 4;

/**
 * The last few server positions of one entity. Sampling it slightly in the past gives smooth
 * motion between snapshots, however unevenly they arrive.
 */
export class PositionTrack {
  x = 0;
  y = 0;

  private readonly times = [0, 0, 0, 0];
  private readonly xs = [0, 0, 0, 0];
  private readonly ys = [0, 0, 0, 0];
  private count = 0;

  push(time: number, x: number, y: number) {
    if (this.count === CAPACITY) {
      this.times.copyWithin(0, 1);
      this.xs.copyWithin(0, 1);
      this.ys.copyWithin(0, 1);
      this.count--;
    }
    this.times[this.count] = time;
    this.xs[this.count] = x;
    this.ys[this.count] = y;
    this.count++;
  }

  /** Updates x and y to the position at the given time, holding the ends instead of extrapolating. */
  sample(time: number) {
    if (this.count === 0) return;

    let from = this.count - 1;
    while (from > 0 && this.times[from] > time) from--;
    const to = Math.min(from + 1, this.count - 1);

    const span = this.times[to] - this.times[from];
    const progress = span > 0 ? clamp((time - this.times[from]) / span, 0, 1) : 0;
    this.x = this.xs[from] + (this.xs[to] - this.xs[from]) * progress;
    this.y = this.ys[from] + (this.ys[to] - this.ys[from]) * progress;
  }
}

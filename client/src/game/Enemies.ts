import {
  ENEMY_RADIUS,
  TICK_MS,
  distanceToBuildCell,
  type EnemyKind,
  type Snapshot,
} from '@troubleshooter/shared';
import type { EnemySprite } from '../render/EnemySprite';
import type { Renderer } from '../render/Renderer';
import { PositionTrack } from './PositionTrack';

interface EnemyView {
  sprite: EnemySprite;
  track: PositionTrack;
  health: number;
  lastSeenTick: number;
}

/** The enemies in view, interpolated between the snapshots that report them. */
export class Enemies {
  private readonly views = new Map<number, EnemyView>();

  constructor(private readonly renderer: Renderer) {}

  /** Last interpolated position of an enemy, if it is in view. */
  positionOf(id: number): PositionTrack | undefined {
    return this.views.get(id)?.track;
  }

  clear() {
    for (const view of this.views.values()) this.renderer.removeEnemy(view.sprite);
    this.views.clear();
  }

  update(snapshot: Snapshot, serverTime: number) {
    for (let i = 0; i < snapshot.enemyCount; i++) {
      const id = snapshot.enemyIds[i];
      let view = this.views.get(id);
      if (!view) {
        view = {
          sprite: this.renderer.createEnemy(snapshot.enemyKind[i] as EnemyKind),
          track: new PositionTrack(),
          health: 1,
          lastSeenTick: 0,
        };
        this.views.set(id, view);
      }
      view.track.push(serverTime, snapshot.enemyX[i], snapshot.enemyY[i]);
      view.health = snapshot.enemyHealth[i];
      view.lastSeenTick = snapshot.tick;
    }

    for (const [id, view] of this.views) {
      if (view.lastSeenTick !== snapshot.tick) this.remove(id, view);
    }
  }

  /** Plays the death animation where the enemy stood and removes it. */
  kill(id: number) {
    const view = this.views.get(id);
    if (!view) return;

    this.renderer.showEnemyDeath(view.sprite);
    this.remove(id, view);
  }

  draw(renderTime: number) {
    const tick = renderTime / TICK_MS;
    for (const [id, view] of this.views) {
      view.track.sample(renderTime);
      this.renderer.updateEnemy(view.sprite, id, view.track.x, view.track.y, view.health, tick);
    }
  }

  // ponytail: checks every enemy in view, fine for the few dozen own bullets that ask per frame
  // while they cross the map. Bucket the enemies in a grid if fire rate upgrades push that into
  // the hundreds.
  isAnyWithin(x: number, y: number, distance: number): boolean {
    for (const { track } of this.views.values()) {
      const dx = track.x - x;
      const dy = track.y - y;
      if (dx * dx + dy * dy <= distance * distance) return true;
    }
    return false;
  }

  /** Whether an enemy in view stands in the cell of the build grid or reaches into it. */
  isAnyTouchingCell(cell: number): boolean {
    for (const { track } of this.views.values()) {
      if (distanceToBuildCell(cell, track.x, track.y) < ENEMY_RADIUS) return true;
    }
    return false;
  }

  private remove(id: number, view: EnemyView) {
    this.renderer.removeEnemy(view.sprite);
    this.views.delete(id);
  }
}

import type { Texture } from 'pixi.js';
import type { EnemySprite } from '../EnemySprite';

/** How one kind of enemy is drawn. Every enemy of the kind shares it. */
export interface EnemyLook {
  /** Where the collision circle's centre sits inside each frame, as a fraction of the frame. */
  readonly anchor: { x: number; y: number };
  readonly scale: number;
  readonly deathFrames: Texture[];
  /**
   * Poses the sprite of one enemy for the frame being drawn. `tick` is the server tick being
   * shown, and `animationSeconds` how long the client has been drawing.
   */
  pose(
    sprite: EnemySprite,
    id: number,
    x: number,
    y: number,
    health: number,
    tick: number,
    animationSeconds: number
  ): void;
}

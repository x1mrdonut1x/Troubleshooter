import { Assets, type Texture } from 'pixi.js';
import deathUrl from '../../assets/monsters/1/Death.png';
import walkUrl from '../../assets/monsters/1/Walk.png';
import type { EnemySprite } from '../EnemySprite';
import { sliceFrames } from '../frames';
import type { EnemyLook } from './EnemyLook';

const FRAME_SIZE = 96;
const WALK_FRAMES_PER_SECOND = 10;

/** A monster walks, and that is all there is to see of it until it dies. */
export class MonsterLook implements EnemyLook {
  readonly anchor = { x: 0.66, y: 0.78 };
  readonly scale = 1;
  readonly deathFrames: Texture[];
  private readonly walkFrames: Texture[];

  private constructor(walk: Texture, death: Texture) {
    this.walkFrames = sliceFrames(walk, FRAME_SIZE);
    this.deathFrames = sliceFrames(death, FRAME_SIZE);
  }

  static async load(): Promise<MonsterLook> {
    const [walk, death] = await Promise.all(
      [walkUrl, deathUrl].map(url => Assets.load<Texture>(url))
    );
    return new MonsterLook(walk, death);
  }

  /** Monsters start their walk cycle on different frames so a horde does not march in lockstep. */
  pose(
    sprite: EnemySprite,
    id: number,
    x: number,
    y: number,
    health: number,
    tick: number,
    animationSeconds: number
  ) {
    const frame = Math.floor(animationSeconds * WALK_FRAMES_PER_SECOND) + id;
    sprite.update(this.walkFrames[frame % this.walkFrames.length], x, y, health, 0);
  }
}

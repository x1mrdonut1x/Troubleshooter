import { Assets, type Texture } from 'pixi.js';
import sheetUrl from '../../assets/monsters/worm/Worm.png';
import type { EnemySprite } from '../EnemySprite';
import { sliceFrames } from '../frames';
import type { EnemyLook } from './EnemyLook';

// The sheet has a row of crawl frames and a row of death frames, drawn small and shown at twice the size.
const FRAME_SIZE = 32;
const ROW = { crawl: 0, death: 1 };
const CRAWL_FRAMES_PER_SECOND = 10;

/** A monster is a worm that crawls, and that is all there is to see of it until it dies. */
export class MonsterLook implements EnemyLook {
  readonly anchor = { x: 0.5, y: 0.66 };
  readonly scale = 2;
  readonly deathFrames: Texture[];
  private readonly crawlFrames: Texture[];

  private constructor(sheet: Texture) {
    this.crawlFrames = sliceFrames(sheet, FRAME_SIZE, ROW.crawl);
    this.deathFrames = sliceFrames(sheet, FRAME_SIZE, ROW.death);
  }

  static async load(): Promise<MonsterLook> {
    return new MonsterLook(await Assets.load<Texture>(sheetUrl));
  }

  /** Worms start their crawl on different frames so a horde does not move in lockstep. */
  pose(
    sprite: EnemySprite,
    id: number,
    x: number,
    y: number,
    health: number,
    tick: number,
    animationSeconds: number
  ) {
    const frame = Math.floor(animationSeconds * CRAWL_FRAMES_PER_SECOND) + id;
    sprite.update(this.crawlFrames[frame % this.crawlFrames.length], x, y, health, 0);
  }
}

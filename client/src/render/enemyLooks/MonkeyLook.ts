import { Assets, type Texture } from 'pixi.js';
import sheetUrl from '../../assets/monsters/monkey/Monkey.png';
import type { EnemySprite } from '../EnemySprite';
import { sliceFrames } from '../frames';
import type { EnemyLook } from './EnemyLook';

// A row of walk frames, the nose swinging along, and a row of death frames, drawn small and shown at twice the size.
const FRAME_SIZE = 48;
const ROW = { walk: 0, death: 1 };
// The death row is shorter than the walk row, the rest of it is empty.
const DEATH_FRAMES = 6;
const WALK_FRAMES_PER_SECOND = 10;

/** The proboscis monkey boss walks upright, its long nose swinging with every step. */
export class MonkeyLook implements EnemyLook {
  readonly anchor = { x: 0.56, y: 0.71 };
  readonly scale = 2;
  readonly deathFrames: Texture[];
  private readonly walkFrames: Texture[];

  private constructor(sheet: Texture) {
    this.walkFrames = sliceFrames(sheet, FRAME_SIZE, ROW.walk);
    this.deathFrames = sliceFrames(sheet, FRAME_SIZE, ROW.death).slice(0, DEATH_FRAMES);
  }

  static async load(): Promise<MonkeyLook> {
    return new MonkeyLook(await Assets.load<Texture>(sheetUrl));
  }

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

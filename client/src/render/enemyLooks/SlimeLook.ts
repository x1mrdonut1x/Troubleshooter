import { slimeJumpHeight, slimeJumpProgress } from '@troubleshooter/shared';
import { Assets, type Texture } from 'pixi.js';
import sheetUrl from '../../assets/monsters/slime/Slime.png';
import type { EnemySprite } from '../EnemySprite';
import { sliceFrames } from '../frames';
import type { EnemyLook } from './EnemyLook';

// The sheet has a row of frames for each thing a slime does, drawn small and shown at twice the size.
const FRAME_SIZE = 32;
const ROW = { move: 0, jump: 1, death: 2 };
const MOVE_FRAMES_PER_SECOND = 10;
const JUMP_HEIGHT = 24;

/** A slime jumps when the server's clock has it jump, and shuffles along between its jumps. */
export class SlimeLook implements EnemyLook {
  readonly anchor = { x: 0.5, y: 0.66 };
  readonly scale = 2;
  readonly deathFrames: Texture[];
  private readonly moveFrames: Texture[];
  private readonly jumpFrames: Texture[];

  private constructor(sheet: Texture) {
    this.moveFrames = sliceFrames(sheet, FRAME_SIZE, ROW.move);
    this.jumpFrames = sliceFrames(sheet, FRAME_SIZE, ROW.jump);
    this.deathFrames = sliceFrames(sheet, FRAME_SIZE, ROW.death);
  }

  static async load(): Promise<SlimeLook> {
    return new SlimeLook(await Assets.load<Texture>(sheetUrl));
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
    const jump = slimeJumpProgress(tick, id);
    if (jump >= 0) {
      const texture = this.jumpFrames[Math.floor(jump * this.jumpFrames.length)];
      sprite.update(texture, x, y, health, slimeJumpHeight(jump) * JUMP_HEIGHT);
      return;
    }

    const frame = Math.floor(animationSeconds * MOVE_FRAMES_PER_SECOND) + id;
    sprite.update(this.moveFrames[frame % this.moveFrames.length], x, y, health, 0);
  }
}

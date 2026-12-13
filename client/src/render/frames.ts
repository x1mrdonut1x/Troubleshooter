import { Rectangle, Texture } from 'pixi.js';

/** Cuts one row of a sprite sheet into its square frames, left to right. */
export function sliceFrames(texture: Texture, frameSize: number, row = 0): Texture[] {
  return Array.from(
    { length: Math.floor(texture.width / frameSize) },
    (_, index) =>
      new Texture({
        source: texture.source,
        frame: new Rectangle(index * frameSize, row * frameSize, frameSize, frameSize),
      })
  );
}

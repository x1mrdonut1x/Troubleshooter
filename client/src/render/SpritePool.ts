import { Sprite, type Container, type Texture } from 'pixi.js';

/** Sprites are hidden and reused instead of destroyed, a wave spawns and kills hundreds of them. */
export class SpritePool {
  private readonly free: Sprite[] = [];

  constructor(
    private readonly layer: Container,
    private readonly anchor: { x: number; y: number }
  ) {}

  acquire(texture: Texture): Sprite {
    let sprite = this.free.pop();
    if (!sprite) {
      sprite = new Sprite();
      sprite.anchor.copyFrom(this.anchor);
      this.layer.addChild(sprite);
    }
    sprite.texture = texture;
    sprite.visible = true;
    sprite.rotation = 0;
    sprite.scale.set(1);
    return sprite;
  }

  release(sprite: Sprite) {
    sprite.visible = false;
    this.free.push(sprite);
  }
}

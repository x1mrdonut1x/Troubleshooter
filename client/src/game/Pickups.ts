import { createPickupList, decodePickups } from '@troubleshooter/shared';
import type { Sprite } from 'pixi.js';
import type { Renderer } from '../render/Renderer';

/** The powerups lying on the ground. The server sends all of them again whenever one comes or goes. */
export class Pickups {
  private readonly list = createPickupList();
  private readonly sprites: Sprite[] = [];

  constructor(private readonly renderer: Renderer) {}

  clear() {
    for (const sprite of this.sprites) this.renderer.removePickup(sprite);
    this.sprites.length = 0;
  }

  update(message: ArrayBuffer) {
    const { list } = this;
    this.clear();
    decodePickups(message, list);
    for (let i = 0; i < list.count; i++) {
      this.sprites.push(this.renderer.createPickup(list.type[i], list.x[i], list.y[i]));
    }
  }

  draw() {
    for (const sprite of this.sprites) this.renderer.updatePickup(sprite);
  }
}

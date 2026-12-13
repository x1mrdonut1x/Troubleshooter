import { ServerMessage, decodeOrbs, messageTypeOf } from '@troubleshooter/shared';
import type { Sprite } from 'pixi.js';
import type { Renderer } from '../render/Renderer';

interface OrbView {
  sprite: Sprite;
  x: number;
  y: number;
}

/** The experience orbs on the ground: all of them on joining, then the ones dropped and picked up. */
export class Orbs {
  private readonly views = new Map<number, OrbView>();

  constructor(private readonly renderer: Renderer) {}

  clear() {
    for (const { sprite } of this.views.values()) this.renderer.removeOrb(sprite);
    this.views.clear();
  }

  update(message: ArrayBuffer) {
    if (messageTypeOf(message) === ServerMessage.Orbs) this.clear();
    decodeOrbs(
      message,
      (id, x, y, rare) => {
        this.remove(id);
        this.views.set(id, { sprite: this.renderer.createOrb(rare), x, y });
      },
      id => this.remove(id)
    );
  }

  draw() {
    for (const [id, { sprite, x, y }] of this.views) this.renderer.updateOrb(sprite, id, x, y);
  }

  private remove(id: number) {
    const view = this.views.get(id);
    if (!view) return;
    this.renderer.removeOrb(view.sprite);
    this.views.delete(id);
  }
}

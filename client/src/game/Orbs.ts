import { ServerMessage, decodeOrbs, messageTypeOf, orbPullShare } from '@troubleshooter/shared';
import type { Sprite } from 'pixi.js';
import type { Renderer } from '../render/Renderer';
import type { Players } from './Players';

interface OrbView {
  sprite: Sprite;
  x: number;
  y: number;
}

/**
 * The experience orbs on the ground: all of them on joining, then the ones dropped and picked up.
 * Orbs drawn in by a player move here the way they do on the server, which does not send it.
 */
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

  /** Call after the players were drawn. */
  draw(elapsedSeconds: number, players: Players) {
    for (const [id, view] of this.views) {
      const player = players.nearestLiving(view.x, view.y);
      if (player) {
        const dx = player.x - view.x;
        const dy = player.y - view.y;
        const pull = orbPullShare(Math.sqrt(dx * dx + dy * dy), elapsedSeconds);
        view.x += dx * pull;
        view.y += dy * pull;
      }
      this.renderer.updateOrb(view.sprite, id, view.x, view.y);
    }
  }

  private remove(id: number) {
    const view = this.views.get(id);
    if (!view) return;
    this.renderer.removeOrb(view.sprite);
    this.views.delete(id);
  }
}

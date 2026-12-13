import {
  BULLET_LIFETIME_TICKS,
  BULLET_SPEED,
  ENEMY_RADIUS,
  MAP_HEIGHT,
  MAP_WIDTH,
  TICK_DT,
  TICK_MS,
  blastRadius,
  bulletRadius,
  bulletScale,
  decodeAim,
  isTouchingWall,
  type WallGrid,
} from '@troubleshooter/shared';
import type { Sprite } from 'pixi.js';
import type { Renderer } from '../render/Renderer';
import type { Enemies } from './Enemies';

interface BulletView {
  sprite: Sprite;
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  remainingMs: number;
  rotation: number;
  mine: boolean;
  radius: number;
  hitDistance: number;
  scale: number;
  blastRadius: number;
}

/**
 * Bullets are cosmetic on the client: the server reports where each one started and what it hit,
 * and in between it flies along its known straight path.
 */
export class Bullets {
  private readonly views = new Map<number, BulletView>();

  constructor(private readonly renderer: Renderer) {}

  get(id: number): BulletView | undefined {
    return this.views.get(id);
  }

  clear() {
    for (const view of this.views.values()) this.renderer.removeBullet(view.sprite);
    this.views.clear();
  }

  /** `ageTicks` is how long ago the server fired it, so that it shows up where it is by now. */
  spawn(
    id: number,
    x: number,
    y: number,
    aim: number,
    ageTicks: number,
    mine: boolean,
    blastLevel: number
  ) {
    if (this.views.has(id)) return;

    const rotation = decodeAim(aim);
    const scale = bulletScale(blastLevel);
    const velocityX = Math.cos(rotation) * BULLET_SPEED;
    const velocityY = Math.sin(rotation) * BULLET_SPEED;
    this.views.set(id, {
      sprite: this.renderer.createBullet(rotation, scale),
      x: x + velocityX * ageTicks * TICK_DT,
      y: y + velocityY * ageTicks * TICK_DT,
      velocityX,
      velocityY,
      remainingMs: (BULLET_LIFETIME_TICKS - ageTicks) * TICK_MS,
      rotation,
      mine,
      radius: bulletRadius(blastLevel),
      hitDistance: bulletRadius(blastLevel) + ENEMY_RADIUS,
      scale,
      blastRadius: blastRadius(blastLevel),
    });
  }

  /** Ends a bullet where it hit something. One that explodes shows how far its blast reaches. */
  impact(id: number, x: number, y: number) {
    const view = this.views.get(id);
    if (!view) return;

    this.renderer.showImpact(x, y, view.rotation, view.scale);
    if (view.blastRadius > 0) this.renderer.showBlast(x, y, view.blastRadius + ENEMY_RADIUS);
    this.remove(id);
  }

  remove(id: number) {
    const view = this.views.get(id);
    if (!view) return;

    this.renderer.removeBullet(view.sprite);
    this.views.delete(id);
  }

  draw(elapsedMs: number, enemies: Enemies, walls: WallGrid) {
    const elapsedSeconds = elapsedMs / 1000;

    for (const [id, bullet] of this.views) {
      bullet.x += bullet.velocityX * elapsedSeconds;
      bullet.y += bullet.velocityY * elapsedSeconds;
      bullet.remainingMs -= elapsedMs;

      const outside = bullet.x < 0 || bullet.x > MAP_WIDTH || bullet.y < 0 || bullet.y > MAP_HEIGHT;
      if (bullet.remainingMs <= 0 || outside) {
        this.remove(id);
      } else if (isTouchingWall(walls, bullet.x, bullet.y, bullet.radius)) {
        // Walls do not move and every client knows them, so whoever fired it, the bullet goes
        // off here just as it does on the server.
        this.impact(id, bullet.x, bullet.y);
      } else if (bullet.mine && enemies.isAnyWithin(bullet.x, bullet.y, bullet.hitDistance)) {
        // The server decides what a bullet hits. This only hides the player's own bullets where
        // they visibly connect, instead of letting them fly on until the server's verdict arrives.
        this.impact(id, bullet.x, bullet.y);
      } else {
        this.renderer.updateBullet(bullet.sprite, bullet.x, bullet.y);
      }
    }
  }
}

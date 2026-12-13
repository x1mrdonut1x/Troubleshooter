import {
  BULLET_SPEED,
  MAP_HEIGHT,
  MAP_WIDTH,
  Powerup,
  TICK_DT,
  blastRadius,
  bulletDamage,
  forEachBulletOfShot,
  projectileCount,
  bulletRadius,
  decodeAim,
  isTouchingWall,
  type EventWriter,
} from '@troubleshooter/shared';
import type { Buildings } from './Buildings';
import { Columns } from './Columns';
import type { Enemies } from './Enemies';
import type { Player } from './Players';

// Bullets cross the whole map and a shot may fire several, so many can be in flight at once.
const MAX_BULLETS = 4096;

/**
 * Every bullet in flight, stored like the enemies: parallel typed arrays, removal by swap. A bullet
 * flies until it hits something or leaves the map.
 */
export class Bullets {
  count = 0;
  private readonly columns = new Columns();
  private readonly id = this.columns.add(new Uint16Array(MAX_BULLETS));
  private readonly x = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly y = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly velocityX = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly velocityY = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly damage = this.columns.add(new Uint16Array(MAX_BULLETS));
  private readonly blastLevel = this.columns.add(new Uint8Array(MAX_BULLETS));

  constructor(private readonly events: EventWriter) {}

  /**
   * Fires every bullet of the shot the shooter just took. A bullet keeps the damage and the blast
   * its shooter had when firing it.
   */
  spawn(shooter: Player, tick: number) {
    const blastLevel = shooter.powerups[Powerup.Blast];
    const damage = bulletDamage(shooter.powerups);
    const { x, y, slot, shotSequence, aim, powerups } = shooter;

    forEachBulletOfShot(slot, shotSequence, aim, projectileCount(powerups), (id, bulletAim) => {
      if (this.count === MAX_BULLETS) return;

      const angle = decodeAim(bulletAim);
      const index = this.count++;
      this.id[index] = id;
      this.x[index] = x;
      this.y[index] = y;
      this.velocityX[index] = Math.cos(angle) * BULLET_SPEED;
      this.velocityY[index] = Math.sin(angle) * BULLET_SPEED;
      this.damage[index] = damage;
      this.blastLevel[index] = blastLevel;
      this.events.bulletSpawned(id, x, y, bulletAim, tick, blastLevel);
    });
  }

  // ponytail: bullets are tested at their end position only. A bullet covering more than an
  // enemy diameter per tick (3000 px/s at 60 Hz) would tunnel, switch to a swept test before that.
  // A bullet that touches a wall goes off there like one that touches an enemy, and with a blast
  // it hurts the enemies around the wall.
  fly(enemies: Enemies, buildings: Buildings) {
    for (let i = this.count - 1; i >= 0; i--) {
      const x = (this.x[i] += this.velocityX[i] * TICK_DT);
      const y = (this.y[i] += this.velocityY[i] * TICK_DT);
      const outside = x < 0 || x > MAP_WIDTH || y < 0 || y > MAP_HEIGHT;

      let hit = false;
      if (!outside) {
        const radius = bulletRadius(this.blastLevel[i]);
        const blast = blastRadius(this.blastLevel[i]);
        hit = enemies.hitByBullet(this.id[i], x, y, radius, this.damage[i], blast);

        if (!hit && isTouchingWall(buildings.health, x, y, radius)) {
          if (blast > 0) enemies.blast(this.id[i], x, y, this.damage[i], blast);
          hit = true;
        }
      }

      if (outside || hit) this.columns.copy(--this.count, i);
    }
  }
}

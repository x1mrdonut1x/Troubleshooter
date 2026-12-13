import {
  BULLET_LIFETIME_TICKS,
  BULLET_SPEED,
  MAP_HEIGHT,
  MAP_WIDTH,
  Powerup,
  TICK_DT,
  blastRadius,
  bulletDamage,
  bulletIdOf,
  bulletRadius,
  decodeAim,
  isTouchingWall,
  type EventWriter,
} from '@troubleshooter/shared';
import type { Buildings } from './Buildings';
import { Columns } from './Columns';
import type { Enemies } from './Enemies';
import type { Player } from './Players';

const MAX_BULLETS = 1024;

/** Every bullet in flight, stored like the enemies: parallel typed arrays, removal by swap. */
export class Bullets {
  count = 0;
  private readonly columns = new Columns();
  private readonly id = this.columns.add(new Uint16Array(MAX_BULLETS));
  private readonly x = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly y = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly velocityX = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly velocityY = this.columns.add(new Float32Array(MAX_BULLETS));
  private readonly life = this.columns.add(new Uint8Array(MAX_BULLETS));
  private readonly damage = this.columns.add(new Uint16Array(MAX_BULLETS));
  private readonly blastLevel = this.columns.add(new Uint8Array(MAX_BULLETS));

  constructor(private readonly events: EventWriter) {}

  /** A bullet keeps the damage and the blast its shooter had when firing it. */
  spawn(shooter: Player, tick: number) {
    if (this.count === MAX_BULLETS) return;

    const angle = decodeAim(shooter.aim);
    const blastLevel = shooter.powerups[Powerup.Blast];
    const index = this.count++;
    const id = bulletIdOf(shooter.slot, shooter.shotSequence);
    this.id[index] = id;
    this.x[index] = shooter.x;
    this.y[index] = shooter.y;
    this.velocityX[index] = Math.cos(angle) * BULLET_SPEED;
    this.velocityY[index] = Math.sin(angle) * BULLET_SPEED;
    this.life[index] = BULLET_LIFETIME_TICKS;
    this.damage[index] = bulletDamage(shooter.powerups);
    this.blastLevel[index] = blastLevel;
    this.events.bulletSpawned(id, shooter.x, shooter.y, shooter.aim, tick, blastLevel);
  }

  // ponytail: bullets are tested at their end position only. A bullet covering more than an
  // enemy diameter per tick (3000 px/s at 60 Hz) would tunnel, switch to a swept test before that.
  // A bullet that touches a wall goes off there like one that touches an enemy, and with a blast
  // it hurts the enemies around the wall.
  fly(enemies: Enemies, buildings: Buildings) {
    for (let i = this.count - 1; i >= 0; i--) {
      const x = (this.x[i] += this.velocityX[i] * TICK_DT);
      const y = (this.y[i] += this.velocityY[i] * TICK_DT);
      const expired = --this.life[i] === 0;
      const outside = x < 0 || x > MAP_WIDTH || y < 0 || y > MAP_HEIGHT;

      let hit = false;
      if (!expired && !outside) {
        const radius = bulletRadius(this.blastLevel[i]);
        const blast = blastRadius(this.blastLevel[i]);
        hit = enemies.hitByBullet(this.id[i], x, y, radius, this.damage[i], blast);

        if (!hit && isTouchingWall(buildings.health, x, y, radius)) {
          if (blast > 0) enemies.blast(this.id[i], x, y, this.damage[i], blast);
          hit = true;
        }
      }

      if (expired || outside || hit) this.columns.copy(--this.count, i);
    }
  }
}

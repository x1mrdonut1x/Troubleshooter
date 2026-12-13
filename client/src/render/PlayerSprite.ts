import { PLAYER_MAX_HEALTH } from '@troubleshooter/shared';
import { Container, Sprite, Texture } from 'pixi.js';

// Where the collision circle's centre sits inside each frame, as a fraction of the frame. The
// stick figure is drawn facing right.
const ANCHOR = { x: 0.5, y: 0.58 };
// The pixel art is drawn at half size.
const SCALE = 2;
const WALK_FRAMES_PER_SECOND = 10;
// A shot plays out before the next one at the base fire rate, faster fire restarts it.
const SHOOT_FRAMES_PER_SECOND = 15;
const DEATH_FRAMES_PER_SECOND = 8;

const HEALTH_BAR_WIDTH = 44;
const HEALTH_BAR_HEIGHT = 5;
const HEALTH_BAR_OFFSET_Y = -44;
const SHIELD_BLINKS_PER_SECOND = 5;
const SHIELD_BLINK_ALPHA = 0.35;

export interface PlayerFrames {
  idle: Texture[];
  run: Texture[];
  shoot: Texture[];
  death: Texture[];
}

/** A player and the health bar above it. A dead player lies where it fell until it respawns. */
export class PlayerSprite {
  readonly container = new Container();
  private readonly body: Sprite;
  private readonly healthBackground: Sprite;
  private readonly healthFill: Sprite;
  private shotAt = -Infinity;
  private diedAt = -Infinity;
  private wasAlive = true;

  constructor(
    private readonly frames: PlayerFrames,
    tint: number
  ) {
    this.body = new Sprite(frames.idle[0]);
    this.body.anchor.copyFrom(ANCHOR);
    this.body.scale.set(SCALE);
    this.body.tint = tint;

    const healthBackground = new Sprite(Texture.WHITE);
    healthBackground.tint = 0x000000;
    healthBackground.alpha = 0.6;
    healthBackground.setSize(HEALTH_BAR_WIDTH + 2, HEALTH_BAR_HEIGHT + 2);
    healthBackground.position.set(-HEALTH_BAR_WIDTH / 2 - 1, HEALTH_BAR_OFFSET_Y - 1);

    this.healthFill = new Sprite(Texture.WHITE);
    this.healthFill.tint = 0x4ade80;
    this.healthFill.position.set(-HEALTH_BAR_WIDTH / 2, HEALTH_BAR_OFFSET_Y);

    this.healthBackground = healthBackground;
    this.container.addChild(this.body, healthBackground, this.healthFill);
  }

  /** Starts the shooting animation. `animationSeconds` is the clock that `update` is given. */
  shoot(animationSeconds: number) {
    this.shotAt = animationSeconds;
  }

  update(
    x: number,
    y: number,
    facingLeft: boolean,
    moving: boolean,
    health: number,
    alive: boolean,
    shielded: boolean,
    animationSeconds: number
  ) {
    this.container.position.set(x, y);
    if (this.wasAlive && !alive) this.diedAt = animationSeconds;
    this.wasAlive = alive;
    this.healthBackground.visible = alive;
    this.healthFill.visible = alive;

    const { body, frames } = this;
    if (!alive) {
      const frame = Math.floor((animationSeconds - this.diedAt) * DEATH_FRAMES_PER_SECOND);
      body.texture = frames.death[Math.min(frame, frames.death.length - 1)];
      body.alpha = 1;
      return;
    }

    const blinkedOut =
      shielded && Math.floor(animationSeconds * SHIELD_BLINKS_PER_SECOND * 2) % 2 === 1;
    body.alpha = blinkedOut ? SHIELD_BLINK_ALPHA : 1;
    body.scale.x = facingLeft ? -SCALE : SCALE;

    const shootFrame = Math.floor((animationSeconds - this.shotAt) * SHOOT_FRAMES_PER_SECOND);
    if (shootFrame < frames.shoot.length) {
      body.texture = frames.shoot[shootFrame];
    } else {
      const loop = moving ? frames.run : frames.idle;
      body.texture = loop[Math.floor(animationSeconds * WALK_FRAMES_PER_SECOND) % loop.length];
    }
    this.healthFill.setSize(
      Math.max(0, (health / PLAYER_MAX_HEALTH) * HEALTH_BAR_WIDTH),
      HEALTH_BAR_HEIGHT
    );
  }
}

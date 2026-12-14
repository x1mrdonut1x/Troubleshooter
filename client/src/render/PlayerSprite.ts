import { PLAYER_MAX_HEALTH } from '@troubleshooter/shared';
import { Container, Sprite, Texture } from 'pixi.js';

// Where the collision circle's centre sits inside each frame, as a fraction of the frame. Every
// part of the figure is drawn facing right in a frame of the same size, so they all line up.
const ANCHOR = { x: 0.5, y: 0.58 };
// The pixel art is drawn at half size.
const SCALE = 2;
const WALK_FRAMES_PER_SECOND = 10;
// A shot plays out before the next one at the base fire rate, faster fire restarts it.
const SHOOT_FRAMES_PER_SECOND = 15;

const FALL_SECONDS = 0.3;
const GHOST_DELAY_SECONDS = 0.4;
const GHOST_RISE_SECONDS = 1.6;
const GHOST_RISE_HEIGHT = 48;

const HEALTH_BAR_WIDTH = 44;
const HEALTH_BAR_HEIGHT = 5;
// Clears the tallest hat.
const HEALTH_BAR_OFFSET_Y = -62;
const SHIELD_BLINKS_PER_SECOND = 5;
const SHIELD_BLINK_ALPHA = 0.35;

/** Arm frames, each one for the arm nearer to the viewer and one for the arm behind the body. */
export interface ArmFrames {
  idle: Texture;
  walk: Texture[];
  shoot: Texture[];
}

export interface PlayerFrames {
  legsIdle: Texture;
  /** One cycle of steps. The arm frames swing along with it, index for index. */
  legsWalk: Texture[];
  nearArm: ArmFrames;
  farArm: ArmFrames;
  body: Texture;
  /** Tinted, it is what tells the players apart. */
  scarf: Texture;
  head: Texture;
  deadHead: Texture;
  ghost: Texture;
  hats: Texture[];
}

/**
 * The hips drop a pixel on every walk frame except those where the legs pass each other, the
 * frames of the legs are drawn that way. The upper body drops along with them.
 */
const walkBob = (walkFrame: number, walkFrameCount: number) =>
  walkFrame % (walkFrameCount / 2) === 0 ? 0 : 1;

function part(texture: Texture): Sprite {
  const sprite = new Sprite(texture);
  sprite.anchor.copyFrom(ANCHOR);
  return sprite;
}

/**
 * A player and the health bar above it. Legs and arms are separate parts, so a player walks on
 * while it shoots. A dead player falls over and lies where it fell until it respawns.
 */
export class PlayerSprite {
  readonly container = new Container();
  // Mirrored as a whole to face left, and turned as a whole to fall over.
  private readonly figure = new Container();
  private readonly upperBody = new Container();
  private readonly legs: Sprite;
  private readonly nearArm: Sprite;
  private readonly farArm: Sprite;
  private readonly head: Sprite;
  private readonly hat: Sprite;
  private readonly ghost: Sprite;
  private readonly healthBackground: Sprite;
  private readonly healthFill: Sprite;
  private shotAt = -Infinity;
  private diedAt = -Infinity;
  private wasAlive = true;

  constructor(
    private readonly frames: PlayerFrames,
    tint: number
  ) {
    this.legs = part(frames.legsIdle);
    this.farArm = part(frames.farArm.idle);
    const body = part(frames.body);
    this.head = part(frames.head);
    const scarf = part(frames.scarf);
    scarf.tint = tint;
    this.nearArm = part(frames.nearArm.idle);
    this.hat = part(frames.hats[0]);
    this.upperBody.addChild(this.farArm, body, this.head, scarf, this.nearArm, this.hat);
    this.figure.addChild(this.legs, this.upperBody);
    this.figure.scale.set(SCALE);

    this.ghost = part(frames.ghost);
    this.ghost.scale.set(SCALE);

    const healthBackground = new Sprite(Texture.WHITE);
    healthBackground.tint = 0x000000;
    healthBackground.alpha = 0.6;
    healthBackground.setSize(HEALTH_BAR_WIDTH + 2, HEALTH_BAR_HEIGHT + 2);
    healthBackground.position.set(-HEALTH_BAR_WIDTH / 2 - 1, HEALTH_BAR_OFFSET_Y - 1);

    this.healthFill = new Sprite(Texture.WHITE);
    this.healthFill.tint = 0x4ade80;
    this.healthFill.position.set(-HEALTH_BAR_WIDTH / 2, HEALTH_BAR_OFFSET_Y);

    this.healthBackground = healthBackground;
    this.container.addChild(this.figure, this.ghost, healthBackground, this.healthFill);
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
    hat: number,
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

    const { frames, figure } = this;
    this.hat.texture = frames.hats[hat % frames.hats.length];
    if (!alive) {
      this.lieDead(animationSeconds - this.diedAt);
      return;
    }

    this.ghost.visible = false;
    figure.rotation = 0;
    figure.scale.x = facingLeft ? -SCALE : SCALE;
    const blinkedOut =
      shielded && Math.floor(animationSeconds * SHIELD_BLINKS_PER_SECOND * 2) % 2 === 1;
    figure.alpha = blinkedOut ? SHIELD_BLINK_ALPHA : 1;
    this.head.texture = frames.head;

    const walkFrame =
      Math.floor(animationSeconds * WALK_FRAMES_PER_SECOND) % frames.legsWalk.length;
    this.legs.texture = moving ? frames.legsWalk[walkFrame] : frames.legsIdle;
    this.upperBody.y = moving ? walkBob(walkFrame, frames.legsWalk.length) : 0;

    const shootFrame = Math.floor((animationSeconds - this.shotAt) * SHOOT_FRAMES_PER_SECOND);
    for (const [sprite, arm] of [
      [this.nearArm, frames.nearArm],
      [this.farArm, frames.farArm],
    ] as const) {
      if (shootFrame < arm.shoot.length) sprite.texture = arm.shoot[shootFrame];
      else sprite.texture = moving ? arm.walk[walkFrame] : arm.idle;
    }

    this.healthFill.setSize(
      Math.max(0, (health / PLAYER_MAX_HEALTH) * HEALTH_BAR_WIDTH),
      HEALTH_BAR_HEIGHT
    );
  }

  /** Stands still facing right, without the health bar. */
  portrait(hat: number) {
    this.update(0, 0, false, false, hat, PLAYER_MAX_HEALTH, true, false, 0);
    this.healthBackground.visible = false;
    this.healthFill.visible = false;
  }

  /** Falls over backwards, then a ghost rises from the body and fades away. */
  private lieDead(secondsDead: number) {
    const { frames, figure, ghost } = this;
    figure.alpha = 1;
    this.legs.texture = frames.legsIdle;
    this.nearArm.texture = frames.nearArm.idle;
    this.farArm.texture = frames.farArm.idle;
    this.head.texture = frames.deadHead;
    this.upperBody.y = 0;

    const fallen = Math.min(secondsDead / FALL_SECONDS, 1);
    figure.rotation = -Math.sign(figure.scale.x) * (Math.PI / 2) * fallen * fallen;

    const rise = (secondsDead - GHOST_DELAY_SECONDS) / GHOST_RISE_SECONDS;
    ghost.visible = rise > 0 && rise < 1;
    ghost.y = -rise * GHOST_RISE_HEIGHT;
    ghost.alpha = 1 - rise;
  }
}

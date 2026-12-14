import { Sprite, Texture, type Container } from 'pixi.js';
import type { EnemyLook } from './enemyLooks';

const HEALTH_BAR_WIDTH = 32;
const HEALTH_BAR_HEIGHT = 4;
// An enemy turns around only once it has kept moving the other way this long. A hit knocks it
// back for no longer than one snapshot, however many bullets hit it, so it does not turn.
const TURN_MS = 250;

/** An enemy and the health bar that shows above it once it is hurt. */
export class EnemySprite {
  readonly body = new Sprite();
  /** Where the enemy stands, the body is drawn higher while it jumps. */
  groundY = 0;
  private readonly healthBackground = new Sprite(Texture.WHITE);
  private readonly healthFill = new Sprite(Texture.WHITE);
  private placed = false;
  private movingAgainstFacingSince: number | undefined;

  constructor(
    bodyLayer: Container,
    healthLayer: Container,
    public look: EnemyLook
  ) {
    this.healthBackground.tint = 0x000000;
    this.healthBackground.alpha = 0.6;
    this.healthBackground.setSize(HEALTH_BAR_WIDTH + 2, HEALTH_BAR_HEIGHT + 2);
    this.healthFill.tint = 0xff4d4d;

    bodyLayer.addChild(this.body);
    healthLayer.addChild(this.healthBackground, this.healthFill);
  }

  show(look: EnemyLook) {
    this.look = look;
    this.body.anchor.copyFrom(look.anchor);
    this.body.scale.set(look.scale);
    this.body.visible = true;
    this.placed = false;
    this.movingAgainstFacingSince = undefined;
  }

  hide() {
    this.body.visible = false;
    this.healthBackground.visible = false;
    this.healthFill.visible = false;
  }

  /**
   * `health` is how much of its health the enemy has left, from 0 to 1, and `lift` how far above
   * the ground it is drawn. Every kind's sheet faces left, the body is mirrored to walk right.
   */
  update(texture: Texture, x: number, y: number, health: number, lift: number) {
    const { body, healthBackground, healthFill, look } = this;
    if (this.placed) this.turnToward(x - body.x);
    this.placed = true;
    body.position.set(x, y - lift);
    body.texture = texture;
    this.groundY = y;

    const hurt = health < 1;
    healthBackground.visible = hurt;
    healthFill.visible = hurt;
    if (!hurt) return;

    const left = x - HEALTH_BAR_WIDTH / 2;
    // Just above the frame, however large the kind's frames are.
    const top = y - lift - texture.height * look.scale * look.anchor.y;
    healthBackground.position.set(left - 1, top - 1);
    healthFill.position.set(left, top);
    healthFill.setSize(health * HEALTH_BAR_WIDTH, HEALTH_BAR_HEIGHT);
  }

  private turnToward(stepX: number) {
    const { body } = this;
    const againstFacing = body.scale.x > 0 ? stepX > 0 : stepX < 0;
    if (!againstFacing) {
      if (stepX !== 0) this.movingAgainstFacingSince = undefined;
      return;
    }

    const now = performance.now();
    this.movingAgainstFacingSince ??= now;
    if (now - this.movingAgainstFacingSince < TURN_MS) return;

    body.scale.x = -body.scale.x;
    this.movingAgainstFacingSince = undefined;
  }
}

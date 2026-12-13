import { BUILD_CELL_SIZE, buildCellLeft, buildCellTop } from '@troubleshooter/shared';
import { Sprite, Texture, type Container } from 'pixi.js';

const HEALTH_BAR_WIDTH = 24;
const HEALTH_BAR_HEIGHT = 3;
const HEALTH_BAR_TOP = 5;
// A wall about to fall is this much darker than a new one.
const WORN_SHADE = 0.5;

/** A wall and the health bar that shows on it once it is damaged. */
export class WallSprite {
  private readonly body: Sprite;
  private readonly healthBackground = new Sprite(Texture.WHITE);
  private readonly healthFill = new Sprite(Texture.WHITE);

  constructor(layer: Container, texture: Texture) {
    this.body = new Sprite(texture);
    this.body.setSize(BUILD_CELL_SIZE, BUILD_CELL_SIZE);
    this.healthBackground.tint = 0x000000;
    this.healthBackground.alpha = 0.6;
    this.healthBackground.setSize(HEALTH_BAR_WIDTH + 2, HEALTH_BAR_HEIGHT + 2);
    this.healthFill.tint = 0xfacc15;

    layer.addChild(this.body, this.healthBackground, this.healthFill);
  }

  show(cell: number) {
    const left = buildCellLeft(cell);
    const top = buildCellTop(cell);
    const barLeft = left + (BUILD_CELL_SIZE - HEALTH_BAR_WIDTH) / 2;
    const barTop = top + HEALTH_BAR_TOP;

    this.body.position.set(left, top);
    this.body.visible = true;
    this.healthBackground.position.set(barLeft - 1, barTop - 1);
    this.healthFill.position.set(barLeft, barTop);
  }

  hide() {
    this.body.visible = false;
    this.healthBackground.visible = false;
    this.healthFill.visible = false;
  }

  /** `health` is how much of its health the wall has left, from 0 to 1. */
  update(health: number) {
    const hurt = health < 1;
    this.healthBackground.visible = hurt;
    this.healthFill.visible = hurt;
    this.healthFill.setSize(health * HEALTH_BAR_WIDTH, HEALTH_BAR_HEIGHT);

    const shade = Math.round(255 * (WORN_SHADE + (1 - WORN_SHADE) * health));
    this.body.tint = (shade << 16) | (shade << 8) | shade;
  }
}

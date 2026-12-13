import {
  ServerMessage,
  WALL_MAX_HEALTH,
  buildCellAt,
  canBuildAt,
  createWallGrid,
  decodeWalls,
  messageTypeOf,
  type WallRequest,
} from '@troubleshooter/shared';
import type { Renderer } from '../render/Renderer';
import type { WallSprite } from '../render/WallSprite';
import type { Minimap } from './Minimap';

const NONE = -1;

/** Those who can stand where a wall is meant to go. */
interface Bystanders {
  isAnyTouchingCell(cell: number): boolean;
}

/**
 * The walls on the map as the server reports them: all of them when the connection starts, the
 * changed ones after that. It also shows the local player where the next wall would go.
 */
export class Buildings {
  /** The walls the local player's predicted movement runs into, like its movement on the server. */
  readonly walls = createWallGrid();
  private readonly sprites = new Map<number, WallSprite>();
  private buildingOnHold = false;
  // A wall takes a moment to arrive from the server. Until then its cell still looks empty, and
  // must not be asked for again on every frame the pointer rests on it.
  private lastCellAskedFor = NONE;

  constructor(
    private readonly renderer: Renderer,
    private readonly minimap: Minimap
  ) {}

  clear() {
    for (const [cell, sprite] of this.sprites) {
      this.renderer.removeWall(sprite);
      this.minimap.setWall(cell, false);
    }
    this.sprites.clear();
    this.walls.fill(0);
    this.renderer.hideWallAim();
  }

  update(message: ArrayBuffer) {
    if (messageTypeOf(message) === ServerMessage.Walls) this.clear();
    decodeWalls(message, (cell, health) => this.set(cell, health));
  }

  /**
   * While the player aims, marks the cell under the pointer: a wall that stands there with a
   * cross, because a click sells it, an empty cell with the wall a click would build and whether
   * it can stand there as far as this client can tell. A click on an empty cell that is held goes
   * on building in every cell the pointer moves to, a click that sold a wall does nothing more.
   * Returns what to ask the server for, which has the last word.
   */
  aim(
    aiming: boolean,
    clicked: boolean,
    held: boolean,
    pointerX: number,
    pointerY: number,
    builderAlive: boolean,
    money: number,
    players: Bystanders,
    enemies: Bystanders
  ): WallRequest | undefined {
    if (!aiming) this.renderer.hideWallAim();
    if (!clicked && !held) this.buildingOnHold = false;
    if (!aiming && !clicked) return undefined;

    const cell = buildCellAt(pointerX, pointerY);
    if (this.walls[cell] > 0) {
      if (aiming) this.renderer.showWallSellMark(cell);
      if (clicked) this.buildingOnHold = false;
      return clicked && builderAlive ? { cell, sell: true } : undefined;
    }

    if (clicked) {
      this.buildingOnHold = true;
      this.lastCellAskedFor = NONE;
    }
    const allowed =
      builderAlive &&
      canBuildAt(this.walls, cell, money) &&
      !players.isAnyTouchingCell(cell) &&
      !enemies.isAnyTouchingCell(cell);
    if (aiming) this.renderer.showWallPreview(cell, allowed);
    if (!allowed || !this.buildingOnHold || cell === this.lastCellAskedFor) return undefined;

    this.lastCellAskedFor = cell;
    return { cell, sell: false };
  }

  private set(cell: number, health: number) {
    this.walls[cell] = health;

    let sprite = this.sprites.get(cell);
    if (health === 0) {
      if (sprite) this.renderer.removeWall(sprite);
      this.sprites.delete(cell);
      this.minimap.setWall(cell, false);
      return;
    }

    if (!sprite) {
      sprite = this.renderer.createWall(cell);
      this.sprites.set(cell, sprite);
      this.minimap.setWall(cell, true);
    }
    this.renderer.updateWall(sprite, health / WALL_MAX_HEALTH);
  }
}

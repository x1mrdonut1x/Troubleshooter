import {
  BUILD_COLUMNS,
  BUILD_ROWS,
  ENEMY_MAP_CELL_SIZE,
  ENEMY_MAP_COLUMNS,
  ENEMY_MAP_ROWS,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_PLAYERS,
  decodeEnemyMap,
} from '@troubleshooter/shared';
import type { Players } from './Players';

const PIXELS_PER_CELL = 3;
const WORLD_UNITS_PER_PIXEL = ENEMY_MAP_CELL_SIZE / PIXELS_PER_CELL;
const LINE_WIDTH = WORLD_UNITS_PER_PIXEL;
const LOCAL_PLAYER_RADIUS = 3.5 * WORLD_UNITS_PER_PIXEL;
const TEAMMATE_RADIUS = 2.5 * WORLD_UNITS_PER_PIXEL;

const ENEMY_COLOR = '#ff4d4d';
const WALL_COLOR = '#c9a36b';
const LOCAL_PLAYER_COLOR = '#ffffff';
const TEAMMATE_COLOR = '#5ad1ff';
const OUTLINE_COLOR = '#101014';
const VIEW_COLOR = 'rgba(255, 255, 255, 0.75)';

/** The part of the world the window shows. */
export interface WorldArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Overview of the whole map in a corner of the screen. Its enemies come from the server's coarse
 * enemy map, snapshots only hold the ones near the view. They are painted once per message into
 * a layer of one pixel per cell, so a frame costs one image and a few shapes however many there are.
 */
export class Minimap {
  private readonly context: CanvasRenderingContext2D;
  private readonly enemyLayer = new OffscreenCanvas(ENEMY_MAP_COLUMNS, ENEMY_MAP_ROWS);
  private readonly enemyContext = this.enemyLayer.getContext('2d')!;
  private readonly occupied = new Uint8Array(ENEMY_MAP_COLUMNS * ENEMY_MAP_ROWS);
  // The walls get a layer like the enemies', one pixel per cell of the build grid.
  private readonly wallLayer = new OffscreenCanvas(BUILD_COLUMNS, BUILD_ROWS);
  private readonly wallContext = this.wallLayer.getContext('2d')!;

  constructor() {
    const canvas = document.getElementById('minimap') as HTMLCanvasElement;
    const width = MAP_WIDTH / WORLD_UNITS_PER_PIXEL;
    const height = MAP_HEIGHT / WORLD_UNITS_PER_PIXEL;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);

    // Everything below is drawn in world coordinates.
    this.context = canvas.getContext('2d')!;
    this.context.scale(canvas.width / MAP_WIDTH, canvas.height / MAP_HEIGHT);
    this.context.imageSmoothingEnabled = false;
    this.context.lineWidth = LINE_WIDTH;
    this.enemyContext.fillStyle = ENEMY_COLOR;
    this.wallContext.fillStyle = WALL_COLOR;
  }

  setWall(cell: number, standing: boolean) {
    const column = cell % BUILD_COLUMNS;
    const row = Math.floor(cell / BUILD_COLUMNS);
    if (standing) this.wallContext.fillRect(column, row, 1, 1);
    else this.wallContext.clearRect(column, row, 1, 1);
  }

  clear() {
    this.enemyContext.clearRect(0, 0, ENEMY_MAP_COLUMNS, ENEMY_MAP_ROWS);
  }

  setEnemies(enemyMap: ArrayBuffer) {
    const { enemyContext, occupied } = this;
    decodeEnemyMap(enemyMap, occupied);

    this.clear();
    for (let cell = 0; cell < occupied.length; cell++) {
      if (occupied[cell]) {
        enemyContext.fillRect(cell % ENEMY_MAP_COLUMNS, Math.floor(cell / ENEMY_MAP_COLUMNS), 1, 1);
      }
    }
  }

  /** Call after the players were drawn, it shows them where their sprites are. */
  draw(players: Players, localSlot: number, view: WorldArea) {
    const { context } = this;
    context.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);
    context.drawImage(this.wallLayer, 0, 0, MAP_WIDTH, MAP_HEIGHT);
    context.drawImage(
      this.enemyLayer,
      0,
      0,
      ENEMY_MAP_COLUMNS * ENEMY_MAP_CELL_SIZE,
      ENEMY_MAP_ROWS * ENEMY_MAP_CELL_SIZE
    );

    // Inset by half the line, so the outline stays whole where the view touches the map's edge.
    context.strokeStyle = VIEW_COLOR;
    context.strokeRect(
      view.x + LINE_WIDTH / 2,
      view.y + LINE_WIDTH / 2,
      view.width - LINE_WIDTH,
      view.height - LINE_WIDTH
    );

    context.strokeStyle = OUTLINE_COLOR;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      if (slot !== localSlot) this.drawPlayer(players, slot, TEAMMATE_RADIUS, TEAMMATE_COLOR);
    }
    this.drawPlayer(players, localSlot, LOCAL_PLAYER_RADIUS, LOCAL_PLAYER_COLOR);
  }

  private drawPlayer(players: Players, slot: number, radius: number, color: string) {
    const player = players.get(slot);
    if (!player?.alive) return;

    const { context } = this;
    const { x, y } = player.sprite.container;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
    context.stroke();
  }
}

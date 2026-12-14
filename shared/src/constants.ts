export const TICK_RATE = 60;
export const TICK_MS = 1000 / TICK_RATE;
export const TICK_DT = 1 / TICK_RATE;
export const SNAPSHOT_EVERY_TICKS = 3;
export const SNAPSHOT_INTERVAL_MS = TICK_MS * SNAPSHOT_EVERY_TICKS;

export const TILE_SIZE = 256;
export const MAP_WIDTH = TILE_SIZE * 16;
export const MAP_HEIGHT = TILE_SIZE * 16;

// Every client sees at most this much of the world, so the server can bound what it sends.
export const VIEW_WIDTH = 1920;
export const VIEW_HEIGHT = 1080;
export const INTEREST_MARGIN = 200;

// The whole map at the resolution a minimap needs: a cell is about as large as one enemy.
export const ENEMY_MAP_CELL_SIZE = 64;
export const ENEMY_MAP_COLUMNS = Math.ceil(MAP_WIDTH / ENEMY_MAP_CELL_SIZE);
export const ENEMY_MAP_ROWS = Math.ceil(MAP_HEIGHT / ENEMY_MAP_CELL_SIZE);

export const MAX_PLAYERS = 4;
export const MAX_ENEMIES = 1024;

export const MAX_PICKUPS = 64;

// What a player starts with. Powerups improve on the speed, the fire interval and the bullets.
export const PLAYER_RADIUS = 24;
export const PLAYER_SPEED = 160;
export const PLAYER_MAX_HEALTH = 100;
export const PLAYER_FIRE_INTERVAL_TICKS = 36;
export const PLAYER_RESPAWN_TICKS = 10 * TICK_RATE;
// Each player wears one of this many hats, picked at random when it joins a room.
export const PLAYER_HAT_COUNT = 4;

export const BULLET_RADIUS = 6;
export const BULLET_SPEED = 700;
export const BULLET_DAMAGE = 20;

// Every kind of enemy has a body of this one size. The routes around the walls and the gaps
// between them are worked out for it.
export const ENEMY_RADIUS = 25;

export const PICKUP_RADIUS = 16;

export const MONEY_PER_KILL = 5;

// Walls stand on a grid. A cell is narrower than an enemy or a player, it takes a gap of two
// cells to let either of them through.
export const BUILD_CELL_SIZE = 32;
export const BUILD_COLUMNS = Math.ceil(MAP_WIDTH / BUILD_CELL_SIZE);
export const BUILD_ROWS = Math.ceil(MAP_HEIGHT / BUILD_CELL_SIZE);
export const BUILD_CELLS = BUILD_COLUMNS * BUILD_ROWS;
export const WALL_COST = 25;
// Selling a wall gives back four fifths of its price, rounded down.
export const WALL_SELL_PRICE = Math.floor(WALL_COST * 0.8);
export const WALL_MAX_HEALTH = 300;

export const clamp = (value: number, min: number, max: number) =>
  value < min ? min : value > max ? max : value;

// The camera never shows anything outside the map, so near an edge it stops following the player.
export const cameraCenter = (playerCoordinate: number, viewSize: number, mapSize: number) =>
  clamp(playerCoordinate, viewSize / 2, mapSize - viewSize / 2);

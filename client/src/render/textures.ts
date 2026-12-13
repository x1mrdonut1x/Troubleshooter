import { Texture } from 'pixi.js';

// A wall is painted pixel by pixel like the sprites, each of its pixels two world units wide.
const WALL_TEXTURE_SIZE = 16;
const WALL_PLANK_HEIGHT = 5;
// The cross over a wall that a click would sell has as many pixels as the wall it covers.
const SELL_MARK_TEXTURE_SIZE = WALL_TEXTURE_SIZE;

export const BLAST_TEXTURE_RADIUS = 64;

/** A fireball with a bright rim, so that the edge of a blast shows how far it reached. */
export function paintBlast(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = BLAST_TEXTURE_RADIUS * 2;

  const context = canvas.getContext('2d')!;
  const center = BLAST_TEXTURE_RADIUS;
  const gradient = context.createRadialGradient(center, center, 0, center, center, center);
  gradient.addColorStop(0, 'rgba(255, 244, 190, 0.95)');
  gradient.addColorStop(0.5, 'rgba(255, 160, 40, 0.6)');
  gradient.addColorStop(0.85, 'rgba(255, 96, 16, 0.85)');
  gradient.addColorStop(1, 'rgba(255, 64, 0, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'linear';
  return texture;
}

/** A crate of three planks, each with a lit upper edge and a nail at both ends. */
export function paintWall(): Texture {
  const size = WALL_TEXTURE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;

  const context = canvas.getContext('2d')!;
  context.fillStyle = '#3b2413';
  context.fillRect(0, 0, size, size);
  for (let top = 1; top < size - 1; top += WALL_PLANK_HEIGHT) {
    context.fillStyle = '#9c6b3c';
    context.fillRect(1, top, size - 2, WALL_PLANK_HEIGHT - 1);
    context.fillStyle = '#c08f56';
    context.fillRect(1, top, size - 2, 1);
    context.fillStyle = '#e6d5ac';
    context.fillRect(2, top + 2, 1, 1);
    context.fillRect(size - 3, top + 2, 1, 1);
  }

  return Texture.from(canvas);
}

/** How much larger than a wall the frame around one is. */
export const WALL_FRAME_SCALE = (WALL_TEXTURE_SIZE + 2) / WALL_TEXTURE_SIZE;

/** A white outline one wall pixel thick that fits around a wall, to be tinted. */
export function paintWallFrame(): Texture {
  const size = WALL_TEXTURE_SIZE + 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;

  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.clearRect(1, 1, size - 2, size - 2);

  return Texture.from(canvas);
}

/** A red cross with a dark edge, pixel by pixel like the wall under it. */
export function paintSellMark(): Texture {
  const size = SELL_MARK_TEXTURE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;

  const context = canvas.getContext('2d')!;
  for (const [color, halfWidth] of [
    ['#3b0a0a', 2],
    ['#ff3b3b', 1],
  ] as const) {
    context.fillStyle = color;
    for (let row = 1; row < size - 1; row++) {
      context.fillRect(row - halfWidth, row, halfWidth * 2 + 1, 1);
      context.fillRect(size - 1 - row - halfWidth, row, halfWidth * 2 + 1, 1);
    }
  }

  return Texture.from(canvas);
}

// Orbs are painted pixel by pixel and shown at this scale, like the sprites.
export const ORB_TEXTURE_SCALE = 2;
const ORB_COLORS = {
  common: { radius: 3, outline: '#14503c', fill: '#5fe0a0' },
  rare: { radius: 4, outline: '#0c1a6e', fill: '#2f6bff' },
};

/** An experience orb: a plain round dot, green, or for a rare one larger and deep blue. */
export function paintOrb(rare: boolean): Texture {
  const { radius, outline, fill } = rare ? ORB_COLORS.rare : ORB_COLORS.common;
  const size = radius * 2 + 1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;

  const inside = (x: number, y: number) =>
    (x - radius) ** 2 + (y - radius) ** 2 <= radius * radius + radius * 0.8;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x + 1, y) || !inside(x - 1, y) || !inside(x, y + 1) || !inside(x, y - 1);
      context.fillStyle = edge ? outline : fill;
      context.fillRect(x, y, 1, 1);
    }
  }
  return Texture.from(canvas);
}

import { PICKUP_RADIUS } from '@troubleshooter/shared';
import { Texture } from 'pixi.js';

// Pickups are painted at twice their size and shown at half scale, so they stay sharp when zoomed.
export const PICKUP_TEXTURE_SCALE = 2;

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

export function paintPickup({ letter, color }: { letter: string; color: string }): Texture {
  const radius = PICKUP_RADIUS * PICKUP_TEXTURE_SCALE;
  const outline = 3 * PICKUP_TEXTURE_SCALE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = (radius + outline) * 2;

  const context = canvas.getContext('2d')!;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
  context.lineWidth = outline;
  context.strokeStyle = '#101014';
  context.stroke();

  context.font = `bold ${radius * 1.3}px 'Courier New', monospace`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#101014';
  context.fillText(letter, 0, radius * 0.08);

  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'linear';
  return texture;
}

// Orbs are painted pixel by pixel and shown at this scale, like the sprites.
export const ORB_TEXTURE_SCALE = 2;
const ORB_COLORS = {
  common: { radius: 3, outline: '#14503c', dark: '#2fa36e', body: '#5fe0a0', light: '#b4ffd8' },
  rare: { radius: 4, outline: '#0c1a6e', dark: '#1d43c9', body: '#2f6bff', light: '#8db4ff' },
};
const ORB_SHINE = '#ffffff';
const ORB_SPARKLE = '#dff0ff';

/** An experience orb: green, or for a rare one larger, deep blue and with a sparkle beside it. */
export function paintOrb(rare: boolean): Texture {
  const { radius, outline, dark, body, light } = rare ? ORB_COLORS.rare : ORB_COLORS.common;
  const margin = rare ? 3 : 1;
  const size = (radius + margin) * 2 + 1;
  const center = radius + margin;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;

  const inside = (x: number, y: number) =>
    (x - center) ** 2 + (y - center) ** 2 <= radius * radius + radius * 0.8;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x + 1, y) || !inside(x - 1, y) || !inside(x, y + 1) || !inside(x, y - 1);
      const diagonal = x - center + (y - center);
      context.fillStyle = edge
        ? outline
        : diagonal > radius * 0.6
          ? dark
          : diagonal < -radius * 0.4
            ? light
            : body;
      context.fillRect(x, y, 1, 1);
    }
  }

  const shine = center - Math.ceil(radius / 2);
  context.fillStyle = ORB_SHINE;
  context.fillRect(shine, shine, 1, 1);
  if (rare) {
    context.fillRect(shine + 1, shine, 1, 1);
    context.fillStyle = ORB_SPARKLE;
    const sparkleX = size - 2;
    const sparkleY = 1;
    for (const [dx, dy] of [
      [0, 0],
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      context.fillRect(sparkleX + dx, sparkleY + dy, 1, 1);
    }
  }
  return Texture.from(canvas);
}

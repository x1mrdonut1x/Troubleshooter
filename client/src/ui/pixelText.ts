// Each glyph row by row, `#` for a filled pixel. Shorter glyphs are centred on the line. Lowercase
// text is drawn in these uppercase glyphs.
const GLYPHS: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '..#', '..#'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  $: ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
  A: ['###', '#.#', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['###', '#..', '#..', '#..', '###'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '###', '#..', '###'],
  F: ['###', '#..', '###', '#..', '#..'],
  G: ['###', '#..', '#.#', '#.#', '###'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '###'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['###', '#.#', '#.#', '#.#', '###'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['.##.', '#..#', '#..#', '#.#.', '.#.#'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  '.': ['.', '.', '.', '.', '#'],
  ',': ['..', '..', '..', '.#', '#.'],
  '!': ['#', '#', '#', '.', '#'],
  '?': ['###', '..#', '.##', '...', '.#.'],
  "'": ['#', '#', '.', '.', '.'],
  '-': ['...', '...', '###', '...', '...'],
  _: ['...', '...', '...', '...', '###'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
  '(': ['.#', '#.', '#.', '#.', '.#'],
  ')': ['#.', '.#', '.#', '.#', '#.'],
  '[': ['##', '#.', '#.', '#.', '##'],
  ']': ['##', '.#', '.#', '.#', '##'],
  '%': ['#.#', '..#', '.#.', '#..', '#.#'],
  '+': ['...', '.#.', '###', '.#.', '...'],
  '=': ['...', '###', '...', '###', '...'],
  '<': ['..#', '.#.', '#..', '.#.', '..#'],
  '>': ['#..', '.#.', '..#', '.#.', '#..'],
  '#': ['#.#', '###', '#.#', '###', '#.#'],
  ':': ['#', '.', '#'],
  ' ': ['..'],
};
const LINE_HEIGHT = 7;
const GLYPH_GAP = 1;
const SHADOW_OFFSET = 1;
const SHADOW_COLOR = '#101014';

const BAR_GAP = 3;
const BAR_WIDTH = 40;
const BAR_BACKGROUND = '#23263a';

const glyphsOf = (text: string) =>
  [...text.toUpperCase()].map(character => GLYPHS[character] ?? []);

const widthOf = (glyphs: string[][]) =>
  glyphs.reduce((sum, glyph) => sum + (glyph[0]?.length ?? 0) + GLYPH_GAP, 0) - GLYPH_GAP;

/** Sizes the canvas in its own pixels and shows each of them as a square of `pixelSize` screen pixels. */
function resize(canvas: HTMLCanvasElement, width: number, pixelSize: number) {
  canvas.width = width + SHADOW_OFFSET;
  canvas.height = LINE_HEIGHT + SHADOW_OFFSET;
  canvas.style.width = `${canvas.width * pixelSize}px`;
  canvas.style.height = `${canvas.height * pixelSize}px`;
  return canvas.getContext('2d')!;
}

function paintGlyphs(context: CanvasRenderingContext2D, glyphs: string[][], color: string) {
  for (const [offset, fill] of [
    [SHADOW_OFFSET, SHADOW_COLOR],
    [0, color],
  ] as const) {
    context.fillStyle = fill;
    let left = offset;
    for (const glyph of glyphs) {
      const top = offset + (LINE_HEIGHT - glyph.length) / 2;
      glyph.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          if (row[x] === '#') context.fillRect(left + x, top + y, 1, 1);
        }
      });
      left += (glyph[0]?.length ?? 0) + GLYPH_GAP;
    }
  }
}

/**
 * Draws text in the glyphs above into a canvas, one canvas pixel per glyph pixel, with a drop
 * shadow. Shown enlarged with `image-rendering: pixelated`, that gives text made of big square
 * pixels like the sprites, which no font on the player's machine would.
 */
export function drawPixelText(
  canvas: HTMLCanvasElement,
  text: string,
  color: string,
  pixelSize: number
) {
  const glyphs = glyphsOf(text);
  paintGlyphs(resize(canvas, widthOf(glyphs), pixelSize), glyphs, color);
}

/** A new canvas showing `text` like `drawPixelText` does, for text that has no canvas of its own yet. */
export function pixelTextCanvas(text: string, color: string, pixelSize: number) {
  const canvas = document.createElement('canvas');
  canvas.className = 'pixel-text';
  drawPixelText(canvas, text, color, pixelSize);
  return canvas;
}

/**
 * The level as pixel text, `LV` and its number, and beside it a bar as tall as the text that is
 * filled as far as `progress`, from 0 to 1, goes.
 */
export function drawLevelBar(
  canvas: HTMLCanvasElement,
  level: number,
  progress: number,
  color: string,
  highlight: string,
  pixelSize: number
) {
  const glyphs = glyphsOf(`LV${level}`);
  const textWidth = widthOf(glyphs);
  const context = resize(canvas, textWidth + BAR_GAP + BAR_WIDTH, pixelSize);
  paintGlyphs(context, glyphs, color);

  const left = textWidth + BAR_GAP;
  const inner = BAR_WIDTH - 2;
  const filled = Math.round(Math.min(1, Math.max(0, progress)) * inner);
  context.fillStyle = SHADOW_COLOR;
  context.fillRect(left + SHADOW_OFFSET, SHADOW_OFFSET, BAR_WIDTH, LINE_HEIGHT);
  context.fillRect(left, 0, BAR_WIDTH, LINE_HEIGHT);
  context.fillStyle = BAR_BACKGROUND;
  context.fillRect(left + 1, 1, inner, LINE_HEIGHT - 2);
  if (filled === 0) return;
  context.fillStyle = color;
  context.fillRect(left + 1, 1, filled, LINE_HEIGHT - 2);
  context.fillStyle = highlight;
  context.fillRect(left + 1, 1, filled, 1);
}

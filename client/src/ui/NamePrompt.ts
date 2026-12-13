import { PLAYER_NAME_MAX_LENGTH, normalizePlayerName } from '@troubleshooter/shared';
import { drawPixelText, pixelTextCanvas } from './pixelText';

const STORAGE_KEY = 'playerName';
const TITLE_COLOR = '#ffd54a';
const TEXT_COLOR = '#f2f2f2';
const TITLE_PIXEL_SIZE = 6;
const TEXT_PIXEL_SIZE = 4;
const CURSOR_BLINK_MS = 500;
const DISALLOWED_CHARACTERS = /[^A-Za-z0-9 ]/g;

/**
 * Asks for the player's name before the game starts, offering the last one used. The typing
 * happens in a real but invisible text field, and the name is drawn over it in pixel glyphs.
 */
export function askPlayerName(): Promise<string> {
  const input = document.createElement('input');
  input.maxLength = PLAYER_NAME_MAX_LENGTH;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.ariaLabel = 'Your name';
  input.value = localStorage.getItem(STORAGE_KEY) ?? '';

  const typed = document.createElement('canvas');
  typed.className = 'pixel-text';
  const field = document.createElement('label');
  field.className = 'name-field';
  field.append(typed, input);

  const play = document.createElement('button');
  play.className = 'pixel-button';
  play.ariaLabel = 'Play';
  play.append(pixelTextCanvas('PLAY', TEXT_COLOR, TEXT_PIXEL_SIZE));

  const prompt = document.createElement('form');
  prompt.id = 'name-prompt';
  prompt.append(pixelTextCanvas('ENTER YOUR NAME', TITLE_COLOR, TITLE_PIXEL_SIZE), field, play);

  let cursorShown = true;
  const draw = () =>
    drawPixelText(typed, input.value + (cursorShown ? '_' : ' '), TEXT_COLOR, TEXT_PIXEL_SIZE);
  const blink = setInterval(() => {
    cursorShown = !cursorShown;
    draw();
  }, CURSOR_BLINK_MS);
  const update = () => {
    input.value = input.value.replace(DISALLOWED_CHARACTERS, '');
    play.disabled = normalizePlayerName(input.value) === undefined;
    cursorShown = true;
    draw();
  };
  input.addEventListener('input', update);
  update();

  // Typing a name must not move the player or toggle the sound.
  const keepKeys = (event: KeyboardEvent) => event.stopPropagation();
  prompt.addEventListener('keydown', keepKeys);
  prompt.addEventListener('keyup', keepKeys);

  document.body.append(prompt);
  input.focus();

  return new Promise(resolve => {
    prompt.addEventListener('submit', event => {
      event.preventDefault();
      const name = normalizePlayerName(input.value);
      if (!name) return;

      localStorage.setItem(STORAGE_KEY, name);
      clearInterval(blink);
      prompt.remove();
      resolve(name);
    });
  });
}

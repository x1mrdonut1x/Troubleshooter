export const PLAYER_NAME_MAX_LENGTH = 12;
const PLAYER_NAME_PATTERN = new RegExp(`^[A-Z0-9 ]{1,${PLAYER_NAME_MAX_LENGTH}}$`);

/** One finished game: who played it and the wave everyone died in. */
export interface GameScore {
  names: string[];
  wave: number;
}

/** Names are shown in pixel glyphs, so they are uppercase and use only characters those glyphs have. */
export function normalizePlayerName(raw: string): string | undefined {
  const name = raw.trim().replace(/ +/g, ' ').toUpperCase();
  return PLAYER_NAME_PATTERN.test(name) ? name : undefined;
}

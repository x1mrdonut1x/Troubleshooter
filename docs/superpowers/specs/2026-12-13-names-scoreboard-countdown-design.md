# Player names, scoreboard, wave countdown, pixel-art text

## Intent
Players enter a name before playing, see a scoreboard of every game played when a game ends,
and get a warning before each wave. All on-screen text looks like the pixel-art sprites.

## Decided
- Score of a game: the wave reached. One scoreboard row per game: player names and wave, best first.
- Name prompt before connecting, up to 12 characters (letters, digits, space), prefilled with the
  last name used (localStorage). Sent to the server in the join URL.
- The server records a game when every player is dead, keeps the list in memory (lost on restart),
  and serves it at `GET /scores`.
- Game-over pause goes from 3 to 10 seconds; the client shows GAME OVER and the scoreboard during it.
- In the last 5 seconds before any wave: `WAVE BEGINS IN N`, a bit above the middle, above the
  GAME OVER / RESPAWNING banner.
- Pixel art: the pixel alphabet in `pixelText.ts` is completed and every on-screen text uses it.

## Approaches
1. Extend the existing hand-made pixel glyphs (chosen): consistent with the current HUD, no assets.
2. Bundle a pixel webfont: less code for DOM text, but a new asset and a look that differs from
   the existing glyphs.

## Non-goals
Persistent storage, accounts, per-player scores.

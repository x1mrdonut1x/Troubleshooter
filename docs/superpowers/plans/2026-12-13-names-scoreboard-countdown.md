# Player names, scoreboard, wave countdown, pixel-art text Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask for a name before playing, record every game's wave on the server, show the scoreboard at game over, warn before waves, and draw all on-screen text in pixel art.

**Architecture:** A shared `scores.ts` defines the name rule and the score record. The server keeps an in-memory `Scoreboard`, each `Room` records into it the tick everyone dies, and `main.ts` serves it at `GET /scores`. The client prompts for the name before connecting, fetches the scores at game over, and draws every text with the glyphs in `pixelText.ts`.

**Tech Stack:** TypeScript, Node `http` + `ws`, PixiJS client, `node:test` via `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-names-scoreboard-countdown-design.md`

## Global Constraints

- Score = wave reached; one row per game: names and wave, best wave first.
- Name: up to 12 characters, letters, digits, space; stored uppercase; last name prefilled from `localStorage`.
- Scores live in server memory only, served at `GET /scores` with `Access-Control-Allow-Origin: *`.
- Game-over pause: 10 seconds (`GAME_OVER_TICKS = 10 * TICK_RATE`).
- Countdown text: `WAVE BEGINS IN N` for N = 5..1, above the GAME OVER / RESPAWNING banner.
- No new dependencies. No em dashes in copy.

## Review Focus

- Name with only spaces or forbidden characters: server falls back to `PLAYER N` (slot + 1).
- A reconnecting player keeps its slot and its name in the recorded game.
- Countdown while frozen at game over: hidden while everyone is dead.
- Scoreboard fetch fails (server down): game over still shows, scoreboard says `NO SCORES`.
- Text containing characters without a glyph (room codes with `-`, `_`): every character the game writes has a glyph.

---

### Task 1: Shared name rule and score record

**Files:**
- Create: `shared/src/scores.ts`
- Modify: `shared/src/index.ts` (export it), `shared/src/protocol/welcome.ts` (`joinUrl` takes `name`)
- Test: `shared/src/shared.test.ts`

**Interfaces:**
- Produces: `PLAYER_NAME_MAX_LENGTH = 12`; `normalizePlayerName(raw: string): string | undefined` (trim, collapse spaces, uppercase, `undefined` unless `/^[A-Z0-9 ]{1,12}$/`); `interface GameScore { names: string[]; wave: number }`; `joinUrl(serverUrl, room?, session?, name?)` appends `name=<encodeURIComponent(name)>`.

- [ ] **Step 1: Tests** `normalizePlayerName('  ann  lee ') === 'ANN LEE'`, `normalizePlayerName('   ') === undefined`, `normalizePlayerName('a<b') === undefined`, `normalizePlayerName('x'.repeat(13)) === undefined`; `joinUrl('ws://h', 'r', undefined, 'ANN LEE')` ends with `&room=r&name=ANN%20LEE`.
- [ ] **Step 2: Run** `yarn tsx --test shared/src/shared.test.ts`, expect the new tests to fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, expect pass.

### Task 2: Server records games and serves them

**Files:**
- Create: `server/src/Scoreboard.ts`
- Modify: `server/src/Room.ts`, `server/src/World.ts`, `server/src/main.ts`
- Test: `server/src/Room.test.ts`

**Interfaces:**
- Consumes: `normalizePlayerName`, `GameScore` (Task 1).
- Produces: `class Scoreboard { record(score: GameScore): void; get best(): GameScore[] }` (sorted by wave, newest first on ties); `new Room(code: string, scoreboard = new Scoreboard())`; `room.join(socket, session?, name?)`; `World.gameOver: boolean` (true from the tick everyone died until `finished`).

- [ ] **Step 1: Test** `'a game is recorded with every player's name and the wave reached when everyone dies'`: room with a fresh `Scoreboard`, join `'ANN'` and a second player with name `'<<'`, tick past the first wave start (4 s), set every `room['world'].players.slots[i].alive = false`, tick once; `assert.deepEqual(scoreboard.best, [{ names: ['ANN', 'PLAYER 2'], wave: 1 }])`; tick 1 more second, still one entry.
- [ ] **Step 2: Run** `yarn tsx --test server/src/Room.test.ts`, expect fail.
- [ ] **Step 3: Implement.** `Client` gets `name`; a returning session keeps its name. In `Room.tick`, right after `world.step()` and before snapshots, record once per world when `world.gameOver` turns true. `GAME_OVER_TICKS` becomes `10 * TICK_RATE`. `main.ts`: one `Scoreboard` shared by all rooms, passes `query.get('name')` to `join`; the HTTP handler answers `GET /scores` with JSON of `scoreboard.best` and the CORS header, other paths unchanged.
- [ ] **Step 4: Run** `yarn tsx --test server/src/Room.test.ts server/src/World.test.ts`, expect pass.

### Task 3: Complete pixel alphabet and DOM helper

**Files:**
- Modify: `client/src/ui/pixelText.ts`

**Interfaces:**
- Produces: glyphs for `A-Z`, `0-9`, and `. , ! ? ' - _ / ( ) [ ] % + = < > # :` and space, 5 rows tall like the existing ones; `glyphsOf` uppercases its input; `pixelTextCanvas(text: string, color: string, pixelSize: number): HTMLCanvasElement` returns a new canvas drawn with `drawPixelText` and `image-rendering: pixelated`.

- [ ] **Step 1: Implement** the missing glyphs and the helper.
- [ ] **Step 2: Run** `yarn typecheck`, expect no errors.

### Task 4: All HUD text in pixel art, plus wave countdown

**Files:**
- Modify: `client/src/ui/Hud.ts`, `client/index.html`, `client/src/index.css`, `client/src/game/Game.ts`

**Interfaces:**
- Consumes: `pixelTextCanvas`, `drawPixelText` (Task 3).
- Produces: `hud.setWaveCountdown(seconds: number | undefined)` drawing `WAVE BEGINS IN ${seconds}` into a new `#wave-countdown` canvas (pixel size 8, centred, `top: 28%`), hidden for `undefined`.

- [ ] **Step 1: Implement.** Status lines, log entries (cyan time, white text), build hint, powerup labels and `showMessage` render through `pixelTextCanvas` (pixel size 2 for logs, hint, powerups; 3 for status; 6 for messages) instead of text nodes. `Game.receiveSnapshot` calls `setWaveCountdown` with the whole seconds left when 1 to 5 and nobody-all-dead, otherwise `undefined`.
- [ ] **Step 2: Run** `yarn typecheck && yarn lint`, expect clean.

### Task 5: Name prompt and game-over scoreboard

**Files:**
- Create: `client/src/ui/NamePrompt.ts`, `client/src/ui/Scoreboard.ts`, `client/src/net/scores.ts`
- Modify: `client/src/main.ts`, `client/src/game/Game.ts`, `client/index.html`, `client/src/index.css`

**Interfaces:**
- Consumes: `normalizePlayerName`, `PLAYER_NAME_MAX_LENGTH`, `GameScore`, `joinUrl` (Task 1); `pixelTextCanvas` (Task 3).
- Produces: `askPlayerName(): Promise<string>` (pixel `ENTER YOUR NAME` title, a pixel-drawn field mirroring a transparent real `<input maxlength=12>`, blinking `_`, pixel `PLAY` button, Enter submits, disabled until the name normalizes, prefilled from and saved to `localStorage['playerName']`); `fetchScores(httpUrl: string): Promise<GameScore[]>`; `class Scoreboard { show(scores: GameScore[]): void; hide(): void }` (pixel table `WAVE  PLAYERS`, best 10 rows, `NO SCORES` when empty, under the GAME OVER banner); `Game` constructor gains `loadScores: () => Promise<GameScore[]>` and shows/hides the scoreboard on the all-dead transition.

- [ ] **Step 1: Implement.** `main.ts` awaits `askPlayerName()` before the connect loop and passes the name to `joinUrl`; the scores URL is `serverUrl()` with `ws` replaced by `http` plus `/scores`. A failed fetch shows `NO SCORES`.
- [ ] **Step 2: Run** `yarn typecheck && yarn lint`, expect clean.

### Task 6: Verify in the browser

- [ ] Start `server` and `client` from `.claude/launch.json`; enter a name; check the countdown before wave 1; die and check GAME OVER plus the scoreboard row with the name and wave; check all text is pixel art; check `GET http://localhost:3100/scores`.

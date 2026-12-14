import { WALL_COST, WALL_SELL_PRICE, levelOf } from '@troubleshooter/shared';
import { HEART_ICON, ICONS, PICKUPS, sheetElement } from './icons';
import { drawLevelBar, drawPixelText, pixelTextCanvas } from './pixelText';
import { POWERUP_STYLES } from './powerupStyles';
import { ScoreTable } from './ScoreTable';

const MAX_LOG_ENTRIES = 10;
const REFRESH_INTERVAL_MS = 250;
const TEXT_COLOR = '#f2f2f2';
const MONEY_COLOR = '#ffd54a';
const MONEY_PIXEL_SIZE = 8;
const LEVEL_COLOR = '#4a9dff';
const LEVEL_HIGHLIGHT = '#a8d4ff';
const LEVEL_PIXEL_SIZE = 5;
const GAME_OVER_COLOR = '#ff4d4d';
const CONNECTION_STATUS_COLOR = '#ff4d4d';
const CONNECTION_STATUS_PIXEL_SIZE = 3;
const GAME_OVER_PIXEL_SIZE = 12;
// Smaller than game over, the longer text would not fit across a small window otherwise.
const RESPAWN_PIXEL_SIZE = 8;
const COUNTDOWN_COLOR = '#ffd54a';
const COUNTDOWN_PIXEL_SIZE = 8;
// The countdown shows only in this many last seconds before a wave.
const COUNTDOWN_SECONDS = 5;
const NEXT_WAVE_PIXEL_SIZE = 4;
const HEALTH_PIXEL_SIZE = 4;
const MESSAGE_PIXEL_SIZE = 5;
const STATUS_PIXEL_SIZE = 3;
const SMALL_PIXEL_SIZE = 2;
const LOG_TIME_COLOR = '#00ffff';
// Wave, enemies, ping and frame rate.
const STATUS_LINES = 4;
const ICON_PIXEL_SIZE = 2;
// The pickup sheet is drawn with its pixels doubled already.
const PICKUP_PIXEL_SIZE = 1;

export class Hud {
  readonly scores = new ScoreTable();
  private readonly status = document.getElementById('hud')!;
  private readonly logs = document.getElementById('game-logs')!;
  private readonly message = document.getElementById('loading') as HTMLCanvasElement;
  private readonly connectionStatus = document.getElementById(
    'connection-status'
  ) as HTMLCanvasElement;
  private readonly money = document.getElementById('money') as HTMLCanvasElement;
  private readonly level = document.getElementById('level') as HTMLCanvasElement;
  private readonly banner = document.getElementById('banner') as HTMLCanvasElement;
  private readonly nextWave = document.getElementById('next-wave') as HTMLCanvasElement;
  private readonly waveCountdown = document.getElementById('wave-countdown') as HTMLCanvasElement;
  private readonly health = document.createElement('canvas');
  private readonly statusLines = Array.from({ length: STATUS_LINES }, () =>
    this.status.appendChild(pixelTextCanvas('', TEXT_COLOR, STATUS_PIXEL_SIZE))
  );
  private readonly powerupLabels = POWERUP_STYLES.map(({ color }, type) => {
    const row = document.createElement('div');
    const label = pixelTextCanvas('', color, SMALL_PIXEL_SIZE);
    row.className = 'powerup';
    row.append(sheetElement(PICKUPS, type, PICKUP_PIXEL_SIZE), label);
    document.getElementById('powerups')!.append(row);
    return label;
  });
  private readonly shownPowerups: number[] = [];
  private shownMoney = -1;
  private shownXp = -1;
  private shownHealth = -1;
  private shownBanner = '';
  private shownNextWave = '';
  private shownCountdown: number | undefined;

  private statusText: string[] = [];
  private frames = 0;
  private framesPerSecond = 0;
  private lastRefresh = performance.now();

  constructor() {
    document
      .getElementById('health')!
      .append(sheetElement(ICONS, HEART_ICON, ICON_PIXEL_SIZE), this.health);
    document
      .getElementById('build-hint')!
      .append(
        pixelTextCanvas(
          `Hold right mouse button, click left: build a wall for $${WALL_COST}, ` +
            `or sell one for $${WALL_SELL_PRICE}. M: sound on or off`,
          TEXT_COLOR,
          SMALL_PIXEL_SIZE
        )
      );
    this.showMessage('Loading...');
  }

  /** The large message in the middle of the screen while there is no game, hidden for an empty text. */
  showMessage(text: string) {
    this.message.hidden = text === '';
    drawPixelText(this.message, text, TEXT_COLOR, MESSAGE_PIXEL_SIZE);
  }

  /** In the top left corner over whatever is on screen, hidden for an empty text. */
  showConnectionStatus(text: string) {
    this.connectionStatus.hidden = text === '';
    drawPixelText(
      this.connectionStatus,
      text,
      CONNECTION_STATUS_COLOR,
      CONNECTION_STATUS_PIXEL_SIZE
    );
  }

  setStatus(wave: number, enemiesRemaining: number, roundTripMs: number, usesUdp: boolean) {
    this.statusText = [
      `Wave ${wave}`,
      `Enemies ${enemiesRemaining}`,
      `Ping ${Math.round(roundTripMs)} ms ${usesUdp ? 'UDP' : 'TCP'}`,
    ];
  }

  /** The player's health beside a heart, at the top right under the wave countdown. */
  setHealth(health: number) {
    if (health === this.shownHealth) return;

    this.shownHealth = health;
    drawPixelText(this.health, `${health}`, TEXT_COLOR, HEALTH_PIXEL_SIZE);
  }

  /** The player's money, large at the top of the screen. */
  setMoney(money: number) {
    if (money === this.shownMoney) return;

    this.shownMoney = money;
    drawPixelText(this.money, `$${money}`, MONEY_COLOR, MONEY_PIXEL_SIZE);
  }

  /** Shown while every player is dead, until the server starts a new game. */
  showGameOver() {
    this.showBanner('GAME OVER', GAME_OVER_COLOR, GAME_OVER_PIXEL_SIZE);
  }

  /** Shown while the player is dead and the others play on, counting down to its return. */
  showRespawning(seconds: number) {
    this.showBanner(`RESPAWNING IN ${seconds}`, TEXT_COLOR, RESPAWN_PIXEL_SIZE);
  }

  hideBanner() {
    this.showBanner('', '', 0);
  }

  /** The time until the next wave, at the top right. */
  setNextWave(seconds: number) {
    const text = `NEXT WAVE IN ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (text === this.shownNextWave) return;

    this.shownNextWave = text;
    drawPixelText(this.nextWave, text, TEXT_COLOR, NEXT_WAVE_PIXEL_SIZE);
  }

  /**
   * Warns of the next wave above the middle of the screen in its last few seconds. Hidden
   * otherwise, and for `undefined`.
   */
  setWaveCountdown(seconds: number | undefined) {
    const shown =
      seconds !== undefined && seconds > 0 && seconds <= COUNTDOWN_SECONDS ? seconds : undefined;
    if (shown === this.shownCountdown) return;

    this.shownCountdown = shown;
    this.waveCountdown.hidden = shown === undefined;
    if (shown !== undefined) {
      drawPixelText(
        this.waveCountdown,
        `WAVE BEGINS IN ${shown}`,
        COUNTDOWN_COLOR,
        COUNTDOWN_PIXEL_SIZE
      );
    }
  }

  /** The large message in the middle of the screen, hidden for an empty text. */
  private showBanner(text: string, color: string, pixelSize: number) {
    if (text === this.shownBanner) return;

    this.shownBanner = text;
    this.banner.hidden = text === '';
    if (text) drawPixelText(this.banner, text, color, pixelSize);
  }

  /** The player's level and how far it is to the next one, under the money. */
  setXp(xp: number) {
    if (xp === this.shownXp) return;

    this.shownXp = xp;
    const { level, progress } = levelOf(xp);
    drawLevelBar(this.level, level, progress, LEVEL_COLOR, LEVEL_HIGHLIGHT, LEVEL_PIXEL_SIZE);
  }

  /** Shows how many of each powerup the player has, and announces the ones that just went up. */
  setPowerups(levels: Uint8Array) {
    POWERUP_STYLES.forEach(({ name, color }, type) => {
      const level = levels[type];
      const shown = this.shownPowerups[type];
      if (level === shown) return;

      this.shownPowerups[type] = level;
      drawPixelText(this.powerupLabels[type], `${name} ${level}`, color, SMALL_PIXEL_SIZE);
      if (shown !== undefined && level > shown) this.log(`${name} is now level ${level}`);
    });
  }

  countFrame(now: number) {
    this.frames++;
    const elapsedMs = now - this.lastRefresh;
    if (elapsedMs < REFRESH_INTERVAL_MS) return;

    this.framesPerSecond = Math.round((this.frames * 1000) / elapsedMs);
    this.frames = 0;
    this.lastRefresh = now;
    [...this.statusText, `${this.framesPerSecond} FPS`].forEach((line, index) =>
      drawPixelText(this.statusLines[index], line, TEXT_COLOR, STATUS_PIXEL_SIZE)
    );
  }

  log(text: string) {
    const entry = document.createElement('div');
    entry.className = 'entry';
    entry.append(
      pixelTextCanvas(`[${new Date().toLocaleTimeString()}]`, LOG_TIME_COLOR, SMALL_PIXEL_SIZE),
      pixelTextCanvas(text, TEXT_COLOR, SMALL_PIXEL_SIZE)
    );
    this.logs.append(entry);

    if (this.logs.childElementCount > MAX_LOG_ENTRIES) this.logs.firstElementChild?.remove();
  }
}

import { WALL_COST, WALL_SELL_PRICE, levelOf } from '@troubleshooter/shared';
import { HEART_ICON, ICONS, PICKUPS, sheetElement } from './icons';
import { drawLevelBar, drawPixelText } from './pixelText';
import { POWERUP_STYLES } from './powerupStyles';

const MAX_LOG_ENTRIES = 10;
const REFRESH_INTERVAL_MS = 250;
const MONEY_COLOR = '#ffd54a';
const MONEY_PIXEL_SIZE = 8;
const LEVEL_COLOR = '#4a9dff';
const LEVEL_HIGHLIGHT = '#a8d4ff';
const LEVEL_PIXEL_SIZE = 5;
const GAME_OVER_COLOR = '#ff4d4d';
const GAME_OVER_PIXEL_SIZE = 12;
const RESPAWN_COLOR = '#f2f2f2';
// Smaller than game over, the longer text would not fit across a small window otherwise.
const RESPAWN_PIXEL_SIZE = 8;
const NEXT_WAVE_COLOR = '#f2f2f2';
const NEXT_WAVE_PIXEL_SIZE = 4;
const HEALTH_COLOR = '#f2f2f2';
const HEALTH_PIXEL_SIZE = 4;
const ICON_PIXEL_SIZE = 2;
// The pickup sheet is drawn with its pixels doubled already.
const PICKUP_PIXEL_SIZE = 1;

export class Hud {
  private readonly status = document.getElementById('hud')!;
  private readonly logs = document.getElementById('game-logs')!;
  private readonly message = document.getElementById('loading')!;
  private readonly money = document.getElementById('money') as HTMLCanvasElement;
  private readonly level = document.getElementById('level') as HTMLCanvasElement;
  private readonly banner = document.getElementById('banner') as HTMLCanvasElement;
  private readonly nextWave = document.getElementById('next-wave') as HTMLCanvasElement;
  private readonly health = document.createElement('canvas');
  private readonly powerupLabels = POWERUP_STYLES.map(({ color }, type) => {
    const row = document.createElement('div');
    const label = document.createElement('span');
    row.className = 'powerup';
    row.style.color = color;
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

  private statusText = '';
  private frames = 0;
  private framesPerSecond = 0;
  private lastRefresh = performance.now();

  constructor() {
    document
      .getElementById('health')!
      .append(sheetElement(ICONS, HEART_ICON, ICON_PIXEL_SIZE), this.health);
    document.getElementById('build-hint')!.textContent =
      `Hold right mouse button, click left: build a wall for $${WALL_COST}, ` +
      `or sell one for $${WALL_SELL_PRICE}. M: sound on or off`;
  }

  showMessage(text: string) {
    this.message.textContent = text;
  }

  setStatus(wave: number, enemiesRemaining: number, roundTripMs: number, usesUdp: boolean) {
    this.statusText =
      `Wave ${wave}\nEnemies ${enemiesRemaining}\n` +
      `Ping ${Math.round(roundTripMs)} ms ${usesUdp ? 'UDP' : 'TCP'}`;
  }

  /** The player's health beside a heart, at the top right under the wave countdown. */
  setHealth(health: number) {
    if (health === this.shownHealth) return;

    this.shownHealth = health;
    drawPixelText(this.health, `${health}`, HEALTH_COLOR, HEALTH_PIXEL_SIZE);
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
    this.showBanner(`RESPAWNING IN ${seconds}`, RESPAWN_COLOR, RESPAWN_PIXEL_SIZE);
  }

  hideBanner() {
    this.showBanner('', '', 0);
  }

  /** The time until the next wave, at the top right. */
  setNextWave(seconds: number) {
    const text = `NEXT WAVE IN ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (text === this.shownNextWave) return;

    this.shownNextWave = text;
    drawPixelText(this.nextWave, text, NEXT_WAVE_COLOR, NEXT_WAVE_PIXEL_SIZE);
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
    POWERUP_STYLES.forEach(({ name }, type) => {
      const level = levels[type];
      const shown = this.shownPowerups[type];
      if (level === shown) return;

      this.shownPowerups[type] = level;
      this.powerupLabels[type].textContent = `${name} ${level}`;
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
    this.status.textContent = `${this.statusText}\n${this.framesPerSecond} FPS`;
  }

  log(text: string) {
    const time = document.createElement('span');
    time.className = 'time';
    time.textContent = `[${new Date().toLocaleTimeString()}]`;

    const entry = document.createElement('div');
    entry.append(time, text);
    this.logs.append(entry);

    if (this.logs.childElementCount > MAX_LOG_ENTRIES) this.logs.firstElementChild?.remove();
  }
}

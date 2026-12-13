import { WALL_COST, WALL_SELL_PRICE, levelOf } from '@troubleshooter/shared';
import { drawLevelBar, drawPixelText } from './pixelText';
import { POWERUP_STYLES } from './powerupStyles';

const MAX_LOG_ENTRIES = 10;
const REFRESH_INTERVAL_MS = 250;
const MONEY_COLOR = '#ffd54a';
const MONEY_PIXEL_SIZE = 8;
const LEVEL_COLOR = '#4a9dff';
const LEVEL_HIGHLIGHT = '#a8d4ff';
const LEVEL_PIXEL_SIZE = 5;

export class Hud {
  private readonly status = document.getElementById('hud')!;
  private readonly logs = document.getElementById('game-logs')!;
  private readonly message = document.getElementById('loading')!;
  private readonly money = document.getElementById('money') as HTMLCanvasElement;
  private readonly level = document.getElementById('level') as HTMLCanvasElement;
  private readonly powerupRows = POWERUP_STYLES.map(({ color }) => {
    const row = document.createElement('div');
    row.style.color = color;
    document.getElementById('powerups')!.append(row);
    return row;
  });
  private readonly shownPowerups: number[] = [];
  private shownMoney = -1;
  private shownXp = -1;

  private statusText = '';
  private frames = 0;
  private framesPerSecond = 0;
  private lastRefresh = performance.now();

  constructor() {
    document.getElementById('build-hint')!.textContent =
      `Hold right mouse button, click left: build a wall for $${WALL_COST}, ` +
      `or sell one for $${WALL_SELL_PRICE}`;
  }

  showMessage(text: string) {
    this.message.textContent = text;
  }

  setStatus(
    wave: number,
    enemiesRemaining: number,
    health: number,
    roundTripMs: number,
    usesUdp: boolean
  ) {
    this.statusText =
      `Wave ${wave}\nEnemies ${enemiesRemaining}\nHealth ${health}\n` +
      `Ping ${Math.round(roundTripMs)} ms ${usesUdp ? 'UDP' : 'TCP'}`;
  }

  /** The player's money, large at the top of the screen. */
  setMoney(money: number) {
    if (money === this.shownMoney) return;

    this.shownMoney = money;
    drawPixelText(this.money, `$${money}`, MONEY_COLOR, MONEY_PIXEL_SIZE);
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
    POWERUP_STYLES.forEach(({ name, letter }, type) => {
      const level = levels[type];
      const shown = this.shownPowerups[type];
      if (level === shown) return;

      this.shownPowerups[type] = level;
      this.powerupRows[type].textContent = `${letter} ${name} ${level}`;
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

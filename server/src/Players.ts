import {
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_MONEY,
  MAX_PLAYERS,
  PLAYER_MAX_HEALTH,
  PLAYER_RADIUS,
  PLAYER_RESPAWN_TICKS,
  TICK_RATE,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  cameraCenter,
  createPowerupLevels,
  distanceToBuildCell,
  isTouchingWall,
  type EventWriter,
  type SnapshotPlayer,
} from '@troubleshooter/shared';
import type { Buildings } from './Buildings';

const SPAWN_AREA_RADIUS = 100;
const SPAWN_ATTEMPTS = 8;

// Long enough to walk out of a horde that stands where the player appears.
const SPAWN_SHIELD_TICKS = 3 * TICK_RATE;

export interface Player extends SnapshotPlayer {
  money: number;
  xp: number;
  respawnTicks: number;
}

export class Players {
  readonly slots: (Player | undefined)[] = new Array(MAX_PLAYERS).fill(undefined);

  constructor(
    private readonly events: EventWriter,
    private readonly random: () => number,
    private readonly buildings: Buildings
  ) {}

  get count() {
    return this.slots.reduce((count, player) => count + (player ? 1 : 0), 0);
  }

  add(slot: number, hat = 0): Player {
    const player: Player = {
      slot,
      x: 0,
      y: 0,
      fireCooldown: 0,
      shotSequence: 0,
      alive: true,
      powerups: createPowerupLevels(),
      health: PLAYER_MAX_HEALTH,
      aim: 0,
      shieldTicks: 0,
      hat,
      money: 0,
      xp: 0,
      respawnTicks: 0,
    };
    this.placeAtSpawn(player);
    this.slots[slot] = player;
    return player;
  }

  remove(slot: number) {
    this.slots[slot] = undefined;
  }

  /** Wears down the shield of the players who have one and brings the dead back when their time is up. */
  advance() {
    for (const player of this.slots) {
      if (!player) continue;

      if (player.shieldTicks > 0) player.shieldTicks--;
      if (player.alive || --player.respawnTicks > 0) continue;

      player.alive = true;
      player.health = PLAYER_MAX_HEALTH;
      player.fireCooldown = 0;
      this.placeAtSpawn(player);
    }
  }

  randomLiving(): Player | undefined {
    const living = this.slots.filter(player => player?.alive);
    return living[Math.floor(this.random() * living.length)];
  }

  /** Whether the point, or anything within `margin` of it, is on some player's screen. */
  isInAnyView(x: number, y: number, margin: number): boolean {
    for (const player of this.slots) {
      if (!player) continue;

      const centerX = cameraCenter(player.x, VIEW_WIDTH, MAP_WIDTH);
      const centerY = cameraCenter(player.y, VIEW_HEIGHT, MAP_HEIGHT);
      if (
        Math.abs(x - centerX) < VIEW_WIDTH / 2 + margin &&
        Math.abs(y - centerY) < VIEW_HEIGHT / 2 + margin
      ) {
        return true;
      }
    }
    return false;
  }

  nearestLiving(x: number, y: number): Player | undefined {
    let nearest: Player | undefined;
    let nearestDistanceSquared = Infinity;

    for (const player of this.slots) {
      if (!player?.alive) continue;
      const dx = player.x - x;
      const dy = player.y - y;
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared < nearestDistanceSquared) {
        nearestDistanceSquared = distanceSquared;
        nearest = player;
      }
    }
    return nearest;
  }

  /** Whether a living player stands in the cell of the build grid, or reaches into it. */
  isAnyTouchingCell(cell: number): boolean {
    return this.slots.some(
      player => player?.alive && distanceToBuildCell(cell, player.x, player.y) < PLAYER_RADIUS
    );
  }

  /** Whether there are players and every one of them is dead at the same time. */
  get allDead(): boolean {
    return this.count > 0 && this.slots.every(player => !player?.alive);
  }

  /** Whoever held the slot may have left by the time the payment is due, then nobody is paid. */
  pay(slot: number, amount: number) {
    const player = this.slots[slot];
    if (player) player.money = Math.min(player.money + amount, MAX_MONEY);
  }

  damage(player: Player, amount: number) {
    if (player.shieldTicks > 0) return;

    player.health -= amount;
    this.events.playerHit(player.slot, amount);

    if (player.health <= 0) {
      player.alive = false;
      player.respawnTicks = PLAYER_RESPAWN_TICKS;
    }
  }

  /**
   * Walls may stand where players appear. A player looks for a free spot a few times and,
   * finding none, knocks down whatever it lands in.
   */
  private placeAtSpawn(player: Player) {
    const { buildings } = this;
    for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt++) {
      player.x = MAP_WIDTH / 2 + (this.random() * 2 - 1) * SPAWN_AREA_RADIUS;
      player.y = MAP_HEIGHT / 2 + (this.random() * 2 - 1) * SPAWN_AREA_RADIUS;
      if (!isTouchingWall(buildings.health, player.x, player.y, PLAYER_RADIUS)) break;
    }
    buildings.knockDownAround(player.x, player.y, PLAYER_RADIUS);
    player.shieldTicks = SPAWN_SHIELD_TICKS;
  }
}

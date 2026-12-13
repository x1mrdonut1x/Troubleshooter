import { TICK_RATE, stepPlayer, type EventWriter, type PlayerInput } from '@troubleshooter/shared';
import { Buildings } from './Buildings';
import { Bullets } from './Bullets';
import { Enemies } from './Enemies';
import { FlowField } from './FlowField';
import { Orbs } from './Orbs';
import { Pickups } from './Pickups';
import { Players } from './Players';
import { Waves } from './Waves';

// How long a game that every player died in stands still before it is over.
const GAME_OVER_TICKS = 10 * TICK_RATE;

/**
 * Authoritative simulation of one game: owns the entities and the order they act in each tick.
 * Once every player is dead at the same time the game stands still for a moment and is then
 * `finished`, for whoever runs it to start a new one.
 */
export class World {
  tick = 0;
  finished = false;
  private gameOverTicks = 0;
  readonly players: Players;
  readonly buildings = new Buildings();
  readonly routes = new FlowField();
  readonly enemies: Enemies;
  readonly bullets: Bullets;
  readonly pickups: Pickups;
  readonly orbs: Orbs;
  readonly waves: Waves;

  /** From the tick every player died until the game is `finished`. */
  get gameOver() {
    return this.gameOverTicks > 0 || this.finished;
  }

  constructor(events: EventWriter, random: () => number = Math.random) {
    this.players = new Players(events, random, this.buildings);
    this.enemies = new Enemies(events, random, this.buildings, this.routes);
    this.bullets = new Bullets(events);
    this.pickups = new Pickups(this.players, random);
    this.orbs = new Orbs(this.players, random);
    this.waves = new Waves(this.enemies, this.players);
  }

  applyInput(slot: number, input: PlayerInput) {
    const player = this.players.slots[slot];
    if (!player) return;

    player.aim = input.aim;
    if (stepPlayer(player, input, this.buildings.health)) this.bullets.spawn(player, this.tick);
  }

  buyWall(slot: number, cell: number) {
    const player = this.players.slots[slot];
    if (player) this.buildings.buy(player, cell, this.players, this.enemies);
  }

  sellWall(slot: number, cell: number) {
    const player = this.players.slots[slot];
    if (player) this.buildings.sell(player, cell, this.players);
  }

  step() {
    this.tick++;
    if (this.gameOverTicks > 0) {
      if (--this.gameOverTicks === 0) this.finished = true;
      return;
    }

    this.players.advance();
    this.waves.advance();
    this.routes.update(this.players, this.buildings);
    this.enemies.act(this.players, this.tick);
    this.enemies.indexPositions();
    this.bullets.fly(this.enemies, this.buildings);
    this.enemies.separate();
    this.enemies.removeDead(this.pickups, this.orbs, this.players);
    this.pickups.collect();
    this.orbs.collect();
    if (this.players.allDead) this.gameOverTicks = GAME_OVER_TICKS;
  }
}

import { stepPlayer, type EventWriter, type PlayerInput } from '@troubleshooter/shared';
import { Buildings } from './Buildings';
import { Bullets } from './Bullets';
import { Enemies } from './Enemies';
import { FlowField } from './FlowField';
import { Orbs } from './Orbs';
import { Pickups } from './Pickups';
import { Players } from './Players';
import { Waves } from './Waves';

/** Authoritative simulation of one game: owns the entities and the order they act in each tick. */
export class World {
  tick = 0;
  readonly players: Players;
  readonly buildings = new Buildings();
  readonly routes = new FlowField();
  readonly enemies: Enemies;
  readonly bullets: Bullets;
  readonly pickups: Pickups;
  readonly orbs: Orbs;
  readonly waves: Waves;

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
  }
}

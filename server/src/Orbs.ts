import {
  MAX_ORBS,
  ORB_RADIUS,
  PLAYER_RADIUS,
  RARE_ORB_CHANCE,
  TICK_DT,
  createOrbList,
  orbPullShare,
  orbXp,
} from '@troubleshooter/shared';
import { Columns } from './Columns';
import type { Player, Players } from './Players';

const MAX_ORB_IDS = 0x10000;
const REACH = PLAYER_RADIUS + ORB_RADIUS;

/**
 * Experience orbs on the ground. Every killed enemy leaves one, the nearest living player draws it
 * in once very close, and gets its experience when it touches them. They stay until someone does.
 */
export class Orbs {
  count = 0;
  private readonly columns = new Columns();
  readonly id = this.columns.add(new Uint16Array(MAX_ORBS));
  readonly x = this.columns.add(new Float32Array(MAX_ORBS));
  readonly y = this.columns.add(new Float32Array(MAX_ORBS));
  readonly rare = this.columns.add(new Uint8Array(MAX_ORBS));
  private readonly xp = this.columns.add(new Uint16Array(MAX_ORBS));
  private readonly idInUse = new Uint8Array(MAX_ORB_IDS);
  private nextId = 0;

  /** The orbs dropped and the ids of the ones picked up since `forgetChanges`. Whoever passes them on to the clients forgets them. */
  readonly added = createOrbList();
  readonly removedIds = new Uint16Array(MAX_ORBS);
  removedCount = 0;
  /** Raised when more changed than the lists above hold, then only sending every orb again tells it all. */
  changesOverflowed = false;

  constructor(
    private readonly players: Players,
    private readonly random: () => number
  ) {}

  // ponytail: a full map drops no more orbs, their experience is lost. Merge new ones into the
  // nearest orb instead if players ever leave a thousand of them lying around.
  /** Leaves an orb where an enemy that started with `enemyMaxHealth` died. A few are rare and hold more. */
  drop(x: number, y: number, enemyMaxHealth: number) {
    if (this.count === MAX_ORBS) return;

    while (this.idInUse[this.nextId]) this.nextId = (this.nextId + 1) % MAX_ORB_IDS;
    const id = this.nextId;
    this.nextId = (id + 1) % MAX_ORB_IDS;
    this.idInUse[id] = 1;

    const rare = this.random() < RARE_ORB_CHANCE;
    const index = this.count++;
    this.id[index] = id;
    this.x[index] = x;
    this.y[index] = y;
    this.rare[index] = rare ? 1 : 0;
    this.xp[index] = orbXp(enemyMaxHealth, rare);

    const { added } = this;
    if (added.count === MAX_ORBS) {
      this.changesOverflowed = true;
      return;
    }
    const change = added.count++;
    added.id[change] = id;
    added.x[change] = x;
    added.y[change] = y;
    added.rare[change] = this.rare[index];
  }

  collect() {
    for (let i = this.count - 1; i >= 0; i--) {
      const player = this.nearestLivingPlayer(i);
      if (!player) continue;

      const dx = player.x - this.x[i];
      const dy = player.y - this.y[i];
      const distance = Math.sqrt(dx * dx + dy * dy);
      const pull = orbPullShare(distance, TICK_DT);
      this.x[i] += dx * pull;
      this.y[i] += dy * pull;
      if (distance * (1 - pull) > REACH) continue;

      player.xp += this.xp[i];
      this.remove(i);
    }
  }

  forgetChanges() {
    this.added.count = 0;
    this.removedCount = 0;
    this.changesOverflowed = false;
  }

  private nearestLivingPlayer(index: number): Player | undefined {
    let nearest: Player | undefined;
    let nearestDistanceSquared = Infinity;
    for (const player of this.players.slots) {
      if (!player?.alive) continue;

      const dx = player.x - this.x[index];
      const dy = player.y - this.y[index];
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared >= nearestDistanceSquared) continue;

      nearest = player;
      nearestDistanceSquared = distanceSquared;
    }
    return nearest;
  }

  private remove(index: number) {
    const id = this.id[index];
    this.idInUse[id] = 0;
    if (this.removedCount === MAX_ORBS) this.changesOverflowed = true;
    else this.removedIds[this.removedCount++] = id;
    this.columns.copy(--this.count, index);
  }
}

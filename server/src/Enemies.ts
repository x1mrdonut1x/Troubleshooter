import {
  ENEMY_RADIUS,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_ENEMIES,
  MONEY_PER_KILL,
  PLAYER_RADIUS,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  BUILD_CELL_SIZE,
  blastDamage,
  EnemyKind,
  buildCellAt,
  bulletOwnerOf,
  cameraCenter,
  clamp,
  distanceToBuildCell,
  pushOutOfWalls,
  type EventWriter,
} from '@troubleshooter/shared';
import type { Buildings } from './Buildings';
import { Columns } from './Columns';
import { ENEMY_TYPES, type EnemyAttack } from './enemyTypes';
import type { FlowField } from './FlowField';
import type { Orbs } from './Orbs';
import type { Pickups } from './Pickups';
import type { Player, Players } from './Players';
import { SpatialGrid } from './SpatialGrid';

const MAX_ENEMY_IDS = 0x10000;
const GRID_CELL_SIZE = 64;
const SEPARATION = ENEMY_RADIUS * 2;
const SEPARATION_STIFFNESS = 0.5;
// A hit throws an enemy back by about a fifth of a second of walking.
// New enemies appear just outside the view of the player they are sent after, at most this much
// farther out than its margin, and never on anyone's screen.
const SPAWN_VIEW_MARGIN = 100;
const SPAWN_DEPTH = 250;
const SPAWN_ATTEMPTS = 8;
// An enemy pressed against a wall stands a radius away from it. The slack lets one that is
// jostled by the others keep hitting.
const WALL_REACH = ENEMY_RADIUS + 6;
const NO_KILLER = -1;
// How often an enemy looks whether walls are in its way. In between it keeps doing what it did,
// which costs it a few pixels of walking the wrong way and saves most of the looking.
const LOOK_EVERY_TICKS = 4;

/**
 * Every enemy in the world, as parallel typed arrays (struct of arrays) with removal by swapping
 * in the last element. A tick with a thousand enemies touches a few contiguous buffers and
 * allocates nothing, which one object per enemy would not manage. What an enemy does on its turn
 * is up to its kind, which builds it from the moves offered here.
 */
export class Enemies {
  count = 0;
  private readonly columns = new Columns();
  readonly id = this.columns.add(new Uint16Array(MAX_ENEMIES));
  readonly x = this.columns.add(new Float32Array(MAX_ENEMIES));
  readonly y = this.columns.add(new Float32Array(MAX_ENEMIES));
  readonly health = this.columns.add(new Float32Array(MAX_ENEMIES));
  readonly maxHealth = this.columns.add(new Float32Array(MAX_ENEMIES));
  readonly damageScale = this.columns.add(new Float32Array(MAX_ENEMIES));
  readonly kind = this.columns.add(new Uint8Array(MAX_ENEMIES));
  private readonly attackCooldown = this.columns.add(new Uint16Array(MAX_ENEMIES));
  // The slot of the player whose bullet took the last of an enemy's health.
  private readonly killer = this.columns.add(new Int8Array(MAX_ENEMIES));
  private readonly wayIsBlocked = this.columns.add(new Uint8Array(MAX_ENEMIES));
  private readonly idInUse = new Uint8Array(MAX_ENEMY_IDS);
  private nextId = 0;

  private readonly grid = new SpatialGrid(MAP_WIDTH, MAP_HEIGHT, GRID_CELL_SIZE, MAX_ENEMIES);
  private readonly nearby = new Uint16Array(MAX_ENEMIES);
  private readonly body = { x: 0, y: 0 };

  constructor(
    private readonly events: EventWriter,
    private readonly random: () => number,
    private readonly buildings: Buildings,
    private readonly routes: FlowField
  ) {}

  /**
   * `healthScale` is how many times tougher than one of the first wave the enemy is, and
   * `damageScale` how many times harder it hits.
   */
  spawn(
    x: number,
    y: number,
    kind: EnemyKind = EnemyKind.Monster,
    healthScale = 1,
    damageScale = 1
  ) {
    if (this.count === MAX_ENEMIES) return;

    while (this.idInUse[this.nextId]) {
      this.nextId = (this.nextId + 1) % MAX_ENEMY_IDS;
    }
    const id = this.nextId;
    this.nextId = (id + 1) % MAX_ENEMY_IDS;
    this.idInUse[id] = 1;

    const health = ENEMY_TYPES[kind].maxHealth * healthScale;
    const index = this.count++;
    this.columns.clear(index);
    this.id[index] = id;
    this.x[index] = x;
    this.y[index] = y;
    this.health[index] = health;
    this.maxHealth[index] = health;
    this.damageScale[index] = damageScale;
    this.kind[index] = kind;
    this.killer[index] = NO_KILLER;
  }

  /**
   * Puts a new enemy just outside the view of a random living player. Returns false when the
   * places tried were off the map, in a wall or in sight of another player, the caller simply
   * tries again on a later tick.
   */
  spawnNear(players: Players, kind: EnemyKind, healthScale: number, damageScale: number): boolean {
    const target = players.randomLiving();
    if (!target || this.count === MAX_ENEMIES) return false;

    const centerX = cameraCenter(target.x, VIEW_WIDTH, MAP_WIDTH);
    const centerY = cameraCenter(target.y, VIEW_HEIGHT, MAP_HEIGHT);
    const halfWidth = VIEW_WIDTH / 2 + SPAWN_VIEW_MARGIN;
    const halfHeight = VIEW_HEIGHT / 2 + SPAWN_VIEW_MARGIN;

    for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt++) {
      // The longer sides of the view get as many more enemies as they are longer.
      const besideView = this.random() * (halfWidth + halfHeight) < halfHeight;
      const direction = this.random() < 0.5 ? -1 : 1;
      const along = this.random() * 2 - 1;
      const depth = this.random() * SPAWN_DEPTH;
      const x = centerX + (besideView ? direction * (halfWidth + depth) : along * halfWidth);
      const y = centerY + (besideView ? along * halfHeight : direction * (halfHeight + depth));
      const onMap =
        x >= ENEMY_RADIUS &&
        x <= MAP_WIDTH - ENEMY_RADIUS &&
        y >= ENEMY_RADIUS &&
        y <= MAP_HEIGHT - ENEMY_RADIUS;

      const inWall = this.buildings.health[buildCellAt(x, y)] > 0;

      if (onMap && !inWall && !players.isInAnyView(x, y, SPAWN_VIEW_MARGIN)) {
        this.spawn(x, y, kind, healthScale, damageScale);
        return true;
      }
    }
    return false;
  }

  /** Every enemy takes its turn, each as its kind has it. */
  act(players: Players, tick: number) {
    for (let i = 0; i < this.count; i++) {
      if (this.attackCooldown[i] > 0) this.attackCooldown[i]--;
      ENEMY_TYPES[this.kind[i] as EnemyKind].act(this, i, players, tick);
    }
  }

  /** Whether the enemy stands close enough to a player to hit it. */
  isInReachOf(enemy: number, player: Player): boolean {
    const dx = player.x - this.x[enemy];
    const dy = player.y - this.y[enemy];
    return Math.sqrt(dx * dx + dy * dy) <= ENEMY_RADIUS + PLAYER_RADIUS;
  }

  /** Whether the enemy has waited out its last attack. A yes starts the wait for the next one. */
  tryAttack(enemy: number, intervalTicks: number): boolean {
    if (this.attackCooldown[enemy] > 0) return false;

    this.attackCooldown[enemy] = intervalTicks;
    return true;
  }

  /**
   * Moves the enemy one step toward a player: straight at it while nothing stands between them,
   * otherwise along the shared routes, which lead around the walls or through them. A wall on
   * its route it breaks down with `attack`.
   */
  walkToward(
    enemy: number,
    target: Player,
    stepDistance: number,
    tick: number,
    attack: EnemyAttack
  ) {
    const x = this.x[enemy];
    const y = this.y[enemy];

    if ((tick + enemy) % LOOK_EVERY_TICKS === 0) {
      this.wayIsBlocked[enemy] = this.buildings.isWayClear(x, y, target.x, target.y) ? 0 : 1;
    }
    if (this.wayIsBlocked[enemy]) {
      this.followRoute(enemy, stepDistance, attack);
      return;
    }

    const dx = target.x - x;
    const dy = target.y - y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance === 0) return;

    const scale = stepDistance / distance;
    this.x[enemy] = x + dx * scale;
    this.y[enemy] = y + dy * scale;
  }

  /** What a blow of the enemy at `index` takes off, a player's health or a wall's. */
  attackDamage(index: number, attack: EnemyAttack) {
    return Math.round(attack.damage * this.damageScale[index]);
  }

  /** Heads for the next corner of the route. A wall at that corner is in the way, and gets broken down. */
  private followRoute(enemy: number, stepDistance: number, attack: EnemyAttack) {
    const { buildings, routes } = this;
    const x = this.x[enemy];
    const y = this.y[enemy];
    routes.aim(x, y);

    const wall = buildings.nearestWallAtCorner(routes.aimColumn, routes.aimRow, x, y);
    if (wall !== -1 && distanceToBuildCell(wall, x, y) <= WALL_REACH) {
      if (this.tryAttack(enemy, attack.attackIntervalTicks)) {
        buildings.damage(wall, this.attackDamage(enemy, attack));
      }
      return;
    }

    const dx = routes.aimColumn * BUILD_CELL_SIZE - x;
    const dy = routes.aimRow * BUILD_CELL_SIZE - y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < stepDistance) return;

    const scale = stepDistance / distance;
    this.x[enemy] = x + dx * scale;
    this.y[enemy] = y + dy * scale;
  }

  /** Whether an enemy stands in the cell of the build grid, or reaches into it. */
  isAnyTouchingCell(cell: number): boolean {
    for (let i = 0; i < this.count; i++) {
      if (distanceToBuildCell(cell, this.x[i], this.y[i]) < ENEMY_RADIUS) return true;
    }
    return false;
  }

  /** Rebuilds the spatial index that `hitByBullet` and `separate` search. */
  indexPositions() {
    this.grid.build(this.x, this.y, this.count);
  }

  /**
   * A bullet at this position that touches a living enemy damages it, and with a blast radius
   * goes off where that enemy stands. Returns whether it hit anything.
   */
  hitByBullet(
    bulletId: number,
    x: number,
    y: number,
    radius: number,
    damage: number,
    blastRadius: number
  ): boolean {
    const hitDistance = radius + ENEMY_RADIUS;
    const candidates = this.grid.query(x, y, hitDistance, this.nearby);

    let touched = -1;
    for (let k = 0; k < candidates && touched === -1; k++) {
      if (this.isLivingWithin(this.nearby[k], x, y, hitDistance)) touched = this.nearby[k];
    }
    if (touched === -1) return false;

    const touchedX = this.x[touched];
    const touchedY = this.y[touched];
    this.damage(touched, bulletId, damage, x, y);
    if (blastRadius > 0) this.blast(bulletId, touchedX, touchedY, damage, blastRadius, touched);
    return true;
  }

  /**
   * A blast at this position damages every living enemy it reaches, the less the farther from
   * its middle the enemy stands. `spared` is the enemy the bullet hit, which took all of its
   * damage already.
   */
  blast(bulletId: number, x: number, y: number, damage: number, blastRadius: number, spared = -1) {
    const reach = blastRadius + ENEMY_RADIUS;
    const candidates = this.grid.query(x, y, reach, this.nearby);

    for (let k = 0; k < candidates; k++) {
      const enemy = this.nearby[k];
      const dx = this.x[enemy] - x;
      const dy = this.y[enemy] - y;
      const distanceSquared = dx * dx + dy * dy;
      if (enemy === spared || this.health[enemy] <= 0 || distanceSquared > reach * reach) continue;

      const amount = blastDamage(damage, Math.sqrt(distanceSquared), reach);
      this.damage(enemy, bulletId, amount, x, y);
    }
  }

  /**
   * Pushes overlapping enemies apart so a horde spreads around its target instead of stacking,
   * and then out of the walls that the pushing and the walking got them into.
   */
  separate() {
    const { x, y, nearby, body } = this;
    const walls = this.buildings.count > 0 ? this.buildings.health : undefined;

    for (let i = 0; i < this.count; i++) {
      const candidates = this.grid.query(x[i], y[i], SEPARATION, nearby);

      for (let k = 0; k < candidates; k++) {
        const j = nearby[k];
        if (j <= i) continue;

        let dx = x[j] - x[i];
        let dy = y[j] - y[i];
        let distanceSquared = dx * dx + dy * dy;
        if (distanceSquared >= SEPARATION * SEPARATION) continue;

        if (distanceSquared < 1e-6) {
          const angle = this.random() * Math.PI * 2;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          distanceSquared = 1;
        }

        const distance = Math.sqrt(distanceSquared);
        const push = ((SEPARATION - distance) / distance) * 0.5 * SEPARATION_STIFFNESS;
        x[i] -= dx * push;
        y[i] -= dy * push;
        x[j] += dx * push;
        y[j] += dy * push;
      }

      if (walls) {
        body.x = x[i];
        body.y = y[i];
        pushOutOfWalls(walls, body, ENEMY_RADIUS);
        x[i] = body.x;
        y[i] = body.y;
      }
      x[i] = clamp(x[i], ENEMY_RADIUS, MAP_WIDTH - ENEMY_RADIUS);
      y[i] = clamp(y[i], ENEMY_RADIUS, MAP_HEIGHT - ENEMY_RADIUS);
    }
  }

  /**
   * The dead leave the world. Each pays the player who killed it, leaves an experience orb behind
   * and may leave a pickup as well.
   */
  removeDead(pickups: Pickups, orbs: Orbs, players: Players) {
    for (let i = this.count - 1; i >= 0; i--) {
      if (this.health[i] > 0) continue;

      if (this.killer[i] !== NO_KILLER) players.pay(this.killer[i], MONEY_PER_KILL);
      pickups.dropFromEnemy(this.x[i], this.y[i]);
      orbs.drop(this.x[i], this.y[i], this.maxHealth[i]);
      this.idInUse[this.id[i]] = 0;
      this.columns.copy(--this.count, i);
    }
  }

  private isLivingWithin(enemy: number, x: number, y: number, distance: number): boolean {
    const dx = this.x[enemy] - x;
    const dy = this.y[enemy] - y;
    return this.health[enemy] > 0 && dx * dx + dy * dy <= distance * distance;
  }

  /**
   * Hurts an enemy and pushes it straight away from where it was hit. `separate` keeps it on the
   * map, and the spatial index is a tick stale for it, which the next tick corrects.
   */
  private damage(enemy: number, bulletId: number, amount: number, fromX: number, fromY: number) {
    this.health[enemy] -= amount;
    const killed = this.health[enemy] <= 0;
    if (killed) this.killer[enemy] = bulletOwnerOf(bulletId);
    this.events.enemyHit(this.id[enemy], bulletId, amount, killed);

    const dx = this.x[enemy] - fromX;
    const dy = this.y[enemy] - fromY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < 1e-3) return;

    const { knockback } = ENEMY_TYPES[this.kind[enemy] as EnemyKind];
    this.x[enemy] += (dx / distance) * knockback;
    this.y[enemy] += (dy / distance) * knockback;
  }
}

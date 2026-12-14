import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILD_CELL_SIZE,
  BUILD_COLUMNS,
  BULLET_DAMAGE,
  BULLET_SPEED,
  Button,
  ENEMY_RADIUS,
  EnemyHistory,
  EnemyKind,
  EventType,
  EventWriter,
  HEART_PICKUP,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_POWERUP_LEVEL,
  MONEY_PER_KILL,
  ORB_PULL_RADIUS,
  PLAYER_FIRE_INTERVAL_TICKS,
  PLAYER_MAX_HEALTH,
  PLAYER_RADIUS,
  PLAYER_RESPAWN_TICKS,
  Powerup,
  SLIME_AIRBORNE_SPEED_MULTIPLIER,
  SLIME_JUMP_INTERVAL_TICKS,
  SnapshotWriter,
  TICK_DT,
  TICK_RATE,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WALL_COST,
  WALL_MAX_HEALTH,
  WALL_SELL_PRICE,
  buildCellAt,
  buildCellLeft,
  buildCellTop,
  createSnapshot,
  decodeSnapshot,
  isTouchingWall,
  orbXp,
  slimeJumpHeight,
  slimeJumpProgress,
} from '@troubleshooter/shared';
import { ENEMY_TYPES } from './enemyTypes';
import { Monster } from './enemyTypes/Monster';
import { Slime } from './enemyTypes/Slime';
import { SpatialGrid } from './SpatialGrid';
import { World } from './World';

const monster = new Monster();

function seededRandom(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function decodeEvents(world: World, events: EventWriter) {
  const writer = new SnapshotWriter();
  const { slots } = world.players;
  writer.begin(
    world.tick,
    0,
    slots[0]!,
    world.waves.wave,
    world.waves.enemiesRemaining,
    world.waves.ticksUntilNextWave,
    slots
  );
  const snapshot = createSnapshot();
  decodeSnapshot(writer.finish(new EnemyHistory(), 0, events).buffer, snapshot, new EnemyHistory());
  return snapshot.events;
}

const cellCenterX = (cell: number) => buildCellLeft(cell) + BUILD_CELL_SIZE / 2;
const cellCenterY = (cell: number) => buildCellTop(cell) + BUILD_CELL_SIZE / 2;

function addPlayerAtMapCenter(world: World, slot: number) {
  const player = world.players.add(slot);
  player.x = MAP_WIDTH / 2;
  player.y = MAP_HEIGHT / 2;
  return player;
}

test('spatial grid finds exactly the items a brute force search finds', () => {
  const random = seededRandom(1);
  const count = 500;
  const xs = Float32Array.from({ length: count }, () => random() * 1000);
  const ys = Float32Array.from({ length: count }, () => random() * 1000);
  const grid = new SpatialGrid(1000, 1000, 64, count);
  const out = new Uint16Array(count);
  grid.build(xs, ys, count);

  for (let n = 0; n < 50; n++) {
    const x = random() * 1000;
    const y = random() * 1000;
    const radius = 10 + random() * 90;
    const found = new Set(out.subarray(0, grid.query(x, y, radius, out)));

    assert.equal(found.size, grid.query(x, y, radius, out), 'no index is reported twice');
    for (let i = 0; i < count; i++) {
      if (Math.hypot(xs[i] - x, ys[i] - y) <= radius) assert.ok(found.has(i));
    }
  }
});

test('a player shoots an enemy until it dies', () => {
  const events = new EventWriter();
  const world = new World(events, seededRandom(2));
  const player = world.players.add(0);
  world.enemies.spawn(player.x + 300, player.y);

  const shotsToKill = Math.ceil(monster.maxHealth / BULLET_DAMAGE);
  const ticks = (shotsToKill + 1) * PLAYER_FIRE_INTERVAL_TICKS + 30;
  for (let seq = 1; seq <= ticks; seq++) {
    world.applyInput(0, { seq, buttons: Button.Shoot, aim: 0 });
    world.step();
  }

  assert.equal(world.enemies.count, 0);
  const hits = decodeEvents(world, events).filter(event => event.type === EventType.EnemyHit);
  assert.equal(hits.length, shotsToKill);
  assert.equal(hits.filter(hit => hit.killed).length, 1);
  assert.equal(hits[hits.length - 1].killed, true);
});

test('an enemy walks to the player, hurts it on an interval, and the player respawns', () => {
  const world = new World(new EventWriter(), seededRandom(3));
  const player = world.players.add(0);
  player.shieldTicks = 0;
  // Far away and unhurt, so that the game is not over when the player dies.
  const teammate = world.players.add(1);
  teammate.x = player.x - 1500;
  teammate.shieldTicks = Infinity;
  world.enemies.spawn(player.x + 200, player.y);

  for (let i = 0; i < 200 && player.health === PLAYER_MAX_HEALTH; i++) world.step();
  assert.equal(player.health, PLAYER_MAX_HEALTH - monster.damage);

  for (let i = 0; i < monster.attackIntervalTicks - 1; i++) world.step();
  assert.equal(player.health, PLAYER_MAX_HEALTH - monster.damage);
  world.step();
  assert.equal(player.health, PLAYER_MAX_HEALTH - monster.damage * 2);

  player.health = monster.damage;
  for (let i = 0; i < monster.attackIntervalTicks; i++) world.step();
  assert.equal(player.alive, false);

  for (let i = 0; i < PLAYER_RESPAWN_TICKS; i++) world.step();
  assert.equal(player.alive, true);
  assert.equal(player.health, PLAYER_MAX_HEALTH);
});

test('a slime walks a little slower than a monster on the ground and faster while its jump has it in the air', () => {
  const world = new World(new EventWriter(), seededRandom(21));
  const player = addPlayerAtMapCenter(world, 0);
  const { enemies } = world;
  enemies.spawn(player.x + 900, player.y);
  enemies.spawn(player.x - 900, player.y, EnemyKind.Slime);
  const slimeId = enemies.id[1];

  let airborneTicks = 0;
  for (let i = 0; i < SLIME_JUMP_INTERVAL_TICKS; i++) {
    const monsterX = enemies.x[0];
    const slimeX = enemies.x[1];
    world.step();

    const airborne = slimeJumpHeight(slimeJumpProgress(world.tick, slimeId)) > 0;
    const monsterStep = monsterX - enemies.x[0];
    const expectedStep =
      monsterStep *
      (new Slime().speed / monster.speed) *
      (airborne ? SLIME_AIRBORNE_SPEED_MULTIPLIER : 1);
    assert.ok(Math.abs(enemies.x[1] - slimeX - expectedStep) < 0.01, `tick ${world.tick}`);
    if (airborne) airborneTicks++;
  }
  assert.ok(airborneTicks > 0, 'the slime never left the ground');
});

test('a player who just appeared cannot be hurt for a moment', () => {
  const world = new World(new EventWriter(), seededRandom(9));
  const player = world.players.add(0);
  world.enemies.spawn(player.x, player.y);

  let ticksUnhurt = 0;
  while (ticksUnhurt < 1000 && player.health === PLAYER_MAX_HEALTH) {
    world.step();
    ticksUnhurt++;
  }
  assert.equal(player.shieldTicks, 0);
  assert.ok(ticksUnhurt > 120 && ticksUnhurt < 300, `hurt after ${ticksUnhurt} ticks`);
});

test('a shot fires as many bullets as the player has projectiles, and reports each', () => {
  const events = new EventWriter();
  const world = new World(events, seededRandom(36));
  const player = addPlayerAtMapCenter(world, 0);
  player.powerups[Powerup.Projectiles] = 3;
  world.step();
  world.applyInput(0, { seq: 1, buttons: Button.Shoot, aim: 0 });

  assert.equal(world.bullets.count, 4);
  const spawned = decodeEvents(world, events).filter(
    event => event.type === EventType.BulletSpawned
  );
  assert.equal(new Set(spawned.map(event => event.bulletId)).size, 4);
});

test('a bullet flies on until it leaves the map', () => {
  const world = new World(new EventWriter(), seededRandom(35));
  const player = addPlayerAtMapCenter(world, 0);
  player.aim = 0;
  world.bullets.spawn(player, world.tick);
  const ticksToEdge = Math.ceil((MAP_WIDTH - player.x) / (BULLET_SPEED * TICK_DT));

  for (let i = 0; i < ticksToEdge - 1; i++) world.step();
  assert.equal(world.bullets.count, 1);
  world.step();
  world.step();
  assert.equal(world.bullets.count, 0);
});

test('stacked enemies spread apart', () => {
  const world = new World(new EventWriter(), seededRandom(4));
  for (let i = 0; i < 60; i++) world.enemies.spawn(1000, 1000);
  for (let i = 0; i < 600; i++) world.step();

  const { enemies } = world;
  let closest = Infinity;
  for (let i = 0; i < 60; i++) {
    for (let j = i + 1; j < 60; j++) {
      closest = Math.min(
        closest,
        Math.hypot(enemies.x[i] - enemies.x[j], enemies.y[i] - enemies.y[j])
      );
    }
  }
  assert.ok(closest > ENEMY_RADIUS * 1.5, `closest pair is ${closest} px apart`);
});

test('a hit pushes the enemy away from where the bullet came from', () => {
  const world = new World(new EventWriter(), seededRandom(10));
  const player = world.players.add(0);
  const { enemies } = world;
  enemies.spawn(player.x + 300, player.y);

  world.applyInput(0, { seq: 1, buttons: Button.Shoot, aim: 0 });
  let xBeforeHit = enemies.x[0];
  for (let i = 0; i < 60 && enemies.health[0] === monster.maxHealth; i++) {
    xBeforeHit = enemies.x[0];
    world.step();
  }

  assert.equal(enemies.health[0], monster.maxHealth - BULLET_DAMAGE);
  assert.ok(enemies.x[0] > xBeforeHit + 10, `moved from ${xBeforeHit} to ${enemies.x[0]}`);
  assert.ok(Math.abs(enemies.y[0] - player.y) < 1);
});

test('a hit pushes a boss back much less than a monster', () => {
  const world = new World(new EventWriter(), seededRandom(10));
  const player = world.players.add(0);
  const { enemies } = world;
  enemies.spawn(player.x + 300, player.y, EnemyKind.Monkey);
  const fullHealth = enemies.health[0];

  world.applyInput(0, { seq: 1, buttons: Button.Shoot, aim: 0 });
  let xBeforeHit = enemies.x[0];
  for (let i = 0; i < 60 && enemies.health[0] === fullHealth; i++) {
    xBeforeHit = enemies.x[0];
    world.step();
  }

  assert.ok(enemies.health[0] < fullHealth, 'never hit');
  const pushed = enemies.x[0] - xBeforeHit;
  assert.ok(pushed > 0 && pushed < 5, `pushed ${pushed}`);
});

test('a blast damages every enemy around the one the bullet touches, the nearer ones more', () => {
  const events = new EventWriter();
  const world = new World(events, seededRandom(6));
  const player = world.players.add(0);
  player.powerups[Powerup.Blast] = 3;
  world.enemies.spawn(player.x + 300, player.y);
  world.enemies.spawn(player.x + 300, player.y + 40);
  world.enemies.spawn(player.x + 300, player.y - 70);
  world.enemies.spawn(player.x + 300, player.y + 400);

  world.applyInput(0, { seq: 1, buttons: Button.Shoot, aim: 0 });
  for (let i = 0; i < 40; i++) world.step();

  const hits = decodeEvents(world, events).filter(event => event.type === EventType.EnemyHit);
  assert.equal(hits.length, 3);
  const [touched, near, far, outside] = world.enemies.health;
  assert.equal(touched, monster.maxHealth - BULLET_DAMAGE);
  assert.ok(near > touched && near < far, `the near one has ${near} left`);
  assert.ok(far < monster.maxHealth, `the far one has ${far} left`);
  assert.equal(outside, monster.maxHealth);
});

test('a player who walks over a pickup keeps its powerup, unless it has no use for it', () => {
  const world = new World(new EventWriter(), seededRandom(7));
  const player = world.players.add(0);
  world.pickups.spawn(Powerup.Damage, player.x + 10, player.y);
  world.pickups.spawn(Powerup.Speed, player.x + 500, player.y);
  world.step();

  assert.equal(player.powerups[Powerup.Damage], 1);
  assert.equal(world.pickups.count, 1);
  assert.ok(world.pickups.changed);

  player.powerups[Powerup.Damage] = MAX_POWERUP_LEVEL;
  world.pickups.spawn(Powerup.Damage, player.x, player.y);
  world.step();
  assert.equal(world.pickups.count, 2);
});

test('a heart heals a hurt player who walks over it, and one who is not hurt leaves it', () => {
  const world = new World(new EventWriter(), seededRandom(7));
  const player = world.players.add(0);
  player.health = 50;
  world.pickups.spawn(HEART_PICKUP, player.x, player.y);
  world.step();
  assert.ok(player.health > 50 && player.health < PLAYER_MAX_HEALTH);
  assert.equal(world.pickups.count, 0);

  player.health = PLAYER_MAX_HEALTH - 1;
  world.pickups.spawn(HEART_PICKUP, player.x, player.y);
  world.step();
  assert.equal(player.health, PLAYER_MAX_HEALTH, 'never above the most a player can have');

  world.pickups.spawn(HEART_PICKUP, player.x, player.y);
  world.step();
  assert.equal(world.pickups.count, 1);
});

test('killed enemies leave hearts behind now and then', () => {
  const world = new World(new EventWriter(), seededRandom(9));
  world.players.add(0);
  for (let i = 0; i < 200; i++) world.pickups.dropFromEnemy(MAP_WIDTH / 2, MAP_HEIGHT / 2);
  const hearts = [...world.pickups.type.subarray(0, world.pickups.count)].filter(
    type => type === HEART_PICKUP
  );
  assert.ok(hearts.length > 0, 'no heart after 200 kills');
});

test('killed enemies leave powerups behind', () => {
  const world = new World(new EventWriter(), seededRandom(8));
  world.players.add(0);
  for (let i = 0; i < 40; i++) world.enemies.spawn(100 + i * 60, 100);
  world.enemies.health.fill(0);
  world.step();

  assert.equal(world.enemies.count, 0);
  assert.ok(world.pickups.count >= 2, `${world.pickups.count} pickups after 40 kills`);
});

test('every killed enemy leaves an orb, and the player who walks over it gets its experience', () => {
  const neverRare = () => 0.99;
  const world = new World(new EventWriter(), neverRare);
  const player = addPlayerAtMapCenter(world, 0);
  const { enemies, orbs } = world;
  enemies.spawn(player.x + 300, player.y, EnemyKind.Monster, 1);
  enemies.spawn(player.x - 300, player.y, EnemyKind.Monster, 2);
  enemies.health.fill(0);
  world.step();

  assert.equal(orbs.count, 2);
  assert.equal(orbs.added.count, 2);
  assert.equal(player.xp, 0);

  player.x += 300;
  world.step();
  const weakXp = orbXp(monster.maxHealth, false);
  assert.equal(player.xp, weakXp);
  assert.equal(orbs.removedCount, 1);

  player.x -= 600;
  world.step();
  const strongXp = orbXp(monster.maxHealth * 2, false);
  assert.ok(strongXp > weakXp, 'a tougher enemy is worth more');
  assert.equal(player.xp, weakXp + strongXp);
  assert.equal(orbs.count, 0);
});

test('a player very close to an orb draws it in, one further away does not', () => {
  const world = new World(new EventWriter(), () => 0.99);
  const player = addPlayerAtMapCenter(world, 0);
  const { orbs } = world;
  orbs.drop(player.x + ORB_PULL_RADIUS - 1, player.y, monster.maxHealth);
  orbs.drop(player.x - ORB_PULL_RADIUS - 20, player.y, monster.maxHealth);
  const [closeX, farX] = orbs.x;
  world.step();

  assert.equal(orbs.count, 2);
  assert.equal(player.xp, 0);
  assert.ok(orbs.x[0] < closeX, 'the close orb moved toward the player');
  assert.equal(orbs.x[1], farX, 'the far orb stayed');

  for (let i = 0; i < 5; i++) world.step();
  assert.equal(orbs.count, 1);
  assert.equal(player.xp, orbXp(monster.maxHealth, false));
});

test('a rare orb holds more experience', () => {
  const alwaysRare = () => 0;
  const world = new World(new EventWriter(), alwaysRare);
  const player = addPlayerAtMapCenter(world, 0);
  world.enemies.spawn(player.x, player.y, EnemyKind.Monster, 1);
  world.enemies.health.fill(0);
  world.step();
  world.step();

  assert.equal(world.orbs.added.rare[0], 1);
  assert.equal(player.xp, orbXp(monster.maxHealth, true));
});

test('a wave appears around the players, out of their sight, and every enemy id is unique', () => {
  const world = new World(new EventWriter(), seededRandom(5));
  const player = world.players.add(0);
  const { enemies, waves } = world;

  let seen = 0;
  for (let i = 0; i < 2000 && (waves.wave === 0 || waves.enemiesRemaining > enemies.count); i++) {
    world.step();
    for (; seen < enemies.count; seen++) {
      const dx = Math.abs(enemies.x[seen] - player.x);
      const dy = Math.abs(enemies.y[seen] - player.y);
      assert.ok(dx > VIEW_WIDTH / 2 || dy > VIEW_HEIGHT / 2, 'spawned on screen');
      assert.ok(Math.hypot(dx, dy) < 1500, 'spawned far from the player');
      assert.ok(enemies.x[seen] > 0 && enemies.x[seen] < MAP_WIDTH);
      assert.ok(enemies.y[seen] > 0 && enemies.y[seen] < MAP_HEIGHT);
    }
  }

  assert.equal(waves.wave, 1);
  assert.ok(enemies.count >= 20);
  assert.equal(enemies.count, waves.enemiesRemaining);
  assert.equal(new Set(enemies.id.subarray(0, enemies.count)).size, enemies.count);
});

/** A world whose players cannot be hurt, so that it never stops for a game over. */
function worldWithImmortals(playerCount: number, seed: number) {
  const world = new World(new EventWriter(), seededRandom(seed));
  for (let slot = 0; slot < playerCount; slot++) world.players.add(slot).shieldTicks = Infinity;
  return world;
}

test('a new wave comes every three minutes, whether or not the last one is beaten', () => {
  const world = worldWithImmortals(1, 31);
  const { waves, enemies } = world;
  while (waves.wave === 0) world.step();
  assert.equal(waves.ticksUntilNextWave, 3 * 60 * TICK_RATE);

  for (let i = 1; i < 3 * 60 * TICK_RATE; i++) world.step();
  assert.equal(waves.wave, 1);
  assert.ok(enemies.count > 0, 'the first wave is still around');
  world.step();
  assert.equal(waves.wave, 2);
});

test('a wave that the players beat is followed by the next one ten seconds later', () => {
  const world = worldWithImmortals(1, 34);
  const { waves, enemies } = world;
  while (waves.wave === 0 || waves.enemiesRemaining > enemies.count) world.step();

  enemies.health.fill(0);
  world.step();
  assert.equal(waves.enemiesRemaining, 0);
  for (let i = 1; i < 10 * TICK_RATE; i++) world.step();
  assert.equal(waves.wave, 1);
  world.step();
  assert.equal(waves.wave, 2);
});

test('the enemies of each wave are tougher and hit harder than those of the wave before', () => {
  const world = worldWithImmortals(1, 35);
  const { waves, enemies } = world;
  const newest = () => {
    const index = enemies.count - 1;
    return {
      health: enemies.maxHealth[index] / ENEMY_TYPES[enemies.kind[index] as EnemyKind].maxHealth,
      damage: enemies.damageScale[index],
    };
  };

  while (enemies.count === 0) world.step();
  const first = newest();
  enemies.health.fill(0);
  while (waves.wave < 2 || enemies.count === 0) {
    if (waves.wave < 2) enemies.health.fill(0);
    world.step();
  }
  const second = newest();

  assert.deepEqual(first, { health: 1, damage: 1 });
  assert.ok(second.health > first.health);
  assert.ok(second.damage > first.damage);
});

test('every wave ends with one boss, which comes after all the other enemies of the wave', () => {
  const world = worldWithImmortals(1, 36);
  const { waves, enemies } = world;
  const bosses = () =>
    [...enemies.kind.subarray(0, enemies.count)].filter(kind => kind === EnemyKind.Monkey).length;

  while (waves.wave === 0 || waves.enemiesRemaining > enemies.count + 1) {
    world.step();
    assert.equal(bosses(), 0);
  }
  while (waves.enemiesRemaining > enemies.count) world.step();
  assert.equal(bosses(), 1);
  assert.equal(enemies.kind[enemies.count - 1], EnemyKind.Monkey);
});

test('more players face more enemies with more health, and find as many more powerups', () => {
  const firstWave = (playerCount: number) => {
    const world = worldWithImmortals(playerCount, 32);
    while (world.waves.wave === 0) world.step();
    const size = world.waves.enemiesRemaining;
    while (world.enemies.count === 0) world.step();
    return { size, health: world.enemies.maxHealth[0] };
  };
  const alone = firstWave(1);
  const together = firstWave(2);
  assert.equal(together.size - 1, (alone.size - 1) * 2, 'one boss however many play');
  assert.ok(together.health > alone.health);

  const powerupsAfter = (playerCount: number, kills: number) => {
    const world = worldWithImmortals(playerCount, 33);
    for (let i = 0; i < kills; i++) world.pickups.dropFromEnemy(MAP_WIDTH / 2, MAP_HEIGHT / 2);
    const { type, count } = world.pickups;
    return [...type.subarray(0, count)].filter(pickup => pickup !== HEART_PICKUP).length;
  };
  const powerupsAlone = powerupsAfter(1, 100);
  const powerupsTogether = powerupsAfter(2, 200);
  assert.ok(
    Math.abs(powerupsTogether - 2 * powerupsAlone) <= 1,
    `${powerupsAlone} and ${powerupsTogether}`
  );
});

test('enemies keep appearing around a player who stands in a corner of the map', () => {
  const world = new World(new EventWriter(), seededRandom(22));
  const player = world.players.add(0);
  player.x = PLAYER_RADIUS;
  player.y = PLAYER_RADIUS;
  const { enemies, players } = world;

  const tries = 200;
  for (let i = 0; i < tries; i++) enemies.spawnNear(players, EnemyKind.Monster, 1, 1);

  assert.ok(enemies.count >= tries * 0.95, `only ${enemies.count} of ${tries} appeared`);
  for (let i = 0; i < enemies.count; i++) {
    assert.equal(players.isInAnyView(enemies.x[i], enemies.y[i], 0), false, 'spawned on screen');
    assert.ok(enemies.x[i] > 0 && enemies.x[i] < MAP_WIDTH);
    assert.ok(enemies.y[i] > 0 && enemies.y[i] < MAP_HEIGHT);
  }
});

test('the player whose bullet kills an enemy is paid for it', () => {
  const world = new World(new EventWriter(), seededRandom(10));
  const shooter = world.players.add(0);
  const bystander = world.players.add(1);
  world.enemies.spawn(shooter.x + 300, shooter.y);

  for (let seq = 1; seq <= 150 && world.enemies.count > 0; seq++) {
    world.applyInput(0, { seq, buttons: Button.Shoot, aim: 0 });
    world.step();
  }

  assert.equal(world.enemies.count, 0);
  assert.equal(shooter.money, MONEY_PER_KILL);
  assert.equal(bystander.money, 0);
});

test('a wall is sold only to a player who can pay, for a cell that is free', () => {
  const world = new World(new EventWriter(), seededRandom(11));
  const { buildings } = world;
  const player = addPlayerAtMapCenter(world, 0);
  const cell = buildCellAt(player.x + 200, player.y);

  player.money = WALL_COST - 1;
  world.buyWall(0, cell);
  assert.equal(buildings.count, 0, 'not enough money');
  assert.equal(player.money, WALL_COST - 1);

  player.money = WALL_COST * 10;
  world.buyWall(0, cell);
  assert.equal(buildings.health[cell], WALL_MAX_HEALTH);
  assert.equal(player.money, WALL_COST * 9);

  world.buyWall(0, cell);
  assert.equal(player.money, WALL_COST * 9, 'a wall stands there already');

  const underEnemy = cell + 3 * BUILD_COLUMNS;
  world.enemies.spawn(cellCenterX(underEnemy) + 30, cellCenterY(underEnemy));
  world.buyWall(0, underEnemy);
  assert.equal(buildings.health[underEnemy], 0, 'an enemy reaches into the cell');

  const underPlayer = cell - 3 * BUILD_COLUMNS;
  const teammate = world.players.add(1);
  teammate.x = cellCenterX(underPlayer);
  teammate.y = cellCenterY(underPlayer);
  world.buyWall(0, underPlayer);
  assert.equal(buildings.health[underPlayer], 0, 'a player stands in the cell');

  world.buyWall(0, 0);
  assert.equal(buildings.health[0], WALL_MAX_HEALTH, 'the other end of the map is fine');
  assert.equal(player.money, WALL_COST * 8);

  player.alive = false;
  world.buyWall(0, cell + 1);
  assert.equal(buildings.count, 2, 'the dead do not build');
  assert.equal(player.money, WALL_COST * 8);
});

test('an enemy walks around a wall through a gap it fits through, and ignores one it does not', () => {
  const world = new World(new EventWriter(), seededRandom(12));
  const { buildings, enemies } = world;
  const player = addPlayerAtMapCenter(world, 0);

  const wallColumn = buildCellAt(player.x + 192, player.y);
  const wideGap = [wallColumn - 7 * BUILD_COLUMNS, wallColumn - 6 * BUILD_COLUMNS];
  const narrowGap = wallColumn + 2 * BUILD_COLUMNS;
  const walls: number[] = [];
  for (let rows = -12; rows <= 12; rows++) {
    const cell = wallColumn + rows * BUILD_COLUMNS;
    if (cell !== narrowGap && !wideGap.includes(cell)) walls.push(cell);
  }
  for (const cell of walls) buildings.add(cell);
  enemies.spawn(player.x + 500, player.y);

  let wentThroughGap = false;
  let distance = Infinity;
  for (let i = 0; i < 1500 && distance > ENEMY_RADIUS + PLAYER_RADIUS; i++) {
    world.step();
    const x = enemies.x[0];
    const y = enemies.y[0];
    assert.equal(isTouchingWall(buildings.health, x, y, ENEMY_RADIUS - 1), false, 'in a wall');
    assert.notEqual(buildCellAt(x, y), narrowGap, 'the enemy squeezed into the narrow gap');
    wentThroughGap ||= wideGap.includes(buildCellAt(x, y));
    distance = Math.hypot(x - player.x, y - player.y);
  }

  assert.ok(distance <= ENEMY_RADIUS + PLAYER_RADIUS, `still ${distance} px from the player`);
  assert.ok(wentThroughGap);
  for (const cell of walls) assert.equal(buildings.health[cell], WALL_MAX_HEALTH);
});

test('enemies break through a wall that seals the player in', () => {
  const world = new World(new EventWriter(), seededRandom(13));
  const { buildings, enemies } = world;
  const player = addPlayerAtMapCenter(world, 0);

  const playerCell = buildCellAt(player.x, player.y);
  for (let rows = -4; rows <= 3; rows++) {
    for (let columns = -4; columns <= 3; columns++) {
      const onRing = rows === -4 || rows === 3 || columns === -4 || columns === 3;
      if (onRing) buildings.add(playerCell + rows * BUILD_COLUMNS + columns);
    }
  }
  const ringSize = buildings.count;
  const ringInnerHalfSize = 3 * BUILD_CELL_SIZE;
  enemies.spawn(player.x + 500, player.y);

  let ticks = 0;
  for (; ticks < 8000 && player.health === PLAYER_MAX_HEALTH; ticks++) {
    world.step();
    // An enemy is wider than one wall, the ring stays closed until two walls side by side are gone.
    if (buildings.count < ringSize - 1) continue;

    for (let i = 0; i < enemies.count; i++) {
      const distance = Math.max(
        Math.abs(enemies.x[i] - player.x),
        Math.abs(enemies.y[i] - player.y)
      );
      assert.ok(distance > ringInnerHalfSize, 'an enemy is inside the closed ring');
    }
  }

  assert.ok(buildings.count <= ringSize - 2, `${ringSize - buildings.count} walls were broken`);
  assert.ok(player.health < PLAYER_MAX_HEALTH, 'nobody reached the player');
  assert.ok(
    ticks > (2 * WALL_MAX_HEALTH) / monster.damage,
    `the wall held for only ${ticks} ticks`
  );
});

test('routes lead along a wall to its end, and through a gap once there is one', () => {
  const world = new World(new EventWriter(), seededRandom(14));
  const { buildings, routes } = world;
  const player = addPlayerAtMapCenter(world, 0);

  const wallColumn = buildCellAt(player.x + 128, player.y);
  for (let rows = -8; rows <= 7; rows++) buildings.add(wallColumn + rows * BUILD_COLUMNS);
  const behindWallX = player.x + 128 + 2 * BUILD_CELL_SIZE;
  const behindWallRow = player.y / BUILD_CELL_SIZE;
  const behindWallColumn = behindWallX / BUILD_CELL_SIZE;

  world.step();
  routes.aim(behindWallX, player.y);
  assert.notEqual(routes.aimRow, behindWallRow, 'the route does not head for the wall');
  assert.ok(routes.aimColumn >= behindWallColumn);

  buildings.damage(wallColumn, WALL_MAX_HEALTH);
  buildings.damage(wallColumn - BUILD_COLUMNS, WALL_MAX_HEALTH);
  for (let i = 0; i < 20; i++) world.step();
  routes.aim(behindWallX, player.y);
  assert.deepEqual([routes.aimColumn, routes.aimRow], [behindWallColumn - 1, behindWallRow]);

  player.x += 600;
  for (let i = 0; i < 20; i++) world.step();
  routes.aim(behindWallX, player.y);
  assert.deepEqual([routes.aimColumn, routes.aimRow], [behindWallColumn + 1, behindWallRow]);
});

test('a bullet goes off on a wall, and with a blast hurts the enemies next to it', () => {
  const world = new World(new EventWriter(), seededRandom(15));
  const { buildings, enemies } = world;
  const player = addPlayerAtMapCenter(world, 0);
  const wall = buildCellAt(player.x + 112, player.y);
  buildings.add(wall);
  enemies.spawn(player.x + 250, player.y);

  world.applyInput(0, { seq: 1, buttons: Button.Shoot, aim: 0 });
  for (let i = 0; i < 12; i++) world.step();
  assert.equal(world.bullets.count, 0);
  assert.equal(enemies.health[0], monster.maxHealth, 'the wall did not stop the bullet');
  assert.equal(buildings.health[wall], WALL_MAX_HEALTH, 'bullets do not damage walls');

  player.powerups[Powerup.Blast] = 1;
  player.fireCooldown = 0;
  enemies.spawn(cellCenterX(wall), player.y - 50);
  world.applyInput(0, { seq: 2, buttons: Button.Shoot, aim: 0 });
  for (let i = 0; i < 12; i++) world.step();
  assert.equal(enemies.health[0], monster.maxHealth);
  assert.ok(enemies.health[1] < monster.maxHealth, 'the blast did not reach the enemy');
  assert.ok(enemies.health[1] > monster.maxHealth - BULLET_DAMAGE, 'it stood away from the middle');
});

test('a player who appears where walls stand knocks down the ones in its way', () => {
  const world = new World(new EventWriter(), seededRandom(16));
  const { buildings } = world;
  const center = buildCellAt(MAP_WIDTH / 2, MAP_HEIGHT / 2);
  for (let rows = -8; rows <= 8; rows++) {
    for (let columns = -8; columns <= 8; columns++) {
      buildings.add(center + rows * BUILD_COLUMNS + columns);
    }
  }
  const wallsBefore = buildings.count;

  const player = world.players.add(0);
  assert.equal(isTouchingWall(buildings.health, player.x, player.y, PLAYER_RADIUS), false);
  assert.ok(buildings.count < wallsBefore);
  assert.ok(buildings.count > wallsBefore - 10, 'only the walls it landed in are gone');
});

test('a wall is sold for four fifths of its price, however damaged it is', () => {
  const world = new World(new EventWriter(), seededRandom(17));
  const { buildings } = world;
  const player = addPlayerAtMapCenter(world, 0);
  const cell = buildCellAt(player.x + 200, player.y);
  player.money = WALL_COST;

  world.sellWall(0, cell);
  assert.equal(player.money, WALL_COST, 'there is nothing to sell');

  world.buyWall(0, cell);
  buildings.damage(cell, WALL_MAX_HEALTH - 1);
  buildings.forgetChanges();
  world.sellWall(0, cell);
  assert.equal(WALL_SELL_PRICE, 20);
  assert.equal(player.money, WALL_SELL_PRICE);
  assert.equal(buildings.health[cell], 0);
  assert.equal(buildings.count, 0);
  assert.deepEqual([...buildings.changedCells.subarray(0, buildings.changedCount)], [cell]);

  world.sellWall(0, cell);
  assert.equal(player.money, WALL_SELL_PRICE, 'it is sold only once');

  buildings.add(cell);
  player.alive = false;
  world.sellWall(0, cell);
  assert.equal(buildings.count, 1, 'the dead do not sell');
});

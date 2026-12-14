import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILD_CELLS,
  BUILD_CELL_SIZE,
  Button,
  bulletIdOf,
  bulletOwnerOf,
  decodeAim,
  encodeAim,
  forEachBulletOfShot,
  ClientMessage,
  ENEMY_MAP_CELL_SIZE,
  ENEMY_MAP_COLUMNS,
  ENEMY_MAP_ROWS,
  EnemyHistory,
  EnemyKind,
  EventType,
  EventWriter,
  MAX_INPUTS_PER_MESSAGE,
  PLAYER_FIRE_INTERVAL_TICKS,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  PROTOCOL_VERSION,
  SLIME_AIRBORNE_FROM,
  SLIME_AIRBORNE_UNTIL,
  SLIME_JUMP_INTERVAL_TICKS,
  Powerup,
  ServerMessage,
  SnapshotWriter,
  TICK_DT,
  WALL_COST,
  WALL_MAX_HEALTH,
  blastDamage,
  buildCellAt,
  buildCellLeft,
  canBuildAt,
  createOrbList,
  createPickupList,
  createPowerupLevels,
  createSnapshot,
  createWallGrid,
  decodeOrbs,
  decodeEnemyMap,
  decodeInputs,
  decodePickups,
  decodeSnapshot,
  decodeWallRequest,
  decodeWalls,
  decodeWelcome,
  encodeEnemyMap,
  encodeInputs,
  encodeOrbChanges,
  encodeOrbs,
  encodePickups,
  encodeWallChanges,
  encodeWallRequest,
  encodeWalls,
  encodeWelcome,
  isTouchingWall,
  joinUrl,
  normalizePlayerName,
  levelOf,
  messageTypeOf,
  orbXp,
  parseSignal,
  slimeJumpHeight,
  slimeJumpProgress,
  stepPlayer,
  type PlayerState,
  xpToNextLevel,
} from './index';

const newPlayer = (): PlayerState => ({
  x: 500,
  y: 500,
  fireCooldown: 0,
  shotSequence: 0,
  alive: true,
  powerups: createPowerupLevels(),
});

const noWalls = createWallGrid();

const inputsFrom = (firstSeq: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    seq: firstSeq + i,
    buttons: (Button.Up | Button.Shoot) ^ (i & 1),
    aim: -12345 + i,
  }));

test('inputs survive an encode and decode round trip', () => {
  const inputs = inputsFrom(70000, 3);
  assert.deepEqual(decodeInputs(encodeInputs(4242, inputs)), { ackTick: 4242, inputs });
  assert.deepEqual(decodeInputs(encodeInputs(0, [])), { ackTick: 0, inputs: [] });
});

test('an input message repeats only the newest inputs', () => {
  const inputs = inputsFrom(1, MAX_INPUTS_PER_MESSAGE + 10);
  const decoded = decodeInputs(encodeInputs(9, inputs));
  assert.deepEqual(decoded?.inputs, inputs.slice(-MAX_INPUTS_PER_MESSAGE));
});

test('malformed input is rejected', () => {
  const message = encodeInputs(1, inputsFrom(1, 2));
  assert.equal(decodeInputs(new Uint8Array(3)), undefined);
  assert.equal(decodeInputs(new Uint8Array(message.length)), undefined);
  assert.equal(decodeInputs(message.subarray(0, message.length - 1)), undefined);

  const tooMany = message.slice();
  tooMany[9] = MAX_INPUTS_PER_MESSAGE + 1;
  assert.equal(decodeInputs(tooMany), undefined);
});

test('signals for the UDP channel are parsed and anything else is rejected', () => {
  assert.deepEqual(parseSignal('{"sdp":"v=0","type":"offer","extra":1}'), {
    sdp: 'v=0',
    type: 'offer',
  });
  assert.deepEqual(parseSignal('{"candidate":"candidate:1","mid":"0"}'), {
    candidate: 'candidate:1',
    mid: '0',
  });
  assert.deepEqual(parseSignal('{"close":true}'), { close: true });
  assert.equal(parseSignal('{"sdp":5,"type":"offer"}'), undefined);
  assert.equal(parseSignal('not json'), undefined);
  assert.equal(parseSignal('null'), undefined);
  assert.equal(parseSignal(`{"sdp":"${'x'.repeat(5000)}","type":"offer"}`), undefined);
});

test('diagonal movement is not faster than straight movement', () => {
  const straight = newPlayer();
  const diagonal = newPlayer();
  stepPlayer(straight, { seq: 1, buttons: Button.Right, aim: 0 }, noWalls);
  stepPlayer(diagonal, { seq: 1, buttons: Button.Right | Button.Down, aim: 0 }, noWalls);

  const expected = PLAYER_SPEED * TICK_DT;
  assert.ok(Math.abs(straight.x - 500 - expected) < 1e-9);
  assert.ok(Math.abs(Math.hypot(diagonal.x - 500, diagonal.y - 500) - expected) < 1e-9);
});

test('players stay inside the map and dead players ignore input', () => {
  const player = newPlayer();
  player.x = PLAYER_RADIUS;
  stepPlayer(player, { seq: 1, buttons: Button.Left, aim: 0 }, noWalls);
  assert.equal(player.x, PLAYER_RADIUS);

  player.alive = false;
  assert.equal(
    stepPlayer(player, { seq: 2, buttons: Button.Right | Button.Shoot, aim: 0 }, noWalls),
    false
  );
  assert.equal(player.x, PLAYER_RADIUS);
});

test('fire rate is limited by the cooldown', () => {
  const player = newPlayer();
  let shots = 0;
  for (let seq = 1; seq <= PLAYER_FIRE_INTERVAL_TICKS * 3; seq++) {
    if (stepPlayer(player, { seq, buttons: Button.Shoot, aim: 0 }, noWalls)) shots++;
  }
  assert.equal(shots, 3);
  assert.equal(player.shotSequence, 3);
});

test('more projectiles fire more bullets per shot, not more shots, each its own id, fanned around the aim', () => {
  const player = newPlayer();
  player.powerups[Powerup.Projectiles] = 2;
  let shots = 0;
  for (let seq = 1; seq <= PLAYER_FIRE_INTERVAL_TICKS * 3; seq++) {
    if (stepPlayer(player, { seq, buttons: Button.Shoot, aim: 0 }, noWalls)) shots++;
  }
  assert.equal(shots, 3);
  assert.equal(player.shotSequence, 9);

  const bullets: [number, number][] = [];
  const aim = encodeAim(Math.PI - 0.01);
  forEachBulletOfShot(2, player.shotSequence, aim, 3, (id, bulletAim) =>
    bullets.push([id, bulletAim])
  );
  assert.deepEqual(
    bullets.map(([id]) => id),
    [bulletIdOf(2, 7), bulletIdOf(2, 8), bulletIdOf(2, 9)]
  );
  assert.ok(bullets.every(([id]) => bulletOwnerOf(id) === 2));
  const angles = bullets.map(([, bulletAim]) => decodeAim(bulletAim));
  assert.ok(
    Math.abs(angles[1] - decodeAim(aim)) < 1e-3,
    'the middle one goes where the player aims'
  );
  assert.ok(angles[0] < angles[1], 'one fans out to one side');
  assert.ok(angles[2] < 0, 'past the half turn the aim wraps around instead of overflowing');
});

test('powerups make a player walk faster and fire more often', () => {
  const plain = newPlayer();
  const upgraded = newPlayer();
  upgraded.powerups[Powerup.Speed] = 2;
  upgraded.powerups[Powerup.FireRate] = 2;

  let plainShots = 0;
  let upgradedShots = 0;
  for (let seq = 1; seq <= PLAYER_FIRE_INTERVAL_TICKS * 3; seq++) {
    const input = { seq, buttons: Button.Right | Button.Shoot, aim: 0 };
    if (stepPlayer(plain, input, noWalls)) plainShots++;
    if (stepPlayer(upgraded, input, noWalls)) upgradedShots++;
  }

  assert.ok(upgraded.x > plain.x);
  assert.ok(upgradedShots > plainShots);
});

test('a blast does less damage the farther from its middle an enemy stands', () => {
  assert.equal(blastDamage(40, 0, 60), 40);
  assert.equal(blastDamage(40, 30, 60), 25);
  assert.equal(blastDamage(40, 60, 60), 10);
  assert.equal(blastDamage(40, 90, 60), 10);
});

test('replaying the same inputs reproduces the same state', () => {
  const inputs = Array.from({ length: 120 }, (_, i) => ({
    seq: i + 1,
    buttons: (i >> 3) & 31,
    aim: i * 100,
  }));
  const first = newPlayer();
  const second = newPlayer();
  for (const input of inputs) stepPlayer(first, input, noWalls);
  for (const input of inputs) stepPlayer(second, input, noWalls);
  assert.deepEqual(first, second);
});

test('a wall stops a player, who slides along it instead of standing still', () => {
  const walls = createWallGrid();
  const wall = buildCellAt(600, 500);
  walls[wall] = WALL_MAX_HEALTH;
  const wallLeft = buildCellLeft(wall);

  const player = newPlayer();
  for (let seq = 1; seq <= 120; seq++) {
    stepPlayer(player, { seq, buttons: Button.Right, aim: 0 }, walls);
  }
  assert.ok(Math.abs(player.x - (wallLeft - PLAYER_RADIUS)) < 1e-6, `stopped at ${player.x}`);
  assert.equal(player.y, 500);

  for (let seq = 121; seq <= 360; seq++) {
    stepPlayer(player, { seq, buttons: Button.Right | Button.Down, aim: 0 }, walls);
  }
  assert.ok(player.x > wallLeft + BUILD_CELL_SIZE, 'went around the wall');

  const free = newPlayer();
  for (let seq = 1; seq <= 120; seq++) {
    stepPlayer(free, { seq, buttons: Button.Right, aim: 0 }, noWalls);
  }
  assert.ok(free.x > wallLeft + BUILD_CELL_SIZE);
});

test('a wall can be built on any free cell the builder can pay for', () => {
  const walls = createWallGrid();
  const taken = buildCellAt(700, 500);
  walls[taken] = WALL_MAX_HEALTH;

  assert.ok(canBuildAt(walls, buildCellAt(600, 500), WALL_COST));
  assert.ok(canBuildAt(walls, BUILD_CELLS - 1, WALL_COST));
  assert.equal(canBuildAt(walls, buildCellAt(600, 500), WALL_COST - 1), false);
  assert.equal(canBuildAt(walls, taken, WALL_COST), false);
  assert.equal(canBuildAt(walls, -1, WALL_COST), false);
  assert.equal(canBuildAt(walls, BUILD_CELLS, WALL_COST), false);
});

test('a circle touches a wall once it overlaps the wall, corners included', () => {
  const walls = createWallGrid();
  const wall = buildCellAt(600, 500);
  walls[wall] = 1;
  const left = buildCellLeft(wall);
  const top = 500 - (500 % BUILD_CELL_SIZE);

  assert.ok(isTouchingWall(walls, left - 9, 500, 10));
  assert.equal(isTouchingWall(walls, left - 11, 500, 10), false);
  assert.ok(isTouchingWall(walls, left - 6, top - 6, 10));
  assert.equal(isTouchingWall(walls, left - 8, top - 8, 10), false);
  assert.equal(isTouchingWall(createWallGrid(), left, top, 10), false);
});

test('requests to buy and to sell a wall survive an encode and decode round trip', () => {
  const buy = { cell: BUILD_CELLS - 1, sell: false };
  const sell = { cell: 7, sell: true };
  const message = encodeWallRequest(buy);

  assert.equal(message[0], ClientMessage.BuyWall);
  assert.equal(encodeWallRequest(sell)[0], ClientMessage.SellWall);
  assert.deepEqual(decodeWallRequest(message), buy);
  assert.deepEqual(decodeWallRequest(encodeWallRequest(sell)), sell);
  assert.equal(decodeWallRequest(encodeWallRequest({ cell: BUILD_CELLS, sell: false })), undefined);
  assert.equal(decodeWallRequest(message.subarray(0, 2)), undefined);
  assert.equal(decodeWallRequest(new Uint8Array([9, 0, 0])), undefined);
  assert.equal(decodeWallRequest(encodeInputs(0, inputsFrom(1, 1))), undefined);
  assert.equal(decodeInputs(message), undefined);
});

test('walls survive an encode and decode round trip, whole and as changes', () => {
  const walls = createWallGrid();
  walls[7] = WALL_MAX_HEALTH;
  walls[BUILD_CELLS - 1] = 1;
  const decoded = new Map<number, number>();
  const collect = (cell: number, health: number) => decoded.set(cell, health);

  const all = encodeWalls(walls);
  assert.equal(messageTypeOf(all.buffer), ServerMessage.Walls);
  decodeWalls(all.buffer, collect);
  assert.deepEqual(
    [...decoded],
    [
      [7, WALL_MAX_HEALTH],
      [BUILD_CELLS - 1, 1],
    ]
  );

  walls[7] = 0;
  walls[8] = 40;
  const changes = encodeWallChanges(walls, new Uint16Array([7, 8, BUILD_CELLS - 1]), 2);
  assert.equal(messageTypeOf(changes.buffer), ServerMessage.WallChanges);
  assert.equal(changes.length, 9);
  decoded.clear();
  decodeWalls(changes.buffer, collect);
  assert.deepEqual(
    [...decoded],
    [
      [7, 0],
      [8, 40],
    ]
  );
});

test('snapshot survives an encode and decode round trip', () => {
  const events = new EventWriter();
  events.bulletSpawned(16385, 100.5, 200.25, 1000, 41, 3);
  events.enemyHit(7, 16385, 10, true);
  events.playerHit(1, 5);

  const self = {
    ...newPlayer(),
    slot: 1,
    health: 150,
    aim: 1000,
    shieldTicks: 5,
    hat: 3,
    money: 1234,
    xp: 123456,
    respawnTicks: 345,
  };
  self.powerups.set([1, 2, 3, 4, 5]);
  const writer = new SnapshotWriter();
  writer.begin(42, 99, self, 3, 250, 7200, [undefined, self]);
  writer.addEnemy(7, 1024.5, 2048.75, 0.5, EnemyKind.Slime);
  writer.addEnemy(65535, 0, 16383.75, 1, EnemyKind.Monster);

  const snapshot = createSnapshot();
  const bytes = writer.finish(new EnemyHistory(), 0, events);
  assert.equal(decodeSnapshot(bytes.buffer, snapshot, new EnemyHistory()), true);

  assert.equal(snapshot.tick, 42);
  assert.equal(snapshot.ackSeq, 99);
  assert.equal(snapshot.selfX, 500);
  assert.deepEqual([...snapshot.selfPowerups], [1, 2, 3, 4, 5]);
  assert.equal(snapshot.selfMoney, 1234);
  assert.equal(snapshot.selfXp, 123456);
  assert.equal(snapshot.selfRespawnTicks, 345);
  assert.equal(snapshot.ticksUntilNextWave, 7200);
  assert.equal(snapshot.wave, 3);
  assert.equal(snapshot.enemiesRemaining, 250);
  assert.equal(snapshot.playerCount, 1);
  assert.deepEqual(snapshot.players[0], {
    slot: 1,
    alive: true,
    shielded: true,
    x: 500,
    y: 500,
    health: 150,
    aim: 1000,
    hat: 3,
  });
  assert.equal(snapshot.enemyCount, 2);
  assert.deepEqual([...snapshot.enemyIds.subarray(0, 2)], [7, 65535]);
  assert.deepEqual([...snapshot.enemyX.subarray(0, 2)], [1024.5, 0]);
  assert.deepEqual([...snapshot.enemyY.subarray(0, 2)], [2048.75, 16383.75]);
  assert.ok(Math.abs(snapshot.enemyHealth[0] - 0.5) < 0.01);
  assert.deepEqual([...snapshot.enemyKind.subarray(0, 2)], [EnemyKind.Slime, EnemyKind.Monster]);
  assert.deepEqual(snapshot.events, [
    {
      type: EventType.BulletSpawned,
      bulletId: 16385,
      x: 100.5,
      y: 200.25,
      aim: 1000,
      ageTicks: 1,
      blastLevel: 3,
    },
    { type: EventType.EnemyHit, enemyId: 7, bulletId: 16385, damage: 10, killed: true },
    { type: EventType.PlayerHit, slot: 1, damage: 5 },
  ]);
});

/**
 * Plays 300 snapshots of a changing crowd through a connection that loses `lossRate` of the
 * snapshots and of the acknowledgements, and checks every snapshot that does arrive against the
 * crowd it was made from. Returns the bytes sent per enemy.
 */
function replicateOverLossyLink(lossRate: number): number {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const quarter = (limit: number) => Math.floor(random() * limit * 4) / 4;

  const self = {
    ...newPlayer(),
    slot: 0,
    health: 200,
    aim: 0,
    shieldTicks: 0,
    hat: 0,
    money: 0,
    xp: 0,
    respawnTicks: 0,
  };
  const events = new EventWriter();
  const writer = new SnapshotWriter();
  const serverHistory = new EnemyHistory();
  const clientHistory = new EnemyHistory();
  const snapshot = createSnapshot();
  const enemies = new Map<number, { x: number; y: number; health: number }>();
  let ackedTick = 0;
  let received = 0;
  let bytesSent = 0;
  let enemiesSent = 0;
  let previousBytes: Uint8Array<ArrayBuffer> | undefined;

  for (let round = 1; round <= 300; round++) {
    for (const [id, enemy] of enemies) {
      const roll = random();
      if (roll < 0.05) {
        enemies.delete(id);
      } else if (roll < 0.1) {
        enemy.x = quarter(4096);
        enemy.y = quarter(4096);
        enemy.health = Math.ceil(random() * 100);
      } else if (roll < 0.9) {
        enemy.x = Math.max(0, enemy.x + quarter(10) - 5);
        enemy.y = Math.max(0, enemy.y + quarter(10) - 5);
      }
    }
    while (enemies.size < 300 && random() < 0.9) {
      enemies.set(Math.floor(random() * 65536), {
        x: quarter(4096),
        y: quarter(4096),
        health: 100,
      });
    }

    writer.begin(round * 3, 0, self, 1, enemies.size, 0, [self]);
    for (const [id, enemy] of enemies) {
      writer.addEnemy(
        id,
        enemy.x,
        enemy.y,
        enemy.health / 100,
        id % 2 ? EnemyKind.Slime : EnemyKind.Monster
      );
    }
    const bytes = writer.finish(serverHistory, ackedTick, events);
    bytesSent += bytes.length;
    enemiesSent += enemies.size;

    if (random() >= lossRate) {
      assert.equal(decodeSnapshot(bytes.buffer, snapshot, clientHistory), true, `round ${round}`);
      received++;

      assert.equal(snapshot.enemyCount, enemies.size);
      for (let i = 0; i < snapshot.enemyCount; i++) {
        const enemy = enemies.get(snapshot.enemyIds[i]);
        assert.ok(enemy, `round ${round}: enemy ${snapshot.enemyIds[i]} should be gone`);
        assert.equal(snapshot.enemyX[i], enemy.x);
        assert.equal(snapshot.enemyY[i], enemy.y);
        assert.ok(Math.abs(snapshot.enemyHealth[i] - enemy.health / 100) < 0.01);
        assert.equal(snapshot.enemyKind[i], snapshot.enemyIds[i] % 2);
      }

      if (previousBytes) {
        assert.equal(
          decodeSnapshot(previousBytes.buffer, snapshot, clientHistory),
          false,
          'a snapshot arriving after a newer one is ignored'
        );
      }
    }
    if (random() >= lossRate) ackedTick = clientHistory.latestTick;
    previousBytes = bytes;
  }

  assert.ok(received > 300 * (1 - lossRate) * 0.8);
  return bytesSent / enemiesSent;
}

test('a client that receives every snapshot holds exactly the enemies the server sees', () => {
  const bytesPerEnemy = replicateOverLossyLink(0);
  assert.ok(bytesPerEnemy < 3.5, `changes cost ${bytesPerEnemy} bytes per enemy`);
});

test('snapshots stay correct when a third of them and of the acknowledgements are lost', () => {
  const bytesPerEnemy = replicateOverLossyLink(1 / 3);
  assert.ok(bytesPerEnemy < 8, `changes cost ${bytesPerEnemy} bytes per enemy`);
});

test('a client that acknowledges nothing for too long is sent everything again', () => {
  const self = {
    ...newPlayer(),
    slot: 0,
    health: 200,
    aim: 0,
    shieldTicks: 0,
    hat: 0,
    money: 0,
    xp: 0,
    respawnTicks: 0,
  };
  const events = new EventWriter();
  const writer = new SnapshotWriter();
  const serverHistory = new EnemyHistory();
  const clientHistory = new EnemyHistory();
  const snapshot = createSnapshot();

  const send = (tick: number, ackedTick: number) => {
    writer.begin(tick, 0, self, 1, 1, 0, [self]);
    writer.addEnemy(7, 100, tick, 1, EnemyKind.Monster);
    return writer.finish(serverHistory, ackedTick, events);
  };

  assert.equal(decodeSnapshot(send(3, 0).buffer, snapshot, clientHistory), true);
  for (let tick = 6; tick <= 300; tick += 3) send(tick, 3);

  const late = send(303, 3);
  assert.equal(decodeSnapshot(late.buffer, snapshot, clientHistory), true);
  assert.equal(snapshot.enemyCount, 1);
  assert.equal(snapshot.enemyY[0], 303);
});

test('enemy map survives an encode and decode round trip', () => {
  const cell = ENEMY_MAP_CELL_SIZE;
  const lastColumn = ENEMY_MAP_COLUMNS - 1;
  const lastRow = ENEMY_MAP_ROWS - 1;
  const x = [0, cell * 3 + 1, cell * 4 - 1, cell * lastColumn, cell * 1000, cell * 9.5];
  const y = [0, cell * 2 + 1, cell * 3 - 1, cell * lastRow, cell * 1000, cell * 9.5];
  const ignored = x.length - 1;

  const message = encodeEnemyMap(x, y, ignored);
  const occupied = new Uint8Array(ENEMY_MAP_COLUMNS * ENEMY_MAP_ROWS).fill(1);
  decodeEnemyMap(message.buffer, occupied);

  const occupiedCells = [...occupied.keys()].filter(index => occupied[index] === 1);
  assert.equal(messageTypeOf(message.buffer), ServerMessage.EnemyMap);
  assert.equal(message.length, 1 + (ENEMY_MAP_COLUMNS * ENEMY_MAP_ROWS) / 8);
  assert.deepEqual(occupiedCells, [
    0,
    2 * ENEMY_MAP_COLUMNS + 3,
    lastRow * ENEMY_MAP_COLUMNS + lastColumn,
  ]);
});

test('pickups survive an encode and decode round trip', () => {
  const pickups = createPickupList();
  pickups.count = 2;
  pickups.type.set([Powerup.Blast, Powerup.Speed]);
  pickups.x.set([100.25, 4000]);
  pickups.y.set([0, 2048.5]);

  const message = encodePickups(pickups);
  const decoded = createPickupList();
  decoded.count = 5;
  decodePickups(message.buffer, decoded);

  assert.equal(messageTypeOf(message.buffer), ServerMessage.Pickups);
  assert.equal(decoded.count, 2);
  assert.deepEqual([...decoded.type.subarray(0, 2)], [Powerup.Blast, Powerup.Speed]);
  assert.deepEqual([...decoded.x.subarray(0, 2)], [100.25, 4000]);
  assert.deepEqual([...decoded.y.subarray(0, 2)], [0, 2048.5]);
});

test('welcome survives an encode and decode round trip', () => {
  const welcome = { slot: 3, session: '0123456789abcdef0123456789abcdef', room: 'friends-1' };
  assert.deepEqual(decodeWelcome(encodeWelcome(welcome).buffer), welcome);
  assert.equal(decodeWelcome(new Uint8Array([1, 0, 65]).buffer), undefined);
  assert.equal(
    joinUrl('ws://localhost:3000/', welcome.room, welcome.session),
    `ws://localhost:3000/?v=${PROTOCOL_VERSION}&room=friends-1&session=${welcome.session}`
  );
  assert.equal(
    joinUrl('ws://localhost:3000', 'friends-1', undefined, 'ANN LEE'),
    `ws://localhost:3000/?v=${PROTOCOL_VERSION}&room=friends-1&name=ANN%20LEE`
  );
});

test('a player name is trimmed and uppercased, and refused when empty, too long or unusual', () => {
  assert.equal(normalizePlayerName('  ann  lee '), 'ANN LEE');
  assert.equal(normalizePlayerName('x'.repeat(12)), 'X'.repeat(12));
  assert.equal(normalizePlayerName('   '), undefined);
  assert.equal(normalizePlayerName('a<b'), undefined);
  assert.equal(normalizePlayerName('x'.repeat(13)), undefined);
});

test('a slime jumps once per interval and is in the air only in the middle of the jump', () => {
  let jumpStarts = 0;
  let wasJumping = false;
  for (let tick = 0; tick < 5 * SLIME_JUMP_INTERVAL_TICKS; tick++) {
    const progress = slimeJumpProgress(tick, 123);
    const jumping = progress >= 0;
    if (jumping && !wasJumping) jumpStarts++;
    wasJumping = jumping;
    if (!jumping) continue;

    assert.ok(progress < 1);
    const airborne = progress > SLIME_AIRBORNE_FROM && progress < SLIME_AIRBORNE_UNTIL;
    assert.equal(slimeJumpHeight(progress) > 0, airborne);
  }
  assert.ok(jumpStarts >= 4 && jumpStarts <= 5);
  assert.equal(slimeJumpHeight(0.5), 1);
});

test('orbs survive an encode and decode round trip, whole and as changes', () => {
  const orbs = createOrbList();
  orbs.count = 2;
  orbs.id.set([3, 65535]);
  orbs.x.set([100.25, 0]);
  orbs.y.set([16383.75, 50]);
  orbs.rare.set([0, 1]);

  const added: [number, number, number, boolean][] = [];
  const removed: number[] = [];
  const collect = (message: Uint8Array<ArrayBuffer>) => {
    added.length = 0;
    removed.length = 0;
    decodeOrbs(
      message.buffer,
      (id, x, y, rare) => added.push([id, x, y, rare]),
      id => removed.push(id)
    );
  };

  const whole = encodeOrbs(orbs);
  assert.equal(messageTypeOf(whole.buffer), ServerMessage.Orbs);
  collect(whole);
  assert.deepEqual(added, [
    [3, 100.25, 16383.75, false],
    [65535, 0, 50, true],
  ]);
  assert.deepEqual(removed, []);

  const changes = encodeOrbChanges(orbs, [7, 3], 2);
  assert.equal(messageTypeOf(changes.buffer), ServerMessage.OrbChanges);
  collect(changes);
  assert.equal(added.length, 2);
  assert.deepEqual(removed, [7, 3]);
});

test('levels take more experience each, and stronger enemies and rare orbs hold more of it', () => {
  assert.deepEqual(levelOf(0), { level: 1, progress: 0 });
  assert.deepEqual(levelOf(xpToNextLevel(1) / 2), { level: 1, progress: 0.5 });
  assert.deepEqual(levelOf(xpToNextLevel(1)), { level: 2, progress: 0 });
  assert.equal(levelOf(xpToNextLevel(1) + xpToNextLevel(2)).level, 3);
  assert.ok(xpToNextLevel(2) > xpToNextLevel(1));

  assert.ok(orbXp(80, false) > orbXp(40, false));
  assert.ok(orbXp(40, true) > orbXp(40, false));
  assert.equal(orbXp(1, false), 1);
});

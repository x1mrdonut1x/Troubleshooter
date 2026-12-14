import {
  Button,
  CloseCode,
  LobbyState,
  ENEMY_MAP_COLUMNS,
  ENEMY_MAP_ROWS,
  EnemyHistory,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_PLAYERS,
  PLAYER_MAX_HEALTH,
  PLAYER_SPEED,
  ServerMessage,
  TICK_DT,
  TICK_RATE,
  WALL_COST,
  WALL_MAX_HEALTH,
  WALL_SELL_PRICE,
  buildCellAt,
  createPickupList,
  createSnapshot,
  decodeEnemyMap,
  decodeLobby,
  decodePickups,
  decodeSnapshot,
  decodeWalls,
  decodeWelcome,
  encodeInputs,
  encodeReady,
  encodeWallRequest,
  type Welcome,
} from '@troubleshooter/shared';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { Room } from './Room';
import { Scoreboard } from './Scoreboard';

const CLOSE_ABNORMAL = 1006;
const CLOSE_GOING_AWAY = 1001;
const CLOSE_UNSUPPORTED_DATA = 1003;
const CLOSE_POLICY_VIOLATION = 1008;

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN;
  bufferedAmount = 0;
  answersPings = true;
  closeCode: number | undefined;
  readonly sent: Uint8Array<ArrayBuffer>[] = [];

  send(data: Uint8Array<ArrayBuffer>) {
    this.sent.push(data);
  }

  ping() {
    if (this.answersPings) this.emit('pong');
  }

  close(code: number) {
    this.drop(code);
  }

  terminate() {
    this.drop(CLOSE_ABNORMAL);
  }

  drop(code: number) {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.closeCode = code;
    this.emit('close', code);
  }

  get welcome(): Welcome {
    return decodeWelcome(this.sent[0].buffer)!;
  }

  receive(message: Uint8Array) {
    this.emit('message', Buffer.from(message), true);
  }

  wallsIn(type: number) {
    const walls = new Map<number, number>();
    for (const message of this.sent) {
      if (message[0] === type)
        decodeWalls(message.buffer, (cell, health) => walls.set(cell, health));
    }
    return walls;
  }
}

function join(room: Room, session?: string, name?: string) {
  const socket = new FakeSocket();
  room.join(socket as unknown as WebSocket, session, name);
  return socket;
}

/** Every player in the game, they start it by all being ready. */
function joinGame(room: Room, playerCount: number) {
  const sockets = Array.from({ length: playerCount }, () => join(room));
  for (const socket of sockets) socket.receive(encodeReady());
  return sockets;
}

function lobbyOf(socket: FakeSocket) {
  const latest = socket.sent.filter(message => message[0] === ServerMessage.Lobby).at(-1)!;
  return decodeLobby(latest.buffer).map(({ slot, state }) => [slot, state]);
}

function tick(room: Room, seconds: number) {
  for (let i = 0; i < seconds * TICK_RATE; i++) room.tick();
}

test('a room hands out its slots and turns the next player away', () => {
  const room = new Room('lobby');
  const sockets = Array.from({ length: MAX_PLAYERS }, () => join(room));

  assert.deepEqual(
    sockets.map(socket => socket.welcome.slot),
    [0, 1, 2, 3]
  );
  assert.equal(sockets[0].welcome.room, 'lobby');
  assert.ok(room.isFull);
  assert.equal(join(room).closeCode, CloseCode.RoomFull);
});

test("a game is recorded once, with every player's name and the wave reached, when everyone dies", () => {
  const scoreboard = new Scoreboard();
  const room = new Room('lobby', scoreboard);
  for (const socket of [join(room, undefined, 'ann'), join(room, undefined, '<<')]) {
    socket.receive(encodeReady());
  }
  tick(room, 4);

  const { players } = room['world'];
  for (const player of players.slots) {
    if (!player) continue;
    player.shieldTicks = 0;
    players.damage(player, PLAYER_MAX_HEALTH);
  }
  tick(room, 1);

  assert.deepEqual(scoreboard.best, [{ names: ['ANN', 'PLAYER 2'], wave: 1 }]);
  tick(room, 2);
  assert.equal(scoreboard.best.length, 1);
});

test('the scoreboard lists the best wave first, the newest first among equal waves', () => {
  const scoreboard = new Scoreboard();
  scoreboard.record({ names: ['A'], wave: 2 });
  scoreboard.record({ names: ['B'], wave: 5 });
  scoreboard.record({ names: ['C'], wave: 2 });

  assert.deepEqual(
    scoreboard.best.map(score => score.names[0]),
    ['B', 'C', 'A']
  );
});

test('players wait in the lobby until everyone is ready, and whoever joins during a game waits for the next', () => {
  const room = new Room('lobby');
  const [first, second] = [join(room, undefined, 'ann'), join(room)];
  const lobbyMessage = first.sent.filter(message => message[0] === ServerMessage.Lobby).at(-1)!;
  assert.deepEqual(
    decodeLobby(lobbyMessage.buffer).map(({ name }) => name),
    ['ANN', 'PLAYER 2']
  );
  assert.deepEqual(lobbyOf(first), [
    [0, LobbyState.Waiting],
    [1, LobbyState.Waiting],
  ]);

  first.receive(encodeReady());
  tick(room, 0.1);
  assert.deepEqual(lobbyOf(second), [
    [0, LobbyState.Ready],
    [1, LobbyState.Waiting],
  ]);
  assert.ok(!first.sent.some(message => message[0] === ServerMessage.Snapshot));

  second.receive(encodeReady());
  const late = join(room);
  tick(room, 0.1);
  assert.deepEqual(lobbyOf(late), [
    [0, LobbyState.Playing],
    [1, LobbyState.Playing],
    [2, LobbyState.Waiting],
  ]);
  assert.ok(first.sent.some(message => message[0] === ServerMessage.Snapshot));
  assert.ok(!late.sent.some(message => message[0] === ServerMessage.Snapshot));

  const lobbyMessages = () => late.sent.filter(message => message[0] === ServerMessage.Lobby);
  const lobbyMessagesBefore = lobbyMessages().length;
  tick(room, 2);
  assert.ok(
    lobbyMessages().length >= lobbyMessagesBefore + 2,
    'the lobby is repeated to those waiting'
  );

  late.receive(encodeReady());
  first.drop(CLOSE_GOING_AWAY);
  second.drop(CLOSE_GOING_AWAY);
  assert.deepEqual(lobbyOf(late), [[2, LobbyState.Playing]]);
});

test('a player is told which pickups lie on the ground as its game starts', () => {
  const [socket] = joinGame(new Room('lobby'), 1);
  const pickups = createPickupList();
  pickups.count = 9;
  const types = socket.sent.map(message => message[0]);

  assert.deepEqual(types.slice(2, 5), [
    ServerMessage.Pickups,
    ServerMessage.Walls,
    ServerMessage.Orbs,
  ]);
  decodePickups(socket.sent[2].buffer, pickups);
  assert.equal(pickups.count, 0);
});

test('a dropped player can resume with its session until the grace period ends', () => {
  const room = new Room('lobby');
  const [, dropped] = joinGame(room, 2);
  const { slot, session } = dropped.welcome;

  dropped.drop(CLOSE_ABNORMAL);
  tick(room, 5);
  const resumed = join(room, session);
  assert.equal(resumed.welcome.slot, slot);
  assert.equal(resumed.welcome.session, session);

  const snapshot = createSnapshot();
  const history = new EnemyHistory();
  tick(room, 1);
  for (const message of resumed.sent) {
    if (message[0] === ServerMessage.Snapshot) decodeSnapshot(message.buffer, snapshot, history);
  }
  assert.equal(snapshot.playerCount, 2);

  resumed.drop(CLOSE_ABNORMAL);
  tick(room, 16);
  assert.notEqual(join(room, session).welcome.session, session);
});

test('every player gets the same coarse map of all enemies a few times a second', () => {
  const room = new Room('lobby');
  const sockets = joinGame(room, 2);
  const enemyMapsOf = (socket: FakeSocket) =>
    socket.sent.filter(message => message[0] === ServerMessage.EnemyMap);

  tick(room, 1);
  const firstSecond = enemyMapsOf(sockets[0]);
  assert.equal(firstSecond.length, 4);
  assert.ok(firstSecond.reduce((bytes, message) => bytes + message.length, 0) < 2100);

  // The first wave has spawned by now, along the map's edges and far outside anyone's view.
  tick(room, 4);
  const [latest, latestOfOther] = sockets.map(socket => enemyMapsOf(socket).at(-1)!);
  const occupied = new Uint8Array(ENEMY_MAP_COLUMNS * ENEMY_MAP_ROWS);
  decodeEnemyMap(latest.buffer, occupied);
  assert.ok(occupied.includes(1));
  assert.deepEqual(latest, latestOfOther);
});

test("repeated inputs count once and an acknowledged snapshot becomes the next one's baseline", () => {
  const room = new Room('lobby');
  const [socket] = joinGame(room, 1);
  const snapshot = createSnapshot();
  const history = new EnemyHistory();
  const latestSnapshot = () =>
    socket.sent.filter(message => message[0] === ServerMessage.Snapshot).at(-1)!;
  const baselineAgeOf = (message: Uint8Array) => message[5] | (message[6] << 8);

  tick(room, 0.1);
  assert.equal(baselineAgeOf(latestSnapshot()), 0);
  assert.equal(decodeSnapshot(latestSnapshot().buffer, snapshot, history), true);
  const startX = snapshot.selfX;

  const inputs = [1, 2, 3].map(seq => ({ seq, buttons: Button.Right, aim: 0 }));
  socket.receive(encodeInputs(history.latestTick, inputs.slice(0, 2)));
  socket.receive(encodeInputs(history.latestTick, inputs));
  socket.receive(encodeInputs(history.latestTick, inputs.slice(0, 1)));
  tick(room, 0.1);

  assert.ok(baselineAgeOf(latestSnapshot()) > 0);
  assert.equal(decodeSnapshot(latestSnapshot().buffer, snapshot, history), true);
  assert.equal(snapshot.ackSeq, 3);
  assert.ok(Math.abs(snapshot.selfX - startX - 3 * PLAYER_SPEED * TICK_DT) < 0.001);
});

test('a player who closes the page leaves at once', () => {
  const room = new Room('lobby');
  join(room).drop(CLOSE_GOING_AWAY);
  assert.ok(room.isEmpty);
});

test('a socket that stops answering pings is cut off', () => {
  const room = new Room('lobby');
  const healthy = join(room);
  const silent = join(room);
  silent.answersPings = false;

  tick(room, 11);
  assert.equal(healthy.readyState, WebSocket.OPEN);
  assert.equal(silent.closeCode, CLOSE_ABNORMAL);
});

test('walls a player buys and sells reach everyone, and whoever joins later gets all walls at once', () => {
  const room = new Room('lobby');
  const [builder, teammate] = joinGame(room, 2);
  const player = room['world'].players.slots[0]!;
  player.x = MAP_WIDTH / 2;
  player.y = MAP_HEIGHT / 2;
  player.money = WALL_COST + 5;
  const cell = buildCellAt(player.x + 200, player.y);

  builder.receive(encodeWallRequest({ cell: cell, sell: false }));
  builder.receive(encodeWallRequest({ cell: cell + 1, sell: false }));
  tick(room, 0.1);

  const built = [[cell, WALL_MAX_HEALTH]];
  assert.deepEqual([...builder.wallsIn(ServerMessage.WallChanges)], built);
  assert.deepEqual([...teammate.wallsIn(ServerMessage.WallChanges)], built);
  assert.equal(builder.wallsIn(ServerMessage.Walls).size, 0);

  const snapshot = createSnapshot();
  decodeSnapshot(
    builder.sent.filter(message => message[0] === ServerMessage.Snapshot).at(-1)!.buffer,
    snapshot,
    new EnemyHistory()
  );
  assert.equal(snapshot.selfMoney, 5);

  teammate.drop(CLOSE_ABNORMAL);
  const late = join(room, teammate.welcome.session);
  assert.equal(late.sent[2][0], ServerMessage.Walls);
  assert.deepEqual([...late.wallsIn(ServerMessage.Walls)], built);

  builder.receive(encodeWallRequest({ cell, sell: true }));
  tick(room, 0.1);
  assert.deepEqual([...late.wallsIn(ServerMessage.WallChanges)], [[cell, 0]]);
  decodeSnapshot(
    builder.sent.filter(message => message[0] === ServerMessage.Snapshot).at(-1)!.buffer,
    snapshot,
    new EnemyHistory()
  );
  assert.equal(snapshot.selfMoney, 5 + WALL_SELL_PRICE);
});

test('once every player is dead the game stands still for a moment, then everyone is back in the lobby', () => {
  const room = new Room('lobby');
  const [first, second] = joinGame(room, 2);
  const world = room['world'];
  const [one, two] = world.players.slots;
  one!.money = 50;
  one!.shieldTicks = 0;
  two!.shieldTicks = 0;

  world.players.damage(one!, PLAYER_MAX_HEALTH);
  tick(room, 0.1);
  world.players.damage(two!, PLAYER_MAX_HEALTH);
  tick(room, 8);
  assert.equal(room['world'], world);
  assert.ok(!one!.alive && !two!.alive, 'nobody comes back while the game is over');

  const tickBefore = world.tick;
  const wallMessages = () => first.sent.filter(message => message[0] === ServerMessage.Walls);
  const wallMessagesBefore = wallMessages().length;
  tick(room, 2.5);
  assert.deepEqual(lobbyOf(first), [
    [0, LobbyState.Waiting],
    [1, LobbyState.Waiting],
  ]);
  assert.equal(room['world'].players.count, 0);

  first.receive(encodeReady());
  second.receive(encodeReady());
  const next = room['world'];
  assert.notEqual(next, world);
  assert.ok(next.tick > tickBefore, 'the ticks go on counting');
  assert.ok(next.players.slots[0]!.alive && next.players.slots[1]!.alive);
  assert.equal(next.players.slots[0]!.money, 0);
  assert.equal(wallMessages().length, wallMessagesBefore + 1, 'the walls are sent anew');
});

test('a client that sends nonsense, or floods the room with wall requests, is cut off', () => {
  const room = new Room('lobby');
  const [confused, flooding, honest] = joinGame(room, 3);

  confused.receive(new Uint8Array([9, 0, 0]));
  assert.equal(confused.closeCode, CLOSE_UNSUPPORTED_DATA);

  for (let i = 0; i < 1000; i++) flooding.receive(encodeWallRequest({ cell: i, sell: false }));
  assert.equal(flooding.closeCode, CLOSE_POLICY_VIOLATION);

  for (let i = 0; i < 20; i++) {
    honest.receive(encodeWallRequest({ cell: i, sell: false }));
    room.tick();
  }
  assert.equal(honest.readyState, WebSocket.OPEN);
});

test('a client that floods the room with inputs is cut off', () => {
  const room = new Room('lobby');
  const [flooding] = joinGame(room, 1);

  for (let seq = 1; seq <= 5000; seq++) {
    flooding.receive(encodeInputs(0, [{ seq, buttons: 0, aim: 0 }]));
  }
  assert.equal(flooding.closeCode, CLOSE_POLICY_VIOLATION);
});

test('a connection that stalled may deliver all it held back in one burst', () => {
  const room = new Room('lobby');
  const [socket] = joinGame(room, 1);
  const stalledTicks = 3 * TICK_RATE;

  const pending: { seq: number; buttons: number; aim: number }[] = [];
  for (let seq = 1; seq <= stalledTicks; seq++) {
    pending.push({ seq, buttons: Button.Right, aim: 0 });
    socket.receive(encodeInputs(0, pending));
  }
  for (let cell = 0; cell < 30; cell++) socket.receive(encodeWallRequest({ cell, sell: false }));
  tick(room, 0.5);
  assert.equal(socket.readyState, WebSocket.OPEN);

  const snapshot = createSnapshot();
  decodeSnapshot(
    socket.sent.filter(message => message[0] === ServerMessage.Snapshot).at(-1)!.buffer,
    snapshot,
    new EnemyHistory()
  );
  assert.equal(snapshot.ackSeq, stalledTicks);
});

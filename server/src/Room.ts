import {
  ClientMessage,
  CloseCode,
  EnemyHistory,
  EventWriter,
  INTEREST_MARGIN,
  LobbyState,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_PLAYERS,
  PLAYER_HAT_COUNT,
  SNAPSHOT_EVERY_TICKS,
  SnapshotWriter,
  TICK_RATE,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  cameraCenter,
  decodeInputs,
  decodeWallRequest,
  encodeEnemyMap,
  encodeLobby,
  encodeOrbChanges,
  encodeOrbs,
  encodePickups,
  encodeWallChanges,
  encodeWalls,
  encodeWelcome,
  normalizePlayerName,
  parseSignal,
  type EnemyKind,
  type PlayerInput,
  type WallRequest,
} from '@troubleshooter/shared';
import { randomBytes } from 'node:crypto';
import { WebSocket } from 'ws';
import { Allowance } from './Allowance';
import { DatagramChannel } from './DatagramChannel';
import { Scoreboard } from './Scoreboard';
import { World } from './World';

// A client may bank this many ticks of movement, enough to absorb network jitter and nothing more.
const MAX_INPUT_CREDIT = 6;
const MAX_QUEUED_INPUTS = 12;
// An honest client sends one input message per tick. Its allowance fills twice as fast and
// holds what a connection stalled for ten seconds delivers at once.
const INPUT_MESSAGES_PER_TICK = 2;
const MAX_INPUT_MESSAGE_BURST = 10 * TICK_RATE;
// A wall is bought or sold with a click, or one per frame while the pointer is dragged. More
// requests than this do not come from a mouse.
const WALL_REQUESTS_PER_TICK = 2;
const MAX_WALL_REQUEST_BURST = 2 * TICK_RATE;
// Opening the UDP channel takes an offer and a few candidates.
const MAX_SIGNALS_PER_CONNECTION = 64;
// A client this far behind gets no new snapshots until it catches up, stale state is worthless to it.
const MAX_BUFFERED_BYTES = 256 * 1024;
// A player whose connection dropped keeps its place this long, so a network blip does not end the run.
const RECONNECT_GRACE_TICKS = 15 * TICK_RATE;
// A socket that has not answered the previous ping by the next one died without closing.
const HEARTBEAT_INTERVAL_TICKS = 5 * TICK_RATE;
// An enemy needs more than half a second to cross a cell of the enemy map.
const ENEMY_MAP_EVERY_TICKS = TICK_RATE / 4;
// Those in the lobby get no snapshots, and a client takes a few seconds of silence for a lost connection.
const LOBBY_EVERY_TICKS = TICK_RATE;
const CLOSE_GOING_AWAY = 1001;
const CLOSE_UNSUPPORTED_DATA = 1003;
const CLOSE_POLICY_VIOLATION = 1008;

const newInputAllowance = () => new Allowance(MAX_INPUT_MESSAGE_BURST, INPUT_MESSAGES_PER_TICK);
const newWallRequestAllowance = () => new Allowance(MAX_WALL_REQUEST_BURST, WALL_REQUESTS_PER_TICK);

const INTEREST_HALF_WIDTH = VIEW_WIDTH / 2 + INTEREST_MARGIN;
const INTEREST_HALF_HEIGHT = VIEW_HEIGHT / 2 + INTEREST_MARGIN;

/** Returns true, or the code to close the socket with. */
type Receiver = (client: Client, message: Uint8Array) => true | number;

interface Client {
  slot: number;
  session: string;
  name: string;
  hat: number;
  /** Waiting in the lobby and ready for the next game. */
  ready: boolean;
  playing: boolean;
  socket: WebSocket | undefined;
  answeredPing: boolean;
  ticksWithoutSocket: number;
  inputs: PlayerInput[];
  wallRequests: WallRequest[];
  inputAllowance: Allowance;
  wallRequestAllowance: Allowance;
  inputCredit: number;
  lastReceivedSeq: number;
  ackSeq: number;
  enemyHistory: EnemyHistory;
  ackedSnapshotTick: number;
  datagrams: DatagramChannel | undefined;
  signalCount: number;
}

export class Room {
  private readonly events = new EventWriter();
  private world = new World(this.events);
  private gameRecorded = false;
  private readonly snapshot = new SnapshotWriter();
  private readonly clients: (Client | undefined)[] = new Array(MAX_PLAYERS).fill(undefined);
  private clientCount = 0;

  private readonly receivers: Record<ClientMessage, Receiver> = {
    [ClientMessage.Input]: (client, message) => this.receiveInputs(client, message),
    [ClientMessage.BuyWall]: (client, message) => this.receiveWallRequest(client, message),
    [ClientMessage.SellWall]: (client, message) => this.receiveWallRequest(client, message),
    [ClientMessage.Ready]: client => this.receiveReady(client),
  };

  constructor(
    readonly code: string,
    private readonly scoreboard = new Scoreboard()
  ) {}

  get isFull() {
    return this.clientCount === MAX_PLAYERS;
  }

  get isEmpty() {
    return this.clientCount === 0;
  }

  private get gameRunning() {
    return this.clients.some(client => client?.playing);
  }

  /**
   * A socket that presents the session of a player in this room takes that player over, which is
   * how a client comes back after losing its connection. Any other socket gets a new player, or
   * is turned away when the room is full. A player without a usable name is called by its number.
   * A new player waits in the lobby until the game in progress is over and everyone is ready.
   */
  join(socket: WebSocket, session?: string, name?: string) {
    const returning = session && this.clients.find(client => client?.session === session);
    if (returning) {
      returning.socket?.terminate();
      this.attach(returning, socket);
      this.lobbyChanged();
      return;
    }

    const slot = this.clients.indexOf(undefined);
    if (slot === -1) {
      socket.close(CloseCode.RoomFull);
      return;
    }

    const client: Client = {
      slot,
      session: randomBytes(16).toString('hex'),
      name: normalizePlayerName(name ?? '') ?? `PLAYER ${slot + 1}`,
      hat: Math.floor(Math.random() * PLAYER_HAT_COUNT),
      ready: false,
      playing: false,
      socket: undefined,
      answeredPing: true,
      ticksWithoutSocket: 0,
      inputs: [],
      wallRequests: [],
      inputAllowance: newInputAllowance(),
      wallRequestAllowance: newWallRequestAllowance(),
      inputCredit: 0,
      lastReceivedSeq: 0,
      ackSeq: 0,
      enemyHistory: new EnemyHistory(),
      ackedSnapshotTick: 0,
      datagrams: undefined,
      signalCount: 0,
    };
    this.clients[slot] = client;
    this.clientCount++;
    this.attach(client, socket);
    this.lobbyChanged();
  }

  tick() {
    for (const client of this.clients) {
      if (!client) continue;

      if (!client.socket && ++client.ticksWithoutSocket > RECONNECT_GRACE_TICKS) {
        this.remove(client);
      } else {
        client.inputAllowance.refill();
        client.wallRequestAllowance.refill();
        this.applyInputs(client);
      }
    }

    if (this.gameRunning) {
      this.world.step();
      if (this.world.gameOver && !this.gameRecorded) this.recordGame();
      if (this.world.finished) this.endGame();
    } else {
      this.world.tick++;
    }

    if (this.world.tick % HEARTBEAT_INTERVAL_TICKS === 0) this.checkHeartbeats();

    if (this.world.tick % SNAPSHOT_EVERY_TICKS === 0) {
      this.sendWallChanges();
      for (const client of this.clients) {
        if (client) this.sendSnapshot(client);
      }
      this.events.clear();
      this.sendPickupsIfChanged();
      this.sendOrbChanges();
    }

    if (this.world.tick % ENEMY_MAP_EVERY_TICKS === 0) this.sendEnemyMap();
    if (this.world.tick % LOBBY_EVERY_TICKS === 0) this.sendLobby(true);
  }

  /** Each connection starts from scratch: the client numbers its inputs and builds its enemy list anew. */
  private attach(client: Client, socket: WebSocket) {
    this.closeDatagrams(client);
    client.socket = socket;
    client.answeredPing = true;
    client.ticksWithoutSocket = 0;
    client.inputs.length = 0;
    client.wallRequests.length = 0;
    client.inputAllowance = newInputAllowance();
    client.wallRequestAllowance = newWallRequestAllowance();
    client.inputCredit = 0;
    client.lastReceivedSeq = 0;
    client.ackSeq = 0;
    client.enemyHistory = new EnemyHistory();
    client.ackedSnapshotTick = 0;
    client.signalCount = 0;

    socket.on('message', (data, isBinary) => {
      if (client.socket !== socket) return;

      const message = data as Buffer;
      const receive: Receiver | undefined = this.receivers[message[0] as ClientMessage];
      const accepted = !isBinary
        ? this.receiveSignal(client, socket, message.toString())
        : (receive?.(client, message) ?? CLOSE_UNSUPPORTED_DATA);
      if (accepted !== true) socket.close(accepted);
    });
    socket.on('pong', () => {
      client.answeredPing = true;
    });
    socket.on('error', () => socket.terminate());
    socket.on('close', code => {
      if (client.socket !== socket) return;

      client.socket = undefined;
      this.closeDatagrams(client);
      // A browser closes with this code when the page is closed or reloaded: the player left on
      // purpose and will not be back for this session.
      if (code === CLOSE_GOING_AWAY) this.remove(client);
    });

    socket.send(encodeWelcome({ slot: client.slot, session: client.session, room: this.code }));
    if (client.playing) this.sendWorld(socket);
  }

  /** What a client is told in full instead of as changes: the pickups, the walls and the orbs. */
  private sendWorld(socket: WebSocket) {
    socket.send(encodePickups(this.world.pickups));
    socket.send(encodeWalls(this.world.buildings.health));
    socket.send(encodeOrbs(this.world.orbs));
  }

  /** Goes out before the snapshot that shows everyone dead, so the clients find it when they ask. */
  private recordGame() {
    this.gameRecorded = true;
    this.scoreboard.record({
      names: this.clients.flatMap(client => (client?.playing ? [client.name] : [])),
      wave: this.world.waves.wave,
    });
  }

  /**
   * Everyone who played goes back to the lobby, and the next game starts in a new world. The
   * ticks go on counting, since snapshots and the clients' clocks go by them.
   */
  private endGame() {
    const { tick } = this.world;
    this.world = new World(this.events);
    this.world.tick = tick;
    this.gameRecorded = false;
    for (const client of this.clients) {
      if (client) client.playing = false;
    }
    this.lobbyChanged();
  }

  /** Once nobody is playing and everyone in the room is ready, they all start a game together. */
  private startGameIfAllReady() {
    if (this.gameRunning || this.isEmpty || this.clients.some(client => client && !client.ready)) {
      return;
    }

    for (const client of this.clients) {
      if (!client) continue;
      client.ready = false;
      client.playing = true;
      this.world.players.add(client.slot, client.hat);
      if (client.socket?.readyState === WebSocket.OPEN) this.sendWorld(client.socket);
    }
  }

  private lobbyChanged() {
    this.startGameIfAllReady();
    this.sendLobby(false);
  }

  private sendLobby(onlyWaiting: boolean) {
    const message = encodeLobby(
      this.clients.flatMap(client =>
        client
          ? [
              {
                slot: client.slot,
                hat: client.hat,
                name: client.name,
                state: client.playing
                  ? LobbyState.Playing
                  : client.ready
                    ? LobbyState.Ready
                    : LobbyState.Waiting,
              },
            ]
          : []
      )
    );
    for (const client of this.clients) {
      const socket = client?.socket;
      if (socket?.readyState !== WebSocket.OPEN || (onlyWaiting && client!.playing)) continue;
      socket.send(message);
    }
  }

  private receiveReady(client: Client): true {
    if (!client.ready && !client.playing) {
      client.ready = true;
      this.lobbyChanged();
    }
    return true;
  }

  /**
   * Like the other receivers: returns true, or the code to close the socket with. Messages
   * repeat inputs and may arrive late or twice, so only inputs newer than the last one count.
   */
  private receiveInputs(client: Client, message: Uint8Array): true | number {
    const decoded = decodeInputs(message);
    if (!decoded) return CLOSE_UNSUPPORTED_DATA;
    if (!client.inputAllowance.take()) return CLOSE_POLICY_VIOLATION;

    client.ackedSnapshotTick = Math.max(client.ackedSnapshotTick, decoded.ackTick);
    for (const input of decoded.inputs) {
      if (input.seq <= client.lastReceivedSeq) continue;
      client.lastReceivedSeq = input.seq;
      client.inputs.push(input);
    }
    return true;
  }

  /**
   * Text messages negotiate the client's UDP channel. Until it opens, and whenever it fails,
   * everything travels over the WebSocket instead.
   */
  private receiveSignal(client: Client, socket: WebSocket, text: string): true | number {
    const signal = parseSignal(text);
    if (!signal) return CLOSE_UNSUPPORTED_DATA;
    if (++client.signalCount > MAX_SIGNALS_PER_CONNECTION) return CLOSE_POLICY_VIOLATION;

    if ('close' in signal) {
      this.closeDatagrams(client);
      return true;
    }

    if (!client.datagrams) {
      const datagrams = new DatagramChannel(answer => {
        if (client.datagrams === datagrams && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify(answer));
        }
      });
      datagrams.onMessage = message => {
        if (client.datagrams !== datagrams) return;

        const accepted = this.receiveInputs(client, message);
        if (accepted !== true) socket.close(accepted);
      };
      client.datagrams = datagrams;
    }
    client.datagrams.signal(signal);
    return true;
  }

  private closeDatagrams(client: Client) {
    client.datagrams?.close();
    client.datagrams = undefined;
  }

  private receiveWallRequest(client: Client, message: Uint8Array): true | number {
    const request = decodeWallRequest(message);
    if (!request) return CLOSE_UNSUPPORTED_DATA;
    if (!client.wallRequestAllowance.take()) return CLOSE_POLICY_VIOLATION;

    client.wallRequests.push(request);
    return true;
  }

  private remove(client: Client) {
    if (this.clients[client.slot] !== client) return;

    this.clients[client.slot] = undefined;
    this.clientCount--;
    this.closeDatagrams(client);
    this.world.players.remove(client.slot);
    if (client.playing && !this.gameRunning) this.endGame();
    else this.lobbyChanged();
  }

  private checkHeartbeats() {
    for (const client of this.clients) {
      const socket = client?.socket;
      if (!client || socket?.readyState !== WebSocket.OPEN) continue;

      if (client.answeredPing) {
        client.answeredPing = false;
        socket.ping();
      } else {
        socket.terminate();
      }
    }
  }

  /**
   * Player movement advances only when an input is applied, one tick per input. Capping how many
   * inputs a client may spend keeps a modified client from moving faster than real time.
   */
  private applyInputs(client: Client) {
    const { inputs } = client;

    while (inputs.length > MAX_QUEUED_INPUTS) {
      client.ackSeq = inputs.shift()!.seq;
    }

    client.inputCredit = Math.min(client.inputCredit + 1, MAX_INPUT_CREDIT);
    while (client.inputCredit > 0 && inputs.length > 0) {
      const input = inputs.shift()!;
      this.world.applyInput(client.slot, input);
      client.ackSeq = input.seq;
      client.inputCredit--;
    }

    for (const { cell, sell } of client.wallRequests) {
      if (sell) this.world.sellWall(client.slot, cell);
      else this.world.buyWall(client.slot, cell);
    }
    client.wallRequests.length = 0;
  }

  private sendSnapshot(client: Client) {
    const { socket } = client;
    const { world } = this;
    const player = world.players.slots[client.slot];
    if (!player || socket?.readyState !== WebSocket.OPEN) return;

    this.snapshot.begin(
      world.tick,
      client.ackSeq,
      player,
      world.waves.wave,
      world.waves.enemiesRemaining,
      world.waves.ticksUntilNextWave,
      world.players.slots
    );

    const centerX = cameraCenter(player.x, VIEW_WIDTH, MAP_WIDTH);
    const centerY = cameraCenter(player.y, VIEW_HEIGHT, MAP_HEIGHT);
    const { enemies } = world;
    for (let i = 0; i < enemies.count; i++) {
      if (
        Math.abs(enemies.x[i] - centerX) <= INTEREST_HALF_WIDTH &&
        Math.abs(enemies.y[i] - centerY) <= INTEREST_HALF_HEIGHT
      ) {
        this.snapshot.addEnemy(
          enemies.id[i],
          enemies.x[i],
          enemies.y[i],
          enemies.health[i] / enemies.maxHealth[i],
          enemies.kind[i] as EnemyKind
        );
      }
    }

    this.sendUnreliable(
      client,
      this.snapshot.finish(client.enemyHistory, client.ackedSnapshotTick, this.events)
    );
  }

  /** Snapshots hold only the enemies near each client, this is what shows the rest of the map. */
  private sendEnemyMap() {
    const { enemies } = this.world;
    const message = encodeEnemyMap(enemies.x, enemies.y, enemies.count);

    for (const client of this.clients) {
      if (client?.playing) this.sendUnreliable(client, message);
    }
  }

  /**
   * For what the next message of its kind replaces anyway: it goes over UDP when the client has
   * that channel open, and a client too far behind to take it does not get it at all.
   */
  private sendUnreliable(client: Client, message: Uint8Array<ArrayBuffer>) {
    const { socket, datagrams } = client;
    if (socket?.readyState !== WebSocket.OPEN) return;

    if (datagrams?.isOpen) datagrams.send(message);
    else if (socket.bufferedAmount <= MAX_BUFFERED_BYTES) socket.send(message);
  }

  /**
   * Goes out before the snapshots, so that a client replays its inputs against the walls the
   * server moved it against, unless a snapshot overtakes it over UDP. Never skipped and always
   * over the WebSocket: a client that missed a change would keep walking through a wall, or
   * into one that is gone.
   */
  private sendWallChanges() {
    const { buildings } = this.world;
    if (buildings.changedCount === 0) return;

    const message = encodeWallChanges(
      buildings.health,
      buildings.changedCells,
      buildings.changedCount
    );
    buildings.forgetChanges();
    this.sendToPlaying(message);
  }

  /** Never skipped and always over the WebSocket: a client that missed a change would keep showing an orb that is gone, or miss one. */
  private sendOrbChanges() {
    const { orbs } = this.world;
    if (orbs.added.count === 0 && orbs.removedCount === 0 && !orbs.changesOverflowed) return;

    const message = orbs.changesOverflowed
      ? encodeOrbs(orbs)
      : encodeOrbChanges(orbs.added, orbs.removedIds, orbs.removedCount);
    orbs.forgetChanges();
    this.sendToPlaying(message);
  }

  /** Unlike the other messages this one is never skipped: a client that missed it would keep showing pickups that are gone. */
  private sendPickupsIfChanged() {
    const { pickups } = this.world;
    if (!pickups.changed) return;
    pickups.changed = false;

    const message = encodePickups(pickups);
    this.sendToPlaying(message);
  }

  /** Over the WebSocket, to everyone in the game. */
  private sendToPlaying(message: Uint8Array<ArrayBuffer>) {
    for (const client of this.clients) {
      const socket = client?.socket;
      if (client?.playing && socket?.readyState === WebSocket.OPEN) socket.send(message);
    }
  }
}

import { MAX_ENEMIES, MAX_PLAYERS, clamp } from '../constants';
import type { EnemyKind } from '../enemies';
import type { PlayerState } from '../player';
import { POWERUP_TYPES, createPowerupLevels } from '../powerups';
import { ByteReader, ByteWriter, decodePosition, encodePosition, unzigzag, zigzag } from './bytes';
import { EVENT_BUFFER_BYTES, decodeEvents, type EventWriter, type GameEvent } from './events';
import { ServerMessage } from './messages';

/** Money travels as 16 bits, a player cannot hold more than this. */
export const MAX_MONEY = 0xffff;

const HEALTH_BYTE_MAX = 255;
const SNAPSHOT_HEADER_BYTES = 39 + POWERUP_TYPES;
const SNAPSHOT_BASELINE_OFFSET = 5;
// How many snapshots back a client's acknowledgement may point: 1.6 seconds of them.
const SNAPSHOT_HISTORY = 32;
const PLAYER_RECORD_BYTES = 10;
const ENEMY_RECORD_BYTES = 8;
// A changed enemy never takes more bytes than a new one, and a snapshot holds at most
// MAX_ENEMIES of each.
const SNAPSHOT_MAX_BYTES =
  SNAPSHOT_HEADER_BYTES +
  MAX_PLAYERS * PLAYER_RECORD_BYTES +
  2 * MAX_ENEMIES * ENEMY_RECORD_BYTES +
  EVENT_BUFFER_BYTES;

const FLAG_ALIVE = 1;
const FLAG_SHIELDED = 2;
// The hat takes the bits above the flags.
const HAT_SHIFT = 2;
const ENEMY_REMOVED = 1;
const ENEMY_HEALTH_CHANGED = 1;
const MAX_ENEMY_IDS = 0x10000;

export interface PlayerRecord {
  slot: number;
  alive: boolean;
  /** Nothing can hurt a player for a moment after it appears. */
  shielded: boolean;
  x: number;
  y: number;
  health: number;
  aim: number;
  hat: number;
}

export interface SnapshotPlayer extends PlayerState {
  slot: number;
  health: number;
  aim: number;
  shieldTicks: number;
  hat: number;
}

/** What only the receiving player is told about itself, on top of what stepPlayer needs. */
export interface SnapshotSelf extends PlayerState {
  money: number;
  /** All the experience collected so far, the level follows from it. */
  xp: number;
  /** Ticks until a dead player comes back. */
  respawnTicks: number;
}

/** The enemies of one snapshot as they travelled, in the order both ends keep them. */
export class EnemyState {
  tick = 0;
  count = 0;
  readonly ids = new Uint16Array(MAX_ENEMIES);
  readonly x = new Uint16Array(MAX_ENEMIES);
  readonly y = new Uint16Array(MAX_ENEMIES);
  readonly health = new Uint8Array(MAX_ENEMIES);
  readonly kind = new Uint8Array(MAX_ENEMIES);
}

/**
 * The enemy states of the last few snapshots of one connection, kept by both ends. Snapshots may
 * get lost, so each one is written as changes against a snapshot the client has acknowledged
 * instead of against the previous one, and both ends look that one up here.
 */
export class EnemyHistory {
  /** Tick of the newest snapshot stored, which is what a client acknowledges. */
  latestTick = 0;
  private readonly states = Array.from({ length: SNAPSHOT_HISTORY }, () => new EnemyState());
  private newest = 0;

  /** The state that the next `store` overwrites, so it cannot serve as a baseline for it. */
  get oldest(): EnemyState {
    return this.states[(this.newest + 1) % SNAPSHOT_HISTORY];
  }

  find(tick: number): EnemyState | undefined {
    if (tick === 0) return undefined;
    return this.states.find(state => state.tick === tick);
  }

  /** Hands out the oldest state to be filled with the snapshot of `tick`. */
  store(tick: number): EnemyState {
    this.newest = (this.newest + 1) % SNAPSHOT_HISTORY;
    const state = this.states[this.newest];
    state.tick = tick;
    this.latestTick = tick;
    return state;
  }
}

/**
 * Enemies are written as changes against a snapshot the client is known to hold: one or two
 * bytes per axis for an enemy that moved, one byte for one that left, a full record only for a
 * new one.
 */
export class SnapshotWriter {
  private readonly writer = new ByteWriter(SNAPSHOT_MAX_BYTES);
  private tick = 0;

  private visibleCount = 0;
  private readonly visibleIds = new Uint16Array(MAX_ENEMIES);
  private readonly visibleX = new Uint16Array(MAX_ENEMIES);
  private readonly visibleY = new Uint16Array(MAX_ENEMIES);
  private readonly visibleHealth = new Uint8Array(MAX_ENEMIES);
  private readonly visibleKind = new Uint8Array(MAX_ENEMIES);
  // Position in the visible arrays plus one, zero for an enemy that is not visible.
  private readonly visiblePlaceOfId = new Uint16Array(MAX_ENEMY_IDS);

  begin(
    tick: number,
    ackSeq: number,
    self: SnapshotSelf,
    wave: number,
    enemiesRemaining: number,
    ticksUntilNextWave: number,
    players: readonly (SnapshotPlayer | undefined)[]
  ) {
    const { writer } = this;
    this.tick = tick;
    writer.offset = 0;
    writer.u8(ServerMessage.Snapshot);
    writer.u32(tick);
    writer.u16(0);
    writer.u32(ackSeq);
    writer.f32(self.x);
    writer.f32(self.y);
    writer.u8(self.fireCooldown);
    writer.u16(self.shotSequence);
    for (let type = 0; type < POWERUP_TYPES; type++) writer.u8(self.powerups[type]);
    writer.u16(self.money);
    writer.u32(self.xp);
    writer.u16(self.respawnTicks);
    writer.u16(wave);
    writer.u16(enemiesRemaining);
    writer.u16(ticksUntilNextWave);

    const playerCountOffset = writer.offset;
    writer.u8(0);
    let playerCount = 0;
    for (const player of players) {
      if (!player) continue;
      writer.u8(player.slot);
      writer.u8(
        (player.alive ? FLAG_ALIVE : 0) |
          (player.shieldTicks > 0 ? FLAG_SHIELDED : 0) |
          (player.hat << HAT_SHIFT)
      );
      writer.u16(encodePosition(player.x));
      writer.u16(encodePosition(player.y));
      writer.u16(Math.max(0, Math.ceil(player.health)));
      writer.i16(player.aim);
      playerCount++;
    }
    writer.bytes[playerCountOffset] = playerCount;

    this.visibleCount = 0;
  }

  /** `healthFraction` is the enemy's health as a part of what it started with, from 0 to 1. */
  addEnemy(id: number, x: number, y: number, healthFraction: number, kind: EnemyKind) {
    const place = this.visibleCount++;
    this.visibleIds[place] = id;
    this.visibleX[place] = encodePosition(x);
    this.visibleY[place] = encodePosition(y);
    this.visibleHealth[place] = clamp(
      Math.ceil(healthFraction * HEALTH_BYTE_MAX),
      0,
      HEALTH_BYTE_MAX
    );
    this.visibleKind[place] = kind;
    this.visiblePlaceOfId[id] = place + 1;
  }

  /**
   * Writes how the added enemies differ from the snapshot of `ackedTick`, or all of them when
   * `history` no longer holds that one, and stores them in `history` as this tick's state. Returns
   * a copy, so the caller may send it and keep reusing this writer.
   */
  finish(history: EnemyHistory, ackedTick: number, events: EventWriter): Uint8Array<ArrayBuffer> {
    const { writer, visiblePlaceOfId, visibleIds, visibleX, visibleY, visibleHealth, visibleKind } =
      this;

    const acked = history.find(ackedTick);
    const baselineAge = acked ? this.tick - acked.tick : 0;
    const baseline = acked !== history.oldest && baselineAge <= 0xffff ? acked : undefined;
    const state = history.store(this.tick);
    writer.setU16(SNAPSHOT_BASELINE_OFFSET, baseline ? baselineAge : 0);

    let kept = 0;
    for (let i = 0; i < (baseline?.count ?? 0); i++) {
      const id = baseline!.ids[i];
      const place = visiblePlaceOfId[id] - 1;
      if (place < 0) {
        writer.varint(ENEMY_REMOVED);
        continue;
      }
      visiblePlaceOfId[id] = 0;

      const health = visibleHealth[place];
      const healthChanged = health !== baseline!.health[i];
      writer.varint(zigzag(visibleX[place] - baseline!.x[i]) << 1);
      writer.varint(
        (zigzag(visibleY[place] - baseline!.y[i]) << 1) | (healthChanged ? ENEMY_HEALTH_CHANGED : 0)
      );
      if (healthChanged) writer.u8(health);

      state.ids[kept] = id;
      state.x[kept] = visibleX[place];
      state.y[kept] = visibleY[place];
      state.health[kept] = health;
      state.kind[kept] = visibleKind[place];
      kept++;
    }

    writer.u16(this.visibleCount - kept);
    for (let place = 0; place < this.visibleCount; place++) {
      const id = visibleIds[place];
      if (visiblePlaceOfId[id] === 0) continue;
      visiblePlaceOfId[id] = 0;

      writer.u16(id);
      writer.u16(visibleX[place]);
      writer.u16(visibleY[place]);
      writer.u8(visibleHealth[place]);
      writer.u8(visibleKind[place]);

      state.ids[kept] = id;
      state.x[kept] = visibleX[place];
      state.y[kept] = visibleY[place];
      state.health[kept] = visibleHealth[place];
      state.kind[kept] = visibleKind[place];
      kept++;
    }
    state.count = kept;

    writer.append(events.bytes);
    return writer.bytes.slice(0, writer.offset);
  }
}

export interface Snapshot {
  tick: number;
  ackSeq: number;
  selfX: number;
  selfY: number;
  selfFireCooldown: number;
  selfShotSequence: number;
  selfPowerups: Uint8Array;
  selfMoney: number;
  selfXp: number;
  selfRespawnTicks: number;
  wave: number;
  enemiesRemaining: number;
  ticksUntilNextWave: number;
  playerCount: number;
  players: PlayerRecord[];
  enemyCount: number;
  enemyIds: Uint16Array;
  enemyX: Float32Array;
  enemyY: Float32Array;
  enemyHealth: Float32Array;
  enemyKind: Uint8Array;
  events: GameEvent[];
}

export function createSnapshot(): Snapshot {
  return {
    tick: 0,
    ackSeq: 0,
    selfX: 0,
    selfY: 0,
    selfFireCooldown: 0,
    selfShotSequence: 0,
    selfPowerups: createPowerupLevels(),
    selfMoney: 0,
    selfXp: 0,
    selfRespawnTicks: 0,
    wave: 0,
    enemiesRemaining: 0,
    ticksUntilNextWave: 0,
    playerCount: 0,
    players: Array.from({ length: MAX_PLAYERS }, () => ({
      slot: 0,
      alive: false,
      shielded: false,
      x: 0,
      y: 0,
      health: 0,
      aim: 0,
      hat: 0,
    })),
    enemyCount: 0,
    enemyIds: new Uint16Array(MAX_ENEMIES),
    enemyX: new Float32Array(MAX_ENEMIES),
    enemyY: new Float32Array(MAX_ENEMIES),
    enemyHealth: new Float32Array(MAX_ENEMIES),
    enemyKind: new Uint8Array(MAX_ENEMIES),
    events: [],
  };
}

/**
 * Decodes into a reusable snapshot, so that 20 of them a second allocate almost nothing, and
 * stores its enemies in `history`, which must be the one every earlier snapshot of the connection
 * went through. Returns false, leaving both untouched, for a snapshot that is not newer than the
 * last one or that builds on one this client never received.
 */
export function decodeSnapshot(
  data: ArrayBuffer,
  snapshot: Snapshot,
  history: EnemyHistory
): boolean {
  const reader = new ByteReader(data);
  reader.u8();
  const tick = reader.u32();
  const baselineAge = reader.u16();
  const baseline = history.find(tick - baselineAge);
  if (tick <= history.latestTick) return false;
  if (baselineAge > 0 && (!baseline || baseline === history.oldest)) return false;

  snapshot.tick = tick;
  snapshot.ackSeq = reader.u32();
  snapshot.selfX = reader.f32();
  snapshot.selfY = reader.f32();
  snapshot.selfFireCooldown = reader.u8();
  snapshot.selfShotSequence = reader.u16();
  for (let type = 0; type < POWERUP_TYPES; type++) snapshot.selfPowerups[type] = reader.u8();
  snapshot.selfMoney = reader.u16();
  snapshot.selfXp = reader.u32();
  snapshot.selfRespawnTicks = reader.u16();
  snapshot.wave = reader.u16();
  snapshot.enemiesRemaining = reader.u16();
  snapshot.ticksUntilNextWave = reader.u16();

  snapshot.playerCount = Math.min(reader.u8(), MAX_PLAYERS);
  for (let i = 0; i < snapshot.playerCount; i++) {
    const player = snapshot.players[i];
    player.slot = reader.u8();
    const flags = reader.u8();
    player.alive = (flags & FLAG_ALIVE) !== 0;
    player.shielded = (flags & FLAG_SHIELDED) !== 0;
    player.hat = flags >> HAT_SHIFT;
    player.x = decodePosition(reader.u16());
    player.y = decodePosition(reader.u16());
    player.health = reader.u16();
    player.aim = reader.i16();
  }

  const state = history.store(tick);
  let kept = 0;
  for (let i = 0; i < (baselineAge > 0 ? baseline!.count : 0); i++) {
    const changeX = reader.varint();
    if (changeX & ENEMY_REMOVED) continue;
    const changeY = reader.varint();

    state.ids[kept] = baseline!.ids[i];
    state.x[kept] = baseline!.x[i] + unzigzag(changeX >>> 1);
    state.y[kept] = baseline!.y[i] + unzigzag(changeY >>> 1);
    state.health[kept] = changeY & ENEMY_HEALTH_CHANGED ? reader.u8() : baseline!.health[i];
    state.kind[kept] = baseline!.kind[i];
    kept++;
  }

  const addedCount = Math.min(reader.u16(), MAX_ENEMIES - kept);
  for (let i = 0; i < addedCount; i++) {
    state.ids[kept] = reader.u16();
    state.x[kept] = reader.u16();
    state.y[kept] = reader.u16();
    state.health[kept] = reader.u8();
    state.kind[kept] = reader.u8();
    kept++;
  }
  state.count = kept;

  snapshot.enemyCount = kept;
  for (let i = 0; i < kept; i++) {
    snapshot.enemyIds[i] = state.ids[i];
    snapshot.enemyX[i] = decodePosition(state.x[i]);
    snapshot.enemyY[i] = decodePosition(state.y[i]);
    snapshot.enemyHealth[i] = state.health[i] / HEALTH_BYTE_MAX;
    snapshot.enemyKind[i] = state.kind[i];
  }

  decodeEvents(reader, tick, snapshot.events);
  return true;
}

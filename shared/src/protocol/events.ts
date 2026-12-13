import { ByteWriter, decodePosition, encodePosition, type ByteReader } from './bytes';

export const EventType = { BulletSpawned: 1, EnemyHit: 2, PlayerHit: 3 } as const;

export const EVENT_BUFFER_BYTES = 8192;

export type GameEvent =
  | {
      type: typeof EventType.BulletSpawned;
      bulletId: number;
      x: number;
      y: number;
      aim: number;
      ageTicks: number;
      blastLevel: number;
    }
  | {
      type: typeof EventType.EnemyHit;
      enemyId: number;
      bulletId: number;
      damage: number;
      killed: boolean;
    }
  | { type: typeof EventType.PlayerHit; slot: number; damage: number };

/** Events are cosmetic: when the buffer is full they are dropped, the snapshot stays authoritative. */
export class EventWriter {
  private readonly writer = new ByteWriter(EVENT_BUFFER_BYTES);

  get bytes(): Uint8Array {
    return this.writer.bytes.subarray(0, this.writer.offset);
  }

  clear() {
    this.writer.offset = 0;
  }

  bulletSpawned(
    bulletId: number,
    x: number,
    y: number,
    aim: number,
    tick: number,
    blastLevel: number
  ) {
    if (this.writer.remaining < 11) return;
    this.writer.u8(EventType.BulletSpawned);
    this.writer.u16(bulletId);
    this.writer.u16(encodePosition(x));
    this.writer.u16(encodePosition(y));
    this.writer.i16(aim);
    this.writer.u8(tick & 0xff);
    this.writer.u8(blastLevel);
  }

  enemyHit(enemyId: number, bulletId: number, damage: number, killed: boolean) {
    if (this.writer.remaining < 8) return;
    this.writer.u8(EventType.EnemyHit);
    this.writer.u16(enemyId);
    this.writer.u16(bulletId);
    this.writer.u16(damage);
    this.writer.u8(killed ? 1 : 0);
  }

  playerHit(slot: number, damage: number) {
    if (this.writer.remaining < 4) return;
    this.writer.u8(EventType.PlayerHit);
    this.writer.u8(slot);
    this.writer.u16(damage);
  }
}

/**
 * Reads the events that make up the rest of the snapshot of `tick` into `events`, in place of
 * what the list held.
 */
export function decodeEvents(reader: ByteReader, tick: number, events: GameEvent[]) {
  events.length = 0;
  while (reader.remaining > 0) {
    const type = reader.u8();
    if (type === EventType.BulletSpawned) {
      const bulletId = reader.u16();
      const x = decodePosition(reader.u16());
      const y = decodePosition(reader.u16());
      const aim = reader.i16();
      const ageTicks = (tick - reader.u8()) & 0xff;
      events.push({ type, bulletId, x, y, aim, ageTicks, blastLevel: reader.u8() });
    } else if (type === EventType.EnemyHit) {
      const enemyId = reader.u16();
      const bulletId = reader.u16();
      const damage = reader.u16();
      events.push({ type, enemyId, bulletId, damage, killed: reader.u8() === 1 });
    } else if (type === EventType.PlayerHit) {
      events.push({ type, slot: reader.u8(), damage: reader.u16() });
    } else {
      break;
    }
  }
}

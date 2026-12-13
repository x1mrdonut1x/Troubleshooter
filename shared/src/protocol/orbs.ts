import { MAX_ORBS } from '../xp';
import { ByteReader, ByteWriter, decodePosition, encodePosition } from './bytes';
import { ServerMessage } from './messages';

const ORBS_HEADER_BYTES = 3;
const ORB_RECORD_BYTES = 7;
const REMOVED_HEADER_BYTES = 2;
const REMOVED_RECORD_BYTES = 2;

/** Experience orbs on the ground, as parallel arrays of which only the first `count` entries are in use. */
export interface OrbList {
  count: number;
  id: Uint16Array;
  x: Float32Array;
  y: Float32Array;
  /** 1 for one of the rare orbs that hold more experience. */
  rare: Uint8Array;
}

export const createOrbList = (capacity = MAX_ORBS): OrbList => ({
  count: 0,
  id: new Uint16Array(capacity),
  x: new Float32Array(capacity),
  y: new Float32Array(capacity),
  rare: new Uint8Array(capacity),
});

function writeOrbRecords(writer: ByteWriter, orbs: OrbList) {
  writer.u16(orbs.count);
  for (let i = 0; i < orbs.count; i++) {
    writer.u16(orbs.id[i]);
    writer.u16(encodePosition(orbs.x[i]));
    writer.u16(encodePosition(orbs.y[i]));
    writer.u8(orbs.rare[i]);
  }
}

/** Every orb there is. A client that receives this forgets the orbs it knew before. */
export function encodeOrbs(orbs: OrbList): Uint8Array<ArrayBuffer> {
  const writer = new ByteWriter(ORBS_HEADER_BYTES + orbs.count * ORB_RECORD_BYTES);
  writer.u8(ServerMessage.Orbs);
  writeOrbRecords(writer, orbs);
  return writer.bytes;
}

/**
 * Orbs are many, so after the first full set only the ones dropped and the ones picked up since
 * the last message travel. An orb may be in both, then it came and went in between.
 */
export function encodeOrbChanges(
  added: OrbList,
  removedIds: ArrayLike<number>,
  removedCount: number
): Uint8Array<ArrayBuffer> {
  const writer = new ByteWriter(
    ORBS_HEADER_BYTES +
      added.count * ORB_RECORD_BYTES +
      REMOVED_HEADER_BYTES +
      removedCount * REMOVED_RECORD_BYTES
  );
  writer.u8(ServerMessage.OrbChanges);
  writeOrbRecords(writer, added);
  writer.u16(removedCount);
  for (let i = 0; i < removedCount; i++) writer.u16(removedIds[i]);
  return writer.bytes;
}

/** Reads either orb message: first the orbs in it, then, for changes, the ids of the orbs that are gone. */
export function decodeOrbs(
  data: ArrayBuffer,
  onAdded: (id: number, x: number, y: number, rare: boolean) => void,
  onRemoved: (id: number) => void
) {
  const reader = new ByteReader(data);
  reader.u8();
  const addedCount = reader.u16();
  for (let i = 0; i < addedCount && reader.remaining >= ORB_RECORD_BYTES; i++) {
    const id = reader.u16();
    const x = decodePosition(reader.u16());
    const y = decodePosition(reader.u16());
    onAdded(id, x, y, reader.u8() === 1);
  }
  if (reader.remaining < REMOVED_HEADER_BYTES) return;
  const removedCount = reader.u16();
  for (let i = 0; i < removedCount && reader.remaining >= REMOVED_RECORD_BYTES; i++) {
    onRemoved(reader.u16());
  }
}

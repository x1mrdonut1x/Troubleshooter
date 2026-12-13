import { MAX_PICKUPS } from '../constants';
import { ByteReader, ByteWriter, decodePosition, encodePosition } from './bytes';
import { ServerMessage } from './messages';

const PICKUPS_HEADER_BYTES = 2;
const PICKUP_RECORD_BYTES = 5;

/** The powerups lying on the ground, as parallel arrays of which only the first `count` entries are in use. */
export interface PickupList {
  count: number;
  type: Uint8Array;
  x: Float32Array;
  y: Float32Array;
}

export const createPickupList = (): PickupList => ({
  count: 0,
  type: new Uint8Array(MAX_PICKUPS),
  x: new Float32Array(MAX_PICKUPS),
  y: new Float32Array(MAX_PICKUPS),
});

/** There are few pickups and they do not move, so every change sends all of them to everyone. */
export function encodePickups(pickups: PickupList): Uint8Array<ArrayBuffer> {
  const writer = new ByteWriter(PICKUPS_HEADER_BYTES + pickups.count * PICKUP_RECORD_BYTES);
  writer.u8(ServerMessage.Pickups);
  writer.u8(pickups.count);
  for (let i = 0; i < pickups.count; i++) {
    writer.u8(pickups.type[i]);
    writer.u16(encodePosition(pickups.x[i]));
    writer.u16(encodePosition(pickups.y[i]));
  }
  return writer.bytes;
}

export function decodePickups(data: ArrayBuffer, pickups: PickupList) {
  const reader = new ByteReader(data);
  reader.u8();
  pickups.count = Math.min(reader.u8(), MAX_PICKUPS);
  for (let i = 0; i < pickups.count; i++) {
    pickups.type[i] = reader.u8();
    pickups.x[i] = decodePosition(reader.u16());
    pickups.y[i] = decodePosition(reader.u16());
  }
}

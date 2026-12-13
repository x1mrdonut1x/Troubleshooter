import { BUTTON_MASK, type PlayerInput } from '../player';
import { ByteReader, ByteWriter } from './bytes';
import { ClientMessage } from './messages';

const INPUT_HEADER_BYTES = 10;
const INPUT_RECORD_BYTES = 3;
/** Each input message repeats the most recent inputs, so one survives losing the messages before it. */
export const MAX_INPUTS_PER_MESSAGE = 6;

export interface InputMessage {
  /** Tick of the newest snapshot the client has, which the server may build the next one on. */
  ackTick: number;
  /** Consecutive inputs, oldest first. */
  inputs: PlayerInput[];
}

/** Sends the newest of `inputs`, which must be consecutive and oldest first. */
export function encodeInputs(
  ackTick: number,
  inputs: readonly PlayerInput[]
): Uint8Array<ArrayBuffer> {
  const first = Math.max(0, inputs.length - MAX_INPUTS_PER_MESSAGE);
  const count = inputs.length - first;
  const writer = new ByteWriter(INPUT_HEADER_BYTES + count * INPUT_RECORD_BYTES);
  writer.u8(ClientMessage.Input);
  writer.u32(ackTick);
  writer.u32(count > 0 ? inputs[first].seq : 0);
  writer.u8(count);
  for (let i = first; i < inputs.length; i++) {
    writer.u8(inputs[i].buttons);
    writer.i16(inputs[i].aim);
  }
  return writer.bytes;
}

/** Returns undefined for anything that is not a well formed input message. */
export function decodeInputs(data: Uint8Array): InputMessage | undefined {
  if (data.byteLength < INPUT_HEADER_BYTES) return undefined;

  const reader = new ByteReader(data);
  if (reader.u8() !== ClientMessage.Input) return undefined;
  const ackTick = reader.u32();
  const firstSeq = reader.u32();
  const count = reader.u8();
  if (count > MAX_INPUTS_PER_MESSAGE) return undefined;
  if (data.byteLength !== INPUT_HEADER_BYTES + count * INPUT_RECORD_BYTES) return undefined;

  const inputs: PlayerInput[] = [];
  for (let i = 0; i < count; i++) {
    inputs.push({ seq: firstSeq + i, buttons: reader.u8() & BUTTON_MASK, aim: reader.i16() });
  }
  return { ackTick, inputs };
}

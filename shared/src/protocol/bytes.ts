import { clamp } from '../constants';

// World coordinates travel as unsigned 16 bit fixed point, which caps the map at 16384 px per axis.
const POSITION_SCALE = 4;
const MAX_ENCODED_POSITION = 0xffff;

export const zigzag = (value: number) => (value << 1) ^ (value >> 31);
export const unzigzag = (value: number) => (value >>> 1) ^ -(value & 1);

export const encodePosition = (value: number) =>
  clamp(Math.round(value * POSITION_SCALE), 0, MAX_ENCODED_POSITION);
export const decodePosition = (encoded: number) => encoded / POSITION_SCALE;

export class ByteWriter {
  readonly bytes: Uint8Array<ArrayBuffer>;
  offset = 0;
  private readonly view: DataView;

  constructor(capacity: number) {
    this.bytes = new Uint8Array(capacity);
    this.view = new DataView(this.bytes.buffer);
  }

  get remaining() {
    return this.bytes.length - this.offset;
  }

  u8(value: number) {
    this.view.setUint8(this.offset, value);
    this.offset += 1;
  }

  u16(value: number) {
    this.view.setUint16(this.offset, value, true);
    this.offset += 2;
  }

  i16(value: number) {
    this.view.setInt16(this.offset, value, true);
    this.offset += 2;
  }

  u32(value: number) {
    this.view.setUint32(this.offset, value, true);
    this.offset += 4;
  }

  f32(value: number) {
    this.view.setFloat32(this.offset, value, true);
    this.offset += 4;
  }

  /** Unsigned LEB128: 7 bits per byte, so small values take a single byte. */
  varint(value: number) {
    while (value > 0x7f) {
      this.bytes[this.offset++] = (value & 0x7f) | 0x80;
      value >>>= 7;
    }
    this.bytes[this.offset++] = value;
  }

  setU16(offset: number, value: number) {
    this.view.setUint16(offset, value, true);
  }

  append(source: Uint8Array) {
    this.bytes.set(source, this.offset);
    this.offset += source.length;
  }
}

export class ByteReader {
  offset = 0;
  private readonly view: DataView;

  constructor(data: ArrayBuffer | Uint8Array) {
    this.view =
      data instanceof Uint8Array
        ? new DataView(data.buffer, data.byteOffset, data.byteLength)
        : new DataView(data);
  }

  get remaining() {
    return this.view.byteLength - this.offset;
  }

  u8() {
    return this.view.getUint8(this.offset++);
  }

  u16() {
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  i16() {
    const value = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return value;
  }

  u32() {
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  f32() {
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }

  varint() {
    let value = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = this.view.getUint8(this.offset++);
      value |= (byte & 0x7f) << shift;
      shift += 7;
    } while (byte & 0x80);
    return value >>> 0;
  }
}

/** Bump on every change to the wire format, so that a stale client is turned away instead of misreading it. */
export const PROTOCOL_VERSION = 14;

export const ClientMessage = { Input: 1, BuyWall: 2, SellWall: 3, Ready: 4 } as const;
export type ClientMessage = (typeof ClientMessage)[keyof typeof ClientMessage];
export const ServerMessage = {
  Welcome: 1,
  Snapshot: 2,
  EnemyMap: 3,
  Pickups: 4,
  Walls: 5,
  WallChanges: 6,
  Orbs: 7,
  OrbChanges: 8,
  Lobby: 9,
} as const;
export type ServerMessage = (typeof ServerMessage)[keyof typeof ServerMessage];

/** Application close codes, from the range the WebSocket standard reserves for private use. */
export const CloseCode = { ProtocolMismatch: 4000, RoomFull: 4001, ServerFull: 4002 } as const;

export const messageTypeOf = (data: ArrayBuffer) =>
  data.byteLength > 0 ? new Uint8Array(data, 0, 1)[0] : 0;

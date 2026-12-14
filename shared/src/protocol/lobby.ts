import { ClientMessage, ServerMessage } from './messages';

export const LobbyState = { Waiting: 0, Ready: 1, Playing: 2 } as const;
export type LobbyState = (typeof LobbyState)[keyof typeof LobbyState];

export interface LobbyPlayer {
  slot: number;
  hat: number;
  state: LobbyState;
  /** Normalized, so one byte per character. */
  name: string;
}

// Slot, hat, state and the length of the name, which follows.
const LOBBY_PLAYER_HEADER_BYTES = 4;

/** Everyone in the room: those waiting for the next game and those playing the current one. */
export function encodeLobby(players: readonly LobbyPlayer[]): Uint8Array<ArrayBuffer> {
  const size = players.reduce(
    (total, { name }) => total + LOBBY_PLAYER_HEADER_BYTES + name.length,
    1
  );
  const bytes = new Uint8Array(size);
  bytes[0] = ServerMessage.Lobby;
  let offset = 1;
  for (const { slot, hat, state, name } of players) {
    bytes.set([slot, hat, state, name.length], offset);
    offset += LOBBY_PLAYER_HEADER_BYTES;
    for (let i = 0; i < name.length; i++) bytes[offset++] = name.charCodeAt(i);
  }
  return bytes;
}

export function decodeLobby(data: ArrayBuffer): LobbyPlayer[] {
  const bytes = new Uint8Array(data);
  const players: LobbyPlayer[] = [];
  let offset = 1;
  while (offset + LOBBY_PLAYER_HEADER_BYTES <= bytes.length) {
    const [slot, hat, state, nameLength] = bytes.subarray(
      offset,
      offset + LOBBY_PLAYER_HEADER_BYTES
    );
    offset += LOBBY_PLAYER_HEADER_BYTES;
    const name = String.fromCharCode(...bytes.subarray(offset, offset + nameLength));
    offset += nameLength;
    players.push({ slot, hat, state: state as LobbyState, name });
  }
  return players;
}

export const encodeReady = () => new Uint8Array([ClientMessage.Ready]);

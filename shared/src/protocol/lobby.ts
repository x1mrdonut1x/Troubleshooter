import { ClientMessage, ServerMessage } from './messages';

export const LobbyState = { Waiting: 0, Ready: 1, Playing: 2 } as const;
export type LobbyState = (typeof LobbyState)[keyof typeof LobbyState];

export interface LobbyPlayer {
  slot: number;
  hat: number;
  state: LobbyState;
}

const LOBBY_PLAYER_BYTES = 3;

/** Everyone in the room: those waiting for the next game and those playing the current one. */
export function encodeLobby(players: readonly LobbyPlayer[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(1 + players.length * LOBBY_PLAYER_BYTES);
  bytes[0] = ServerMessage.Lobby;
  players.forEach(({ slot, hat, state }, index) =>
    bytes.set([slot, hat, state], 1 + index * LOBBY_PLAYER_BYTES)
  );
  return bytes;
}

export function decodeLobby(data: ArrayBuffer): LobbyPlayer[] {
  const bytes = new Uint8Array(data, 1);
  const players: LobbyPlayer[] = [];
  for (let offset = 0; offset + LOBBY_PLAYER_BYTES <= bytes.length; offset += LOBBY_PLAYER_BYTES) {
    players.push({
      slot: bytes[offset],
      hat: bytes[offset + 1],
      state: bytes[offset + 2] as LobbyState,
    });
  }
  return players;
}

export const encodeReady = () => new Uint8Array([ClientMessage.Ready]);

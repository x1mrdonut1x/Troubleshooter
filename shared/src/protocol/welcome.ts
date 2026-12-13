import { PROTOCOL_VERSION, ServerMessage } from './messages';

export const ROOM_CODE_PATTERN = /^[A-Za-z0-9_-]{1,24}$/;
export const SESSION_TOKEN_PATTERN = /^[0-9a-f]{32}$/;

const WELCOME_HEADER_BYTES = 2;
const SESSION_TOKEN_LENGTH = 32;

export interface Welcome {
  slot: number;
  /** Presenting this token again within the server's grace period resumes the same player. */
  session: string;
  room: string;
}

export function encodeWelcome({ slot, session, room }: Welcome): Uint8Array<ArrayBuffer> {
  const text = session + room;
  const bytes = new Uint8Array(WELCOME_HEADER_BYTES + text.length);
  bytes[0] = ServerMessage.Welcome;
  bytes[1] = slot;
  for (let i = 0; i < text.length; i++) bytes[WELCOME_HEADER_BYTES + i] = text.charCodeAt(i);
  return bytes;
}

export function decodeWelcome(data: ArrayBuffer): Welcome | undefined {
  const bytes = new Uint8Array(data);
  if (bytes[0] !== ServerMessage.Welcome) return undefined;

  const text = String.fromCharCode(...bytes.subarray(WELCOME_HEADER_BYTES));
  const session = text.slice(0, SESSION_TOKEN_LENGTH);
  const room = text.slice(SESSION_TOKEN_LENGTH);
  if (!SESSION_TOKEN_PATTERN.test(session) || !ROOM_CODE_PATTERN.test(room)) return undefined;
  return { slot: bytes[1], session, room };
}

/** The address a client connects to. Without a room the server picks one. */
export function joinUrl(serverUrl: string, room?: string, session?: string, name?: string): string {
  const query = [`v=${PROTOCOL_VERSION}`];
  if (room) query.push(`room=${room}`);
  if (session) query.push(`session=${session}`);
  if (name) query.push(`name=${encodeURIComponent(name)}`);
  return `${serverUrl.replace(/\/+$/, '')}/?${query.join('&')}`;
}

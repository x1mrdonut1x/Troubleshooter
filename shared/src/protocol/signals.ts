/** The text messages that set up the UDP channel are the largest thing a client sends. */
export const MAX_SIGNAL_BYTES = 4096;
export const MAX_CLIENT_MESSAGE_BYTES = MAX_SIGNAL_BYTES;

/**
 * What the two ends exchange as text over the WebSocket to open the UDP channel between them: a
 * session description, a network candidate, or the client giving the channel up.
 */
export type Signal =
  { sdp: string; type: string } | { candidate: string; mid: string } | { close: true };

/** Returns undefined for anything that is not a well formed signal. */
export function parseSignal(text: string): Signal | undefined {
  if (text.length > MAX_SIGNAL_BYTES) return undefined;

  let signal: Record<string, unknown>;
  try {
    signal = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof signal !== 'object' || signal === null) return undefined;

  if (typeof signal.sdp === 'string' && typeof signal.type === 'string') {
    return { sdp: signal.sdp, type: signal.type };
  }
  if (typeof signal.candidate === 'string' && typeof signal.mid === 'string') {
    return { candidate: signal.candidate, mid: signal.mid };
  }
  return signal.close === true ? { close: true } : undefined;
}

import { decodeWelcome, parseSignal, type Signal, type Welcome } from '@troubleshooter/shared';
import { DatagramChannel } from './DatagramChannel';

// The server sends a snapshot every 50 ms, so silence this long means the connection is dead even
// if the browser has not noticed yet.
const SERVER_SILENCE_MS = 3000;
// An open UDP channel that stays this quiet is not getting through, and the WebSocket takes over.
const DATAGRAM_SILENCE_MS = 1000;
const CLOSE_ABNORMAL = 1006;

/** Artificial network conditions, for feeling how the game plays on a connection worse than this one. */
export interface SimulatedNetwork {
  latencyMs: number;
  jitterMs: number;
  /** Share of UDP packets that vanish, from 0 to 1. The WebSocket never loses anything. */
  lossRate: number;
}

/**
 * Runs callbacks after the simulated delay and in the order they were queued. Jitter never
 * reorders them, it only holds later ones back, which is how a reliable connection behaves.
 */
function delayInOrder({ latencyMs, jitterMs }: SimulatedNetwork) {
  if (latencyMs <= 0 && jitterMs <= 0) return (deliver: () => void) => deliver();

  const queue: (() => void)[] = [];
  let lastDueAt = 0;
  return (deliver: () => void) => {
    const now = performance.now();
    lastDueAt = Math.max(lastDueAt, now + latencyMs + Math.random() * jitterMs);
    queue.push(deliver);
    setTimeout(() => queue.shift()!(), lastDueAt - now);
  };
}

/** Delays every callback on its own and drops some, so they may overtake each other as UDP packets do. */
function delayAndDrop({ latencyMs, jitterMs, lossRate }: SimulatedNetwork) {
  if (latencyMs <= 0 && jitterMs <= 0 && lossRate <= 0) return (deliver: () => void) => deliver();

  return (deliver: () => void) => {
    if (Math.random() >= lossRate) setTimeout(deliver, latencyMs + Math.random() * jitterMs);
  };
}

export interface Connection extends Welcome {
  /** For what must arrive, and in order: always travels over the WebSocket. */
  send(data: Uint8Array<ArrayBuffer>): void;
  /** For what the next message of its kind replaces anyway: travels over UDP when that is open. */
  sendUnreliable(data: Uint8Array<ArrayBuffer>): void;
  onMessage: (data: ArrayBuffer) => void;
  /** Whether unreliable messages are travelling over UDP right now. */
  readonly usesUdp: boolean;
}

/**
 * Calls `onWelcome` once the server has assigned this client a player. Resolves with the close
 * code when the connection ends, whether or not it ever got that far.
 */
export function connect(
  url: string,
  network: SimulatedNetwork,
  onWelcome: (connection: Connection) => void
): Promise<number> {
  return new Promise(resolve => {
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';

    const delayIncoming = delayInOrder(network);
    const delayOutgoing = delayInOrder(network);
    const delayIncomingDatagram = delayAndDrop(network);
    const delayOutgoingDatagram = delayAndDrop(network);
    let connection: Connection | undefined;
    let datagrams: DatagramChannel | undefined;
    let silenceTimer = 0;
    let datagramSilenceTimer = 0;
    let ended = false;

    const sendSignal = (signal: Signal) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(signal));
    };
    const giveUpDatagrams = () => {
      clearTimeout(datagramSilenceTimer);
      datagrams?.close();
      datagrams = undefined;
      sendSignal({ close: true });
    };
    const end = (code: number) => {
      ended = true;
      clearTimeout(silenceTimer);
      clearTimeout(datagramSilenceTimer);
      datagrams?.close();
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
      resolve(code);
    };
    const expectMessage = () => {
      clearTimeout(silenceTimer);
      silenceTimer = window.setTimeout(() => end(CLOSE_ABNORMAL), SERVER_SILENCE_MS);
    };
    const expectDatagram = () => {
      clearTimeout(datagramSilenceTimer);
      datagramSilenceTimer = window.setTimeout(giveUpDatagrams, DATAGRAM_SILENCE_MS);
    };

    const openDatagrams = () => {
      const channel = new DatagramChannel(sendSignal);
      channel.onOpen = expectDatagram;
      channel.onMessage = data => {
        delayIncomingDatagram(() => {
          if (datagrams !== channel) return;
          expectMessage();
          expectDatagram();
          receive(data);
        });
      };
      datagrams = channel;
    };

    const receive = (data: ArrayBuffer) => {
      if (ended) return;
      if (connection) {
        connection.onMessage(data);
        return;
      }

      const welcome = decodeWelcome(data);
      if (!welcome) return;

      connection = {
        ...welcome,
        send: data =>
          delayOutgoing(() => {
            if (socket.readyState === WebSocket.OPEN) socket.send(data);
          }),
        sendUnreliable: data => {
          const channel = datagrams;
          if (channel?.isOpen) delayOutgoingDatagram(() => channel.send(data));
          else connection!.send(data);
        },
        onMessage: () => undefined,
        get usesUdp() {
          return datagrams?.isOpen ?? false;
        },
      };
      onWelcome(connection);
      openDatagrams();
    };

    socket.onmessage = event => {
      expectMessage();
      if (typeof event.data === 'string') {
        const signal = parseSignal(event.data);
        if (signal) void datagrams?.receiveSignal(signal);
      } else {
        delayIncoming(() => receive(event.data));
      }
    };
    socket.onclose = event => end(event.code);
    expectMessage();
  });
}

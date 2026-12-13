import type { Signal } from '@troubleshooter/shared';
import nodeDataChannel, { type DataChannel, type PeerConnection } from 'node-datachannel';

// Every client shares this one UDP port, so a firewall has a single port to open besides the
// TCP port of the same number.
const UDP_PORT = Number(process.env.UDP_PORT ?? process.env.PORT ?? 3000);
// A server behind address translation, as cloud machines are, only knows its private address and
// has to be told the one that players can reach.
const PUBLIC_IP = process.env.PUBLIC_IP;
const CANDIDATE_ADDRESS_FIELD = 4;
const CANDIDATE_TYPE_FIELD = 7;
// What the network cannot take yet queues up here, a client this far behind gets nothing new.
const MAX_BUFFERED_BYTES = 64 * 1024;

function advertisedCandidate(candidate: string): string | undefined {
  if (!PUBLIC_IP) return candidate;

  const fields = candidate.split(' ');
  const isIpv4Host =
    fields[CANDIDATE_TYPE_FIELD] === 'host' && !fields[CANDIDATE_ADDRESS_FIELD].includes(':');
  if (!isIpv4Host) return undefined;

  fields[CANDIDATE_ADDRESS_FIELD] = PUBLIC_IP;
  return fields.join(' ');
}

/**
 * The server end of one client's UDP channel: a WebRTC data channel that neither orders nor
 * retransmits what it carries. The client opens it, and the two ends agree on it through the
 * signals they pass each other over the WebSocket.
 */
export class DatagramChannel {
  onMessage: (data: Uint8Array) => void = () => undefined;

  private readonly peer: PeerConnection;
  private channel: DataChannel | undefined;
  private closed = false;

  constructor(sendSignal: (signal: Signal) => void) {
    this.peer = new nodeDataChannel.PeerConnection('game', {
      iceServers: [],
      enableIceUdpMux: true,
      portRangeBegin: UDP_PORT,
      portRangeEnd: UDP_PORT,
    });
    this.peer.onLocalDescription((sdp, type) => {
      if (!this.closed) sendSignal({ sdp, type });
    });
    this.peer.onLocalCandidate((candidate, mid) => {
      const advertised = advertisedCandidate(candidate);
      if (advertised && !this.closed) sendSignal({ candidate: advertised, mid });
    });
    this.peer.onDataChannel(channel => {
      this.channel = channel;
      channel.onMessage(message => {
        if (this.closed || typeof message === 'string') return;
        this.onMessage(message instanceof ArrayBuffer ? new Uint8Array(message) : message);
      });
    });
  }

  get isOpen(): boolean {
    return !this.closed && (this.channel?.isOpen() ?? false);
  }

  /** A signal the WebRTC library rejects ends the channel, the game then goes on over the WebSocket. */
  signal(signal: Signal) {
    if (this.closed) return;

    try {
      if ('sdp' in signal) {
        if (signal.type !== 'offer') throw new Error('The client offers, the server answers');
        this.peer.setRemoteDescription(signal.sdp, 'offer');
      } else if ('candidate' in signal) {
        this.peer.addRemoteCandidate(signal.candidate, signal.mid);
      }
    } catch {
      this.close();
    }
  }

  send(data: Uint8Array) {
    const { channel } = this;
    if (!channel || !this.isOpen) return;

    try {
      if (channel.bufferedAmount() <= MAX_BUFFERED_BYTES) {
        channel.sendMessageBinary(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
      }
    } catch {
      this.close();
    }
  }

  close() {
    if (this.closed) return;

    this.closed = true;
    this.channel?.close();
    this.peer.close();
  }
}

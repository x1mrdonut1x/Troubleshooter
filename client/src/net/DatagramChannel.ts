import type { Signal } from '@troubleshooter/shared';

/**
 * The browser end of the UDP channel: a WebRTC data channel that neither orders nor retransmits
 * what it carries, which is as close to plain UDP as a browser gets. This end opens it, and the
 * two ends agree on it through the signals they pass each other over the WebSocket.
 */
export class DatagramChannel {
  onOpen: () => void = () => undefined;
  onMessage: (data: ArrayBuffer) => void = () => undefined;

  private readonly peer = new RTCPeerConnection();
  private readonly channel: RTCDataChannel;

  constructor(private readonly sendSignal: (signal: Signal) => void) {
    this.channel = this.peer.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
    this.channel.binaryType = 'arraybuffer';
    this.channel.onopen = () => this.onOpen();
    this.channel.onmessage = event => this.onMessage(event.data);
    this.peer.onicecandidate = ({ candidate }) => {
      if (candidate) sendSignal({ candidate: candidate.candidate, mid: candidate.sdpMid ?? '0' });
    };
    void this.offer();
  }

  get isOpen(): boolean {
    return this.channel.readyState === 'open';
  }

  /** A signal the browser rejects ends the channel, the game then goes on over the WebSocket. */
  async receiveSignal(signal: Signal) {
    try {
      if ('sdp' in signal) {
        await this.peer.setRemoteDescription({ sdp: signal.sdp, type: signal.type as RTCSdpType });
      } else if ('candidate' in signal) {
        await this.peer.addIceCandidate({ candidate: signal.candidate, sdpMid: signal.mid });
      }
    } catch {
      this.close();
    }
  }

  send(data: Uint8Array<ArrayBuffer>) {
    if (this.isOpen) this.channel.send(data);
  }

  close() {
    this.channel.close();
    this.peer.close();
  }

  private async offer() {
    try {
      await this.peer.setLocalDescription();
      const offer = this.peer.localDescription;
      if (offer) this.sendSignal({ sdp: offer.sdp, type: offer.type });
    } catch {
      this.close();
    }
  }
}

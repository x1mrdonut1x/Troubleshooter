import {
  Button,
  EnemyHistory,
  SNAPSHOT_INTERVAL_MS,
  ServerMessage,
  TICK_MS,
  createSnapshot,
  decodeSnapshot,
  encodeAim,
  encodeInputs,
  joinUrl,
  parseSignal,
  type PlayerInput,
} from '@troubleshooter/shared';
import nodeDataChannel, { type DataChannel, type PeerConnection } from 'node-datachannel';
import { WebSocket } from 'ws';

// Connects bot players to a running server the way a browser does, UDP channel included, and
// reports how evenly snapshots arrive. LOSS drops that share of the UDP packets in each direction.
// Usage: SERVER_URL=ws://localhost:3000 BOTS=4 SECONDS=30 UDP=1 LOSS=10 yarn loadtest
const SERVER_URL = process.env.SERVER_URL ?? 'ws://localhost:3000';
const BOTS = Number(process.env.BOTS ?? 4);
const SECONDS = Number(process.env.SECONDS ?? 30);
const USE_UDP = process.env.UDP !== '0';
const LOSS_RATE = Number(process.env.LOSS ?? 0) / 100;
const DIRECTIONS = [Button.Up, Button.Right, Button.Down, Button.Left];
const MAX_PENDING_INPUTS = 120;

interface BotReport {
  intervals: number[];
  bytes: number;
  snapshotsOverUdp: number;
  snapshotsOverTcp: number;
  snapshotsDropped: number;
  snapshotsRejected: number;
  fullSnapshots: number;
  maxEnemies: number;
  maxUnackedInputs: number;
  wave: number;
}

const isLost = () => Math.random() < LOSS_RATE;

function runBot(index: number): Promise<BotReport> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(joinUrl(SERVER_URL));
    let peer: PeerConnection | undefined;
    let channel: DataChannel | undefined;
    const snapshot = createSnapshot();
    const history = new EnemyHistory();
    const pending: PlayerInput[] = [];
    const report: BotReport = {
      intervals: [],
      bytes: 0,
      snapshotsOverUdp: 0,
      snapshotsOverTcp: 0,
      snapshotsDropped: 0,
      snapshotsRejected: 0,
      fullSnapshots: 0,
      maxEnemies: 0,
      maxUnackedInputs: 0,
      wave: 0,
    };
    let seq = 0;
    let lastArrival = 0;
    let previous = performance.now();
    let accumulator = 0;

    const sendSignal = (signal: object) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(signal));
    };

    const sendInputs = setInterval(() => {
      const now = performance.now();
      accumulator = Math.min(accumulator + now - previous, 250);
      previous = now;

      while (accumulator >= TICK_MS && socket.readyState === WebSocket.OPEN) {
        accumulator -= TICK_MS;
        seq++;
        const direction = DIRECTIONS[(Math.floor(seq / 120) + index) % DIRECTIONS.length];
        const aim = encodeAim(((seq / 40 + index) % (Math.PI * 2)) - Math.PI);
        pending.push({ seq, buttons: Button.Shoot | direction, aim });
        if (pending.length > MAX_PENDING_INPUTS) pending.shift();

        const message = encodeInputs(history.latestTick, pending);
        if (!channel?.isOpen()) socket.send(message);
        else if (!isLost()) channel.sendMessageBinary(Buffer.from(message));
      }
    }, TICK_MS / 2);

    const receive = (data: Buffer, overUdp: boolean) => {
      report.bytes += data.byteLength;
      if (data[0] !== ServerMessage.Snapshot) return;
      if (overUdp && isLost()) {
        report.snapshotsDropped++;
        return;
      }

      const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      if (!decodeSnapshot(bytes as ArrayBuffer, snapshot, history)) {
        report.snapshotsRejected++;
        return;
      }

      const now = performance.now();
      if (lastArrival > 0) report.intervals.push(now - lastArrival);
      lastArrival = now;

      if (overUdp) report.snapshotsOverUdp++;
      else report.snapshotsOverTcp++;
      if (data.readUInt16LE(5) === 0) report.fullSnapshots++;
      while (pending.length > 0 && pending[0].seq <= snapshot.ackSeq) pending.shift();
      report.maxEnemies = Math.max(report.maxEnemies, snapshot.enemyCount);
      report.maxUnackedInputs = Math.max(report.maxUnackedInputs, seq - snapshot.ackSeq);
      report.wave = snapshot.wave;
    };

    socket.on('open', () => {
      if (!USE_UDP) return;

      peer = new nodeDataChannel.PeerConnection('bot', { iceServers: [] });
      peer.onLocalDescription((sdp, type) => sendSignal({ sdp, type }));
      peer.onLocalCandidate((candidate, mid) => sendSignal({ candidate, mid }));
      channel = peer.createDataChannel('game', { unordered: true, maxRetransmits: 0 });
      channel.onMessage(message => {
        if (typeof message !== 'string') receive(Buffer.from(message as Buffer), true);
      });
    });
    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) {
        receive(data, false);
        return;
      }

      const signal = parseSignal(data.toString());
      if (!signal || !peer) return;
      if ('sdp' in signal) peer.setRemoteDescription(signal.sdp, 'answer');
      else if ('candidate' in signal) peer.addRemoteCandidate(signal.candidate, signal.mid);
    });
    socket.on('error', reject);

    setTimeout(() => {
      clearInterval(sendInputs);
      channel?.close();
      peer?.close();
      socket.close();
      resolve(report);
    }, SECONDS * 1000);
  });
}

const reports = await Promise.all(Array.from({ length: BOTS }, (_, index) => runBot(index)));

console.log(
  `${BOTS} bots for ${SECONDS} s against ${SERVER_URL}, snapshots expected every ${SNAPSHOT_INTERVAL_MS} ms, ` +
    `${USE_UDP ? `UDP with ${LOSS_RATE * 100}% of packets dropped each way` : 'WebSocket only'}`
);
reports.forEach((report, index) => {
  const intervals = report.intervals.sort((a, b) => a - b);
  const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
  const percentile = (p: number) => intervals[Math.floor((intervals.length - 1) * p)];
  console.log(
    `bot ${index}: wave ${report.wave}, up to ${report.maxEnemies} enemies in view, ` +
      `snapshots ${report.snapshotsOverUdp} over UDP / ${report.snapshotsOverTcp} over TCP / ` +
      `${report.snapshotsDropped} dropped / ${report.snapshotsRejected} rejected / ${report.fullSnapshots} sent in full, ` +
      `interval mean ${mean.toFixed(1)} / p99 ${percentile(0.99).toFixed(1)} / max ${percentile(1).toFixed(1)} ms, ` +
      `${(report.bytes / SECONDS / 1024).toFixed(1)} KiB/s, ` +
      `at most ${report.maxUnackedInputs} unacknowledged inputs`
  );
});

nodeDataChannel.cleanup();

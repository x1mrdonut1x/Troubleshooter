import { CloseCode, joinUrl } from '@troubleshooter/shared';
import { Game } from './game/Game';
import { Input } from './game/Input';
import { connect } from './net/connect';
import { fetchScores } from './net/scores';
import { Renderer } from './render/Renderer';
import { Hud } from './ui/Hud';
import { askPlayerName } from './ui/NamePrompt';

const DEFAULT_SERVER_PORT = 3000;
const RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 5000;

// Close codes after which trying again cannot help.
const FINAL_MESSAGES: Record<number, string> = {
  [CloseCode.ProtocolMismatch]: 'The game was updated. Reload the page.',
  [CloseCode.RoomFull]: 'This room is full.',
  [CloseCode.ServerFull]: 'The server is full. Try again later.',
};

function serverUrl(): string {
  const configured: string | undefined = import.meta.env.VITE_SOCKET_SERVER;
  return (configured ?? `ws://${location.hostname}:${DEFAULT_SERVER_PORT}`).replace(/^http/, 'ws');
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function start() {
  const hud = new Hud();
  const renderer = await Renderer.create(document.getElementById('game-container')!);
  const game = new Game(renderer, new Input(renderer.canvas), hud, () =>
    fetchScores(serverUrl().replace(/^ws/, 'http'))
  );

  // ?lag=80&jitter=20&loss=5 delays traffic by 80 to 100 ms each way and drops 5% of the UDP
  // packets, to try the game on a bad network.
  const query = new URLSearchParams(location.search);
  const network = {
    latencyMs: Number(query.get('lag')) || 0,
    jitterMs: Number(query.get('jitter')) || 0,
    lossRate: (Number(query.get('loss')) || 0) / 100,
  };
  let room = query.get('room') ?? undefined;
  let session: string | undefined;
  let retryDelay = RETRY_DELAY_MS;
  // Once there is a game or a lobby on screen, connection trouble shows in a corner and leaves it there.
  let everConnected = false;
  const showConnectionStatus = (text: string) =>
    everConnected ? hud.showConnectionStatus(text) : hud.showMessage(text);

  hud.showMessage('');
  const name = await askPlayerName();
  hud.showMessage('Waiting for server...');
  for (;;) {
    let connected = false;
    const url = joinUrl(serverUrl(), room, session, name);
    const closeCode = await connect(url, network, connection => {
      connected = true;
      everConnected = true;
      if (connection.room !== room) {
        hud.log(`Joined room ${connection.room}. Share this page's address to invite players.`);
      }
      ({ room, session } = connection);
      // The room lives in the address, so sharing or reloading the page leads back to it.
      query.set('room', connection.room);
      history.replaceState(null, '', `?${query}`);
      hud.showMessage('');
      hud.showConnectionStatus('');
      game.attach(connection);
    });

    game.suspend();
    if (closeCode in FINAL_MESSAGES) {
      showConnectionStatus(FINAL_MESSAGES[closeCode]);
      return;
    }

    showConnectionStatus(
      everConnected ? 'Connection lost. Reconnecting...' : 'Waiting for server...'
    );
    retryDelay = connected ? RETRY_DELAY_MS : Math.min(retryDelay * 2, MAX_RETRY_DELAY_MS);
    await sleep(retryDelay);
  }
}

start();

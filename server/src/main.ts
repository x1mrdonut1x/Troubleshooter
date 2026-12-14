import {
  CloseCode,
  MAX_CLIENT_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  ROOM_CODE_PATTERN,
  SESSION_TOKEN_PATTERN,
  TICK_MS,
} from '@troubleshooter/shared';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { Room } from './Room';
import { Scoreboard } from './Scoreboard';

const PORT = Number(process.env.PORT ?? 3000);
const MAX_CATCH_UP_MS = 250;
// ponytail: every room is simulated on this one thread, and `yarn bench` puts a full room with a
// full horde at about 0.3 ms per tick, 0.5 ms with walls all over the map. Run several processes
// behind a router that keeps each room on one of them to host more.
const MAX_ROOMS = 1;
const SHUTDOWN_TIMEOUT_MS = 1000;
const CLOSE_GOING_AWAY = 1001;

const rooms = new Map<string, Room>();
const scoreboard = new Scoreboard();

/**
 * A valid requested code names the room to join or create, anything else means any room with
 * space. When no more rooms can be opened, players who asked for a new one join any with space.
 */
function findRoom(requestedCode: string | null): Room | undefined {
  const hasValidCode = requestedCode !== null && ROOM_CODE_PATTERN.test(requestedCode);
  if (hasValidCode) {
    const requested = rooms.get(requestedCode);
    if (requested) return requested;
  }

  const canOpenRoom = rooms.size < MAX_ROOMS;
  if (!hasValidCode || !canOpenRoom) {
    for (const room of rooms.values()) {
      if (!room.isFull) return room;
    }
  }
  if (!canOpenRoom) return undefined;

  const code = hasValidCode ? requestedCode : randomBytes(4).toString('hex');
  const room = new Room(code, scoreboard);
  rooms.set(code, room);
  return room;
}

// The client is served from another origin, so the scores are readable from anywhere.
const httpServer = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/scores') {
    response
      .writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      })
      .end(JSON.stringify(scoreboard.best));
    return;
  }
  response.writeHead(200).end();
});

// Compression is off on purpose. The extension applies in both directions, so browsers would
// deflate every 8 byte input as well, which makes it larger and costs the server an inflate each.
const socketServer = new WebSocketServer({
  server: httpServer,
  maxPayload: MAX_CLIENT_MESSAGE_BYTES,
  perMessageDeflate: false,
});

socketServer.on('connection', (socket, request) => {
  const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
  if (query.get('v') !== String(PROTOCOL_VERSION)) {
    socket.close(CloseCode.ProtocolMismatch);
    return;
  }

  const room = findRoom(query.get('room'));
  if (!room) {
    socket.close(CloseCode.ServerFull);
    return;
  }

  const session = query.get('session');
  room.join(
    socket,
    session !== null && SESSION_TOKEN_PATTERN.test(session) ? session : undefined,
    query.get('name') ?? undefined
  );
});

// Fixed timestep with an accumulator: timers fire late and unevenly, the simulation must not.
let previous = performance.now();
let accumulator = 0;

setInterval(() => {
  const now = performance.now();
  accumulator = Math.min(accumulator + now - previous, MAX_CATCH_UP_MS);
  previous = now;

  while (accumulator >= TICK_MS) {
    accumulator -= TICK_MS;
    for (const [code, room] of rooms) {
      if (room.isEmpty) rooms.delete(code);
      else room.tick();
    }
  }
}, TICK_MS / 2);

function shutDown() {
  for (const socket of socketServer.clients) socket.close(CLOSE_GOING_AWAY);
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), SHUTDOWN_TIMEOUT_MS).unref();
}
process.on('SIGINT', shutDown);
process.on('SIGTERM', shutDown);

httpServer.listen(PORT, () => {
  console.log(`Server is listening on port ${PORT}`);
});

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseClientMessage, type ServerMessage } from '@naval-duel/shared';
import { RoomManager } from './room.js';
import { StatsStore } from './stats.js';

const PORT = Number(process.env.PORT ?? 8080);
const SIMULATED_LATENCY_MS = Number(process.env.SIMULATED_LATENCY_MS ?? 0);

// A buildelt kliens mappája (monorepo gyökérből futtatva)
const CLIENT_DIST = join(process.cwd(), 'packages', 'client', 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

const httpServer = createServer((req, res) => {
  const rawUrl = (req.url ?? '/').split('?')[0];

  if (rawUrl === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }

  if (!existsSync(CLIENT_DIST)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Naval Duel WebSocket server is running. Build client to serve UI.');
    return;
  }

  // Biztonságos útvonal-normalizálás (path traversal védelem)
  const safePath = normalize(rawUrl).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = join(CLIENT_DIST, safePath === '/' ? 'index.html' : safePath);

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(CLIENT_DIST, 'index.html');
  }

  try {
    const data = readFileSync(filePath);
    const ext = extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

function sendMessage(ws: WebSocket, msg: ServerMessage): void {
  const payload = JSON.stringify(msg);
  if (SIMULATED_LATENCY_MS > 0) {
    setTimeout(() => {
      if (ws.readyState === ws.OPEN) {
        ws.send(payload);
      }
    }, SIMULATED_LATENCY_MS);
    return;
  }

  if (ws.readyState === ws.OPEN) {
    ws.send(payload);
  }
}

const statsStore = new StatsStore();
const roomManager = new RoomManager(sendMessage, statsStore);
const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws) => {
  let currentRoomCode: string | null = null;
  let currentPlayerId: string | null = null;

  ws.on('message', (data) => {
    const msg = parseClientMessage(data.toString());
    if (!msg) {
      sendMessage(ws, { type: 'error', message: 'Érvénytelen kliensüzenet.' });
      return;
    }

    if (msg.type === 'join') {
      if (currentRoomCode && currentPlayerId) {
        roomManager.leaveRoom(currentRoomCode, currentPlayerId);
      }

      const result = roomManager.joinRoom(
        msg.roomCode,
        ws,
        Boolean(msg.vsBot),
        Boolean(msg.fillBots2v2),
        msg.shipClass ?? 'sloop',
      );
      if (!result) {
        sendMessage(ws, { type: 'error', message: 'A szoba megtelt.' });
        return;
      }

      currentRoomCode = result.room.code;
      currentPlayerId = result.player.id;
      return;
    }

    if (!currentRoomCode || !currentPlayerId) {
      sendMessage(ws, { type: 'error', message: 'Előbb csatlakozz egy szobához (join).' });
      return;
    }

    const room = roomManager.getRoom(currentRoomCode);
    if (room) {
      room.handleMessage(currentPlayerId, msg);
    }
  });

  ws.on('close', () => {
    if (currentRoomCode && currentPlayerId) {
      roomManager.leaveRoom(currentRoomCode, currentPlayerId);
    }
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(
    `Naval Duel server listening on http://0.0.0.0:${PORT}` +
      (SIMULATED_LATENCY_MS > 0 ? ` (simulated latency: ${SIMULATED_LATENCY_MS} ms)` : ''),
  );
});
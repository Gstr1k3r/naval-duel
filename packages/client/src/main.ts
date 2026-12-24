import {
  type DuelMove,
  type MapId,
  type PlayerInput,
  type PortUpgradeType,
  type ShipClass,
} from '@naval-duel/shared';
import { SoundEffects } from './audio.js';
import type { SnapshotMessage } from './network.js';
import { GameRenderer } from './renderer.js';
import { UIController } from './ui.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const ui = new UIController();
const sfx = new SoundEffects();
const renderer = new GameRenderer(canvas, ctx, sfx);

let ws: WebSocket | null = null;
let mySlot: number | null = null;
let myTeam: 0 | 1 | null = null;
let status = 'Kapcsolódás...';
let pingMs = 0;
let latestSnapshot: SnapshotMessage | undefined;
let seq = 0;
let pingTimer: number | null = null;
let inputTimer: number | null = null;

const keys = new Set<string>();
const input: PlayerInput = {
  turn: 0,
  sailState: 1,
  ammoType: 'round',
  firePort: false,
  fireStarboard: false,
};

function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (window.location.port === '5173') {
    const host = window.location.hostname || 'localhost';
    return `${protocol}//${host}:8080`;
  }
  return `${protocol}//${window.location.host}`;
}

function resizeCanvas(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

window.addEventListener('keydown', (e) => {
  sfx.unlock();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === 'w') input.sailState = Math.min(2, input.sailState + 1) as 0 | 1 | 2;
  if (k === 's') input.sailState = Math.max(0, input.sailState - 1) as 0 | 1 | 2;
  if (k === '1') input.ammoType = 'round';
  if (k === '2') input.ammoType = 'chain';
  if (k === '3') input.ammoType = 'grape';
  if (k === 'b' && ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'board' }));
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
});

function cleanupTimers(): void {
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
  if (inputTimer !== null) {
    window.clearInterval(inputTimer);
    inputTimer = null;
  }
}

function connect(
  roomCode: string,
  vsBot: boolean,
  fillBots2v2: boolean,
  shipClass: ShipClass,
  mapId: MapId,
): void {
  cleanupTimers();
  if (ws) {
    ws.close();
    ws = null;
  }

  latestSnapshot = undefined;
  mySlot = null;
  myTeam = null;
  status = 'Csatlakozás...';

  ws = new WebSocket(getWebSocketUrl());

  ws.addEventListener('open', () => {
    status = 'Csatlakozva';
    ws?.send(
      JSON.stringify({
        type: 'join',
        roomCode,
        vsBot,
        fillBots2v2,
        shipClass,
        mapId,
      }),
    );

    pingTimer = window.setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping', sentAt: Date.now() }));
      }
    }, 2000);

    inputTimer = window.setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN || mySlot === null) return;
      input.turn = keys.has('a') ? -1 : keys.has('d') ? 1 : 0;
      input.firePort = keys.has('q');
      input.fireStarboard = keys.has('e');
      ws.send(JSON.stringify({ type: 'input', seq: ++seq, input }));
    }, 50);
  });

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'joined') {
      mySlot = msg.slot;
      myTeam = msg.team;
      ui.showGame(msg.roomCode, msg.slot);
      return;
    }

    if (msg.type === 'snapshot') {
      latestSnapshot = msg as SnapshotMessage;
      ui.updateHud(status, pingMs, latestSnapshot, input, myTeam, mySlot);
      return;
    }

    if (msg.type === 'pong') {
      pingMs = Math.max(0, Date.now() - msg.sentAt);
      return;
    }

    if (msg.type === 'error') {
      ui.showError(msg.message ?? 'Hiba történt.');
    }
  });

  ws.addEventListener('close', () => {
    cleanupTimers();
    status = 'Szétkapcsolva';
    ui.updateHud(status, pingMs, latestSnapshot, input, myTeam, mySlot);
  });

  ws.addEventListener('error', () => {
    status = 'Kapcsolati hiba';
    ui.showError('Nem sikerült csatlakozni a szerverhez.');
  });
}

ui.onJoin((roomCode, vsBot, fillBots2v2, shipClass, mapId) => {
  sfx.unlock();
  connect(roomCode, vsBot, fillBots2v2, shipClass, mapId);
});

ui.onRematch(() => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'rematch' }));
  }
});

ui.onDuelMove((move: DuelMove) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'duel_move', move }));
  }
});

ui.onPortUpgrade((upgrade: PortUpgradeType) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'port_upgrade', upgrade }));
  }
});

function loop(): void {
  requestAnimationFrame(loop);
  renderer.render(latestSnapshot, mySlot);
}

loop();
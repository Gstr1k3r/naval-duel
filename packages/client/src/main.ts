import {
  SHIP_CLASSES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type DuelMove,
  type MapId,
  type PlayerInput,
  type PortUpgradeType,
  type ShipClass,
} from '@naval-duel/shared';
import type { SnapshotMessage } from './network.js';
import { UIController } from './ui.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const ui = new UIController();

let ws: WebSocket | null = null;
let myPlayerId: string | null = null;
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
  myPlayerId = null;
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
      myPlayerId = msg.playerId;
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

function render(): void {
  requestAnimationFrame(render);

  ctx.fillStyle = '#0f3959';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (!latestSnapshot) return;

  const myShip =
    mySlot !== null
      ? latestSnapshot.ships.find((s) => s.slot === mySlot)
      : latestSnapshot.ships.find((s) => s.id === myPlayerId);

  const camX = myShip ? myShip.x : WORLD_WIDTH / 2;
  const camY = myShip ? myShip.y : WORLD_HEIGHT / 2;

  ctx.save();
  ctx.translate(canvas.width / 2 - camX, canvas.height / 2 - camY);

  // Világhatár
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Kikötő / javító zónák
  const ports = [
    { x: 110, y: 110, radius: 90, team: 0 },
    { x: WORLD_WIDTH - 110, y: WORLD_HEIGHT - 110, radius: 90, team: 1 },
  ];
  for (const p of ports) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = p.team === 0 ? 'rgba(255, 209, 92, 0.16)' : 'rgba(255, 90, 90, 0.16)';
    ctx.fill();
    ctx.strokeStyle = p.team === 0 ? '#ffd15c' : '#ff6666';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Szigetek
  for (const isl of latestSnapshot.islands) {
    ctx.beginPath();
    ctx.arc(isl.x, isl.y, isl.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#c8b27c';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(isl.x, isl.y, isl.radius * 0.78, 0, Math.PI * 2);
    ctx.fillStyle = '#4e7a3a';
    ctx.fill();
  }

  // Ládák (loot)
  for (const crate of latestSnapshot.loot) {
    ctx.fillStyle =
      crate.type === 'gold' ? '#ffd15c' : crate.type === 'repair' ? '#6be585' : '#70d6ff';
    ctx.fillRect(crate.x - 8, crate.y - 8, 16, 16);
  }

  // Kereskedelmi hajók
  for (const m of latestSnapshot.merchants) {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.heading);
    ctx.fillStyle = '#d9b44a';
    ctx.fillRect(-20, -11, 40, 22);
    ctx.restore();
  }

  // Hajók
  for (const s of latestSnapshot.ships) {
    const cfg = SHIP_CLASSES[s.shipClass];
    const len = cfg.radius * 1.9;
    const wid = cfg.radius * 0.95;

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.heading);
    ctx.fillStyle = s.team === 0 ? '#f4c542' : '#ff5e5e';
    ctx.beginPath();
    ctx.moveTo(len / 2, 0);
    ctx.lineTo(-len / 2, -wid / 2);
    ctx.lineTo(-len / 2, wid / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // HP sáv a hajó felett
    const hpRatio = Math.max(0, Math.min(1, s.hull / cfg.maxHull));
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(s.x - 20, s.y - cfg.radius - 12, 40, 5);
    ctx.fillStyle = hpRatio > 0.5 ? '#57e389' : hpRatio > 0.25 ? '#f8e45c' : '#ed333b';
    ctx.fillRect(s.x - 20, s.y - cfg.radius - 12, 40 * hpRatio, 5);
  }

  // Lövedékek
  for (const p of latestSnapshot.projectiles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = p.ammoType === 'chain' ? '#cbd5e1' : p.ammoType === 'grape' ? '#f97316' : '#111';
    ctx.fill();
  }

  ctx.restore();
}

render();
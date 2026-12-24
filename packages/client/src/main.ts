import type { MapConfig, MapId, PlayerInput, ShipClass } from '@naval-duel/shared';

interface ShipDTO {
  id: string;
  team: 0 | 1;
  isBot: boolean;
  shipClass: ShipClass;
  x: number;
  y: number;
  angle: number;
  speed: number;
  hull: number;
  maxHull: number;
  crew: number;
  maxCrew: number;
  radius: number;
  gold: number;
  alive: boolean;
}

interface GameStateDTO {
  mapId: MapId;
  windAngle: number;
  ships: ShipDTO[];
  projectiles: { id: number; x: number; y: number; ammoType: string }[];
  loot: { id: number; x: number; y: number; gold: number }[];
  merchant: { id: number; x: number; y: number; angle: number; hull: number; maxHull: number; radius: number } | null;
}

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const lobbyEl = document.getElementById('lobby')!;
const hudEl = document.getElementById('hud')!;
const gameoverEl = document.getElementById('gameover')!;
const gameoverTitleEl = document.getElementById('gameover-title')!;
const roomInput = document.getElementById('room-code') as HTMLInputElement;
const shipSelect = document.getElementById('ship-class-select') as HTMLSelectElement;
const mapSelect = document.getElementById('map-select') as HTMLSelectElement;

let ws: WebSocket | null = null;
let myPlayerId: string | null = null;
let currentMap: MapConfig | null = null;
let latestState: GameStateDTO | null = null;
let seq = 0;

const keys = new Set<string>();
let sailState: 0 | 1 | 2 = 1;
let ammoType: 'round' | 'chain' | 'grape' = 'round';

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
  if (k === 'w') sailState = Math.min(2, sailState + 1) as 0 | 1 | 2;
  if (k === 's') sailState = Math.max(0, sailState - 1) as 0 | 1 | 2;
  if (k === '1') ammoType = 'round';
  if (k === '2') ammoType = 'chain';
  if (k === '3') ammoType = 'grape';
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
});

function connect(vsBot: boolean, fillBots2v2: boolean): void {
  const roomCode = roomInput.value.trim() || 'KARIB1';
  const shipClass = (shipSelect.value as ShipClass) || 'sloop';
  const mapId = (mapSelect.value as MapId) || 'open_sea';

  if (ws) ws.close();
  ws = new WebSocket(getWebSocketUrl());

  ws.addEventListener('open', () => {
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
  });

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'joined') {
      myPlayerId = msg.playerId;
      currentMap = msg.map;
      lobbyEl.style.display = 'none';
      gameoverEl.style.display = 'none';
      hudEl.style.display = 'block';
    } else if (msg.type === 'state') {
      latestState = msg.payload as GameStateDTO;
    } else if (msg.type === 'gameover') {
      gameoverTitleEl.textContent =
        msg.winnerTeam === 0 ? 'Kék csapat győzött!' : 'Piros csapat győzött!';
      gameoverEl.style.display = 'flex';
    }
  });
}

document.getElementById('join-2v2-bot')!.addEventListener('click', () => connect(true, true));
document.getElementById('join-1v1-bot')!.addEventListener('click', () => connect(true, false));
document.getElementById('join-pvp')!.addEventListener('click', () => connect(false, false));
document.getElementById('restart-btn')!.addEventListener('click', () => {
  if (ws) ws.close();
  latestState = null;
  gameoverEl.style.display = 'none';
  hudEl.style.display = 'none';
  lobbyEl.style.display = 'flex';
});

setInterval(() => {
  if (!ws || ws.readyState !== WebSocket.OPEN || !myPlayerId) return;
  const turn: -1 | 0 | 1 = keys.has('a') ? -1 : keys.has('d') ? 1 : 0;
  const input: PlayerInput = {
    turn,
    sailState,
    ammoType,
    firePort: keys.has('q'),
    fireStarboard: keys.has('e'),
  };
  ws.send(JSON.stringify({ type: 'input', seq: ++seq, input }));
}, 50);

function render(): void {
  requestAnimationFrame(render);
  ctx.fillStyle = '#0f3959';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (!latestState || !currentMap) return;

  const me = latestState.ships.find((s) => s.id === myPlayerId);
  const camX = me ? me.x : currentMap.width / 2;
  const camY = me ? me.y : currentMap.height / 2;

  ctx.save();
  ctx.translate(canvas.width / 2 - camX, canvas.height / 2 - camY);

  // Tenger határ
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, currentMap.width, currentMap.height);

  // Kikötők
  for (const p of currentMap.ports) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = p.team === 0 ? 'rgba(60, 150, 255, 0.22)' : 'rgba(255, 90, 90, 0.22)';
    ctx.fill();
    ctx.strokeStyle = p.team === 0 ? '#55aaff' : '#ff6666';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Szigetek
  for (const isl of currentMap.islands) {
    ctx.beginPath();
    ctx.arc(isl.x, isl.y, isl.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#c8b27c';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(isl.x, isl.y, isl.radius * 0.78, 0, Math.PI * 2);
    ctx.fillStyle = '#4e7a3a';
    ctx.fill();
  }

  // Aranyládák
  for (const crate of latestState.loot) {
    ctx.fillStyle = '#ffd15c';
    ctx.fillRect(crate.x - 7, crate.y - 7, 14, 14);
  }

  // Kereskedelmi hajó
  if (latestState.merchant) {
    const m = latestState.merchant;
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.angle);
    ctx.fillStyle = '#d9b44a';
    ctx.fillRect(-20, -11, 40, 22);
    ctx.restore();
  }

  // Hajók
  for (const s of latestState.ships) {
    if (!s.alive) continue;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.fillStyle = s.team === 0 ? '#3ea0ff' : '#ff5e5e';
    const len = s.radius * 1.9;
    const wid = s.radius * 0.9;
    ctx.beginPath();
    ctx.moveTo(len / 2, 0);
    ctx.lineTo(-len / 2, -wid / 2);
    ctx.lineTo(-len / 2, wid / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Lövedékek
  for (const p of latestState.projectiles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#111';
    ctx.fill();
  }

  ctx.restore();

  if (me) {
    hudEl.innerHTML =
      `<b>Hajó:</b> ${me.shipClass.toUpperCase()} | <b>Térkép:</b> ${currentMap.label}<br>` +
      `<b>HP:</b> ${me.hull}/${me.maxHull} | <b>Legénység:</b> ${me.crew}/${me.maxCrew} | <b>Arany:</b> ${me.gold}<br>` +
      `<b>Irányítás:</b> A/D fordulás • W/S vitorla (${sailState}) • Q/E sortűz • 1/2/3 lőszer (${ammoType})`;
  }
}

render();
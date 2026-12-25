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
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;

  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

function sendInputNow(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN || mySlot === null) return;

  const left = keys.has('a') || touchTurnLeft;
  const right = keys.has('d') || touchTurnRight;
  input.turn = left ? -1 : right ? 1 : 0;

  const shouldAutoFire = touchAutoFire || bufferedAutoFire;
  const autoSides = shouldAutoFire
    ? getAutoFireSides()
    : { port: false, starboard: false };
  bufferedAutoFire = false;

  input.firePort = keys.has('q') || autoSides.port;
  input.fireStarboard = keys.has('e') || autoSides.starboard;

  if (touchBoard && latestSnapshot && mySlot !== null) {
    const myShip = latestSnapshot.ships.find((s) => s.slot === mySlot);
    const canBoard =
      latestSnapshot.phase === 'battle' &&
      !!myShip &&
      latestSnapshot.ships.some(
        (s) => s.team !== myShip.team && Math.hypot(s.x - myShip.x, s.y - myShip.y) <= 140,
      );
    touchBoard.classList.toggle('hidden', !canBoard);
  }

  ws.send(JSON.stringify({ type: 'input', seq: ++seq, input }));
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

    inputTimer = window.setInterval(sendInputNow, 50);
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

// --- Mobil érintővezérlés (input pufferezés + pointerCapture) ---
const isTouchDevice =
  window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

const mobileControlsEl = document.getElementById('mobile-controls');
const touchLeft = document.getElementById('touch-left');
const touchRight = document.getElementById('touch-right');
const touchSailUp = document.getElementById('touch-sail-up');
const touchSailDown = document.getElementById('touch-sail-down');
const touchFire = document.getElementById('touch-fire');
const touchBoard = document.getElementById('touch-board');
const touchAmmoRound = document.getElementById('touch-ammo-round');
const touchAmmoChain = document.getElementById('touch-ammo-chain');
const touchAmmoGrape = document.getElementById('touch-ammo-grape');

let touchTurnLeft = false;
let touchTurnRight = false;
let touchAutoFire = false;
let bufferedAutoFire = false;

function updateAmmoButtons(): void {
  touchAmmoRound?.classList.toggle('ammo-active', input.ammoType === 'round');
  touchAmmoChain?.classList.toggle('ammo-active', input.ammoType === 'chain');
  touchAmmoGrape?.classList.toggle('ammo-active', input.ammoType === 'grape');
}

function bindHold(el: HTMLElement | null, onChange: (down: boolean) => void): void {
  if (!el) return;
  let activePointerId: number | null = null;

  el.addEventListener('pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    sfx.unlock();
    if (activePointerId !== null) return;
    activePointerId = e.pointerId;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Régi böngészőkön fallback
    }
    el.classList.add('active');
    onChange(true);
  });

  const release = (e: PointerEvent) => {
    if (activePointerId !== e.pointerId) return;
    e.preventDefault();
    activePointerId = null;
    try {
      el.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    el.classList.remove('active');
    onChange(false);
  };

  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

if (isTouchDevice && mobileControlsEl) {
  mobileControlsEl.classList.remove('hidden');

  bindHold(touchLeft, (down) => (touchTurnLeft = down));
  bindHold(touchRight, (down) => (touchTurnRight = down));

  if (touchFire) {
    const fireDown = (e: Event) => {
      e.preventDefault();
      sfx.unlock();
      touchAutoFire = true;
      bufferedAutoFire = true;
      touchFire.classList.add('active');
      sendInputNow();
    };
    const fireUp = (e: Event) => {
      e.preventDefault();
      touchAutoFire = false;
      touchFire.classList.remove('active');
    };
    touchFire.addEventListener('pointerdown', fireDown);
    touchFire.addEventListener('pointerup', fireUp);
    touchFire.addEventListener('pointercancel', fireUp);
    touchFire.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  touchSailUp?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    input.sailState = Math.min(2, input.sailState + 1) as 0 | 1 | 2;
  });

  touchSailDown?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    input.sailState = Math.max(0, input.sailState - 1) as 0 | 1 | 2;
  });

  touchAmmoRound?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    input.ammoType = 'round';
    updateAmmoButtons();
  });
  touchAmmoChain?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    input.ammoType = 'chain';
    updateAmmoButtons();
  });
  touchAmmoGrape?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    input.ammoType = 'grape';
    updateAmmoButtons();
  });

  touchBoard?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'board' }));
    }
  });
}

function getAutoFireSides(): { port: boolean; starboard: boolean } {
  if (!latestSnapshot || mySlot === null) return { port: false, starboard: false };
  const myShip = latestSnapshot.ships.find((s) => s.slot === mySlot);
  if (!myShip) return { port: false, starboard: false };

  let closestEnemy = null;
  let closestDist = Infinity;
  for (const s of latestSnapshot.ships) {
    if (s.team === myShip.team) continue;
    const d = Math.hypot(s.x - myShip.x, s.y - myShip.y);
    if (d < closestDist) {
      closestDist = d;
      closestEnemy = s;
    }
  }

  if (!closestEnemy) {
    return { port: true, starboard: true };
  }

  const fx = Math.cos(myShip.heading);
  const fy = Math.sin(myShip.heading);
  const dx = closestEnemy.x - myShip.x;
  const dy = closestEnemy.y - myShip.y;
  const cross = fx * dy - fy * dx;

  const preferPort = cross <= 0;
  const portReady = myShip.portCooldown <= 0;
  const starReady = myShip.starboardCooldown <= 0;

  if (preferPort) {
    if (!portReady && starReady) return { port: false, starboard: true };
    return { port: true, starboard: false };
  } else {
    if (!starReady && portReady) return { port: true, starboard: false };
    return { port: false, starboard: true };
  }
}

function loop(): void {
  requestAnimationFrame(loop);
  const autoTarget = isTouchDevice ? getAutoFireSides() : undefined;
  renderer.render(latestSnapshot, mySlot, autoTarget);
}

loop();
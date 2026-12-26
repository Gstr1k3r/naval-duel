import {
  type DuelMove,
  type MapId,
  type PlayerInput,
  type PortUpgradeType,
  type ShipClass,
} from '@naval-duel/shared';
import { SoundEffects } from './audio.js';
import { DuelOverlay } from './duelOverlay.js';
import type { SnapshotMessage } from './network.js';
import { GameRenderer } from './renderer.js';
import { UIController } from './ui.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const ui = new UIController();
const sfx = new SoundEffects();
const renderer = new GameRenderer(canvas, ctx, sfx);
const duelOverlay = new DuelOverlay((move: DuelMove) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'duel_move', move }));
  }
});

let ws: WebSocket | null = null;
let mySlot: number | null = null;
let myTeam: 0 | 1 | null = null;
let status = 'Kapcsolódás...';
let pingMs = 0;
let latestSnapshot: SnapshotMessage | undefined;
let prevSnapshot: SnapshotMessage | undefined;
let lastSnapTime = 0;
let snapIntervalMs = 50;
let seq = 0;
let pingTimer: number | null = null;
let inputTimer: number | null = null;
let reconnectTimer: number | null = null;
let intentionalClose = false;
let isDuelOpen = false;
let lastDuelRound = -1;
let lastConnArgs: {
  roomCode: string;
  vsBot: boolean;
  fillBots2v2: boolean;
  shipClass: ShipClass;
  mapId: MapId;
  playerName: string;
} | null = null;
let prevMyHp: number | null = null;

const playerNameInput = document.getElementById('player-name-input') as HTMLInputElement | null;
if (playerNameInput) {
  playerNameInput.value = localStorage.getItem('navalDuelPlayerName') || '';
}

function getPlayerName(): string {
  const val = (playerNameInput?.value || '').trim().slice(0, 16);
  if (val) localStorage.setItem('navalDuelPlayerName', val);
  return val;
}

// 4/1: Teljes képernyős mód (Fullscreen)
function toggleFullscreen(): void {
  const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void>;
  };
  if (!document.fullscreenElement) {
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen().catch(() => {});
  } else {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen().catch(() => {});
  }
}
document.getElementById('fullscreen-btn')?.addEventListener('click', toggleFullscreen);
document.getElementById('hud-fullscreen-btn')?.addEventListener('click', toggleFullscreen);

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

function triggerHaptic(ms = 15): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(ms);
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
  lastDuelRound = -1;
  intentionalClose = true;
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  cleanupTimers();
  if (ws) {
    ws.close();
    ws = null;
  }

  const playerName = getPlayerName();
  lastConnArgs = { roomCode, vsBot, fillBots2v2, shipClass, mapId, playerName };
  intentionalClose = false;

  latestSnapshot = undefined;
  prevSnapshot = undefined;
  mySlot = null;
  myTeam = null;
  prevMyHp = null;
  isDuelOpen = false;
  duelOverlay.hide();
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
        playerName,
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
      const now = performance.now();
      if (lastSnapTime > 0) {
        const dt = now - lastSnapTime;
        if (dt >= 16 && dt <= 200) {
          snapIntervalMs = snapIntervalMs * 0.7 + dt * 0.3;
        }
      }
      prevSnapshot = latestSnapshot;
      latestSnapshot = msg as SnapshotMessage;
      lastSnapTime = now;

      // 1/2: Találati visszajelzés (képernyőrázás + rezgés)
      if (mySlot !== null) {
        const myShip = latestSnapshot.ships.find((s) => s.slot === mySlot);
        if (myShip) {
          if (prevMyHp !== null && myShip.hull < prevMyHp) {
            renderer.addShake(8);
            triggerHaptic(35);
          }
          prevMyHp = myShip.hull;
        }
      }

      // 3: Vizuális párbaj-aréna kezelése
      if (latestSnapshot.phase === 'boarding' && mySlot !== null) {
        const myShip = latestSnapshot.ships.find((s) => s.slot === mySlot);
        const enemy = latestSnapshot.ships.find((s) => myShip && s.team !== myShip.team);
        const boarding = latestSnapshot.boarding;

        if (myShip && enemy) {
          const myHp = boarding ? boarding.hp[myShip.slot === boarding.attackerSlot ? 0 : 1] : myShip.crew;
          const enemyHp = boarding ? boarding.hp[myShip.slot === boarding.attackerSlot ? 1 : 0] : enemy.crew;
          const maxHp = boarding ? boarding.maxHp : 40;

          if (!isDuelOpen) {
            isDuelOpen = true;
            lastDuelRound = boarding ? boarding.round : 0;
            duelOverlay.show(myHp, enemyHp, maxHp, maxHp);
          } else {
            duelOverlay.updateStats(myHp, enemyHp, maxHp, maxHp);

            if (boarding && boarding.round > lastDuelRound) {
              lastDuelRound = boarding.round;
              const text = boarding.lastResult || 'Következő kör!';
              const outcome: 'win' | 'lose' | 'draw' =
                text.includes('döntetlen') || text.includes('Döntetlen')
                  ? 'draw'
                  : text.includes('ellenség') || text.includes('Ellenfél')
                    ? 'lose'
                    : 'win';
              duelOverlay.playExchangeAnimation(outcome, text);
            }
          }
        }
      } else if (isDuelOpen) {
        isDuelOpen = false;
        lastDuelRound = -1;
        duelOverlay.hide();
      }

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

    // 3/2: Automatikus újracsatlakozás (reconnect)
    if (!intentionalClose && lastConnArgs) {
      status = 'Újracsatlakozás...';
      reconnectTimer = window.setTimeout(() => {
        if (!lastConnArgs) return;
        connect(
          lastConnArgs.roomCode,
          lastConnArgs.vsBot,
          lastConnArgs.fillBots2v2,
          lastConnArgs.shipClass,
          lastConnArgs.mapId,
        );
      }, 1500);
    }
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

// --- Mobil érintővezérlés ---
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
      // ignore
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
      renderer.addShake(3);
      triggerHaptic(15);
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

// 3/1: Kliensoldali interpoláció (simább mozgás magasabb pingnél)
function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function getSmoothedSnapshot(): SnapshotMessage | undefined {
  if (!latestSnapshot || !prevSnapshot) return latestSnapshot;
  const alpha = Math.min(1, (performance.now() - lastSnapTime) / snapIntervalMs);
  if (alpha >= 1) return latestSnapshot;

  return {
    ...latestSnapshot,
    ships: latestSnapshot.ships.map((s) => {
      const p = prevSnapshot?.ships.find((ps) => ps.slot === s.slot);
      if (!p) return s;
      return {
        ...s,
        x: p.x + (s.x - p.x) * alpha,
        y: p.y + (s.y - p.y) * alpha,
        heading: lerpAngle(p.heading, s.heading, alpha),
      };
    }),
  };
}

function updateFireButtonCooldown(): void {
  if (!touchFire || !latestSnapshot || mySlot === null) return;
  const myShip = latestSnapshot.ships.find((s) => s.slot === mySlot);
  if (!myShip) return;
  const minCd = Math.min(myShip.portCooldown, myShip.starboardCooldown);
  const readyRatio = minCd <= 0 ? 1 : Math.max(0, 1 - minCd / 2.5);
  touchFire.style.setProperty('--ready', readyRatio.toFixed(2));
  touchFire.classList.toggle('reloading', minCd > 0);
}

function loop(): void {
  requestAnimationFrame(loop);
  updateFireButtonCooldown();
  const autoTarget = isTouchDevice ? getAutoFireSides() : undefined;
  renderer.render(getSmoothedSnapshot(), mySlot, autoTarget);
}

loop();
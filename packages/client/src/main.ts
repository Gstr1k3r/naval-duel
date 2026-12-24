import { SoundEffects } from './audio.js';
import { InputController } from './input.js';
import { getInterpolatedSnapshot } from './interpolation.js';
import { NetworkClient } from './network.js';
import { GameRenderer } from './renderer.js';
import { UIController } from './ui.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

function resizeCanvas(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

const network = new NetworkClient();
const input = new InputController();
const ui = new UIController();
const sfx = new SoundEffects();
const renderer = new GameRenderer(canvas, ctx, sfx);

window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
window.addEventListener('keydown', () => sfx.unlock(), { once: true });

input.attach();

network.onJoined = (msg) => {
  ui.showGame(msg.roomCode, msg.slot);
};

network.onError = (message) => {
  ui.showError(message);
};

function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  // Helyi Vite dev szerverről (pl. 5173) továbbra is a 8080-as backendre csatlakozunk
  if (window.location.port === '5173') {
    const host = window.location.hostname || 'localhost';
    return `${protocol}//${host}:8080`;
  }
  // Éles környezetben ugyanazon a domainen és porton fut a HTTP + WS
  return `${protocol}//${window.location.host}`;
}

ui.onJoin((roomCode, vsBot, fillBots2v2, shipClass) => {
  network.connect(getWebSocketUrl(), roomCode, vsBot, fillBots2v2, shipClass);
});

ui.onRematch(() => {
  network.sendRematch();
});

ui.onDuelMove((move) => {
  network.sendDuelMove(move);
});

ui.onPortUpgrade((upgrade) => {
  network.sendPortUpgrade(upgrade);
});

window.addEventListener('keydown', (e) => {
  const latest = network.snapshots[network.snapshots.length - 1];

  if (latest?.phase === 'boarding') {
    if (e.code === 'Digit1') network.sendDuelMove('strike');
    if (e.code === 'Digit2') network.sendDuelMove('parry');
    if (e.code === 'Digit3') network.sendDuelMove('feint');
    return;
  }

  if (e.code === 'KeyB') {
    network.sendBoard();
  } else if (e.code === 'KeyU') {
    network.sendPortUpgrade('cannon');
  } else if (e.code === 'KeyI') {
    network.sendPortUpgrade('crew');
  } else if (e.code === 'KeyO') {
    network.sendPortUpgrade('repair');
  }
});

function loop(nowMs: number): void {
  if (network.playerId) {
    const outgoing = input.pollForSend(nowMs);
    if (outgoing) {
      network.sendInput(outgoing);
    }
  }

  const latest = network.snapshots[network.snapshots.length - 1];
  ui.updateHud(
    network.status,
    network.pingMs,
    latest,
    input.getInput(),
    network.team,
    network.slot,
  );

  const renderSnapshot = getInterpolatedSnapshot(network.snapshots, Date.now());
  renderer.render(renderSnapshot, network.slot);

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
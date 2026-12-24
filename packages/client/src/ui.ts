import {
  SHIP_CLASSES,
  type DuelMove,
  type MapId,
  type PlayerInput,
  type PortUpgradeType,
  type ShipClass,
} from '@naval-duel/shared';
import type { SnapshotMessage } from './network.js';

export class UIController {
  private readonly lobbyEl = document.getElementById('lobby')!;
  private readonly hudEl = document.getElementById('hud')!;
  private readonly roomInput = document.getElementById('room-code') as HTMLInputElement;
  private readonly shipClassSelect = document.getElementById('ship-class-select') as HTMLSelectElement;
  private readonly mapSelect = document.getElementById('map-select') as HTMLSelectElement;

  private readonly joinBtn = document.getElementById('join-pvp')!;
  private readonly joinBotBtn = document.getElementById('join-1v1-bot')!;
  private readonly joinBot2v2Btn = document.getElementById('join-2v2-bot')!;

  private readonly gameoverEl = document.getElementById('gameover')!;
  private readonly gameoverTitleEl = document.getElementById('gameover-title')!;
  private readonly restartBtn = document.getElementById('restart-btn') as HTMLButtonElement;

  public onJoin(
    callback: (
      roomCode: string,
      vsBot: boolean,
      fillBots2v2: boolean,
      shipClass: ShipClass,
      mapId: MapId,
    ) => void,
  ): void {
    const triggerJoin = (vsBot: boolean, fillBots2v2: boolean) => {
      const code = this.roomInput.value.trim().toUpperCase();
      if (!code) {
        this.showError('Adj meg egy szobakódot.');
        return;
      }

      const rawShip = this.shipClassSelect.value;
      const shipClass: ShipClass =
        rawShip === 'galleon' ? 'galleon' : rawShip === 'frigate' ? 'frigate' : 'sloop';

      const rawMap = this.mapSelect.value;
      const mapId: MapId =
        rawMap === 'reefs' ? 'reefs' : rawMap === 'strait' ? 'strait' : 'open_sea';

      callback(code, vsBot, fillBots2v2, shipClass, mapId);
    };

    this.joinBtn.addEventListener('click', () => triggerJoin(false, false));
    this.joinBotBtn.addEventListener('click', () => triggerJoin(true, false));
    this.joinBot2v2Btn.addEventListener('click', () => triggerJoin(true, true));
  }

  public onRematch(callback: () => void): void {
    this.restartBtn.addEventListener('click', () => {
      this.gameoverEl.style.display = 'none';
      this.hudEl.style.display = 'none';
      this.lobbyEl.style.display = 'flex';
      callback();
    });
  }

  public onDuelMove(_callback: (move: DuelMove) => void): void {
    // Ha később visszakerül a boarding panel a HTML-be, ide köthetők a gombok.
  }

  public onPortUpgrade(_callback: (upgrade: PortUpgradeType) => void): void {
    // Ha később visszakerül a port shop panel a HTML-be, ide köthetők a gombok.
  }

  public showGame(roomCode: string, slot: number): void {
    this.lobbyEl.style.display = 'none';
    this.gameoverEl.style.display = 'none';
    this.hudEl.style.display = 'block';
    this.hudEl.innerHTML = `<b>Szoba:</b> ${roomCode} | <b>Slot:</b> ${slot}`;
  }

  public showError(message: string): void {
    if (message) {
      alert(message);
    }
  }

  public updateHud(
    status: string,
    pingMs: number,
    snapshot: SnapshotMessage | undefined,
    input: PlayerInput,
    myTeam: 0 | 1 | null,
    mySlot: number | null,
  ): void {
    if (!snapshot) {
      this.hudEl.innerHTML = `<b>Állapot:</b> ${status} | <b>Ping:</b> ${pingMs} ms`;
      return;
    }

    const phaseText =
      snapshot.phase === 'countdown'
        ? `indulás (${Math.ceil(snapshot.countdown)})`
        : snapshot.phase;

    const myShip = mySlot !== null ? snapshot.ships.find((s) => s.slot === mySlot) : undefined;
    const shipLine = myShip
      ? `<b>Hajó:</b> ${SHIP_CLASSES[myShip.shipClass].label} | <b>HP:</b> ${Math.round(myShip.hull)}/${SHIP_CLASSES[myShip.shipClass].maxHull} | <b>Vitorla:</b> ${Math.round(myShip.sailHp)}/${SHIP_CLASSES[myShip.shipClass].maxSailHp} | <b>Legénység:</b> ${myShip.crew}/${SHIP_CLASSES[myShip.shipClass].maxCrew} | <b>Arany:</b> ${myShip.gold}g`
      : `<b>Hajód elsüllyedt</b>`;

    const statsLine = snapshot.stats
      ? `<br><b>Meccs:</b> ${snapshot.stats.matchesPlayed} | <b>Arany győzelem:</b> ${snapshot.stats.team0Wins} | <b>Vörös győzelem:</b> ${snapshot.stats.team1Wins}`
      : '';

    this.hudEl.innerHTML =
      `<b>Állapot:</b> ${status} | <b>Fázis:</b> ${phaseText} | <b>Ping:</b> ${pingMs} ms<br>` +
      `${shipLine}<br>` +
      `<b>Irányítás:</b> A/D fordulás • W/S vitorla (${input.sailState}) • Q/E sortűz • 1/2/3 lőszer (${input.ammoType})` +
      statsLine;

    if (snapshot.phase === 'finished') {
      this.gameoverEl.style.display = 'flex';
      if (snapshot.winnerTeam === null) {
        this.gameoverTitleEl.textContent = 'Döntetlen!';
      } else if (snapshot.winnerTeam === myTeam) {
        this.gameoverTitleEl.textContent = 'A csapatod győzött!';
      } else {
        this.gameoverTitleEl.textContent = 'A csapatod vesztett!';
      }
    } else {
      this.gameoverEl.style.display = 'none';
    }
  }
}
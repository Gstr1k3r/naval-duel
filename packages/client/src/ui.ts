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
  private readonly shipClassSelect = document.getElementById('ship-class') as HTMLSelectElement;
  private readonly mapSelect = document.getElementById('map-select') as HTMLSelectElement | null;
  private readonly joinBtn = document.getElementById('join-btn')!;
  private readonly joinBotBtn = document.getElementById('join-bot-btn')!;
  private readonly joinBot2v2Btn = document.getElementById('join-bot-2v2-btn')!;
  private readonly lobbyErrorEl = document.getElementById('lobby-error')!;

  private readonly portShopEl = document.getElementById('port-shop')!;
  private readonly buyCannonBtn = document.getElementById('buy-cannon') as HTMLButtonElement;
  private readonly buyCrewBtn = document.getElementById('buy-crew') as HTMLButtonElement;
  private readonly buyRepairBtn = document.getElementById('buy-repair') as HTMLButtonElement;

  private readonly boardingEl = document.getElementById('boarding')!;
  private readonly duelHpEl = document.getElementById('duel-hp')!;
  private readonly duelTimerEl = document.getElementById('duel-timer')!;
  private readonly duelResultEl = document.getElementById('duel-result')!;
  private readonly strikeBtn = document.getElementById('duel-strike')!;
  private readonly parryBtn = document.getElementById('duel-parry')!;
  private readonly feintBtn = document.getElementById('duel-feint')!;

  private readonly gameoverEl = document.getElementById('gameover')!;
  private readonly winnerTextEl = document.getElementById('winner-text')!;
  private readonly rematchBtn = document.getElementById('rematch-btn') as HTMLButtonElement;
  private readonly rematchStatusEl = document.getElementById('rematch-status')!;

  private readonly statusEl = document.getElementById('hud-status')!;
  private readonly phaseEl = document.getElementById('hud-phase')!;
  private readonly roomEl = document.getElementById('hud-room')!;
  private readonly slotEl = document.getElementById('hud-slot')!;
  private readonly team0El = document.getElementById('hud-team0')!;
  private readonly team1El = document.getElementById('hud-team1')!;
  private readonly goldEl = document.getElementById('hud-gold')!;
  private readonly cannonEl = document.getElementById('hud-cannon')!;
  private readonly statsEl = document.getElementById('hud-stats')!;
  private readonly pingEl = document.getElementById('hud-ping')!;
  private readonly sailEl = document.getElementById('hud-sail')!;
  private readonly ammoEl = document.getElementById('hud-ammo')!;

  private rematchRequested = false;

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

      const rawMap = this.mapSelect?.value ?? 'open_sea';
      const mapId: MapId =
        rawMap === 'reefs' ? 'reefs' : rawMap === 'strait' ? 'strait' : 'open_sea';

      this.showError('');
      callback(code, vsBot, fillBots2v2, shipClass, mapId);
    };

    this.joinBtn.addEventListener('click', () => triggerJoin(false, false));
    this.joinBotBtn.addEventListener('click', () => triggerJoin(true, false));
    this.joinBot2v2Btn.addEventListener('click', () => triggerJoin(true, true));
  }

  public onRematch(callback: () => void): void {
    this.rematchBtn.addEventListener('click', () => {
      if (this.rematchRequested) return;
      this.rematchRequested = true;
      this.rematchBtn.disabled = true;
      this.rematchStatusEl.textContent = 'Várakozás a csapatra...';
      callback();
    });
  }

  public onDuelMove(callback: (move: DuelMove) => void): void {
    this.strikeBtn.addEventListener('click', () => callback('strike'));
    this.parryBtn.addEventListener('click', () => callback('parry'));
    this.feintBtn.addEventListener('click', () => callback('feint'));
  }

  public onPortUpgrade(callback: (upgrade: PortUpgradeType) => void): void {
    this.buyCannonBtn.addEventListener('click', () => callback('cannon'));
    this.buyCrewBtn.addEventListener('click', () => callback('crew'));
    this.buyRepairBtn.addEventListener('click', () => callback('repair'));
  }

  public showGame(roomCode: string, slot: number): void {
    this.lobbyEl.classList.add('hidden');
    this.hudEl.classList.remove('hidden');
    this.roomEl.textContent = roomCode;
    this.slotEl.textContent = `${slot} (${slot % 2 === 0 ? 'Arany' : 'Vörös'})`;
  }

  public showError(message: string): void {
    this.lobbyErrorEl.textContent = message;
  }

  public updateHud(
    status: string,
    pingMs: number,
    snapshot: SnapshotMessage | undefined,
    input: PlayerInput,
    myTeam: 0 | 1 | null,
    mySlot: number | null,
  ): void {
    this.statusEl.textContent = status;
    this.pingEl.textContent = String(pingMs);
    this.sailEl.textContent = String(input.sailState);
    this.ammoEl.textContent = input.ammoType;

    if (!snapshot) return;

    this.phaseEl.textContent =
      snapshot.phase === 'countdown'
        ? `countdown (${Math.ceil(snapshot.countdown)})`
        : snapshot.phase;

    if (snapshot.stats) {
      this.statsEl.textContent = `Ranglista — Meccs: ${snapshot.stats.matchesPlayed} | Arany nyert: ${snapshot.stats.team0Wins} | Vörös nyert: ${snapshot.stats.team1Wins}`;
    }

    const team0Count = snapshot.ships.filter((s) => s.team === 0).length;
    const team1Count = snapshot.ships.filter((s) => s.team === 1).length;
    this.team0El.textContent = String(team0Count);
    this.team1El.textContent = String(team1Count);

    const myShip = mySlot !== null ? snapshot.ships.find((s) => s.slot === mySlot) : undefined;
    if (myShip) {
      this.goldEl.textContent = `${myShip.gold}g`;
      this.cannonEl.textContent = `Lv. ${myShip.cannonLevel}`;

      if (snapshot.phase === 'battle' && myShip.inPort) {
        const cfg = SHIP_CLASSES[myShip.shipClass];
        this.portShopEl.classList.remove('hidden');
        this.buyCannonBtn.disabled = myShip.gold < 100 || myShip.cannonLevel >= 3;
        this.buyCrewBtn.disabled = myShip.gold < 50 || myShip.crew >= cfg.maxCrew;
        this.buyRepairBtn.disabled =
          myShip.gold < 50 || (myShip.hull >= cfg.maxHull && myShip.sailHp >= cfg.maxSailHp);
      } else {
        this.portShopEl.classList.add('hidden');
      }
    } else {
      this.portShopEl.classList.add('hidden');
    }

    if (snapshot.phase === 'boarding' && snapshot.boarding) {
      this.boardingEl.classList.remove('hidden');
      this.duelHpEl.textContent = `Támadó HP: ${snapshot.boarding.hp[0]}  |  Védő HP: ${snapshot.boarding.hp[1]}`;
      this.duelTimerEl.textContent = `Kör ${snapshot.boarding.round} — Hátralévő idő: ${Math.ceil(snapshot.boarding.timer)} mp`;
      this.duelResultEl.textContent = snapshot.boarding.lastResult;
    } else {
      this.boardingEl.classList.add('hidden');
    }

    if (snapshot.phase === 'finished') {
      this.gameoverEl.classList.remove('hidden');
      if (snapshot.winnerTeam === null) {
        this.winnerTextEl.textContent = 'Döntetlen!';
      } else if (snapshot.winnerTeam === myTeam) {
        this.winnerTextEl.textContent = 'A csapatod győzött!';
      } else {
        this.winnerTextEl.textContent = 'A csapatod vesztett!';
      }
    } else {
      this.gameoverEl.classList.add('hidden');
      this.rematchRequested = false;
      this.rematchBtn.disabled = false;
      this.rematchStatusEl.textContent = '';
    }
  }
}
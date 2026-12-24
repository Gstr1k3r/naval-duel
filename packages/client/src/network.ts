import type {
  ClientMessage,
  DuelMove,
  PlayerInput,
  PortUpgradeType,
  ServerMessage,
  ShipClass,
} from '@naval-duel/shared';

export type SnapshotMessage = Extract<ServerMessage, { type: 'snapshot' }>;

export class NetworkClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private seq = 0;

  public playerId: string | null = null;
  public slot: number | null = null;
  public team: 0 | 1 | null = null;
  public roomCode: string | null = null;
  public pingMs = 0;
  public snapshots: SnapshotMessage[] = [];
  public status = 'Nincs kapcsolat';

  public onStatusChange?: (status: string) => void;
  public onJoined?: (msg: Extract<ServerMessage, { type: 'joined' }>) => void;
  public onSnapshot?: (msg: SnapshotMessage) => void;
  public onError?: (message: string) => void;

  public connect(
    url: string,
    roomCode: string,
    vsBot = false,
    fillBots2v2 = false,
    shipClass: ShipClass = 'sloop',
  ): void {
    this.disconnect();
    this.setStatus('Csatlakozás...');

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.setStatus('Csatlakozva');
      this.send({ type: 'join', roomCode, vsBot, fillBots2v2, shipClass });
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping', sentAt: Date.now() });
      }, 1500);
    });

    ws.addEventListener('message', (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'joined':
          this.playerId = msg.playerId;
          this.slot = msg.slot;
          this.team = msg.team;
          this.roomCode = msg.roomCode;
          this.onJoined?.(msg);
          break;
        case 'snapshot':
          this.snapshots.push(msg);
          if (this.snapshots.length > 20) {
            this.snapshots.shift();
          }
          this.onSnapshot?.(msg);
          break;
        case 'pong':
          this.pingMs = Math.max(0, Date.now() - msg.sentAt);
          break;
        case 'error':
          this.onError?.(msg.message);
          break;
      }
    });

    ws.addEventListener('close', () => {
      this.setStatus('Kapcsolat bontva');
      if (this.pingTimer !== null) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
    });

    ws.addEventListener('error', () => {
      this.setStatus('Hálózati hiba');
      this.onError?.('Nem sikerült csatlakozni a szerverhez.');
    });
  }

  public sendInput(input: PlayerInput): void {
    this.seq += 1;
    this.send({ type: 'input', seq: this.seq, input });
  }

  public sendRematch(): void {
    this.send({ type: 'rematch' });
  }

  public sendBoard(): void {
    this.send({ type: 'board' });
  }

  public sendDuelMove(move: DuelMove): void {
    this.send({ type: 'duel_move', move });
  }

  public sendPortUpgrade(upgrade: PortUpgradeType): void {
    this.send({ type: 'port_upgrade', upgrade });
  }

  public disconnect(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.snapshots = [];
    this.playerId = null;
    this.slot = null;
    this.team = null;
    this.roomCode = null;
  }

  private send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private setStatus(status: string): void {
    this.status = status;
    this.onStatusChange?.(status);
  }
}
import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  FIXED_DT,
  type ClientMessage,
  type MapId,
  type ServerMessage,
  type ShipClass,
} from '@naval-duel/shared';
import { computeBotInput, computeBotDuelMove } from './bot.js';
import { MatchSimulation } from './simulation.js';
import type { StatsStore } from './stats.js';

export interface PlayerConnection {
  id: string;
  slot: number;
  team: 0 | 1;
  ws: WebSocket;
}

export class GameRoom {
  public readonly code: string;
  private players: Array<PlayerConnection | null> = [null, null, null, null];
  private botSlots = new Set<number>();
  private rematchVotes = new Set<number>();
  private statsRecordedForMatch = false;
  private readonly sim: MatchSimulation;
  private loopTimer: NodeJS.Timeout | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private botDuelThinkTimer = 0;
  private botLastSubmittedRound = -1;

  constructor(
    code: string,
    private readonly sendFn: (ws: WebSocket, msg: ServerMessage) => void,
    private readonly statsStore: StatsStore,
    mapId: MapId = 'open_sea',
  ) {
    this.code = code;
    this.sim = new MatchSimulation(mapId);
    this.startLoop();
  }

  public addPlayer(
    ws: WebSocket,
    vsBot = false,
    fillBots2v2 = false,
    shipClass: ShipClass = 'sloop',
  ): PlayerConnection | null {
    let freeSlot = -1;
    for (let i = 0; i < 4; i++) {
      if (this.players[i] === null && !this.botSlots.has(i)) {
        freeSlot = i;
        break;
      }
    }
    if (freeSlot === -1) {
      return null;
    }

    const team: 0 | 1 = freeSlot % 2 === 0 ? 0 : 1;
    const player: PlayerConnection = {
      id: randomUUID(),
      slot: freeSlot,
      team,
      ws,
    };
    this.players[freeSlot] = player;
    this.rematchVotes.clear();
    this.statsRecordedForMatch = false;
    this.sim.setPlayer(freeSlot, player.id, shipClass);

    if (fillBots2v2 && freeSlot === 0 && this.botSlots.size === 0) {
      this.spawnBot(1, shipClass === 'sloop' ? 'frigate' : 'sloop');
      this.spawnBot(2, 'sloop');
      this.spawnBot(3, 'galleon');
    } else if (vsBot && freeSlot === 0 && this.players[1] === null && !this.botSlots.has(1)) {
      this.spawnBot(1, shipClass === 'sloop' ? 'frigate' : 'sloop');
    }

    this.sendFn(ws, {
      type: 'joined',
      playerId: player.id,
      slot: player.slot,
      team: player.team,
      roomCode: this.code,
    });

    this.broadcast(this.sim.createSnapshot(this.statsStore.get()));
    return player;
  }

  public removePlayer(playerId: string): void {
    this.rematchVotes.clear();
    const idx = this.players.findIndex((p) => p?.id === playerId);
    if (idx !== -1) {
      this.players[idx] = null;
      this.sim.removePlayer(idx);
    }

    if (this.isEmpty() && this.botSlots.size > 0) {
      for (const bSlot of this.botSlots) {
        this.sim.removePlayer(bSlot);
      }
      this.botSlots.clear();
    }
  }

  public isEmpty(): boolean {
    return this.players.every((p) => p === null);
  }

  public destroy(): void {
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
  }

  public handleMessage(playerId: string, msg: ClientMessage): void {
    const player = this.findPlayer(playerId);
    if (!player) return;

    if (msg.type === 'ping') {
      this.sendFn(player.ws, {
        type: 'pong',
        sentAt: msg.sentAt,
        serverTime: Date.now(),
      });
      return;
    }

    if (msg.type === 'input') {
      this.sim.setInput(player.slot, msg.input);
      return;
    }

    if (msg.type === 'port_upgrade') {
      if (this.sim.buyPortUpgrade(player.slot, msg.upgrade)) {
        this.broadcast(this.sim.createSnapshot(this.statsStore.get()));
      }
      return;
    }

    if (msg.type === 'board') {
      if (this.sim.tryStartBoarding(player.slot)) {
        this.broadcast(this.sim.createSnapshot(this.statsStore.get()));
      }
      return;
    }

    if (msg.type === 'duel_move') {
      this.sim.submitDuelMove(player.slot, msg.move);
      this.broadcast(this.sim.createSnapshot(this.statsStore.get()));
      return;
    }

    if (msg.type === 'rematch' && this.sim.phase === 'finished') {
      this.rematchVotes.add(player.slot);
      for (const bSlot of this.botSlots) {
        this.rematchVotes.add(bSlot);
      }
      const activeHumans = this.players.filter((p): p is PlayerConnection => p !== null);
      if (activeHumans.every((p) => this.rematchVotes.has(p.slot))) {
        this.rematchVotes.clear();
        this.statsRecordedForMatch = false;
        this.sim.resetMatch();
        this.broadcast(this.sim.createSnapshot(this.statsStore.get()));
      }
    }
  }

  public broadcast(msg: ServerMessage): void {
    for (const player of this.players) {
      if (player) {
        this.sendFn(player.ws, msg);
      }
    }
  }

  private spawnBot(slot: number, shipClass: ShipClass): void {
    this.botSlots.add(slot);
    this.sim.setPlayer(slot, `bot-${slot}`, shipClass);
  }

  private startLoop(): void {
    this.lastTime = Date.now();
    this.loopTimer = setInterval(() => {
      const now = Date.now();
      const frameDt = Math.min(0.25, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.accumulator += frameDt;

      let stepped = false;
      while (this.accumulator >= FIXED_DT) {
        if (this.sim.phase === 'battle') {
          for (const bSlot of this.botSlots) {
            const botShip = this.sim.ships[bSlot];
            if (botShip) {
              this.sim.setInput(
                bSlot,
                computeBotInput(botShip, this.sim.ships, this.sim.islands),
              );
            }
          }
        }
        if (this.sim.phase === 'boarding' && this.sim.boarding) {
          const b = this.sim.boarding;
          if (this.botLastSubmittedRound !== b.round) {
            this.botDuelThinkTimer += FIXED_DT;
            if (this.botDuelThinkTimer >= 0.7) {
              this.botDuelThinkTimer = 0;
              this.botLastSubmittedRound = b.round;

              if (this.botSlots.has(b.attackerSlot)) {
                this.sim.submitDuelMove(
                  b.attackerSlot,
                  computeBotDuelMove(b.hp[0], b.maxHp, b.lastMoves[1]),
                );
              }
              if (this.botSlots.has(b.defenderSlot)) {
                this.sim.submitDuelMove(
                  b.defenderSlot,
                  computeBotDuelMove(b.hp[1], b.maxHp, b.lastMoves[0]),
                );
              }
            }
          }
        } else {
          this.botDuelThinkTimer = 0;
          this.botLastSubmittedRound = -1;
        }

        this.sim.step(FIXED_DT);
        if (this.sim.phase === 'finished' && !this.statsRecordedForMatch) {
          this.statsRecordedForMatch = true;
          this.statsStore.recordMatch(this.sim.winnerTeam, this.sim.getTotalGoldLooted());
        }
        this.accumulator -= FIXED_DT;
        stepped = true;
      }

      if (stepped && !this.isEmpty()) {
        this.broadcast(this.sim.createSnapshot(this.statsStore.get()));
      }
    }, 10);
  }

  private findPlayer(playerId: string): PlayerConnection | null {
    return this.players.find((p) => p?.id === playerId) ?? null;
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, GameRoom>();

  constructor(
    private readonly sendFn: (ws: WebSocket, msg: ServerMessage) => void,
    private readonly statsStore: StatsStore,
  ) {}

  public joinRoom(
    roomCode: string,
    ws: WebSocket,
    vsBot: boolean,
    fillBots2v2: boolean,
    shipClass: ShipClass = 'sloop',
    mapId: MapId = 'open_sea',
  ): { room: GameRoom; player: PlayerConnection } | null {
    let room = this.rooms.get(roomCode);
    if (!room) {
      room = new GameRoom(roomCode, this.sendFn, this.statsStore, mapId);
      this.rooms.set(roomCode, room);
    }

    const player = room.addPlayer(ws, vsBot, fillBots2v2, shipClass);
    if (!player) {
      return null;
    }

    return { room, player };
  }

  public getRoom(roomCode: string): GameRoom | undefined {
    return this.rooms.get(roomCode);
  }

  public leaveRoom(roomCode: string, playerId: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    room.removePlayer(playerId);
    if (room.isEmpty()) {
      room.destroy();
      this.rooms.delete(roomCode);
    }
  }
}
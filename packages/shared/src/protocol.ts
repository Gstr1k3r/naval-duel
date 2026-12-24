import type {
  AmmoType,
  BoardingState,
  DuelMove,
  IslandObstacle,
  LootCrate,
  MapId,
  MatchPhase,
  MerchantShip,
  PlayerInput,
  PortUpgradeType,
  ProjectileState,
  ServerStats,
  ShipClass,
  ShipState,
} from './types.js';

export type ClientMessage =
  | {
      type: 'join';
      roomCode: string;
      vsBot?: boolean;
      fillBots2v2?: boolean;
      shipClass?: ShipClass;
      mapId?: MapId;
    }
  | { type: 'input'; seq: number; input: PlayerInput }
  | { type: 'ping'; sentAt: number }
  | { type: 'rematch' }
  | { type: 'board' }
  | { type: 'duel_move'; move: DuelMove }
  | { type: 'port_upgrade'; upgrade: PortUpgradeType };

export type ServerMessage =
  | { type: 'joined'; playerId: string; slot: number; team: 0 | 1; roomCode: string }
  | {
      type: 'snapshot';
      tick: number;
      serverTime: number;
      phase: MatchPhase;
      countdown: number;
      windAngle: number;
      winnerTeam: 0 | 1 | null;
      ships: ShipState[];
      projectiles: ProjectileState[];
      islands: IslandObstacle[];
      loot: LootCrate[];
      merchants: MerchantShip[];
      boarding?: BoardingState;
      stats?: ServerStats;
    }
  | { type: 'pong'; sentAt: number; serverTime: number }
  | { type: 'error'; message: string };

function isAmmoType(value: unknown): value is AmmoType {
  return value === 'round' || value === 'chain' || value === 'grape';
}

function isShipClass(value: unknown): value is ShipClass {
  return value === 'sloop' || value === 'frigate' || value === 'galleon';
}

function isMapId(value: unknown): value is MapId {
  return value === 'open_sea' || value === 'reefs' || value === 'strait';
}

function isDuelMove(value: unknown): value is DuelMove {
  return value === 'strike' || value === 'parry' || value === 'feint';
}

function isPortUpgrade(value: unknown): value is PortUpgradeType {
  return value === 'cannon' || value === 'crew' || value === 'repair';
}

function isPlayerInput(value: unknown): value is PlayerInput {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    (v.turn === -1 || v.turn === 0 || v.turn === 1) &&
    (v.sailState === 0 || v.sailState === 1 || v.sailState === 2) &&
    isAmmoType(v.ammoType) &&
    typeof v.firePort === 'boolean' &&
    typeof v.fireStarboard === 'boolean'
  );
}

export function parseClientMessage(raw: string): ClientMessage | null {
  let parsed: Record<string, unknown>;
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return null;
    parsed = obj as Record<string, unknown>;
  } catch {
    return null;
  }

  switch (parsed.type) {
    case 'join': {
      if (typeof parsed.roomCode !== 'string' || parsed.roomCode.trim().length === 0) {
        return null;
      }
      const msg: Extract<ClientMessage, { type: 'join' }> = {
        type: 'join',
        roomCode: parsed.roomCode.trim().toUpperCase(),
      };
      if (typeof parsed.vsBot === 'boolean') {
        msg.vsBot = parsed.vsBot;
      }
      if (typeof parsed.fillBots2v2 === 'boolean') {
        msg.fillBots2v2 = parsed.fillBots2v2;
      }
      if (isShipClass(parsed.shipClass)) {
        msg.shipClass = parsed.shipClass;
      }
      if (isMapId(parsed.mapId)) {
        msg.mapId = parsed.mapId;
      }
      return msg;
    }
    case 'input':
      if (typeof parsed.seq === 'number' && isPlayerInput(parsed.input)) {
        return { type: 'input', seq: parsed.seq, input: parsed.input };
      }
      return null;
    case 'ping':
      if (typeof parsed.sentAt === 'number') {
        return { type: 'ping', sentAt: parsed.sentAt };
      }
      return null;
    case 'rematch':
      return { type: 'rematch' };
    case 'board':
      return { type: 'board' };
    case 'duel_move':
      if (isDuelMove(parsed.move)) {
        return { type: 'duel_move', move: parsed.move };
      }
      return null;
    case 'port_upgrade':
      if (isPortUpgrade(parsed.upgrade)) {
        return { type: 'port_upgrade', upgrade: parsed.upgrade };
      }
      return null;
    default:
      return null;
  }
}
export type MatchPhase = 'waiting' | 'countdown' | 'battle' | 'boarding' | 'finished';

export type AmmoType = 'round' | 'chain' | 'grape';

export type ShipClass = 'sloop' | 'frigate' | 'galleon';

export type MapId = 'open_sea' | 'reefs' | 'strait';

export type DuelMove = 'strike' | 'parry' | 'feint';

export type LootType = 'gold' | 'repair' | 'crew';

export type PortUpgradeType = 'cannon' | 'crew' | 'repair';

export interface LootCrate {
  id: number;
  type: LootType;
  x: number;
  y: number;
}

export interface MerchantShip {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  hp: number;
  maxHp: number;
  radius: number;
}

export interface BoardingState {
  active: boolean;
  round: number;
  timer: number;
  hp: [number, number];
  maxHp: number;
  attackerSlot: number;
  defenderSlot: number;
  lastMoves: [DuelMove | null, DuelMove | null];
  lastResult: string;
}

export interface PlayerInput {
  turn: -1 | 0 | 1;
  sailState: 0 | 1 | 2;
  ammoType: AmmoType;
  firePort: boolean;
  fireStarboard: boolean;
}

export interface ShipState {
  id: string;
  slot: number;
  team: 0 | 1;
  shipClass: ShipClass;
  x: number;
  y: number;
  heading: number;
  speed: number;
  sailState: 0 | 1 | 2;
  hull: number;
  sailHp: number;
  crew: number;
  gold: number;
  cannonLevel: number;
  inPort: boolean;
  ammoType: AmmoType;
  portCooldown: number;
  starboardCooldown: number;
}

export interface ProjectileState {
  id: number;
  ownerId: string;
  ownerTeam: 0 | 1;
  ammoType: AmmoType;
  damageMult: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export interface IslandObstacle {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface ServerStats {
  matchesPlayed: number;
  team0Wins: number;
  team1Wins: number;
  totalGoldLooted: number;
}

export function createDefaultInput(): PlayerInput {
  return {
    turn: 0,
    sailState: 0,
    ammoType: 'round',
    firePort: false,
    fireStarboard: false,
  };
}
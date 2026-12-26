import type { AmmoType } from './types.js';

export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 1000;

export const TICK_RATE = 20;
export const FIXED_DT = 1 / TICK_RATE;
export const COUNTDOWN_SECONDS = 3;

export const DEFAULT_WIND_ANGLE = Math.floor(Math.random() * 360); // kelet felé fúj
export const DYNAMIC_WIND_ENABLED = true;
export const WIND_TURN_RATE = 0.08;
export const WIND_SHIFT_INTERVAL_MIN = 12;
export const WIND_SHIFT_INTERVAL_MAX = 24;

export const SAIL_SPEED_FACTOR: Record<0 | 1 | 2, number> = {
  0: 0,
  1: 0.55,
  2: 1.0,
};

export const SAIL_TURN_FACTOR: Record<0 | 1 | 2, number> = {
  0: 1.2,
  1: 1.0,
  2: 0.72,
};

export const SHIP_CLASSES = {
  sloop: {
    label: 'Sloop',
    maxSpeed: 165,
    turnRate: 1.95,
    maxHull: 80,
    maxSailHp: 90,
    maxCrew: 40,
    radius: 20,
    cooldownMult: 0.85,
  },
  frigate: {
    label: 'Fregatt',
    maxSpeed: 120,
    turnRate: 1.35,
    maxHull: 135,
    maxSailHp: 115,
    maxCrew: 70,
    radius: 28,
    cooldownMult: 1.15,
  },
  galleon: {
    label: 'Galleon',
    maxSpeed: 95,
    turnRate: 0.95,
    maxHull: 210,
    maxSailHp: 145,
    maxCrew: 110,
    radius: 34,
    cooldownMult: 1.4,
  },
} as const;

export const MAPS = {
  open_sea: {
    label: 'Nyílt tenger',
  },
  reefs: {
    label: 'Zátonyok',
  },
  strait: {
    label: 'Szoros',
  },
} as const;

export const AMMO_CONFIG: Record<
  AmmoType,
  {
    speed: number;
    life: number;
    cooldown: number;
    pellets: number;
    spread: number;
    hitRadius: number;
    hullDamage: number;
    sailDamage: number;
    crewDamage: number;
  }
> = {
  round: {
    speed: 440,
    life: 1.35,
    cooldown: 1.8,
    pellets: 1,
    spread: 0.04,
    hitRadius: 8,
    hullDamage: 18,
    sailDamage: 4,
    crewDamage: 2,
  },
  chain: {
    speed: 380,
    life: 1.25,
    cooldown: 2.1,
    pellets: 1,
    spread: 0.08,
    hitRadius: 11,
    hullDamage: 5,
    sailDamage: 22,
    crewDamage: 1,
  },
  grape: {
    speed: 360,
    life: 0.85,
    cooldown: 2.2,
    pellets: 5,
    spread: 0.34,
    hitRadius: 6,
    hullDamage: 2,
    sailDamage: 1,
    crewDamage: 4,
  },
};
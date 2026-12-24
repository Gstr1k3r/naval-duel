import {
  AMMO_CONFIG,
  COUNTDOWN_SECONDS,
  DEFAULT_WIND_ANGLE,
  DYNAMIC_WIND_ENABLED,
  FIXED_DT,
  SAIL_SPEED_FACTOR,
  SAIL_TURN_FACTOR,
  SHIP_CLASSES,
  WIND_SHIFT_INTERVAL_MAX,
  WIND_SHIFT_INTERVAL_MIN,
  WIND_TURN_RATE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  clamp,
  createDefaultInput,
  getWindSpeedMultiplier,
  normalizeAngle,
  shortestAngleDiff,
  type AmmoType,
  type BoardingState,
  type DuelMove,
  type IslandObstacle,
  type LootCrate,
  type LootType,
  type MapId,
  type MatchPhase,
  type MerchantShip,
  type PlayerInput,
  type PortUpgradeType,
  type ProjectileState,
  type ServerMessage,
  type ServerStats,
  type ShipClass,
  type ShipState,
} from '@naval-duel/shared';

const MAX_SLOTS = 4;

const MAP_ISLANDS: Record<MapId, IslandObstacle[]> = {
  open_sea: [
    { id: 'island-1', x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.32, radius: 95 },
    { id: 'island-2', x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.72, radius: 85 },
    { id: 'island-3', x: WORLD_WIDTH * 0.32, y: WORLD_HEIGHT * 0.22, radius: 60 },
  ],
  reefs: [
    { id: 'reef-1', x: WORLD_WIDTH * 0.36, y: WORLD_HEIGHT * 0.36, radius: 55 },
    { id: 'reef-2', x: WORLD_WIDTH * 0.64, y: WORLD_HEIGHT * 0.36, radius: 55 },
    { id: 'reef-3', x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5, radius: 65 },
    { id: 'reef-4', x: WORLD_WIDTH * 0.36, y: WORLD_HEIGHT * 0.66, radius: 55 },
    { id: 'reef-5', x: WORLD_WIDTH * 0.64, y: WORLD_HEIGHT * 0.66, radius: 55 },
  ],
  strait: [
    { id: 'strait-1', x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.16, radius: 135 },
    { id: 'strait-2', x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.84, radius: 135 },
  ],
};

const REPAIR_ZONES = [
  { x: 110, y: 110, radius: 90 },
  { x: WORLD_WIDTH - 110, y: WORLD_HEIGHT - 110, radius: 90 },
];

export class MatchSimulation {
  public tick = 0;
  public phase: MatchPhase = 'waiting';
  public countdown = COUNTDOWN_SECONDS;
  public windAngle = DEFAULT_WIND_ANGLE;
  public winnerTeam: 0 | 1 | null = null;
  public boarding: BoardingState | null = null;
  public mapId: MapId = 'open_sea';

  public ships: Array<ShipState | null> = [null, null, null, null];
  public projectiles: ProjectileState[] = [];
  public islands: IslandObstacle[] = MAP_ISLANDS.open_sea.map((i) => ({ ...i }));
  public loot: LootCrate[] = [];
  public merchants: MerchantShip[] = [];

  private inputs: PlayerInput[] = [
    createDefaultInput(),
    createDefaultInput(),
    createDefaultInput(),
    createDefaultInput(),
  ];
  private duelMoves: [DuelMove | null, DuelMove | null] = [null, null];
  private nextProjectileId = 1;
  private nextLootId = 1;
  private nextMerchantId = 1;
  private lootSpawnTimer = 6;
  private merchantSpawnTimer = 14;
  private targetWindAngle = DEFAULT_WIND_ANGLE;
  private windShiftTimer = WIND_SHIFT_INTERVAL_MIN;

  constructor(mapId: MapId = 'open_sea') {
    this.setMap(mapId);
  }

  public setMap(mapId: MapId): void {
    this.mapId = mapId;
    const preset = MAP_ISLANDS[mapId] ?? MAP_ISLANDS.open_sea;
    this.islands = preset.map((i) => ({ ...i }));
  }

  public setPlayer(slot: number, playerId: string, shipClass: ShipClass = 'sloop'): void {
    if (slot < 0 || slot >= MAX_SLOTS) return;
    this.ships[slot] = this.createShip(slot, playerId, shipClass);
    this.inputs[slot] = createDefaultInput();
    this.evaluatePhaseOnRosterChange();
  }

  public removePlayer(slot: number): void {
    if (slot < 0 || slot >= MAX_SLOTS) return;
    this.ships[slot] = null;
    this.inputs[slot] = createDefaultInput();
    this.evaluatePhaseOnRosterChange();
  }

  public setInput(slot: number, input: PlayerInput): void {
    if (slot < 0 || slot >= MAX_SLOTS) return;
    this.inputs[slot] = input;
  }

  public resetMatch(): void {
    this.tick = 0;
    this.countdown = COUNTDOWN_SECONDS;
    this.winnerTeam = null;
    this.projectiles = [];
    this.loot = [];
    this.merchants = [];
    this.lootSpawnTimer = 6;
    this.merchantSpawnTimer = 14;
    this.boarding = null;
    this.duelMoves = [null, null];
    this.inputs = [
      createDefaultInput(),
      createDefaultInput(),
      createDefaultInput(),
      createDefaultInput(),
    ];
    this.windAngle = DEFAULT_WIND_ANGLE;
    this.targetWindAngle = DEFAULT_WIND_ANGLE;
    this.windShiftTimer = this.randomWindInterval();

    for (let slot = 0; slot < MAX_SLOTS; slot++) {
      const existing = this.ships[slot];
      if (existing) {
        this.ships[slot] = this.createShip(slot, existing.id, existing.shipClass);
      }
    }

    this.phase = this.hasBothTeams() ? 'countdown' : 'waiting';
  }

  public buyPortUpgrade(slot: number, upgrade: PortUpgradeType): boolean {
    const ship = this.ships[slot];
    if (!ship || !ship.inPort || this.phase !== 'battle') return false;
    const cfg = SHIP_CLASSES[ship.shipClass];

    if (upgrade === 'cannon' && ship.gold >= 100 && ship.cannonLevel < 3) {
      ship.gold -= 100;
      ship.cannonLevel += 1;
      return true;
    }
    if (upgrade === 'crew' && ship.gold >= 50 && ship.crew < cfg.maxCrew) {
      ship.gold -= 50;
      ship.crew = Math.min(cfg.maxCrew, ship.crew + 15);
      return true;
    }
    if (upgrade === 'repair' && ship.gold >= 50) {
      ship.gold -= 50;
      ship.hull = cfg.maxHull;
      ship.sailHp = cfg.maxSailHp;
      return true;
    }
    return false;
  }

  public tryStartBoarding(attackerSlot: number): boolean {
    if (this.phase !== 'battle') return false;
    const attacker = this.ships[attackerSlot];
    if (!attacker || this.isShipDead(attacker)) return false;

    let closestEnemy: ShipState | null = null;
    let closestDist = Infinity;

    for (const ship of this.ships) {
      if (!ship || ship.team === attacker.team || this.isShipDead(ship)) continue;
      const dist = Math.hypot(ship.x - attacker.x, ship.y - attacker.y);
      if (dist <= 140 && dist < closestDist) {
        closestDist = dist;
        closestEnemy = ship;
      }
    }

    if (!closestEnemy) return false;

    this.phase = 'boarding';
    this.projectiles = [];
    this.duelMoves = [null, null];
    this.boarding = {
      active: true,
      round: 1,
      timer: 8,
      hp: [3, 3],
      maxHp: 3,
      attackerSlot: attacker.slot,
      defenderSlot: closestEnemy.slot,
      lastMoves: [null, null],
      lastResult: `Slot ${attacker.slot} csáklyázást indított Slot ${closestEnemy.slot} ellen!`,
    };
    return true;
  }

  public submitDuelMove(slot: number, move: DuelMove): void {
    if (this.phase !== 'boarding' || !this.boarding) return;
    if (slot === this.boarding.attackerSlot) {
      this.duelMoves[0] = move;
    } else if (slot === this.boarding.defenderSlot) {
      this.duelMoves[1] = move;
    } else {
      return;
    }

    if (this.duelMoves[0] !== null && this.duelMoves[1] !== null) {
      this.resolveDuelRound();
    }
  }

  public step(dt: number = FIXED_DT): void {
    this.tick += 1;

    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.phase = 'battle';
      }
      return;
    }

    if (this.phase === 'boarding' && this.boarding) {
      this.boarding.timer -= dt;
      if (this.boarding.timer <= 0) {
        if (this.duelMoves[0] === null) this.duelMoves[0] = 'strike';
        if (this.duelMoves[1] === null) this.duelMoves[1] = 'strike';
        this.resolveDuelRound();
      }
      return;
    }

    if (this.phase !== 'battle') {
      return;
    }

    if (DYNAMIC_WIND_ENABLED) {
      this.updateWind(dt);
    }

    this.updateLoot(dt);
    this.updateMerchants(dt);

    for (let slot = 0; slot < MAX_SLOTS; slot++) {
      const ship = this.ships[slot];
      if (!ship || this.isShipDead(ship)) continue;

      const cfg = SHIP_CLASSES[ship.shipClass];
      const input = this.inputs[slot];
      ship.sailState = input.sailState;
      ship.ammoType = input.ammoType;

      const crewFactor = Math.max(0.4, ship.crew / cfg.maxCrew);
      const turnRate = cfg.turnRate * SAIL_TURN_FACTOR[ship.sailState] * crewFactor;
      ship.heading = normalizeAngle(ship.heading + input.turn * turnRate * dt);

      const windMult = getWindSpeedMultiplier(ship.heading, this.windAngle);
      const sailHpFactor = Math.max(0.25, ship.sailHp / cfg.maxSailHp);
      const targetSpeed =
        cfg.maxSpeed * SAIL_SPEED_FACTOR[ship.sailState] * windMult * sailHpFactor;

      const accel = 4.0;
      ship.speed += (targetSpeed - ship.speed) * Math.min(1, accel * dt);

      ship.x += Math.cos(ship.heading) * ship.speed * dt;
      ship.y += Math.sin(ship.heading) * ship.speed * dt;

      ship.x = clamp(ship.x, cfg.radius, WORLD_WIDTH - cfg.radius);
      ship.y = clamp(ship.y, cfg.radius, WORLD_HEIGHT - cfg.radius);

      ship.inPort = false;
      for (const zone of REPAIR_ZONES) {
        const dx = ship.x - zone.x;
        const dy = ship.y - zone.y;
        if (dx * dx + dy * dy <= zone.radius * zone.radius) {
          ship.inPort = true;
          ship.hull = Math.min(cfg.maxHull, ship.hull + 4 * dt);
          ship.sailHp = Math.min(cfg.maxSailHp, ship.sailHp + 6 * dt);
          break;
        }
      }

      const reloadMult = 1 - (ship.cannonLevel - 1) * 0.12;
      ship.portCooldown = Math.max(0, ship.portCooldown - dt * crewFactor);
      ship.starboardCooldown = Math.max(0, ship.starboardCooldown - dt * crewFactor);

      if (input.firePort && ship.portCooldown <= 0) {
        this.fireBroadside(ship, -1);
        ship.portCooldown = AMMO_CONFIG[ship.ammoType].cooldown * cfg.cooldownMult * reloadMult;
      }

      if (input.fireStarboard && ship.starboardCooldown <= 0) {
        this.fireBroadside(ship, 1);
        ship.starboardCooldown = AMMO_CONFIG[ship.ammoType].cooldown * cfg.cooldownMult * reloadMult;
      }
    }

    this.resolveCollisions();
    this.updateProjectiles(dt);
    this.checkWinCondition();
  }

  public getTotalGoldLooted(): number {
    return this.ships.reduce((sum, s) => sum + (s ? s.gold : 0), 0);
  }

  public createSnapshot(stats?: ServerStats): Extract<ServerMessage, { type: 'snapshot' }> {
    return {
      type: 'snapshot',
      tick: this.tick,
      serverTime: Date.now(),
      phase: this.phase,
      countdown: Number(this.countdown.toFixed(2)),
      windAngle: this.windAngle,
      winnerTeam: this.winnerTeam,
      ships: this.ships.filter((s): s is ShipState => s !== null && !this.isShipDead(s)),
      projectiles: this.projectiles,
      islands: this.islands,
      loot: this.loot,
      merchants: this.merchants,
      boarding: this.boarding ?? undefined,
      stats,
    };
  }

  private isShipDead(ship: ShipState): boolean {
    return ship.hull <= 0 || ship.crew <= 0;
  }

  private hasBothTeams(): boolean {
    const t0 = this.ships.some((s) => s && s.team === 0);
    const t1 = this.ships.some((s) => s && s.team === 1);
    return t0 && t1;
  }

  private updateMerchants(dt: number): void {
    this.merchantSpawnTimer -= dt;
    if (this.merchantSpawnTimer <= 0 && this.merchants.length < 1) {
      const fromLeft = Math.random() < 0.5;
      const startY = 180 + Math.random() * (WORLD_HEIGHT - 360);
      const speed = 55;
      this.merchants.push({
        id: this.nextMerchantId++,
        x: fromLeft ? -40 : WORLD_WIDTH + 40,
        y: startY,
        vx: fromLeft ? speed : -speed,
        vy: 0,
        heading: fromLeft ? 0 : Math.PI,
        hp: 60,
        maxHp: 60,
        radius: 26,
      });
      this.merchantSpawnTimer = 28;
    }

    const alive: MerchantShip[] = [];
    for (const m of this.merchants) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.hp > 0 && m.x > -100 && m.x < WORLD_WIDTH + 100) {
        alive.push(m);
      }
    }
    this.merchants = alive;
  }

  private updateLoot(dt: number): void {
    this.lootSpawnTimer -= dt;
    if (this.lootSpawnTimer <= 0 && this.loot.length < 4) {
      this.spawnLootCrate();
      this.lootSpawnTimer = 9;
    }

    const remaining: LootCrate[] = [];
    for (const crate of this.loot) {
      let picked = false;
      for (const ship of this.ships) {
        if (!ship || this.isShipDead(ship)) continue;
        const cfg = SHIP_CLASSES[ship.shipClass];
        const dx = ship.x - crate.x;
        const dy = ship.y - crate.y;
        const pickDist = cfg.radius + 18;
        if (dx * dx + dy * dy <= pickDist * pickDist) {
          if (crate.type === 'gold') {
            ship.gold += 100;
          } else if (crate.type === 'repair') {
            ship.hull = Math.min(cfg.maxHull, ship.hull + 25);
            ship.sailHp = Math.min(cfg.maxSailHp, ship.sailHp + 25);
          } else if (crate.type === 'crew') {
            ship.crew = Math.min(cfg.maxCrew, ship.crew + 10);
          }
          picked = true;
          break;
        }
      }
      if (!picked) {
        remaining.push(crate);
      }
    }
    this.loot = remaining;
  }

  private spawnLootCrate(): void {
    const types: LootType[] = ['gold', 'repair', 'crew'];
    for (let attempt = 0; attempt < 15; attempt++) {
      const x = 160 + Math.random() * (WORLD_WIDTH - 320);
      const y = 160 + Math.random() * (WORLD_HEIGHT - 320);
      const hitsIsland = this.islands.some(
        (isl) => Math.hypot(x - isl.x, y - isl.y) < isl.radius + 45,
      );
      if (!hitsIsland) {
        this.loot.push({
          id: this.nextLootId++,
          type: types[Math.floor(Math.random() * types.length)],
          x,
          y,
        });
        return;
      }
    }
  }

  private resolveDuelRound(): void {
    if (!this.boarding) return;
    const m0 = this.duelMoves[0] ?? 'strike';
    const m1 = this.duelMoves[1] ?? 'strike';
    this.boarding.lastMoves = [m0, m1];

    if (m0 === m1) {
      this.boarding.lastResult = `Döntetlen kör! (${m0} vs ${m1})`;
    } else if (
      (m0 === 'strike' && m1 === 'feint') ||
      (m0 === 'parry' && m1 === 'strike') ||
      (m0 === 'feint' && m1 === 'parry')
    ) {
      this.boarding.hp[1] = Math.max(0, this.boarding.hp[1] - 1);
      this.boarding.lastResult = `Támadó talált! (${m0} legyőzi: ${m1})`;
    } else {
      this.boarding.hp[0] = Math.max(0, this.boarding.hp[0] - 1);
      this.boarding.lastResult = `Védő talált! (${m1} legyőzi: ${m0})`;
    }

    this.duelMoves = [null, null];
    this.boarding.round += 1;
    this.boarding.timer = 8;

    if (this.boarding.hp[0] <= 0 || this.boarding.hp[1] <= 0) {
      const loserSlot =
        this.boarding.hp[0] <= 0 ? this.boarding.attackerSlot : this.boarding.defenderSlot;
      const loser = this.ships[loserSlot];
      if (loser) {
        loser.crew = 0;
      }
      this.boarding.active = false;
      this.boarding = null;
      this.phase = 'battle';
      this.checkWinCondition();
    }
  }

  private updateWind(dt: number): void {
    this.windShiftTimer -= dt;
    if (this.windShiftTimer <= 0) {
      const delta = (Math.random() - 0.5) * (Math.PI * 1.1);
      this.targetWindAngle = normalizeAngle(this.targetWindAngle + delta);
      this.windShiftTimer = this.randomWindInterval();
    }

    const diff = shortestAngleDiff(this.windAngle, this.targetWindAngle);
    const maxStep = WIND_TURN_RATE * dt;
    if (Math.abs(diff) <= maxStep) {
      this.windAngle = this.targetWindAngle;
    } else {
      this.windAngle = normalizeAngle(this.windAngle + Math.sign(diff) * maxStep);
    }
  }

  private randomWindInterval(): number {
    return (
      WIND_SHIFT_INTERVAL_MIN +
      Math.random() * (WIND_SHIFT_INTERVAL_MAX - WIND_SHIFT_INTERVAL_MIN)
    );
  }

  private resolveCollisions(): void {
    for (const ship of this.ships) {
      if (!ship || this.isShipDead(ship)) continue;
      const radius = SHIP_CLASSES[ship.shipClass].radius;

      for (const island of this.islands) {
        const dx = ship.x - island.x;
        const dy = ship.y - island.y;
        const dist = Math.hypot(dx, dy);
        const minDist = radius + island.radius;

        if (dist < minDist) {
          const nx = dist > 0.0001 ? dx / dist : 1;
          const ny = dist > 0.0001 ? dy / dist : 0;
          const overlap = minDist - dist;

          ship.x += nx * overlap;
          ship.y += ny * overlap;

          if (ship.speed > 35) {
            ship.hull = Math.max(0, ship.hull - 3);
          }
          ship.speed *= 0.35;
        }
      }
    }

    for (let i = 0; i < MAX_SLOTS; i++) {
      const s0 = this.ships[i];
      if (!s0 || this.isShipDead(s0)) continue;
      for (let j = i + 1; j < MAX_SLOTS; j++) {
        const s1 = this.ships[j];
        if (!s1 || this.isShipDead(s1)) continue;

        const dx = s1.x - s0.x;
        const dy = s1.y - s0.y;
        const dist = Math.hypot(dx, dy);
        const minDist = SHIP_CLASSES[s0.shipClass].radius + SHIP_CLASSES[s1.shipClass].radius;

        if (dist < minDist) {
          const nx = dist > 0.0001 ? dx / dist : 1;
          const ny = dist > 0.0001 ? dy / dist : 0;
          const overlap = (minDist - dist) / 2;

          s0.x -= nx * overlap;
          s0.y -= ny * overlap;
          s1.x += nx * overlap;
          s1.y += ny * overlap;

          if (s0.speed > 30 || s1.speed > 30) {
            s0.hull = Math.max(0, s0.hull - 2);
            s1.hull = Math.max(0, s1.hull - 2);
          }
          s0.speed *= 0.5;
          s1.speed *= 0.5;
        }
      }
    }
  }

  private fireBroadside(ship: ShipState, side: -1 | 1): void {
    const cfg = AMMO_CONFIG[ship.ammoType];
    const shipRadius = SHIP_CLASSES[ship.shipClass].radius;
    const broadsideAngle = ship.heading + side * (Math.PI / 2);
    const spawnDist = shipRadius + 4;
    const baseX = ship.x + Math.cos(broadsideAngle) * spawnDist;
    const baseY = ship.y + Math.sin(broadsideAngle) * spawnDist;
    const damageMult = 1 + (ship.cannonLevel - 1) * 0.25;

    for (let i = 0; i < cfg.pellets; i++) {
      const spreadOffset = (Math.random() - 0.5) * cfg.spread;
      const angle = broadsideAngle + spreadOffset;
      const speedJitter = 0.92 + Math.random() * 0.16;

      this.projectiles.push({
        id: this.nextProjectileId++,
        ownerId: ship.id,
        ownerTeam: ship.team,
        ammoType: ship.ammoType,
        damageMult,
        x: baseX,
        y: baseY,
        vx: Math.cos(angle) * cfg.speed * speedJitter,
        vy: Math.sin(angle) * cfg.speed * speedJitter,
        life: cfg.life,
      });
    }
  }

  private updateProjectiles(dt: number): void {
    const remaining: ProjectileState[] = [];

    for (const p of this.projectiles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;

      if (p.life <= 0 || p.x < 0 || p.x > WORLD_WIDTH || p.y < 0 || p.y > WORLD_HEIGHT) {
        continue;
      }

      let hitIsland = false;
      for (const island of this.islands) {
        const dx = p.x - island.x;
        const dy = p.y - island.y;
        if (dx * dx + dy * dy <= island.radius * island.radius) {
          hitIsland = true;
          break;
        }
      }
      if (hitIsland) {
        continue;
      }

      const cfg = AMMO_CONFIG[p.ammoType];
      let hit = false;

      for (const m of this.merchants) {
        if (m.hp <= 0) continue;
        const dx = m.x - p.x;
        const dy = m.y - p.y;
        const hitDist = m.radius + cfg.hitRadius;
        if (dx * dx + dy * dy <= hitDist * hitDist) {
          m.hp = Math.max(0, m.hp - Math.round(cfg.hullDamage * p.damageMult));
          if (m.hp <= 0) {
            const owner = this.ships.find((s) => s?.id === p.ownerId);
            if (owner) owner.gold += 150;
            this.loot.push({
              id: this.nextLootId++,
              type: 'gold',
              x: m.x,
              y: m.y,
            });
          }
          hit = true;
          break;
        }
      }
      if (hit) continue;

      for (const target of this.ships) {
        if (!target || this.isShipDead(target)) continue;
        if (target.id === p.ownerId || target.team === p.ownerTeam) continue;

        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const hitDist = SHIP_CLASSES[target.shipClass].radius + cfg.hitRadius;

        if (dx * dx + dy * dy <= hitDist * hitDist) {
          this.applyDamage(target, p.ammoType, p.damageMult);
          hit = true;
          break;
        }
      }

      if (!hit) {
        remaining.push(p);
      }
    }

    this.projectiles = remaining;
  }

  private applyDamage(target: ShipState, ammoType: AmmoType, mult: number): void {
    const cfg = AMMO_CONFIG[ammoType];
    target.hull = Math.max(0, target.hull - Math.round(cfg.hullDamage * mult));
    target.sailHp = Math.max(0, target.sailHp - Math.round(cfg.sailDamage * mult));
    target.crew = Math.max(0, target.crew - Math.round(cfg.crewDamage * mult));
  }

  private checkWinCondition(): void {
    const t0Alive = this.ships.some((s) => s && s.team === 0 && !this.isShipDead(s));
    const t1Alive = this.ships.some((s) => s && s.team === 1 && !this.isShipDead(s));

    if (!t0Alive || !t1Alive) {
      this.phase = 'finished';
      if (t0Alive && !t1Alive) {
        this.winnerTeam = 0;
      } else if (t1Alive && !t0Alive) {
        this.winnerTeam = 1;
      } else {
        this.winnerTeam = null;
      }
    }
  }

  private evaluatePhaseOnRosterChange(): void {
    if (this.hasBothTeams()) {
      this.resetMatch();
    } else {
      this.phase = 'waiting';
      this.countdown = COUNTDOWN_SECONDS;
      this.winnerTeam = null;
      this.projectiles = [];
      this.loot = [];
      this.merchants = [];
      this.boarding = null;
      this.duelMoves = [null, null];
    }
  }

  private createShip(slot: number, id: string, shipClass: ShipClass): ShipState {
    const cfg = SHIP_CLASSES[shipClass];
    const team: 0 | 1 = slot % 2 === 0 ? 0 : 1;
    const startX = team === 0 ? WORLD_WIDTH * 0.22 : WORLD_WIDTH * 0.78;
    const startY = slot < 2 ? WORLD_HEIGHT * 0.42 : WORLD_HEIGHT * 0.62;
    const startHeading = team === 0 ? 0 : Math.PI;

    return {
      id,
      slot,
      team,
      shipClass,
      x: startX,
      y: startY,
      heading: startHeading,
      speed: 0,
      sailState: 0,
      hull: cfg.maxHull,
      sailHp: cfg.maxSailHp,
      crew: cfg.maxCrew,
      gold: 0,
      cannonLevel: 1,
      inPort: false,
      ammoType: 'round',
      portCooldown: 0,
      starboardCooldown: 0,
    };
  }
}
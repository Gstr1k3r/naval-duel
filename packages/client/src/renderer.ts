import {
  SHIP_CLASSES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getWindSpeedMultiplier,
  type IslandObstacle,
  type LootCrate,
  type MerchantShip,
  type ProjectileState,
  type ShipState,
} from '@naval-duel/shared';
import type { SoundEffects } from './audio.js';
import type { SnapshotMessage } from './network.js';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface WakeDot {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

const REPAIR_ZONES = [
  { x: 110, y: 110, radius: 90, label: 'KIKÖTŐ (JAVÍTÁS)' },
  { x: WORLD_WIDTH - 110, y: WORLD_HEIGHT - 110, radius: 90, label: 'KIKÖTŐ (JAVÍTÁS)' },
];

export class GameRenderer {
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private wakes: WakeDot[] = [];
  private shakeTime = 0;
  private shakeIntensity = 0;
  private lastFrameMs = 0;
  private windOffsetX = 0;
  private windOffsetY = 0;
  private wakeTimer = 0;
  private shipTrails = new Map<number, Array<{ x: number; y: number }>>();
  private projectileTrails = new Map<number, Array<{ x: number; y: number }>>();

  private prevShipStats = new Map<
    string,
    { hull: number; sailHp: number; crew: number; gold: number; portCd: number; starCd: number }
  >();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ctx: CanvasRenderingContext2D,
    private readonly sfx?: SoundEffects,
  ) {}

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(14, this.shakeIntensity + amount);
  }

  public render(
    snapshot: SnapshotMessage | undefined,
    mySlot: number | null,
    autoTarget?: { port: boolean; starboard: boolean },
  ): void {
    const nowMs = performance.now();
    const dt = this.lastFrameMs > 0 ? Math.min(0.05, (nowMs - this.lastFrameMs) / 1000) : 0.016;
    this.lastFrameMs = nowMs;

    const { ctx, canvas } = this;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;

    ctx.fillStyle = '#082032';
    ctx.fillRect(0, 0, w, h);

    if (!snapshot) {
      return;
    }

    this.detectEffects(snapshot);
    this.updateEffects(dt);
    this.windOffsetX = (this.windOffsetX + Math.cos(snapshot.windAngle) * 90 * dt) % WORLD_WIDTH;
    this.windOffsetY = (this.windOffsetY + Math.sin(snapshot.windAngle) * 90 * dt) % WORLD_HEIGHT;

    this.wakeTimer += dt;
    if (this.wakeTimer >= 0.06) {
      this.wakeTimer = 0;
      for (const ship of snapshot.ships) {
        if (ship.speed > 18) {
          const bx = ship.x - Math.cos(ship.heading) * 26;
          const by = ship.y - Math.sin(ship.heading) * 26;
          this.wakes.push({
            x: bx + (Math.random() - 0.5) * 8,
            y: by + (Math.random() - 0.5) * 8,
            radius: 4 + Math.random() * 3,
            life: 1.1,
            maxLife: 1.1,
          });
        }
      }
    }

    const padding = 24;
    const scale = Math.min((w - padding * 2) / WORLD_WIDTH, (h - padding * 2) / WORLD_HEIGHT);
    const offsetX = (w - WORLD_WIDTH * scale) / 2;
    const offsetY = (h - WORLD_HEIGHT * scale) / 2;

    // Képernyőrázás (screen shake) kombinálva a régi shakeTime-mal és az új addShake()-kel
    const baseShake = this.shakeTime > 0 ? 7 * (this.shakeTime / 0.18) : 0;
    const totalShake = Math.max(baseShake, this.shakeIntensity);
    const shakeX = totalShake > 0.2 ? (Math.random() - 0.5) * totalShake : 0;
    const shakeY = totalShake > 0.2 ? (Math.random() - 0.5) * totalShake : 0;
    this.shakeIntensity = this.shakeIntensity > 0.2 ? this.shakeIntensity * 0.85 : 0;

    ctx.save();
    ctx.translate(offsetX + shakeX, offsetY + shakeY);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#0e3554';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    this.drawGrid(ctx);
    this.drawWindStreaks(ctx, snapshot.windAngle);
    this.drawRepairZones(ctx);

    ctx.strokeStyle = '#3b82b6';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    for (const island of snapshot.islands) {
      this.drawIsland(ctx, island);
    }

    for (const crate of snapshot.loot) {
      this.drawLootCrate(ctx, crate);
    }

    for (const merchant of snapshot.merchants) {
      this.drawMerchant(ctx, merchant);
    }

    for (const wk of this.wakes) {
      const alpha = Math.max(0, wk.life / wk.maxLife) * 0.35;
      ctx.fillStyle = `rgba(224, 242, 254, ${alpha})`;
      ctx.beginPath();
      ctx.arc(wk.x, wk.y, wk.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (snapshot.phase === 'battle' && mySlot !== null) {
      const myShip = snapshot.ships.find((s) => s.slot === mySlot);
      if (myShip) {
        for (const other of snapshot.ships) {
          if (other.team === myShip.team) continue;
          const dist = Math.hypot(other.x - myShip.x, other.y - myShip.y);
          if (dist <= 140) {
            ctx.save();
            ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(myShip.x, myShip.y);
            ctx.lineTo(other.x, other.y);
            ctx.stroke();
            ctx.setLineDash([]);

            const mx = (myShip.x + other.x) / 2;
            const my = (myShip.y + other.y) / 2 - 20;
            ctx.fillStyle = '#fde047';
            ctx.font = 'bold 14px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('[B] Csáklyázás!', mx, my);
            ctx.restore();
            break;
          }
        }
      }
    }

    // 1/3: Ágyúgolyó-csóva
    const activeProjIds = new Set<number>();
    for (const p of snapshot.projectiles) {
      activeProjIds.add(p.id);
      let pTrail = this.projectileTrails.get(p.id);
      if (!pTrail) {
        pTrail = [];
        this.projectileTrails.set(p.id, pTrail);
      }
      pTrail.push({ x: p.x, y: p.y });
      if (pTrail.length > 6) pTrail.shift();

      if (pTrail.length > 1) {
        ctx.save();
        ctx.strokeStyle =
          p.ammoType === 'chain'
            ? 'rgba(56, 189, 248, 0.45)'
            : p.ammoType === 'grape'
              ? 'rgba(251, 191, 36, 0.45)'
              : 'rgba(255, 220, 150, 0.45)';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        pTrail.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.restore();
      }

      this.drawProjectile(ctx, p);
    }
    // Régi lövedék-nyomvonalak takarítása
    for (const id of this.projectileTrails.keys()) {
      if (!activeProjIds.has(id)) {
        this.projectileTrails.delete(id);
      }
    }

    // 1/3: Vízbarázda a hajók mögött + hajók kirajzolása
    for (const ship of snapshot.ships) {
      let trail = this.shipTrails.get(ship.slot);
      if (!trail) {
        trail = [];
        this.shipTrails.set(ship.slot, trail);
      }
      const last = trail[trail.length - 1];
      if (!last || Math.hypot(ship.x - last.x, ship.y - last.y) > 8) {
        trail.push({ x: ship.x, y: ship.y });
        if (trail.length > 18) trail.shift();
      }
      if (trail.length > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(220, 242, 255, 0.22)';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        trail.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.restore();
      }

      this.drawShip(
        ctx,
        ship,
        ship.slot === mySlot,
        snapshot.windAngle,
        ship.slot === mySlot ? autoTarget : undefined,
      );
    }

    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const ft of this.floatingTexts) {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    const isMobile = w <= 900 || window.matchMedia('(pointer: coarse)').matches;

    if (isMobile) {
      const mapW = 112;
      const mapH = 70;
      this.drawWindCompass(ctx, w - 48, 48, snapshot.windAngle);
      this.drawMinimap(ctx, w - mapW - 10, 96, mapW, mapH, snapshot, mySlot);
    } else {
      this.drawWindCompass(ctx, w - 64, 64, snapshot.windAngle);
      this.drawMinimap(ctx, 16, h - 116, 160, 100, snapshot, mySlot);
    }
  }

  private drawMerchant(ctx: CanvasRenderingContext2D, m: MerchantShip): void {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.save();
    ctx.rotate(m.heading);

    ctx.beginPath();
    ctx.moveTo(28, 0);
    ctx.lineTo(12, 16);
    ctx.lineTo(-24, 14);
    ctx.lineTo(-28, 0);
    ctx.lineTo(-24, -14);
    ctx.lineTo(12, -16);
    ctx.closePath();

    ctx.fillStyle = '#a16207';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fde047';
    ctx.stroke();

    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(2, -18);
    ctx.quadraticCurveTo(10, 0, 2, 18);
    ctx.stroke();

    ctx.restore();

    this.drawBar(ctx, -22, -32, 44, 4, m.hp / m.maxHp, '#facc15');
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KERESKEDŐ (150g)', 0, -37);
    ctx.restore();
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    snapshot: SnapshotMessage,
    mySlot: number | null,
  ): void {
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = 'rgba(6, 20, 32, 0.82)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2b648f';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, w, h);

    const sx = w / WORLD_WIDTH;
    const sy = h / WORLD_HEIGHT;

    for (const z of REPAIR_ZONES) {
      ctx.fillStyle = 'rgba(74, 222, 128, 0.35)';
      ctx.beginPath();
      ctx.arc(z.x * sx, z.y * sy, z.radius * sx, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const isl of snapshot.islands) {
      ctx.fillStyle = '#a88c52';
      ctx.beginPath();
      ctx.arc(isl.x * sx, isl.y * sy, Math.max(2, isl.radius * sx), 0, Math.PI * 2);
      ctx.fill();
    }

    for (const c of snapshot.loot) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(c.x * sx - 2, c.y * sy - 2, 4, 4);
    }

    for (const m of snapshot.merchants) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(m.x * sx, m.y * sy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const s of snapshot.ships) {
      ctx.fillStyle = s.team === 0 ? '#facc15' : '#f87171';
      ctx.beginPath();
      ctx.arc(s.x * sx, s.y * sy, s.slot === mySlot ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (s.slot === mySlot) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawLootCrate(ctx: CanvasRenderingContext2D, crate: LootCrate): void {
    ctx.save();
    ctx.translate(crate.x, crate.y);

    const color =
      crate.type === 'gold' ? '#facc15' : crate.type === 'repair' ? '#4ade80' : '#38bdf8';
    const label =
      crate.type === 'gold' ? '100g' : crate.type === 'repair' ? '+HP' : '+LEG';

    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.fillRect(-10, -10, 20, 20);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.strokeRect(-10, -10, 20, 20);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, 3);

    ctx.restore();
  }

  private drawRepairZones(ctx: CanvasRenderingContext2D): void {
    for (const zone of REPAIR_ZONES) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(zone.x, zone.y, zone.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(74, 222, 128, 0.10)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(134, 239, 172, 0.85)';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(zone.label, zone.x, zone.y + 4);
      ctx.restore();
    }
  }

  private detectEffects(snapshot: SnapshotMessage): void {
    for (const ship of snapshot.ships) {
      const prev = this.prevShipStats.get(ship.id);
      if (prev) {
        if (ship.portCooldown > prev.portCd + 0.5) {
          this.spawnMuzzleFlash(ship, -1);
          this.sfx?.playCannon();
        }
        if (ship.starboardCooldown > prev.starCd + 0.5) {
          this.spawnMuzzleFlash(ship, 1);
          this.sfx?.playCannon();
        }

        if (ship.gold > prev.gold) {
          this.spawnHitEffect(ship.x, ship.y, `+${ship.gold - prev.gold}g`, '#facc15');
        }

        const hullDiff = prev.hull - ship.hull;
        const sailDiff = prev.sailHp - ship.sailHp;
        const crewDiff = prev.crew - ship.crew;

        if (hullDiff > 0) {
          this.spawnHitEffect(ship.x, ship.y, `-${Math.round(hullDiff)}`, '#f87171');
          this.shakeTime = 0.18;
          this.sfx?.playHit();
        } else if (sailDiff > 0) {
          this.spawnHitEffect(ship.x, ship.y, `-${Math.round(sailDiff)} vitorla`, '#38bdf8');
          this.shakeTime = 0.12;
          this.sfx?.playHit();
        } else if (crewDiff > 0) {
          this.spawnHitEffect(ship.x, ship.y, `-${Math.round(crewDiff)} leg.`, '#fbbf24');
          this.shakeTime = 0.12;
          this.sfx?.playHit();
        }
      }

      this.prevShipStats.set(ship.id, {
        hull: ship.hull,
        sailHp: ship.sailHp,
        crew: ship.crew,
        gold: ship.gold,
        portCd: ship.portCooldown,
        starCd: ship.starboardCooldown,
      });
    }
  }

  private spawnMuzzleFlash(ship: ShipState, side: -1 | 1): void {
    const angle = ship.heading + side * (Math.PI / 2);
    const sx = ship.x + Math.cos(angle) * 26;
    const sy = ship.y + Math.sin(angle) * 26;

    for (let i = 0; i < 6; i++) {
      const a = angle + (Math.random() - 0.5) * 0.6;
      const spd = 40 + Math.random() * 70;
      this.particles.push({
        x: sx,
        y: sy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.35,
        maxLife: 0.35,
        radius: 4 + Math.random() * 4,
        color: i % 2 === 0 ? '#fde047' : '#e2e8f0',
      });
    }
  }

  private spawnHitEffect(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({
      x: x + (Math.random() - 0.5) * 24,
      y: y - 48,
      text,
      color,
      life: 0.9,
      maxLife: 0.9,
    });

    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 30 + Math.random() * 80;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.4,
        maxLife: 0.4,
        radius: 3 + Math.random() * 3,
        color: i % 2 === 0 ? color : '#bae6fd',
      });
    }
  }

  private updateEffects(dt: number): void {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    this.particles = this.particles.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      return p.life > 0;
    });

    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.y -= 36 * dt;
      ft.life -= dt;
      return ft.life > 0;
    });

    this.wakes = this.wakes.filter((wk) => {
      wk.radius += 10 * dt;
      wk.life -= dt;
      return wk.life > 0;
    });
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    const step = 100;

    ctx.beginPath();
    for (let x = step; x < WORLD_WIDTH; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_HEIGHT);
    }
    for (let y = step; y < WORLD_HEIGHT; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_WIDTH, y);
    }
    ctx.stroke();
  }

  private drawWindStreaks(ctx: CanvasRenderingContext2D, windAngle: number): void {
    const count = 24;

    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.16)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';

    for (let i = 0; i < count; i++) {
      const baseX = (i * 397) % WORLD_WIDTH;
      const baseY = (i * 613) % WORLD_HEIGHT;

      const x = (((baseX + this.windOffsetX) % WORLD_WIDTH) + WORLD_WIDTH) % WORLD_WIDTH;
      const y = (((baseY + this.windOffsetY) % WORLD_HEIGHT) + WORLD_HEIGHT) % WORLD_HEIGHT;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(windAngle);
      ctx.beginPath();
      ctx.moveTo(-21, 0);
      ctx.lineTo(21, 0);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawIsland(ctx: CanvasRenderingContext2D, island: IslandObstacle): void {
    ctx.save();
    ctx.translate(island.x, island.y);

    ctx.beginPath();
    ctx.arc(0, 0, island.radius + 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, island.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#d6b97c';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#a88c52';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(-6, -4, island.radius * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = '#3f6e44';
    ctx.fill();

    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, p: ProjectileState): void {
    ctx.save();
    ctx.beginPath();
    const radius = p.ammoType === 'chain' ? 6 : p.ammoType === 'grape' ? 4 : 5;
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);

    if (p.ammoType === 'chain') {
      ctx.fillStyle = '#38bdf8';
    } else if (p.ammoType === 'grape') {
      ctx.fillStyle = '#fbbf24';
    } else {
      ctx.fillStyle = '#f8fafc';
    }

    ctx.fill();
    ctx.restore();
  }

  private drawShip(
    ctx: CanvasRenderingContext2D,
    ship: ShipState,
    isMine: boolean,
    windAngle: number,
    autoTarget?: { port: boolean; starboard: boolean },
  ): void {
    const cfg = SHIP_CLASSES[ship.shipClass];
    const sizeScale =
      ship.shipClass === 'galleon' ? 1.42 : ship.shipClass === 'frigate' ? 1.18 : 0.92;

    ctx.save();
    ctx.translate(ship.x, ship.y);

    // Saját hajó körül halvány szélirány-gyűrű (zöld=hátszél, sárga=oldal, piros=szembeszél)
    if (isMine) {
      const mult = getWindSpeedMultiplier(ship.heading, windAngle);
      const ringColor =
        mult >= 1.02
          ? 'rgba(74, 222, 128, 0.35)'
          : mult >= 0.75
            ? 'rgba(250, 204, 21, 0.32)'
            : 'rgba(248, 113, 113, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, cfg.radius + 16, 0, Math.PI * 2);
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    ctx.save();
    ctx.rotate(ship.heading);

    if (isMine) {
      const showPort = autoTarget ? autoTarget.port : true;
      const showStarboard = autoTarget ? autoTarget.starboard : true;

      if (showPort) {
        this.drawFiringArc(ctx, -Math.PI / 2, ship.portCooldown <= 0);
      }
      if (showStarboard) {
        this.drawFiringArc(ctx, Math.PI / 2, ship.starboardCooldown <= 0);
      }
    }

    ctx.scale(sizeScale, sizeScale);

    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.lineTo(10, 14);
    ctx.lineTo(-24, 12);
    ctx.lineTo(-28, 0);
    ctx.lineTo(-24, -12);
    ctx.lineTo(10, -14);
    ctx.closePath();

    ctx.fillStyle = ship.team === 0 ? '#d9a441' : '#c94c4c';
    ctx.fill();
    ctx.lineWidth = isMine ? 3 : 2;
    ctx.strokeStyle = isMine ? '#ffffff' : '#1b1b1b';
    ctx.stroke();

    if (ship.sailState > 0) {
      const sailWidth = ship.sailState === 1 ? 18 : 30;
      ctx.strokeStyle = '#f5f5f5';
      ctx.lineWidth = ship.sailState === 1 ? 4 : 6;
      ctx.beginPath();
      ctx.moveTo(4, -sailWidth);
      ctx.quadraticCurveTo(12, 0, 4, sailWidth);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#aaaaaa';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(2, -10);
      ctx.lineTo(2, 10);
      ctx.stroke();
    }

    ctx.restore();

    const barW = 54;
    const barX = -barW / 2;
    this.drawBar(ctx, barX, -42, barW, 5, ship.hull / cfg.maxHull, '#4ade80');
    this.drawBar(ctx, barX, -35, barW, 3, ship.sailHp / cfg.maxSailHp, '#38bdf8');
    this.drawBar(ctx, barX, -30, barW, 3, ship.crew / cfg.maxCrew, '#fbbf24');

    // 2/3: Saját név a hajó fölé
    const displayName = (ship as { name?: string }).name || `Slot ${ship.slot + 1}`;
    ctx.fillStyle = isMine ? '#fde047' : '#f3e6c8';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(displayName, 0, ship.gold > 0 ? -60 : -48);

    if (ship.gold > 0) {
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${ship.gold}g`, 0, -48);
    }

    ctx.restore();
  }

  private drawFiringArc(ctx: CanvasRenderingContext2D, centerAngle: number, ready: boolean): void {
    const spread = 0.28;
    const innerR = 32;
    const outerR = 160;

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, outerR, centerAngle - spread, centerAngle + spread);
    ctx.arc(0, 0, innerR, centerAngle + spread, centerAngle - spread, true);
    ctx.closePath();

    ctx.fillStyle = ready ? 'rgba(74, 222, 128, 0.14)' : 'rgba(248, 113, 113, 0.06)';
    ctx.fill();
    ctx.strokeStyle = ready ? 'rgba(74, 222, 128, 0.35)' : 'rgba(248, 113, 113, 0.15)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  private drawBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    ratio: number,
    color: string,
  ): void {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, Math.min(1, ratio)), h);
  }

  private drawWindCompass(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    windAngle: number,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);

    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 20, 32, 0.78)';
    ctx.fill();
    ctx.strokeStyle = '#2b648f';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    ctx.rotate(windAngle);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(-10, -9);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-10, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const deg = Math.round(((windAngle * 180) / Math.PI + 360) % 360);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${deg}°`, 0, 29);

    ctx.restore();
  }
}
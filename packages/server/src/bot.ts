import {
  SHIP_CLASSES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  shortestAngleDiff,
  type IslandObstacle,
  type PlayerInput,
  type ShipState,
} from '@naval-duel/shared';

const REPAIR_ZONES = [
  { x: 110, y: 110 },
  { x: WORLD_WIDTH - 110, y: WORLD_HEIGHT - 110 },
];

export function computeBotInput(
  bot: ShipState,
  allShips: Array<ShipState | null>,
  islands: IslandObstacle[],
): PlayerInput {
  const cfg = SHIP_CLASSES[bot.shipClass];
  const lowHull = bot.hull / cfg.maxHull < 0.4;

  // Legközelebbi élő ellenség keresése
  let target: ShipState | null = null;
  let closestDist = Infinity;
  for (const s of allShips) {
    if (!s || s.team === bot.team || s.hull <= 0 || s.crew <= 0) continue;
    const d = Math.hypot(s.x - bot.x, s.y - bot.y);
    if (d < closestDist) {
      closestDist = d;
      target = s;
    }
  }

  let desiredAngle = bot.heading;
  let sailState: 0 | 1 | 2 = 2;

  if (lowHull) {
    // Ha sérült, irány a legközelebbi kikötő javítani
    let bestPort = REPAIR_ZONES[0];
    let bestDist = Infinity;
    for (const p of REPAIR_ZONES) {
      const d = Math.hypot(p.x - bot.x, p.y - bot.y);
      if (d < bestDist) {
        bestDist = d;
        bestPort = p;
      }
    }
    desiredAngle = Math.atan2(bestPort.y - bot.y, bestPort.x - bot.x);
    sailState = bestDist < 90 ? 0 : 2;
  } else if (target) {
    desiredAngle = Math.atan2(target.y - bot.y, target.x - bot.x);
    if (closestDist < 340) {
      const portAngle = desiredAngle - Math.PI / 2;
      const starAngle = desiredAngle + Math.PI / 2;
      const diffPort = Math.abs(shortestAngleDiff(bot.heading, portAngle));
      const diffStar = Math.abs(shortestAngleDiff(bot.heading, starAngle));
      desiredAngle = diffPort <= diffStar ? portAngle : starAngle;
      sailState = 1;
    }
  }

  // Szigetek elkerülése
  for (const island of islands) {
    const dx = bot.x - island.x;
    const dy = bot.y - island.y;
    const dist = Math.hypot(dx, dy);
    const safeDist = island.radius + cfg.radius + 110;
    if (dist < safeDist) {
      desiredAngle = Math.atan2(dy, dx);
      break;
    }
  }

  // Pályaszél elkerülése
  const margin = 150;
  if (
    bot.x < margin ||
    bot.x > WORLD_WIDTH - margin ||
    bot.y < margin ||
    bot.y > WORLD_HEIGHT - margin
  ) {
    desiredAngle = Math.atan2(WORLD_HEIGHT / 2 - bot.y, WORLD_WIDTH / 2 - bot.x);
  }

  const angleDiff = shortestAngleDiff(bot.heading, desiredAngle);
  const turn: -1 | 0 | 1 = angleDiff > 0.14 ? 1 : angleDiff < -0.14 ? -1 : 0;

  let firePort = false;
  let fireStarboard = false;
  let ammoType: PlayerInput['ammoType'] = 'round';

  if (target) {
    const angleToTarget = Math.atan2(target.y - bot.y, target.x - bot.x);
    const relToTarget = shortestAngleDiff(bot.heading, angleToTarget);
    const inRange = closestDist <= 540;

    firePort =
      inRange && bot.portCooldown <= 0 && relToTarget < -1.05 && relToTarget > -2.1;
    fireStarboard =
      inRange && bot.starboardCooldown <= 0 && relToTarget > 1.05 && relToTarget < 2.1;

    ammoType = closestDist < 220 ? 'grape' : target.sailHp > 50 ? 'chain' : 'round';
  }

  return {
    turn,
    sailState,
    ammoType,
    firePort,
    fireStarboard,
  };
}

export function computeBotDuelMove(
  myHp: number,
  maxHp: number,
  enemyLastMove: 'strike' | 'parry' | 'feint' | null,
): 'strike' | 'parry' | 'feint' {
  const hpRatio = maxHp > 0 ? myHp / maxHp : 1;
  const r = Math.random();

  // Kevés HP-nál óvatosabb (több hárítás)
  if (hpRatio < 0.35 && r < 0.5) {
    return 'parry';
  }

  // Ha ismerjük az ellenfél előző lépését, 45% eséllyel kontrázza
  if (enemyLastMove && r < 0.45) {
    if (enemyLastMove === 'strike') return 'parry';
    if (enemyLastMove === 'parry') return 'feint';
    return 'strike';
  }

  const moves = ['strike', 'parry', 'feint'] as const;
  return moves[Math.floor(Math.random() * moves.length)];
}
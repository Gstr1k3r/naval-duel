export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function shortestAngleDiff(from: number, to: number): number {
  return normalizeAngle(to - from);
}

/**
 * Szélirányból számított sebességszorzó:
 * hátszél: ~1.15, oldalszél: ~0.95, szembeszél: ~0.42
 */
export function getWindSpeedMultiplier(heading: number, windAngle: number): number {
  const diff = Math.abs(shortestAngleDiff(heading, windAngle));
  const alignment = Math.cos(diff); // 1 = hátszél, 0 = oldalszél, -1 = szembeszél
  if (alignment >= 0) {
    return 0.95 + alignment * 0.2;
  }
  return 0.95 + alignment * 0.53;
}
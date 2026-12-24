import { shortestAngleDiff } from '@naval-duel/shared';
import type { SnapshotMessage } from './network.js';

const INTERPOLATION_DELAY_MS = 100;

export function getInterpolatedSnapshot(
  snapshots: SnapshotMessage[],
  nowMs: number,
): SnapshotMessage | undefined {
  if (snapshots.length === 0) return undefined;
  if (snapshots.length === 1) return snapshots[0];

  const renderTime = nowMs - INTERPOLATION_DELAY_MS;
  let prev = snapshots[0];
  let next = snapshots[snapshots.length - 1];

  for (let i = snapshots.length - 1; i >= 1; i--) {
    const a = snapshots[i - 1];
    const b = snapshots[i];
    if (a.serverTime <= renderTime && renderTime <= b.serverTime) {
      prev = a;
      next = b;
      break;
    }
  }

  const span = Math.max(1, next.serverTime - prev.serverTime);
  const t = Math.max(0, Math.min(1, (renderTime - prev.serverTime) / span));

  const ships = next.ships.map((nShip) => {
    const pShip = prev.ships.find((s) => s.id === nShip.id);
    if (!pShip) return nShip;
    return {
      ...nShip,
      x: pShip.x + (nShip.x - pShip.x) * t,
      y: pShip.y + (nShip.y - pShip.y) * t,
      heading: pShip.heading + shortestAngleDiff(pShip.heading, nShip.heading) * t,
    };
  });

  return {
    ...next,
    ships,
  };
}
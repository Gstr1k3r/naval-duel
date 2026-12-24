import { describe, expect, it } from 'vitest';
import { clamp, getWindSpeedMultiplier, normalizeAngle, shortestAngleDiff } from './math.js';

describe('math utilities', () => {
  it('clamp limits values to range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it('normalizeAngle keeps angle within [-PI, PI]', () => {
    expect(Math.abs(normalizeAngle(Math.PI * 3) - Math.PI)).toBeLessThan(1e-6);
    expect(Math.abs(normalizeAngle(-Math.PI * 3) + Math.PI)).toBeLessThan(1e-6);
  });

  it('shortestAngleDiff picks shortest path across wrap-around', () => {
    const diff = shortestAngleDiff(Math.PI - 0.1, -Math.PI + 0.1);
    expect(Math.abs(diff - 0.2)).toBeLessThan(1e-6);
  });

  it('getWindSpeedMultiplier favors tailwind over headwind', () => {
    const tail = getWindSpeedMultiplier(0, 0);
    const cross = getWindSpeedMultiplier(Math.PI / 2, 0);
    const head = getWindSpeedMultiplier(Math.PI, 0);
    expect(tail).toBeGreaterThan(cross);
    expect(cross).toBeGreaterThan(head);
  });
});
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerStats } from '@naval-duel/shared';

const STATS_FILE = join(process.cwd(), 'stats.json');

const DEFAULT_STATS: ServerStats = {
  matchesPlayed: 0,
  team0Wins: 0,
  team1Wins: 0,
  totalGoldLooted: 0,
};

export class StatsStore {
  private data: ServerStats;

  constructor() {
    this.data = this.load();
  }

  public get(): ServerStats {
    return { ...this.data };
  }

  public recordMatch(winnerTeam: 0 | 1 | null, goldLooted: number): void {
    this.data.matchesPlayed += 1;
    if (winnerTeam === 0) this.data.team0Wins += 1;
    if (winnerTeam === 1) this.data.team1Wins += 1;
    this.data.totalGoldLooted += Math.max(0, Math.round(goldLooted));
    this.save();
  }

  private load(): ServerStats {
    try {
      if (existsSync(STATS_FILE)) {
        const raw = readFileSync(STATS_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<ServerStats>;
        return {
          matchesPlayed: Number(parsed.matchesPlayed ?? 0),
          team0Wins: Number(parsed.team0Wins ?? 0),
          team1Wins: Number(parsed.team1Wins ?? 0),
          totalGoldLooted: Number(parsed.totalGoldLooted ?? 0),
        };
      }
    } catch {
      // Ha sérült a fájl, alapértékkel indulunk
    }
    return { ...DEFAULT_STATS };
  }

  private save(): void {
    try {
      writeFileSync(STATS_FILE, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch {
      // Csendes fallback, ha nincs írási jog
    }
  }
}
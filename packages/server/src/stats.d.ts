import type { ServerStats } from '@naval-duel/shared';
export declare class StatsStore {
    private data;
    constructor();
    get(): ServerStats;
    recordMatch(winnerTeam: 0 | 1 | null, goldLooted: number): void;
    private load;
    private save;
}

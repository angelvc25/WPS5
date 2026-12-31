import type { TrophyGameSummary } from './onlineTrophiesService';

// Titles can be localized or customized. Compare only the same synced ID.
export function sharedTrophies(mine: TrophyGameSummary[], theirs: TrophyGameSummary[]) {
  const byId = new Map(mine.map(game => [game.gameId, game]));
  return theirs.flatMap(other => {
    const own = byId.get(other.gameId);
    return own && own.total > 0 && other.total > 0 ? [{ own, other }] : [];
  });
}

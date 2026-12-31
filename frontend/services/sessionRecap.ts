import type { Session } from './monthlyActivity';

export type RecapSettings = {
  enabled?: boolean;
  popup?: boolean;
  sound?: boolean;
  trophies?: boolean;
  minimum?: number;
  seconds?: number;
};

export type Recap = Session & { profile: string; cover?: any };

export function qualifies(session: Session, settings?: RecapSettings) {
  return settings?.enabled !== false && session.end - session.start > (settings?.minimum ?? 5) * 60000;
}

export function sessionTrophies(previous: number | undefined, notified: number, summary?: {
  unlocked: number; total: number; achievements?: { achieved: boolean; rarity?: string; unlockTime?: number }[];
}, start = 0) {
  const unlocked = summary?.unlocked;
  const known = typeof unlocked === 'number' && typeof previous === 'number' && unlocked >= previous;
  const gained = known ? Math.max(notified, unlocked - previous) : notified || undefined;
  const latest = known && unlocked > previous ? summary?.achievements?.filter(a => a.achieved)
    .sort((a,b) => (b.unlockTime || 0) - (a.unlockTime || 0)).slice(0, unlocked - previous) : [];
  return {
    gained,
    progress: summary && summary.total > 0 && summary.unlocked <= summary.total
      ? { unlocked: summary.unlocked, total: summary.total } : undefined,
    platinum: latest?.some(a => a.rarity === 'platinum' && !!a.unlockTime && a.unlockTime * 1000 >= start - 1000) || false,
  };
}

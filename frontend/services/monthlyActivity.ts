export type Session = {
  game: string; title: string; start: number; end: number;
  gained?: number; progress?: { unlocked: number; total: number }; platinum?: boolean;
};
const key = (profile: string) => 'wps5.activity.v1.' + profile;

export function readSessions(profile: string): Session[] {
  try {
    const data = JSON.parse(localStorage.getItem(key(profile)) || '[]');
    return data.filter((s: Session) => typeof s?.game === 'string' && typeof s.title === 'string'
      && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
  } catch { return []; }
}

export function recordSession(profile: string, session: Session) {
  try {
    const list = readSessions(profile);
    if (session.end <= session.start || list.some(s => s.game === session.game && s.start === session.start)) return;
    const cutoff = new Date(session.end);
    cutoff.setMonth(cutoff.getMonth() - 12, 1);
    localStorage.setItem(key(profile), JSON.stringify([...list.filter(s => s.end >= +cutoff), session]));
  } catch { /* A full or disabled store must never interrupt return to Home. */ }
}

export function updateSessionTrophies(profile: string, session: Session) {
  try {
    const list = readSessions(profile);
    const match = list.find(s => s.game === session.game && s.start === session.start);
    if (!match) return;
    const { gained, progress, platinum } = session;
    Object.assign(match, { gained, progress, platinum });
    localStorage.setItem(key(profile), JSON.stringify(list));
  } catch { /* Keep the recap available in memory. */ }
}

export function monthlyActivity(list: Session[], month: Date) {
  const from = +new Date(month.getFullYear(), month.getMonth(), 1);
  const until = +new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const days = new Set<number>();
  const games = new Map<string, { title: string; ms: number }>();
  let sessions = 0, total = 0;
  for (const s of list) {
    const start = Math.max(from, s.start), end = Math.min(until, s.end);
    if (end <= start) continue;
    const date = new Date(start);
    date.setHours(0, 0, 0, 0);
    while (+date < end) {
      days.add(date.getDate());
      date.setDate(date.getDate() + 1);
    }
    sessions++;
    total += end - start;
    games.set(s.game, { title: s.title, ms: (games.get(s.game)?.ms || 0) + end - start });
  }
  return { sessions, days: days.size, total, games: [...games.values()].sort((a,b) => b.ms - a.ms) };
}

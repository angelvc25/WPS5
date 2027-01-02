export const GUIDE_SEEN = 'wps5.welcome.seen';

// Consultar antes de crear los perfiles de ejemplo. Una actualización o un fallo
// al abrir la base de datos no deben tratarse como una instalación nueva.
export async function needsWelcome(storage: Storage, api?: {
  getApps: () => Promise<{ games: unknown[]; media: unknown[]; users?: unknown[] }>;
}) {
  try {
    if (storage.getItem(GUIDE_SEEN) || storage.getItem('console_last_user_id')) return false;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !/^(console_users$|steam_games_|epic_games_cache$|xbox_games_cache$)/.test(key)) continue;
      const saved = JSON.parse(storage.getItem(key) || '[]');
      if (!Array.isArray(saved) || saved.length) return false;
    }
    if (!api) return true;
    const data = await api.getApps();
    return [data.users ?? [], data.games, data.media].every(list => Array.isArray(list) && !list.length);
  } catch {
    return false;
  }
}

type PlaytimeTranslationKey = 'lastPlayed.never' | 'time.minutes' | 'time.hoursMinutes' | 'time.hours';

export function formatPlaytime(minutes: number, translate: (key: PlaytimeTranslationKey, params?: Record<string, any>) => string): string {
  const total = Math.max(0, Math.round(minutes || 0));
  if (total <= 0) return translate('lastPlayed.never');
  if (total < 60) return translate('time.minutes', { minutes: total });

  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0
    ? translate('time.hoursMinutes', { hours: h, minutes: m })
    : translate('time.hours', { hours: h });
}

export type PlaytimeFields = { hours: string; minutes: string };

export function splitPlaytime(total: number): PlaytimeFields {
  const minutes = Number.isFinite(total) ? Math.max(0, Math.round(total)) : 0;
  return { hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60) };
}

// Empty units count as zero, but clearing both fields is not a reset.
export function parsePlaytime({ hours, minutes }: PlaytimeFields): number | null {
  if ((!hours && !minutes) || !/^\d*$/.test(hours) || !/^\d*$/.test(minutes) || Number(minutes) >= 60) return null;
  const total = Number(hours) * 60 + Number(minutes);
  return Number.isSafeInteger(total) ? total : null;
}

export function playtimePatch(total: number, original: number) {
  if (total === original) return {};
  return { playtimeMinutes: total, playtime_forever: total, manualPlaytime: true };
}

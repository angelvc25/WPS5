import { useEffect, useRef, useState } from 'react';
import { useUser } from '@/contexts/UserContext';
import { useTranslation } from '@/contexts/LanguageContext';
import { toastService } from '@/services/toastService';
import { formatPlaytime } from '@/services/playtimeService';
import { qualifies, type Recap } from '@/services/sessionRecap';

export function useSessionRecap(busy: boolean) {
  const { activeUser } = useUser();
  const { t } = useTranslation();
  const [session, setSession] = useState<Recap>();
  const settings = activeUser?.settings?.sessionRecap;
  const eligible = session && session.profile === activeUser?.id && qualifies(session, settings);
  const card = eligible ? session : undefined;
  const latest = useRef({ card, settings, busy, t });
  latest.current = { card, settings, busy, t };
  const end = session?.end;

  useEffect(() => {
    if (!end) return;
    // Only one opportunity. Slow trophy queries update the card, never replay the toast.
    const timer = setTimeout(() => {
      const { card, settings, busy, t } = latest.current;
      if (!card || card.end !== end || busy || settings?.popup === false ||
          Date.now() - end > 5000 || document.hidden || !document.hasFocus()) return;
      const duration = formatPlaytime(Math.round((end - card.start) / 60000), t);
      const trophies = settings?.trophies !== false && card.gained ? '   ·   ' + t('profile.trophies') + ' +' + card.gained : '';
      const name = card.title.length > 36 ? card.title.slice(0, 35) + '…' : card.title;
      toastService.showIfIdle(name + '\n' + t('recap.finished') + '   ·   ' + duration + trophies, {
        source: 'session', silent: !settings?.sound, duration: (settings?.seconds ?? 4) * 1000,
        coverImage: card.cover,
      });
    }, 1400);
    return () => clearTimeout(timer);
  }, [end]);

  return { card, setSession };
}

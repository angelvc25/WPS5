import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/contexts/LanguageContext';
import { useSystemMedia } from '@/hooks/useSystemMedia';
import { fetchGameTrophies, getTrophyContextFromUser, TrophyGameRef } from '@/services/gameTrophiesService';
import { localProfiles } from '@/services/localProfiles';
import { soundService } from '@/services/soundService';
import { STEAM_API_LANG } from '@/services/steamLanguage';
import type { SteamGameAchievementsSummary } from '@/services/steamUserService';
import { getMediaControlTarget, sendMediaControl } from '@/services/systemMediaService';
import { NowPlayingCardBody } from './ControlCenterCards';

type Game = TrophyGameRef & { title: string; image?: string | null };
type Card = 'progress' | 'achievements' | 'capture' | 'music';
const controls = ['prev', 'play_pause', 'next'] as const;

// The overlay runs in its own Electron window, outside the launcher's UserContext.
function currentProfile() {
  try {
    const id = localStorage.getItem('console_last_user_id');
    return localProfiles().find(user => user.id === id);
  } catch {
    return undefined;
  }
}

export default function OverlayCards({ game, focused, onFocusChange }: {
  game: Game;
  focused: boolean;
  onFocusChange: (focused: boolean) => void;
}) {
  const { t, language } = useTranslation();
  const { nowPlaying, sessions } = useSystemMedia();
  // A launcher hint can say "playing" before the browser actually starts playback.
  const playing = sessions.find(session => session.playbackStatus === 'playing'
    && session.sourceAppUserModelId !== 'wps5.web.launcher');
  const music = playing && nowPlaying && nowPlaying.id === playing.id && nowPlaying.playbackStatus === 'playing'
    ? nowPlaying : playing;
  const [summary, setSummary] = useState<SteamGameAchievementsSummary | null>();
  const [capture, setCapture] = useState<string | null>();
  const [index, setIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [control, setControl] = useState(1);
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const cards: Card[] = ['progress', 'achievements', 'capture'];
  if (music) cards.push('music');
  const selected = cards[index];

  useEffect(() => {
    let cancelled = false;
    const api = (window as any).electronAPI;
    const user = currentProfile();
    const ctx = getTrophyContextFromUser(user, STEAM_API_LANG[language], !!api?.getExternalAchievements);
    setSummary(undefined);
    setCapture(undefined);
    setIndex(0);
    setExpanded(false);
    fetchGameTrophies(game, { ...ctx, refreshSteam: true }).then(result => {
      if (!cancelled) setSummary(result.summary);
    }).catch(() => { if (!cancelled) setSummary(null); });
    Promise.resolve(api?.getLatestCapture?.(user?.settings?.capturePath || '')).then(uri => {
      if (!cancelled) setCapture(uri || null);
    }).catch(() => { if (!cancelled) setCapture(null); });
    return () => { cancelled = true; };
  }, [game, language]);

  useEffect(() => {
    if (!selected || !focused) setExpanded(false);
    if (!selected) setIndex(cards.length - 1);
  }, [selected, focused, cards.length]);

  useEffect(() => {
    if (!focused) return;
    const reveal = () => row.current?.querySelectorAll('.oc-card')[index]?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    reveal();
    const timer = setTimeout(reveal, 260);
    return () => clearTimeout(timer);
  }, [index, focused, expanded]);

  const toggle = React.useCallback((i: number) => {
    const opening = !expanded || index !== i;
    if (opening) soundService.playActivation();
    else soundService.playBack();
    onFocusChange(true);
    setIndex(i);
    setControl(1);
    setExpanded(opening);
  }, [expanded, index, onFocusChange]);

  useEffect(() => {
    if (!focused) return;
    function handleKey(e: KeyboardEvent) {
      if (!document.hasFocus() || (e.repeat && !e.key.startsWith('Arrow'))) return;
      const key = e.key.toLowerCase();
      const step = key === 'arrowleft' ? -1 : key === 'arrowright' ? 1 : 0;
      const confirm = key === 'enter' || key === ' ';
      if (key === 'escape' || key === 'b' || (!expanded && key === 'arrowdown')) {
        soundService.playBack();
        if (expanded) setExpanded(false);
        else onFocusChange(false);
      } else if (expanded && selected === 'music' && music) {
        if (step) {
          setControl(c => Math.max(0, Math.min(2, c + step)));
        } else if (confirm || key === 'q' || key === 'e') {
          const target = key === 'q' ? 0 : key === 'e' ? 2 : control;
          setControl(target);
          void sendMediaControl(controls[target], getMediaControlTarget(music));
        }
      } else if (expanded && selected === 'achievements' && key.startsWith('arrow')) {
        const el = list.current;
        if (el) el.scrollBy({ top: step ? step * el.clientHeight * 0.85 : key === 'arrowdown' ? 76 : -76 });
      } else if (confirm) {
        toggle(index);
      } else if (step && !expanded) {
        soundService.playNavigation();
        setIndex(i => Math.max(0, Math.min(cards.length - 1, i + step)));
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [focused, expanded, selected, index, cards.length, music, control, onFocusChange, toggle]);

  const total = summary?.total ?? 0;
  const unlocked = summary?.unlocked ?? 0;
  const percent = total ? Math.floor(100 * unlocked / total) : null;
  const status = summary === undefined ? t('overlay.loading') : !total ? t('overlay.empty')
    : unlocked === total ? t('overlay.done') : t('overlay.started');
  const count = total ? `${unlocked} / ${total}` : status;

  return (
    <div className="overlay-cards" ref={row}>
      <style>{styles}</style>
      {cards.map((card, i) => {
        const active = focused && i === index;
        const open = active && expanded;
        const progress = card === 'progress';
        return (
          <div key={card} className={`oc-card ${card} ${active ? 'active' : ''} ${open ? 'open' : ''}`}
            role="button" aria-expanded={open} onClick={() => toggle(i)}>
            {card === 'music' && music ? (
              <NowPlayingCardBody session={music} isActive={false} isExpanded={open} controlFocusIndex={control} />
            ) : card === 'capture' ? (
              <>
                <div className="oc-icon"><Ionicons name="camera" size={22} color="#141923" /></div>
                {capture ? <img className="oc-shot" src={capture} alt={t('overlay.capture')} />
                  : <div className="oc-placeholder"><Ionicons name="images-outline" size={54} color="#aab4c5" /></div>}
                <footer><small>{capture === undefined ? t('overlay.loading') : capture ? t('cc.recentlyCreated') : t('overlay.missing')}</small>
                  <strong>{capture ? t('cc.newCapture') : t('overlay.capture')}</strong></footer>
              </>
            ) : (
              <>
                {game.image && <img className="oc-art" src={game.image} alt="" />}
                <div className="oc-shade" />
                <div className="oc-icon">
                  {progress && game.image ? <img src={game.image} alt="" />
                    : <Ionicons name={progress ? 'game-controller' : 'trophy'} size={22} color="#141923" />}
                </div>
                {progress ? (
                  <div className="oc-stat">
                    <b>{percent === null ? '—' : percent + '%'}</b>
                    <span>{status}</span>
                    {open && total > 0 && <><progress max={total} value={unlocked} />{count}</>}
                  </div>
                ) : open ? (
                  <div ref={list} className="oc-list">
                    {summary?.achievements.map(ach => (
                      <div key={ach.apiName} className="oc-item">
                        {(ach.icon || ach.lockedIcon) && <img src={ach.achieved ? ach.icon : ach.lockedIcon || ach.icon} alt="" />}
                        <div>{ach.name}<small>{ach.description}</small></div>
                        <Ionicons name={ach.achieved ? 'checkmark-circle' : 'lock-closed'} size={20} color={ach.achieved ? '#92eccc' : '#adb5c4'} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="oc-awards">
                    {summary?.achievements.slice(0, 3).map(ach => (
                      <img key={ach.apiName} src={ach.achieved ? ach.icon : ach.lockedIcon || ach.icon} alt="" />
                    ))}
                  </div>
                )}
                <footer>
                  <small>{progress ? t('overlay.progress') : count}</small>
                  <strong>{progress ? game.title : t('overlay.achievements')}</strong>
                </footer>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

const styles = `
.overlay-cards {
  position:absolute; inset:auto 0 max(145px,16vh); display:flex; align-items:flex-end;
  padding:12px 4.4vw; gap:1vw; overflow-x:auto; scroll-padding:4.4vw; color:white;
  font:clamp(14px,2vh,25px) SSTRg,sans-serif;
}
.oc-card {
  position:relative; isolation:isolate; display:flex; flex-direction:column; box-sizing:border-box;
  flex:none; width:clamp(208px,19vw,39vh); height:clamp(225px,37vh,24vw);
  background:#101521; border-radius:1em; cursor:pointer; padding:1em; gap:.8em; overflow:hidden;
  box-shadow:0 8px 22px #0006; transition:width .24s ease,height .24s ease,filter .2s;
}
.oc-card:hover { filter:brightness(1.13) }
.oc-card.active { width:max(250px,23vw); height:48vh; outline:3px solid #fffd; outline-offset:4px }
.oc-card.open { width:min(88vw,max(380px,32vw)); height:min(66vh,calc(100vh - 190px)) }
.oc-card.capture.open { width:min(88vw,96vh) }
.oc-card.music.open { width:min(88vw,clamp(320px,49vh,540px)) }
.oc-card.music { padding:0 }
.oc-icon { width:2.25em; height:2.25em; border-radius:.4em; overflow:hidden; background:white;
  display:grid; place-items:center; flex:none }
.oc-icon img,.oc-art { width:100%; height:100%; object-fit:cover }
.oc-art,.oc-shade { position:absolute; inset:0; z-index:-2 }
.oc-shade { z-index:-1; background:linear-gradient(110deg,#07102499,transparent 80%),linear-gradient(transparent 35%,#020b22 96%) }
.achievements .oc-shade { background:linear-gradient(#2417329c,#170c22 94%) }
.achievements.open .oc-shade { background:#0b0d19e8 }
.oc-card footer { margin-top:auto; padding:.25em; min-width:0 }
.oc-card small { display:block; color:#e2e4eb; font-size:.92em; margin-bottom:.35em }
.oc-card strong { display:block; font:1.32em SSTMedium,sans-serif; text-overflow:ellipsis; overflow:hidden; white-space:nowrap }
.oc-card.open strong { white-space:normal }
.oc-stat { display:flex; flex-direction:column; align-items:flex-start; gap:.6em; margin:auto .25em; text-shadow:0 2px 8px #0008 }
.oc-stat b { font:bold clamp(38px,6.5vh,4.5vw)/1 SSTMedium,sans-serif }
.oc-stat span { border:2px solid #fffc; padding:.38em .88em; font-size:.82em; background:#0003 }
.oc-stat progress { width:100%; accent-color:white; margin-top:1em }
.oc-shot,.oc-placeholder { flex:1; min-height:0; width:100%; object-fit:contain; display:grid; place-items:center }
.oc-awards { display:flex; gap:5%; margin:auto; width:90% }
.oc-awards img { width:30%; aspect-ratio:1; border-radius:20% }
.oc-list { overflow-y:auto; flex:1; scrollbar-width:thin }
.oc-item { display:flex; align-items:center; gap:.7em; padding:.7em 0; border-bottom:1px solid #fff2; font-size:.9em }
.oc-item img { width:3em; border-radius:.45em }
.oc-item > div { flex:1; overflow-wrap:anywhere }
.oc-item small { margin:.3em 0 0; color:#b8c1d1 }
`;

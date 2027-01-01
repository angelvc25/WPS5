import { useTranslation } from '@/contexts/LanguageContext';
import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { browsePlayStation, psFilters, getPlayStationDetail } from '../services/playStationCatalog';
import { browseSteam, filters as steamFilters, getSteamDetail, type SteamDetail } from '../services/steamCatalog';
import type { StoreOffer } from '../services/storeService';
import { SpinningBorder, Sweep, useTravel } from './FocusMotion';
import { soundService } from '@/services/soundService';

const fill = StyleSheet.absoluteFillObject;
const row = { flexDirection: 'row', alignItems: 'center' } as const;
const font = (fontSize: number, bold = false, color = '#e4e4e5') => ({
  fontFamily: bold ? 'SSTBold' : 'SSTLight',
  fontSize,
  color,
});
const screen = { ...fill, backgroundColor: '#040507', overflow: 'hidden' } as const;

function useControls(enabled: boolean, handle: (key: string) => void) {
  const handler = useRef(handle);
  React.useLayoutEffect(() => {
    handler.current = handle;
  });
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    function input(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key.startsWith('Arrow')) soundService.playNavigation();
      if (key === 'Enter') soundService.playActivation();
      handler.current(key === 'Backspace' ? 'Escape' : key === ' ' ? 'Enter' : key);
    }
    window.addEventListener('keydown', input, true);
    return () => window.removeEventListener('keydown', input, true);
  }, [enabled]);
}

export function Cover({ game }: { game: StoreOffer }) {
  const [failed, setFailed] = useState<string>();
  const src = game.cover || game.backgroundImage?.replace('library_hero.jpg', 'library_600x900.jpg');
  return (
    <Image
      style={fill}
      contentPosition="center"
      contentFit="cover"
      source={{ uri: !src || failed === src ? game.image : src }}
      onError={() => setFailed(src)}
    />
  );
}

interface StoreGridProps {
  ps: boolean;
  games: StoreOffer[];
  saved: StoreOffer[];
  index: number;
  paused: boolean;
  scroll: number;
  bottomSpace?: number;
  open: (game: StoreOffer, index: number) => void;
}

export function StoreGrid({ ps, games, saved, index, paused, scroll, bottomSpace = 0, open }: StoreGridProps) {
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 1920, height / 1080);
  const s = (v: number) => scale * v;
  const step = s(320);
  const savedIds = React.useMemo(() => new Set(saved.map((game) => game.id)), [saved]);
  const openRef = useRef(open);
  React.useLayoutEffect(() => {
    openRef.current = open;
  }, [open]);
  const onOpen = React.useCallback((game: StoreOffer, i: number) => openRef.current(game, i), []);
  const margin = (width - s(1576)) / 2;
  const travel = useTravel(index, 5);
  const from = Math.max(0, Math.round(scroll / step) - 1);
  // Keep a small buffer around visible rows, accounting for the header.
  const end = Math.ceil((scroll + height) / step) + 1;
  const tiles = React.useMemo(
    () =>
      games.slice(from * 5, end * 5).map((g, n) => {
        const i = from * 5 + n;
        const focused = i === index && !paused;
        return (
          <GridTile
            key={g.id}
            g={g}
            i={i}
            ps={ps}
            scale={scale}
            saved={savedIds.has(g.id)}
            travel={focused ? travel : null}
            open={onOpen}
          />
        );
      }),
    [games, from, end, index, paused, ps, scale, savedIds, travel, onOpen],
  );
  return (
    <View style={{ marginHorizontal: margin, height: Math.ceil(games.length / 5) * step + bottomSpace }}>
      {tiles}
    </View>
  );
}

const GridCover = React.memo(Cover);

interface GridTileProps {
  g: StoreOffer;
  i: number;
  ps: boolean;
  scale: number;
  saved: boolean;
  travel: ReturnType<typeof useTravel> | null;
  open: StoreGridProps['open'];
}

const GridTile = React.memo(function GridTile({ g, i, ps, scale, saved, travel, open }: GridTileProps) {
  const s = (v: number) => scale * v;
  const step = s(320);
  const card = s(296);
  const focused = travel !== null;
  return (
    <Pressable
      accessibilityLabel={g.title + ' ' + g.price}
      accessibilityRole="button"
      accessibilityState={{ selected: focused }}
      onPress={() => {
        open(g, i);
      }}
      style={{
        position: 'absolute',
        top: Math.floor(i / 5) * step,
        left: (i % 5) * step,
        width: card,
        height: card,
        zIndex: focused ? 1 : 0,
      }}
    >
      {focused && (
        <>
          <SpinningBorder />
          <Sweep direction={travel} radius={s(3)} />
        </>
      )}
      <View style={[fill, { backgroundColor: '#18181a' }]} />
      <GridCover game={g} />
      <LinearGradient
        style={fill}
        colors={['#00000000', '#00000077', '#000000f5']}
        locations={[focused ? 0.25 : 0.5, 0.77, 1]}
      />
      {saved && (
        <Ionicons
          name="heart"
          size={s(24)}
          color="white"
          style={{ position: 'absolute', right: s(16), top: s(16) }}
        />
      )}
      <View style={{ position: 'absolute', bottom: s(18), left: s(16), right: s(12), gap: s(13) }}>
        {focused && (
          <View style={[row, { gap: s(8) }]}>
            <Text
              style={[
                font(s(15), true, '#111'),
                {
                  paddingHorizontal: s(12),
                  paddingVertical: s(5),
                  backgroundColor: '#ddd',
                  borderRadius: s(4),
                },
              ]}
            >
              {ps ? g.platforms?.join(' / ') || 'PlayStation' : 'STEAM'}
            </Text>
            {!!g.discountPercent && (
              <Text
                style={[
                  font(s(15), true, '#ffcb40'),
                  { borderColor: '#a57d22', borderWidth: s(2), padding: s(4) },
                ]}
              >
                −{g.discountPercent} %
              </Text>
            )}
          </View>
        )}
        {focused && (
          <Text numberOfLines={1} style={font(s(22))}>
            {g.title}
          </Text>
        )}
        <View style={[row, { gap: s(10) }]}>
          <Text style={font(s(18), true)}>{g.price}</Text>
          {!!g.originalPrice && (
            <Text style={[font(s(17), true, '#aaa'), { textDecorationLine: 'line-through' }]}>
              {g.originalPrice}
            </Text>
          )}
        </View>
      </View>
    </Pressable>
  );
});

interface ExploreProps {
  ps: boolean;
  paused: boolean;
  close: () => void;
  change: (direction: number) => void;
  open: (game: StoreOffer) => void;
  toggle: (game: StoreOffer) => void;
  saved: StoreOffer[];
  preview?: StoreOffer;
}
export function Explore({ ps, paused, close, change, open, toggle, saved, preview }: ExploreProps) {
  const { language, t } = useTranslation();
  const filters = React.useMemo(
    () =>
      (ps ? psFilters : steamFilters).map((f) => ({
        ...f,
        name: t(f.name),
        options: f.options.map((option) => t(option)),
      })),
    [ps, t, language],
  );
  const browse = ps ? browsePlayStation : browseSteam;
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 1920, height / 1080);
  const s = (v: number) => scale * v;
  const [selection, setSelection] = useState(() => filters.map(() => 0));
  const [draft, setDraft] = useState(selection);
  const [panel, setPanel] = useState(false);
  const [option, setOption] = useState(0);
  const [side, setSide] = useState(false);
  const [index, setIndex] = useState(0);
  const [games, setGames] = useState<StoreOffer[]>([]);
  const [start, setStart] = useState(0);
  const [next, setNext] = useState(0);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [scroll, setScroll] = useState(0);
  const list = useRef<ScrollView>(null);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(false);
    browse(selection, start, language)
      .then((page) => {
        if (!current) return;
        setGames((old) =>
          Array.from(new Map([...(start ? old : []), ...page.games].map((g) => [g.id, g])).values()),
        );
        const offset = start + page.count;
        setNext(page.count && offset < page.total ? offset : 0);
      })
      .catch(() => {
        if (current) setError(true);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [selection, start, retry, browse, language]);

  const line = Math.floor(index / 5);
  const manualRow = useRef<number | null>(null);
  const step = s(320);
  const header = s(504);
  const lastMove = useRef(-Infinity);
  React.useLayoutEffect(() => {
    if (manualRow.current === line) {
      manualRow.current = null;
      return;
    }
    const now = performance.now();
    const y = line ? header + line * step : 0;
    // Don't keep restarting a smooth scroll when the player holds the D-pad.
    const animated =
      now - lastMove.current > 350 &&
      (typeof window === 'undefined' || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    lastMove.current = now;
    if (!animated) setScroll(y);
    list.current?.scrollTo({ y, animated });
  }, [line, selection, header, step]);

  useEffect(() => {
    if (
      next &&
      !loading &&
      !error &&
      (index >= games.length - 15 || scroll + height >= header + (Math.ceil(games.length / 5) - 1) * step)
    )
      setStart(next);
  }, [next, loading, error, index, games.length, scroll, height, header, step]);

  function showFilters() {
    setDraft(selection);
    setPanel(true);
    setOption(0);
  }
  function apply(values: number[]) {
    setPanel(false);
    setSide(false);
    if (values.every((v, i) => selection[i] === v)) return;
    setGames([]);
    setIndex(0);
    setScroll(0);
    setNext(0);
    setStart(0);
    setSelection(values);
    setLoading(true);
  }
  function cycle(i: number, d: number) {
    const n = filters[i].values.length;
    setDraft((old) => old.map((v, j) => (i === j ? (v + n + d) % n : v)));
  }
  function choose(i: number) {
    if (i === filters.length) apply(draft);
    else if (i > filters.length) apply(filters.map(() => 0));
    else cycle(i, 1);
  }
  useControls(!paused, (k) => {
    if (panel) {
      if (k === 'Escape') setPanel(false);
      if (k === 'ArrowDown') setOption(Math.min(filters.length + 1, option + 1));
      if (k === 'ArrowUp') setOption(Math.max(0, option - 1));
      if (k === 'Enter') choose(option);
      if (option < filters.length && (k === 'ArrowRight' || k === 'ArrowLeft'))
        cycle(option, k === 'ArrowLeft' ? -1 : 1);
      return;
    }
    if (k === 'Escape') {
      if (side) setSide(false);
      else close();
      return;
    }
    if (k === 'q' || k === 'e') {
      change(k === 'q' ? -1 : 1);
      return;
    }
    if (k === 't' || k === 'f' || (k === 'Enter' && side)) {
      showFilters();
      return;
    }
    if (side) {
      if (k === 'ArrowRight') setSide(false);
      return;
    }
    if (error && k === 'Enter' && index >= games.length - 1) {
      setRetry(retry + 1);
      return;
    }
    if (k === 'ArrowLeft' && index % 5 === 0) {
      setSide(true);
      return;
    }
    if (!games.length) {
      if (k === 'Enter') showFilters();
      return;
    }
    if (k === 'ArrowUp' && index < 5) {
      close();
      return;
    }
    if (k === 'Enter') open(games[index]);
    if (k === 'x') toggle(games[index]);
    const delta = ({ ArrowUp: -5, ArrowDown: 5, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[k];
    if (delta && !(k === 'ArrowDown' && (line + 1) * 5 >= games.length))
      setIndex(Math.min(games.length - 1, Math.max(0, index + delta)));
  });
  // Al desplazar con la rueda, mantener el foco en una fila visible sin forzar otro salto.
  useEffect(() => {
    if (paused || !games.length || side || panel) return;
    const top = header + s(58) + line * step - scroll;
    if (top >= s(48) && top + s(296) <= height) return;
    const timer = setTimeout(() => {
      const visible = Math.max(0, Math.ceil((scroll - header - s(10)) / step));
      const target = Math.min(games.length - 1, visible * 5 + (index % 5));
      if (target !== index) {
        manualRow.current = Math.floor(target / 5);
        setIndex(target);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [paused, games.length, side, panel, header, scale, line, step, scroll, height, index]);

  const margin = (width - s(1576)) / 2;
  const activeFilters = selection
    .slice(1)
    .map((v, i) => (v ? filters[i + 1].name + ' · ' + filters[i + 1].options[v] : ''))
    .filter(Boolean);

  return (
    <View style={screen}>
      <LinearGradient
        style={fill}
        colors={['#020306', '#08090a', '#171718']}
        start={{ x: 0, y: 0.45 }}
        end={{ x: 1, y: 0 }}
      />
      <ScrollView
        ref={list}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => setScroll(e.nativeEvent.contentOffset.y)}
      >
        <View style={{ height: header, marginHorizontal: margin }}>
          <Text style={[font(s(48)), { position: 'absolute', bottom: s(101) }]}>
            {t('shop.allGames', { name: ps ? 'PS5' : 'Steam' })}
          </Text>
          {preview && (
            <Pressable
              onPress={() => open(preview)}
              style={{ position: 'absolute', right: 0, top: s(114), width: s(504), height: s(284) }}
            >
              <Image source={{ uri: preview.image }} style={fill} contentFit="cover" />
              <LinearGradient style={fill} colors={['transparent', '#050308dd']} locations={[0.42, 1]} />
              <Text
                style={[
                  font(s(17), true, '#ffd881'),
                  { position: 'absolute', left: s(24), bottom: s(20), letterSpacing: s(2) },
                ]}
              >
                {ps ? t('shop.featuredPs') : t('shop.featuredSteam')}
              </Text>
            </Pressable>
          )}
        </View>
        <View style={{ height: s(58) }} />
        <StoreGrid
          ps={ps}
          games={games}
          saved={saved}
          index={index}
          paused={side || panel || paused}
          scroll={scroll - header - s(58)}
          bottomSpace={height - step}
          open={(game, i) => {
            setIndex(i);
            setSide(false);
            open(game);
          }}
        />
      </ScrollView>

      {scroll > header && (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: s(50), backgroundColor: '#060709f7' }}
        />
      )}
      <Pressable
        accessibilityLabel={t('shop.back')}
        onPress={close}
        style={{ position: 'absolute', left: margin - s(116), top: s(9), padding: s(5) }}
      >
        <Ionicons name="chevron-back" size={s(30)} color="#ccc" />
      </Pressable>
      <Pressable
        onPress={showFilters}
        style={{
          position: 'absolute',
          top: Math.max(0, header - scroll),
          right: margin,
          maxWidth: s(1576),
          height: s(50),
          justifyContent: 'center',
        }}
      >
        <Text numberOfLines={1} ellipsizeMode="head" style={font(s(24))}>
          {activeFilters.join('    ')} {t('shop.sort')}: {filters[0].options[selection[0]]}
        </Text>
      </Pressable>
      <Pressable
        accessibilityLabel={t('shop.sortFilter')}
        onPress={showFilters}
        style={{
          position: 'absolute',
          left: margin - s(120),
          top: Math.max(0, header - scroll) + s(58),
          width: s(72),
          height: s(72),
          borderRadius: s(36),
          backgroundColor: side ? '#ddd' : '#121315',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="filter" size={s(38)} color={side ? 'black' : '#eee'} />
      </Pressable>
      {!!games.length && (
        <View
          style={{
            position: 'absolute',
            right: margin - s(16),
            top:
              Math.max(0, header - scroll) +
              s(58) +
              ((height - s(128)) * Math.max(0, scroll - header)) /
                Math.max(step, Math.ceil(games.length / 5) * step - step + s(58)),
            width: s(4),
            height: s(48),
            backgroundColor: '#424245',
            borderRadius: 4,
          }}
        />
      )}
      {(loading || error || !games.length) && (
        <Pressable
          onPress={() => (error ? setRetry(retry + 1) : showFilters())}
          style={{
            position: 'absolute',
            bottom: s(35),
            alignSelf: 'center',
            padding: s(16),
            backgroundColor: '#101012ed',
          }}
        >
          <Text style={font(s(22))}>
            {error
              ? t('shop.retry', { name: ps ? 'PlayStation Store' : 'Steam' })
              : loading
                ? t('shop.loading')
                : t('shop.changeFilters')}
          </Text>
        </Pressable>
      )}
      {panel && (
        <View style={{ ...fill, backgroundColor: '#0008' }}>
          <Pressable style={fill} onPress={() => setPanel(false)} />
          <View
            style={{
              width: s(600),
              height: '100%',
              justifyContent: 'center',
              backgroundColor: '#141416fa',
              paddingHorizontal: s(44),
              gap: s(12),
            }}
          >
            <Text style={[font(s(36)), { marginBottom: s(22) }]}>{t('shop.sortFilter')}</Text>
            {[...filters.map((f) => f.name), t('shop.apply'), t('shop.reset')].map((name, i) => (
              <Pressable
                key={name}
                onPress={() => {
                  setOption(i);
                  choose(i);
                }}
                style={{ padding: s(15), backgroundColor: i === option ? '#e3e3e3' : '#222225' }}
              >
                <Text style={font(s(22), true, i === option ? '#111' : '#eee')}>{name}</Text>
                {filters[i] && (
                  <Text style={font(s(19), false, i === option ? '#323235' : '#ccc')}>
                    ‹ {filters[i].options[draft[i]]} ›
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

interface DetailProps {
  ps: boolean;
  game: StoreOffer;
  saved: boolean;
  toggle: () => void;
  visit: () => void;
  close: () => void;
  scale: number;
  notice: string;
}
export function Detail({ ps, game, saved, toggle, visit, close, scale, notice }: DetailProps) {
  const { language, t } = useTranslation();
  const name = ps ? 'PlayStation Store' : 'Steam';
  const action = t('shop.viewOn', { name });
  const s = (v: number) => scale * v;
  const [info, setInfo] = useState<SteamDetail | null>();
  const [button, setButton] = useState(0);
  const [shot, setShot] = useState(-1);
  const [zoom, setZoom] = useState(false);
  const [failedHero, setFailedHero] = useState<string>();
  const [logo, setLogo] = useState(true);
  const rail = useRef<ScrollView>(null);
  const shots = info?.screenshots || [];
  const offer = info?.game || game;
  useEffect(() => {
    let current = true;
    (ps ? getPlayStationDetail(game, language) : getSteamDetail(game, language))
      .then((data) => {
        if (current) setInfo(data);
      })
      .catch(() => {
        if (current) setInfo(null);
      });
    return () => {
      current = false;
    };
  }, [game, ps, language]);
  useEffect(() => {
    rail.current?.scrollTo({ x: Math.max(0, shot - 1) * s(400), animated: true });
  }, [shot, scale]);
  const actions = [visit, toggle, close];
  useControls(true, (k) => {
    if (k === 'Escape') {
      if (zoom) setZoom(false);
      else if (shot >= 0) setShot(-1);
      else close();
      return;
    }
    if (k === 'x') toggle();
    if (shot >= 0) {
      if (k === 'ArrowUp' && !zoom) setShot(-1);
      if (k === 'ArrowRight') setShot(Math.min(shots.length - 1, shot + 1));
      if (k === 'ArrowLeft') setShot(Math.max(0, shot - 1));
      if (k === 'Enter') setZoom(!zoom);
      return;
    }
    if (k === 'ArrowDown' && shots.length) setShot(0);
    if (k === 'ArrowLeft') setButton(Math.max(0, button - 1));
    if (k === 'ArrowRight') setButton(Math.min(2, button + 1));
    if (k === 'Enter') actions[button]();
  });
  return (
    <View style={screen}>
      <Image
        source={{ uri: failedHero === offer.backgroundImage ? shots[0] || offer.image : offer.backgroundImage }}
        style={fill}
        contentFit="cover"
        transition={200}
        onError={() => setFailedHero(offer.backgroundImage)}
      />
      <LinearGradient
        style={fill}
        colors={['#05070bd9', '#11151c66', 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
      />
      <LinearGradient style={fill} colors={['#03040866', 'transparent', '#020307df']} locations={[0, 0.36, 1]} />
      <View style={[row, { position: 'absolute', top: s(48), left: s(48), gap: s(44), right: s(60) }]}>
        <View style={{ width: s(80), height: s(80), borderRadius: s(16), overflow: 'hidden' }}>
          <Cover game={offer} />
        </View>
        <Text style={[font(s(30)), { flex: 1 }]} numberOfLines={1}>
          {game.title}
        </Text>
        <Pressable onPress={close} accessibilityLabel={t('shop.back')}>
          <Ionicons name="close" color="white" size={s(32)} />
        </Pressable>
      </View>
      <View style={{ position: 'absolute', left: '9%', bottom: '15.4%', width: '56%' }}>
        <View style={[row, { gap: s(10) }]}>
          <Text
            style={[
              font(s(16), true, '#111'),
              { backgroundColor: '#ddd', paddingHorizontal: s(15), paddingVertical: s(6), borderRadius: s(4) },
            ]}
          >
            {ps ? offer.platforms?.join(' / ') || 'PlayStation' : 'STEAM'}
          </Text>
          {offer.controller && (
            <Text style={[font(s(16), true), { padding: s(4), borderWidth: s(2), borderColor: '#bbb' }]}>
              {t('shop.controller')}
            </Text>
          )}
          {!!offer.discountPercent && <Text style={font(s(20), true, '#ffce50')}>−{offer.discountPercent}%</Text>}
        </View>
        <View style={{ height: s(165), width: s(570), marginVertical: s(25), justifyContent: 'center' }}>
          {logo && game.logo ? (
            <Image
              source={{ uri: game.logo }}
              style={fill}
              contentFit="contain"
              contentPosition="left center"
              onError={() => setLogo(false)}
            />
          ) : (
            <Text style={font(s(52), true)} numberOfLines={2}>
              {game.title}
            </Text>
          )}
        </View>
        <Text numberOfLines={3} style={[font(s(24)), { height: s(100), lineHeight: s(32), width: '87%' }]}>
          {info?.description || game.title}
        </Text>
        <Text style={[font(s(23), true), { marginBottom: s(68) }]}>
          {notice || action}{' '}
          {offer.originalPrice && (
            <Text style={{ textDecorationLine: 'line-through', color: '#aaa' }}>{offer.originalPrice}</Text>
          )}
        </Text>
        <View style={[row, { gap: s(18) }]}>
          {[offer.price, saved ? t('shop.marked') : t('shop.wishlist'), t('shop.back')].map((label, i) => {
            const active = button === i && shot < 0;
            return (
              <Pressable
                key={i}
                accessibilityLabel={i === 0 ? action : label}
                onPress={actions[i]}
                style={[
                  row,
                  {
                    height: s(76),
                    justifyContent: 'center',
                    width: s(i === 2 ? 158 : 330),
                    gap: s(14),
                    borderRadius: s(40),
                    backgroundColor: active ? '#e2e2e2' : '#ffffff1f',
                    borderColor: active ? '#c3b4bf' : 'transparent',
                    borderWidth: s(3),
                  },
                ]}
              >
                {i === 1 && (
                  <Ionicons
                    name={saved ? 'heart' : 'heart-outline'}
                    size={s(30)}
                    color={active ? 'black' : 'white'}
                  />
                )}
                <Text style={font(s(27), true, active ? '#080808' : '#eee')}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View
        style={{
          position: 'absolute',
          bottom: '15.4%',
          right: '9%',
          width: s(370),
          minHeight: s(220),
          padding: s(24),
          gap: s(20),
          backgroundColor: '#030509bf',
        }}
      >
        <Text style={font(s(19), true)} numberOfLines={2}>
          {info === undefined
            ? t('shop.checking', { name })
            : info === null
              ? t('shop.unavailable')
              : info.publisher || name}
        </Text>
        {!!info?.date && (
          <View style={[row, { gap: s(14) }]}>
            <Ionicons name="calendar-outline" size={s(28)} color="#ddd" />
            <Text style={[font(s(18)), { flex: 1 }]}>
              {t('shop.release')}: {info.date}
            </Text>
          </View>
        )}
        {!!info && <View style={{ height: 1, backgroundColor: '#bbb' }} />}
        <Text style={font(s(18))}>{info?.genres}</Text>
        {!!info?.rating && <Text style={font(s(17), true)}>ESRB · {info.rating}</Text>}
      </View>
      {!!shots.length && (
        <View
          style={{
            position: 'absolute',
            bottom: shot >= 0 ? 0 : -s(170),
            left: 0,
            right: 0,
            backgroundColor: shot >= 0 ? '#060608ee' : 'transparent',
            paddingVertical: s(22),
          }}
        >
          <Text style={[font(s(24)), { marginLeft: '9%', marginBottom: s(19) }]}>{t('shop.media')}</Text>
          <ScrollView
            horizontal
            ref={rail}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: '9%', gap: s(20) }}
          >
            {shots.map((src, i) => (
              <Pressable
                key={src}
                onPress={() => {
                  setShot(i);
                  setZoom(true);
                }}
                style={{
                  width: s(380),
                  height: s(214),
                  borderWidth: s(3),
                  borderColor: shot === i ? 'white' : 'transparent',
                }}
              >
                <Image style={fill} source={{ uri: src }} contentFit="cover" />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      {zoom && (
        <Pressable style={{ ...fill, backgroundColor: 'black' }} onPress={() => setZoom(false)}>
          <Image source={{ uri: shots[shot] }} style={fill} contentFit="contain" />
        </Pressable>
      )}
    </View>
  );
}

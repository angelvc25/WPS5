import { useTranslation } from '@/contexts/LanguageContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { searchPlayStation, isPlayStationUrl } from '../services/playStationCatalog';
import { withArtwork } from '../services/steamCatalog';
import { Sweep, SpinningBorder, useTravel, type Direction } from './FocusMotion';
import { Explore, Detail, Cover, StoreGrid } from './SteamStorePages';
import VirtualKeyboard from './VirtualKeyboard';
import { soundService } from '@/services/soundService';
import { searchSteam } from '@/services/steamSpecialsService';
import { storeUrl, type StoreOffer } from '@/services/storeService';

interface Props {
  ps?: boolean;
  userId: string;
  offers: StoreOffer[];
  open: boolean;
  loading: boolean;
  failed: boolean;
  updatedAt: number;
  refresh: () => void;
  enter: () => void;
  close: () => void;
  previewStyle: ViewStyle;
}

const tabs = ['shop.discover', 'shop.deals', 'shop.new', 'shop.soon', 'shop.browse', 'shop.saved'] as const;
const utilities = ['shop.search', 'shop.refresh', 'shop.back'] as const;
const icons = ['search', 'refresh', 'close'] as const;
const row = { flexDirection: 'row', alignItems: 'center' } as const;
const fill = StyleSheet.absoluteFillObject;
const muted = '#aaa9ac';
const light = (fontSize: number, color = 'white') => ({ fontFamily: 'SSTLight', color, fontSize });
const bold = (fontSize: number, color = 'white') => ({ fontFamily: 'SSTBold', color, fontSize });

// Animate only the incoming page so rapid changes never leave two input handlers active.
function useStoreTransition(page: number) {
  const content = useRef<View>(null);
  const background = useRef<View>(null);
  const explore = useRef<View>(null);
  const marker = useRef<View>(null);
  const previous = useRef(page);
  const lastMarker = useRef<DOMRect | undefined>(undefined);

  React.useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const from = previous.current;
    previous.current = page;
    const bar = marker.current as unknown as HTMLElement | null;
    const before = lastMarker.current;
    const after = bar?.getBoundingClientRect();
    lastMarker.current = after;
    if (page === from || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const last = tabs.length - 1;
    const wrap = (from === last && page === 0) || (from === 0 && page === last);
    const direction = Math.sign(page - from) * (wrap ? -1 : 1);
    const animations: Animation[] = [];
    function enter(view: View | null, transform: string, duration: number, opacity: number) {
      const node = view as unknown as HTMLElement | null;
      if (!node?.animate) return;
      animations.push(
        node.animate(
          [
            { transform, opacity },
            { transform: 'none', opacity: 1 },
          ],
          { duration, easing: 'cubic-bezier(.18,.78,.22,1)' },
        ),
      );
    }

    enter(page === 4 ? explore.current : content.current, 'translate3d(' + direction * 4 + '%,0,0)', 310, 0.12);
    if (page !== 4) {
      enter(background.current, 'translate3d(' + direction * 1.2 + '%,0,0) scale(1.045)', 460, 0.22);
      if (before?.width && after?.width && !wrap && from !== 4) {
        const dx = before.left + before.width / 2 - after.left - after.width / 2;
        enter(marker.current, 'translateX(' + dx + 'px) scaleX(' + before.width / after.width + ')', 255, 0.85);
      } else {
        enter(marker.current, 'scaleX(.32)', 230, 0);
      }
    }
    return () => animations.forEach((animation) => animation.cancel());
  }, [page]);

  return { content, background, explore, marker };
}

function Price({ game, size, showDiscount = true }: { game: StoreOffer; size: number; showDiscount?: boolean }) {
  return (
    <View style={[row, { gap: size * 0.55 }]}>
      {showDiscount && !!game.discountPercent && (
        <Text
          style={[
            bold(size * 0.92, '#131313'),
            { backgroundColor: '#e4e4e4', paddingHorizontal: size * 0.35, borderRadius: 2 },
          ]}
        >
          −{game.discountPercent}%
        </Text>
      )}
      <Text style={bold(size)}>{game.price}</Text>
      {!!game.originalPrice && (
        <Text style={[light(size * 0.86, muted), { textDecorationLine: 'line-through' }]}>
          {game.originalPrice}
        </Text>
      )}
    </View>
  );
}

function Brand({ game, scale }: { game: StoreOffer; scale: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ width: 660 * scale, height: 196 * scale, justifyContent: 'flex-end' }}>
      {game.logo && !failed ? (
        <Image
          source={{ uri: game.logo }}
          style={fill}
          contentFit="contain"
          contentPosition="left bottom"
          onError={() => setFailed(true)}
        />
      ) : (
        <Text numberOfLines={2} style={bold(56 * scale)}>
          {game.title}
        </Text>
      )}
    </View>
  );
}

function Backdrop({ game }: { game: StoreOffer }) {
  const [failedUri, setFailedUri] = useState<string>();
  return (
    <Image
      source={{
        uri: !game.backgroundImage || failedUri === game.backgroundImage ? game.image : game.backgroundImage,
      }}
      onError={() => setFailedUri(game.backgroundImage)}
      style={fill}
      contentFit="cover"
      transition={240}
    />
  );
}

const showcaseHero = 358;
const showcaseHeight = (banner: boolean) => (banner ? 664 : 496);

interface DiscoveryTileProps {
  ps: boolean;
  game: StoreOffer;
  scale: number;
  active: boolean;
  saved: boolean;
  banner: boolean;
  direction: Direction;
  open: () => void;
}

function DiscoveryTile({ ps, game, scale, active, saved, banner, direction, open }: DiscoveryTileProps) {
  const { t, language } = useTranslation();
  const s = (v: number) => v * scale;
  const sale = !!game.discountPercent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={game.title + ' ' + game.price}
      accessibilityState={{ selected: active }}
      onPress={open}
      style={{ width: banner ? s(1576) : s(370), height: banner ? s(535) : s(370), zIndex: active ? 2 : 0 }}
    >
      {active && <SpinningBorder wide={banner} />}
      <View
        style={{
          ...fill,
          backgroundColor: '#101012',
          overflow: 'hidden',
          borderRadius: s(3),
          borderWidth: active ? s(2) : 0,
          borderColor: '#050608',
        }}
      >
        {banner ? <Backdrop game={game} /> : <Cover game={game} />}
        {banner && (
          <LinearGradient
            style={fill}
            colors={['#01030af7', '#020713bb', 'transparent']}
            locations={[0, 0.33, 0.77]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
          />
        )}
        <LinearGradient
          style={fill}
          colors={['#00000000', '#00000045', '#000000ec']}
          locations={[banner ? 0.35 : active ? 0.31 : 0.54, 0.75, 1]}
        />
        {banner ? (
          <View style={{ ...fill, justifyContent: 'center', paddingLeft: s(64), gap: s(20) }}>
            <Text style={[bold(s(19), '#ffe4a4'), { letterSpacing: s(2.6) }]}>
              {sale
                ? t('shop.special')
                : game.type === 'release'
                  ? t('shop.soon').toUpperCase()
                  : ps
                    ? t('shop.newPs')
                    : t('shop.newSteam')}
            </Text>
            <Brand game={game} scale={scale * 0.81} />
            {sale && (
              <View
                style={{
                  position: 'absolute',
                  top: s(108),
                  left: s(632),
                  alignItems: 'flex-start',
                  transform: [{ skewX: '-12deg' }],
                }}
              >
                <LinearGradient
                  colors={['#0654cd', '#0798fb']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={{ paddingHorizontal: s(24), paddingVertical: s(5) }}
                >
                  <Text style={[bold(s(29)), { letterSpacing: s(-1), transform: [{ skewX: '12deg' }] }]}>
                    {t('shop.savePercent')}
                  </Text>
                </LinearGradient>
                <View style={{ backgroundColor: '#f5f6fa', paddingHorizontal: s(21), marginTop: s(5) }}>
                  <Text
                    style={[bold(s(86), '#067eef'), { letterSpacing: s(-5), transform: [{ skewX: '12deg' }] }]}
                  >
                    {game.discountPercent}
                    <Text style={{ fontSize: s(55) }}>%</Text>
                  </Text>
                </View>
              </View>
            )}
            <View style={[row, { gap: s(22) }]}>
              <Price game={game} size={s(27)} showDiscount={false} />
              {!!game.expires && game.expires * 1000 > Date.now() && (
                <Text style={light(s(19))}>
                  {t('shop.until')}{' '}
                  {new Date(game.expires * 1000).toLocaleDateString(language, { day: 'numeric', month: 'long' })}
                </Text>
              )}
            </View>
            <View
              style={{
                alignSelf: 'flex-start',
                backgroundColor: active ? '#eee' : '#ffffff28',
                borderRadius: s(40),
                paddingHorizontal: s(44),
                paddingVertical: s(16),
                marginTop: s(10),
              }}
            >
              <Text style={bold(s(25), active ? '#101014' : 'white')}>{sale ? t('shop.viewDeal') : t('shop.viewDetails')}</Text>
            </View>
          </View>
        ) : (
          <View style={{ position: 'absolute', bottom: s(24), left: s(24), right: s(18), gap: s(18) }}>
            {active && (
              <>
                <View style={[row, { gap: s(10) }]}>
                  <Text
                    style={[
                      bold(s(15), '#111'),
                      {
                        backgroundColor: '#ddd',
                        paddingHorizontal: s(13),
                        paddingVertical: s(5),
                        borderRadius: s(4),
                      },
                    ]}
                  >
                    {ps ? game.platforms?.join(' / ') || 'PlayStation' : 'STEAM'}
                  </Text>
                  {game.controller && <Ionicons name="game-controller" color="#eee" size={s(28)} />}
                </View>
                <Text numberOfLines={1} style={light(s(24), '#ececec')}>
                  {game.title}
                </Text>
              </>
            )}
            <Price game={game} size={s(19)} />
          </View>
        )}
        {saved && (
          <Ionicons
            name="heart"
            color="white"
            size={s(25)}
            style={{ position: 'absolute', top: s(18), right: s(18) }}
          />
        )}
        {active && <Sweep direction={direction} radius={s(3)} />}
      </View>
    </Pressable>
  );
}

function readSaved(key: string, ps: boolean): StoreOffer[] {
  try {
    const games = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(games)
      ? games.filter((g) =>
          ps
            ? typeof g?.id === 'string' && isPlayStationUrl(g.url)
            : /^steam_\d+$/.test(g?.id) && g.url === 'https://store.steampowered.com/app/' + g.id.slice(6) + '/',
        )
      : [];
  } catch {
    return [];
  }
}

export default function SteamStore(props: Props) {
  const { t, language } = useTranslation();
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 1920, height / 1080);
  const game = props.offers[0];
  const name = props.ps ? 'PlayStation Store' : 'Steam';
  if (props.open) return <Catalog key={language} {...props} scale={scale} />;
  return (
    <View style={[props.previewStyle, { paddingTop: 160 * scale, paddingLeft: width * 0.078 }]}>
      <Pressable
        onPress={props.enter}
        accessibilityRole="button"
        accessibilityLabel={t('shop.open', { name: props.ps ? 'PlayStation Store' : 'Steam Store' })}
      >
        {game && <Brand key={game.id} game={game} scale={scale} />}
        <View style={[row, { gap: 24 * scale, marginVertical: 28 * scale }]}>
          <Text
            style={[
              bold(22 * scale, '#121c29'),
              {
                paddingHorizontal: 34 * scale,
                paddingVertical: 13 * scale,
                backgroundColor: 'white',
                borderRadius: 50,
              },
            ]}
          >
            {t('shop.visit')}
          </Text>
          {game && <Price game={game} size={24 * scale} />}
        </View>
        <Text style={light(26 * scale)}>
          {props.failed ? t('shop.stale', { name }) : !game ? t('shop.checking', { name }) : t('shop.highlights', { name })}
        </Text>
        <View style={[row, { gap: 22 * scale, marginTop: 16 * scale, overflow: 'hidden' }]}>
          {props.offers.slice(0, 7).map((g) => (
            <View key={g.id} style={{ gap: 10 * scale }}>
              <Image source={{ uri: g.image }} style={{ width: 294 * scale, height: 166 * scale }} />
              <Price game={g} size={18 * scale} />
            </View>
          ))}
        </View>
      </Pressable>
    </View>
  );
}

function Catalog({
  ps = false,
  scale,
  offers,
  close,
  userId,
  loading,
  failed,
  updatedAt,
  refresh,
}: Props & { scale: number }) {
  const { t, language } = useTranslation();
  const s = (v: number) => v * scale;
  const name = ps ? 'PlayStation Store' : 'Steam';
  const title = ps ? name : 'Steam Store';
  const key = (ps ? 'ps5-saved:' : 'steam-saved:') + userId;
  const [saved, setSaved] = useState(() => readSaved(key, ps));
  const [exploring, setExploring] = useState(false);
  const [detail, setDetail] = useState<StoreOffer | null>(null);
  const [tab, setTab] = useState(0);
  const motion = useStoreTransition(exploring ? 4 : tab);
  const [nav, setNav] = useState(0);
  const [line, setLine] = useState(0);
  const [col, setCol] = useState(0);
  const [typing, setTyping] = useState(false);
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<StoreOffer[]>([]);
  const [status, setStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const vertical = useRef<ScrollView>(null);
  const rails = useRef<(ScrollView | null)[]>([]);

  useEffect(() => {
    if (!term) return;
    let current = true;
    setResults([]);
    setStatus(t('shop.searching', { name }));
    (ps ? searchPlayStation(term, language) : searchSteam(term, language).then(items => withArtwork(items, language)))
      .then((items) => {
        if (!current) return;
        setResults(items);
        setStatus(items.length ? '' : t('shop.noResults'));
      })
      .catch(() => {
        if (current) setStatus(t('shop.searchError', { name }));
      });
    return () => {
      current = false;
    };
  }, [term, attempt, ps, name, language, t]);

  const [artwork, setArtwork] = useState<{ source: StoreOffer[]; games: StoreOffer[] }>();
  useEffect(() => {
    if (ps || !offers.length) return;
    let current = true;
    withArtwork(offers, language).then((games) => {
      if (current) setArtwork({ source: offers, games });
    });
    return () => {
      current = false;
    };
  }, [offers, ps, language]);
  const catalog = artwork?.source === offers ? artwork.games : offers;
  const sections = useMemo(() => {
    const deals = catalog.filter((g) => g.discountPercent && g.type === 'offer');
    const latest = catalog.filter((g) => (ps ? g.recent : g.steamCategory === 'new_releases'));
    const popular = catalog.filter((g) => g.topSeller);
    const soon = catalog.filter((g) => g.type === 'release');
    const collection = saved.map(
      (g) => catalog.find((o) => o.id === g.id) ?? results.find((o) => o.id === g.id) ??
        { ...g, price: t('shop.priceLink') },
    );
    const group = (name: string, items: StoreOffer[], banner = false) => ({ name, items, banner });
    const promotions = deals
      .filter((g) => !g.expires || g.expires * 1000 > Date.now())
      .sort((a, b) => b.discountPercent! - a.discountPercent!);
    const ad = (name: string, index: number) => group(name, promotions.slice(index, index + 1), true);
    const fresh = group(t('shop.arrivals'), latest);
    const future = group(t('shop.upcoming'), soon);
    const showcaseRows = (title: string, highlight: string, more: string, games: StoreOffer[]) => {
      const split = Math.max(1, Math.min(8, Math.floor(games.length / 2)));
      return [
        group(title, games.slice(0, split)),
        group(highlight, games.slice(split, split + 1), true),
        group(more, games.slice(split + 1)),
      ];
    };
    const lists = [
      [
        group(t('shop.featuredDeals'), ps ? deals : catalog.filter((g) => g.steamCategory === 'specials')),
        fresh,
        ad(t('shop.featured'), 0),
        group(t('shop.best'), popular),
        ad(t('shop.moreOn', { name }), 1),
        future,
        group(
          t('shop.free'),
          catalog.filter((g) => g.price === t('shop.free')),
        ),
      ],
      showcaseRows(t('shop.discounts'), t('shop.featuredDeal'), t('shop.moreDeals'), promotions),
      [
        ...showcaseRows(t('shop.arrivals'), t('shop.premiere'), t('shop.moreNew'), latest),
        group(
          t('shop.controllerGames'),
          latest.filter((g) => g.controller),
        ),
      ],
      showcaseRows(t('shop.upcoming'), t('shop.releaseSpotlight'), t('shop.moreSoon'), soon),
      [],
      [group(t('shop.collection'), collection)],
      [group(t('shop.results', { term }), results)],
    ];
    return lists[tab].filter((g) => g.items.length);
  }, [catalog, saved, tab, term, results, ps, name, t]);

  const y = Math.min(line, sections.length - 1);
  const items = sections[Math.max(0, y)]?.items ?? [];
  const x = Math.min(col, items.length - 1);
  const game = items[Math.max(0, x)];
  const favorite = game && saved.some((g) => g.id === game.id);
  const showcase = tab >= 0 && tab <= 3;
  const travel = useTravel(y * 2000 + x, 1000);
  const step = s(402);
  const [gridScroll, setGridScroll] = useState(0);
  const [gridHeight, setGridHeight] = useState(0);
  const gridRow = showcase ? 0 : Math.floor(Math.max(0, x) / 5);
  const gridStep = s(320);
  const gridHeader = s(98);
  const manualRow = useRef<number | null>(null);
  const offset = showcase
    ? y <= 0
      ? 0
      : s(showcaseHero + sections.slice(0, y).reduce((sum, item) => sum + showcaseHeight(item.banner), 0))
    : gridRow > 0
      ? gridHeader + gridRow * gridStep - s(12)
      : 0;
  useEffect(() => {
    if (!showcase && manualRow.current === gridRow) {
      manualRow.current = null;
      return;
    }
    vertical.current?.scrollTo({ y: offset, animated: true });
  }, [offset, tab, gridRow, showcase]);
  useEffect(() => {
    if (showcase) rails.current[Math.max(0, y)]?.scrollTo({ x: Math.max(0, x - 1) * step, animated: true });
  }, [x, y, step, tab, showcase]);

  useEffect(() => {
    if (showcase || y < 0 || detail || exploring || typing) return;
    if (col !== x) setCol(x);
    const top = gridHeader + gridRow * gridStep - gridScroll;
    if (!gridHeight || (top >= 0 && top + s(296) <= gridHeight)) return;
    const timer = setTimeout(() => {
      const first = Math.max(0, Math.ceil((gridScroll - gridHeader) / gridStep));
      const target = Math.min(items.length - 1, first * 5 + (x % 5));
      if (target !== x) {
        manualRow.current = Math.floor(target / 5);
        setCol(target);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [
    showcase,
    y,
    detail,
    exploring,
    typing,
    col,
    x,
    gridHeader,
    gridHeight,
    gridRow,
    gridStep,
    gridScroll,
    items.length,
    scale,
  ]);

  function toggle(g: StoreOffer) {
    const next = saved.some((o) => o.id === g.id)
      ? saved.filter((o) => o.id !== g.id)
      : [
          { ...g, price: t('shop.priceLink'), discountPercent: undefined, originalPrice: undefined, expires: undefined },
          ...saved,
        ];
    setSaved(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setNotice(t('shop.session'));
    }
  }
  async function visit(g: StoreOffer) {
    try {
      if (ps && !isPlayStationUrl(g.url)) throw new Error();
      const url = storeUrl(g.url, language);
      const api = typeof window !== 'undefined' && (window as any).electronAPI;
      if (api?.openExternalUrl) {
        const result = await api.openExternalUrl(url);
        if (result?.success === false) throw new Error();
      } else await Linking.openURL(url);
    } catch {
      setNotice(t('shop.openError', { name }));
    }
  }
  function select(i: number) {
    setNotice('');
    setNav(i);
    if (i === 4) {
      setExploring(true);
      return;
    }
    setExploring(false);
    if (i === tabs.length + 1) {
      if (tab === tabs.length) retry();
      else if (!loading) refresh();
      return;
    }
    if (i === tabs.length + 2) {
      close();
      return;
    }
    if (i === tabs.length) {
      setTyping(true);
      return;
    }
    if (i !== tab) setGridScroll(0);
    setTab(i);
    setLine(0);
    setCol(0);
  }
  useEffect(() => {
    if (Platform.OS !== 'web' || exploring || detail) return;
    if (typing) {
      // The virtual keyboard owns keydown. Keep it out of the launcher.
      function isolate(e: KeyboardEvent) {
        e.stopPropagation();
      }
      window.addEventListener('keydown', isolate, true);
      return () => window.removeEventListener('keydown', isolate, true);
    }
    function handle(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'Escape' || k === 'Backspace') {
        close();
        return;
      }
      if (k === 'q' || k === 'e') {
        select(tab === tabs.length ? 0 : (tab + (k === 'q' ? tabs.length - 1 : 1)) % tabs.length);
      } else if (k === 't' || k === '/') select(tabs.length);
      else if (k === 'x' && game && y >= 0) toggle(game);
      else if (!showcase && y >= 0 && k === 'ArrowDown') {
        if ((gridRow + 1) * 5 < items.length) setCol(Math.min(x + 5, items.length - 1));
      } else if (!showcase && y >= 0 && k === 'ArrowUp' && gridRow > 0) setCol(x - 5);
      else if (k === 'ArrowUp') setLine(Math.max(-1, y - 1));
      else if (k === 'ArrowDown') setLine(Math.min(sections.length - 1, y + 1));
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        const d = k === 'ArrowLeft' ? -1 : 1;
        if (y < 0) setNav(Math.max(0, Math.min(tabs.length + 2, nav + d)));
        else if (!showcase && d < 0 && x % 5 === 0) return;
        else if (!sections[y]?.banner) setCol(Math.max(0, Math.min(items.length - 1, x + d)));
      } else if (k === 'Enter' || k === ' ') {
        soundService.playActivation();
        if (y < 0) select(nav);
        else if (game) setDetail(game);
        return;
      } else return;
      soundService.playNavigation();
    }
    window.addEventListener('keydown', handle, true);
    return () => window.removeEventListener('keydown', handle, true);
  });

  const message =
    tab === tabs.length
      ? status
      : tab === 5
        ? t('shop.saveHint')
        : loading
          ? t('shop.checking', { name })
          : failed
            ? t('shop.offlineError', { name })
            : t('shop.empty');
  const clock = updatedAt
    ? new Date(updatedAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
    : '';
  const expiry =
    game?.expires && game.expires * 1000 > Date.now()
      ? new Date(game.expires * 1000).toLocaleString(language, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
  const hero = (
    <View
      style={{
        paddingHorizontal: '8.96%',
        height: s(showcaseHero),
        justifyContent: 'flex-end',
        paddingBottom: s(36),
        gap: s(15),
      }}
    >
      {game ? (
        <React.Fragment>
          <Brand key={game.id} game={game} scale={scale} />
          <Text numberOfLines={1} style={[light(s(25)), { maxWidth: '72%' }]}>
            {game.title}
            {game.controller ? '    ·    ' + t('shop.controller') : ''}
          </Text>
          <View style={[row, { gap: s(24) }]}>
            <Pressable
              onPress={() => setDetail(game)}
              style={[
                row,
                {
                  backgroundColor: 'white',
                  borderRadius: s(32),
                  paddingHorizontal: s(30),
                  height: s(56),
                  gap: s(12),
                },
              ]}
            >
              <Text style={bold(s(22), '#101924')}>{t('shop.viewDetails')}</Text>
              <Ionicons name="open-outline" size={s(21)} />
            </Pressable>
            <Pressable
              accessibilityLabel={favorite ? t('shop.unsave') : t('shop.save')}
              onPress={() => toggle(game)}
              style={{ padding: s(13), backgroundColor: '#ffffff24', borderRadius: 60 }}
            >
              <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={s(30)} color="white" />
            </Pressable>
            <Price game={game} size={s(26)} />
            {!!expiry && <Text style={light(s(20))}>{t('shop.until')} {expiry}</Text>}
          </View>
        </React.Fragment>
      ) : (
        <Text style={light(s(32))}>{message}</Text>
      )}
    </View>
  );
  return (
    <Modal
      visible
      transparent={false}
      animationType="fade"
      onRequestClose={Platform.OS === 'web' ? undefined : close}
    >
      <View style={{ flex: 1, backgroundColor: '#060709' }}>
        <LinearGradient
          style={fill}
          colors={showcase ? ['#030507', '#101113', '#241e1d'] : ['#020306', '#08090a', '#171718']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.75 }}
        />
        {showcase && y <= 0 && (
          <View ref={motion.background} style={{ ...fill, bottom: '18%' }}>
            {game && <Backdrop key={game.id} game={game} />}
            <LinearGradient
              style={fill}
              colors={['#030913eb', '#06112277', '#08111e10']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
            />
            <LinearGradient
              style={fill}
              colors={['#030b18da', 'transparent', '#060709']}
              locations={[0, 0.43, 1]}
            />
          </View>
        )}
        <View style={{ paddingHorizontal: '8.96%', paddingTop: s(34) }}>
          <View style={[row, { gap: s(18) }]}>
            <Image
              source={ps ? require('@/assets/images/Store.png') : require('@/assets/images/SteamStore.png')}
              style={{ width: s(64), height: s(64) }}
              contentFit="contain"
            />
            <Text style={light(s(34))}>{title}</Text>
            <View style={{ flex: 1 }} />
            <Text style={light(s(19), failed ? '#ffd398' : muted)}>
              {!ps && t('shop.region') + ' '}
              {loading
                ? t('shop.updating')
                : failed
                  ? t('shop.offline') + '  ' + clock
                  : clock
                    ? t('shop.updated', { time: clock })
                    : ''}
            </Text>
          </View>
          <View style={[row, { gap: s(24), marginTop: s(14) }]}>
            {[...tabs, ...utilities].map((key, i) => {
              const label = t(key);
              const focused = y < 0 && nav === i;
              const color = focused ? '#081528' : tab === i ? 'white' : muted;
              return (
                <Pressable
                  key={label}
                  accessibilityLabel={label}
                  accessibilityRole="button"
                  onPress={() => select(i)}
                  style={{
                    marginLeft: i === tabs.length ? 'auto' : 0,
                    paddingHorizontal: s(15),
                    height: s(54),
                    justifyContent: 'center',
                    borderRadius: s(28),
                    backgroundColor: focused ? 'white' : 'transparent',
                  }}
                >
                  {i < tabs.length ? (
                    <Text style={tab === i ? bold(s(26), color) : light(s(26), color)}>{label}</Text>
                  ) : (
                    <Ionicons name={icons[i - tabs.length]} color={color} size={s(30)} />
                  )}
                  {tab === i && (
                    <View
                      ref={motion.marker}
                      style={{
                        opacity: focused ? 0 : 1,
                        position: 'absolute',
                        bottom: 0,
                        left: '20%',
                        right: '20%',
                        height: s(3),
                        backgroundColor: '#d6d3da',
                      }}
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
        <View ref={motion.content} style={{ flex: 1, overflow: 'hidden' }}>
          <ScrollView
            key={tab + ':' + term}
            ref={vertical}
            onLayout={showcase ? undefined : (e) => setGridHeight(e.nativeEvent.layout.height)}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={showcase ? undefined : (e) => setGridScroll(e.nativeEvent.contentOffset.y)}
            contentContainerStyle={{ paddingBottom: showcase ? s(420) : s(24) }}
          >
            {showcase ? (
              <>
                {hero}
                {sections.map((section, r) => (
                  <View key={section.name} style={{ height: s(showcaseHeight(section.banner)) }}>
                    <Text style={[light(s(26), '#e3e3e4'), { marginLeft: '8.96%', height: s(54) }]}>
                      {section.name}
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      ref={(node) => {
                        rails.current[r] = node;
                      }}
                      contentContainerStyle={{ paddingHorizontal: '8.96%', paddingTop: s(10), gap: s(32) }}
                    >
                      {section.items.map((g, c) => (
                        <DiscoveryTile
                          ps={ps}
                          key={g.id}
                          game={g}
                          active={r === y && c === x && !detail && !exploring && !typing}
                          direction={travel}
                          scale={scale}
                          banner={section.banner}
                          saved={saved.some((o) => o.id === g.id)}
                          open={() => {
                            setLine(r);
                            if (!section.banner) setCol(c);
                            setDetail(g);
                          }}
                        />
                      ))}
                    </ScrollView>
                  </View>
                ))}
              </>
            ) : (
              <>
                <View
                  style={{ height: gridHeader, justifyContent: 'center', alignSelf: 'center', width: s(1576) }}
                >
                  <Text numberOfLines={1} style={light(s(27))}>
                    {sections[0]?.name ?? message}
                  </Text>
                </View>
                <StoreGrid
                  ps={ps}
                  games={items}
                  index={x}
                  saved={saved}
                  paused={y < 0 || !!detail || exploring || typing}
                  scroll={gridScroll - gridHeader}
                  open={(g, i) => {
                    setLine(0);
                    setCol(i);
                    setDetail(g);
                  }}
                />
              </>
            )}
          </ScrollView>
        </View>
        <View
          style={[
            row,
            {
              height: s(66),
              backgroundColor: '#060608',
              paddingHorizontal: '8%',
              justifyContent: 'space-between',
            },
          ]}
        >
          <Text style={light(s(19), muted)}>
            {notice || (game && y >= 0 ? x + 1 + ' / ' + items.length : title)}
          </Text>
          <Text style={light(s(19))}>
            L1 / R1 {t('shop.tabs')} △ {t('shop.search')} □ {favorite ? t('shop.remove') : t('shop.save')} ✕ {t('shop.select')} ○ {t('shop.back')}
          </Text>
        </View>
        {exploring && (
          <View ref={motion.explore} style={fill}>
            <Explore
              ps={ps}
              paused={!!detail}
              saved={saved}
              toggle={toggle}
              preview={offers[0]}
              open={setDetail}
              close={() => {
                setExploring(false);
                setNav(tab);
              }}
              change={(d) => select(4 + d)}
            />
          </View>
        )}
        {detail && (
          <Detail
            ps={ps}
            game={detail}
            scale={scale}
            saved={saved.some((g) => g.id === detail.id)}
            toggle={() => toggle(detail)}
            visit={() => visit(detail)}
            notice={notice}
            close={() => {
              setDetail(null);
              setNotice('');
            }}
          />
        )}
        <VirtualKeyboard
          visible={typing}
          value={query}
          onChange={setQuery}
          onClose={() => setTyping(false)}
          onConfirm={(value) => {
            if (!value.trim()) return;
            setGridScroll(0);
            setTerm(value.trim());
            retry();
            setTab(tabs.length);
            setLine(0);
            setCol(0);
            setTyping(false);
          }}
        />
      </View>
    </Modal>
  );
}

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
import { withArtwork } from '../services/steamCatalog';
import { Sweep, SpinningBorder, useTravel, type Direction } from './FocusMotion';
import { Explore, Detail, Cover } from './SteamStorePages';
import VirtualKeyboard from './VirtualKeyboard';
import { soundService } from '@/services/soundService';
import { searchSteam } from '@/services/steamSpecialsService';
import type { StoreOffer } from '@/services/storeService';

interface Props {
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

const tabs = ['Descubrir', 'Ofertas', 'Novedades', 'Próximamente', 'Explorar', 'Guardados'];
const utilities = ['Buscar', 'Actualizar', 'Volver'];
const icons = ['search', 'refresh', 'close'] as const;
const row = { flexDirection: 'row', alignItems: 'center' } as const;
const fill = StyleSheet.absoluteFillObject;
const muted = '#aaa9ac';
const light = (fontSize: number, color = 'white') => ({ fontFamily: 'SSTLight', color, fontSize });
const bold = (fontSize: number, color = 'white') => ({ fontFamily: 'SSTBold', color, fontSize });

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
      source={{ uri: failedUri === game.backgroundImage ? game.image : game.backgroundImage }}
      onError={() => setFailedUri(game.backgroundImage)}
      style={fill}
      contentFit="cover"
      transition={240}
    />
  );
}

const discoverHero = 358;
const discoverHeight = (banner: boolean) => (banner ? 664 : 496);

interface DiscoveryTileProps {
  game: StoreOffer;
  scale: number;
  active: boolean;
  saved: boolean;
  banner: boolean;
  direction: Direction;
  open: () => void;
}

function DiscoveryTile({ game, scale, active, saved, banner, direction, open }: DiscoveryTileProps) {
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
              {sale ? 'OFERTA ESPECIAL' : 'DESTACADO EN STEAM'}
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
                    AHORRA EL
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
                  Hasta el{' '}
                  {new Date(game.expires * 1000).toLocaleDateString('es', { day: 'numeric', month: 'long' })}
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
              <Text style={bold(s(25), active ? '#101014' : 'white')}>{sale ? 'Ver oferta' : 'Ver detalles'}</Text>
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
                    STEAM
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

function readSaved(key: string): StoreOffer[] {
  try {
    const games = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(games)
      ? games.filter(
          (g) =>
            /^steam_\d+$/.test(g?.id) && g.url === 'https://store.steampowered.com/app/' + g.id.slice(6) + '/',
        )
      : [];
  } catch {
    return [];
  }
}

export default function SteamStore(props: Props) {
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 1920, height / 1080);
  const game = props.offers[0];
  if (props.open) return <Catalog {...props} scale={scale} />;
  return (
    <View style={[props.previewStyle, { paddingTop: 160 * scale, paddingLeft: width * 0.078 }]}>
      <Pressable onPress={props.enter} accessibilityRole="button" accessibilityLabel="Abrir Steam Store">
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
            Explorar tienda
          </Text>
          {game && <Price game={game} size={24 * scale} />}
        </View>
        <Text style={light(26 * scale)}>
          {props.failed ? 'Steam sin actualizar' : !game ? 'Consultando Steam…' : 'Destacados de Steam'}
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
  scale,
  offers,
  close,
  userId,
  loading,
  failed,
  updatedAt,
  refresh,
}: Props & { scale: number }) {
  const s = (v: number) => v * scale;
  const key = 'steam-saved:' + userId;
  const [saved, setSaved] = useState(() => readSaved(key));
  const [exploring, setExploring] = useState(false);
  const [detail, setDetail] = useState<StoreOffer | null>(null);
  const [tab, setTab] = useState(0);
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
    setStatus('Buscando en Steam…');
    searchSteam(term)
      .then((items) => {
        if (!current) return;
        setResults(items);
        setStatus(items.length ? '' : 'No se encontraron resultados');
      })
      .catch(() => {
        if (current) setStatus('No se pudo consultar Steam. Pulsa Actualizar para reintentar.');
      });
    return () => {
      current = false;
    };
  }, [term, attempt]);

  const [artwork, setArtwork] = useState<{ source: StoreOffer[]; games: StoreOffer[] }>();
  useEffect(() => {
    if (!offers.length) return;
    let current = true;
    withArtwork(offers).then((games) => {
      if (current) setArtwork({ source: offers, games });
    });
    return () => {
      current = false;
    };
  }, [offers]);
  const catalog = artwork?.source === offers ? artwork.games : offers;
  const sections = useMemo(() => {
    const deals = catalog.filter((g) => g.discountPercent && g.type === 'offer');
    const latest = catalog.filter((g) => g.steamCategory === 'new_releases');
    const popular = catalog.filter((g) => g.topSeller);
    const soon = catalog.filter((g) => g.type === 'release');
    const collection = saved.map((g) => catalog.find((o) => o.id === g.id) ?? g);
    const group = (name: string, items: StoreOffer[], banner = false) => ({ name, items, banner });
    const promotions = deals
      .filter((g) => !g.expires || g.expires * 1000 > Date.now())
      .sort((a, b) => b.discountPercent! - a.discountPercent!);
    const ad = (name: string, index: number) => group(name, promotions.slice(index, index + 1), true);
    const fresh = group('Recién llegados', latest);
    const future = group('Próximos lanzamientos', soon);
    const lists = [
      [
        group(
          'Ofertas destacadas',
          catalog.filter((g) => g.steamCategory === 'specials'),
        ),
        fresh,
        ad('Destacado', 0),
        group('Lo más vendido', popular),
        ad('Más ofertas en Steam', 1),
        future,
        group(
          'Gratis',
          catalog.filter((g) => g.price === 'Gratis'),
        ),
      ],
      [
        group(
          'Mayores descuentos',
          deals.sort((a, b) => b.discountPercent! - a.discountPercent!),
        ),
      ],
      [
        fresh,
        group(
          'Con soporte completo para mando',
          latest.filter((g) => g.controller),
        ),
      ],
      [future],
      [],
      [group('Guardados en este perfil', collection)],
      [group('Resultados para «' + term + '»', results)],
    ];
    return lists[tab].filter((g) => g.items.length);
  }, [catalog, saved, tab, term, results]);

  const y = Math.min(line, sections.length - 1);
  const items = sections[Math.max(0, y)]?.items ?? [];
  const x = Math.min(col, items.length - 1);
  const game = items[Math.max(0, x)];
  const favorite = game && saved.some((g) => g.id === game.id);
  const discover = tab === 0;
  const travel = useTravel(y * 2000 + x, 1000);
  const step = s(discover ? 402 : 360);
  const sectionHeight = s(338);
  const offset = discover
    ? y <= 0
      ? 0
      : s(discoverHero + sections.slice(0, y).reduce((sum, item) => sum + discoverHeight(item.banner), 0))
    : y > 0
      ? y * sectionHeight
      : 0;
  useEffect(() => {
    vertical.current?.scrollTo({ y: offset, animated: true });
  }, [offset, tab]);
  useEffect(() => {
    rails.current[Math.max(0, y)]?.scrollTo({ x: Math.max(0, x - 1) * step, animated: true });
  }, [x, y, step, tab]);

  function toggle(g: StoreOffer) {
    const next = saved.some((o) => o.id === g.id)
      ? saved.filter((o) => o.id !== g.id)
      : [
          { ...g, price: 'Ver precio', discountPercent: undefined, originalPrice: undefined, expires: undefined },
          ...saved,
        ];
    setSaved(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setNotice('Guardado solo durante esta visita');
    }
  }
  async function visit(g: StoreOffer) {
    try {
      const api = typeof window !== 'undefined' && (window as any).electronAPI;
      if (api?.openExternalUrl) {
        const result = await api.openExternalUrl(g.url);
        if (result?.success === false) throw new Error();
      } else await Linking.openURL(g.url);
    } catch {
      setNotice('No se pudo abrir Steam');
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
      else if (k === 'x' && game) toggle(game);
      else if (k === 'ArrowUp') setLine(Math.max(-1, y - 1));
      else if (k === 'ArrowDown') setLine(Math.min(sections.length - 1, y + 1));
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        const d = k === 'ArrowLeft' ? -1 : 1;
        if (y < 0) setNav(Math.max(0, Math.min(tabs.length + 2, nav + d)));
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
        ? 'Pulsa □ o X sobre un juego para guardarlo aquí.'
        : loading
          ? 'Consultando Steam…'
          : failed
            ? 'No se pudo conectar con Steam. Pulsa Actualizar.'
            : 'No hay títulos disponibles en esta sección.';
  const clock = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
    : '';
  const expiry =
    game?.expires && game.expires * 1000 > Date.now()
      ? new Date(game.expires * 1000).toLocaleString('es', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
  const hero = (
    <View
      style={{
        paddingHorizontal: discover ? '8.96%' : '8%',
        height: s(discover ? discoverHero : 406),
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
            {game.controller ? '    ·    Mando compatible' : ''}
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
              <Text style={bold(s(22), '#101924')}>Ver detalles</Text>
              <Ionicons name="open-outline" size={s(21)} />
            </Pressable>
            <Pressable
              accessibilityLabel={favorite ? 'Quitar de guardados' : 'Guardar'}
              onPress={() => toggle(game)}
              style={{ padding: s(13), backgroundColor: '#ffffff24', borderRadius: 60 }}
            >
              <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={s(30)} color="white" />
            </Pressable>
            <Price game={game} size={s(26)} />
            {!!expiry && <Text style={light(s(20))}>Hasta el {expiry}</Text>}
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
        {discover && (
          <LinearGradient
            style={fill}
            colors={['#030507', '#101113', '#241e1d']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0.75 }}
          />
        )}
        {(!discover || y <= 0) && (
          <View style={{ ...fill, bottom: '18%' }}>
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
        <View style={{ paddingHorizontal: discover ? '8.96%' : '8%', paddingTop: s(34) }}>
          <View style={[row, { gap: s(18) }]}>
            <Image
              source={require('@/assets/images/SteamStore.png')}
              style={{ width: s(64), height: s(64) }}
              contentFit="contain"
            />
            <Text style={light(s(34))}>Steam Store</Text>
            <View style={{ flex: 1 }} />
            <Text style={light(s(19), failed ? '#ffd398' : muted)}>
              EE. UU. · USD{' '}
              {loading
                ? 'Actualizando…'
                : failed
                  ? 'Sin conexión  ' + clock
                  : clock
                    ? 'Actualizado a las ' + clock
                    : ''}
            </Text>
          </View>
          <View style={[row, { gap: s(24), marginTop: s(14) }]}>
            {[...tabs, ...utilities].map((label, i) => {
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
                  {tab === i && !focused && (
                    <View
                      style={{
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
        {!discover && hero}
        <ScrollView
          ref={vertical}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: s(420) }}
        >
          {discover && hero}
          {sections.map((section, r) =>
            discover ? (
              <View key={section.name} style={{ height: s(discoverHeight(section.banner)) }}>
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
            ) : (
              <View key={section.name} style={{ height: sectionHeight }}>
                <Text numberOfLines={1} style={[light(s(28)), { marginHorizontal: '8%', height: s(46) }]}>
                  {section.name}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  ref={(node) => {
                    rails.current[r] = node;
                  }}
                  contentContainerStyle={{ paddingHorizontal: '8%', gap: s(20), paddingTop: s(6) }}
                >
                  {section.items.map((g, c) => {
                    const active = r === y && c === x;
                    return (
                      <Pressable
                        key={g.id}
                        accessibilityRole="button"
                        accessibilityLabel={g.title + ' ' + g.price}
                        onPress={() => {
                          setLine(r);
                          setCol(c);
                          setDetail(g);
                        }}
                        style={{
                          width: s(340),
                          height: s(268),
                          borderWidth: s(3),
                          borderColor: active ? 'white' : 'transparent',
                          borderRadius: s(9),
                          padding: s(4),
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            backgroundColor: active ? '#252529' : '#111214',
                            borderRadius: s(4),
                            overflow: 'hidden',
                          }}
                        >
                          <Image
                            source={{ uri: g.image }}
                            style={{ width: '100%', height: s(182) }}
                            contentFit={g.steamCategory === 'search' ? 'contain' : 'cover'}
                          />
                          <View style={{ paddingHorizontal: s(13), paddingTop: s(6), gap: s(6) }}>
                            <Text numberOfLines={1} style={light(s(20))}>
                              {g.title}
                            </Text>
                            <Price game={g} size={s(18)} />
                          </View>
                          {saved.some((o) => o.id === g.id) && (
                            <View
                              style={{
                                position: 'absolute',
                                right: s(9),
                                top: s(9),
                                padding: s(7),
                                borderRadius: 40,
                                backgroundColor: '#081222cc',
                              }}
                            >
                              <Ionicons name="heart" color="white" size={s(19)} />
                            </View>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ),
          )}
        </ScrollView>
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
            {notice || (game && y >= 0 ? x + 1 + ' / ' + items.length : 'Steam Store')}
          </Text>
          <Text style={light(s(19))}>
            L1 / R1 Pestañas △ Buscar □ {favorite ? 'Quitar' : 'Guardar'} ✕ Seleccionar ○ Volver
          </Text>
        </View>
        {exploring && (
          <Explore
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
        )}
        {detail && (
          <Detail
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

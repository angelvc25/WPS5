'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function load(file, mocks = {}, globals = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(require.resolve(file), 'utf8'), {
    fileName: file,
    compilerOptions: {
      jsx: ts.JsxEmit.React, esModuleInterop: true,
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    },
  });
  const modules = { react: React, 'react-native': { Platform: { OS: 'web' }, View: 'div' }, ...mocks };
  const exports = {};
  new Function('exports', 'require', ...Object.keys(globals), outputText)(
    exports, name => modules[name] ?? {}, ...Object.values(globals)
  );
  return exports;
}

test('El carrusel mantiene el centro y la separación al cambiar de dirección', () => {
  const { carouselOffset } = load('../services/carouselMotion.ts');
  for (const size of [71, 106, 212]) {
    const x = distance => carouselOffset(distance, size) * 106 / size;
    assert.equal(x(0), 0);
    for (const direction of [-1, 1]) {
      assert.ok(Math.abs(x(direction) - direction * 147) < 0.001);
      assert.ok(Math.abs(x(2 * direction) - x(direction) - direction * 114) < 0.001);
    }
  }
});

test('El carrusel interpola posición y escala juntas con márgenes fijos', () => {
  const { JSDOM } = require('jsdom');
  const { document } = new JSDOM('').window;
  const { AnimatedCardWrapper } = load('../components/AnimatedCardWrapper.tsx', {
    '@/hooks/useLauncherSettled': { useIntroReady: () => true, useSplashDone: () => true },
  }, { document });
  for (const isActive of [false, true]) {
    document.body.innerHTML = renderToStaticMarkup(React.createElement(AnimatedCardWrapper, { isActive }));
    const style = document.querySelector('.wps5-card-focus').style;
    assert.equal(style.marginInline, '37px');
    assert.equal(style.transform, 'translate3d(var(--wps5-card-x, 0px), 0, 0) scale(' + (isActive ? 1.585 : 1) + ')');
  }
  const css = document.head.textContent;
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /transition-property: transform;/);
  assert.match(css, /transition-duration: 420ms/);
  document.defaultView.close();
});

test('Los paneles animan la primera apertura y cancelan la salida al reabrir', async t => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<main></main>');
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const main = document.querySelector('main');
  const root = require('react-dom/client').createRoot(main);
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  let frame, timeout;
  const { usePresence, transition } = load('../components/launcherMotion.ts', {}, {
    requestAnimationFrame: fn => (frame = fn),
    cancelAnimationFrame: () => { frame = undefined; },
    setTimeout: fn => (timeout = fn),
    clearTimeout: () => { timeout = undefined; },
  });
  function Panel({ open }) {
    const { mounted, shown } = usePresence(open, 200);
    return mounted ? React.createElement('div', {
      style: transition({ opacity: shown ? 1 : 0 }, 'opacity transform', 200),
    }) : null;
  }
  const render = open => React.act(() => root.render(React.createElement(Panel, { open })));
  const advance = () => React.act(() => { frame(); });
  await render(true);
  const panel = main.firstChild;
  assert.match(panel.style.transition, /opacity 200ms.*transform 200ms/);
  await advance();
  assert.equal(panel.style.opacity, '0');
  await advance();
  assert.equal(panel.style.opacity, '1');
  await render(false);
  assert.equal(panel.style.opacity, '0');
  assert.equal(typeof timeout, 'function');
  await render(true);
  assert.equal(timeout, undefined);
  await advance();
  await advance();
  assert.equal(main.firstChild, panel);
  assert.equal(panel.style.opacity, '1');
  await render(false);
  await React.act(() => timeout());
  assert.equal(main.firstChild, null);
});

test('Reanimated recibe los cambios de movimiento del sistema sin recargar', async t => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('');
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = require('react-dom/client').createRoot(document.createElement('div'));
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  const preference = new window.EventTarget();
  preference.matches = true;
  window.matchMedia = () => preference;
  let current = 'system';
  const { DesktopMotionConfig } = load('../components/DesktopMotionConfig.tsx', {
    'react-native-reanimated': {
      ReduceMotion: { System: 'system', Always: 'always', Never: 'never' },
      useReducedMotion: () => true,
      ReducedMotionConfig: ({ mode }) => {
        React.useEffect(() => {
          current = mode;
          return () => { current = 'system'; };
        }, [mode]);
        return null;
      },
    },
  });
  await React.act(() => root.render(React.createElement(DesktopMotionConfig)));
  assert.equal(current, 'system');
  preference.matches = false;
  await React.act(() => { preference.dispatchEvent(new window.Event('change')); });
  assert.equal(current, 'never');
  preference.matches = true;
  await React.act(() => { window.dispatchEvent(new window.Event('focus')); });
  assert.equal(current, 'system');
});

test('Steam y Epic tienen tarjetas en el primer render, sin esperar al final de la intro', () => {
  const cache = {
    steam_games_A: JSON.stringify([{ id: 'steam_42', lastPlayed: 10, title: 'S' }]),
    steam_games_B: 'malformed',
    epic_games_cache: JSON.stringify([{ id: 'epic_7', lastPlayed: 20, title: 'E', isInstalled: true }]),
  };
  const mocks = {
    '@/hooks/useLauncherSettled': { useIntroDone: () => false },
    './useSteamDownloads': { useSteamDownloads: () => ({ downloads: [] }) },
    './useEpicInstalls': { useEpicInstalls: () => ({ downloads: [] }) },
    '@/services/epicLaunchService': { isEpicGameInstalled: g => g.isInstalled, resolveEpicLaunchPath: g => g.path },
    '@/services/steamLaunchService': { getSteamAppId: g => g.id, resolveLaunchPath: g => g.path },
    '@/services/onlineAutoSync': { fingerprintOnlineLibrary: () => '' },
  };
  const { useSteamSync } = load('../hooks/useSteamSync.ts', mocks, {
    localStorage: { getItem: key => cache[key] },
  });
  const { useLibrary } = load('../hooks/useLibrary.ts', mocks);
  function Home({ steamId }) {
    const options = { activeUser: { settings: { steamId } }, games: [], t: key => key, libraryTab: 'installed' };
    const sync = useSteamSync(options);
    const library = useLibrary({ ...options, ...sync, currentRenderedTab: 'Games' });
    return library.currentData.map(g => g.id).join(',');
  }
  const row = steamId => renderToStaticMarkup(React.createElement(Home, { steamId }));
  assert.equal(row('A'), '5,1,last_played,epic_7,steam_42,more_library');
  assert.equal(row('B'), '5,1,last_played,epic_7,more_library');
});

test('Al vincular Steam los manifiestos locales aparecen antes de abrir Colección', async t => {
  const dom = new (require('jsdom').JSDOM)('', { url: 'http://localhost/' });
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = require('react-dom/client').createRoot(document.createElement('div'));
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  window.electronAPI = { getSteamInstalledApps: true, getSteamInstalledAppsDetailed: true };
  const mocks = {
    '@/hooks/useLauncherSettled': { useIntroDone: () => true },
    './useSteamDownloads': { useSteamDownloads: () => ({ downloads: [] }) },
    './useEpicInstalls': { useEpicInstalls: () => ({ downloads: [] }) },
    '@/services/steamLaunchService': load('../services/steamLaunchService.ts'),
    '@/services/steamInstallService': {
      fetchSteamInstalledAppIds: async () => new Set(['42', '228980']),
      fetchSteamInstalledGamesDetailed: async () => [
        { appId: '42', name: 'Game' }, { appId: '228980', name: 'Redistributables' },
      ],
    },
    '@/services/steamUserService': { fetchSteamOwnedGames: async () => [
      { appid: 42, name: 'Game' }, { appid: 99, name: 'Other' },
    ] },
    '@/services/steamGridService': { fetchSteamGridData: async () => null },
    '@/services/steamWishlistService': { fetchWishlistDeals: async () => [] },
  };
  const { useSteamSync } = load('../hooks/useSteamSync.ts', mocks, {
    localStorage: window.localStorage,
    // No esperar los avisos diferidos de la lista de deseos.
    setTimeout: (fn, delay) => setTimeout(fn, delay).unref(),
  });
  const options = { t: key => key, games: [] };
  let sync;
  function Home({ steamId, libraryTab = 'installed' }) {
    sync = useSteamSync({ ...options, activeUser: { settings: { steamId } }, libraryTab });
    return null;
  }
  const render = (steamId, libraryTab) => React.act(async () =>
    root.render(React.createElement(Home, { steamId, libraryTab })));
  await render('');
  assert.equal(sync.steamGames.length, 0);
  await render('A');
  assert.deepEqual(sync.steamGames.map(g => g.id), ['steam_42']);
  assert.ok(sync.installedSteamAppIds.has('42'));
  await render('A', 'collection');
  assert.deepEqual(sync.steamGames.map(g => g.id), ['steam_42', 'steam_99']);
  await render('');
  assert.equal(sync.steamGames.length, 0);
});

test('La tarjeta sincronizada tarde no empieza oculta ni repite el escalonado', () => {
  const { AnimatedCardWrapper } = load('../components/AnimatedCardWrapper.tsx', {
    '@/hooks/useLauncherSettled': { useIntroReady: () => true, useSplashDone: () => true },
  });
  const card = syncedCard => renderToStaticMarkup(React.createElement(AnimatedCardWrapper, {
    syncedCard, isActive: true, entryIndex: 6,
  }, 'Juego'));
  assert.doesNotMatch(card(true), /wps5CardIn|opacity:0/);
  assert.match(card(true), /scale\(1\.585\)/);
  assert.doesNotMatch(card(true), /NaN/);
  assert.match(card(false), /wps5CardIn/);
});

test('El foco del centro de control cambia durante la entrada y se desactiva al expandir', () => {
  const { controlCardMotion, controlRowMotion, controlCenterCss } = load('../components/controlCenterMotion.ts');
  const idle = controlCardMotion(false, false, 60);
  const focused = controlCardMotion(true, false, 60);
  const expanded = controlCardMotion(true, true, 60);
  assert.equal(idle.card['--wps5-cc-focus'], '0');
  assert.equal(focused.card['--wps5-cc-focus'], '1');
  assert.equal(expanded.card['--wps5-cc-focus'], '0');
  assert.equal(idle.card.animation, focused.card.animation);
  assert.match(focused.card.transition, /--wps5-cc-focus 250ms/);
  assert.match(focused.badge.transform, /var\(--wps5-cc-focus\)/);
  assert.match(controlCenterCss, /prefers-reduced-motion: reduce/);
  assert.deepEqual(controlRowMotion(-252).transform, [{ translateX: -252 }]);
});

test('El panel anima el recorrido de ida y vuelta y mantiene las posiciones de las secciones', () => {
  const { panelStyles } = load('../components/home/panelMotion.ts');
  const at = (focusArea, panelIndex = 0) => panelStyles({
    focusArea, panelIndex, height: 1080, cardSize: 120, cardId: 'game', presentation: false,
  });
  const home = at('main_carousel');
  const play = at('game_panel');
  assert.equal(home.carouselStyle.height, 224);
  assert.equal(play.carouselStyle.height, 0);
  assert.equal(home.gameInfoPanelStyle.transform[0].translateY, 0);
  assert.equal(play.gameInfoPanelStyle.transform[0].translateY, -60);
  assert.equal(play.spacerStyle.minHeight, 740);
  assert.equal(at('game_panel', 2).spacerStyle.minHeight, 320);
  assert.equal(at('game_panel', 4).spacerStyle.minHeight, 270);
  for (const style of [home, play]) {
    assert.match(style.carouselStyle.transition, /height .*300ms/);
    assert.match(style.gameInfoPanelStyle.transition, /transform .*300ms/);
  }
});

test('El primer barrido espera al fondo decodificado y descarta respuestas atrasadas', async t => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('');
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = require('react-dom/client').createRoot(container);
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  const { CarouselBackground } = load('../components/home/CarouselBackground.tsx');
  async function select(index, inverted = false) {
    await React.act(() => root.render(React.createElement(CarouselBackground, {
      index, source: { uri: 'game-' + index }, inverted,
    })));
    await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 120)); });
    return container.querySelector('img[src="game-' + index + '"]');
  }
  const loaded = img => React.act(async () => { img.dispatchEvent(new window.Event('load')); });
  const first = await select(1);
  await loaded(first);
  assert.equal(first.style.visibility, 'visible');
  const slow = await select(2);
  let finish;
  slow.decode = () => new Promise(resolve => { finish = resolve; });
  await loaded(slow);
  assert.equal(slow.style.visibility, 'hidden');
  assert.equal(first.style.visibility, 'visible');
  const next = await select(3);
  await loaded(next);
  await React.act(async () => finish());
  assert.equal(container.querySelector('.wps5-bg-in'), next);
  assert.equal(container.querySelector('.wps5-bg-out'), first);
  assert.equal(next.style.getPropertyValue('--slide'), '44px');
  assert.equal(container.querySelectorAll('img').length, 2);
  await React.act(() => { next.dispatchEvent(new window.Event('animationend', { bubbles: true })); });
  assert.equal(container.querySelectorAll('img').length, 1);
  const reverse = await select(4, true);
  await loaded(reverse);
  assert.equal(reverse.style.getPropertyValue('--slide'), '-44px');
});

test('El inicio conserva las proporciones de la portada y de Jugar a 720p, 1080p y 4K', () => {
  const { panelStyles } = load('../components/home/panelMotion.ts');
  for (const height of [720, 1080, 2160]) {
    const scale = height / 1080;
    const cardSize = Math.round(106 * scale);
    const { headerStyle, carouselStyle, spacerStyle } = panelStyles({
      focusArea: 'main_carousel', panelIndex: 0, height, scale, cardSize, presentation: false,
    });
    const top = headerStyle.height + 10 * scale + cardSize * 20 / 106;
    const playBottom = headerStyle.height + 10 * scale + carouselStyle.height
      + carouselStyle.marginBottom + spacerStyle.minHeight - spacerStyle.paddingBottom;
    assert.ok(Math.abs(top - 126 * scale) < 1);
    assert.ok(Math.abs(playBottom - 917 * scale) < 1);
  }
});

test('El editor presenta una sola descripción, el estado del widget y la vista previa', () => {
  const { JSDOM } = require('jsdom');
  const empty = () => null;
  const { default: Editor, PANEL_WIDGETS } = load('../components/WidgetEditPanel.tsx', {
    'react-native': require('react-native-web'),
    '@expo/vector-icons': { Ionicons: empty, MaterialCommunityIcons: empty },
    './PSIcon': empty,
    './SpinningBorderSearch': empty,
    '@/constants/psIcons': { PSIcons: { cross: 'x', circle: 'b', square: 's', l1: 'q', r1: 'e' } },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
  });
  const render = (visible, focusedWidgetIndex) => renderToStaticMarkup(React.createElement(Editor, {
    visible, focusedWidgetIndex, windowWidth: 1920, windowHeight: 1080,
    visibility: { controller: false }, preview: React.createElement('span', null, 'preview'),
  }));
  assert.equal(render(false, 0), '');
  const doc = new JSDOM(render(true, 0)).window.document;
  assert.equal(doc.querySelectorAll('[role=switch]').length, PANEL_WIDGETS.length);
  assert.equal(doc.querySelector('[role=switch]').getAttribute('aria-checked'), 'false');
  assert.match(doc.body.textContent, /preview/);
  assert.match(doc.body.textContent, /widgetEdit.battery.desc/);
  assert.doesNotMatch(doc.body.textContent, /widgetEdit.trophies.desc/);
  assert.match(doc.body.textContent, /widgetEdit.add(?!Game)/);
  assert.match(render(true, 2), /widgetEdit.trophies.desc/);
});

test('El anillo rodea la portada con el mismo margen en los cuatro lados', () => {
  const { SpinningBorderConic } = load('../components/SpinningBorderConic.tsx', {
    './FocusMotion': load('../components/FocusMotion.tsx'),
  });
  const { AnimatedCardWrapper } = load('../components/AnimatedCardWrapper.tsx', {
    '@/hooks/useLauncherSettled': { useIntroReady: () => true, useSplashDone: () => true },
  });
  for (const cardSize of [71, 106, 212]) {
    const html = renderToStaticMarkup(React.createElement(AnimatedCardWrapper, {
      cardSize, isActive: true,
    }, React.createElement(SpinningBorderConic, { size: cardSize })));
    const spread = Number(html.match(/inset:-([0-9.]+)px/)[1]);
    const margin = Number(html.match(/margin-inline:([0-9.]+)px/)[1]);
    const scale = Number(html.match(/scale\(([0-9.]+)\)/)[1]);
    const gap = margin + 4 * cardSize / 106 - (scale - 1) * cardSize / 2 - spread * scale;
    assert.ok(Math.abs(gap * 106 / cardSize - 5) < 1);
    assert.match(html, /left:0;right:0;bottom:0/);
    assert.match(html, /wps-cover-sheen/);
    assert.equal(html.match(/wps-idle-glint/g)?.length, 1);
  }
});

test('Al cambiar de juego, Capturas y Noticias solo pasan por Logros si la fila existe', async t => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('');
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = require('react-dom/client').createRoot(document.createElement('div'));
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  let now = 1000;
  const { useFocusNavigation } = load('../hooks/useFocusNavigation.ts', {
    '@/services/soundService': { soundService: { playNavigation() {} } },
  }, { Date: { now: () => now } });
  const { GameInfoPanel } = load('../components/GameInfoPanel.tsx', {
    'react-native': { View: 'div', StyleSheet: { create: styles => styles } },
    '@/contexts/LanguageContext': { useTranslation: () => ({ language: 'es', t: key => key }) },
    '@/hooks/useLauncherSettled': { useLauncherSettled: () => false, useAnimClockReady: () => false },
    '../hooks/useAchievementWatcher': { useAchievementWatcher: () => ({}) },
    '../services/achievementWatcherService': { getRpcs3AppId: () => null },
    '../services/steamDescriptionService': { isPlaytimePlaceholder: () => false },
    '../services/steamLanguage': { STEAM_API_LANG: {} },
    '../services/steamLaunchService': { isSteamGame: () => false, getSteamAppId: () => null, getGameActionLabel() {} },
    '../services/gameTrophiesService': {
      getTrophyContextFromUser: () => ({}),
      getCachedGameTrophies: game => ({ summary: game.id === 'a' ? { achievements: [{}] } : null }),
    },
    './home/panelMotion': { sectionStyle() {} },
  });
  let nav, y;
  const empty = { current: null };
  function Home({ id }) {
    const [achievementCount, setCount] = React.useState(0);
    const activeItem = { id, title: 'Game' };
    nav = useFocusNavigation({
      achievementCount, currentData: [null, activeItem], steamMedia: [{}], steamNews: [{}],
      mainScrollRef: { current: { scrollTo: pos => { y = pos.y; } } },
      scrollRef: empty, mediaScrollRef: empty, newsScrollRef: empty, libraryGridRef: empty,
      mountTimeRef: { current: 0 }, selectedMediaIndex: null, resetInteraction() {}, setInputMode() {},
    });
    return React.createElement(GameInfoPanel, { activeItem, windowWidth: 1920, windowHeight: 1080,
      steamMedia: [{}], onAchievementCountChange: setCount });
  }
  const render = id => React.act(async () => root.render(React.createElement(Home, { id })));
  const key = async (key, expected) => {
    now += 200;
    await React.act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key })); });
    assert.equal(nav.gamePanelFocusIndex, expected);
    assert.ok(y < 270);
  };
  await render('a');
  await React.act(async () => { nav.setFocusArea('game_panel'); nav.setGamePanelFocusIndex(100); });
  await key('ArrowDown', 200);
  await key('ArrowDown', 4);
  await key('ArrowUp', 200);
  await key('ArrowUp', 100);
  await render('b');
  await key('ArrowDown', 4);
  await key('ArrowUp', 100);
});

test('Los huecos conservan sus coordenadas y el foco normal salta columnas vacías', () => {
  const { restoreWidgetOrder, computeWidgetColumns, widgetNeighbor, placeWidget } = load('../services/widgetLayout.ts');
  const { DEFAULT_WIDGET_IDS: ids } = load('../components/WidgetEditPanel.tsx');
  const sizes = { trophies: 1 };
  const order = restoreWidgetOrder(ids, ids, sizes);
  const all = computeWidgetColumns(order, () => true, sizes).flat();
  const hidden = ['trophies', 'friends', 'recently_played'];
  const grid = computeWidgetColumns(order, id => !hidden.includes(id), sizes);
  assert.deepEqual(grid.flat(), all.filter(item => !hidden.includes(item.id)));
  assert.equal(widgetNeighbor(grid, 1, 'right'), 7);
  assert.equal(widgetNeighbor(grid, 7, 'left'), 1);
  assert.equal(widgetNeighbor(grid, 1, 'down'), null);
  assert.equal(widgetNeighbor(grid, 1, 'up'), 'toolbar');
  assert.equal(widgetNeighbor(computeWidgetColumns(order, () => false, sizes), 1, 'right'), null);
  for (const item of all) {
    for (let slot = 0; slot < order.length; slot++) {
      const moved = placeWidget(order, item.id, slot, sizes);
      assert.deepEqual(moved.filter(Boolean).sort(), [...ids].sort());
      const occupied = new Set();
      for (const w of computeWidgetColumns(moved, () => true, sizes).flat()) {
        assert.ok(w.slot % 3 + w.rows <= 3);
        for (let i = 0; i < w.rows; i++) {
          assert.ok(!occupied.has(w.slot + i));
          occupied.add(w.slot + i);
        }
      }
    }
  }
});

test('Mover atraviesa un widget, ocupa un hueco, cancela y guarda sin arrastrar a los vecinos', async t => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('', { url: 'http://localhost' });
  global.window = dom.window;
  global.document = window.document;
  global.localStorage = window.localStorage;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = require('react-dom/client').createRoot(document.createElement('div'));
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.localStorage;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  let now = 1000;
  const layout = load('../services/widgetLayout.ts');
  const panel = load('../components/WidgetEditPanel.tsx', { '@/services/widgetLayout': layout });
  const { useFocusNavigation } = load('../hooks/useFocusNavigation.ts', {
    '@/services/widgetLayout': layout,
    '@/components/WidgetEditPanel': panel,
    '@/services/soundService': { soundService: { playNavigation() {}, playActivation() {}, playExitMenu() {} } },
  }, { Date: { now: () => now } });
  const empty = { current: null };
  const initial = panel.loadWidgetOrder({});
  let nav, order, sizes;
  const results = [];
  function Home() {
    const [widgetOrder, setWidgetOrder] = React.useState(initial);
    const [widgetSizes, setWidgetSizes] = React.useState({});
    sizes = widgetSizes;
    order = widgetOrder;
    nav = useFocusNavigation({
      currentData: [null, { id: '1' }], widgetOrder, setWidgetOrder,
      widgetVisibility: { store: false }, widgetSizes, setWidgetSizes,
      notices: [-1, -3].map(slot => ({ slot, open: () => results.push(slot) })),
      welcomeWidgetsRef: { current: {
        cycleResult: (id, delta) => results.push([id, delta]),
        openResult: id => results.push([id]),
      } },
      widgetColumns: layout.computeWidgetColumns(order, id => id !== 'store', widgetSizes),
      scrollRef: empty, mainScrollRef: empty, mediaScrollRef: empty, newsScrollRef: empty, libraryGridRef: empty,
      mountTimeRef: { current: 0 }, selectedMediaIndex: null, resetInteraction() {}, setInputMode() {},
    });
    return null;
  }
  const key = async key => {
    now += 200;
    await React.act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key })); });
  };
  await React.act(async () => root.render(React.createElement(Home)));
  await React.act(async () => {
    nav.setFocusArea('welcome_widgets');
    nav.setFocusIndex(initial.indexOf('news'));
  });
  await key('q');
  await key('e');
  await key('Enter');
  assert.deepEqual(results, [['news', -1], ['news', 1], ['news']]);
  await key('ArrowUp');
  assert.equal(nav.focusIndex, -1);
  await key('ArrowRight');
  await key('Enter');
  assert.equal(results.at(-1), -3);
  await key('ArrowDown');
  assert.equal(nav.focusIndex, initial.indexOf('controller'));
  await React.act(async () => nav.startWidgetMove('controller'));
  await key('ArrowUp');
  assert.equal(order[0], 'controller');
  assert.equal(order[1], '');
  await key('e');
  assert.equal(sizes.controller, 1);
  assert.deepEqual(panel.loadWidgetSizes(), {});
  await key('Escape');
  assert.deepEqual(sizes, {});
  assert.deepEqual(order, initial);
  assert.ok(nav.isWidgetEditOpen);
  await key('x');
  await key('ArrowRight');
  await key('ArrowRight');
  assert.equal(order[7], 'controller');
  assert.equal(order[4], 'trophies');
  assert.equal(order[1], 'store');
  assert.deepEqual(panel.loadWidgetOrder({}), initial);
  await key('Enter');
  assert.deepEqual(panel.loadWidgetOrder({}), order);
  assert.ok(nav.isWidgetEditOpen);
  await key('x');
  await key('e');
  await key('Enter');
  assert.equal(panel.loadWidgetSizes().controller, 1);
  assert.equal(order[6], 'controller');
});

test('Widgets scale with the carousel and move mode centers the selected column', () => {
  const empty = () => null;
  const views = [];
  let padding;
  const View = ({ style, children }) => {
    views.push(Object.assign({}, ...[style].flat(Infinity).filter(Boolean)));
    return React.createElement('div', null, children);
  };
  const { WelcomeWidgets } = load('../components/WelcomeWidgets.tsx', {
    'react-native': {
      View, Text: View, TouchableOpacity: View, Platform: { OS: 'web' },
      StyleSheet: { create: styles => styles },
      ScrollView: ({ contentContainerStyle, children }) => {
        padding = contentContainerStyle.paddingLeft;
        return children;
      },
    },
    'expo-image': { Image: empty },
    '@expo/vector-icons': { Ionicons: empty },
    './AnimatedSpinningBorders': { ScaleFadeBorder: empty },
    './WidgetEditPanel': { getWidgetMaxSize: () => 2 },
    '@/hooks/useLauncherSettled': { useIntroDone: () => false },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
  });
  for (const scale of [2 / 3, 1, 2]) {
    for (const moving of [false, true]) {
      views.length = 0;
      const html = renderToStaticMarkup(React.createElement(WelcomeWidgets, {
        windowWidth: 1920 * scale, windowHeight: 1080 * scale, gamepadInfo: {},
        notices: [{ slot: -3, label: 'widgets.newTheme' }],
        columns: [[], [{ id: 'trophies', slot: 4, rows: 1 }]],
        focusArea: moving ? 'welcome_widgets' : 'main_carousel', focusIndex: 4,
        isMoveMode: moving, movingWidgetId: moving ? 'trophies' : null,
      }));
      assert.equal(padding, (moving ? 708 : 180) * scale);
      assert.equal(html.includes('widgets.newTheme'), !moving);
      assert.ok(views.some(v => v.width === 504 * scale));
      assert.ok(views.some(v => v.minHeight === Math.round(152 * scale)));
      assert.ok(views.some(v => v.left === 528 * scale && v.bottom === Math.round(176 * scale)));
      assert.equal(views.filter(v => v.borderBottomColor === '#eee').length, moving ? 4 : 0);
    }
  }
});

test('Launcher only announces releases newer than the packaged version', async () => {
  const pkg = require('../package.json');
  assert.equal(require('../app.json').expo.version, pkg.version);
  let version = pkg.version;
  const notices = load('../services/systemNotices.ts', {
    '../package.json': pkg,
    '@/constants/themes': { VISUAL_THEMES: [] },
  }, {
    fetch: async () => ({ ok: true, json: async () => [{ version, link: 'https://example.com/update' }] }),
  });
  assert.equal(notices.version, pkg.version);
  assert.equal(await notices.checkLauncherUpdate(), undefined);
  const [major, minor, patch] = pkg.version.split('.').map(Number);
  version = [major, minor, patch + 1].join('.');
  assert.equal((await notices.checkLauncherUpdate()).version, version);
  version = '1.1.7';
  assert.equal(await notices.checkLauncherUpdate(), undefined);
});

test('System notices use verified versions and track unseen themes per profile', async () => {
  let version = '1.2.0';
  const notices = load('../services/systemNotices.ts', {
    '../package.json': { version: '1.1.9' },
    '@/constants/themes': { VISUAL_THEMES: [{ id: 'old' }, { id: 'new' }] },
    react: { useSyncExternalStore: (_, read) => read() },
  }, {
    localStorage: { getItem: key => key.endsWith('.a') ? '["old"]' : null, setItem() {} },
    fetch: async () => ({ ok: true, json: async () => [{ version, link: 'https://example.com/update' }] }),
  });
  assert.equal(notices.useThemeNotice('a'), 'new');
  notices.markThemesSeen('a');
  assert.equal(notices.useThemeNotice('a'), null);
  assert.equal(notices.useThemeNotice('b'), '');
  await notices.checkLauncherUpdate();
  assert.equal(notices.useRelease().version, version);
  version = '1.1.9';
  await notices.checkLauncherUpdate();
  assert.equal(notices.useRelease(), undefined);
});

test('La bienvenida solo aparece con datos vacíos y una lectura correcta', async () => {
  const { needsWelcome, GUIDE_SEEN } = load('../services/firstRun.ts');
  const storage = new (require('jsdom').JSDOM)('', { url: 'http://localhost/' }).window.localStorage;
  const db = { users: [], games: [], media: [] };
  const api = { getApps: async () => db };
  assert.equal(await needsWelcome(storage, api), true);
  for (const list of Object.values(db)) {
    list.push({ id: 'existing' });
    assert.equal(await needsWelcome(storage, api), false);
    list.pop();
  }
  for (const key of ['console_users', 'steam_games_42', 'epic_games_cache', 'console_last_user_id', GUIDE_SEEN]) {
    storage.setItem(key, '[1]');
    assert.equal(await needsWelcome(storage, api), false);
    storage.clear();
  }
  assert.equal(await needsWelcome(storage, { getApps: async () => { throw Error(); } }), false);
});

test('Primeros pasos mantiene las rutas y los atajos en los tres idiomas', () => {
  const { quickGuide } = load('../i18n/quickGuide.ts');
  for (const language of ['es', 'en', 'pt']) {
    const { pages } = quickGuide[language];
    assert.deepEqual(pages.map(page => page[3]), quickGuide.es.pages.map(page => page[3]));
    const instructions = topic => pages.find(page => page[3] === topic)[2].join(' ');
    assert.match(instructions('add'), /widget.*Share.*Home/i);
    assert.match(instructions('import'), /\.exe.*\.lnk/);
    assert.match(instructions('metadata'), /⋯/);
    assert.match(instructions('sources'), /SteamGridDB/);
    assert.match(instructions('overlay'), /✕/);
  }
});

test('Primer arranque espera al splash, permite volver y no se repite tras completar o saltar', async t => {
  const dom = new (require('jsdom').JSDOM)('', { url: 'http://localhost/' });
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const rootText = () => container.textContent;
  const root = require('react-dom/client').createRoot(container);
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  const view = ({ children }) => React.createElement('div', null, children);
  const empty = () => null;
  const sound = { soundService: { init() {}, playBack() {}, playNavigation() {}, playActivation() {} } };
  const globals = { localStorage: window.localStorage, requestAnimationFrame: () => 0, cancelAnimationFrame() {} };
  const translations = load('../i18n/translations.ts');
  const guide = load('../i18n/quickGuide.ts');
  const mocks = {
    'react-native': {
      Platform: { OS: 'web' }, View: view, Pressable: view, Modal: view, Text: view, TouchableOpacity: view,
      StyleSheet: { create: x => x }, Easing: { bezier() {} },
      Animated: { View: view, multiply() {}, timing: () => ({ start() {} }), Value: class { interpolate() {} } },
      useWindowDimensions: () => ({ width: 1920, height: 1080 }),
    },
    'react-native-reanimated': { __esModule: true, default: { View: view }, FadeInRight: { duration() {} } },
    'expo-linear-gradient': { LinearGradient: view }, '@expo/vector-icons': { Ionicons: empty },
    'expo-image': { Image: empty }, '@/components/AppVideo': { ResizeMode: { COVER: 'cover' } },
    '@/contexts/LanguageContext': { useTranslation: () => ({ language: 'es', setLanguage() {}, t: key => key }) },
    '@/i18n/translations': translations, '@/i18n/quickGuide': guide, '@/constants/psIcons': { PSIcons: {} },
    '@/services/firstRun': load('../services/firstRun.ts'), '@/services/soundService': sound,
    '../services/soundService': sound, './FocusMotion': { useTravel: empty, MenuPresence: empty, Sweep: empty },
    './PSIcon': empty, './BackgroundVideo': empty, './PowerExpandedCard': empty,
  };
  mocks['./QuickGuide'] = load('../components/QuickGuide.tsx', mocks);
  let loginChecks = 0;
  mocks['@/services/profileLogin'] = { automaticProfile() { loginChecks++; return null; } };
  const Selector = load('../components/UserSelectScreen.tsx', mocks, globals).default;
  const render = (key, inputEnabled) => React.act(async () =>
    root.render(React.createElement(Selector, { key, inputEnabled, allowAutoLogin: true })));
  const press = key => React.act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key, cancelable: true }));
  });
  const pages = guide.quickGuide.es.pages;
  const shown = index => {
    const [heading, route, steps] = pages[index];
    for (const part of [heading, route, ...steps]) assert.ok(rootText().includes(part), part);
  };
  let users = [];
  window.electronAPI = {
    getUsers: async () => users, getApps: async () => ({ games: [], media: [] }),
    saveUsers: list => { users = list; },
  };
  for (const mode of ['skip', 'complete']) {
    window.localStorage.clear();
    users = [];
    await render(mode, false);
    assert.equal(users.length, 0);
    await render(mode, true);
    shown(0);
    await press('Enter');
    shown(1);
    await press('Escape');
    shown(0);
    if (mode === 'skip') await press('s');
    else for (let i = 0; i < pages.length; i++) {
      shown(i);
      await press('Enter');
    }
    assert.equal(users[0].settings.language, 'es');
    assert.ok(rootText().includes('Player 1'));
    const before = loginChecks;
    await render(mode + '-again', true);
    assert.equal(loginChecks, before + 1);
    assert.ok(rootText().includes('Player 1'));
  }
  const { SettingsGuideScreen } = load('../components/settings/SettingsGuideScreen.tsx', {
    ...mocks, '../QuickGuide': mocks['./QuickGuide'],
    'react-native': { ...mocks['react-native'], ScrollView: view },
  });
  const saved = window.localStorage.getItem('console_users');
  await React.act(async () => root.render(React.createElement(SettingsGuideScreen, {
    styles: {}, s: n => n, onBack() {},
  })));
  await press('Enter');
  shown(0);
  await press('Escape');
  assert.ok(!rootText().includes(pages[0][0]));
  assert.equal(window.localStorage.getItem('console_users'), saved);
});

test('Profile selector is visible in the static export before the first window resize', () => {
  const { JSDOM } = require('jsdom');
  const empty = () => null;
  const Selector = load('../components/UserSelectScreen.tsx', {
    'react-native': { ...require('react-native-web'), useWindowDimensions: () => ({ width: 0, height: 0 }) },
    '@/components/AppVideo': { ResizeMode: { COVER: 'cover' } },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
    '@/constants/psIcons': { PSIcons: {} },
    '@expo/vector-icons': { Ionicons: empty },
    'expo-image': { Image: empty },
    './FocusMotion': { useTravel: empty, MenuPresence: empty, Sweep: empty },
    './PSIcon': empty, './BackgroundVideo': empty, './PowerExpandedCard': empty,
  }).default;
  const html = renderToStaticMarkup(React.createElement(Selector, { inputEnabled: false }));
  const doc = new JSDOM(html).window.document;
  const layer = [...doc.querySelectorAll('div')].find(el => el.style.width === '1920px');
  assert.ok(layer.textContent.includes('userSelect.title'));
  assert.equal(layer.style.transform, 'scale(1)');
});

test('Profile menu has two actions, keeps cancel selected and matches the game menu', () => {
  const { JSDOM } = require('jsdom');
  const native = { ...require('react-native-web'), useWindowDimensions: () => ({ width: 1920, height: 1080 }) };
  const motion = load('../components/FocusMotion.tsx', { 'react-native': native });
  const mocks = { 'react-native': native, './FocusMotion': motion,
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) } };
  const Profile = load('../components/ProfileContextMenu.tsx', mocks).default;
  const { default: Game, libraryMenuPosition } = load('../components/GameContextMenu.tsx', mocks);
  const Dropdown = load('../components/ProfileDropdownMenu.tsx', {
    ...mocks, '@expo/vector-icons': { Ionicons: () => null },
    '@/assets/images/logo-trophy.png': { uri: 'trophy.png' },
  }).default;
  const render = (component, props) => new JSDOM(renderToStaticMarkup(React.createElement(component, props))).window.document;
  const labels = doc => Array.from(doc.querySelectorAll('[role=button]'), row => row.textContent);
  const profile = render(Profile, { mode: 'menu', focusedIndex: 0, scale: 1 });
  assert.deepEqual(labels(profile), ['userSelect.rename\u2026', 'userSelect.deleteProfile']);
  const confirm = render(Profile, { mode: 'confirm', focusedIndex: 1, scale: 1 });
  assert.equal(confirm.querySelector('[aria-current=true]').textContent, 'common.cancel');
  const game = render(Game, { mode: 'carousel', focusedIndex: 3 });
  assert.equal(labels(game).length, 5);
  assert.equal(game.querySelector('[aria-current=true]').textContent, 'context.favorite');
  assert.equal(game.querySelector('.wps-motion').style.width, '540px');
  const library = render(Game, { mode: 'library', focusedIndex: 3, isEpicInstalled: true });
  assert.equal(labels(library).length, 6);
  assert.equal(library.querySelector('[aria-current=true]').textContent, 'context.epicUninstall');
  assert.equal(library.querySelector('.wps-motion').style.width, '540px');
  const collections = render(Game, { mode: 'library', submenuMode: 'collections', submenuFocusIndex: 11,
    collections: Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: 'List ' + i })) });
  assert.equal(collections.querySelector('[aria-current=true]').textContent, 'List 10');
  assert.equal(collections.querySelector('.wps-motion').style.overflowY, 'auto');
  const dropdown = render(Dropdown, { focusedIndex: 2, activeUser: { name: 'Angel' }, isOnline: true });
  assert.equal(dropdown.querySelector('.wps-motion').style.width, '652px');
  for (const row of dropdown.querySelectorAll('[role=button]')) {
    assert.equal(row.style.width, '100%');
  }
  const status = dropdown.querySelector('[role=button]').lastElementChild.lastElementChild;
  assert.equal(status.style.marginLeft, '24px');
  assert.equal(status.style.gap, '14px');
  assert.equal(labels(dropdown).length, 5);
  assert.equal(dropdown.querySelector('[aria-current=true]').textContent, 'profile.trophies');
  for (const scale of [0.75, 1, 2]) {
    const width = 1920 * scale, height = 1080 * scale;
    for (const col of [0, 1, 2, 3, 4]) {
      const rect = { left: (214 + col * 326) * scale, top: 920 * scale, width: 302 * scale };
      const { left, top } = libraryMenuPosition(rect, width, height, 6);
      const right = left + 540 * scale;
      assert.ok(left >= 0 && right <= width && (right < rect.left || left > rect.left + rect.width));
      assert.ok(top >= 0 && top + 446 * scale <= height);
    }
  }
  for (const doc of [profile, confirm, game, library, collections, dropdown]) {
    assert.match(doc.querySelector('.wps-motion').style.animation, /wpsPanel/);
    assert.equal(doc.querySelectorAll('.wps-idle-glint').length, 1);
    assert.ok(doc.querySelector('[aria-current=true] .wps-idle-glint'));
  }
});

test('Control center panels stay centered over their slots at different resolutions', () => {
  const { controlMetrics } = load('../components/ControlPanel.tsx');
  for (const [w, h] of [[1280, 720], [1920, 1080], [3440, 1440], [3840, 2160]]) {
    const m = controlMetrics(w, h);
    const step = (m.button.width + 2 * m.button.marginHorizontal) * m.bar.transform[0].scale;
    for (const [index, width] of [[1, 700], [2, 700], [3, 700], [4, 580], [5, 700], [6, 700], [8, 576], [10, 700]]) {
      const panel = m.panel(index, width);
      const center = panel.left + width / 2;
      assert.ok(Math.abs(center - (w / 2 + (index - 5) * step)) < .01);
      const visibleWidth = (index === 4 ? 700 : width) * m.scale;
      assert.ok(center + visibleWidth / 2 < w && center - visibleWidth / 2 > 0);
      assert.ok(panel.bottom + 800 * m.scale < h);
      assert.ok(panel.bottom > m.bottom + m.bar.height / 2 + step / 2);
    }
  }
});

test('Notifications, Friends and Downloads share Sound panel styling and motion', () => {
  const { JSDOM } = require('jsdom');
  const native = { ...require('react-native-web'), useWindowDimensions: () => ({ width: 1920, height: 1080 }) };
  const mocks = {
    'react-native': native, '@expo/vector-icons': { Ionicons: () => null },
    './PSIcon': () => null, '@/constants/psIcons': { PSIcons: {} },
    'expo-image': { Image: () => null },
    '@/contexts/UserContext': { useUser: () => ({ activeUser: null }) },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
    '@/services/toastService': { toastService: { getHistory: () => [] } },
    '@/hooks/useEpicInstalls': { useEpicInstalls: () => ({ downloads: [] }) },
    '@/hooks/useSteamDownloads': { useSteamDownloads: () => ({ downloads: [], completedDownloads: [] }) },
  };
  mocks['./FocusMotion'] = load('../components/FocusMotion.tsx', mocks);
  mocks['./ControlPanel'] = load('../components/ControlPanel.tsx', mocks);
  for (const [name, index] of [['Notifications', 2], ['Friends', 3], ['Downloads', 5]]) {
    const Card = load('../components/' + name + 'ExpandedCard.tsx', mocks).default;
    const render = isOpen => renderToStaticMarkup(React.createElement(Card, { isOpen, onClose() {}, notifications: [] }));
    const doc = new JSDOM(render(true)).window.document;
    const panel = doc.querySelector('[role=dialog]');
    assert.equal(panel.style.width, '700px');
    assert.equal(panel.style.left, (610 + (index - 5) * 88) + 'px');
    assert.match(panel.firstChild.style.animation, /controlRise 300ms.*controlFade 250ms/);
    assert.doesNotMatch(render(false), /role="dialog"/);
  }
});

test('Music scales its original 580 by 660 layout as a unit', () => {
  const { JSDOM } = require('jsdom');
  const native = require('react-native-web');
  const { controlMetrics } = load('../components/ControlPanel.tsx');
  for (const width of [1280, 1920, 3840]) {
    const metrics = controlMetrics(width, width * 9 / 16);
    const Music = load('../components/MusicExpandedCard.tsx', {
      'react-native': native,
      '@/components/launcherMotion': load('../components/launcherMotion.ts'),
      './ControlPanel': { useControlBar: () => metrics },
      '@expo/vector-icons': { Ionicons: () => null },
      './PSIcon': () => null, '@/constants/psIcons': { PSIcons: {} },
      '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
      '@/hooks/useSystemMedia': { useSystemMedia: () => ({ nowPlaying: null }) },
      '@/services/musicHistoryService': { musicHistoryService: { getHistory: () => [] } },
      '@/services/systemMediaService': { getAppIconName: () => ({}) },
    }).default;
    const html = renderToStaticMarkup(React.createElement(Music, { isOpen: true, onClose() {} }));
    const card = new JSDOM(html).window.document.querySelector('[style*="height:660px"]');
    assert.equal(card.style.width, '580px');
    assert.equal(card.parentElement.style.transform, 'scale(' + metrics.scale * 700 / 580 + ')');
    assert.match(html, /musicExpanded.recentlyPlayed/);
  }
});

test('Power and overlay actions use the shared panel and closing a game requires confirmation', async t => {
  const native = { ...require('react-native-web'), useWindowDimensions: () => ({ width: 1920, height: 1080 }) };
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<main></main>');
  global.window = dom.window;
  global.document = window.document;
  document.hasFocus = () => true;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = require('react-dom/client').createRoot(document.querySelector('main'));
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  const calls = [];
  window.electronAPI = {
    getActiveGameInfo: async () => ({ id: 'test', title: 'Sample' }),
    closeCurrentGame: async id => { calls.push(id); return { success: false }; },
  };
  const empty = () => null;
  const mocks = {
    'react-native': native, '@expo/vector-icons': { Ionicons: empty },
    '@/components/launcherMotion': load('../components/launcherMotion.ts'),
    'expo-blur': { BlurView: native.View },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
    '@/services/soundService': { soundService: { playNavigation: empty } },
    '@/hooks/useConsoleNotifications': { useConsoleNotifications: empty },
    '@/hooks/useGamepadInput': { useGamepadInput: empty },
    '@/constants/psIcons': { PSIcons: {} }, '@/components/AccessoryStatus': { AccessoryStatus: empty },
  };
  for (const name of ['MusicExpandedCard', 'FriendsExpandedCard', 'DownloadsExpandedCard', 'SoundExpandedCard',
    'NotificationsExpandedCard', 'OverlayCards', 'ConsoleNotificationsHost', 'PSIcon', 'RadarFocusWrapper']) {
    mocks['@/components/' + name] = empty;
  }
  mocks['./FocusMotion'] = load('../components/FocusMotion.tsx', mocks);
  mocks['./ControlPanel'] = mocks['@/components/ControlPanel'] = load('../components/ControlPanel.tsx', mocks);
  const press = key => React.act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key })); });
  const dialog = () => document.querySelector('[role=dialog]');
  const Power = load('../components/PowerExpandedCard.tsx', mocks).default;
  await React.act(() => root.render(React.createElement(Power, {
    index: 10, isOpen: true, onClose: empty, onSelectAction: id => calls.push(id),
  })));
  assert.equal(dialog().style.left, '1050px');
  assert.match(dialog().firstChild.style.animation, /controlRise 300ms/);
  await press('ArrowDown');
  await press('ArrowDown');
  await press('Enter');
  assert.deepEqual(calls, ['close']);
  const Overlay = load('../app/overlay.tsx', mocks).default;
  await React.act(async () => root.render(React.createElement(Overlay)));
  await press('Enter');
  assert.equal(dialog().style.left, '258px');
  assert.match(dialog().textContent, /Sample.*overlay.resume.*overlay.close/);
  for (let i = 0; i < 3; i++) await press('ArrowDown');
  await press('Enter');
  assert.match(dialog().textContent, /overlay.confirmClose/);
  await press('ArrowUp');
  assert.doesNotMatch(dialog().textContent, /overlay.confirmClose/);
  await press('ArrowDown');
  await press('Enter');
  assert.deepEqual(calls, ['close']);
  await press('Enter');
  assert.deepEqual(calls, ['close', 'test']);
});

test('Accessories reads the controller battery and returns from the guide before closing', async t => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<main></main>');
  global.window = dom.window;
  global.document = window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = require('react-dom/client').createRoot(document.querySelector('main'));
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  const native = { ...require('react-native-web'), useWindowDimensions: () => ({ width: 1920, height: 1080 }) };
  const mocks = { 'react-native': native, '@expo/vector-icons': { Ionicons: () => null } };
  window.electronAPI = { getPsBatteries: async () => [{ model: 'DualSense', battery: .63 }] };
  const { AccessoryStatus } = load('../components/AccessoryStatus.tsx', {
    ...mocks, './PSIcon': () => null, '@/constants/psIcons': { PSIcons: {} },
    './ControlPanel': load('../components/ControlPanel.tsx', mocks),
    './FocusMotion': load('../components/FocusMotion.tsx', mocks),
    '@/services/soundService': { soundService: { playNavigation() {} } },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
  }, { navigator: { getGamepads: () => [] } });
  let closed = false;
  await React.act(async () => root.render(React.createElement(AccessoryStatus, { open: true, onClose: () => { closed = true; } })));
  const press = key => React.act(() => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key })); });
  assert.match(document.body.textContent, /DualSense63%/);
  await press('ArrowDown');
  await press('Enter');
  assert.match(document.body.textContent, /common.navigate/);
  await press('Escape');
  assert.equal(closed, false);
  assert.match(document.body.textContent, /DualSense/);
  await press('Escape');
  assert.equal(closed, true);
});

test('Directional highlight follows horizontal and vertical steps, including reversal', () => {
  const { travelDirection } = load('../components/FocusMotion.tsx');
  assert.equal(travelDirection(-1, Infinity), 'left');
  assert.equal(travelDirection(1, Infinity), 'right');
  assert.equal(travelDirection(-1, 1), 'up');
  assert.equal(travelDirection(1, 1), 'down');
  assert.equal(travelDirection(-5, 5), 'up');
  assert.equal(travelDirection(1, 5), 'right');
});

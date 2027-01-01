'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, deps) {
  const source = fs.readFileSync(require.resolve(file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, (key) => deps[key] ?? require(key));
  return exports;
}

const service = load('../services/steamSpecialsService.ts', { 'react-native': { Platform: { OS: 'web' } } });
const deal = { id: 10, name: 'Oferta', type: 0, final_price: 199, original_price: 999, discount_percent: 80 };
const feed = {
  specials: { items: [deal, { ...deal, type: 1, id: 42 }] },
  top_sellers: { items: [deal] },
  new_releases: { items: [{ id: 20, name: 'Estreno', type: 0, final_price: 0 }] },
  coming_soon: { items: [{ id: 30, name: 'Futuro', type: 0, final_price: 0 }] },
};

test('Steam distingue descuentos, gratuitos y reservas sin duplicar aplicaciones ni enlazar paquetes', () => {
  const offers = service.mapSteamFeed(feed);
  assert.deepEqual(
    offers.map((g) => g.price),
    ['US$1.99', 'Gratis', 'Próximamente'],
  );
  assert.equal(offers[0].topSeller, true);
  assert.equal(offers[0].originalPrice, 'US$9.99');
  assert.equal(offers[0].url, 'https://store.steampowered.com/app/10/');
  assert.deepEqual(service.mapSteamFeed({ success: false }), []);
});

test('La búsqueda acepta el formato de precios de storesearch y no inventa precios', () => {
  const items = [
    { id: 11, type: 'app', name: 'Uno', price: { initial: 2000, final: 500 } },
    { id: 12, type: 'app', name: 'Dos' },
  ];
  const games = service.mapSteamFeed({ items }, true);
  assert.equal(games[0].discountPercent, 75);
  assert.equal(games[1].price, 'Ver precio');
});

test('Navegación con eventos del mando, guardados por perfil, apertura y salida', async (t) => {
  const { JSDOM } = require('jsdom');
  const { window } = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(global, {
    window,
    document: window.document,
    localStorage: window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;
  const transitions = [];
  let reduceMotion = false;
  window.matchMedia = () => ({ matches: reduceMotion });
  window.HTMLElement.prototype.animate = function (frames) {
    const entry = { start: frames[0].transform, cancelled: false };
    transitions.push(entry);
    return {
      cancel() {
        entry.cancelled = true;
      },
    };
  };
  let keyboard;
  const opened = [];
  const Stub = ({ children }) => React.createElement('div', null, children);
  const ScrollView = ({ children, ref }) => {
    React.useImperativeHandle(ref, () => ({ scrollTo() {} }));
    return React.createElement(Stub, null, children);
  };
  const deps = {
    react: { ...React, default: React },
    'react-native': {
      View: ({ children, ref }) => React.createElement('div', { ref }, children),
      Modal: Stub,
      Pressable: Stub,
      Text: Stub,
      ScrollView,
      Platform: { OS: 'web' },
      Linking: { openURL: (url) => opened.push(url) },
      StyleSheet: { absoluteFillObject: {} },
      useWindowDimensions: () => ({ width: 1920, height: 1080 }),
    },
    'expo-image': { Image: Stub },
    'expo-linear-gradient': { LinearGradient: Stub },
    '@expo/vector-icons': { Ionicons: Stub },
    './VirtualKeyboard': {
      default: (props) => {
        keyboard = props;
        return null;
      },
    },
    '@/services/soundService': { soundService: { playActivation() {}, playNavigation() {} } },
    '@/services/steamSpecialsService': service,
    '@/assets/images/SteamStore.png': 1,
    '@/assets/images/Store.png': 2,
    '../services/playStationCatalog': load('../services/playStationCatalog.ts', {
      './psnMetadataService': load('../services/psnMetadataService.ts', {}),
    }),
  };
  const catalog = load('../services/steamCatalog.ts', {});
  const requests = [];
  window.electronAPI = {
    fetchSteamSpecials: async () => ({
      items: Array.from({ length: 7 }, (_, i) => ({ ...deal, id: 200 + i, name: 'Resultado ' + i })),
    }),
    fetchSteamPage: async (params) => {
      if (params.assets) return { response: { store_items: [] } };
      requests.push(params);
      if (params.appid)
        return {
          [params.appid]: {
            data: { publishers: ['Estudio ' + params.appid], screenshots: [{ path_full: 'test.jpg' }] },
          },
        };
      return {
        total_count: 10,
        results_html: Array.from(
          { length: 10 },
          (_, i) =>
            '<a class="search_result_row" href="/app/' +
            (100 + i) +
            '/"><span class="title">Juego ' +
            i +
            '</span><div class="search_price_discount_combined" data-price-final="299"><div class="discount_block"></div></div></a>',
        ).join(''),
      };
    },
  };
  deps['../services/steamCatalog'] = catalog;
  deps['./FocusMotion'] = load('../components/FocusMotion.tsx', deps);
  deps['./SteamStorePages'] = load('../components/SteamStorePages.tsx', deps);
  const Store = load('../components/SteamStore.tsx', deps).default;
  const root = createRoot(document.getElementById('root'));
  t.after(() => {
    act(() => root.unmount());
    window.close();
    for (const prop of ['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT']) delete global[prop];
  });
  let closed = false;
  await act(async () =>
    root.render(
      React.createElement(Store, {
        userId: 'test',
        open: true,
        offers: service.mapSteamFeed(
          Object.fromEntries(
            Object.entries(feed).map(([category, { items }]) => [
              category,
              { items: [0, 1, 2].map((n) => ({ ...items[0], id: items[0].id + n })) },
            ]),
          ),
        ),
        close: () => {
          closed = true;
        },
      }),
    ),
  );
  const press = (key) =>
    act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key }));
    });
  assert.equal(transitions.length, 0);
  await press('q');
  assert.equal(transitions[0].start, 'translate3d(-4%,0,0)');
  const outgoing = transitions.slice();
  await press('e');
  assert.ok(outgoing.every((entry) => entry.cancelled));
  assert.equal(transitions[outgoing.length].start, 'translate3d(4%,0,0)');
  reduceMotion = true;
  const count = transitions.length;
  await press('e');
  assert.match(document.body.textContent, /Mayores descuentos/);
  await press('q');
  assert.equal(transitions.length, count);
  reduceMotion = false;
  for (const [heading, id] of [
    [/Mayores descuentos/, 10],
    [/Estreno destacado/, 20],
    [/Lanzamiento destacado/, 30],
  ]) {
    await press('e');
    assert.match(document.body.textContent, heading);
    assert.equal(document.querySelectorAll('.wps-idle-glint').length, 1);
    assert.equal(document.querySelectorAll('.lib-spinning-inner').length, 1);
    assert.ok(document.querySelector('.wps-travel'));
    for (const next of [id + 1, id + 2]) {
      await press('ArrowDown');
      await press('Enter');
      assert.match(document.body.textContent, new RegExp('Estudio ' + next));
      await press('Escape');
    }
  }
  for (let i = 0; i < 3; i++) await press('q');
  assert.match(document.body.textContent, /Ofertas destacadas/);
  assert.equal(document.querySelectorAll('.wps-idle-glint').length, 1);
  assert.equal(document.querySelectorAll('.lib-spinning-inner').length, 1);
  assert.ok(document.querySelector('.wps-travel'));
  await press('ArrowDown');
  await press('ArrowDown');
  assert.match(document.body.textContent, /Ver oferta/);
  await press('Enter');
  assert.match(document.body.textContent, /Estudio 10/);
  await press('Escape');
  await press('ArrowUp');
  await press('x');
  assert.equal(JSON.parse(localStorage.getItem('steam-saved:test'))[0].title, 'Estreno');
  await press('Enter');
  assert.deepEqual(opened, []);
  assert.match(document.body.textContent, /Estudio 20/);
  await press('Enter');
  assert.deepEqual(opened, ['https://store.steampowered.com/app/20/']);
  await press('Escape');
  await press('q');
  assert.match(document.body.textContent, /Guardados en este perfil/);
  await press('x');
  assert.equal(localStorage.getItem('steam-saved:test'), '[]');
  await press('t');
  assert.ok(keyboard.visible);
  await act(async () => keyboard.onConfirm('Prueba'));
  function checkGrid() {
    assert.equal(document.querySelectorAll('.wps-idle-glint').length, 1);
    assert.equal(document.querySelectorAll('.lib-spinning-inner').length, 1);
    assert.ok(document.querySelector('.wps-travel'));
    assert.doesNotMatch(document.body.textContent, /Ver oferta|Ver detalles|AHORRA EL/);
  }
  checkGrid();
  for (let i = 0; i < 7; i++) {
    if (i) await press('ArrowRight');
    await press('x');
  }
  await press('ArrowUp');
  assert.match(document.body.textContent, /Resultado 1/);
  await press('ArrowDown');
  await press('Enter');
  assert.match(document.body.textContent, /Estudio 206/);
  await press('Escape');
  await press('e');
  await press('q');
  checkGrid();
  await press('ArrowDown');
  await press('ArrowRight');
  await press('x');
  assert.match(document.body.textContent, /6 \/ 6/);
  await press('Enter');
  assert.match(document.body.textContent, /Estudio 201/);
  await press('Escape');
  await press('q');
  assert.match(document.body.textContent, /Todos los juegos de Steam/);
  assert.equal(document.querySelectorAll('.lib-spinning-inner').length, 1);
  assert.match(document.body.textContent, /US\$2.99/);
  await press('ArrowDown');
  await press('ArrowRight');
  await press('Enter');
  assert.match(document.body.textContent, /Estudio 106/);
  await press('ArrowDown');
  await press('Enter');
  await press('Escape');
  await press('Escape');
  assert.match(document.body.textContent, /Estudio 106/);
  await press('Escape');
  await press('Enter');
  assert.match(document.body.textContent, /Estudio 106/);
  await press('Escape');
  await press('f');
  await press('ArrowRight');
  for (let i = 0; i < 5; i++) await press('ArrowDown');
  await press('Enter');
  assert.equal(requests.at(-1).sort_by, 'Released_ASC');
  await press('Escape');
  assert.equal(closed, false);
  await press('Escape');
  assert.ok(closed);

  const psGames = Array.from({ length: 12 }, (_, i) => ({
    id: 'PS' + i,
    title: 'Juego PS ' + i,
    platforms: ['PS5'],
    price: 'US$19.99',
    image: 'cover.jpg',
    type: i < 8 ? 'offer' : 'release',
    discountPercent: i < 4 ? 50 : undefined,
    recent: i >= 4 && i < 8,
    url: 'https://store.playstation.com/es-co/product/PS' + i,
    screenshots: ['shot.jpg'],
  }));
  const psRequests = [];
  t.mock.method(global, 'fetch', async (url) => {
    const request = new URL(url);
    psRequests.push(request);
    if (request.pathname === '/api/store/playstation/page')
      return Response.json({ games: psGames, count: 12, total: 12 });
    if (request.pathname === '/api/psn/search')
      return Response.json({ results: psGames.map((g) => ({ ...g, name: g.title, coverUrl: g.image })) });
    return Response.json({ id: 'PS0', url: psGames[0].url, genres: ['Acción'], publisher: 'Estudio PS' });
  });
  const steamSaved = localStorage.getItem('steam-saved:test');
  await act(async () =>
    root.render(React.createElement(Store, { key: 'ps5', ps: true, userId: 'test', open: true, offers: psGames })),
  );
  assert.match(document.body.textContent, /PlayStation Store/);
  assert.doesNotMatch(document.body.textContent, /steam/i);
  await press('e');
  assert.match(document.body.textContent, /Oferta destacada/);
  await press('e');
  assert.match(document.body.textContent, /Estreno destacado/);
  await press('e');
  assert.match(document.body.textContent, /Lanzamiento destacado/);
  await press('e');
  assert.match(document.body.textContent, /Todos los juegos de PS5/);
  await press('f');
  await press('ArrowDown');
  await press('ArrowRight');
  for (let i = 0; i < 3; i++) await press('ArrowDown');
  await press('Enter');
  assert.equal(psRequests.at(-1).searchParams.get('genre'), 'ACTION');
  await press('Enter');
  assert.match(document.body.textContent, /Estudio PS/);
  assert.match(document.body.textContent, /Multimedia/);
  await press('Enter');
  assert.equal(opened.at(-1), psGames[0].url);
  await press('Escape');
  await press('e');
  await press('t');
  await act(async () => keyboard.onConfirm('aventura'));
  checkGrid();
  assert.match(document.body.textContent, /Juego PS 0/);
  await press('ArrowDown');
  await press('x');
  assert.equal(JSON.parse(localStorage.getItem('ps5-saved:test'))[0].id, 'PS5');
  assert.equal(localStorage.getItem('steam-saved:test'), steamSaved);
  await press('e');
  await press('q');
  checkGrid();
  assert.match(document.body.textContent, /Juego PS 5/);
  assert.doesNotMatch(document.body.textContent, /steam/i);

  // Comprueba el listener global incluso si recibe el evento sin que el modal lo intercepte.
  const { useFocusNavigation } = load('../hooks/useFocusNavigation.ts', {
    'react-native': { Platform: { OS: 'web' } },
    '@/components/WidgetEditPanel': {},
    '@/services/widgetLayout': {},
    '@/services/soundService': { soundService: { playTab() {} } },
  });
  let navigation;
  const changes = [];
  function Launcher({ source = 'steam' }) {
    navigation = useFocusNavigation({
      activeUser: { settings: { storeSource: source } },
      currentData: [{ id: '1' }, { id: '5' }],
      libraryGridRef: { current: null },
      mainScrollRef: { current: null },
      mountTimeRef: { current: 0 },
      selectedMediaIndex: null,
      setActiveTab: (update) => changes.push(update('Games')),
      resetInteraction() {},
      setInputMode() {},
    });
    return null;
  }
  await act(async () => root.render(React.createElement(Launcher)));
  await act(async () => navigation.setFocusArea('game_panel'));
  await press('e');
  await press('q');
  assert.deepEqual(changes, []);
  await act(async () => root.render(React.createElement(Launcher, { source: 'ps5' })));
  await press('e');
  await press('q');
  assert.deepEqual(changes, []);
  await act(async () => navigation.setFocusArea('main_carousel'));
  await press('e');
  assert.deepEqual(changes, ['Media']);
});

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
    const library = useLibrary({ ...options, ...sync, gamesLimit: 12, currentRenderedTab: 'Games' });
    return library.currentData.map(g => g.id).join(',');
  }
  const row = steamId => renderToStaticMarkup(React.createElement(Home, { steamId }));
  assert.equal(row('A'), '5,1,last_played,epic_7,steam_42,more_library');
  assert.equal(row('B'), '5,1,last_played,epic_7,more_library');
});

test('La tarjeta sincronizada tarde no empieza oculta ni repite el escalonado', () => {
  const { AnimatedCardWrapper } = load('../components/AnimatedCardWrapper.tsx', {
    '@/hooks/useLauncherSettled': { useIntroReady: () => true, useSplashDone: () => true },
  });
  const card = syncedCard => renderToStaticMarkup(React.createElement(AnimatedCardWrapper, {
    syncedCard, isActive: true, entryIndex: 6,
  }, 'Juego'));
  assert.doesNotMatch(card(true), /wps5CardIn|opacity:0/);
  assert.match(card(true), /scale\(1.5\)/);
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

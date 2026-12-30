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

test('La transición del fondo comienza en tres frames a 30 Hz y a 60 Hz', () => {
  for (const hz of [30, 60]) {
    const pending = [];
    const { afterPaint } = load('../hooks/useLauncherSettled.ts', {}, {
      performance: { now: () => 0 },
      requestAnimationFrame: fn => pending.push(fn),
    });
    let starts = 0;
    afterPaint(() => starts++);
    for (let i = 1; i <= 3; i++) pending.shift()?.(i * 1000 / hz);
    assert.equal(starts, 1);
    assert.equal(pending.length, 0);
  }
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');

// Ejecutar el hook real sin arrancar Metro, Electron ni la sincronización online.
function loadLibraryHook() {
  const source = fs.readFileSync(require.resolve('../hooks/useLibrary.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const modules = {
    react: React,
    'react-native': { Platform: { OS: 'web' } },
    '@/services/onlineAutoSync': {
      fingerprintOnlineLibrary: () => '',
      notifyOnlineLibraryChanged() {},
      markOnlineLibraryLoaded() {},
    },
    '@/services/epicLaunchService': {
      isEpicGameInstalled: game => game.isInstalled === true,
      resolveEpicLaunchPath: game => game.path,
    },
    '@/services/steamLaunchService': {
      resolveLaunchPath: game => game.path,
      getSteamAppId: game => game.id.replace('steam_', ''),
    },
  };
  const exports = {};
  new Function('exports', 'require', outputText)(exports, name => modules[name] ?? name);
  return exports.useLibrary;
}

test('Último jugado solo sustituye la tarjeta de Inicio y conserva el catálogo', async t => {
  const dom = new JSDOM('', { url: 'http://localhost/' });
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
  const games = [
    { id: 'a', title: 'A', lastPlayed: 20, isFavorite: true },
    { id: 'b', title: 'B', lastPlayed: 10 },
    { id: 'p', title: 'P', lastPlayed: 30, isPinned: true },
  ];
  window.electronAPI = {
    getApps: async () => ({ games }),
    updateApp: patch => Object.assign(games.find(g => g.id === patch.id), patch),
  };
  const useLibrary = loadLibraryHook();
  const options = {
    t: key => key, currentRenderedTab: 'Games', libraryTab: 'installed',
    steamGames: [], epicGames: [], xboxGames: [], epicGamesRef: { current: [] },
    xboxGamesRef: { current: [] }, getEffectiveSteamGames: () => options.steamGames,
    downloadsByAppId: new Map(), downloadingSteamGames: [],
  };
  let library;
  function Harness() {
    library = useLibrary(options);
    return null;
  }
  const ids = list => list.map(g => g.id);
  function check(latest, previous) {
    assert.equal(library.lastPlayedGame.id, latest);
    for (const list of [library.games, library.displayedLibraryGames, library.searchableLibraryGames]) {
      for (const id of ['a', 'b', 'p']) assert.equal(ids(list).filter(x => x === id).length, 1);
    }
    assert.equal(library.savedGames.find(g => g.id === 'a').isFavorite, true);
    assert.deepEqual(ids(library.currentData), ['5', '1', 'last_played', 'p', previous, 'more_library']);
  }
  const original = games.splice(0);
  options.steamGames = ['1', '2', '3'].map(id => ({ id: 'steam_' + id, title: id }));
  options.epicGames = [{ id: 'epic_a', isInstalled: true }, { id: 'epic_b', isInstalled: false }];
  const render = () => React.act(() => root.render(React.createElement(Harness)));
  await render();
  await React.act(async () => library.loadApps());
  assert.deepEqual(ids(library.currentData), ['5', '1', 'last_played', 'epic_a', 'more_library']);
  options.installedSteamAppIds = new Set(['2', '3']);
  await render();
  assert.deepEqual(ids(library.currentData), ['5', '1', 'last_played', 'steam_2', 'epic_a', 'steam_3', 'more_library']);
  games.push(...original);
  await React.act(async () => library.loadApps());
  check('a', 'b');
  options.steamGames = [];
  options.epicGames = [];
  await render();
  await React.act(async () => library.loadApps());
  check('a', 'b');
  await React.act(() => library.markGameAsLastPlayed(library.games.find(g => g.id === 'b')));
  check('b', 'a');
  await React.act(async () => library.loadApps());
  check('b', 'a');
  await React.act(() => library.markGameAsLastPlayed(library.games.find(g => g.id === 'p')));
  check('b', 'a');

  const steam = { id: 'steam_42', title: 'Steam', lastPlayed: Date.now() + 1000 };
  options.steamGames = [steam];
  games.push({ ...steam, title: 'Mi edición' });
  await React.act(async () => library.loadApps());
  assert.equal(library.lastPlayedGame.id, steam.id);
  assert.equal(ids(library.currentData).includes(steam.id), false);
  assert.equal(ids(library.currentData).includes('b'), true);
  for (const list of [library.displayedLibraryGames, library.searchableLibraryGames]) {
    assert.deepEqual(list.filter(g => g.id === steam.id).map(g => g.title), ['Mi edición']);
  }

  games.push(...Array.from({ length: 16 }, (_, i) => ({ id: 'extra' + i, title: 'Extra ' + i, path: 'extra.exe' })));
  await React.act(async () => library.loadApps());
  const carousel = ids(library.currentData);
  assert.equal(carousel.length - carousel.indexOf('1') - 1, 11);
  assert.equal(carousel.at(-1), 'more_library');
  assert.ok(library.displayedLibraryGames.length > carousel.length);
});

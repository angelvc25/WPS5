'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');
const { registerOverlayIpc } = require('../electron/ipc/overlay');

test('overlay receives the trophy lookup fields for the running game', async () => {
  const handlers = {};
  const state = { activeGameInfo: { id: 'custom', source: 'steam', appId: 42 } };
  registerOverlayIpc({ state, ipcMain: { handle: (name, fn) => { handlers[name] = fn; } } });
  const read = handlers['get-active-game-info'];
  assert.equal((await read()).path, 'steam://rungameid/42');
  state.activeGameInfo = { id: 'local', source: 'native', trophyGame: { platform: 'PC', path: 'game.exe' } };
  assert.equal((await read()).path, 'game.exe');
  state.activeGameInfo = null;
  assert.equal(await read(), null);
});

test('one scrollable trophy card, progress, capture and playback-dependent focus', async t => {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost' });
  global.window = dom.window;
  global.document = window.document;
  global.localStorage = window.localStorage;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  document.hasFocus = () => true;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.scrollBy = function ({ top }) { this.scrollTop += top; };
  const root = require('react-dom/client').createRoot(document.querySelector('main'));
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.localStorage;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  localStorage.setItem('console_last_user_id', 'player');
  window.electronAPI = { getLatestCapture: async path => path === 'shots' ? 'latest.png' : null };
  let playbackStatus = 'paused';
  const modules = {
    react: React,
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@expo/vector-icons': { Ionicons: () => null },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key, language: 'es' }) },
    '@/hooks/useSystemMedia': { useSystemMedia: () => ({
      nowPlaying: null,
      sessions: [{ playbackStatus: 'playing', sourceAppUserModelId: 'wps5.web.launcher' }, { playbackStatus }],
    }) },
    '@/services/localProfiles': { localProfiles: () => [{ id: 'player', settings: { capturePath: 'shots' } }] },
    '@/services/soundService': { soundService: { playBack() {}, playActivation() {}, playNavigation() {} } },
    '@/services/steamLanguage': { STEAM_API_LANG: { es: 'spanish' } },
    '@/services/gameTrophiesService': {
      getTrophyContextFromUser: () => ({}),
      fetchGameTrophies: async game => ({ summary: game.id === 'empty' ? null : {
        total: 3, unlocked: 1, achievements: ['a', 'b', 'c'].map(apiName => ({ apiName, icon: 'icon.png' })),
      } }),
    },
    './ControlCenterCards': { NowPlayingCardBody: () => 'music' },
  };
  const source = fs.readFileSync(require.resolve('../components/OverlayCards.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
  } });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, name => modules[name]);
  const game = { id: 'game', title: 'Test' };
  const render = (current = game) => React.act(async () => {
    root.render(React.createElement(exports.default, { game: current, focused: true, onFocusChange() {} }));
  });
  const key = key => React.act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key })); });
  await render();
  assert.equal(document.querySelectorAll('.oc-card').length, 3);
  assert.equal(document.querySelector('.oc-stat b').textContent, '33%');
  assert.equal(document.querySelector('.oc-shot').getAttribute('src'), 'latest.png');
  await key('ArrowRight');
  await key('Enter');
  assert.equal(document.querySelectorAll('.achievements.open .oc-item').length, 3);
  await key('ArrowDown');
  assert.ok(document.querySelector('.oc-list').scrollTop > 0);
  await key('Escape');
  await key('ArrowRight');
  await key('Enter');
  assert.ok(document.querySelector('.capture.open'));
  await key('Escape');
  playbackStatus = 'playing';
  await render();
  await key('ArrowRight');
  await key('Enter');
  assert.ok(document.querySelector('.music.open'));
  playbackStatus = 'paused';
  await render();
  assert.equal(document.querySelector('.music'), null);
  assert.ok(document.querySelector('.capture.active'));
  assert.equal(document.querySelector('.open'), null);
  await render({ id: 'empty', title: 'Other' });
  assert.equal(document.querySelector('.oc-stat span').textContent, 'overlay.empty');
});

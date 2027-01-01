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
  assert.match((await read()).steamCover, /\/42\/library_600x900.jpg$/);
  state.activeGameInfo = { id: 'local', source: 'native', trophyGame: { platform: 'PC', path: 'game.exe' } };
  assert.equal((await read()).path, 'game.exe');
  state.activeGameInfo = null;
  assert.equal(await read(), null);
});

test('overlay waits for show, retries failed covers and animates once per opening', async t => {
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
  let show, minimized;
  const animate = t.mock.fn(() => ({ cancel() {} }));
  window.HTMLElement.prototype.animate = animate;
  window.electronAPI = {
    overlayReady: t.mock.fn(),
    onOverlayShown: fn => { show = fn; },
    onGameMinimized: fn => { minimized = fn; },
    getActiveGameInfo: async () => ({ title: 'Game', image: 'bad.png', steamCover: 'good.jpg', backdrop: 'art.jpg' }),
  };
  const box = ({ children }) => React.createElement('div', null, children);
  const empty = () => null;
  const modules = {
    react: React,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { Platform: { OS: 'web' }, View: box, Text: box, TouchableOpacity: box, StyleSheet: { create: s => s } },
    'expo-blur': { BlurView: box },
    '@expo/vector-icons': { Ionicons: empty },
    '@/components/ControlPanel': { useControlBar: () => ({}), ActionPanel: empty, OpenPanelIcon: empty },
    '@/constants/psIcons': { PSIcons: {} },
    '@/hooks/useGamepadInput': { useGamepadInput: empty },
    '@/hooks/useConsoleNotifications': { useConsoleNotifications: empty },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
    '@/components/AccessoryStatus': { AccessoryStatus: empty },
  };
  const source = fs.readFileSync(require.resolve('../app/overlay.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { fileName: 'overlay.tsx', compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
  } });
  const screen = {};
  new Function('exports', 'require', outputText)(screen, name => modules[name] ?? empty);
  await React.act(() => root.render(React.createElement(screen.default)));
  assert.equal(window.electronAPI.overlayReady.mock.callCount(), 1);
  assert.equal(animate.mock.callCount(), 0);
  await React.act(() => show());
  const cover = () => document.querySelector('.overlay-cover img');
  assert.equal(cover().getAttribute('src'), 'bad.png');
  await React.act(() => cover().dispatchEvent(new window.Event('error')));
  assert.equal(cover().getAttribute('src'), 'good.jpg');
  await React.act(() => minimized());
  assert.equal(document.querySelector('.overlay-backdrop img').getAttribute('src'), 'art.jpg');
  await React.act(() => document.dispatchEvent(new window.Event('visibilitychange')));
  await React.act(() => show());
  assert.equal(document.querySelector('.overlay-backdrop'), null);
  assert.equal(animate.mock.callCount(), 2);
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

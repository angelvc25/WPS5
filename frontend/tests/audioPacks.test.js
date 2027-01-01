'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const React = require('react');

function load(file, modules) {
  const { outputText } = ts.transpileModule(fs.readFileSync(require.resolve(file), 'utf8'), {
    fileName: file,
    compilerOptions: { jsx: ts.JsxEmit.React, esModuleInterop: true,
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, key => modules[key]);
  return exports;
}

test('Packs de sonido: navegar, buscar, descargar, restaurar y quitar sin perder el foco', async t => {
  const { window } = new JSDOM('<main></main>', { url: 'http://localhost' });
  Object.assign(global, { window, document: window.document, HTMLElement: window.HTMLElement, ShadowRoot: window.ShadowRoot, Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: fn => setTimeout(fn, 0) });
  const root = require('react-dom/client').createRoot(document.querySelector('main'));
  t.after(async () => {
    await React.act(() => root.unmount());
    window.close();
  });
  const empty = () => null;
  const requests = [];
  let installed = [];
  let keyboard;
  const theme = { audioPackId: null, musicPackId: null,
    setAudioPack: id => { theme.audioPackId = id; },
    setMusicPack: id => { theme.musicPackId = id; } };
  const modules = {
    react: React,
    'react-native': { ...require('react-native-web'), useWindowDimensions: () => ({ width: 1920, height: 1080 }) },
    'expo-image': { Image: empty },
    '@expo/vector-icons': { Ionicons: empty },
    '../FocusMotion': { Sweep: empty, useTravel: empty, rowMotion: () => ({}) },
    '../AnimatedSpinningBorders': { AnimatedSpinningBorderSettings: () => React.createElement('i', { id: 'focus' }) },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
    '@/contexts/ThemeContext': { useTheme: () => theme },
    '@/services/soundService': { soundService: { playActivation: async () => {}, playBack: empty, playNavigation: empty } },
    '@/services/toastService': { toastService: { show: message => assert.fail(message) } },
    './VirtualKeyboard': props => { keyboard = props; return null; },
    '@/services/deckAudioService': {
      BUNDLED_AUDIO_PACKS: [],
      listInstalledAudioPacks: () => installed,
      saveInstalledAudioPack: pack => { installed = [...installed, pack]; },
      removeInstalledAudioPack: id => { installed = installed.filter(p => p.id !== id); },
      pickDeckMusicFile: () => 'demo.ogg',
      searchDeckAudioPacks: async opts => {
        requests.push(opts);
        return { totalPages: 2, items: [{ name: 'Demo', id: '1', target: 'Music', author: 'Test',
          version: '1', downloads: 3, stars: 1, downloadUrl: 'demo' }] };
      },
    },
  };
  window.electronAPI = {
    downloadDeckAudioPack: async () => ({ success: true, dir: 'demo', files: [{ name: 'demo.ogg' }] }),
    removeDeckAudioPack: async () => ({ success: true }),
  };
  modules['./settings/SettingsColumns'] = load('../components/settings/SettingsColumns.tsx', modules);
  const Browser = load('../components/AudioPackBrowser.tsx', modules).default;
  let exits = 0;
  const render = gamepadConnected => React.act(() => root.render(React.createElement(Browser, {
    s: n => n, active: true, gamepadConnected, onExit: () => exits++,
  })));
  await render(true);
  const press = async (...keys) => {
    for (const key of keys) await React.act(async () => {
      window.dispatchEvent(Object.assign(new window.KeyboardEvent('keydown', { key, cancelable: true }), { fromGamepad: true }));
    });
  };
  const focus = () => document.querySelector('#focus').parentElement.textContent;
  const settle = () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 285)); });
  await press('ArrowDown', 'ArrowDown', 'ArrowRight', 'Enter');
  assert.ok(keyboard.visible);
  await React.act(() => keyboard.onConfirm('Demo'));
  await settle();
  assert.equal(requests.at(-1).query, 'Demo');
  assert.equal(requests.at(-1).kind, 'music');
  await press('e');
  await settle();
  assert.equal(requests.at(-1).page, 2);
  await press('ArrowDown', 'Enter', 'ArrowDown', 'Enter');
  await settle();
  assert.equal(requests.at(-1).sort, 'likes');
  assert.equal(requests.at(-1).page, 1);
  await press('ArrowDown', 'Enter');
  assert.match(focus(), /audioDownloadUse/);
  await press('Enter');
  assert.equal(theme.musicPackId, 'deck-1');
  assert.equal(theme.audioPackId, null);
  assert.match(focus(), /Demo/);
  await press('Escape', 'ArrowUp', 'ArrowUp', 'Enter', 'ArrowDown', 'Enter');
  assert.match(focus(), /Demo/);
  await press('ArrowUp', 'Enter');
  assert.equal(theme.musicPackId, null);
  await React.act(() => [...document.querySelectorAll('[role=button]')].find(el =>
    el.textContent === 'settings.audioTabDownloaded').click());
  await press('Enter', 'Enter');
  assert.equal(theme.musicPackId, 'deck-1');
  await press('Enter', 'ArrowDown', 'Enter');
  assert.match(focus(), /common.cancel/);
  await press('Escape');
  assert.equal(installed.length, 1);
  await press('Enter', 'ArrowDown', 'Enter');
  assert.equal(installed.length, 0);
  assert.equal(theme.musicPackId, null);
  await press('Escape', 'Escape');
  assert.equal(exits, 1);
  await render(false);
  await press('ArrowUp', 'ArrowUp', 'Enter', 'Enter');
  const input = document.querySelector('input');
  assert.equal(document.activeElement, input);
  await React.act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'Echo');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await React.act(() => {
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await settle();
  assert.equal(requests.at(-1).kind, 'audio');
  assert.equal(requests.at(-1).query, 'Echo');
  assert.equal(document.querySelector('input'), null);
  assert.match(focus(), /audioSearch/);
});

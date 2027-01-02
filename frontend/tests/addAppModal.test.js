const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');

function load(file, deps = {}) {
  const source = fs.readFileSync(require.resolve(file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, (key) => deps[key] ?? require(key));
  return exports;
}

test('El explorador de importación separa ejecutables y portadas y solo acepta la ventana principal', async (t) => {
  const handlers = {};
  const sender = {};
  require('../electron/ipc/system').registerSystemIpc({
    app: {},
    state: { mainWindow: { webContents: sender } },
    ipcMain: {
      handle: (key, fn) => {
        handlers[key] = fn;
      },
    },
  });
  const folder = 'C:\\Games';
  const list = handlers['list-import-files'];
  t.mock.method(fs.promises, 'readdir', async (path) => {
    assert.equal(path, folder);
    return ['demo.lnk', 'photo.JPG', 'game.EXE', 'ignore.txt', 'folder'].map((name) => ({
      name,
      isDirectory: () => name === 'folder',
      isFile: () => name !== 'folder',
    }));
  });
  await assert.rejects(list({ sender: {} }, folder, 'game'));
  await assert.rejects(list({ sender }, '../', 'game'));
  assert.deepEqual(
    (await list({ sender }, folder, 'game')).map((e) => e.name),
    ['folder', 'demo.lnk', 'game.EXE'],
  );
  assert.deepEqual(
    (await list({ sender }, folder, 'cover')).map((e) => e.name),
    ['folder', 'photo.JPG'],
  );
});

test('Añadir con mando permite filtrar, revisar, editar, explorar archivos y reintentar sin duplicar', async (t) => {
  const { window } = new JSDOM('<div id="root"></div>');
  Object.assign(global, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { act } = React;
  const root = require('react-dom/client').createRoot(document.getElementById('root'));
  t.after(() => {
    act(() => root.unmount());
    window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  const saves = [];
  let keyboard,
    closes = 0,
    refreshes = 0,
    leaked = 0;
  let fail = true;
  window.addEventListener('keydown', () => leaked++);
  window.electronAPI = {
    getInstalledPrograms: async () => ({
      success: true,
      programs: [
        { name: 'Alpha', path: 'A.exe' },
        { name: 'Bravo', path: 'B.exe' },
      ],
    }),
    listImportFiles: async (folder) =>
      folder
        ? [{ name: 'Game.exe', path: 'C:\\Example\\Game.exe' }]
        : [{ name: 'Example', path: 'C:\\Example', directory: true }],
    saveApp: async (game) => {
      if (fail && saves.length === 1) {
        fail = false;
        throw Error('simulated failure');
      }
      saves.push(game);
    },
  };
  const stub = ({ children }) => React.createElement('div', null, children);
  const translations = load('../i18n/translations.ts').translations.es;
  const { default: modal, ProfileImagePicker } = load('../components/AddAppModal.tsx', {
    react: { ...React, default: React },
    'react-native': {
      View: stub,
      Text: stub,
      Pressable: stub,
      Modal: stub,
      ActivityIndicator: stub,
      Platform: { OS: 'web' },
      StyleSheet: { absoluteFillObject: {} },
      useWindowDimensions: () => ({ width: 1920, height: 1080 }),
    },
    'expo-image': { Image: stub },
    'expo-linear-gradient': { LinearGradient: stub },
    '@expo/vector-icons': { Ionicons: stub },
    '@/contexts/LanguageContext': {
      useTranslation: () => ({
        language: 'es',
        t: (key, args) => translations[key].replace(/\{(\w+)\}/g, (_, k) => args[k]),
      }),
    },
    '@/contexts/UserContext': { useUser: () => ({}) },
    '@/constants/platforms': load('../constants/platforms.ts'),
    '@/services/soundService': { soundService: { playBack() {}, playNavigation() {}, playActivation() {} } },
    '@/services/toastService': { toastService: { show() {} } },
    '@/services/steamGridService': { fetchSteamGridData: async () => null },
    '@/services/steamDescriptionService': { fetchSteamInfo: async () => null },
    '@/services/psnMetadataService': { isPsnEligiblePlatform: () => false },
    '@/services/metadataPreferences': { resolveFieldSyncPreferences: () => ({}) },
    '@/services/metadataFields': {},
    './PSIcon': { default: stub },
    '@/constants/psIcons': load('../constants/psIcons.ts'),
    './FocusMotion': { Sweep: stub, SpinningBorder: stub, useTravel: () => 'down' },
    './VirtualKeyboard': {
      default: (props) => {
        keyboard = props;
        return null;
      },
    },
    '@/assets/images/gamesGrid.png': 1,
    '@/assets/images/install.png': 2,
  });
  const show = (key) =>
    act(async () =>
      root.render(
        React.createElement(modal, {
          key,
          visible: true,
          onClose: () => closes++,
          onAppsAdded: () => refreshes++,
        }),
      ),
    );
  async function press(...keys) {
    for (const key of keys)
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key }));
      });
  }
  const originalFiles = window.electronAPI.listImportFiles;
  for (const entry of ['card', 'widget']) {
    window.electronAPI.listImportFiles = async (folder) => {
      if (!folder) return [{ name: 'Example', path: 'C:\\Example', directory: true }];
      if (folder === 'C:\\Example') return [
        { name: 'Other', path: 'C:\\Example\\Other', directory: true },
        { name: 'Games', path: 'C:\\Example\\Games', directory: true },
      ];
      return [];
    };
    await show(entry + '-back');
    await press('ArrowRight', 'Enter', 'Enter', 'ArrowDown', 'Enter');
    assert.match(document.body.textContent, /C:\\Example\\Games/);
    await act(async () => {
      const circle = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      circle.fromGamepad = true;
      window.dispatchEvent(circle);
      assert.ok(circle.defaultPrevented);
    });
    assert.match(document.body.textContent, /Other/);
    await press('Enter');
    assert.match(document.body.textContent, /C:\\Example\\Games/);
    await press('Backspace', 'Escape');
    assert.match(document.body.textContent, /Example/);
    assert.doesNotMatch(document.body.textContent, /Other/);
    await press('BrowserBack');
    assert.match(document.body.textContent, /Bravo/);
    assert.equal(closes, 0);
    await press('Escape');
    assert.equal(closes, 1);
    closes = 0;
  }
  window.electronAPI.listImportFiles = originalFiles;
  await show('widget');
  await press('Enter', 't');
  await act(async () => keyboard.onConfirm('Bravo'));
  await press('Enter', 'x');
  await act(async () => keyboard.onConfirm('Beta'));
  await press('ArrowRight', 'Enter');
  assert.equal(saves.length, 0);
  assert.match(document.body.textContent, /Alpha/);
  assert.match(document.body.textContent, /Beta/);
  const log = t.mock.method(console, 'error', () => {});
  await press('Enter');
  log.mock.restore();
  assert.equal(closes, 0);
  assert.equal(saves.length, 1);
  await press('Enter');
  assert.deepEqual(
    saves.map((g) => g.title),
    ['Alpha', 'Beta'],
  );
  assert.equal(closes, 1);
  await show('card');
  await press('ArrowRight', 'Enter', 'Enter', 'Escape');
  assert.equal(closes, 1);
  await press('Enter', 'Enter', 'ArrowRight', 'Enter', 'Enter');
  assert.equal(saves[2].path, 'C:\\Example\\Game.exe');
  assert.equal(closes, 2);
  assert.equal(refreshes, 3);
  // El perfil comparte el explorador sin pasar por la detecci\u00f3n de programas.
  let scans = 0;
  window.electronAPI.getInstalledPrograms = () => { scans++; };
  window.electronAPI.listImportFiles = async (folder, kind) => {
    assert.equal(kind, 'cover');
    return folder ? [{ name: 'Mi #1.png', path: 'C:\\Fotos\\Mi #1.png' }]
      : [{ name: 'Fotos', path: 'C:\\Fotos', directory: true }];
  };
  let requested, result, exits = 0;
  t.mock.method(global, 'fetch', async uri => {
    requested = uri;
    return new Response('test');
  });
  window.FileReader = class {
    readAsDataURL(blob) {
      this.result = 'data:' + blob.type + ';base64,dGVzdA==';
      this.onload();
    }
  };
  window.Image = class { async decode() {} };
  for (const target of ['picture', 'cover']) {
    await act(async () => root.render(React.createElement(ProfileImagePicker, {
      key: target, target, onSelect: data => { result = data; }, onClose: () => exits++,
    })));
    await press('Enter', 'x', 'Escape');
    assert.doesNotMatch(document.body.textContent, /Mi #1/);
    assert.equal(exits, 0);
    await press('Enter', 'Enter');
    assert.equal(requested, 'local-file:///C:/Fotos/Mi%20%231.png');
    assert.equal(result, 'data:image/png;base64,dGVzdA==');
    assert.equal(exits, 1);
    result = undefined;
    exits = 0;
    await press('Escape', 'Escape');
    assert.equal(exits, 1);
    assert.equal(result, undefined);
    exits = 0;
  }
  assert.equal(scans, 0);
  assert.equal(leaked, 0);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');

test('Perfil conserva la edición al volver de la galería y del teclado', async t => {
  const dom = new JSDOM('', { url: 'http://localhost/' });
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = require('react-dom/client').createRoot(document.body);
  t.after(async () => {
    await React.act(() => root.unmount());
    dom.window.close();
    delete global.window;
    delete global.document;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });
  const view = ({ children }) => React.createElement('div', null, children);
  const animation = { duration() {}, delay: () => animation };
  const stub = new Proxy({}, { get: () => view });
  let keyboard, picker, update;
  window.electronAPI = { listImportFiles() {} };
  const mocks = {
    react: { ...React, default: React },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { View: view, ScrollView: view, TouchableOpacity: view, Text: view, TextInput: view,
      Modal: view, Platform: { OS: 'web' }, StyleSheet: { create: x => x } },
    'react-native-reanimated': { default: { View: view }, FadeIn: animation, FadeOut: animation },
    '@/services/soundService': { soundService: { playBack() {}, playNavigation() {}, playActivation() {} } },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: key => key }) },
    '../services/onlineAccountService': { getOnlineSession: () => null },
    './AddAppModal': { ProfileImagePicker: props => { picker = props; return 'file-picker'; } },
    './VirtualKeyboard': { default: props => { keyboard = props; return 'keyboard'; } },
  };
  const source = fs.readFileSync(require.resolve('../components/UserProfileView.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, key => mocks[key] ?? stub);
  let exits = 0;
  const props = {
    visible: true, editOnly: true, activeUser: { id: '1', name: 'Test', settings: {} },
    allUsers: [], libraryGames: [], s: x => x, styles: {}, onRequestBack: () => exits++,
    updateUser: changes => { update = changes; },
    onOpenAvatarModal: () => { props.avatarPickerOpen = true; render(); },
  };
  const render = () => root.render(React.createElement(exports.default, props));
  async function press(...keys) {
    for (const key of keys) await React.act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
  }
  await React.act(async () => render());
  await press('Enter', 'Enter');
  assert.match(document.body.textContent, /keyboard/);
  await React.act(async () => keyboard.onClose());
  await press('Escape', 'ArrowDown', 'ArrowDown', 'Enter', 'Enter');
  assert.equal(props.avatarPickerOpen, true);
  await press('Escape');
  props.avatarPickerOpen = false;
  await React.act(async () => render());
  assert.match(document.body.textContent, /profile.localPhoto/);
  await press('Escape');
  assert.match(document.body.textContent, /profile.editProfile/);
  assert.equal(exits, 0);
  await press('Enter');
  assert.match(document.body.textContent, /profile.localPhoto/);
  await press('ArrowDown', 'Enter');
  assert.equal(picker.target, 'picture');
  await press('Escape');
  await React.act(async () => { picker.onSelect('photo'); picker.onClose(); });
  assert.equal(update.avatarBase64, 'photo');
  assert.equal(update.settings.useSteamAvatar, false);
  assert.match(document.body.textContent, /profile.localPhoto/);
  await press('Escape', 'ArrowDown', 'Enter', 'Enter');
  assert.equal(picker.target, 'cover');
  await React.act(async () => { picker.onSelect('banner'); picker.onClose(); });
  assert.deepEqual(update, { coverImage: 'banner' });
  await press('Escape', 'Escape');
  assert.equal(exits, 1);
});

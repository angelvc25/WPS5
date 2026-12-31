'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { registerLibraryIpc } = require('../electron/ipc/library');

function load(name, dependencies = {}) {
  const source = fs.readFileSync(require.resolve('../services/' + name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, key => dependencies[key] ?? key);
  return exports;
}

const deps = { './epicLaunchService': load('epicLaunchService') };
const { resolveSteamLaunchPath } = load('steamLaunchService', deps);

test('Descargar abre la tienda y Jugar conserva el flujo de lanzamiento', async t => {
  const opened = [];
  global.window = { electronAPI: { openExternalUrl: url => opened.push(url) } };
  t.after(() => { delete global.window; });
  const { handleStoreInstall } = load('storeInstaller', {
    ...deps,
    'react-native': { Platform: { OS: 'web' } },
    './toastService': { toastService: { show() {} } },
  });
  const steam = { id: 'steam_42', path: 'steam://rungameid/42' };
  const epic = { id: 'epic_demo', isInstalled: false };
  const handle = (item, installed) =>
    handleStoreInstall(item, resolveSteamLaunchPath(item, new Set(installed)), key => key);

  assert.equal(handle(steam, []), true);
  assert.equal(handle(epic, []), true);
  assert.equal(handle(steam, ['42']), false);
  assert.equal(handle({ ...epic, isInstalled: true }, []), false);
  assert.equal(handle({ id: 'local', path: 'game.exe' }, []), false);
  assert.equal(opened.length, 2);
  assert.equal(opened[0], 'steam://install/42');
  assert.match(opened[1], /[?]action=install/);
});

test('Electron descarta instaladores antes de consultar la sesión o escribir lastPlayed', async () => {
  const handlers = {};
  registerLibraryIpc({ ipcMain: { handle: (key, handler) => { handlers[key] = handler; } } });
  for (const url of ['steam://install/42', 'com.epicgames.launcher://apps/demo?action=install&title=Demo']) {
    const result = await handlers['launch-app'](null, 'demo', url);
    assert.equal(result.error, 'installer-not-launchable');
  }
});

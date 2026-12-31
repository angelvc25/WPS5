'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function setup(saveUsers) {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  function load(name, modules = {}) {
    const source = fs.readFileSync(require.resolve('../services/' + name + '.ts'), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const api = {};
    new Function('exports', 'require', 'window', 'localStorage', outputText)(
      api, key => modules[key], { electronAPI: { saveUsers } }, storage
    );
    return api;
  }
  const login = load('profileLogin');
  const profiles = load('localProfiles', {
    './profileLogin': login,
    './onlineAccountService': load('onlineAccountService'),
  });
  data.set('console_users', JSON.stringify([{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Alex' }]));
  data.set('console_last_user_id', 'b');
  data.set('wps5_online_sessions_v1', JSON.stringify({ a: {}, b: {} }));
  data.set('wps5.pin.v1.a', 'a');
  data.set('wps5.pin.v1.b', 'b');
  login.setAutomaticProfile('b');
  return { profiles, login, data };
}

test('Deleting by ID preserves the other profile and clears only the selected login', async () => {
  let saved;
  const { profiles, login, data } = setup(users => {
    saved = users;
    return { success: true };
  });
  await profiles.deleteLocalProfile('b');
  assert.deepEqual(saved, [{ id: 'a', name: 'Alex' }]);
  assert.deepEqual(profiles.localProfiles(), saved);
  assert.equal(login.automaticProfile(), null);
  assert.equal(login.hasPin('a'), true);
  assert.equal(login.hasPin('b'), false);
  assert.equal(data.has('console_last_user_id'), false);
  assert.deepEqual(JSON.parse(data.get('wps5_online_sessions_v1')), { a: {} });
  await profiles.deleteLocalProfile('a');
  assert.deepEqual(profiles.localProfiles(), []);
  assert.deepEqual(saved, []);
});

test('A missing profile or failed save leaves local data intact', async () => {
  let writes = 0;
  const { profiles, data } = setup(() => { writes++; return { success: false }; });
  const previous = new Map(data);
  await assert.rejects(profiles.deleteLocalProfile('missing'));
  assert.equal(writes, 0);
  await assert.rejects(profiles.deleteLocalProfile('b'));
  assert.equal(writes, 1);
  assert.deepEqual(data, previous);
});

test('Renaming by ID keeps login settings and other profiles intact', async () => {
  const { profiles, data, login } = setup(async () => ({ success: true }));
  await profiles.renameLocalProfile('b', '  Angel  ');
  assert.deepEqual(profiles.localProfiles().map(p => p.name), ['Alex', 'Angel']);
  assert.equal(login.automaticProfile(), 'b');
  assert.equal(data.get('wps5.pin.v1.b'), 'b');
  await assert.rejects(profiles.renameLocalProfile('b', '   '));
  await assert.rejects(profiles.renameLocalProfile('missing', 'Player'));
  assert.equal(profiles.localProfiles()[1].name, 'Angel');
});

test('Failed rename does not change cached profiles', async () => {
  const { profiles } = setup(async () => ({ success: false }));
  await assert.rejects(profiles.renameLocalProfile('a', 'New name'));
  assert.equal(profiles.localProfiles()[0].name, 'Alex');
});

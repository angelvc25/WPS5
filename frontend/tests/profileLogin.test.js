'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(require.resolve('../services/profileLogin.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function load(data) {
  const storage = {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
  const api = {};
  new Function('exports', 'localStorage', 'crypto', outputText)(api, storage, webcrypto);
  return api;
}

test('Only one automatic profile is selected across launches', () => {
  const data = new Map();
  const api = load(data);
  assert.equal(api.automaticProfile(), null);
  api.setAutomaticProfile('one');
  api.setAutomaticProfile('two');
  assert.equal(load(data).automaticProfile(), 'two');
  api.setAutomaticProfile(null);
  assert.equal(load(data).automaticProfile(), null);
});

test('PINs preserve leading zeros, stay local to each profile and survive restart', async () => {
  const data = new Map();
  const api = load(data);
  for (const invalid of ['123', '12345', 'abcd']) await assert.rejects(api.savePin('one', invalid));
  assert.equal(api.hasPin('one'), false);
  await api.savePin('one', '0123');
  const next = load(data);
  assert.equal(await next.verifyPin('one', '0123'), true);
  assert.equal(next.hasPin('two'), false);
  await next.savePin('one', '5678');
  assert.equal(await next.verifyPin('one', '0123'), false);
  assert.equal(await next.verifyPin('one', '5678'), true);
  next.removePin('one');
  assert.equal(api.hasPin('one'), false);
});

test('Repeated failures pause login for that profile even after restart', async () => {
  const data = new Map();
  const api = load(data);
  await api.savePin('one', '0123');
  for (let i = 0; i < 5; i++) assert.equal(await api.verifyPin('one', '9999'), false);
  assert.ok(load(data).retrySeconds('one') > 0);
  assert.equal(api.retrySeconds('two'), 0);
  assert.equal(await api.verifyPin('one', '0123'), false);
});

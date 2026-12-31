'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

function load(file, imports = {}, globals = {}) {
  const src = fs.readFileSync(path.join(__dirname, '..', file + '.ts'), 'utf8');
  const code = ts.transpile(src, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const api = {};
  new Function('exports', 'require', ...Object.keys(globals), code)(api, id => imports[id], ...Object.values(globals));
  return api;
}
const recap = load('services/sessionRecap');
const session = { game: 'demo', title: 'Demo', profile: 'alice', start: 1000, end: 361000 };

test('short sessions and disabled recaps are excluded', () => {
  assert.equal(recap.qualifies({ ...session, end: 301000 }), false);
  assert.equal(recap.qualifies(session), true);
  assert.equal(recap.qualifies(session, { minimum: 15 }), false);
  assert.equal(recap.qualifies(session, { enabled: false }), false);
});

test('trophy totals do not duplicate real-time alerts or invent progress', () => {
  assert.equal(recap.sessionTrophies(undefined, 0).gained, undefined);
  assert.equal(recap.sessionTrophies(undefined, 2).gained, 2);
  const summary = { total: 20, unlocked: 8, achievements: [{ achieved: true, rarity: 'platinum', unlockTime: 40 }] };
  const result = recap.sessionTrophies(5, 2, summary, 30000);
  assert.equal(result.gained, 3);
  assert.equal(result.platinum, true);
  assert.deepEqual(result.progress, { total: 20, unlocked: 8 });
  assert.equal(recap.sessionTrophies(5, 2, summary, 50000).platinum, false);
  assert.equal(recap.sessionTrophies(8, 0, summary).gained, 0);
});

test('late trophies attach only to the original profile and session', () => {
  const storage = new Map();
  const activity = load('services/monthlyActivity', {}, {
    localStorage: { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) },
  });
  activity.recordSession('alice', session);
  activity.recordSession('alice', { ...session, start: 500000, end: 900000 });
  activity.recordSession('bob', session);
  activity.updateSessionTrophies('alice', { ...session, gained: 3 });
  assert.deepEqual(activity.readSessions('alice').map(s => s.gained), [3, undefined]);
  assert.equal(activity.readSessions('bob')[0].gained, undefined);
});

test('brief recap is silent, receives late trophy counts and skips busy or hidden windows', () => {
  const shown = [];
  const document = { hasFocus: () => true, hidden: false };
  const user = { id: 'alice', settings: {} };
  const latest = {};
  let timer;
  let current = session;
  const hook = load('hooks/useSessionRecap', {
    react: { useState: () => [current, () => {}], useRef: () => latest, useEffect: fn => fn() },
    '@/contexts/UserContext': { useUser: () => ({ activeUser: user }) },
    '@/contexts/LanguageContext': { useTranslation: () => ({ t: k => k }) },
    '@/services/toastService': { toastService: { showIfIdle: (text, options) => shown.push({ text, options }) } },
    '@/services/playtimeService': { formatPlaytime: n => n + ' min' },
    '@/services/sessionRecap': recap,
  }, { document, Date: { now: () => session.end + 1400 }, setTimeout: fn => { timer = fn; } });
  hook.useSessionRecap(false);
  const first = timer;
  current = { ...session, gained: 2 };
  hook.useSessionRecap(false);
  first();
  assert.equal(shown[0].options.duration, 4000);
  assert.equal(shown[0].options.silent, true);
  assert.match(shown[0].text, /6 min.*[+]2/);
  hook.useSessionRecap(true);
  timer();
  document.hidden = true;
  hook.useSessionRecap(false);
  timer();
  document.hidden = false;
  user.settings.sessionRecap = { popup: false };
  assert.equal(hook.useSessionRecap(false).card, current);
  timer();
  user.settings.sessionRecap = {};
  user.id = 'bob';
  assert.equal(hook.useSessionRecap(false).card, undefined);
  timer();
  assert.equal(shown.length, 1);
});

test('recap skips an occupied notification queue without adding history', () => {
  const { toastService } = load('services/toastService', {}, { setTimeout: () => {} });
  const seen = [];
  toastService.subscribe(payload => seen.push(payload.message));
  toastService.showIfIdle('first', {});
  toastService.showIfIdle('second', {});
  assert.deepEqual(seen, ['first']);
  assert.deepEqual(toastService.getHistory(), []);
});

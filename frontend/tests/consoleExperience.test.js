'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');
const { parseSteamLog, steamProgress } = require('../electron/services/steamProgress');
const { measureEpic, startEpicInstallTracker, getEpicInstallTrackers } = require('../electron/services/epic/EpicInstallTracker');
const { registerSystemIpc } = require('../electron/ipc/system');

test('console startup only changes installed app on explicit toggle', { skip: process.platform !== 'win32' }, () => {
  const handlers = {};
  let enabled = false, writes = 0;
  const app = { isPackaged: false, getLoginItemSettings: () => ({ openAtLogin: enabled }),
    setLoginItemSettings: options => { enabled = options.openAtLogin; writes++; } };
  registerSystemIpc({ app, ipcMain: { handle: (key, fn) => { handlers[key] = fn; } } });
  const startup = handlers['console-startup'];
  assert.equal(startup({}, true), null);
  app.isPackaged = true;
  assert.equal(startup({}), false);
  assert.equal(writes, 0);
  assert.equal(startup({}, true), true);
  assert.equal(startup({}, false), false);
  assert.equal(writes, 2);
});

test('split sessions at local month boundaries and deduplicate per profile', () => {
  const source = fs.readFileSync(path.join(__dirname, '../services/monthlyActivity.ts'), 'utf8');
  const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const activity = {};
  const store = new Map();
  new Function('exports', 'localStorage', code)(activity, { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) });
  const start = +new Date(2026, 11, 31, 23, 50), end = +new Date(2027, 0, 1, 0, 20);
  for (let i = 0; i < 2; i++) activity.recordSession('A', { game: 'a', title: 'Game', start, end });
  const list = activity.readSessions('A');
  assert.equal(list.length, 1);
  assert.deepEqual(activity.readSessions('B'), []);
  assert.equal(activity.monthlyActivity(list, new Date(start)).total, 600000);
  assert.equal(activity.monthlyActivity(list, new Date(end)).total, 1200000);
  assert.equal(activity.monthlyActivity(list, new Date(end)).days, 1);
});

test('trophies match synchronized IDs even with localized names and skip unknown totals', () => {
  const source = fs.readFileSync(path.join(__dirname, '../services/sharedTrophies.ts'), 'utf8');
  const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const api = {};
  new Function('exports', code)(api);
  const mine = { gameId: 'steam_42', gameName: 'Title', total: 20, unlocked: 5 };
  const other = { ...mine, gameName: 'Título', unlocked: 9 };
  assert.deepEqual(api.sharedTrophies([mine], [other, { ...mine, gameId: 'other' }, { ...mine, total: 0 }]),
    [{ own: mine, other }]);
});

test('Steam rate is recent, isolated and cleared on completion', () => {
  const stamp = '[2026-12-20 10:00:00] ';
  const now = +new Date(2026,11,20,10,0,5);
  const start = stamp + 'AppID 123 update started : download 0/10000000, store 0/0';
  const rate = stamp + 'Current download rate: 8.000 Mbps';
  const lines = [start, rate];
  assert.equal(parseSteamLog(lines, now).get('123').downloaded, 5000000);
  assert.equal(parseSteamLog(lines, now + 90000).size, 0);
  assert.equal(parseSteamLog([...lines, stamp + 'AppID 123 finished update'], now).size, 0);
  assert.equal(parseSteamLog([start, start.replace('123','456'), rate], now).size, 0);
});

test('Steam distinguishes simultaneous staging, pause, validation and inactive installs', () => {
  const state = { BytesToDownload: 100, BytesDownloaded: 21, BytesToStage: 200, BytesStaged: 130 };
  const get = flags => steamProgress(k => k === 'StateFlags' ? flags : state[k], { total: 100, downloaded: 30, speed: 4 });
  assert.equal(get(0x300000).percent, 30);
  assert.equal(get(0x200000).percent, 65);
  assert.equal(get(0x100200).percent, 21);
  assert.equal(get(0x100200).downloadSpeed, 0);
  assert.equal(get(0x20000).downloading, false);
  assert.equal(steamProgress(k => k === 'StateFlags' ? 4 : state[k]), null);
});

test('Epic ignores existing game files, tracks outside installs and confirms only explicit completion', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wps5-epic-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = { AppName: 'Example', InstallLocation: dir, InstallSize: 100, bIsIncompleteInstall: true };
  fs.writeFileSync(path.join(dir, 'game.exe'), 'existing');
  assert.equal((await measureEpic(item)).percent, -1);
  const stage = path.join(dir, '.egstore', 'bps', 'Install');
  fs.mkdirSync(stage, { recursive: true });
  fs.writeFileSync(path.join(stage, 'part'), Buffer.alloc(30));
  assert.equal((await measureEpic(item)).percent, 30);
  assert.equal((await measureEpic({ ...item, DownloadSize: 10, BytesDownloaded: 7 })).percent, 70);
  const local = { getManifestDirectories: () => [dir], isNonGameManifest: () => false };
  const events = [];
  const win = { isDestroyed: () => false, webContents: { send: name => events.push(name) } };
  const file = path.join(dir, 'sample.item');
  fs.writeFileSync(file, JSON.stringify(item));
  assert.equal((await getEpicInstallTrackers(local, win)).Example.percent, 30);
  fs.writeFileSync(file, '{');
  startEpicInstallTracker('Example', 'Example');
  assert.ok((await getEpicInstallTrackers(local, win)).Example);
  assert.deepEqual(events, []);
  fs.writeFileSync(file, JSON.stringify({ ...item, bIsIncompleteInstall: false }));
  startEpicInstallTracker('Example', 'Example');
  assert.equal((await getEpicInstallTrackers(local, win)).Example, undefined);
  assert.deepEqual(events, ['epic:install-completed']);
});

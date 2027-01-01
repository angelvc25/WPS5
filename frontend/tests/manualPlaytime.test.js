const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerLibraryIpc } = require('../electron/ipc/library');
const { EpicLibraryService } = require('../electron/services/epic/EpicLibraryService');
const { parsePlaytime, splitPlaytime, playtimePatch } = require('../services/playtimeService.ts');

test('hours and minutes round-trip including zero and long histories', () => {
  for (const total of [0, 1, 59, 60, 61, 9876543]) {
    assert.equal(parsePlaytime(splitPlaytime(total)), total);
  }
  assert.equal(parsePlaytime({ hours: '012', minutes: '05' }), 725);
  assert.equal(parsePlaytime({ hours: '', minutes: '34' }), 34);
  assert.equal(parsePlaytime({ hours: '2', minutes: '' }), 120);
  assert.deepEqual(playtimePatch(25, 25), {});
});

test('empty, negative, fractional and overflowing playtimes are invalid', () => {
  for (const [hours, minutes] of [['', ''], ['1', '60'], ['-2', '0'], ['1.5', '0'],
    ['0', '3x'], ['1e4', '3'], ['99999999999999999999', '0']]) {
    assert.equal(parsePlaytime({ hours, minutes }), null);
  }
});

test('manual totals survive reload, a later session, and delayed artwork updates', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wps5-playtime-'));
  const dbPath = path.join(dir, 'games.json');
  t.after(() => { fs.unlinkSync(dbPath); fs.rmdirSync(dir); });
  fs.writeFileSync(dbPath, JSON.stringify({ games: [{ id: 'local', title: 'Local', lastPlayed: 17 }] }));
  const ipc = {};
  let finishArtwork;
  registerLibraryIpc({
    dbPath, state: {}, ipcMain: { handle(name, handler) { ipc[name] = handler; } },
    cacheAppArtwork: app => app.image
      ? new Promise(resolve => { finishArtwork = () => resolve({ modified: true, app }); })
      : Promise.resolve({ modified: false }),
  });
  const update = patch => assert.ok(ipc['update-app'](null, patch).success);
  const read = id => ipc['get-apps']().games.find(game => game.id === id);
  update({ id: 'local', ...playtimePatch(0, 120) });
  assert.equal(read('local').playtimeMinutes, 0);
  assert.equal(read('local').lastPlayed, 17);
  update({ id: 'steam_12', title: 'Imported', image: 'cover', ...playtimePatch(725, 0) });
  const total = read('steam_12').playtimeMinutes + 20;
  update({ id: 'steam_12', playtimeMinutes: total, playtime_forever: total });
  finishArtwork();
  await Promise.resolve();
  const game = read('steam_12');
  assert.equal(game.manualPlaytime, true);
  assert.equal(game.playtimeMinutes, 745);
  assert.equal(game.playtime_forever, 745);
  assert.equal(game.lastPlayed, undefined);
});

test('Epic sync respects manual totals and still refreshes unedited games', () => {
  for (const manualPlaytime of [true, false]) {
    const game = { id: 'epic_test', appName: 'test', title: 'Test', platform: 'Epic', manualPlaytime, playtimeMinutes: 0 };
    const merged = EpicLibraryService.mergeEpicGamesIntoDatabase({ games: [game] },
      [{ appName: 'test', title: 'Test', playtimeMinutes: 500 }]);
    assert.equal(merged.games[0].playtimeMinutes, manualPlaytime ? 0 : 500);
  }
});

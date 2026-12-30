const test = require('node:test');
const assert = require('node:assert/strict');
const { registerSystemIpc } = require('../electron/ipc/system');

function fixture() {
  const handlers = {};
  const session = { webRequest: {
    onBeforeRequest(filter, callback) { this.request = callback; },
  } };
  const sender = { session };
  const opened = [];
  registerSystemIpc({
    ipcMain: { handle(key, fn) { handlers[key] = fn; } },
    shell: { openExternal: async url => opened.push(url) },
  });
  function blocked(url, webContents = sender) {
    let result;
    session.webRequest.request({ url, webContents }, ({ cancel }) => { result = cancel; });
    return result;
  }
  return { handlers, sender, blocked, opened };
}

test('WPS5 offline mode affects only the requesting window and keeps local assets available', () => {
  const { handlers, sender, blocked } = fixture();
  const setOnline = enabled => handlers['wps-interface-online']({ sender }, enabled);
  assert.equal(setOnline(false), false);
  assert.equal(blocked('https://example.org'), true);
  assert.equal(blocked('wss://example.org'), true);
  assert.equal(blocked('http://localhost:8081/'), false);
  assert.equal(blocked('http://127.0.0.1/'), false);
  assert.equal(blocked('https://example.org', { session: sender.session }), false);
  assert.equal(setOnline(true), true);
  assert.equal(blocked('https://example.org'), false);
});

test('Device settings only open supported Windows pages', async () => {
  const { handlers, opened } = fixture();
  const open = page => handlers['wps-device-settings']({}, page);
  assert.equal(await open('unsupported'), false);
  assert.deepEqual(opened, []);
  if (process.platform === 'win32') {
    assert.equal(await open('sound'), true);
    assert.equal(await open('network-status'), true);
    assert.deepEqual(opened, ['ms-settings:sound', 'ms-settings:network-status']);
  }
});

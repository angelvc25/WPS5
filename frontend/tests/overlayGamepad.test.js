'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { registerOverlayIpc } = require('../electron/ipc/overlay');

test('settings start a single watcher with the selected combo', async () => {
  const state = { overlayCombo: 'SELECT_START' };
  const handlers = {};
  const starts = [];
  registerOverlayIpc({
    state, ipcMain: { handle: (key, fn) => { handlers[key] = fn; } },
    enableOverlayHotkey() {},
    startGamepadOverlayListener: () => starts.push(state.overlayCombo),
  });
  await handlers['set-overlay-settings']({}, { enabled: true, combo: 'PS_START' });
  assert.deepEqual(starts, ['PS_START']);
});

test('shipped watcher detects repeated Guide presses, ignoring held buttons and Select+Start', {
  skip: process.platform !== 'win32',
}, () => {
  const script = `
    $ErrorActionPreference = 'Stop'
    $assembly = [Reflection.Assembly]::LoadFile((Resolve-Path 'electron/bin/xinput-watcher.exe').Path)
    $watch = $assembly.GetType('XInputWatcher.Program')
    $flags = [Reflection.BindingFlags]'NonPublic,Static'
    $resolve = $watch.GetMethod('ResolveCombo', $flags)
    $matchesCombo = $watch.GetMethod('ComboMatches', $flags)
    $edge = $watch.GetMethod('RisingEdge', $flags)
    $combo = $resolve.Invoke($null, @('PS_START'))
    $previous = $false
    $count = 0
    foreach ($button in 8,16,16,16,-1,16,-1,16,16,-1,16,-1) {
      $pressed = [System.Collections.Generic.HashSet[int]]::new()
      if ($button -ge 0) { [void]$pressed.Add($button) }
      if ($button -eq 8) { [void]$pressed.Add(9) }
      $hit = $matchesCombo.Invoke($null, @($pressed, $combo))
      $params = @($hit, $previous)
      if ($edge.Invoke($null, $params)) { $count++ }
      $previous = $params[1]
    }
    Write-Output $count
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    cwd: require('node:path').resolve(__dirname, '..'), windowsHide: true, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '4');
});

const { EventEmitter } = require('node:events');
const { psButton, listenPsGuide } = require('../electron/services/psGuide');

test('DualShock 4 Bluetooth keeps working across report changes, releases and reconnections', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pad = { vendorId: 0x054c, productId: 0x09cc, path: 'bth#pad', usagePage: 1, usage: 5 };
  let device;
  const HID = {
    devicesAsync: async () => [pad],
    HIDAsync: { open: async () => {
      device = new EventEmitter();
      device.close = t.mock.fn(async () => {});
      return device;
    } },
  };
  let presses = 0;
  const stop = listenPsGuide(HID, require('../electron/psBattery'), () => presses++);
  t.after(stop);
  await new Promise(setImmediate);
  const basic = Buffer.alloc(10);
  basic[0] = 1;
  const extended = Buffer.alloc(78);
  extended[0] = 0x11;
  basic[7] = 1;
  device.emit('data', basic);
  extended[9] = 1;
  device.emit('data', extended);
  device.emit('data', Buffer.from([0x11]));
  device.emit('data', extended);
  assert.equal(presses, 1);
  for (let i = 0; i < 20; i++) {
    extended[9] = 2; // Touchpad only
    device.emit('data', extended);
    extended[9] = 1;
    device.emit('data', extended);
  }
  assert.equal(presses, 21);
  const first = device;
  first.emit('error', new Error('disconnected'));
  t.mock.timers.tick(3000);
  await new Promise(setImmediate);
  assert.notEqual(first, device);
  device.emit('data', basic);
  assert.equal(presses, 22);
  stop();
  assert.equal(device.close.mock.callCount(), 1);
  device.emit('data', extended);
  assert.equal(presses, 22);
});

test('DualSense Guide uses the USB, Bluetooth basic and Bluetooth enhanced layouts', () => {
  for (const [id, size, offset, bt] of [[1, 64, 10, false], [1, 10, 7, true], [0x31, 78, 11, true]]) {
    const packet = Buffer.alloc(size);
    packet[0] = id;
    packet[offset] = 2;
    assert.equal(psButton('ds5', bt, packet), false);
    packet[offset] = 1;
    assert.equal(psButton('ds5', bt, packet), true);
  }
});

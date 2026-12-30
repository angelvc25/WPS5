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

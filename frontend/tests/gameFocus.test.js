'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createGameFocus } = require('../electron/services/gameFocus');
const { registerOverlayIpc } = require('../electron/ipc/overlay');

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const children = [];
  const failures = [];
  const controller = createGameFocus({
    executable: () => 'game-focus.exe',
    onPauseFailed: info => failures.push(info),
    spawn(file, args) {
      const child = Object.assign(new EventEmitter(), {
        args, kill: t.mock.fn(),
        stdin: Object.assign(new EventEmitter(), { end: t.mock.fn(), write: t.mock.fn() }),
      });
      children.push(child);
      return child;
    },
  });
  const win = {
    isDestroyed: () => false, isVisible: () => true, isMinimized: () => false,
    isFocused: () => false, isAlwaysOnTop: () => true, focus: t.mock.fn(),
    webContents: { isFocused: () => false, focus: t.mock.fn() },
  };
  return { controller, win, children, failures };
}

test('resuming cancels Home retries and a pending minimize', t => {
  const { controller, win, children } = setup(t);
  const info = { nativePid: 123 };
  controller.focus(win, false, info);
  controller.transition('game', info);
  t.mock.timers.tick(3000);
  assert.deepEqual(children.map(c => c.args[0]), ['home', 'game']);
  assert.equal(children[0].kill.mock.callCount(), 1);
  assert.equal(win.focus.mock.callCount(), 1);
  assert.equal(win.webContents.focus.mock.callCount(), 1);
});

test('opening the overlay cancels a delayed game activation and never refocuses a hidden window', t => {
  const { controller, win, children } = setup(t);
  controller.transition('game', { installDir: 'D:/Games/Example' });
  controller.focus(win, true);
  win.isVisible = () => false;
  t.mock.timers.tick(1000);
  assert.equal(children[0].kill.mock.callCount(), 1);
  assert.equal(win.focus.mock.callCount(), 1);
});

test('one pause per session, released through EOF even on quit', t => {
  const { controller, children, failures } = setup(t);
  const info = { nativePid: 234 };
  controller.hold(info);
  controller.hold(info);
  assert.equal(children.length, 1);
  t.mock.timers.tick(1000);
  assert.equal(children[0].stdin.write.mock.callCount(), 1);
  controller.transition('quit');
  children[0].emit('close');
  t.mock.timers.tick(6000);
  assert.equal(children[0].stdin.write.mock.callCount(), 1);
  assert.equal(children[0].stdin.end.mock.callCount(), 1);
  assert.equal(children[0].kill.mock.callCount(), 0);
  assert.deepEqual(failures, []);
});

test('pause failures are reported only for the current helper', t => {
  const { controller, children, failures } = setup(t);
  const info = { nativePid: 123 };
  controller.hold(info);
  controller.release();
  controller.hold(info);
  children[0].emit('close');
  assert.deepEqual(failures, []);
  children[1].emit('close', 2);
  assert.deepEqual(failures, [info]);
});

test('Back preserves the origin, Resume explicitly requests the game and ignores closed sessions', async t => {
  const handlers = {};
  const state = { activeGameInfo: {}, gameBackgrounded: true, overlayWindow: { webContents: {} } };
  const dismissOverlay = t.mock.fn();
  registerOverlayIpc({
    ipcMain: { handle: (key, handler) => { handlers[key] = handler; } },
    gameSessionManager: { getActiveSession: () => ({ status: 'running' }) },
    dismissOverlay, state, syncOverlayPause() {},
  });
  await handlers['hide-overlay']();
  assert.equal(state.gameBackgrounded, true);
  await handlers['resume-game']();
  assert.deepEqual(dismissOverlay.mock.calls.map(call => call.arguments), [[], [true]]);
  assert.equal(handlers['set-overlay-pause']({ sender: {} }, true), false);
  assert.equal(handlers['set-overlay-pause']({ sender: state.overlayWindow.webContents }, true), true);
  state.activeGameInfo = null;
  assert.equal((await handlers['resume-game']()).success, false);
  assert.equal(dismissOverlay.mock.callCount(), 2);
});

test('a game that keeps focus yields once per opening and is restored on dismissal', t => {
  const { controller, win, children } = setup(t);
  const game = { nativePid: 456 };
  for (let i = 0; i < 3; i++) {
    controller.focus(win, true, game);
    t.mock.timers.tick(240);
    assert.equal(children.at(-1).args[0], 'yield');
    controller.transition('game', game);
    t.mock.timers.tick(1000);
  }
  assert.deepEqual(children.map(child => child.args[0]), ['yield', 'game', 'yield', 'game', 'yield', 'game']);
});

test('only a confirmed minimization during the current opening enables backup art', t => {
  const { controller, win, children } = setup(t);
  win.isFocused = () => true;
  const game = { nativePid: 456 };
  const minimized = t.mock.fn();
  for (const code of [1, 0, 0]) {
    controller.focus(win, true, game, minimized);
    t.mock.timers.tick(350);
    const check = children.at(-1);
    assert.equal(check.args[0], 'minimized');
    if (children.length === 3) controller.transition('game', game);
    check.emit('close', code);
  }
  assert.equal(minimized.mock.callCount(), 1);
});

test('a focused overlay never minimizes the game, even after Alt+Tab', t => {
  const { controller, win, children } = setup(t);
  win.isFocused = () => true;
  controller.focus(win, true, { nativePid: 456 });
  win.isFocused = () => false;
  t.mock.timers.tick(1000);
  assert.deepEqual(children, []);
});

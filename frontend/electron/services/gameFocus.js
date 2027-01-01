'use strict';

// Only one transition can own focus. A pause is released by closing its
// pipe, never by killing the helper (which must run its finally block).
function createGameFocus({ spawn, executable, onPauseFailed }) {
  let revision = 0;
  let pending = null;
  let pause = null;

  function begin() {
    revision++;
    if (pending) pending.kill();
    pending = null;
    return revision;
  }

  function release() {
    if (!pause) return;
    clearInterval(pause.timer);
    pause.child.stdin.end();
    pause = null;
  }

  function run(action, info) {
    const file = executable();
    if (!file || !info) return null;
    const child = spawn(file, [action, String(info.nativePid || 0), info.installDir || '', String(process.pid)], {
      windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'],
    });
    child.stdin.on('error', () => {}); // Game can exit before the next heartbeat.
    child.on('error', err => console.warn('[GameFocus]', err.message));
    return child;
  }

  function hold(info) {
    if (pause?.info === info) return;
    release();
    const child = run('pause', info);
    if (!child) return onPauseFailed(info);
    const timer = setInterval(() => child.stdin.write('hold\n'), 1000);
    pause = { child, timer, info };
    child.once('close', () => {
      if (pause?.child !== child) return;
      release();
      onPauseFailed(info);
    });
  }

  function transition(action, info) {
    const id = begin();
    if (action !== 'overlay') release();
    if (info && (action === 'home' || action === 'game')) {
      const child = run(action, info);
      pending = child;
      child?.once('close', code => {
        if (pending !== child) return;
        pending = null;
        if (code) console.warn('[GameFocus]', action, 'failed with code', code);
      });
    }
    return id;
  }

  function focus(win, overlay, info, onMinimized) {
    const id = transition(overlay ? 'overlay' : 'home', info);
    let acquired = false;
    const attempt = (allowFallback = false) => {
      if (revision !== id || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
      if (!win.isFocused()) {
        if (overlay && acquired) return;
        // Windows may deny activation by a background process. Only if
        // normal focus has failed and the game still owns the foreground,
        // minimize that game. The usual dismiss path restores it.
        if (overlay && info && allowFallback) {
          pending = run('yield', info);
          const helper = pending;
          helper?.once('close', () => {
            if (pending !== helper) return;
            pending = null;
            if (revision === id) attempt();
          });
        }
        if (process.platform === 'win32' && !win.isAlwaysOnTop()) {
          win.setAlwaysOnTop(true, 'screen-saver');
          win.moveTop();
          win.setAlwaysOnTop(false);
        }
        win.focus();
      }
      if (win.isFocused()) acquired = true;
      if (!win.webContents.isFocused()) win.webContents.focus();
    };
    attempt();
    // Algunos juegos se minimizan por sí solos al perder el foco.
    if (overlay && info && onMinimized) {
      setTimeout(() => {
        if (revision !== id || win.isDestroyed() || !win.isVisible()) return;
        run('minimized', info)?.once('close', code => {
          if (code === 0 && revision === id && !win.isDestroyed() && win.isVisible()) onMinimized();
        });
      }, 350);
    }
    for (const ms of [80, 220, 500]) setTimeout(() => attempt(ms === 220), ms);
  }

  return { focus, transition, hold, release };
}

module.exports = { createGameFocus };

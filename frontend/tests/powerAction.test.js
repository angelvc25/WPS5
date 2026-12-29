const test = require('node:test');
const assert = require('node:assert/strict');

const { executePowerAction, ALLOWED_POWER_ACTIONS } = require('../electron/ipc/system');

test('ALLOWED_POWER_ACTIONS restricts to close, shutdown, and restart', () => {
  assert.deepEqual([...ALLOWED_POWER_ACTIONS].sort(), ['close', 'restart', 'shutdown']);
});

test('rejects invalid power actions without executing commands or quitting', async () => {
  let execCalls = 0;
  let quitCalls = 0;
  const deps = {
    platform: 'win32',
    execFile: () => { execCalls += 1; },
    app: { quit: () => { quitCalls += 1; } },
  };

  for (const invalid of ['hibernate', 'sleep', '', null, undefined, 'shutdown /s']) {
    const res = await executePowerAction(invalid, deps);
    assert.deepEqual(res, { success: false, error: 'invalid-power-action' });
  }
  assert.equal(execCalls, 0);
  assert.equal(quitCalls, 0);
});

test('close action quits app without invoking shutdown.exe', async () => {
  let execCalls = 0;
  let quitCalls = 0;
  const res = await executePowerAction('close', {
    platform: 'win32',
    execFile: () => { execCalls += 1; },
    app: { quit: () => { quitCalls += 1; } },
  });

  assert.deepEqual(res, { success: true, action: 'close' });
  assert.equal(execCalls, 0);
  assert.equal(quitCalls, 1);
});

test('shutdown action invokes shutdown.exe /s /t 0 on win32 and quits app', async () => {
  const calls = [];
  let quitCalls = 0;
  const res = await executePowerAction('shutdown', {
    platform: 'win32',
    execFile: (cmd, args, opts, cb) => {
      calls.push({ cmd, args, opts });
      cb(null);
    },
    app: { quit: () => { quitCalls += 1; } },
  });

  assert.deepEqual(res, { success: true, action: 'shutdown' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'shutdown.exe');
  assert.deepEqual(calls[0].args, ['/s', '/t', '0']);
  assert.deepEqual(calls[0].opts, { windowsHide: true });
  assert.equal(quitCalls, 1);
});

test('restart action invokes shutdown.exe /r /t 0 on win32 and quits app', async () => {
  const calls = [];
  let quitCalls = 0;
  const res = await executePowerAction('restart', {
    platform: 'win32',
    execFile: (cmd, args, opts, cb) => {
      calls.push({ cmd, args, opts });
      cb(null);
    },
    app: { quit: () => { quitCalls += 1; } },
  });

  assert.deepEqual(res, { success: true, action: 'restart' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'shutdown.exe');
  assert.deepEqual(calls[0].args, ['/r', '/t', '0']);
  assert.deepEqual(calls[0].opts, { windowsHide: true });
  assert.equal(quitCalls, 1);
});

test('returns error and keeps app open when shutdown.exe fails or throws', async () => {
  let quitCalls = 0;
  const callbackErrRes = await executePowerAction('shutdown', {
    platform: 'win32',
    execFile: (_cmd, _args, _opts, cb) => cb(new Error('Access denied')),
    app: { quit: () => { quitCalls += 1; } },
  });
  assert.deepEqual(callbackErrRes, { success: false, error: 'Access denied' });
  assert.equal(quitCalls, 0);

  const throwErrRes = await executePowerAction('restart', {
    platform: 'win32',
    execFile: () => { throw new Error('ENOENT'); },
    app: { quit: () => { quitCalls += 1; } },
  });
  assert.deepEqual(throwErrRes, { success: false, error: 'ENOENT' });
  assert.equal(quitCalls, 0);
});

test('returns unsupported-platform for shutdown/restart off win32 while close still works', async () => {
  let execCalls = 0;
  let quitCalls = 0;
  const deps = {
    platform: 'linux',
    execFile: () => { execCalls += 1; },
    app: { quit: () => { quitCalls += 1; } },
  };

  assert.deepEqual(await executePowerAction('shutdown', deps), { success: false, error: 'unsupported-platform' });
  assert.deepEqual(await executePowerAction('restart', deps), { success: false, error: 'unsupported-platform' });
  assert.equal(execCalls, 0);
  assert.equal(quitCalls, 0);

  assert.deepEqual(await executePowerAction('close', deps), { success: true, action: 'close' });
  assert.equal(quitCalls, 1);
});

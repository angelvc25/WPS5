'use strict';

// Offsets include the report ID. Bluetooth can change from the short
// report to the extended one while a game is running. Never request a
// feature report here: the listener must leave the controller mode alone.
function psButton(kind, bluetooth, report) {
  let offset;
  if (kind === 'ds4') {
    if (report[0] === 0x01) offset = 7;
    if (report[0] === 0x11) offset = 9;
  } else if (kind === 'ds5') {
    if (report[0] === 0x01) offset = bluetooth || report.length < 64 ? 7 : 10;
    if (report[0] === 0x31) offset = 11;
  }
  if (offset === undefined || report.length <= offset) return null;
  return (report[offset] & 1) !== 0;
}

function listenPsGuide(HID, { SONY, MODELS, isBluetoothPath }, onPress) {
  const opened = new Map();
  let stopped = false;
  let timer;

  function remove(path, device) {
    if (opened.get(path) !== device) return;
    opened.delete(path);
    device.close().catch(() => {});
  }

  async function scan() {
    try {
      const devices = await HID.devicesAsync(SONY, 0);
      if (stopped) return;
      for (const [path, device] of opened) {
        if (!devices.some(d => d.path === path)) remove(path, device);
      }
      for (const info of devices) {
        const { path, vendorId, productId, usagePage, usage } = info;
        if (!path || opened.has(path) || vendorId !== SONY || !MODELS[productId]) continue;
        if (usagePage !== undefined && (usagePage !== 1 || ![4, 5].includes(usage))) continue;
        let device;
        try {
          device = await HID.HIDAsync.open(path);
        } catch {
          continue; // Exclusive access by a game or mapper. Retry on the next scan.
        }
        if (stopped) return device.close().catch(() => {});
        opened.set(path, device);
        const bluetooth = isBluetoothPath(path);
        const { kind } = MODELS[productId];
        let down = false;
        device.on('error', () => remove(path, device));
        device.on('data', report => {
          if (stopped || opened.get(path) !== device) return;
          const pressed = psButton(kind, bluetooth, report);
          if (pressed === null || pressed === down) return;
          down = pressed;
          if (pressed) onPress();
        });
      }
    } catch (err) {
      console.warn('[PS Guide]', err.message);
    } finally {
      if (!stopped) timer = setTimeout(scan, 3000);
    }
  }

  void scan();
  return () => {
    stopped = true;
    clearTimeout(timer);
    for (const [path, device] of opened) remove(path, device);
  };
}

module.exports = { psButton, listenPsGuide };

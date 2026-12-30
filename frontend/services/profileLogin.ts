// These preferences belong to this installation, outside the synced profile.
const autoKey = 'wps5.autoLogin';
const pinKey = (id: string) => 'wps5.pin.v1.' + id;

export const automaticProfile = () => localStorage.getItem(autoKey);
export function setAutomaticProfile(id: string | null) {
  if (id) localStorage.setItem(autoKey, id);
  else localStorage.removeItem(autoKey);
}

export const hasPin = (id: string) => localStorage.getItem(pinKey(id)) !== null;
export function removePin(id: string) {
  localStorage.removeItem(pinKey(id));
}

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>) {
  if (!/^\d{4}$/.test(pin)) throw new Error('Invalid PIN format');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

export async function savePin(id: string, pin: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(pin, salt);
  localStorage.setItem(pinKey(id), JSON.stringify({ salt: Array.from(salt), hash, failures: 0, until: 0 }));
}

export function retrySeconds(id: string) {
  const data = JSON.parse(localStorage.getItem(pinKey(id)) || 'null');
  return Math.max(0, Math.ceil(((data?.until || 0) - Date.now()) / 1000));
}

export async function verifyPin(id: string, pin: string) {
  const key = pinKey(id);
  const raw = localStorage.getItem(key);
  if (!raw || retrySeconds(id)) return false;
  const data = JSON.parse(raw);
  const valid = await derive(pin, new Uint8Array(data.salt)) === data.hash;
  if (localStorage.getItem(key) !== raw) return false;
  data.failures = valid ? 0 : data.failures + 1;
  data.until = data.failures >= 5 ? Date.now() + 30000 : 0;
  localStorage.setItem(key, JSON.stringify(data));
  return valid;
}

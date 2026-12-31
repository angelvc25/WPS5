import { useSyncExternalStore } from 'react';
import { VISUAL_THEMES } from '@/constants/themes';

export const version: string = require('../package.json').version;
type Release = { version: string; link: string };
let release: Release | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const notify = () => listeners.forEach(listener => listener());
const getRelease = () => release;
export const useRelease = () => useSyncExternalStore(subscribe, getRelease, getRelease);

export function compareVersions(a: string, b: string): number {
  const aParts = a.split('.').map(Number);
  const bParts = b.split('.').map(Number);
  const length = Math.max(aParts.length, bParts.length);

  for (let i = 0; i < length; i++) {
    const aNum = aParts[i] || 0;
    const bNum = bParts[i] || 0;
    if (aNum > bNum) return 1;
    if (aNum < bNum) return -1;
  }
  return 0;
}

export async function checkLauncherUpdate() {
  const response = await fetch('https://angelvc25.github.io/WPS5-API/WPS5-API-V.json');
  if (!response.ok) throw Error('Update check failed');
  const [latest] = await response.json();
  if (typeof latest?.version !== 'string' || !/^\d+(\.\d+)*$/.test(latest.version)) throw Error('Invalid version');
  const newer = compareVersions(latest.version, version) > 0;
  if (newer && new URL(latest.link).protocol !== 'https:') throw Error('Invalid release URL');
  release = newer ? latest : undefined;
  notify();
  return release;
}

const catalog = VISUAL_THEMES.map(theme => theme.id);
const seenKey = (profile: string) => 'wps5.seenThemes.' + profile;
const sessionSeen = new Set<string>();

export function markThemesSeen(profile: string) {
  sessionSeen.add(profile);
  try { localStorage.setItem(seenKey(profile), JSON.stringify(catalog)); } catch {}
  notify();
}

function themeNotice(profile: string) {
  if (!catalog.length || sessionSeen.has(profile)) return null;
  try {
    const seen = JSON.parse(localStorage.getItem(seenKey(profile)) ?? 'null');
    if (Array.isArray(seen)) return catalog.find(id => !seen.includes(id)) ?? null;
  } catch {}
  return '';
}

export function useThemeNotice(profile: string) {
  const read = () => themeNotice(profile);
  return useSyncExternalStore(subscribe, read, read);
}

export type SystemNotice = {
  slot: number;
  icon: 'cloud-download' | 'color-palette' | 'server';
  label: string;
  open: () => void;
};

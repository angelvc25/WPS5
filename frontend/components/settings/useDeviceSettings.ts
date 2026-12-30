import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '@/contexts/LanguageContext';
import { toastService } from '@/services/toastService';
import { getOnlineApiBase, getOnlineSession, subscribeOnlineSession } from '@/services/onlineAccountService';
import { autoOutputEnabled, getAudioOutputDevices, setAudioOutputDevice, setAutoOutput,
  type AudioDevicesResult } from '@/services/audioDeviceService';

export type DeviceMode = 'system' | 'sound' | 'network' | 'storage';
type Network = { enabled: boolean; name?: string; internet?: boolean; adapter?: string; address?: string; gateway?: string };
type Disk = { name: string; freeGB: number; totalGB: number };

export function useDeviceSettings(mode: DeviceMode, api: any, onlineUserId?: string) {
  const { t } = useTranslation();
  const [session, setSession] = useState(() => mode === 'network' ? getOnlineSession() : null);
  const policyVersion = useRef(0);
  const [network, setNetwork] = useState<Network>({ enabled: true });
  const [online, setOnline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine);
  const [audio, setAudio] = useState<AudioDevicesResult>();
  const [automatic, setAutomatic] = useState(autoOutputEnabled);
  const [disks, setDisks] = useState<Disk[]>();
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState('');
  const [result, setResult] = useState<Record<string, string>>({});
  const probe = useRef<AbortController | null>(null);
  const windows = !!api?.openDeviceSettings && /Windows/i.test(navigator.userAgent);
  const failed = () => toastService.show(t('system.failed'));

  useEffect(() => {
    if (mode === 'system' || typeof window === 'undefined') return;
    let live = true;
    let revision = 0;
    const refresh = async () => {
      const ticket = ++revision;
      const current = () => live && ticket === revision;
      try {
        if (mode === 'network') {
          setOnline(navigator.onLine);
          setResult({});
          const version = policyVersion.current;
          const info = await api?.networkStatus?.();
          if (current() && info) setNetwork(prev => version === policyVersion.current ? info : { ...info, enabled: prev.enabled });
        } else if (mode === 'sound') {
          const outputs = await getAudioOutputDevices();
          if (current()) setAudio(outputs);
        } else {
          const storage = await api?.getStorageInfo?.();
          if (current()) setDisks(storage?.disks ?? []);
        }
      } catch {
        if (current()) setDisks([]);
      }
    };
    refresh();
    const unsubscribe = subscribeOnlineSession(setSession);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    if (mode === 'sound') window.addEventListener('wps5-audio-changed', refresh);
    if (mode === 'sound') navigator.mediaDevices?.addEventListener('devicechange', refresh);
    return () => {
      live = false;
      probe.current?.abort();
      unsubscribe();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener('wps5-audio-changed', refresh);
      navigator.mediaDevices?.removeEventListener('devicechange', refresh);
    };
  }, [mode, api]);

  async function test(service: boolean) {
    if (testing) return;
    const key = service ? 'service' : 'internet';
    if (!network.enabled) return setResult({ [key]: t('device.off') });
    setTesting(key);
    const controller = new AbortController();
    probe.current = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const start = performance.now();
      const response = await fetch(service ? getOnlineApiBase() + '/' :
        'https://angelvc25.github.io/WPS5-API/WPS5-API-V.json',
        { cache: 'no-store', credentials: 'omit', signal: controller.signal });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (service ? !data.success : !Array.isArray(data)) throw Error();
      const label = t('device.connected') + ' · ' + Math.round(performance.now() - start) + ' ms';
      setResult(prev => ({ ...prev, [key]: label }));
    } catch {
      if (probe.current === controller) setResult(prev => ({ ...prev, [key]: t('system.failed') }));
    } finally {
      clearTimeout(timeout);
      setTesting('');
    }
  }

  const openWindows = (page: string) => async () => {
    try { if (!await api.openDeviceSettings(page)) failed(); } catch { failed(); }
  };
  const toggleNetwork = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const enabled = await api.setInterfaceOnline(!network.enabled);
      policyVersion.current++;
      probe.current?.abort();
      probe.current = null;
      setNetwork(prev => ({ ...prev, enabled }));
      setResult({});
    } catch { failed(); } finally { setBusy(false); }
  };
  const changeOutput = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const changed = await setAudioOutputDevice(id);
      if (!changed.success) throw Error();
      const next = changed.devices.length ? changed : await getAudioOutputDevices();
      setAudio(next);
      if (next.defaultDeviceId !== id && !next.devices.some(d => d.id === id && d.isDefault)) throw Error();
    } catch { toastService.show(t('soundExpanded.switchError')); }
    finally { setBusy(false); }
  };
  const connected = (value: boolean) => t(value ? 'device.connected' : 'device.off');
  const signedIn = !!session && session.user.id === onlineUserId;
  const status = [
    { icon: /wi-?fi|wlan/i.test(network.adapter || '') ? 'wifi' : 'hardware-chip-outline',
      label: network.name || network.adapter || t('device.network'), value: connected(!!network.name || online) },
    { icon: 'globe-outline', label: t('device.internet'), value: connected(network.enabled && online && network.internet !== false) },
    { icon: 'game-controller', label: 'WPS5', value: t(signedIn ? 'device.signed' : 'device.out') },
  ] as const;
  const devices = audio?.devices ?? [];
  const selected = devices.findIndex(d => d.isDefault || d.id === audio?.defaultDeviceId);
  const outputName = busy ? '…' : !audio ? t('soundExpanded.loadingDevices') :
    devices[selected]?.name ?? t('soundExpanded.noDevices');
  return { network, status, testing, result, test, toggleNetwork, windows, openWindows,
    disks, devices, selected, outputName, changeOutput, automatic, toggleAutomatic: () => {
      setAutoOutput(!automatic);
      setAutomatic(!automatic);
    } };
}

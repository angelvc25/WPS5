import { Platform } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';

export interface AudioOutputDevice {
  id: string;
  name: string;
  description?: string;
  adapter?: string;
  formFactor: number;
  isDefault: boolean;
}

export interface AudioDevicesResult {
  success: boolean;
  defaultDeviceId: string;
  devices: AudioOutputDevice[];
  error?: string;
  isFallback?: boolean;
}

/**
 * Devuelve el icono de Ionicons más representativo según el formFactor
 * de Windows CoreAudio y el nombre/adaptador del dispositivo.
 */
export function getAudioDeviceIcon(
  device?: Pick<AudioOutputDevice, 'name' | 'adapter' | 'formFactor'> | null
): keyof typeof Ionicons.glyphMap {
  if (!device) return 'tv-outline';

  const haystack = `${device.name || ''} ${device.adapter || ''}`.toLowerCase();

  // DigitalAudioDisplayDevice (9) o salidas HDMI/DisplayPort/Monitor/TV
  if (
    device.formFactor === 9 ||
    /\b(hdmi|displayport|monitor|tv)\b/.test(haystack) ||
    /(nvidia|amd)\s+high\s+definition\s+audio/.test(haystack)
  ) {
    return 'tv-outline';
  }

  // Headphones (3) o Headset (5)
  if (
    device.formFactor === 3 ||
    device.formFactor === 5 ||
    /headphone|headset|auricular|audífono|audifono|cascos|airpods|earbuds/.test(haystack)
  ) {
    return 'headset-outline';
  }

  // Mandos (DualSense / Wireless Controller / Xbox)
  if (/wireless controller|dualsense|dualshock|xbox/.test(haystack)) {
    return 'game-controller-outline';
  }

  return 'volume-high-outline';
}

function getElectronAPI(): any {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return (window as any).electronAPI || null;
}

async function listBrowserFallbackDevices(): Promise<AudioDevicesResult> {
  try {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return { success: false, defaultDeviceId: '', devices: [], isFallback: true };
    }
    const all = await navigator.mediaDevices.enumerateDevices();
    const outputs = all.filter(
      (d) => d.kind === 'audiooutput' && d.deviceId !== 'communications'
    );
    const devices: AudioOutputDevice[] = outputs.map((d, idx) => ({
      id: d.deviceId || `output-${idx}`,
      name: d.label || `Audio Output ${idx + 1}`,
      description: d.label || `Audio Output ${idx + 1}`,
      adapter: '',
      formFactor: 1,
      isDefault: d.deviceId === 'default' || idx === 0,
    }));
    const defaultDev = devices.find((d) => d.isDefault) || devices[0];
    return {
      success: devices.length > 0,
      defaultDeviceId: defaultDev?.id || '',
      devices,
      isFallback: true,
    };
  } catch (err: any) {
    return {
      success: false,
      defaultDeviceId: '',
      devices: [],
      error: err?.message || 'enumerate-failed',
      isFallback: true,
    };
  }
}

export async function getAudioOutputDevices(): Promise<AudioDevicesResult> {
  const api = getElectronAPI();
  if (api?.getAudioOutputDevices) {
    try {
      const res = await api.getAudioOutputDevices();
      if (res && Array.isArray(res.devices)) {
        return {
          success: Boolean(res.success),
          defaultDeviceId: res.defaultDeviceId || '',
          devices: res.devices,
          error: res.error,
        };
      }
    } catch (err: any) {
      return {
        success: false,
        defaultDeviceId: '',
        devices: [],
        error: err?.message || 'ipc-failed',
      };
    }
  }
  return listBrowserFallbackDevices();
}

export async function setAudioOutputDevice(deviceId: string): Promise<AudioDevicesResult> {
  const api = getElectronAPI();
  if (api?.setAudioOutputDevice) {
    try {
      const res = await api.setAudioOutputDevice(deviceId);
      if (res && Array.isArray(res.devices)) {
        return {
          success: Boolean(res.success),
          defaultDeviceId: res.defaultDeviceId || '',
          devices: res.devices,
          error: res.error,
        };
      }
      return {
        success: Boolean(res?.success),
        defaultDeviceId: deviceId,
        devices: [],
        error: res?.error,
      };
    } catch (err: any) {
      return {
        success: false,
        defaultDeviceId: '',
        devices: [],
        error: err?.message || 'ipc-failed',
      };
    }
  }

  // Fallback web (solo aplica setSinkId a elementos multimedia del DOM si el navegador lo permite)
  try {
    let applied = false;
    if (typeof document !== 'undefined') {
      const mediaEls = document.querySelectorAll('audio, video');
      for (const el of Array.from(mediaEls)) {
        const anyEl = el as any;
        if (typeof anyEl.setSinkId === 'function') {
          await anyEl.setSinkId(deviceId);
          applied = true;
        }
      }
    }
    if (!applied) throw new Error('No compatible media element');
    const list = await listBrowserFallbackDevices();
    return {
      ...list,
      defaultDeviceId: deviceId,
      devices: list.devices.map((d) => ({ ...d, isDefault: d.id === deviceId })),
    };
  } catch (err: any) {
    return {
      success: false,
      defaultDeviceId: '',
      devices: [],
      error: err?.message || 'sink-failed',
      isFallback: true,
    };
  }
}

const autoKey = 'wps5_auto_audio_output';
export function autoOutputEnabled() {
  return typeof localStorage !== 'undefined' && localStorage.getItem(autoKey) === '1';
}
export function setAutoOutput(enabled: boolean) {
  localStorage.setItem(autoKey, enabled ? '1' : '0');
  window.dispatchEvent(new Event('wps5-audio-policy'));
}

// A change of default output can itself fire devicechange. Only react to
// newly enumerated physical endpoints, never to default-role changes.
export function watchAudioConnections() {
  if (!getElectronAPI()?.setAudioOutputDevice || !navigator.mediaDevices) return;
  let previous: Set<string> | undefined;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout>;
  async function refresh() {
    const ticket = ++generation;
    if (!autoOutputEnabled()) { previous = undefined; return; }
    const result = await getAudioOutputDevices();
    if (!result.success || ticket !== generation) return;
    const added = result.devices.filter(device => previous && !previous.has(device.id));
    previous = new Set(result.devices.map(device => device.id));
    if (autoOutputEnabled() && added.length === 1 && !added[0].isDefault) {
      const changed = await setAudioOutputDevice(added[0].id);
      if (changed.success) window.dispatchEvent(new Event('wps5-audio-changed'));
    }
  }
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 500);
  };
  refresh();
  window.addEventListener('wps5-audio-policy', refresh);
  navigator.mediaDevices.addEventListener('devicechange', changed);
  return () => {
    generation++;
    window.removeEventListener('wps5-audio-policy', refresh);
    clearTimeout(timer);
    navigator.mediaDevices.removeEventListener('devicechange', changed);
  };
}

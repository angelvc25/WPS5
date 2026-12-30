type EventKind = 'interface' | 'updates' | 'display' | 'date';
type Entry = { kind: EventKind; time: number };
const key = 'wps5.system.errors';

// Keep only categories and timestamps. Exception messages can contain personal data.
export function readSystemErrors(): Entry[] {
  try {
    const entries = JSON.parse(localStorage.getItem(key) || '[]');
    return entries.filter((item: Entry) =>
      ['interface', 'updates', 'display', 'date'].includes(item?.kind) &&
      Number.isFinite(new Date(item.time).getTime())).slice(0, 30);
  } catch {
    return [];
  }
}

export function recordSystemError(kind: EventKind) {
  try {
    const entries = [{ kind, time: Date.now() }, ...readSystemErrors()];
    localStorage.setItem(key, JSON.stringify(entries.slice(0, 30)));
  } catch {
    // Storage may be unavailable while the renderer is recovering.
  }
}

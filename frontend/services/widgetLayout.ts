// Slots run top to bottom, then left to right. Only the top cell holds the ID.
export const WIDGET_COLUMN_CAPACITY = 3;
const rows = WIDGET_COLUMN_CAPACITY;
const minimumSlots = 5 * rows;
type Sizes = Record<string, number>;
type Direction = 'left' | 'right' | 'up' | 'down';
export type WidgetLayoutItem = { id: string; slot: number; rows: number };

const height = (id: string, sizes: Sizes) => (sizes[id] ?? 0) + 1;

export function computeWidgetColumns(order: string[], visible: (id: string) => boolean, sizes: Sizes) {
  const columns: WidgetLayoutItem[][] = Array.from({ length: order.length / rows }, () => []);
  order.forEach((id, slot) => {
    if (id && visible(id)) columns[Math.floor(slot / rows)].push({ id, slot, rows: height(id, sizes) });
  });
  return columns;
}

// Reserve the destination first. Unaffected widgets keep their exact coordinates.
// When swapping unequal sizes, try the vacated space before looking further away.
export function placeWidget(order: string[], id: string, target: number, sizes: Sizes): string[] {
  const origin = order.indexOf(id);
  const span = height(id, sizes);
  if (origin < 0 || target < 0 || target >= order.length || target % rows + span > rows) return order;
  const result = order.map(() => '');
  const used = new Set<number>();
  const put = (name: string, slot: number) => {
    const n = height(name, sizes);
    if (slot % rows + n > rows) return false;
    for (let i = 0; i < n; i++) if (used.has(slot + i)) return false;
    while (slot >= result.length) result.push('', '', '');
    result[slot] = name;
    for (let i = 0; i < n; i++) used.add(slot + i);
    return true;
  };
  put(id, target);
  const displaced: string[] = [];
  order.forEach((name, slot) => {
    if (name && name !== id && !put(name, slot)) displaced.push(name);
  });
  for (const name of displaced) {
    if (put(name, origin)) continue;
    const candidates = result.map((_, slot) => slot).sort((a, b) => Math.abs(a - origin) - Math.abs(b - origin));
    if (!candidates.some(slot => put(name, slot))) put(name, result.length);
  }
  while (result.length > minimumSlots && !result.slice(-rows).some(Boolean)) result.length -= rows;
  return result;
}

export function restoreWidgetOrder(saved: unknown, defaults: string[], sizes: Sizes): string[] {
  const valid = Array.isArray(saved) && defaults.every(id => saved.includes(id))
    && saved.filter(Boolean).length === defaults.length && saved.every(id => id === '' || defaults.includes(id));
  if (valid && saved.length >= minimumSlots && saved.length % rows === 0) return saved;
  // Legacy format stored two consecutive rows of five. Keep them bottom aligned.
  const legacy = valid && saved.length === defaults.length ? saved : defaults;
  const order = Array<string>(minimumSlots).fill('');
  const overflow: string[] = [];
  for (let col = 0; col < 5; col++) {
    const upper = legacy[col], lower = legacy[col + 5];
    const a = height(upper, sizes), b = height(lower, sizes);
    const end = (col + 1) * rows;
    if (a + b <= rows) {
      order[end - b - a] = upper;
      order[end - b] = lower;
    } else {
      order[end - Math.max(a, b)] = a >= b ? upper : lower;
      overflow.push(a >= b ? lower : upper);
    }
  }
  for (const id of overflow) {
    const column = ['', '', ''];
    column[rows - height(id, sizes)] = id;
    order.push(...column);
  }
  return order;
}

export function widgetNeighbor(columns: WidgetLayoutItem[][], slot: number, dir: Direction) {
  const col = Math.floor(slot / rows);
  const items = columns[col];
  const index = items?.findIndex(item => item.slot === slot) ?? -1;
  if (index < 0) return null;
  if (dir === 'up') return items[index - 1]?.slot ?? 'toolbar';
  if (dir === 'down') return items[index + 1]?.slot ?? null;
  const step = dir === 'left' ? -1 : 1;
  const center = (item: WidgetLayoutItem) => item.slot % rows + item.rows / 2;
  const distance = (item: WidgetLayoutItem) => Math.abs(center(item) - center(items[index]));
  for (let c = col + step; columns[c]; c += step) {
    if (columns[c].length) return columns[c].reduce((a, b) => distance(a) <= distance(b) ? a : b).slot;
  }
  return null;
}

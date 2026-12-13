export const resolveEditSource = (val: any): { uri: string } | number | null => {
  if (!val) return null;
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val.uri) return val;
  if (typeof val !== 'string') return null;
  const str = val.trim();
  if (!str) return null;
  if (
    str.startsWith('http://') ||
    str.startsWith('https://') ||
    str.startsWith('data:') ||
    str.startsWith('blob:')
  ) {
    return { uri: str };
  }
  const clean = str.replace(/^local-file:\/+/, '').replace(/\\/g, '/');
  return { uri: `local-file:///${clean}` };
};

export const extractPathFromSource = (src: any): string | undefined => {
  if (!src) return undefined;
  if (typeof src === 'string') {
    return src.replace(/^local-file:\/+/, '').replace(/\\/g, '/');
  }
  if (typeof src === 'object' && typeof src.uri === 'string') {
    return src.uri.replace(/^local-file:\/+/, '').replace(/\\/g, '/');
  }
  return undefined;
};

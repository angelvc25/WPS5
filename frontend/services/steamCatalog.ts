import type { StoreOffer } from './storeService';

async function fetchPage(params: Record<string, string>) {
  const api = typeof window !== 'undefined' && (window as any).electronAPI;
  if (api?.fetchSteamPage) return api.fetchSteamPage(params);
  const base = process.env.EXPO_PUBLIC_STORE_API_URL || 'http://localhost:3000';
  const res = await fetch(base + '/api/store/steam/page?' + new URLSearchParams(params), {
    signal: AbortSignal.timeout(14000),
  });
  if (!res.ok) throw new Error('Steam no disponible');
  return res.json();
}

export const filters = [
  {
    name: 'Ordenar por',
    key: 'sort_by',
    options: [
      'Fecha de lanzamiento (nueva-antigua)',
      'Fecha de lanzamiento (antigua-nueva)',
      'Precio (menor-mayor)',
      'Precio (mayor-menor)',
      'Nombre (A-Z)',
      'Nombre (Z-A)',
    ],
    values: ['Released_DESC', 'Released_ASC', 'Price_ASC', 'Price_DESC', 'Name_ASC', 'Name_DESC'],
  },
  {
    name: 'Precio',
    key: 'maxprice',
    options: ['Todos', 'Gratis', 'Hasta US$10', 'Hasta US$20', 'Hasta US$50'],
    values: ['', 'free', '10', '20', '50'],
  },
  {
    name: 'Género',
    key: 'tags',
    options: ['Todos', 'Acción', 'Aventura', 'Rol', 'Estrategia', 'Simulación', 'Carreras', 'Deportes', 'Indie'],
    values: ['', '19', '21', '122', '9', '599', '699', '701', '492'],
  },
  { name: 'Solo ofertas', key: 'specials', options: ['No', 'Sí'], values: ['', '1'] },
  { name: 'Soporte completo para mando', key: 'category2', options: ['No', 'Sí'], values: ['', '28'] },
];

export function parseResults(html: string) {
  // Never attach the remote HTML to the page. Only extract text and numeric app IDs.
  const template = document.createElement('template');
  template.innerHTML = html;
  const rows = Array.from(template.content.querySelectorAll('a.search_result_row'));
  const games: StoreOffer[] = [];
  for (const node of rows) {
    const id = node.getAttribute('href')?.match(/\/app\/(\d+)\//)?.[1];
    const text = (selector: string) => node.querySelector(selector)?.textContent?.trim();
    const title = text('.title');
    if (!id || !title) continue;
    const block = node.querySelector('.discount_block');
    const cents = Number(node.querySelector('[data-price-final]')?.getAttribute('data-price-final') ?? NaN);
    const free = /gratis|free to play|gratuito/i.test(text('.search_price_discount_combined') || '');
    const price =
      free || (cents === 0 && block?.getAttribute('data-discount') === '100')
        ? 'Gratis'
        : cents > 0
          ? 'US$' + (cents / 100).toFixed(2)
          : 'Ver precio';
    const base = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/' + id;
    const thumbnail = node.querySelector('.search_capsule img')?.getAttribute('src');
    games.push({
      id: 'steam_' + id,
      title,
      price,
      type: 'offer',
      url: 'https://store.steampowered.com/app/' + id + '/',
      discountPercent: Number(block?.getAttribute('data-discount')) || undefined,
      originalPrice: text('.discount_original_price')?.replace(/^\$/, 'US$'),
      image: thumbnail?.startsWith('https://') ? thumbnail : base + '/header.jpg',
      backgroundImage: base + '/library_hero.jpg',
      logo: base + '/logo.png',
    });
  }
  return { games, count: rows.length };
}

export async function withArtwork(games: StoreOffer[]): Promise<StoreOffer[]> {
  // The Steam proxy accepts at most 25 apps per request.
  if (games.length > 25) {
    const batches = Array.from({ length: Math.ceil(games.length / 25) }, (_, i) =>
      withArtwork(games.slice(i * 25, i * 25 + 25)),
    );
    return (await Promise.all(batches)).flat();
  }
  if (!games.length) return games;
  try {
    const data = await fetchPage({ assets: games.map((g) => g.id.slice(6)).join(',') });
    const items = data.response.store_items;
    return games.map((game) => {
      const id = game.id.slice(6);
      const item = items.find((i: { appid: number }) => String(i.appid) === id);
      if (!item?.assets) return game;
      const url = (path: string) =>
        path ? 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/' + id + '/' + path : undefined;
      const art = item.assets;
      return {
        ...game,
        cover: url(art.library_capsule_2x || art.library_capsule),
        image: url(art.main_capsule || art.header) || game.image,
        backgroundImage: url(art.library_hero_2x || art.library_hero) || game.backgroundImage,
        controller: item.categories?.controller_categoryids?.includes(28) || game.controller,
      };
    });
  } catch {
    return games;
  }
}

export async function browseSteam(selection: number[], start: number) {
  const params: Record<string, string> = { start: String(start) };
  filters.forEach((f, i) => {
    const v = f.values[selection[i]];
    if (v) params[f.key] = v;
  });
  const data = await fetchPage(params);
  if (typeof data?.results_html !== 'string') throw new Error('Sin catálogo');
  const result = parseResults(data.results_html);
  if (!result.count && Number(data.total_count) > start) throw new Error('Respuesta incompleta');
  return { ...result, games: await withArtwork(result.games), total: Number(data.total_count) };
}

export interface SteamDetail {
  description: string;
  publisher: string;
  date: string;
  genres: string;
  screenshots: string[];
  rating?: string;
  game: StoreOffer;
}
export async function getSteamDetail(game: StoreOffer): Promise<SteamDetail> {
  const appid = game.id.slice(6);
  const [response, artwork] = await Promise.all([fetchPage({ appid }), game.cover ? [game] : withArtwork([game])]);
  game = artwork[0];
  const data = response?.[appid]?.data;
  if (!data) throw new Error('Sin ficha');
  const price = data.price_overview;
  const updated = price
    ? {
        ...game,
        price: 'US$' + (price.final / 100).toFixed(2),
        discountPercent: price.discount_percent,
        originalPrice: price.discount_percent ? 'US$' + (price.initial / 100).toFixed(2) : undefined,
      }
    : data.is_free
      ? { ...game, price: 'Gratis' }
      : data.release_date?.coming_soon
        ? { ...game, price: 'Próximamente' }
        : game;
  return {
    game: { ...updated, controller: data.controller_support === 'full' || game.controller },
    description: data.short_description || '',
    publisher: data.publishers?.join(', ') || data.developers?.join(', ') || '',
    date: data.release_date?.date || '',
    genres: data.genres?.map((g: { description: string }) => g.description).join(' · ') || '',
    screenshots: data.screenshots?.map((g: { path_full: string }) => g.path_full).slice(0, 12) || [],
    rating: data.ratings?.esrb?.rating?.toUpperCase(),
  };
}

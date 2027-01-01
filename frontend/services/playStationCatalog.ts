import { fetchPsnProductDetails, searchPsnGames, psnLocaleForLanguage } from './psnMetadataService';
import { translations, type Language } from '../i18n/translations';
import type { StoreOffer } from './storeService';
import type { SteamDetail } from './steamCatalog';

export const psFilters = [
  {
    name: 'shop.sort',
    key: 'sort',
    options: [
      'shop.newest',
      'shop.oldest',
      'shop.sellers',
      'shop.low',
      'shop.high',
      'shop.az',
      'shop.za',
    ],
    values: [
      'productReleaseDate_desc',
      'productReleaseDate_asc',
      'sales30',
      'webBasePrice_asc',
      'webBasePrice_desc',
      'productName_asc',
      'productName_desc',
    ],
  },
  {
    name: 'shop.genre',
    key: 'genre',
    options: ['shop.all', 'shop.action', 'shop.adventure', 'shop.platform', 'shop.rpg', 'shop.fantasy'],
    values: ['', 'ACTION', 'ADVENTURE', 'PLATFORMER', 'ROLE_PLAYING_GAMES', 'FANTASY'],
  },
  {
    name: 'shop.release',
    key: 'release',
    options: ['shop.all', 'shop.last30', 'shop.next30', 'shop.preorders'],
    values: ['', 'last_thirty_days', 'next_thirty_days', 'future_release_date'],
  },
  {
    name: 'shop.type',
    key: 'edition',
    options: ['shop.all', 'shop.full', 'shop.bundle', 'shop.premium'],
    values: ['', 'FULL_GAME', 'GAME_BUNDLE', 'PREMIUM_EDITION'],
  },
] as const;

export function isPlayStationUrl(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && ['store.playstation.com', 'www.playstation.com'].includes(parsed.host);
  } catch {
    return false;
  }
}

export async function browsePlayStation(selection: number[], start: number, language: Language = 'es') {
  const params = new URLSearchParams({ start: String(start), language });
  psFilters.forEach(({ key, values }, i) => {
    const value = values[selection[i]];
    if (value) params.set(key, value);
  });
  const base = process.env.EXPO_PUBLIC_STORE_API_URL || 'http://localhost:3000';
  const res = await fetch(base + '/api/store/playstation/page?' + params, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('PlayStation Store no disponible');
  const page: { games: StoreOffer[]; total: number; count: number } = await res.json();
  return { ...page, games: page.games.filter((game) => isPlayStationUrl(game.url)) };
}

export async function searchPlayStation(term: string, language: Language = 'es'): Promise<StoreOffer[]> {
  const results = await searchPsnGames(term, { locale: psnLocaleForLanguage(language), limit: 24, throwOnError: true });
  return results
    .filter((item) => isPlayStationUrl(item.url))
    .map((item) => ({
      id: item.id,
      title: item.name,
      type: 'offer',
      url: item.url,
      route: item.route,
      price: item.price || translations[language]['shop.priceLink'],
      originalPrice: item.originalPrice,
      discountPercent: item.discountPercent,
      image: item.coverUrl,
      cover: item.coverUrl,
      backgroundImage: item.backgroundUrl || item.coverUrl,
      platforms: item.platforms,
      logo: item.logo,
      screenshots: item.screenshots,
    }));
}

export async function getPlayStationDetail(game: StoreOffer, language: Language = 'es'): Promise<SteamDetail> {
  const data = await fetchPsnProductDetails(game.id, { locale: psnLocaleForLanguage(language), route: game.route || 'product' });
  return {
    game: { ...game, backgroundImage: data?.backgroundUrl || game.backgroundImage || game.image },
    description: data?.description || game.title,
    publisher: data?.publisher || 'PlayStation Store',
    genres: data?.genres.join(' · ') || '',
    date: data?.releaseDate || '',
    screenshots: game.screenshots || [],
  };
}

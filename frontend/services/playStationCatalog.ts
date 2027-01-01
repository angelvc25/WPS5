import { fetchPsnProductDetails, searchPsnGames } from './psnMetadataService';
import type { StoreOffer } from './storeService';
import type { SteamDetail } from './steamCatalog';

export const psFilters = [
  {
    name: 'Ordenar por',
    key: 'sort',
    options: [
      'Fecha de lanzamiento (nueva-antigua)',
      'Fecha de lanzamiento (antigua-nueva)',
      'Más vendidos',
      'Precio (menor-mayor)',
      'Precio (mayor-menor)',
      'Nombre (A-Z)',
      'Nombre (Z-A)',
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
    name: 'Género',
    key: 'genre',
    options: ['Todos', 'Acción', 'Aventura', 'Plataformas', 'Rol', 'Fantasía'],
    values: ['', 'ACTION', 'ADVENTURE', 'PLATFORMER', 'ROLE_PLAYING_GAMES', 'FANTASY'],
  },
  {
    name: 'Lanzamiento',
    key: 'release',
    options: ['Todos', 'Últimos 30 días', 'Próximos 30 días', 'Todas las reservas'],
    values: ['', 'last_thirty_days', 'next_thirty_days', 'future_release_date'],
  },
  {
    name: 'Tipo',
    key: 'edition',
    options: ['Todos', 'Juego completo', 'Paquete', 'Edición premium'],
    values: ['', 'FULL_GAME', 'GAME_BUNDLE', 'PREMIUM_EDITION'],
  },
];

export function isPlayStationUrl(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && ['store.playstation.com', 'www.playstation.com'].includes(parsed.host);
  } catch {
    return false;
  }
}

export async function browsePlayStation(selection: number[], start: number) {
  const params = new URLSearchParams({ start: String(start) });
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

export async function searchPlayStation(term: string): Promise<StoreOffer[]> {
  const results = await searchPsnGames(term, { limit: 24, throwOnError: true });
  return results
    .filter((item) => isPlayStationUrl(item.url))
    .map((item) => ({
      id: item.id,
      title: item.name,
      type: 'offer',
      url: item.url,
      route: item.route,
      price: item.price || 'Ver precio',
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

export async function getPlayStationDetail(game: StoreOffer): Promise<SteamDetail> {
  const data = await fetchPsnProductDetails(game.id, { route: game.route || 'product' });
  return {
    game: { ...game, backgroundImage: data?.backgroundUrl || game.backgroundImage || game.image },
    description: data?.description || game.title,
    publisher: data?.publisher || 'PlayStation Store',
    genres: data?.genres.join(' · ') || '',
    date: data?.releaseDate || '',
    screenshots: game.screenshots || [],
  };
}

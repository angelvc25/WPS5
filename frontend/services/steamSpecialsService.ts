import { STEAM_API_LANG } from './steamLanguage';
import { Platform } from 'react-native';
import { translations, type Language } from '../i18n/translations';
import type { StoreOffer } from './storeService';

type Category = NonNullable<StoreOffer['steamCategory']>;
interface SteamItem {
  id: number;
  type: number | string;
  name: string;
  original_price?: number;
  final_price?: number;
  currency?: string;
  price?: { initial: number; final: number; currency: string };
  discount_percent?: number;
  discount_expiration?: number;
  controller_support?: string;
  large_capsule_image?: string;
  header_image?: string;
  tiny_image?: string;
}

type Feed = { items?: SteamItem[] } & Partial<Record<Category, { items?: SteamItem[] }>>;
const categories: Category[] = ['specials', 'new_releases', 'top_sellers', 'coming_soon'];

export function mapSteamFeed(data: Feed, search = false, language: Language = 'es'): StoreOffer[] {
  const sellers = Array.isArray(data?.top_sellers?.items) ? data.top_sellers.items : [];
  const topIds = new Set(sellers.filter(item => item?.type === 0).map(item => item.id));
  const seen = new Set<number>();
  const groups: Category[] = search ? ['search'] : categories;
  return groups.flatMap((category) => {
    const items = category === 'search' ? data?.items : data?.[category]?.items;
    if (!Array.isArray(items)) return [];
    return items.flatMap((item): StoreOffer[] => {
      if (
        !item ||
        ![0, 'app'].includes(item.type) ||
        !Number.isSafeInteger(item.id) ||
        item.id <= 0 ||
        !item.name ||
        seen.has(item.id)
      )
        return [];
      seen.add(item.id);
      const upcoming = category === 'coming_soon';
      const currency = item.price?.currency || item.currency || 'USD';
      const format = (n: number) => (currency === 'USD' ? 'US$' : currency + ' ') + (n / 100).toFixed(2);
      const final = item.price?.final ?? item.final_price;
      const initial = item.price?.initial ?? item.original_price;
      const sale = initial != null && final != null && initial > final;
      const assets = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/' + item.id;
      return [
        {
          id: 'steam_' + item.id,
          title: item.name,
          steamCategory: category,
          topSeller: topIds.has(item.id),
          type: upcoming ? 'release' : 'offer',
          price:
            upcoming && !final
              ? translations[language]['shop.soon']
              : final == null
                ? translations[language]['shop.priceLink']
                : final === 0
                  ? translations[language]['shop.free']
                  : format(final),
          originalPrice: sale ? format(initial) : undefined,
          discountPercent: sale
            ? item.discount_percent || Math.round((100 * (initial - final)) / initial)
            : undefined,
          expires: sale ? item.discount_expiration : undefined,
          controller: item.controller_support === 'full',
          image: item.large_capsule_image || item.header_image || item.tiny_image || assets + '/header.jpg',
          logo: assets + '/logo.png',
          backgroundImage: assets + '/library_hero.jpg',
          url: 'https://store.steampowered.com/app/' + item.id + '/',
        },
      ];
    });
  });
}

async function request(term: string, language: Language): Promise<StoreOffer[]> {
  const api = typeof window !== 'undefined' && (window as any).electronAPI;
  let data: Feed;
  if (api?.fetchSteamSpecials) {
    data = await api.fetchSteamSpecials(term, language);
  } else {
    const base = process.env.EXPO_PUBLIC_STORE_API_URL || 'http://localhost:3000';
    const url =
      Platform.OS === 'web'
        ? base + '/api/store/steam?language=' + language + '&term=' + encodeURIComponent(term)
        : 'https://store.steampowered.com/api/' +
          (term ? 'storesearch' : 'featuredcategories') +
          '/?cc=US&l=' + STEAM_API_LANG[language] + '&term=' +
          encodeURIComponent(term);
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Steam ' + response.status);
    data = await response.json();
  }
  if (term && !Array.isArray(data?.items)) throw new Error('Steam no disponible');
  return mapSteamFeed(data, !!term, language);
}

export const searchSteam = (term: string, language: Language = 'es') => request(term.trim().slice(0, 100), language);
const pending: Partial<Record<Language, Promise<StoreOffer[]>>> = {};
export function fetchSteamStoreOffers(language: Language = 'es'): Promise<StoreOffer[]> {
  return (pending[language] ??= request('', language)
    .catch(() => [])
    .finally(() => { delete pending[language]; }));
}

export default fetchSteamStoreOffers;

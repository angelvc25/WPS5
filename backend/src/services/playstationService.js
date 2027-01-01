const GRAPHQL_URL = 'https://web.np.playstation.com/api/graphql/v1/op';
const CATEGORY_GRID_HASH = '4ce7d410a4db2c8b635a48c1dcec375906ff63b19dadd87e073f8fd0c0481d35';

const CATEGORIES = {
  PS5_GAMES: '4cbf39e2-5749-4970-ba81-93a489e4570c',
};

const COVER_ROLES = ['EDITION_KEY_ART', 'GAMEHUB_COVER_ART', 'PORTRAIT_BANNER', 'MASTER'];

const BACKGROUND_ROLES = [
  'BACKGROUND',
  'SIXTEEN_BY_NINE_BANNER',
  'GAMEHUB_COVER_ART',
  'EDITION_KEY_ART',
  'MASTER',
  'PORTRAIT_BANNER',
];

const cache = new Map();

function getConfig(language) {
  const locale = language === 'en' ? 'en-US' : language === 'pt' ? 'pt-BR' : language === 'es' ? 'es-CO' : undefined;
  return {
    locale: locale || process.env.PSN_LOCALE || 'es-CO',
    storePath: locale?.toLowerCase() || process.env.PSN_STORE_PATH || 'es-co',
    cacheDuration: Number(process.env.CACHE_DURATION_MS || 1000 * 60 * 60),
  };
}

async function fetchCategoryProducts(categoryId, sortBy, pageSize = 24, offset = 0, filterBy = [], locale) {

  const variables = {
    filterBy,
    facetOptions: [],
    id: categoryId,
    pageArgs: { size: pageSize, offset },
    sortBy: {
      isAscending: sortBy.isAscending ?? false,
      name: sortBy.name,
    },
  };

  const extensions = {
    persistedQuery: {
      version: 1,
      sha256Hash: CATEGORY_GRID_HASH,
    },
  };

  const params = new URLSearchParams({
    operationName: 'categoryGridRetrieve',
    variables: JSON.stringify(variables),
    extensions: JSON.stringify(extensions),
  });

  const response = await fetch(`${GRAPHQL_URL}?${params}`, {
    signal: AbortSignal.timeout(7500),
    headers: {
      'Content-Type': 'application/json',
      'x-psn-store-locale-override': locale,
      'x-apollo-operation-name': 'categoryGridRetrieve',
    },
  });

  if (!response.ok) {
    throw new Error(`PlayStation Store respondió con status ${response.status}`);
  }

  const data = await response.json();

  if (data.errors?.length) {
    const reason = data.errors[0]?.error?.reason || data.errors[0]?.message || 'unknown';
    throw new Error(`PlayStation Store GraphQL error: ${reason}`);
  }

  const grid = data?.data?.categoryGridRetrieve;
  if (!Array.isArray(grid?.products)) throw new Error('Catálogo de PlayStation no disponible');
  return grid;
}

function pickProductImage(media = []) {
  for (const role of COVER_ROLES) {
    const match = media.find((item) => item.role === role && item.type === 'IMAGE');
    if (match?.url) return match.url;
  }

  const fallback = media.find((item) => item.type === 'IMAGE');
  return fallback?.url || '';
}

function pickBackgroundImage(media = []) {
  for (const role of BACKGROUND_ROLES) {
    const match = media.find((item) => item.role === role && item.type === 'IMAGE');
    if (match?.url) return match.url;
  }

  const fallback = media.find((item) => item.type === 'IMAGE');
  return fallback?.url || '';
}

function parsePriceValue(priceText) {
  if (!priceText) return null;
  const match = priceText.match(/[\d,.]+/);
  if (!match) return null;
  return Number.parseFloat(match[0].replace(',', ''));
}

function parseDiscountPercent(discountText, basePrice, discountedPrice) {
  if (discountText) {
    const match = discountText.match(/-?(\d+)%/);
    if (match) return Number(match[1]);
  }

  const base = parsePriceValue(basePrice);
  const discounted = parsePriceValue(discountedPrice);

  if (base && discounted && base > discounted) {
    return Math.round(((base - discounted) / base) * 100);
  }

  return undefined;
}

function hasDiscount(product) {
  const price = product?.price;
  if (!price) return false;
  if (price.discountText) return true;
  return price.basePrice && price.discountedPrice && price.basePrice !== price.discountedPrice;
}

function mapProductToOffer(product, type, { storePath, locale }) {
  const price = product.price || {};
  const free = locale.startsWith('en') ? 'Free' : locale.startsWith('pt') ? 'Grátis' : 'Gratis';
  const fallback = locale.startsWith('en') ? 'View price' : locale.startsWith('pt') ? 'Ver preço' : 'Ver precio';
  const finalPrice = price.isFree ? free : price.discountedPrice || price.basePrice || fallback;
  const originalPrice = hasDiscount(product) ? price.basePrice : undefined;

  return {
    id: product.id,
    title: product.name,
    price: finalPrice,
    originalPrice,
    discountPercent: parseDiscountPercent(price.discountText, price.basePrice, price.discountedPrice),
    image: pickProductImage(product.media),
    cover: pickProductImage(product.media),
    platforms: product.platforms,
    logo: product.media?.find((m) => m.role === 'LOGO' && m.type === 'IMAGE')?.url,
    screenshots: product.media
      ?.filter((m) => m.role === 'SCREENSHOT' && m.url)
      .slice(0, 12)
      .map((m) => m.url),
    backgroundImage: pickBackgroundImage(product.media),
    type,
    url: `https://store.playstation.com/${storePath}/product/${encodeURIComponent(product.id)}`,
  };
}

export async function browsePlayStation({ start, sort, genre, release, edition, language } = {}) {
  const config = getConfig(language);
  const [name, order] = String(sort).split('_');
  const sortBy = {
    name: ['productName', 'sales30', 'webBasePrice', 'productReleaseDate'].includes(name)
      ? name
      : 'productReleaseDate',
    isAscending: order === 'asc',
  };
  const filters = [];
  if (typeof genre === 'string' && /^[A-Z_]{1,40}$/.test(genre)) filters.push('productGenres:' + genre);
  if (['FULL_GAME', 'GAME_BUNDLE', 'PREMIUM_EDITION'].includes(edition))
    filters.push('storeDisplayClassification:' + edition);
  if (['last_thirty_days', 'next_thirty_days', 'future_release_date'].includes(release))
    filters.push('productReleaseDate:' + release);
  const offset = /^\d{1,6}$/.test(String(start)) ? Number(start) : 0;
  const { products, pageInfo } = await fetchCategoryProducts(CATEGORIES.PS5_GAMES, sortBy, 24, offset, filters, config.locale);
  const games = products
    .filter((p) => p.id && p.name)
    .map((p) => mapProductToOffer(p, p.skus?.some((s) => s.type === 'PREORDER') ? 'release' : 'offer', config));
  return { games, count: products.length, total: pageInfo?.totalCount ?? offset + products.length };
}

async function loadSection(section, params, forceRefresh) {
  const key = getConfig(params.language).locale + ":" + section;
  const previous = cache.get(key);
  if (!forceRefresh && previous && Date.now() - previous.time < getConfig().cacheDuration) {
    return previous.games;
  }
  try {
    const { games } = await browsePlayStation(params);
    cache.set(key, { games, time: Date.now() });
    return games;
  } catch (error) {
    console.warn('[PlayStation]', key, error.message);
    return previous?.games ?? [];
  }
}

export async function getDeals({ forceRefresh = false, language } = {}) {
  const [popular, recent, upcoming] = await Promise.all([
    loadSection('popular', { language, sort: 'sales30' }, forceRefresh),
    loadSection('recent', { language, release: 'last_thirty_days' }, forceRefresh),
    loadSection('upcoming', { language, release: 'future_release_date', sort: 'productReleaseDate_asc' }, forceRefresh),
  ]);
  const offers = new Map();
  for (const game of popular) offers.set(game.id, { ...game, topSeller: true });
  for (const game of recent) offers.set(game.id, { ...offers.get(game.id), ...game, recent: true });
  for (const game of upcoming) offers.set(game.id, { ...offers.get(game.id), ...game, type: 'release' });
  if (!offers.size) throw new Error('PlayStation Store no devolvió ofertas');
  return [...offers.values()].sort((a, b) => Number(!!b.discountPercent) - Number(!!a.discountPercent));
}

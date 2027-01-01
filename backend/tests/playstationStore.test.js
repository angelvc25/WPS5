import test from 'node:test';
import assert from 'node:assert/strict';
import { browsePlayStation, getDeals } from '../src/services/playstationService.js';

test('PlayStation separa ofertas y enlaces por idioma sin mezclar la caché', async (t) => {
  const locales = [];
  t.mock.method(global, 'fetch', async (_, { headers }) => {
    const locale = headers['x-psn-store-locale-override'];
    locales.push(locale);
    const product = { id: 'demo', name: locale, price: { isFree: true } };
    return Response.json({ data: { categoryGridRetrieve: { products: [product] } } });
  });
  for (const [language, locale, price] of [['en', 'en-US', 'Free'], ['pt', 'pt-BR', 'Grátis'], ['en', 'en-US', 'Free']]) {
    const [offer] = await getDeals({ language });
    assert.equal(offer.title, locale);
    assert.equal(offer.price, price);
    assert.equal(new URL(offer.url).pathname, '/' + locale.toLowerCase() + '/product/demo');
  }
  assert.deepEqual(locales, ['en-US', 'en-US', 'en-US', 'pt-BR', 'pt-BR', 'pt-BR']);
});

test('El catálogo PS5 conserva las otras secciones y recupera una fila si falla su actualización', async (t) => {
  let failRecent = true;
  let request;
  t.mock.method(global, 'fetch', async (url) => {
    request = JSON.parse(new URL(url).searchParams.get('variables'));
    const id = request.filterBy[0] || 'popular';
    if (failRecent && id.endsWith('last_thirty_days')) return new Response(null, { status: 403 });
    const product = {
      id,
      name: id,
      platforms: ['PS5'],
      price: { basePrice: 'US$20.00', discountedPrice: 'US$15.00' },
      media: [
        { type: 'IMAGE', role: 'EDITION_KEY_ART', url: 'cover' },
        { type: 'IMAGE', role: 'SCREENSHOT', url: 'shot' },
      ],
    };
    return Response.json({
      data: { categoryGridRetrieve: { products: [product], pageInfo: { totalCount: 70 } } },
    });
  });
  const partial = await getDeals();
  assert.equal(partial.length, 2);
  assert.ok(partial.some((game) => game.type === 'release'));
  failRecent = false;
  const complete = await getDeals();
  assert.equal(complete.length, 3);
  assert.ok(complete.some((game) => game.recent));
  failRecent = true;
  assert.deepEqual(await getDeals({ forceRefresh: true }), complete);
  const page = await browsePlayStation({ start: '24', sort: 'productName_asc', genre: 'ACTION' });
  assert.equal(request.pageArgs.offset, 24);
  assert.deepEqual(request.filterBy, ['productGenres:ACTION']);
  assert.equal(request.sortBy.isAscending, true);
  assert.equal(page.total, 70);
  assert.equal(page.games[0].discountPercent, 25);
  assert.deepEqual(page.games[0].screenshots, ['shot']);
});

import { Router } from 'express';
import { getDeals, browsePlayStation } from '../services/playstationService.js';

const router = Router();
const steamLanguage = lang => lang === 'en' ? 'english' : lang === 'pt' ? 'brazilian' : 'spanish';

router.get('/playstation/page', async (req, res) => {
  try {
    res.json(await browsePlayStation(req.query));
  } catch {
    res.status(502).json({ error: 'PlayStation Store no disponible' });
  }
});

router.get('/steam/page', async (req, res) => {
  try {
    const input = req.query;
    if (typeof input.assets === 'string' && /^\d{1,10}(,\d{1,10}){0,24}$/.test(input.assets)) {
      const request = {
        ids: input.assets.split(',').map(id => ({ appid: Number(id) })),
        context: { language: steamLanguage(input.language), country_code: 'US' },
        data_request: { include_assets: true },
      };
      const endpoint = new URL('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/');
      endpoint.searchParams.set('input_json', JSON.stringify(request));
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Steam ' + response.status);
      return res.json(await response.json());
    }
    const { appid, start, sort_by, specials, maxprice, category2, tags } = input;
    const url = new URL(appid ? 'https://store.steampowered.com/api/appdetails' : 'https://store.steampowered.com/search/results/');
    const params = url.searchParams;
    params.set('cc', 'US');
    params.set('l', steamLanguage(input.language));
    if (appid) {
      if (!/^\d{1,10}$/.test(appid)) throw new Error('Invalid Steam ID');
      params.set('appids', appid);
      params.set('filters','basic,price_overview,release_date,publishers,genres,screenshots,ratings');
    } else {
      params.set('infinite','1');
      params.set('category1','998');
      params.set('count','25');
      params.set('start', /^\d{1,7}$/.test(start) ? start : '0');
      if (['Released_DESC','Released_ASC','Price_ASC','Price_DESC','Name_ASC','Name_DESC'].includes(sort_by)) params.set('sort_by',sort_by);
      if (specials === '1') params.set('specials','1');
      if (['free','10','20','50'].includes(maxprice)) params.set('maxprice',maxprice);
      if (category2 === '28') params.set('category2','28');
      if (/^\d{1,6}$/.test(tags)) params.set('tags',tags);
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Steam ' + response.status);
    res.json(await response.json());
  } catch {
    res.status(502).json({ error: 'Steam no disponible' });
  }
});

router.get('/steam', async (req, res) => {
  try {
    const { term } = req.query;
    const query = typeof term === 'string' ? term.trim().slice(0, 100) : '';
    const endpoint = query ? 'storesearch' : 'featuredcategories';
    const params = new URLSearchParams({ l: steamLanguage(req.query.language), cc: 'US' });
    if (query) params.set('term', query);
    const response = await fetch('https://store.steampowered.com/api/' + endpoint + '/?' + params, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('Steam ' + response.status);
    res.json(await response.json());
  } catch {
    res.status(502).json({ error: 'Steam no disponible' });
  }
});

router.get('/deals', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const deals = await getDeals({ forceRefresh, language: req.query.language });
    res.json(deals);
  } catch (error) {
    console.error('[StoreRoute] Error obteniendo ofertas:', error);
    res.status(500).json({ error: 'Error obteniendo ofertas de PlayStation Store' });
  }
});

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'wps5-store-api' });
});

export default router;

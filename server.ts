import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import cors from 'cors';

import {
  normalizeAssistantMode,
  runAssistantChat,
  sanitizeChatHistory,
} from './server/services/aiAssistant.ts';
import type { AssistantLocationContext } from './server/services/aiAssistant.ts';
import { attachLiveVoiceBridge } from './server/services/liveVoiceBridge.ts';
import { analyzeAlphaEarthGee } from './server/services/alphaEarthGee.ts';
import { TtlCache } from './server/services/cache.ts';
import {
  getCatalogStats,
  queryGeeDatasets,
  querySpectralIndices,
  warmCatalogCache,
} from './server/services/catalogService.ts';
import {
  buildFastDeterministicBrief,
  generateGemmaBrief,
} from './server/services/gemmaAdvisor.ts';
import type { GemmaAdvisorData } from './server/services/gemmaAdvisor.ts';
import { computeHydricRisk } from './server/services/hydricRisk.ts';
import { fetchNasaPowerAgro, fetchNasaSoilHeatmap } from './server/services/nasaPower.ts';
import type { SoilMoistureParam } from './server/services/nasaPower.ts';
import { getLiveSpectralTile } from './server/services/planetaryTiles.ts';
import { fetchWeatherNextForecast } from './server/services/weatherNext.ts';
import { fetchEarthScienceProfile } from './server/services/earthScience.ts';
import { executeGeeScript } from './server/services/geeExecutor.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const geocodeCache = new TtlCache<{ name: string; latitude: number; longitude: number }[]>(
  15 * 60 * 1000,
  200
);
const gemmaBriefCache = new TtlCache<GemmaAdvisorData>(15 * 60 * 1000, 100);

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

function parseCoord(raw: unknown, min: number, max: number): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

/**
 * Never return HTTP 502/503/504 from Express API routes because reverse proxies
 * (e.g. Nginx error_page 502) replace 502 JSON bodies with HTML "Starting Server..." pages.
 */
function resolveApiErrorStatus(err: unknown): number {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  if (
    msg.includes('clé api') ||
    msg.includes('gemini_api_key') ||
    msg.includes('401') ||
    msg.includes('unauthenticated') ||
    msg.includes('invalide ou expirée')
  ) {
    return 401;
  }
  if (msg.includes('429') || msg.includes('quota') || msg.includes('resource_exhausted')) {
    return 429;
  }
  return 500;
}

async function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'AQUA-PULSE Planetary Hydric Engine v2',
      sources: [
        'Copernicus Data Space Ecosystem (ESA Sentinel-1 Radar & Sentinel-2 Optical)',
        'Microsoft Planetary Computer STAC (Sentinel-2 L2A Live Spectral Tiles)',
        'NASA POWER Agroclimatology',
        'NASA GIBS Global Satellite Tiles (SMAP L4, MODIS NDVI 8-Day, MODIS LST 8-Day)',
        'Open-Meteo / DeepMind WeatherNext',
        'ISRIC SoilGrids v2.0 (Pedology)',
        'USGS Earthquake Hazards & Elevation APIs',
        'GBIF Global Biodiversity Information Facility',
        'Google Earth Engine / AlphaEarth Foundations (4400+ Datasets)',
        'Awesome Spectral Indices (280+)',
      ],
    });
  });

  app.get('/api/earth-science', async (req: Request, res: Response) => {
    const lat = parseCoord(req.query.lat, -90, 90);
    const lon = parseCoord(req.query.lon, -180, 180);

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Valid latitude and longitude are required.' });
      return;
    }

    try {
      const profile = await fetchEarthScienceProfile(lat, lon);
      res.json(profile);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Earth Science API error: ${msg}` });
    }
  });

  app.get('/api/nasa/soil-heatmap', async (req: Request, res: Response) => {
    const lat = parseCoord(req.query.lat, -88, 88);
    const lon = parseCoord(req.query.lon, -180, 180);
    const rawParam = typeof req.query.param === 'string' ? req.query.param.trim().toUpperCase() : 'GWETTOP';
    const param: SoilMoistureParam = rawParam === 'GWETROOT' ? 'GWETROOT' : 'GWETTOP';

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Valid latitude and longitude are required.' });
      return;
    }

    try {
      const heatmap = await fetchNasaSoilHeatmap(lat, lon, param);
      res.json(heatmap);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(resolveApiErrorStatus(err)).json({
        detail: `NASA POWER Soil Heatmap error: ${msg}`,
      });
    }
  });

  app.get('/api/catalog/stats', async (_req: Request, res: Response) => {
    try {
      const stats = await getCatalogStats();
      res.json(stats);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Catalog stats error: ${msg}` });
    }
  });

  app.get('/api/catalog/indices', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
      const domain = typeof req.query.domain === 'string' ? req.query.domain.slice(0, 40) : 'all';
      const limit = parseBoundedInt(req.query.limit, 30, 1, 100);
      const offset = parseBoundedInt(req.query.offset, 0, 0, 10000);
      const result = await querySpectralIndices(q, domain, limit, offset);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Spectral indices error: ${msg}` });
    }
  });

  app.get('/api/catalog/datasets', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
      const limit = parseBoundedInt(req.query.limit, 24, 1, 100);
      const offset = parseBoundedInt(req.query.offset, 0, 0, 100000);
      const result = await queryGeeDatasets(q, limit, offset);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `GEE datasets error: ${msg}` });
    }
  });

  app.get('/api/spectral/tile', async (req: Request, res: Response) => {
    const lat = parseCoord(req.query.lat, -90, 90);
    const lon = parseCoord(req.query.lon, -180, 180);
    const index =
      typeof req.query.index === 'string' && req.query.index.trim()
        ? req.query.index.trim().slice(0, 40)
        : 'NDWI';

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Invalid latitude or longitude.' });
      return;
    }

    try {
      const tile = await getLiveSpectralTile(lat, lon, index);
      res.json(tile);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode === 404 ? 404 : 500;
      const msg = err instanceof Error ? err.message : String(err);
      res.status(status).json({
        detail: status === 404 ? msg : `Planetary Computer tile error: ${msg}`,
      });
    }
  });

  app.post('/api/gee/execute', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const script = typeof body.script === 'string' ? body.script.trim().slice(0, 12000) : '';
    const lat = parseCoord(body.latitude ?? 31.63, -90, 90);
    const lon = parseCoord(body.longitude ?? -7.99, -180, 180);

    if (!script) {
      res.status(400).json({ detail: 'Le script GEE à exécuter est vide.' });
      return;
    }
    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Coordonnées latitude/longitude invalides.' });
      return;
    }

    try {
      const result = await executeGeeScript({ script, lat, lon });
      res.json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode === 404 ? 404 : resolveApiErrorStatus(err);
      const msg = err instanceof Error ? err.message : String(err);
      res.status(status).json({ detail: `Erreur d'exécution GEE : ${msg}` });
    }
  });

  app.get('/api/geocode', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (q.length < 2) {
      res.status(400).json({ detail: 'Query must be at least 2 characters.' });
      return;
    }

    try {
      const results = await geocodeCache.getOrCompute(q.toLowerCase(), async () => {
        const params = new URLSearchParams({
          q,
          format: 'json',
          limit: '5',
          'accept-language': 'fr,en',
        });
        const resp = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
          headers: { 'User-Agent': 'AQUA-PULSE-HackOut2027/2.0' },
          signal: AbortSignal.timeout(10000),
        });
        if (!resp.ok) {
          throw new Error(`Nominatim HTTP ${resp.status}`);
        }
        const items = (await resp.json()) as { display_name?: string; lat: string; lon: string }[];
        return items.map((item) => ({
          name: item.display_name ?? '',
          latitude: Number(item.lat),
          longitude: Number(item.lon),
        }));
      });
      res.json({ query: q, results });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Geocoding error: ${msg}` });
    }
  });

  app.post('/api/analyze', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const lat = parseCoord(body.latitude, -90, 90);
    const lon = parseCoord(body.longitude, -180, 180);

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Valid latitude and longitude are required.' });
      return;
    }

    const placeName =
      typeof body.place_name === 'string' && body.place_name.trim()
        ? body.place_name.trim().slice(0, 120)
        : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const radiusM = parseBoundedInt(body.radius_m, 2000, 500, 20000);
    const spectralIndex =
      typeof body.spectral_index === 'string' && body.spectral_index.trim()
        ? body.spectral_index.trim().slice(0, 32)
        : 'NDWI';
    const rawThreshold = Number(body.threshold);
    const threshold = Number.isFinite(rawThreshold)
      ? Math.max(-1, Math.min(1, rawThreshold))
      : 0.05;
    const skipGemma = Boolean(body.skip_gemma);

    // Fetch NASA POWER and WeatherNext in parallel to halve latency
    let nasa;
    let weather;
    try {
      [nasa, weather] = await Promise.all([
        fetchNasaPowerAgro(lat, lon, 30),
        fetchWeatherNextForecast(lat, lon, 7),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Satellite/Weather API error: ${msg}` });
      return;
    }

    const alphaearth = analyzeAlphaEarthGee(lat, lon, 2023, 2024, radiusM);
    const risk = computeHydricRisk(nasa, weather, alphaearth);

    const briefKey = `${lat.toFixed(2)},${lon.toFixed(2)},${placeName}`;
    const cachedBrief = gemmaBriefCache.get(briefKey);

    const gemma =
      cachedBrief ??
      (skipGemma
        ? buildFastDeterministicBrief({ placeName, nasa, weather, risk })
        : await gemmaBriefCache.getOrCompute(briefKey, () =>
            generateGemmaBrief({
              placeName,
              lat,
              lon,
              nasa,
              weather,
              alphaearth,
              risk,
            })
          ));

    res.json({
      location: {
        name: placeName,
        latitude: lat,
        longitude: lon,
        radius_m: radiusM,
        spectral_index: spectralIndex,
        threshold,
      },
      risk,
      nasa_power: nasa,
      weathernext: weather,
      alphaearth_gee: alphaearth,
      gemma_advisor: gemma,
    });
  });

  app.post('/api/brief', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const lat = parseCoord(body.latitude, -90, 90);
    const lon = parseCoord(body.longitude, -180, 180);

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Valid latitude and longitude are required.' });
      return;
    }

    const placeName =
      typeof body.place_name === 'string' && body.place_name.trim()
        ? body.place_name.trim().slice(0, 120)
        : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const radiusM = parseBoundedInt(body.radius_m, 2000, 500, 20000);
    const forceRefresh = Boolean(body.force_refresh);

    try {
      const [nasa, weather] = await Promise.all([
        fetchNasaPowerAgro(lat, lon, 30),
        fetchWeatherNextForecast(lat, lon, 7),
      ]);
      const alphaearth = analyzeAlphaEarthGee(lat, lon, 2023, 2024, radiusM);
      const risk = computeHydricRisk(nasa, weather, alphaearth);

      const briefKey = `${lat.toFixed(2)},${lon.toFixed(2)},${placeName}`;
      const gemma = forceRefresh
        ? await generateGemmaBrief({ placeName, lat, lon, nasa, weather, alphaearth, risk })
        : await gemmaBriefCache.getOrCompute(briefKey, () =>
            generateGemmaBrief({ placeName, lat, lon, nasa, weather, alphaearth, risk })
          );

      if (forceRefresh) {
        gemmaBriefCache.set(briefKey, gemma);
      }

      res.json(gemma);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(resolveApiErrorStatus(err)).json({ detail: `Gemma brief error: ${msg}` });
    }
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) {
      res.status(400).json({ detail: 'Message requis.' });
      return;
    }

    const mode = normalizeAssistantMode(body.mode);
    const history = sanitizeChatHistory(body.history);
    const rawCtx = body.locationContext as Record<string, unknown> | undefined;
    let locationContext: AssistantLocationContext | undefined;

    if (rawCtx && typeof rawCtx === 'object') {
      const lat = parseCoord(rawCtx.latitude, -90, 90);
      const lon = parseCoord(rawCtx.longitude, -180, 180);
      locationContext = {
        placeName: typeof rawCtx.placeName === 'string' ? rawCtx.placeName.slice(0, 120) : undefined,
        latitude: lat ?? undefined,
        longitude: lon ?? undefined,
        riskScore: typeof rawCtx.riskScore === 'number' ? rawCtx.riskScore : undefined,
        riskLevel: typeof rawCtx.riskLevel === 'string' ? rawCtx.riskLevel.slice(0, 32) : undefined,
        riskLabel: typeof rawCtx.riskLabel === 'string' ? rawCtx.riskLabel.slice(0, 120) : undefined,
        soilWetnessRootPct:
          typeof rawCtx.soilWetnessRootPct === 'number' ? rawCtx.soilWetnessRootPct : null,
        precip30dMm: typeof rawCtx.precip30dMm === 'number' ? rawCtx.precip30dMm : null,
        waterBalance7dMm:
          typeof rawCtx.waterBalance7dMm === 'number' ? rawCtx.waterBalance7dMm : null,
        spectralIndex:
          typeof rawCtx.spectralIndex === 'string' ? rawCtx.spectralIndex.slice(0, 32) : undefined,
        soilPh: typeof rawCtx.soilPh === 'number' ? rawCtx.soilPh : null,
        soilTexture:
          typeof rawCtx.soilTexture === 'string' ? rawCtx.soilTexture.slice(0, 64) : undefined,
        soilClayPct: typeof rawCtx.soilClayPct === 'number' ? rawCtx.soilClayPct : null,
        soilSandPct: typeof rawCtx.soilSandPct === 'number' ? rawCtx.soilSandPct : null,
        seismicCount: typeof rawCtx.seismicCount === 'number' ? rawCtx.seismicCount : null,
        maxQuakeMag: typeof rawCtx.maxQuakeMag === 'number' ? rawCtx.maxQuakeMag : null,
        biodiversityOccurrences:
          typeof rawCtx.biodiversityOccurrences === 'number'
            ? rawCtx.biodiversityOccurrences
            : null,
        topSpecies: Array.isArray(rawCtx.topSpecies)
          ? rawCtx.topSpecies
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              .slice(0, 5)
          : undefined,
      };
    }

    try {
      const result = await runAssistantChat({
        message,
        history,
        mode,
        locationContext,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(resolveApiErrorStatus(err)).json({ detail: msg });
    }
  });

  // Guarantee JSON-only responses for all /api/* paths (never leak HTML <!doctype> from SPA fallback)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ detail: 'Route API introuvable.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Erreur interne du serveur API.';
      res.status(500).json({ detail: msg });
      return;
    }
    next(err);
  });

  // Frontend serving: Vite middleware in dev, static build in production
  const frontendDist = path.resolve(__dirname, 'frontend/dist');
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, 'vite.config.ts'),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  return app;
}

const app = await createApp();
const server = http.createServer(app);
attachLiveVoiceBridge(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`AQUA-PULSE server listening on http://0.0.0.0:${PORT}`);
  // Pre-warm open-source geospatial catalogs silently in the background
  warmCatalogCache();
});

import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import type { Request, Response } from 'express';
import cors from 'cors';
import sharp from 'sharp';

import {
  normalizeAssistantMode,
  runAssistantChat,
  sanitizeChatHistory,
} from './server/services/aiAssistant.ts';
import type { AssistantLocationContext } from './server/services/aiAssistant.ts';
import { attachLiveVoiceBridge } from './server/services/liveVoiceBridge.ts';
import { analyzeAlphaEarthGee } from './server/services/alphaEarthGee.ts';
import { getAppleMapsToken } from './server/services/appleMapsToken.ts';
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
import {
  getLiveSpectralTile,
  getModisNdviGlobalMidUrl,
  validatePcTileProxyUrl,
  warmPlanetaryMosaics,
} from './server/services/planetaryTiles.ts';
import {
  getDirectPyramidChildren,
  parsePcMosaicTileUrl,
  shouldCompositePyramidTile,
} from './server/services/tilePyramid.ts';
import { fetchWeatherNextForecast } from './server/services/weatherNext.ts';
import { fetchEarthScienceProfile } from './server/services/earthScience.ts';
import { executeGeeScript } from './server/services/geeExecutor.ts';
import {
  buildAutoDatasetGeeScript,
  executeRealGeeCloudScript,
  getGeeCloudServerStatus,
  validateGcpProjectId,
  verifyGeeCloudConnection,
} from './server/services/geeCloudEngine.ts';
import {
  computeZonalStatistics,
  evaluateWatchZonesBatch,
  fetchMultiDateSpectralSeries,
  type WatchMetric,
  type WatchOperator,
  type WatchSeverity,
  type WatchZoneEvaluationInput,
} from './server/services/stacAnalytics.ts';
import {
  calculateExactMassAndAdducts,
  runCheminformaticsWorkflow,
  searchChemicalsCombined,
  searchSpectralLibrary,
} from './server/services/cheminformatics.ts';
import type { CheminformaticsWorkflowType } from './server/services/cheminformatics.ts';
import { searchScientificLiterature } from './server/services/literatureSearch.ts';
import type { LiteratureSource } from './server/services/literatureSearch.ts';
import {
  analyzeUploadedDocument,
  evaluateDecisionWithGemini,
  semanticMatchWithEmbeddings,
} from './server/services/geminiIntelligence.ts';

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

  // Lightweight gzip compression for JSON API payloads (shrinks catalog & telemetry responses ~80% on weak connections)
  app.use('/api', (req: Request, res: Response, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (!accept.includes('gzip') || req.path.startsWith('/tiles/')) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const payload = Buffer.from(JSON.stringify(body), 'utf8');
      if (payload.byteLength < 1024) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.send(payload);
      }
      zlib.gzip(payload, { level: 6 }, (err, compressed) => {
        if (err || res.headersSent) {
          if (!res.headersSent) {
            origJson(body);
          }
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.byteLength));
        res.end(compressed);
      });
      return res;
    }) as typeof res.json;
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'AQUA-PULSE Planetary Hydric Engine v2',
      sources: [
        'Copernicus Data Space Ecosystem (ESA Sentinel-1 Radar & Sentinel-2 Optical)',
        'Microsoft Planetary Computer STAC (Sentinel-2 L2A Live Spectral Tiles)',
        'NASA POWER Agroclimatology',
        'NASA GIBS Global Satellite Tiles (SMAP L4, MODIS Aqua NDVI Mensuel, MODIS LST 8-Day)',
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
      res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600');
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
      const limit = parseBoundedInt(req.query.limit, 30, 1, 500);
      const offset = parseBoundedInt(req.query.offset, 0, 0, 10000);
      const computableOnly = req.query.computable === 'true' || req.query.computable === '1';
      const result = await querySpectralIndices(q, domain, limit, offset, computableOnly);
      res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600');
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Spectral indices error: ${msg}` });
    }
  });

  app.get('/api/catalog/datasets', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
      const category = typeof req.query.category === 'string' ? req.query.category.slice(0, 40) : 'all';
      const limit = parseBoundedInt(req.query.limit, 24, 1, 200);
      const offset = parseBoundedInt(req.query.offset, 0, 0, 100000);
      const result = await queryGeeDatasets(q, limit, offset, category);
      res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600');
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
    const scope: 'map' | 'zone' = req.query.scope === 'zone' ? 'zone' : 'map';

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Invalid latitude or longitude.' });
      return;
    }

    try {
      const tile = await getLiveSpectralTile(lat, lon, index, scope);
      res.json(tile);
    } catch (err) {
      const errCode = (err as { statusCode?: number }).statusCode;
      const status = errCode === 400 || errCode === 404 || errCode === 422 ? errCode : 500;
      const msg = err instanceof Error ? err.message : String(err);
      res.status(status).json({
        detail: status === 500 ? `Planetary Computer tile error: ${msg}` : msg,
      });
    }
  });

  app.get('/api/spectral/timeseries', async (req: Request, res: Response) => {
    const lat = parseCoord(req.query.lat, -90, 90);
    const lon = parseCoord(req.query.lon, -180, 180);
    const index =
      typeof req.query.index === 'string' && req.query.index.trim()
        ? req.query.index.trim().slice(0, 40)
        : 'NDWI';
    const months = parseBoundedInt(req.query.months, 12, 3, 24);
    const maxCloudPct = parseBoundedInt(req.query.max_cloud, 35, 5, 80);

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Latitude et longitude valides requises.' });
      return;
    }

    try {
      const series = await fetchMultiDateSpectralSeries({
        lat,
        lon,
        index,
        months,
        maxCloudPct,
      });
      res.json(series);
    } catch (err) {
      const errCode = (err as { statusCode?: number }).statusCode;
      const status = errCode === 400 || errCode === 404 || errCode === 422 ? errCode : 500;
      const msg = err instanceof Error ? err.message : String(err);
      res.status(status).json({
        detail: status === 500 ? `Série temporelle STAC indisponible : ${msg}` : msg,
      });
    }
  });

  app.post('/api/spectral/zonal-stats', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const index =
      typeof body.index === 'string' && body.index.trim()
        ? body.index.trim().slice(0, 40)
        : 'NDWI';

    if (!body.polygon) {
      res.status(400).json({ detail: 'Un polygone GeoJSON AOI est requis.' });
      return;
    }

    try {
      const stats = await computeZonalStatistics({
        polygon: body.polygon,
        index,
      });
      res.json(stats);
    } catch (err) {
      const errCode = (err as { statusCode?: number }).statusCode;
      const status = errCode === 400 || errCode === 404 || errCode === 422 ? errCode : 500;
      const msg = err instanceof Error ? err.message : String(err);
      res.status(status).json({
        detail: status === 500 ? `Statistiques zonales indisponibles : ${msg}` : msg,
      });
    }
  });

  const VALID_WATCH_METRICS = new Set<WatchMetric>([
    'spectral_index',
    'spectral_zscore',
    'hydric_risk',
    'temp_max_c',
    'precip_7d_mm',
    'soil_wetness',
  ]);
  const VALID_WATCH_OPS = new Set<WatchOperator>(['lt', 'lte', 'gt', 'gte']);
  const VALID_WATCH_SEV = new Set<WatchSeverity>(['info', 'warning', 'critical']);

  app.post('/api/monitoring/evaluate', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const rawZones = Array.isArray(body.zones) ? body.zones : [];
    if (rawZones.length === 0) {
      res.status(400).json({ detail: 'Au moins une zone surveillée est requise.' });
      return;
    }

    const sanitized: WatchZoneEvaluationInput[] = [];
    for (const item of rawZones.slice(0, 12)) {
      if (!item || typeof item !== 'object') continue;
      const z = item as Record<string, unknown>;
      const lat = parseCoord(z.latitude, -90, 90);
      const lon = parseCoord(z.longitude, -180, 180);
      const threshold = Number(z.threshold);
      const metric = String(z.metric || '') as WatchMetric;
      const operator = String(z.operator || '') as WatchOperator;
      const severity = (VALID_WATCH_SEV.has(String(z.severity) as WatchSeverity)
        ? String(z.severity)
        : 'warning') as WatchSeverity;

      if (
        lat === null ||
        lon === null ||
        !Number.isFinite(threshold) ||
        !VALID_WATCH_METRICS.has(metric) ||
        !VALID_WATCH_OPS.has(operator)
      ) {
        continue;
      }

      sanitized.push({
        id: String(z.id || `zone_${sanitized.length}`).slice(0, 128),
        name: String(z.name || 'Zone').slice(0, 120),
        latitude: lat,
        longitude: lon,
        metric,
        spectralIndex:
          typeof z.spectralIndex === 'string' && z.spectralIndex.trim()
            ? z.spectralIndex.trim().slice(0, 32)
            : undefined,
        operator,
        threshold,
        severity,
      });
    }

    if (sanitized.length === 0) {
      res.status(400).json({ detail: 'Aucune règle de surveillance valide fournie.' });
      return;
    }

    try {
      const results = await evaluateWatchZonesBatch(sanitized);
      res.json({ evaluated_at: new Date().toISOString(), results });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Évaluation surveillance impossible : ${msg}` });
    }
  });

  // 1x1 transparent PNG returned when an upstream Planetary Computer tile has no land/scene coverage (e.g. open ocean)
  const TRANSPARENT_PNG_1X1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );
  const EMPTY_TILE_ENTRY = {
    body: TRANSPARENT_PNG_1X1,
    contentType: 'image/png',
    isEmpty: true,
    isTimeout: false,
  } as const;
  const ALLOWED_TILE_MIME_PREFIXES = ['image/webp', 'image/png', 'image/jpeg'];
  const TRANSIENT_TILE_STATUSES = new Set([429, 502, 503, 504]);
  type CachedTileEntry = {
    body: Buffer;
    contentType: string;
    isEmpty: boolean;
    isTimeout?: boolean;
  };
  const pcTileCache = new TtlCache<CachedTileEntry>(60 * 60 * 1000, 2000);
  const pcEmptyTileCache = new TtlCache<CachedTileEntry>(5 * 60 * 1000, 1500);
  const pcTimeoutTileCache = new TtlCache<CachedTileEntry>(15 * 1000, 500);
  const pcTileInflight = new Map<string, Promise<CachedTileEntry>>();

  // Bounded semaphore so multi-tile pyramid compositing never floods Planetary Computer or triggers 429s
  const MAX_UPSTREAM_PC_CONCURRENCY = 16;
  let activeUpstreamPcCount = 0;
  const upstreamPcQueue: Array<() => void> = [];

  async function withUpstreamPcSlot<T>(task: () => Promise<T>): Promise<T> {
    if (activeUpstreamPcCount >= MAX_UPSTREAM_PC_CONCURRENCY) {
      await new Promise<void>((resolve) => upstreamPcQueue.push(resolve));
    }
    activeUpstreamPcCount += 1;
    try {
      return await task();
    } finally {
      activeUpstreamPcCount -= 1;
      const next = upstreamPcQueue.shift();
      if (next) next();
    }
  }

  async function fetchPcTileWithRetry(safeUrl: string): Promise<CachedTileEntry> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const upstream = await withUpstreamPcSlot(() =>
          fetch(safeUrl, {
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
            headers: { Accept: 'image/webp,image/png,image/*;q=0.8' },
          })
        );
        if (TRANSIENT_TILE_STATUSES.has(upstream.status) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        if (!upstream.ok || upstream.status === 204) {
          return { ...EMPTY_TILE_ENTRY };
        }
        const ct = (upstream.headers.get('content-type') || '').toLowerCase();
        if (!ALLOWED_TILE_MIME_PREFIXES.some((prefix) => ct.startsWith(prefix))) {
          return { ...EMPTY_TILE_ENTRY };
        }
        const arrayBuf = await upstream.arrayBuffer();
        if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 2 * 1024 * 1024) {
          return { ...EMPTY_TILE_ENTRY };
        }
        return {
          body: Buffer.from(arrayBuf),
          contentType: ct.split(';')[0],
          isEmpty: false,
        };
      } catch {
        // Do not retry timed-out ocean tiles twice (avoids 20s stalls blocking browser sockets)
        return { ...EMPTY_TILE_ENTRY, isTimeout: true };
      }
    }
    return { ...EMPTY_TILE_ENTRY, isTimeout: true };
  }

  async function resolvePcTile(safeUrl: string): Promise<{ entry: CachedTileEntry; cacheHit: boolean }> {
    const cached = pcTileCache.get(safeUrl);
    if (cached) return { entry: cached, cacheHit: true };
    const cachedEmpty = pcEmptyTileCache.get(safeUrl) ?? pcTimeoutTileCache.get(safeUrl);
    if (cachedEmpty) return { entry: cachedEmpty, cacheHit: true };

    let inflight = pcTileInflight.get(safeUrl);
    if (!inflight) {
      const parsed = parsePcMosaicTileUrl(safeUrl);
      const computePromise = (async (): Promise<CachedTileEntry> => {
        if (parsed && shouldCompositePyramidTile(parsed)) {
          const children = getDirectPyramidChildren(parsed);
          if (children.length === 0) {
            return { ...EMPTY_TILE_ENTRY };
          }
          let hadChildTimeout = false;
          const resolvedChildren = await Promise.all(
            children.map(async (child) => {
              const validChildUrl = validatePcTileProxyUrl(child.url);
              if (!validChildUrl) return null;
              const { entry } = await resolvePcTile(validChildUrl);
              if (entry.isTimeout) hadChildTimeout = true;
              if (entry.isEmpty) return null;
              return { child, entry };
            })
          );
          const validParts = resolvedChildren.filter(
            (part): part is { child: (typeof children)[number]; entry: CachedTileEntry } =>
              part !== null
          );
          if (validParts.length === 0) {
            return { ...EMPTY_TILE_ENTRY, isTimeout: hadChildTimeout };
          }
          try {
            const compositeInputs = await Promise.all(
              validParts.map(async ({ child, entry }) => {
                const resized = await sharp(entry.body)
                  .resize(128, 128, { fit: 'fill', kernel: 'lanczos2' })
                  .ensureAlpha()
                  .png()
                  .toBuffer();
                return {
                  input: resized,
                  left: child.dx * 128,
                  top: child.dy * 128,
                };
              })
            );
            const stitched = await sharp({
              create: {
                width: 256,
                height: 256,
                channels: 4,
                background: { r: 0, g: 0, b: 0, alpha: 0 },
              },
            })
              .composite(compositeInputs)
              .webp({ quality: 82 })
              .toBuffer();
            return {
              body: stitched,
              contentType: 'image/webp',
              isEmpty: false,
              isTimeout: hadChildTimeout,
            };
          } catch {
            return { ...EMPTY_TILE_ENTRY, isTimeout: true };
          }
        }
        return fetchPcTileWithRetry(safeUrl);
      })();

      inflight = computePromise
        .then((entry) => {
          if (!entry.isEmpty && !entry.isTimeout) {
            pcTileCache.set(safeUrl, entry);
          } else if (entry.isTimeout) {
            pcTimeoutTileCache.set(safeUrl, entry);
          } else {
            pcEmptyTileCache.set(safeUrl, entry);
          }
          return entry;
        })
        .finally(() => {
          pcTileInflight.delete(safeUrl);
        });
      pcTileInflight.set(safeUrl, inflight);
    }

    const entry = await inflight;
    return { entry, cacheHit: false };
  }

  app.get('/api/tiles/pc', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const safeUrl = validatePcTileProxyUrl(rawUrl);
    if (!safeUrl) {
      res.status(400).json({ detail: 'URL de tuile non autorisée.' });
      return;
    }

    const sendEntry = (entry: CachedTileEntry, cacheHeader: 'HIT' | 'MISS') => {
      res.setHeader('Content-Type', entry.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Tile-Cache', cacheHeader);
      res.setHeader(
        'Cache-Control',
        entry.isEmpty
          ? 'public, max-age=120'
          : 'public, max-age=86400, stale-while-revalidate=604800'
      );
      res.status(200).send(entry.body);
    };

    try {
      const { entry, cacheHit } = await resolvePcTile(safeUrl);
      sendEntry(entry, cacheHit ? 'HIT' : 'MISS');
    } catch {
      sendEntry({ ...EMPTY_TILE_ENTRY }, 'MISS');
    }
  });

  app.get('/api/maps/apple-token', async (req: Request, res: Response) => {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await getAppleMapsToken(force);
    res.setHeader(
      'Cache-Control',
      payload.active ? 'public, max-age=300, stale-while-revalidate=300' : 'no-store'
    );
    res.json(payload);
  });

  app.get('/api/gee/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getGeeCloudServerStatus());
  });

  app.post('/api/gee/verify', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawProject =
      typeof body.projectId === 'string'
        ? body.projectId
        : typeof req.headers['x-gee-project'] === 'string'
        ? req.headers['x-gee-project']
        : '';
    const projectId = validateGcpProjectId(rawProject);

    const serverStatus = getGeeCloudServerStatus();
    if (!bearerToken && !serverStatus.serverConfigured) {
      res.status(401).json({
        detail:
          'Connectez votre compte Google avec autorisation Earth Engine (ou configurez GEE_SERVICE_ACCOUNT_JSON côté serveur).',
      });
      return;
    }
    if (rawProject && !projectId) {
      res.status(400).json({
        detail:
          'Identifiant de projet GCP invalide (6 à 30 caractères minuscules, chiffres ou tirets, ex. ee-mon-projet).',
      });
      return;
    }

    try {
      const verified = await verifyGeeCloudConnection({
        bearerToken,
        projectId: projectId ?? serverStatus.defaultProjectId,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(verified);
    } catch (err) {
      const errCode = (err as { statusCode?: number }).statusCode;
      const status =
        errCode === 400 || errCode === 401 || errCode === 403 || errCode === 504
          ? errCode
          : resolveApiErrorStatus(err);
      const msg = err instanceof Error ? err.message : String(err);
      res.status(status).json({ detail: msg });
    }
  });

  app.post('/api/gee/execute', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawScript = typeof body.script === 'string' ? body.script.trim().slice(0, 24_000) : '';
    const datasetId = typeof body.datasetId === 'string' ? body.datasetId.trim().slice(0, 220) : '';
    const datasetType = typeof body.datasetType === 'string' ? body.datasetType.trim().slice(0, 40) : '';
    const datasetTitle = typeof body.datasetTitle === 'string' ? body.datasetTitle.trim().slice(0, 140) : '';
    const rawProject =
      typeof body.projectId === 'string'
        ? body.projectId
        : typeof req.headers['x-gee-project'] === 'string'
        ? req.headers['x-gee-project']
        : '';
    const projectId = validateGcpProjectId(rawProject);
    const lat = parseCoord(body.latitude ?? 31.63, -90, 90);
    const lon = parseCoord(body.longitude ?? -7.99, -180, 180);

    if (lat === null || lon === null) {
      res.status(400).json({ detail: 'Coordonnées latitude/longitude invalides.' });
      return;
    }

    const serverStatus = getGeeCloudServerStatus();
    const useGeeCloud = Boolean(bearerToken || serverStatus.serverConfigured);

    const script =
      rawScript ||
      (datasetId
        ? buildAutoDatasetGeeScript({
            datasetId,
            datasetType,
            title: datasetTitle || datasetId,
            lat,
            lon,
          })
        : '');

    if (!script) {
      res.status(400).json({ detail: 'Le script GEE à exécuter est vide.' });
      return;
    }

    try {
      if (useGeeCloud) {
        const result = await executeRealGeeCloudScript({
          script,
          lat,
          lon,
          bearerToken,
          projectId: projectId ?? serverStatus.defaultProjectId,
          datasetId: datasetId || undefined,
        });
        res.setHeader('Cache-Control', 'no-store');
        res.json(result);
        return;
      }

      const fallbackResult = await executeGeeScript({ script, lat, lon });
      res.json({
        ...fallbackResult,
        engine_mode: 'open_cloud_fallback',
      });
    } catch (err) {
      const errCode = (err as { statusCode?: number }).statusCode;
      const status =
        errCode === 400 || errCode === 401 || errCode === 403 || errCode === 404 || errCode === 422 || errCode === 504
          ? errCode
          : resolveApiErrorStatus(err);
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

    // Fetch NASA POWER, WeatherNext, and 250m MODIS NDVI mosaic URL in parallel
    let nasa;
    let weather;
    let ndviMidUrl: string | null = null;
    try {
      [nasa, weather, ndviMidUrl] = await Promise.all([
        fetchNasaPowerAgro(lat, lon, 30),
        fetchWeatherNextForecast(lat, lon, 7),
        getModisNdviGlobalMidUrl(1200).catch(() => null),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: `Satellite/Weather API error: ${msg}` });
      return;
    }

    const alphaearth = {
      ...analyzeAlphaEarthGee(lat, lon, 2023, 2024, radiusM),
      ndvi_mid_tile_url: ndviMidUrl,
    };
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

  // --- Scientific Intelligence, Decisions, Embeddings & Documents ---

  app.post('/api/decisions/evaluate', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const inputText = typeof body.inputText === 'string' ? body.inputText.trim() : '';
    if (!inputText) {
      res.status(400).json({ detail: 'Le texte à évaluer est requis.' });
      return;
    }
    const rawPreset = body.preset;
    const preset =
      rawPreset === 'scientific_relevance' || rawPreset === 'custom'
        ? rawPreset
        : 'hydric_triage';

    try {
      const result = await evaluateDecisionWithGemini({
        preset,
        inputText,
        customQuestion: typeof body.customQuestion === 'string' ? body.customQuestion : undefined,
        customType:
          body.customType === 'choice' || body.customType === 'score' || body.customType === 'noul'
            ? body.customType
            : undefined,
        choiceOptions:
          body.choiceOptions && typeof body.choiceOptions === 'object'
            ? (body.choiceOptions as Record<string, string>)
            : undefined,
        scoreRubric: Array.isArray(body.scoreRubric)
          ? body.scoreRubric.filter((s): s is string => typeof s === 'string')
          : undefined,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(resolveApiErrorStatus(err)).json({ detail: msg });
    }
  });

  app.post('/api/embeddings/match', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    const rawCandidates = Array.isArray(body.candidates) ? body.candidates : [];
    const candidates = rawCandidates
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .map((c, idx) => ({
        id: typeof c.id === 'string' ? c.id : `cand_${idx}`,
        title: typeof c.title === 'string' ? c.title.slice(0, 200) : `Élément ${idx + 1}`,
        text: typeof c.text === 'string' ? c.text.slice(0, 2000) : '',
        meta: typeof c.meta === 'string' ? c.meta.slice(0, 120) : undefined,
      }));

    if (!query || candidates.length === 0) {
      res.status(400).json({ detail: 'Requête et candidats textuels requis pour le matching sémantique.' });
      return;
    }

    try {
      const result = await semanticMatchWithEmbeddings({ query, candidates });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(resolveApiErrorStatus(err)).json({ detail: msg });
    }
  });

  app.post(
    '/api/docs/analyze',
    express.json({ limit: '25mb' }),
    async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const filename = typeof body.filename === 'string' ? body.filename.slice(0, 180) : 'document';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.slice(0, 140) : undefined;
      const base64Data = typeof body.base64Data === 'string' ? body.base64Data : '';
      const question = typeof body.question === 'string' ? body.question.slice(0, 1000) : undefined;

      if (!base64Data) {
        res.status(400).json({ detail: 'Contenu du document manquant.' });
        return;
      }

      try {
        const result = await analyzeUploadedDocument({
          filename,
          mimeType,
          base64Data,
          question,
          extractMolecules: Boolean(body.extractMolecules),
        });
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(resolveApiErrorStatus(err)).json({ detail: msg });
      }
    }
  );

  // --- Literature, Clinical Trials & GitHub ---

  app.get('/api/literature/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.status(400).json({ detail: 'Requête scientifique requise (min 2 caractères).' });
      return;
    }
    const rawSource = typeof req.query.source === 'string' ? req.query.source.trim().toLowerCase() : 'all';
    const validSources: ReadonlySet<string> = new Set([
      'all',
      'openalex',
      'arxiv',
      'europepmc',
      'biorxiv',
      'trials',
      'github',
    ]);
    const source = (validSources.has(rawSource) ? rawSource : 'all') as LiteratureSource | 'all';
    const limit = parseBoundedInt(req.query.limit, 6, 3, 12);

    try {
      const data = await searchScientificLiterature({ query: q, source, limit });
      res.json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: msg });
    }
  });

  // --- Cheminformatics, Adduct Mass & MassBank/GNPS Spectral Search ---

  app.get('/api/chem/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (q.length < 2) {
      res.status(400).json({ detail: 'Nom de molécule, ID ChEMBL ou SMILES requis.' });
      return;
    }
    try {
      const items = await searchChemicalsCombined(q);
      res.json({ query: q, items });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: msg });
    }
  });

  app.post('/api/chem/adducts', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const formula = typeof body.formula === 'string' ? body.formula.trim().slice(0, 120) : undefined;
    const exactMass =
      typeof body.exactMass === 'number' && Number.isFinite(body.exactMass)
        ? body.exactMass
        : typeof body.exactMass === 'string' && body.exactMass.trim()
        ? Number(body.exactMass)
        : undefined;
    const searchLibrary = Boolean(body.searchLibrary);
    const toleranceDa =
      typeof body.toleranceDa === 'number' && Number.isFinite(body.toleranceDa)
        ? body.toleranceDa
        : 0.05;

    try {
      const summary = calculateExactMassAndAdducts({ formula, exactMass });
      let spectralMatches: Awaited<ReturnType<typeof searchSpectralLibrary>> = [];
      let libraryWarning: string | undefined;
      if (searchLibrary) {
        try {
          spectralMatches = await searchSpectralLibrary({
            exactMass: summary.exactMassDa,
            toleranceDa,
          });
        } catch (err) {
          libraryWarning = err instanceof Error ? err.message : 'Recherche spectrale indisponible.';
        }
      }
      res.json({ ...summary, spectralMatches, libraryWarning });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ detail: msg });
    }
  });

  app.post('/api/chem/spectral-search', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 120) : undefined;
    const exactMass =
      typeof body.exactMass === 'number' && Number.isFinite(body.exactMass)
        ? body.exactMass
        : typeof body.exactMass === 'string' && body.exactMass.trim()
        ? Number(body.exactMass)
        : undefined;
    const toleranceDa =
      typeof body.toleranceDa === 'number' && Number.isFinite(body.toleranceDa)
        ? body.toleranceDa
        : 0.05;

    if (!query && !exactMass) {
      res.status(400).json({ detail: 'Indiquez une masse exacte (Da) ou un nom de composé.' });
      return;
    }

    try {
      const matches = await searchSpectralLibrary({ query, exactMass, toleranceDa });
      res.json({ query, exactMass, toleranceDa, matches });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ detail: msg });
    }
  });

  app.post('/api/chem/workflow', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const validWorkflows: ReadonlySet<string> = new Set([
      'cofolding',
      'core',
      'doc2mol',
      'ml',
      'physics',
      'reactions',
      'magma',
    ]);
    const workflow = (
      typeof body.workflow === 'string' && validWorkflows.has(body.workflow)
        ? body.workflow
        : 'core'
    ) as CheminformaticsWorkflowType;
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 400) : '';
    if (!query) {
      res.status(400).json({ detail: 'Requête ou molécule requise pour cette analyse.' });
      return;
    }

    try {
      const result = await runCheminformaticsWorkflow({
        workflow,
        query,
        smiles: typeof body.smiles === 'string' ? body.smiles.slice(0, 400) : undefined,
        targetProtein:
          typeof body.targetProtein === 'string' ? body.targetProtein.slice(0, 200) : undefined,
        fragments: typeof body.fragments === 'string' ? body.fragments.slice(0, 400) : undefined,
        notes: typeof body.notes === 'string' ? body.notes.slice(0, 800) : undefined,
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
  // Pre-warm open-source geospatial catalogs and Planetary Computer mosaics silently in the background
  warmCatalogCache();
  warmPlanetaryMosaics();
});

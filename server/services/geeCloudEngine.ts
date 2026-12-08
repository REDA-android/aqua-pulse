import { createRequire } from 'node:module';
import vm from 'node:vm';
import type { GeeExecutionResult } from './geeExecutor.ts';
import {
  ALPHAEARTH_ALL_BANDS,
  ALPHAEARTH_DATASET_ID,
  buildAlphaEarthExecutionResult,
  summarizeEmbeddingVector,
  type AlphaEarthLiveResult,
  type NormalizedAlphaEarthParams,
} from './alphaEarthEngine.ts';

const require = createRequire(import.meta.url);
// `@google/earthengine` is a CommonJS module; createRequire guarantees stable loading in Node 22 ESM.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ee: any = require('@google/earthengine');

export interface GeeServiceAccountKey {
  client_email: string;
  private_key: string;
  project_id?: string;
}

export interface GeeCloudStatusInfo {
  serverConfigured: boolean;
  mode: 'service_account' | 'none';
  defaultProjectId: string | null;
}

export interface GeeCloudVerifyResult {
  ok: boolean;
  mode: 'service_account' | 'oauth';
  projectId: string;
  latencyMs: number;
}

export interface GeeCloudLayerInfo {
  name: string;
  tile_url: string;
  shown: boolean;
  opacity: number;
}

export const DEFAULT_GEE_CLOUD_PROJECT = 'openclaw-bot-494215';

const GCP_PROJECT_RE = /^[a-z][a-z0-9-]{4,29}$/;

export function validateGcpProjectId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!GCP_PROJECT_RE.test(trimmed)) return null;
  return trimmed;
}

export function parseServiceAccountEnv(
  rawJson?: string,
  rawB64?: string
): GeeServiceAccountKey | null {
  let text = (rawJson || '').trim();
  if (!text && rawB64) {
    try {
      text = Buffer.from(rawB64.trim(), 'base64').toString('utf8').trim();
    } catch {
      return null;
    }
  }
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key : '';
    const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined;
    if (!clientEmail || !privateKey.includes('BEGIN')) return null;
    return { client_email: clientEmail, private_key: privateKey, project_id: projectId };
  } catch {
    return null;
  }
}

export function getGeeCloudServerStatus(): GeeCloudStatusInfo {
  const sa = parseServiceAccountEnv(
    process.env.GEE_SERVICE_ACCOUNT_JSON,
    process.env.GEE_SERVICE_ACCOUNT_KEY_B64
  );
  const envProject =
    validateGcpProjectId(process.env.GEE_CLOUD_PROJECT) ||
    validateGcpProjectId(process.env.GEE_PROJECT) ||
    validateGcpProjectId(sa?.project_id) ||
    DEFAULT_GEE_CLOUD_PROJECT;

  return {
    serverConfigured: Boolean(sa),
    mode: sa ? 'service_account' : 'none',
    defaultProjectId: envProject,
  };
}

/**
 * Strips comments and string literals before scanning for sandbox escape identifiers.
 */
function stripCommentsAndStrings(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
}

const FORBIDDEN_SCRIPT_TOKENS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bprocess\b/, label: 'process' },
  { pattern: /\brequire\s*\(/, label: 'require()' },
  { pattern: /\bimport\s*\(/, label: 'dynamic import()' },
  { pattern: /\bglobalThis\b|\bglobal\b/, label: 'global scope' },
  { pattern: /\b__proto__\b|\bprototype\b|\bconstructor\b/, label: 'prototype access' },
  { pattern: /\beval\s*\(|\bnew\s+Function\b/, label: 'eval / Function constructor' },
  { pattern: /\bReflect\b|\bProxy\b/, label: 'Reflect / Proxy' },
  { pattern: /\bchild_process\b|\bfs\b\s*\./, label: 'Node built-in access' },
];

export function assertSafeGeeScript(script: string): void {
  if (typeof script !== 'string' || !script.trim()) {
    throw Object.assign(new Error('Le script GEE est vide.'), { statusCode: 400 });
  }
  if (script.length > 24_000) {
    throw Object.assign(new Error('Le script GEE dépasse la limite de 24 000 caractères.'), {
      statusCode: 400,
    });
  }
  const stripped = stripCommentsAndStrings(script);
  for (const rule of FORBIDDEN_SCRIPT_TOKENS) {
    if (rule.pattern.test(stripped)) {
      throw Object.assign(
        new Error(`Instruction non autorisée dans le sandbox GEE (${rule.label}).`),
        { statusCode: 400 }
      );
    }
  }
}

/**
 * Generates an executable native Earth Engine JavaScript snippet for ANY of the 4,396 catalog datasets
 * (Image, ImageCollection, or FeatureCollection), with dynamic visualization scaling.
 */
export function buildAutoDatasetGeeScript(params: {
  datasetId: string;
  datasetType?: string;
  title?: string;
  lat: number;
  lon: number;
}): string {
  const safeId = params.datasetId.replace(/['"\\]/g, '').trim();
  const safeTitle = (params.title || safeId).replace(/['"\\\n\r]/g, ' ').slice(0, 80);
  const typeLower = (params.datasetType || '').toLowerCase();
  const lat = Number.isFinite(params.lat) ? params.lat : 31.63;
  const lon = Number.isFinite(params.lon) ? params.lon : -7.99;

  // Special native support for Google DeepMind AlphaEarth 64D Satellite Embeddings
  if (/SATELLITE_EMBEDDING|ALPHAEARTH/i.test(safeId)) {
    return `// Google Earth Engine Cloud — AlphaEarth Foundations 64D
var point = ee.Geometry.Point([${lon.toFixed(5)}, ${lat.toFixed(5)}]);
var region = point.buffer(15000);
var emb = ee.ImageCollection('${safeId}')
  .filterBounds(point)
  .sort('system:time_start', false)
  .first();
var sample = emb.reduceRegion({
  reducer: ee.Reducer.first(),
  geometry: point,
  scale: 10,
  bestEffort: true
});
print('AlphaEarth 64D · Bandes', emb.bandNames().size());
print('Vecteur local (A00..A03)', ee.Dictionary(sample).select(['A00', 'A01', 'A02', 'A03']));
Map.centerObject(point, 11);
Map.addLayer(emb, {bands: ['A01', 'A16', 'A09'], min: -0.3, max: 0.3}, '${safeTitle}');
`;
  }

  if (typeLower.includes('table') || typeLower.includes('feature')) {
    return `// Google Earth Engine Cloud — FeatureCollection
var point = ee.Geometry.Point([${lon.toFixed(5)}, ${lat.toFixed(5)}]);
var region = point.buffer(120000);
var fc = ee.FeatureCollection('${safeId}').filterBounds(region);
var styled = fc.style({color: '38bdf8', fillColor: '0ea5e955', width: 2});
print('Entités dans la zone (120 km)', fc.size());
Map.centerObject(point, 8);
Map.addLayer(styled, {}, '${safeTitle}');
`;
  }

  if (typeLower === 'image') {
    return `// Google Earth Engine Cloud — ee.Image
var point = ee.Geometry.Point([${lon.toFixed(5)}, ${lat.toFixed(5)}]);
var img = ee.Image('${safeId}');
print('Bandes disponibles', img.bandNames());
Map.centerObject(point, 8);
Map.addLayer(img, {}, '${safeTitle}');
`;
  }

  // Default: ImageCollection (covers ~85% of GEE catalog)
  return `// Google Earth Engine Cloud — ee.ImageCollection
var point = ee.Geometry.Point([${lon.toFixed(5)}, ${lat.toFixed(5)}]);
var col = ee.ImageCollection('${safeId}');
var local = col.filterBounds(point);
var recent = ee.ImageCollection(ee.Algorithms.If(local.size().gt(0), local, col))
  .sort('system:time_start', false)
  .limit(24);
var composite = recent.median();
print('Scènes fusionnées', recent.size());
print('Bandes', composite.bandNames());
Map.centerObject(point, 9);
Map.addLayer(composite, {}, '${safeTitle}');
`;
}

// Single-flight mutex because `@google/earthengine` stores active auth state on the module singleton.
let geeMutexChain: Promise<void> = Promise.resolve();

async function withGeeMutex<T>(fn: () => Promise<T>): Promise<T> {
  const prev = geeMutexChain;
  let release!: () => void;
  geeMutexChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    try {
      ee.data.clearAuthToken();
    } catch {
      // Ignore cleanup errors
    }
    release();
  }
}

function authenticateAndInitGee(params: {
  bearerToken?: string | null;
  projectId?: string | null;
}): Promise<{ mode: 'service_account' | 'oauth'; projectId: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        Object.assign(
          new Error("Délai d'initialisation Google Earth Engine Cloud dépassé (15s)."),
          { statusCode: 504 }
        )
      );
    }, 15_000);

    const finishOk = (mode: 'service_account' | 'oauth', projectId: string) => {
      clearTimeout(timer);
      resolve({ mode, projectId });
    };
    const finishErr = (msg: string, statusCode = 502) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(msg), { statusCode }));
    };

    const userToken = params.bearerToken?.trim() || '';
    const requestedProject = validateGcpProjectId(params.projectId);
    const serverSa = parseServiceAccountEnv(
      process.env.GEE_SERVICE_ACCOUNT_JSON,
      process.env.GEE_SERVICE_ACCOUNT_KEY_B64
    );

    const initWithProject = (mode: 'service_account' | 'oauth', project: string) => {
      try {
        ee.data.setProject(project);
      } catch {
        // setProject is also passed to ee.initialize below
      }
      ee.initialize(
        null,
        null,
        () => finishOk(mode, project),
        (err: unknown) => {
          const errText = err instanceof Error ? err.message : String(err || 'Erreur inconnue');
          finishErr(
            `Impossible d'initialiser Google Earth Engine sur le projet « ${project} » : ${errText}`,
            403
          );
        },
        null,
        project
      );
    };

    if (userToken) {
      const project =
        requestedProject ||
        validateGcpProjectId(process.env.GEE_CLOUD_PROJECT) ||
        validateGcpProjectId(process.env.GEE_PROJECT) ||
        DEFAULT_GEE_CLOUD_PROJECT;
      ee.data.setAuthToken(
        '',
        'Bearer',
        userToken,
        3600,
        [],
        () => initWithProject('oauth', project),
        false
      );
      return;
    }

    if (serverSa) {
      const project =
        requestedProject ||
        validateGcpProjectId(process.env.GEE_CLOUD_PROJECT) ||
        validateGcpProjectId(process.env.GEE_PROJECT) ||
        validateGcpProjectId(serverSa.project_id) ||
        DEFAULT_GEE_CLOUD_PROJECT;
      ee.data.authenticateViaPrivateKey(
        serverSa,
        () => initWithProject('service_account', project),
        (err: unknown) => {
          const errText = err instanceof Error ? err.message : String(err || 'Auth failed');
          finishErr(`Échec d'authentification du compte de service GEE : ${errText}`, 401);
        }
      );
      return;
    }

    finishErr('Aucune connexion Google Earth Engine Cloud active.', 401);
  });
}

function evalGetInfo<T = unknown>(eeObj: unknown, timeoutMs = 15_000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!eeObj || typeof (eeObj as { getInfo?: unknown }).getInfo !== 'function') {
      resolve(eeObj as T);
      return;
    }
    const timer = setTimeout(() => {
      reject(new Error('Timeout getInfo() sur Google Earth Engine Cloud'));
    }, timeoutMs);
    try {
      (eeObj as { getInfo: (cb: (val: T, err?: string) => void) => void }).getInfo((val, err) => {
        clearTimeout(timer);
        if (err) reject(new Error(String(err)));
        else resolve(val);
      });
    } catch (e) {
      clearTimeout(timer);
      reject(e);
    }
  });
}

function evalGetMapId(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  eeImage: any,
  visParams: Record<string, unknown>,
  timeoutMs = 20_000
): Promise<{ mapid: string; urlFormat: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timeout getMapId() sur Google Earth Engine Cloud'));
    }, timeoutMs);
    try {
      eeImage.getMapId(visParams, (obj: { mapid?: string; urlFormat?: string } | null, err?: string) => {
        clearTimeout(timer);
        if (err || !obj?.urlFormat) {
          reject(new Error(err ? String(err) : 'GEE Cloud n’a renvoyé aucune URL de tuiles.'));
          return;
        }
        resolve({ mapid: obj.mapid || '', urlFormat: obj.urlFormat });
      });
    } catch (e) {
      clearTimeout(timer);
      reject(e);
    }
  });
}

const DEFAULT_GEE_PALETTE = ['#0f172a', '#1d4ed8', '#06b6d4', '#10b981', '#facc15', '#ef4444'];

function normalizePaletteColors(raw: unknown): string[] {
  if (!Array.isArray(raw) && typeof raw !== 'string') return DEFAULT_GEE_PALETTE;
  const arr = Array.isArray(raw) ? raw : raw.split(',');
  const cleaned = arr
    .map((c) => String(c).trim())
    .filter(Boolean)
    .map((c) => (/^[0-9a-f]{6}$/i.test(c) || /^[0-9a-f]{3}$/i.test(c) ? `#${c}` : c));
  return cleaned.length >= 2 ? cleaned : DEFAULT_GEE_PALETTE;
}

/**
 * When a script calls `Map.addLayer(img, {}, 'Name')` without explicit min/max/bands,
 * auto-inspects band names and computes a fast local 2%–98% stretch so ANY of the 4,396
 * datasets renders with crisp scientific contrast instead of solid black or white.
 */
async function resolveSmartVisParams(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  img: any,
  rawVis: Record<string, unknown>,
  lat: number,
  lon: number
): Promise<{ vis: Record<string, unknown>; autoInfo: string | null }> {
  const vis: Record<string, unknown> = { ...rawVis };
  const hasRange = vis.min !== undefined && vis.max !== undefined;
  const hasBands = vis.bands !== undefined;

  if (hasRange && (hasBands || vis.palette !== undefined)) {
    return { vis, autoInfo: null };
  }

  try {
    const bandNames = await evalGetInfo<string[]>(img.bandNames(), 8_000);
    if (!Array.isArray(bandNames) || bandNames.length === 0) {
      return { vis, autoInfo: null };
    }

    // Detect already-visualized RGB byte images (e.g. from FeatureCollection.style() or .visualize())
    if (
      bandNames.length === 3 &&
      bandNames[0] === 'vis-red' &&
      bandNames[1] === 'vis-green' &&
      bandNames[2] === 'vis-blue'
    ) {
      return { vis: {}, autoInfo: 'Rendu RGB pré-stylisé' };
    }

    let chosenBands: string[] = [];
    if (typeof vis.bands === 'string') {
      chosenBands = vis.bands.split(',').map((b) => b.trim()).filter(Boolean);
    } else if (Array.isArray(vis.bands)) {
      chosenBands = vis.bands.map((b) => String(b));
    } else {
      // Smart auto-band selection for common optical / embedding / single-band datasets
      if (bandNames.includes('B4') && bandNames.includes('B3') && bandNames.includes('B2')) {
        chosenBands = ['B4', 'B3', 'B2'];
      } else if (
        bandNames.includes('SR_B4') &&
        bandNames.includes('SR_B3') &&
        bandNames.includes('SR_B2')
      ) {
        chosenBands = ['SR_B4', 'SR_B3', 'SR_B2'];
      } else if (bandNames.includes('R') && bandNames.includes('G') && bandNames.includes('B')) {
        chosenBands = ['R', 'G', 'B'];
      } else {
        chosenBands = [bandNames[0]];
      }
      vis.bands = chosenBands;
    }

    if (chosenBands.length === 1 && !vis.palette) {
      vis.palette = DEFAULT_GEE_PALETTE;
    }

    if (!hasRange) {
      const sampleRegion = ee.Geometry.Point([lon, lat]).buffer(35_000);
      const targetImg = img.select(chosenBands);
      const stats = await evalGetInfo<Record<string, number>>(
        targetImg.reduceRegion({
          reducer: ee.Reducer.percentile([2, 98]),
          geometry: sampleRegion,
          scale: 500,
          maxPixels: 1e6,
          bestEffort: true,
        }),
        9_000
      );

      const mins: number[] = [];
      const maxs: number[] = [];
      for (const b of chosenBands) {
        const p2 = stats?.[`${b}_p2`] ?? stats?.p2;
        const p98 = stats?.[`${b}_p98`] ?? stats?.p98;
        if (typeof p2 === 'number' && typeof p98 === 'number' && Number.isFinite(p2) && Number.isFinite(p98)) {
          mins.push(Number(p2.toFixed(4)));
          maxs.push(Number((p98 > p2 ? p98 : p2 + 1).toFixed(4)));
        }
      }
      if (mins.length === chosenBands.length) {
        vis.min = chosenBands.length === 1 ? mins[0] : mins;
        vis.max = chosenBands.length === 1 ? maxs[0] : maxs;
        return {
          vis,
          autoInfo: `Auto-étirement P2–P98 (${chosenBands.join(', ')})`,
        };
      }
    }
    return { vis, autoInfo: `Bandes: ${chosenBands.join(', ')}` };
  } catch {
    return { vis, autoInfo: null };
  }
}

export async function verifyGeeCloudConnection(params: {
  bearerToken?: string | null;
  projectId?: string | null;
}): Promise<GeeCloudVerifyResult> {
  const started = Date.now();
  return withGeeMutex(async () => {
    const authInfo = await authenticateAndInitGee(params);
    // Perform a lightweight live cloud round-trip to verify the project & API are truly enabled
    const probe = await evalGetInfo<number>(ee.Number(2027), 10_000);
    if (probe !== 2027) {
      throw Object.assign(new Error('Réponse inattendue de Google Earth Engine Cloud.'), {
        statusCode: 502,
      });
    }
    return {
      ok: true,
      mode: authInfo.mode,
      projectId: authInfo.projectId,
      latencyMs: Date.now() - started,
    };
  });
}

export async function executeRealGeeCloudScript(params: {
  script: string;
  lat: number;
  lon: number;
  bearerToken?: string | null;
  projectId?: string | null;
  datasetId?: string;
}): Promise<GeeExecutionResult> {
  assertSafeGeeScript(params.script);
  const started = Date.now();

  return withGeeMutex(async () => {
    const authInfo = await authenticateAndInitGee({
      bearerToken: params.bearerToken,
      projectId: params.projectId,
    });

    interface CapturedLayer {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      eeObject: any;
      visParams: Record<string, unknown>;
      name: string;
      shown: boolean;
      opacity: number;
    }

    const capturedLayers: CapturedLayer[] = [];
    const capturedPrints: Array<{ args: unknown[] }> = [];
    let mapCenter = { lat: params.lat, lon: params.lon };
    let mapZoom = 10;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let centerTargetObject: any = null;

    const mapApi = {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      addLayer(eeObject: any, visParams?: Record<string, unknown>, name?: string, shown = true, opacity = 1) {
        if (!eeObject) return;
        capturedLayers.push({
          eeObject,
          visParams: visParams && typeof visParams === 'object' ? { ...visParams } : {},
          name: typeof name === 'string' && name.trim() ? name.trim() : `Couche GEE #${capturedLayers.length + 1}`,
          shown: shown !== false,
          opacity: typeof opacity === 'number' && Number.isFinite(opacity) ? opacity : 1,
        });
      },
      setCenter(lon: number, lat: number, zoom?: number) {
        if (Number.isFinite(lon) && Number.isFinite(lat)) {
          mapCenter = { lat, lon };
        }
        if (typeof zoom === 'number' && Number.isFinite(zoom)) {
          mapZoom = Math.max(2, Math.min(20, Math.round(zoom)));
        }
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      centerObject(obj: any, zoom?: number) {
        centerTargetObject = obj;
        if (typeof zoom === 'number' && Number.isFinite(zoom)) {
          mapZoom = Math.max(2, Math.min(20, Math.round(zoom)));
        }
      },
      setOptions() {
        // No-op compatible with GEE Code Editor scripts
      },
      layers() {
        return {
          length: () => capturedLayers.length,
        };
      },
    };

    const printFn = (...args: unknown[]) => {
      if (capturedPrints.length < 16) {
        capturedPrints.push({ args });
      }
    };

    const uiShim = {
      Label: (text: unknown) => ({ text }),
      Panel: () => ({ add: () => {} }),
      Chart: {
        image: {
          series: () => 'ui.Chart.image.series (utilisez print(reduceRegion) pour afficher les valeurs)',
          histogram: () => 'ui.Chart.image.histogram',
        },
        feature: {
          byFeature: () => 'ui.Chart.feature.byFeature',
        },
      },
    };

    const exportShim = {
      image: {
        toDrive: (cfg: unknown) => printFn('Export.image.toDrive (aperçu)', cfg),
        toAsset: (cfg: unknown) => printFn('Export.image.toAsset (aperçu)', cfg),
      },
      table: {
        toDrive: (cfg: unknown) => printFn('Export.table.toDrive (aperçu)', cfg),
      },
    };

    const sandbox = {
      ee,
      Map: mapApi,
      print: printFn,
      console: { log: printFn, warn: printFn, info: printFn },
      ui: uiShim,
      Export: exportShim,
      Math,
      Date,
      JSON,
      Number,
      String,
      Boolean,
      Array,
      Object,
      parseInt,
      parseFloat,
      isNaN,
      isFinite,
    };

    const context = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });

    try {
      const compiled = new vm.Script(params.script, { filename: 'gee-user-script.js' });
      compiled.runInContext(context, { timeout: 4_000 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw Object.assign(new Error(`Erreur JavaScript GEE : ${msg}`), { statusCode: 400 });
    }

    // Resolve Map.centerObject(...) coordinates if an ee.Geometry / ee.Feature / ee.FeatureCollection was passed
    if (centerTargetObject) {
      try {
        const geom =
          typeof centerTargetObject.geometry === 'function'
            ? centerTargetObject.geometry()
            : centerTargetObject;
        if (geom && typeof geom.centroid === 'function') {
          const coords = await evalGetInfo<number[]>(geom.centroid(100).coordinates(), 6_000);
          if (Array.isArray(coords) && coords.length >= 2 && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
            mapCenter = { lat: coords[1], lon: coords[0] };
          }
        }
      } catch {
        // Keep fallback coordinates if centroid computation is unsupported for the object
      }
    }

    // Resolve all print(...) outputs in parallel (real server-side Earth Engine Cloud evaluation)
    const consoleOutputs: string[] = [];
    const printMetrics: Array<{ label: string; value: string }> = [];

    for (const entry of capturedPrints) {
      const formattedParts: string[] = [];
      for (const arg of entry.args) {
        try {
          if (arg && typeof (arg as { getInfo?: unknown }).getInfo === 'function') {
            const val = await evalGetInfo(arg, 14_000);
            formattedParts.push(
              typeof val === 'object' ? JSON.stringify(val) : String(val)
            );
          } else if (typeof arg === 'object' && arg !== null) {
            formattedParts.push(JSON.stringify(arg));
          } else {
            formattedParts.push(String(arg));
          }
        } catch (err) {
          formattedParts.push(`[Erreur évaluation: ${err instanceof Error ? err.message : String(err)}]`);
        }
      }
      const line = formattedParts.join(' : ');
      consoleOutputs.push(line.slice(0, 420));

      // Extract concise scalar metric if `print('Label', numberOrString)` was called
      if (entry.args.length === 2 && typeof entry.args[0] === 'string' && printMetrics.length < 4) {
        const valText = formattedParts[1] ?? '';
        if (valText && valText.length <= 36 && !valText.startsWith('{') && !valText.startsWith('[')) {
          printMetrics.push({ label: entry.args[0].slice(0, 28), value: valText });
        }
      }
    }

    if (capturedLayers.length === 0) {
      throw Object.assign(
        new Error(
          consoleOutputs.length > 0
            ? `Script exécuté sur GEE Cloud sans Map.addLayer(). Sorties print() : ${consoleOutputs.join(' | ')}`
            : 'Le script ne contient aucun appel Map.addLayer(...).'
        ),
        { statusCode: 400 }
      );
    }

    // Coerce each captured eeObject into an ee.Image and request real GEE Cloud v1 map tiles
    const resolvedLayers: GeeCloudLayerInfo[] = [];
    let primaryVis: Record<string, unknown> = {};
    let primaryAutoInfo: string | null = null;

    // Prioritize visible layers; compute the primary (last visible) layer first
    const visibleIndices = capturedLayers
      .map((l, idx) => (l.shown ? idx : -1))
      .filter((idx) => idx >= 0);
    const primaryIdx =
      visibleIndices.length > 0 ? visibleIndices[visibleIndices.length - 1] : capturedLayers.length - 1;

    // Limit to last 4 layers to keep latency snappy
    const indicesToRender = Array.from(
      new Set([...capturedLayers.slice(-4).map((_, i) => capturedLayers.length - Math.min(4, capturedLayers.length) + i), primaryIdx])
    ).sort((a, b) => a - b);

    for (const idx of indicesToRender) {
      const layer = capturedLayers[idx];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let img: any = layer.eeObject;
      const objTypeName = typeof img?.name === 'function' ? String(img.name()) : '';

      if (img instanceof ee.ImageCollection || objTypeName === 'ImageCollection') {
        img = img.mosaic();
      } else if (img instanceof ee.FeatureCollection || objTypeName === 'FeatureCollection') {
        img = img.style({ color: '38bdf8', fillColor: '0ea5e955', width: 2 });
      } else if (img instanceof ee.Geometry || objTypeName === 'Geometry') {
        img = ee.FeatureCollection([ee.Feature(img)]).style({
          color: '38bdf8',
          fillColor: '0ea5e944',
          width: 2,
        });
      }

      const { vis, autoInfo } = await resolveSmartVisParams(
        img,
        layer.visParams,
        mapCenter.lat,
        mapCenter.lon
      );
      const mapInfo = await evalGetMapId(img, vis, 20_000);
      resolvedLayers.push({
        name: layer.name,
        tile_url: mapInfo.urlFormat,
        shown: layer.shown,
        opacity: layer.opacity,
      });
      if (idx === primaryIdx) {
        primaryVis = vis;
        primaryAutoInfo = autoInfo;
      }
    }

    const primaryLayer =
      resolvedLayers[resolvedLayers.length - 1] ?? resolvedLayers[0];
    const palette = normalizePaletteColors(primaryVis.palette);
    const minVal = Array.isArray(primaryVis.min)
      ? Number(primaryVis.min[0] ?? 0)
      : Number(primaryVis.min ?? 0);
    const maxVal = Array.isArray(primaryVis.max)
      ? Number(primaryVis.max[0] ?? 1)
      : Number(primaryVis.max ?? 1);
    const safeMin = Number.isFinite(minVal) ? minVal : 0;
    const safeMax = Number.isFinite(maxVal) ? maxVal : 1;
    const midVal = Number(((safeMin + safeMax) / 2).toFixed(2));
    const latencyMs = Date.now() - started;

    // Extract dataset ID from script if not explicitly passed
    const assetMatch = params.script.match(
      /ee\.(?:ImageCollection|Image|FeatureCollection)\s*\(\s*['"]([^'"]+)['"]\s*\)/i
    );
    const detectedDatasetId = params.datasetId || assetMatch?.[1] || 'GEE_CUSTOM_SCRIPT';

    const logs: string[] = [
      `[GEE Cloud v1] Projet : ${authInfo.projectId} (${authInfo.mode === 'service_account' ? 'Compte de service' : 'OAuth Google'})`,
      `[GEE Cloud v1] ${resolvedLayers.length} couche(s) calculée(s) en ${latencyMs} ms`,
    ];
    if (primaryAutoInfo) {
      logs.push(`[Vis] ${primaryAutoInfo}`);
    }
    for (const out of consoleOutputs) {
      logs.push(`print> ${out}`);
    }

    const metrics: Array<{ label: string; value: string }> = [
      { label: 'Moteur', value: 'GEE Cloud v1' },
      { label: 'Projet GCP', value: authInfo.projectId },
      { label: 'Latence Cloud', value: `${latencyMs} ms` },
      { label: 'Couches', value: String(resolvedLayers.length) },
      ...printMetrics,
    ].slice(0, 6);

    return {
      ok: true,
      engine_mode: 'gee_cloud',
      project_id: authInfo.projectId,
      layer_name: primaryLayer.name,
      dataset_id: detectedDatasetId,
      min_zoom: 2,
      center: mapCenter,
      zoom: mapZoom,
      tile_url: primaryLayer.tile_url,
      mosaic_tile_url: null,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 20,
      bbox: null,
      min: safeMin,
      max: safeMax,
      palette,
      gradient: `linear-gradient(90deg, ${palette.join(', ')})`,
      legend_left: String(Number(safeMin.toFixed(2))),
      legend_mid: String(midVal),
      legend_right: String(Number(safeMax.toFixed(2))),
      legend_meaning:
        typeof primaryVis.bands === 'string'
          ? `Bandes GEE : ${primaryVis.bands}`
          : Array.isArray(primaryVis.bands)
          ? `Bandes GEE : ${primaryVis.bands.join(', ')}`
          : 'Rendu calculé nativement par Google Earth Engine Cloud',
      dataset_note: `Calcul temps réel exécuté sur Google Earth Engine Cloud (projet ${authInfo.projectId}).`,
      expression: detectedDatasetId,
      scene_date: new Date().toISOString().slice(0, 10),
      cloud_cover_pct: null,
      metrics,
      logs,
      console_outputs: consoleOutputs,
      layers: resolvedLayers,
      source: `Google Earth Engine Cloud API v1 (${authInfo.projectId})`,
    } as GeeExecutionResult;
  });
}

/**
 * Executes native Google DeepMind AlphaEarth Foundations 64D analysis directly via the
 * official `@google/earthengine` SDK (no arbitrary script execution / zero code injection).
 * Supports three planetary 10m modes:
 *  - `rgb`: Global 10m false-color composite of 3 chosen embedding dimensions (A00..A63)
 *  - `drift`: Annual cosine drift (1 - dot(Y1, Y2)) with local mean & P90 statistics
 *  - `similarity`: Global 10m cosine similarity search matching the clicked point's 64D vector
 */
export async function runAlphaEarthCloudAnalysis(params: {
  normalized: NormalizedAlphaEarthParams;
  bearerToken?: string | null;
  projectId?: string | null;
}): Promise<AlphaEarthLiveResult> {
  const { normalized } = params;
  const started = Date.now();

  return withGeeMutex(async () => {
    const authInfo = await authenticateAndInitGee({
      bearerToken: params.bearerToken,
      projectId: params.projectId,
    });

    const point = ee.Geometry.Point([normalized.lon, normalized.lat]);
    const roi = point.buffer(normalized.radiusM);
    const col = ee.ImageCollection(ALPHAEARTH_DATASET_ID);

    const embEnd = col
      .filterDate(`${normalized.yearEnd}-01-01`, `${normalized.yearEnd + 1}-01-01`)
      .mosaic();

    // Sample the 64-dimensional vector at the clicked coordinate (10m native pixel)
    const rawSample = await evalGetInfo<Record<string, unknown> | null>(
      embEnd.reduceRegion({
        reducer: ee.Reducer.first(),
        geometry: point,
        scale: 10,
        bestEffort: true,
      }),
      14_000
    ).catch(() => null);

    const vectorSummary = summarizeEmbeddingVector(rawSample);

    let tileUrl = '';
    let meanCosineDrift: number | null = null;
    let p90CosineDrift: number | null = null;
    let similarityMean: number | null = null;

    if (normalized.mode === 'rgb') {
      const mapInfo = await evalGetMapId(
        embEnd,
        {
          bands: normalized.bands,
          min: -0.3,
          max: 0.3,
        },
        20_000
      );
      tileUrl = mapInfo.urlFormat;
    } else if (normalized.mode === 'drift') {
      const embStart = col
        .filterDate(`${normalized.yearStart}-01-01`, `${normalized.yearStart + 1}-01-01`)
        .mosaic();

      const driftImg = ee.Image.constant(1)
        .subtract(embStart.multiply(embEnd).reduce(ee.Reducer.sum()))
        .clamp(0, 1)
        .rename('drift');

      const [mapInfo, driftStats] = await Promise.all([
        evalGetMapId(
          driftImg,
          {
            min: 0,
            max: 0.35,
            palette: ['#0f172a', '#0284c7', '#10b981', '#f59e0b', '#ef4444'],
          },
          20_000
        ),
        evalGetInfo<Record<string, number> | null>(
          driftImg.reduceRegion({
            reducer: ee.Reducer.mean().combine({
              reducer2: ee.Reducer.percentile([90]),
              sharedInputs: true,
            }),
            geometry: roi,
            scale: 30,
            maxPixels: 1e6,
            bestEffort: true,
          }),
          15_000
        ).catch(() => null),
      ]);

      tileUrl = mapInfo.urlFormat;
      const rawMean = Number(driftStats?.drift_mean ?? driftStats?.mean);
      const rawP90 = Number(driftStats?.drift_p90 ?? driftStats?.p90);
      meanCosineDrift = Number.isFinite(rawMean) ? Number(rawMean.toFixed(4)) : null;
      p90CosineDrift = Number.isFinite(rawP90) ? Number(rawP90.toFixed(4)) : null;
    } else {
      // Mode 'similarity': find all pixels across the globe matching the clicked point's 64D vector
      if (vectorSummary.validBandCount < 32) {
        throw Object.assign(
          new Error(
            'Aucun vecteur AlphaEarth 64D sur ce point exact (zone océanique ou hors couverture terrestre). Cliquez sur une terre émergée ou zone côtière.'
          ),
          { statusCode: 404 }
        );
      }

      const refImg = ee.Image.constant(vectorSummary.values64).rename(ALPHAEARTH_ALL_BANDS);
      const simImg = embEnd
        .select(ALPHAEARTH_ALL_BANDS)
        .multiply(refImg)
        .reduce(ee.Reducer.sum())
        .clamp(-1, 1)
        .rename('similarity');

      const [mapInfo, simStats] = await Promise.all([
        evalGetMapId(
          simImg,
          {
            min: 0.55,
            max: 1.0,
            palette: ['#090d1a', '#1e3a8a', '#06b6d4', '#34d399', '#fde047'],
          },
          20_000
        ),
        evalGetInfo<Record<string, number> | null>(
          simImg.reduceRegion({
            reducer: ee.Reducer.mean(),
            geometry: roi,
            scale: 40,
            maxPixels: 1e6,
            bestEffort: true,
          }),
          14_000
        ).catch(() => null),
      ]);

      tileUrl = mapInfo.urlFormat;
      const rawSim = Number(simStats?.similarity ?? simStats?.mean);
      similarityMean = Number.isFinite(rawSim) ? Number(rawSim.toFixed(4)) : null;
    }

    return buildAlphaEarthExecutionResult({
      normalized,
      projectId: authInfo.projectId,
      authMode: authInfo.mode,
      tileUrl,
      latencyMs: Date.now() - started,
      meanCosineDrift,
      p90CosineDrift,
      similarityMean,
      vectorSummary,
    });
  });
}

/**
 * Lightweight AlphaEarth 64D drift probe used by `/api/analyze` when a user has
 * an active OAuth GEE Bearer token (or server SA) so hydric risk and Gemma briefings
 * incorporate genuine live 64D cosine drift without blocking on slow responses.
 */
export async function computeLiveAlphaEarthPointDrift(params: {
  lat: number;
  lon: number;
  radiusM: number;
  bearerToken?: string | null;
  projectId?: string | null;
  yearStart?: number;
  yearEnd?: number;
}): Promise<{
  projectId: string;
  meanCosineDrift: number | null;
  p90CosineDrift: number | null;
  tileUrl: string;
} | null> {
  const yearStart = params.yearStart ?? 2023;
  const yearEnd = params.yearEnd ?? 2024;
  return withGeeMutex(async () => {
    const authInfo = await authenticateAndInitGee({
      bearerToken: params.bearerToken,
      projectId: params.projectId,
    });
    const point = ee.Geometry.Point([params.lon, params.lat]);
    const roi = point.buffer(params.radiusM);
    const col = ee.ImageCollection(ALPHAEARTH_DATASET_ID);
    const embY1 = col.filterDate(`${yearStart}-01-01`, `${yearStart + 1}-01-01`).mosaic();
    const embY2 = col.filterDate(`${yearEnd}-01-01`, `${yearEnd + 1}-01-01`).mosaic();
    const driftImg = ee.Image.constant(1)
      .subtract(embY1.multiply(embY2).reduce(ee.Reducer.sum()))
      .clamp(0, 1)
      .rename('drift');

    const [mapInfo, stats] = await Promise.all([
      evalGetMapId(
        driftImg,
        {
          min: 0,
          max: 0.35,
          palette: ['#0f172a', '#0284c7', '#10b981', '#f59e0b', '#ef4444'],
        },
        9_000
      ),
      evalGetInfo<Record<string, number> | null>(
        driftImg.reduceRegion({
          reducer: ee.Reducer.mean().combine({
            reducer2: ee.Reducer.percentile([90]),
            sharedInputs: true,
          }),
          geometry: roi,
          scale: 40,
          maxPixels: 5e5,
          bestEffort: true,
        }),
        8_000
      ).catch(() => null),
    ]);

    const rawMean = Number(stats?.drift_mean ?? stats?.mean);
    const rawP90 = Number(stats?.drift_p90 ?? stats?.p90);
    return {
      projectId: authInfo.projectId,
      meanCosineDrift: Number.isFinite(rawMean) ? Number(rawMean.toFixed(4)) : null,
      p90CosineDrift: Number.isFinite(rawP90) ? Number(rawP90.toFixed(4)) : null,
      tileUrl: mapInfo.urlFormat,
    };
  });
}

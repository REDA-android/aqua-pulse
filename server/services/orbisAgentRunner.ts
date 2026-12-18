import { GoogleGenAI } from '@google/genai';
import {
  formatAssistantErrorMessage,
  MODEL_STANDARD,
  sanitizeChatHistory,
  type AssistantLocationContext,
  type ChatHistoryTurn,
} from './aiAssistant.ts';
import {
  enqueueAgentActions,
  getAgentState,
  type AgentToolStep,
  type AgentUiAction,
} from './agentBridge.ts';
import { analyzeAlphaEarthGee } from './alphaEarthGee.ts';
import { querySpectralIndices } from './catalogService.ts';
import { fetchEarthScienceProfile } from './earthScience.ts';
import { computeHydricRisk } from './hydricRisk.ts';
import { fetchNasaPowerAgro } from './nasaPower.ts';
import { buildUnavailableWeatherFallback, fetchWeatherNextForecast } from './weatherNext.ts';

export interface OrbisAgentChatRequest {
  message: string;
  sessionId?: string;
  history?: ChatHistoryTurn[];
  locationContext?: AssistantLocationContext;
  abortSignal?: AbortSignal;
}

export interface OrbisAgentChatResponse {
  reply: string;
  model: string;
  interactionId: string | null;
  steps: AgentToolStep[];
  actions: AgentUiAction[];
}

interface AgentToolResult {
  payload: unknown;
  stepSummary: string;
  dispatchedActions?: AgentUiAction[];
}

const MAX_AGENT_TOOL_ROUNDS = 4;
export const MODEL_AGENT_PRIMARY = 'gemini-3.5-flash-lite';
export const MODEL_AGENT_FALLBACK = MODEL_STANDARD;
export const AGENT_TURN_DEADLINE_MS = 42_000;
export const AGENT_CALL_TIMEOUT_MS = 16_000;
export const AGENT_TOOL_TIMEOUT_MS = 12_000;

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
  abortSignal?: AbortSignal
): Promise<T> {
  if (abortSignal?.aborted) {
    return Promise.reject(new Error('Requête agent annulée.'));
  }
  const safeMs = Math.max(50, timeoutMs);
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Délai dépassé (${Math.round(safeMs / 1000)}s) pour ${label}.`));
    }, safeMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('Requête agent annulée.'));
    };

    if (abortSignal) {
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export function buildAgentFallbackSummary(steps: AgentToolStep[], actions: AgentUiAction[]): string {
  const completedSteps = steps.filter((s) => s.status === 'completed');
  if (completedSteps.length === 0 && actions.length === 0) {
    return 'L’agent n’a pas pu finaliser sa réponse dans le délai imparti. Réessayez avec une demande plus ciblée.';
  }
  const lines = ['Actions et mesures exécutées sur Orbis :'];
  for (const s of completedSteps) {
    lines.push(`- **${s.tool}** : ${s.summary}`);
  }
  if (actions.length > 0 && completedSteps.every((s) => s.tool !== 'control_orbis_ui')) {
    lines.push(`- ${actions.length} action(s) appliquée(s) à la carte.`);
  }
  lines.push('', '*(Synthèse IA interrompue par le délai serveur — les résultats ci-dessus sont déjà appliqués.)*');
  return lines.join('\n');
}

export function shouldFallbackAgentModel(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    raw.includes('429') ||
    raw.includes('rate limit') ||
    raw.includes('too_many_requests') ||
    raw.includes('resource_exhausted') ||
    raw.includes('quota') ||
    raw.includes('503') ||
    raw.includes('unavailable') ||
    raw.includes('overloaded') ||
    raw.includes('high demand') ||
    raw.includes('not_found') ||
    raw.includes('404')
  );
}

export function buildOrbisAgentTools() {
  return [
    {
      type: 'function' as const,
      name: 'get_live_app_state',
      description:
        "Lit l'état en direct de l'application Orbis (coordonnées sélectionnées, fond de carte, mode 2D/3D, indice spectral actif, score et onglet ouvert).",
      parameters: {
        type: 'object',
        properties: {},
      },
    },
    {
      type: 'function' as const,
      name: 'geocode_place',
      description:
        'Recherche des coordonnées géographiques (latitude, longitude) pour un lieu, une ville, un bassin, un volcan ou une formation géologique.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Nom du lieu ou formation à localiser.' },
        },
        required: ['query'],
      },
    },
    {
      type: 'function' as const,
      name: 'analyze_zone',
      description:
        'Exécute une analyse planétaire réelle (NASA POWER 30j, prévisions 7j Open-Meteo, indice de risque, AlphaEarth drift) aux coordonnées données.',
      parameters: {
        type: 'object',
        properties: {
          latitude: { type: 'number' },
          longitude: { type: 'number' },
          placeName: { type: 'string' },
        },
        required: ['latitude', 'longitude'],
      },
    },
    {
      type: 'function' as const,
      name: 'fetch_earth_science',
      description:
        'Interroge SoilGrids ISRIC (pH, argile, sable, texture), USGS (séismes récents 250km), GBIF (biodiversité) et Copernicus ESA (Sentinel-1/2).',
      parameters: {
        type: 'object',
        properties: {
          latitude: { type: 'number' },
          longitude: { type: 'number' },
        },
        required: ['latitude', 'longitude'],
      },
    },
    {
      type: 'function' as const,
      name: 'search_spectral_indices',
      description:
        'Recherche des indices spectraux Sentinel-2 dans le catalogue Awesome Spectral Indices (végétation, géologie, sols, neige, eau, brûlis, urbanisme).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Mot-clé ou code d’indice (ex: NDVI, geology, mineral, burn).' },
          domain: { type: 'string', description: 'Domaine optionnel (vegetation, soil, water, burn, urban, snow).' },
        },
      },
    },
    {
      type: 'function' as const,
      name: 'control_orbis_ui',
      description:
        "Pilote directement l'interface Orbis de l'utilisateur: déplacer la carte sur des coordonnées, appliquer un indice spectral Sentinel-2, changer le fond de carte, passer en 2D/3D ou ouvrir un onglet Studio.",
      parameters: {
        type: 'object',
        properties: {
          flyToLat: { type: 'number', description: 'Latitude cible (-90..90).' },
          flyToLon: { type: 'number', description: 'Longitude cible (-180..180).' },
          placeName: { type: 'string', description: 'Nom du lieu à afficher.' },
          analyzeOnFly: { type: 'boolean', description: 'Lancer l’analyse automatique après déplacement (true par défaut).' },
          spectralIndex: { type: 'string', description: 'Code d’indice spectral à afficher (ex: NDVI, NDWI, NDBI, NBR).' },
          spectralScope: { type: 'string', enum: ['map', 'zone'] },
          basemap: { type: 'string', enum: ['apple4k', 'sentinel2', 'esri', 'dark', 'osm', 'google'] },
          viewMode: { type: 'string', enum: ['2d', '3d'] },
          openTab: {
            type: 'string',
            enum: ['telemetry', 'satellite', 'monitoring', 'catalog', 'lab', 'assistant'],
          },
          resetZone: { type: 'boolean' },
        },
      },
    },
  ];
}

export function buildOrbisAgentSystemInstruction(ctx?: AssistantLocationContext): string {
  const lines = [
    "Tu es l'Agent Orbis (propulsé par l'architecture Antigravity + Gemini Interactions), capable d'interroger les API scientifiques d'Orbis et d'agir directement sur l'application.",
    "Lorsqu'un utilisateur te demande d'aller vers un lieu, d'afficher un indice spectral (ex: NDVI, NDWI, NBR), de passer en 3D, de changer de fond de carte ou d'ouvrir un module, utilise `control_orbis_ui` (après `geocode_place` si besoin des coordonnées).",
    "Lorsqu'il demande des données terrain (sol, sismicité, biodiversité, météo, climat, indices spectraux), appelle les outils réels (`analyze_zone`, `fetch_earth_science`, `search_spectral_indices`, `get_live_app_state`).",
    'Réponds en français de manière claire, factuelle et structurée en te basant uniquement sur les résultats des outils.',
  ];

  if (ctx && typeof ctx.latitude === 'number' && typeof ctx.longitude === 'number') {
    lines.push(
      `Position courante de l'interface : ${ctx.placeName || 'Zone active'} (${ctx.latitude.toFixed(4)}, ${ctx.longitude.toFixed(4)}), indice actif ${ctx.spectralIndex || 'NDWI'}.`
    );
  }
  return lines.join('\n');
}

async function geocodeNominatim(query: string) {
  const params = new URLSearchParams({
    q: query,
    format: 'json',
    limit: '5',
    'accept-language': 'fr,en',
  });
  const resp = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    headers: { 'User-Agent': 'Orbis-Agent/2.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    throw new Error(`Nominatim HTTP ${resp.status}`);
  }
  const items = (await resp.json()) as Array<{ display_name?: string; lat: string; lon: string }>;
  return items.map((item) => ({
    name: item.display_name ?? '',
    latitude: Number(item.lat),
    longitude: Number(item.lon),
  }));
}

async function executeOrbisTool(
  name: string,
  args: Record<string, unknown>,
  sessionId: string,
  fallbackCtx?: AssistantLocationContext
): Promise<AgentToolResult> {
  if (name === 'get_live_app_state') {
    const live = getAgentState(sessionId);
    const payload = live ?? {
      sessionId,
      selectedCoords:
        typeof fallbackCtx?.latitude === 'number' && typeof fallbackCtx?.longitude === 'number'
          ? {
              lat: fallbackCtx.latitude,
              lon: fallbackCtx.longitude,
              name: fallbackCtx.placeName,
            }
          : null,
      activeSpectralIndex: fallbackCtx?.spectralIndex ?? 'NDWI',
      riskScore: fallbackCtx?.riskScore ?? null,
      riskLevel: fallbackCtx?.riskLevel ?? null,
    };
    return {
      payload,
      stepSummary: live?.selectedCoords
        ? `${live.selectedCoords.name || `${live.selectedCoords.lat}, ${live.selectedCoords.lon}`} · ${live.activeSpectralIndex}`
        : 'État session lu',
    };
  }

  if (name === 'geocode_place') {
    const query = typeof args.query === 'string' ? args.query.trim().slice(0, 120) : '';
    if (query.length < 2) {
      throw new Error('La requête de géocodage doit contenir au moins 2 caractères.');
    }
    const results = await geocodeNominatim(query);
    return {
      payload: { query, results },
      stepSummary: results[0]
        ? `${results[0].name.split(',')[0]} (${results[0].latitude.toFixed(2)}, ${results[0].longitude.toFixed(2)})`
        : `Aucun résultat pour ${query}`,
    };
  }

  if (name === 'analyze_zone') {
    const lat = Number(args.latitude);
    const lon = Number(args.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new Error('Coordonnées WGS84 invalides pour analyze_zone.');
    }
    const placeName =
      typeof args.placeName === 'string' && args.placeName.trim()
        ? args.placeName.trim().slice(0, 120)
        : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

    const [nasaRes, weatherRes] = await Promise.allSettled([
      fetchNasaPowerAgro(lat, lon, 30),
      fetchWeatherNextForecast(lat, lon, 7),
    ]);
    const nasa = nasaRes.status === 'fulfilled' ? nasaRes.value : null;
    const weather =
      weatherRes.status === 'fulfilled'
        ? weatherRes.value
        : buildUnavailableWeatherFallback('Open-Meteo indisponible');
    const alphaearth = analyzeAlphaEarthGee(lat, lon, 2023, 2024, 2000);
    const risk = nasa ? computeHydricRisk(nasa, weather, alphaearth) : null;

    return {
      payload: {
        location: { name: placeName, latitude: lat, longitude: lon },
        risk,
        nasa_summary: nasa?.summary ?? null,
        weather_summary: weather.summary,
        alphaearth_drift: {
          mean_cosine_drift: alphaearth.mean_cosine_drift,
          p90_cosine_drift: alphaearth.p90_cosine_drift,
        },
      },
      stepSummary: risk ? `${placeName} · indice ${risk.score}/100` : `${placeName} analysé`,
    };
  }

  if (name === 'fetch_earth_science') {
    const lat = Number(args.latitude);
    const lon = Number(args.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new Error('Coordonnées WGS84 invalides pour fetch_earth_science.');
    }
    const profile = await fetchEarthScienceProfile(lat, lon);
    return {
      payload: {
        coordinates: profile.coordinates,
        soilgrids: profile.soilgrids,
        usgs_seismic: {
          status: profile.usgs_seismic.status,
          event_count: profile.usgs_seismic.event_count,
          max_magnitude: profile.usgs_seismic.max_magnitude,
          events: profile.usgs_seismic.events.slice(0, 3),
        },
        gbif_biodiversity: {
          status: profile.gbif_biodiversity.status,
          total_occurrences: profile.gbif_biodiversity.total_occurrences,
          top_species: profile.gbif_biodiversity.top_species.slice(0, 4),
        },
        copernicus_esa: profile.copernicus_esa,
      },
      stepSummary: `Sol pH ${profile.soilgrids.ph_h2o ?? 'n/d'} · ${profile.usgs_seismic.event_count} séismes · ${profile.gbif_biodiversity.total_occurrences} obs.`,
    };
  }

  if (name === 'search_spectral_indices') {
    const q = typeof args.query === 'string' ? args.query.trim().slice(0, 80) : '';
    const domain = typeof args.domain === 'string' ? args.domain.trim().slice(0, 40) : 'all';
    const result = await querySpectralIndices(q, domain, 10, 0, true);
    return {
      payload: {
        total_matched: result.total_matched,
        items: result.items.slice(0, 8).map((item) => ({
          short_name: item.short_name,
          long_name: item.long_name,
          domain: item.application_domain,
          formula: item.formula,
          sensor: item.sensor,
        })),
      },
      stepSummary: `${result.items.length} indice(s) sur ${result.total_matched} correspondances`,
    };
  }

  if (name === 'control_orbis_ui') {
    const rawActions: Array<Record<string, unknown>> = [];
    if (Boolean(args.resetZone)) {
      rawActions.push({ type: 'reset_zone' });
    }
    if (args.flyToLat !== undefined && args.flyToLon !== undefined) {
      rawActions.push({
        type: 'fly_to',
        latitude: Number(args.flyToLat),
        longitude: Number(args.flyToLon),
        placeName: typeof args.placeName === 'string' ? args.placeName : undefined,
        analyze: args.analyzeOnFly === undefined ? true : Boolean(args.analyzeOnFly),
      });
    }
    if (typeof args.basemap === 'string' && args.basemap.trim()) {
      rawActions.push({ type: 'set_basemap', basemap: args.basemap.trim() });
    }
    if (typeof args.viewMode === 'string' && args.viewMode.trim()) {
      rawActions.push({ type: 'set_view_mode', viewMode: args.viewMode.trim() });
    }
    if (typeof args.spectralIndex === 'string' && args.spectralIndex.trim()) {
      rawActions.push({
        type: 'apply_spectral_index',
        index: args.spectralIndex.trim(),
        scope: args.spectralScope === 'zone' ? 'zone' : 'map',
      });
    }
    if (typeof args.openTab === 'string' && args.openTab.trim()) {
      rawActions.push({ type: 'open_tab', tab: args.openTab.trim() });
    }
    if (rawActions.length === 0) {
      throw new Error('Aucune action UI spécifiée dans control_orbis_ui.');
    }

    const queued = enqueueAgentActions(sessionId, rawActions);
    const labelList = queued.map((a) => {
      if (a.type === 'fly_to') return `Carte → ${a.placeName || `${a.latitude}, ${a.longitude}`}`;
      if (a.type === 'apply_spectral_index') return `Indice ${a.index}`;
      if (a.type === 'set_view_mode') return `Vue ${a.viewMode.toUpperCase()}`;
      if (a.type === 'set_basemap') return `Fond ${a.basemap}`;
      if (a.type === 'open_tab') return `Onglet ${a.tab}`;
      return 'Réinitialisation';
    });
    return {
      payload: { ok: true, executed: queued },
      stepSummary: labelList.join(' · '),
      dispatchedActions: queued,
    };
  }

  throw new Error(`Outil inconnu: ${name}`);
}

export function extractInteractionText(steps: unknown): string {
  if (!Array.isArray(steps)) return '';
  const chunks: string[] = [];
  for (const item of steps) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (rec.type === 'text' && typeof rec.text === 'string' && rec.text.trim()) {
      chunks.push(rec.text.trim());
    } else if (rec.type === 'model_output' && Array.isArray(rec.content)) {
      for (const part of rec.content) {
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>;
          if (p.type === 'text' && typeof p.text === 'string' && p.text.trim()) {
            chunks.push(p.text.trim());
          }
        }
      }
    }
  }
  return chunks.join('\n\n').trim();
}

export async function runOrbisAgentTurn(
  req: OrbisAgentChatRequest
): Promise<OrbisAgentChatResponse> {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();

  if (!apiKey) {
    throw new Error('Clé serveur GEMINI_API_KEY non configurée dans Settings > Secrets.');
  }

  const message = req.message.trim().slice(0, 4000);
  if (!message) {
    throw new Error('Le message agent ne peut pas être vide.');
  }

  const sessionId = req.sessionId?.trim() || 'default';
  const history = sanitizeChatHistory(req.history, 8);
  const historyBanner =
    history.length > 0
      ? `Historique récent :\n${history
          .map((t) => `${t.role === 'user' ? 'Utilisateur' : 'Agent'}: ${t.text}`)
          .join('\n')}\n\nDemande actuelle : ${message}`
      : message;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: AGENT_CALL_TIMEOUT_MS,
      retryOptions: { attempts: 1 },
    },
  });

  const tools = buildOrbisAgentTools();
  const systemInstruction = buildOrbisAgentSystemInstruction(req.locationContext);
  const steps: AgentToolStep[] = [];
  const dispatchedActions: AgentUiAction[] = [];
  const handledCallIds = new Set<string>();
  const turnDeadline = Date.now() + AGENT_TURN_DEADLINE_MS;
  const remainingMs = () => Math.max(1_000, turnDeadline - Date.now());

  const createInteraction = (params: {
    model: string;
    input: unknown;
    previous_interaction_id?: string;
  }) => {
    const budget = Math.min(AGENT_CALL_TIMEOUT_MS, remainingMs());
    const promise = ai.interactions.create({
      model: params.model,
      input: params.input as Parameters<typeof ai.interactions.create>[0]['input'],
      system_instruction: systemInstruction,
      tools,
      ...(params.previous_interaction_id
        ? { previous_interaction_id: params.previous_interaction_id }
        : {}),
      ...(params.model === MODEL_AGENT_PRIMARY
        ? { generation_config: { thinking_level: 'minimal' } }
        : {}),
    });
    return withTimeout(
      promise,
      budget,
      `Gemini (${params.model})`,
      req.abortSignal
    );
  };

  let activeModel = MODEL_AGENT_PRIMARY;

  try {
    let interaction;
    try {
      interaction = await createInteraction({
        model: activeModel,
        input: historyBanner,
      });
    } catch (initialErr) {
      if (req.abortSignal?.aborted) throw initialErr;
      if (
        activeModel !== MODEL_AGENT_FALLBACK &&
        shouldFallbackAgentModel(initialErr) &&
        remainingMs() > 6_000
      ) {
        activeModel = MODEL_AGENT_FALLBACK;
        interaction = await createInteraction({
          model: activeModel,
          input: historyBanner,
        });
      } else {
        throw initialErr;
      }
    }

    for (let round = 0; round < MAX_AGENT_TOOL_ROUNDS; round++) {
      if (req.abortSignal?.aborted) {
        throw new Error('Requête agent annulée.');
      }

      const rawSteps = Array.isArray(interaction.steps) ? interaction.steps : [];
      const calls: Array<{
        type: 'function_call';
        id: string;
        name: string;
        arguments: Record<string, unknown>;
      }> = [];

      for (const stepItem of rawSteps) {
        if (!stepItem || typeof stepItem !== 'object') continue;
        const rec = stepItem as Record<string, unknown>;
        if (
          rec.type === 'function_call' &&
          typeof rec.id === 'string' &&
          typeof rec.name === 'string' &&
          !handledCallIds.has(rec.id)
        ) {
          handledCallIds.add(rec.id);
          calls.push({
            type: 'function_call',
            id: rec.id,
            name: rec.name,
            arguments:
              rec.arguments && typeof rec.arguments === 'object'
                ? (rec.arguments as Record<string, unknown>)
                : {},
          });
        }
      }

      if (calls.length === 0) break;

      const toolResults = await Promise.all(
        calls.map(async (call) => {
          const startedAt = Date.now();
          try {
            const toolBudget = Math.min(AGENT_TOOL_TIMEOUT_MS, remainingMs());
            const result = await withTimeout(
              executeOrbisTool(call.name, call.arguments, sessionId, req.locationContext),
              toolBudget,
              `outil ${call.name}`,
              req.abortSignal
            );
            steps.push({
              id: call.id,
              tool: call.name,
              status: 'completed',
              summary: result.stepSummary,
              durationMs: Math.max(1, Date.now() - startedAt),
            });
            if (result.dispatchedActions) {
              dispatchedActions.push(...result.dispatchedActions);
            }
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify(result.payload),
            };
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            steps.push({
              id: call.id,
              tool: call.name,
              status: 'error',
              summary: errMsg.slice(0, 140),
              durationMs: Math.max(1, Date.now() - startedAt),
            });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              is_error: true,
              result: JSON.stringify({ error: errMsg }),
            };
          }
        })
      );

      if (remainingMs() <= 3_000) {
        return {
          reply: buildAgentFallbackSummary(steps, dispatchedActions),
          model: activeModel,
          interactionId: interaction.id ?? null,
          steps,
          actions: dispatchedActions,
        };
      }

      try {
        interaction = await createInteraction({
          model: activeModel,
          previous_interaction_id: interaction.id,
          input: toolResults,
        });
      } catch (followErr) {
        if (req.abortSignal?.aborted) throw followErr;
        if (steps.length > 0 || dispatchedActions.length > 0) {
          return {
            reply: buildAgentFallbackSummary(steps, dispatchedActions),
            model: activeModel,
            interactionId: interaction.id ?? null,
            steps,
            actions: dispatchedActions,
          };
        }
        throw followErr;
      }
    }

    const reply =
      extractInteractionText(interaction.steps) ||
      buildAgentFallbackSummary(steps, dispatchedActions);

    return {
      reply,
      model: activeModel,
      interactionId: interaction.id ?? null,
      steps,
      actions: dispatchedActions,
    };
  } catch (err) {
    throw new Error(formatAssistantErrorMessage(err));
  }
}

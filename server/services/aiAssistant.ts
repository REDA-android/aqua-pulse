import { GoogleGenAI } from '@google/genai';

export type AssistantMode = 'standard' | 'fast' | 'search' | 'maps';

export interface ChatHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface AssistantLocationContext {
  placeName?: string;
  latitude?: number;
  longitude?: number;
  riskScore?: number;
  riskLevel?: string;
  riskLabel?: string;
  soilWetnessRootPct?: number | null;
  precip30dMm?: number | null;
  waterBalance7dMm?: number | null;
  spectralIndex?: string;
  soilPh?: number | null;
  soilTexture?: string;
  soilClayPct?: number | null;
  soilSandPct?: number | null;
  seismicCount?: number | null;
  maxQuakeMag?: number | null;
  biodiversityOccurrences?: number | null;
  topSpecies?: string[];
}

export interface GroundingSource {
  type: 'web' | 'maps';
  title: string;
  uri: string;
  snippet?: string;
}

export interface AssistantChatRequest {
  message: string;
  history?: ChatHistoryTurn[];
  mode?: AssistantMode;
  locationContext?: AssistantLocationContext;
}

export interface AssistantChatResponse {
  reply: string;
  model: string;
  mode: AssistantMode;
  sources: GroundingSource[];
  searchQueries: string[];
}

export const MODEL_STANDARD = 'gemini-4-hydrogen';
export const MODEL_FAST = 'gemini-3.1-flash-lite';

export function normalizeAssistantMode(raw: unknown): AssistantMode {
  if (raw === 'fast' || raw === 'search' || raw === 'maps') {
    return raw;
  }
  return 'standard';
}

const MAPS_INTENT_RE =
  /\b(barrages?|lacs?|rivi[eè]res?|fleuves?|cours d['’]eau|stations? hydrauliques?|proximit[eé]|pr[eè]s de|itin[eé]raire|adresse|localis|o[uù] se trouve|google maps)\b/i;

const SEARCH_INTENT_RE =
  /\b(actualit[eé]s?|derni[eè]res?|r[eé]cent|alertes?|s[eé]cheresse|aujourd['’]hui|2025|2026|crue|inondation|pr[eé]visions?|m[eé]t[eé]o|bulletin|niveau des barrages|google search|web)\b/i;

/**
 * Automatically routes the unified 'standard' assistant mode to the best single
 * grounding tool (Google Maps OR Google Search, never combined) based on prompt intent,
 * while preserving explicit mode selections ('fast' | 'search' | 'maps').
 */
export function resolveEffectiveAssistantMode(
  requestedMode: AssistantMode,
  message: string
): AssistantMode {
  if (requestedMode !== 'standard') {
    return requestedMode;
  }
  if (SEARCH_INTENT_RE.test(message)) {
    return 'search';
  }
  if (MAPS_INTENT_RE.test(message)) {
    return 'maps';
  }
  return 'standard';
}

export function sanitizeChatHistory(raw: unknown, maxTurns = 16): ChatHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: ChatHistoryTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === 'model' ? 'model' : rec.role === 'user' ? 'user' : null;
    const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 4000) : '';
    if (role && text) {
      cleaned.push({ role, text });
    }
  }
  return cleaned.slice(-maxTurns);
}

export function buildSystemInstruction(ctx?: AssistantLocationContext, concise = false): string {
  const lines = [
    "Tu es Orbis Copilot, un expert en observation spatiale de la Terre, sciences de la Terre (SVT, pédologie, géologie, végétation, biodiversité, hydrologie) et télédétection satellitaire (ESA Copernicus Sentinel-1/2, Microsoft Planetary Computer, NASA POWER/SMAP, Open-Meteo, SoilGrids ISRIC, USGS, GBIF, Google Earth Engine).",
    concise
      ? 'Réponds en français de manière directe, concise et actionnable (120 à 220 mots maximum).'
      : 'Réponds en français de manière claire, structurée, précise et actionnable (environ 180 à 320 mots maximum).',
    "Ne fabrique jamais de coordonnées ni d'adresses non vérifiées ; appuie-toi sur le contexte transmis ou sur les outils de recherche / cartes lorsqu'ils sont activés.",
  ];

  if (ctx && typeof ctx.latitude === 'number' && typeof ctx.longitude === 'number') {
    const locParts = [
      `Zone active : ${ctx.placeName || `${ctx.latitude.toFixed(4)}, ${ctx.longitude.toFixed(4)}`}`,
      `Coordonnées : ${ctx.latitude.toFixed(4)}, ${ctx.longitude.toFixed(4)}`,
    ];
    if (typeof ctx.riskScore === 'number') {
      locParts.push(`Indice terrain & aléas : ${ctx.riskScore}/100 (${ctx.riskLabel || ctx.riskLevel || 'N/A'})`);
    }
    if (typeof ctx.soilWetnessRootPct === 'number') {
      locParts.push(`Humidité racinaire 30j : ${ctx.soilWetnessRootPct.toFixed(1)}%`);
    }
    if (typeof ctx.precip30dMm === 'number') {
      locParts.push(`Précipitations 30j : ${ctx.precip30dMm.toFixed(1)} mm`);
    }
    if (typeof ctx.waterBalance7dMm === 'number') {
      locParts.push(`Bilan eau-sol 7j (P - ET0) : ${ctx.waterBalance7dMm.toFixed(1)} mm`);
    }
    if (ctx.spectralIndex) {
      locParts.push(`Indice spectral actif : ${ctx.spectralIndex}`);
    }
    if (typeof ctx.soilPh === 'number' || ctx.soilTexture) {
      const soilBits = [
        ctx.soilTexture ? `Texture ${ctx.soilTexture}` : null,
        typeof ctx.soilPh === 'number' ? `pH ${ctx.soilPh.toFixed(1)}` : null,
        typeof ctx.soilClayPct === 'number' ? `Argile ${ctx.soilClayPct.toFixed(0)}%` : null,
        typeof ctx.soilSandPct === 'number' ? `Sable ${ctx.soilSandPct.toFixed(0)}%` : null,
      ].filter(Boolean);
      if (soilBits.length > 0) {
        locParts.push(`Pédologie SoilGrids (0-5cm) : ${soilBits.join(', ')}`);
      }
    }
    if (typeof ctx.seismicCount === 'number') {
      const magStr =
        typeof ctx.maxQuakeMag === 'number' ? ` (max M${ctx.maxQuakeMag.toFixed(1)})` : '';
      locParts.push(`Sismicité USGS 250km/1an : ${ctx.seismicCount} séisme(s)${magStr}`);
    }
    if (typeof ctx.biodiversityOccurrences === 'number') {
      const spStr =
        ctx.topSpecies && ctx.topSpecies.length > 0
          ? ` — espèces observées : ${ctx.topSpecies.slice(0, 4).join(', ')}`
          : '';
      locParts.push(`Biodiversité GBIF : ${ctx.biodiversityOccurrences} observations${spStr}`);
    }
    lines.push(`Contexte télémétrique actuel — ${locParts.join(' | ')}.`);
  }

  return lines.join('\n');
}

export interface BuiltRequestConfig {
  model: string;
  config: Record<string, unknown>;
}

export function buildAssistantRequestConfig(
  mode: AssistantMode,
  ctx?: AssistantLocationContext
): BuiltRequestConfig {
  const systemInstruction = buildSystemInstruction(ctx, mode === 'fast');

  if (mode === 'fast') {
    return {
      model: MODEL_FAST,
      config: {
        systemInstruction,
      },
    };
  }

  if (mode === 'search') {
    return {
      model: MODEL_STANDARD,
      config: {
        systemInstruction,
        tools: [{ googleSearch: {} }],
      },
    };
  }

  if (mode === 'maps') {
    const config: Record<string, unknown> = {
      systemInstruction,
      // Strictly never combine googleMaps with googleSearch or responseSchema
      tools: [{ googleMaps: {} }],
    };

    if (
      ctx &&
      typeof ctx.latitude === 'number' &&
      Number.isFinite(ctx.latitude) &&
      typeof ctx.longitude === 'number' &&
      Number.isFinite(ctx.longitude)
    ) {
      config.toolConfig = {
        retrievalConfig: {
          latLng: {
            latitude: ctx.latitude,
            longitude: ctx.longitude,
          },
        },
      };
    }

    return {
      model: MODEL_STANDARD,
      config,
    };
  }

  return {
    model: MODEL_STANDARD,
    config: {
      systemInstruction,
    },
  };
}

export function formatAssistantErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('access_token_type_unsupported') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission_denied') ||
    lower.includes('"code":401') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return 'Clé API Gemini invalide ou expirée. Vérifiez ou renouvelez GEMINI_API_KEY dans Settings > Secrets.';
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return 'Quota Gemini temporairement atteint (429). Réessayez dans quelques instants.';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('"code":503') ||
    lower.includes('503')
  ) {
    return 'Le modèle Gemini connaît un pic de demande temporaire (503). Réessayez dans quelques secondes.';
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return 'Modèle IA temporairement indisponible sur cette région. Réessayez dans un instant.';
  }
  if (lower.includes('<!doctype') || lower.includes('unexpected token')) {
    return 'Le service IA a renvoyé une réponse temporairement indisponible. Réessayez dans quelques secondes.';
  }

  return raw.trim() || "Erreur lors de l'appel à l'assistant IA.";
}

export function extractGroundingSources(groundingMetadata: unknown): {
  sources: GroundingSource[];
  searchQueries: string[];
} {
  if (!groundingMetadata || typeof groundingMetadata !== 'object') {
    return { sources: [], searchQueries: [] };
  }

  const meta = groundingMetadata as Record<string, unknown>;
  const chunks = Array.isArray(meta.groundingChunks) ? meta.groundingChunks : [];
  const rawQueries = Array.isArray(meta.webSearchQueries) ? meta.webSearchQueries : [];
  const searchQueries = rawQueries.filter((q): q is string => typeof q === 'string' && q.trim().length > 0);

  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const rawChunk of chunks) {
    if (!rawChunk || typeof rawChunk !== 'object') continue;
    const chunk = rawChunk as Record<string, unknown>;

    if (chunk.web && typeof chunk.web === 'object') {
      const web = chunk.web as Record<string, unknown>;
      const uri = typeof web.uri === 'string' ? web.uri.trim() : '';
      const title = typeof web.title === 'string' && web.title.trim() ? web.title.trim() : uri;
      if (uri && !seen.has(uri)) {
        seen.add(uri);
        sources.push({ type: 'web', title, uri });
      }
    }

    if (chunk.maps && typeof chunk.maps === 'object') {
      const maps = chunk.maps as Record<string, unknown>;
      const uri = typeof maps.uri === 'string' ? maps.uri.trim() : '';
      const title = typeof maps.title === 'string' && maps.title.trim() ? maps.title.trim() : 'Google Maps';
      let snippet: string | undefined;

      const placeSources = maps.placeAnswerSources as Record<string, unknown> | undefined;
      if (placeSources && Array.isArray(placeSources.reviewSnippets)) {
        const firstReview = placeSources.reviewSnippets[0] as Record<string, unknown> | undefined;
        if (firstReview && typeof firstReview.content === 'string') {
          snippet = firstReview.content.slice(0, 220);
        }
      }

      if (uri && !seen.has(uri)) {
        seen.add(uri);
        sources.push({ type: 'maps', title, uri, snippet });
      }
    }
  }

  return { sources, searchQueries };
}

export async function runAssistantChat(req: AssistantChatRequest): Promise<AssistantChatResponse> {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();
  const requestedMode = normalizeAssistantMode(req.mode);
  const message = req.message.trim().slice(0, 4000);
  const history = sanitizeChatHistory(req.history);

  if (!message) {
    throw new Error('Le message ne peut pas être vide.');
  }

  const mode = resolveEffectiveAssistantMode(requestedMode, message);
  const { model, config } = buildAssistantRequestConfig(mode, req.locationContext);

  if (!apiKey) {
    throw new Error('Clé serveur GEMINI_API_KEY non configurée dans Settings > Secrets.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const contents = [
    ...history.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const isTransientOverload = (err: unknown): boolean => {
    const raw = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    return (
      raw.includes('503') ||
      raw.includes('unavailable') ||
      raw.includes('high demand') ||
      raw.includes('overloaded')
    );
  };

  const invokeModel = async (targetMode: AssistantMode, modelOverride?: string) => {
    const built = buildAssistantRequestConfig(targetMode, req.locationContext);
    const chosenModel = modelOverride || built.model;
    let lastErr: unknown;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: chosenModel,
          contents,
          config: built.config,
        });
        const reply =
          (response.text || '').trim() || 'Je n’ai pas pu formuler de réponse pour cette requête.';
        const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
        const { sources, searchQueries } = extractGroundingSources(groundingMetadata);
        return {
          reply,
          model: chosenModel,
          mode: targetMode,
          sources,
          searchQueries,
        };
      } catch (err) {
        lastErr = err;
        if (attempt === 0 && isTransientOverload(err)) {
          await sleep(700);
          continue;
        }
        throw err;
      }
    }

    throw lastErr;
  };

  try {
    return await invokeModel(mode);
  } catch (err) {
    const rawMsg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    const isAuthOrQuota =
      rawMsg.includes('401') ||
      rawMsg.includes('403') ||
      rawMsg.includes('429') ||
      rawMsg.includes('api_key_invalid') ||
      rawMsg.includes('api key not valid') ||
      rawMsg.includes('unauthenticated') ||
      rawMsg.includes('resource_exhausted');

    // If gemini-4-hydrogen experiences a transient 503 high-demand spike, fall back cleanly to gemini-3.1-flash-lite
    if (isTransientOverload(err) && model !== MODEL_FAST) {
      try {
        return await invokeModel(mode === 'maps' || mode === 'search' ? 'fast' : mode, MODEL_FAST);
      } catch (fallbackErr) {
        throw new Error(formatAssistantErrorMessage(fallbackErr));
      }
    }

    // If grounded Maps/Search fails for an unsupported location or tool argument, retry cleanly in standard mode
    if (!isAuthOrQuota && !isTransientOverload(err) && (mode === 'maps' || mode === 'search')) {
      try {
        return await invokeModel('standard');
      } catch (fallbackErr) {
        throw new Error(formatAssistantErrorMessage(fallbackErr));
      }
    }

    throw new Error(formatAssistantErrorMessage(err));
  }
}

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

export function buildSystemInstruction(ctx?: AssistantLocationContext): string {
  const lines = [
    "Tu es AQUA-PULSE Copilot, un expert en hydrologie spatiale, télédétection satellitaire (Sentinel-2, NASA SMAP, MODIS, AlphaEarth) et gestion durable de l'eau.",
    'Réponds en français de manière claire, structurée, précise et actionnable.',
    "Ne fabrique jamais de coordonnées ni d'adresses non vérifiées ; appuie-toi sur le contexte transmis ou sur les outils de recherche / cartes lorsqu'ils sont activés.",
  ];

  if (ctx && typeof ctx.latitude === 'number' && typeof ctx.longitude === 'number') {
    const locParts = [
      `Zone active : ${ctx.placeName || `${ctx.latitude.toFixed(4)}, ${ctx.longitude.toFixed(4)}`}`,
      `Coordonnées : ${ctx.latitude.toFixed(4)}, ${ctx.longitude.toFixed(4)}`,
    ];
    if (typeof ctx.riskScore === 'number') {
      locParts.push(`Risque hydrique : ${ctx.riskScore}/100 (${ctx.riskLabel || ctx.riskLevel || 'N/A'})`);
    }
    if (typeof ctx.soilWetnessRootPct === 'number') {
      locParts.push(`Humidité racinaire 30j : ${ctx.soilWetnessRootPct.toFixed(1)}%`);
    }
    if (typeof ctx.precip30dMm === 'number') {
      locParts.push(`Précipitations 30j : ${ctx.precip30dMm.toFixed(1)} mm`);
    }
    if (typeof ctx.waterBalance7dMm === 'number') {
      locParts.push(`Bilan hydrique 7j : ${ctx.waterBalance7dMm.toFixed(1)} mm`);
    }
    if (ctx.spectralIndex) {
      locParts.push(`Indice spectral actif : ${ctx.spectralIndex}`);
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
  const systemInstruction = buildSystemInstruction(ctx);

  if (mode === 'fast') {
    return {
      model: MODEL_FAST,
      config: {
        systemInstruction,
        temperature: 0.4,
        maxOutputTokens: 1024,
      },
    };
  }

  if (mode === 'search') {
    return {
      model: MODEL_STANDARD,
      config: {
        systemInstruction,
        tools: [{ googleSearch: {} }],
        temperature: 0.3,
        maxOutputTokens: 1400,
      },
    };
  }

  if (mode === 'maps') {
    const config: Record<string, unknown> = {
      systemInstruction,
      // Strictly never combine googleMaps with googleSearch or responseSchema
      tools: [{ googleMaps: {} }],
      temperature: 0.3,
      maxOutputTokens: 1400,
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
      temperature: 0.4,
      maxOutputTokens: 1400,
    },
  };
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
  const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
  const mode = normalizeAssistantMode(req.mode);
  const message = req.message.trim().slice(0, 4000);
  const history = sanitizeChatHistory(req.history);

  if (!message) {
    throw new Error('Le message ne peut pas être vide.');
  }

  const { model, config } = buildAssistantRequestConfig(mode, req.locationContext);

  if (!apiKey) {
    throw new Error('Clé serveur GEMINI_API_KEY non configurée pour l’assistant IA.');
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

  const response = await ai.models.generateContent({
    model,
    contents,
    config,
  });

  const reply = (response.text || '').trim() || 'Je n’ai pas pu formuler de réponse pour cette requête.';
  const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
  const { sources, searchQueries } = extractGroundingSources(groundingMetadata);

  return {
    reply,
    model,
    mode,
    sources,
    searchQueries,
  };
}

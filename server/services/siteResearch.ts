import { GoogleGenAI } from '@google/genai';
import { formatAssistantErrorMessage } from './aiAssistant.ts';

export type ResearchLanguage = 'fr' | 'en';

export interface SiteCitation {
  title: string;
  url: string;
  snippet?: string;
}

export interface SiteResearchRequest {
  latitude: number;
  longitude: number;
  placeName?: string;
  focusTopic?: string;
  language?: ResearchLanguage;
  telemetrySummary?: string;
}

export interface SiteResearchReport {
  placeName: string;
  latitude: number;
  longitude: number;
  language: ResearchLanguage;
  model: string;
  summary: string;
  geologicalSetting: string;
  hazardsAndMonitoring: string;
  keyFindings: string[];
  markdownReport: string;
  citations: SiteCitation[];
  searchQueries: string[];
  generatedAt: string;
}

export const SITE_RESEARCH_MODEL = 'gemini-helium';

function safeTrim(val: unknown, maxLen = 400): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

export function extractInteractionCitations(outputs: unknown): {
  citations: SiteCitation[];
  searchQueries: string[];
} {
  if (!Array.isArray(outputs)) {
    return { citations: [], searchQueries: [] };
  }

  const seenUrls = new Set<string>();
  const citations: SiteCitation[] = [];
  const querySet = new Set<string>();

  const pushCitation = (urlRaw: unknown, titleRaw?: unknown, snippetRaw?: unknown) => {
    const url = safeTrim(urlRaw, 1000);
    if (!url || !/^https?:\/\//i.test(url) || seenUrls.has(url)) return;
    seenUrls.add(url);
    const title = safeTrim(titleRaw, 220) || url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] || url;
    const snippet = safeTrim(snippetRaw, 260) || undefined;
    citations.push({ title, url, snippet });
  };

  for (const rawItem of outputs) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;

    // 1. google_search_call -> extract queries executed
    if (item.type === 'google_search_call') {
      const args = (item.arguments || item.args || {}) as Record<string, unknown>;
      if (Array.isArray(args.queries)) {
        for (const q of args.queries) {
          const qs = safeTrim(q, 180);
          if (qs) querySet.add(qs);
        }
      }
      if (typeof args.query === 'string' && args.query.trim()) {
        querySet.add(args.query.trim().slice(0, 180));
      }
    }

    // 2. google_search_result -> extract result links
    if (item.type === 'google_search_result') {
      const result = item.result;
      const results = Array.isArray(result) ? result : Array.isArray(item.results) ? item.results : [];
      for (const r of results) {
        if (!r || typeof r !== 'object') continue;
        const rec = r as Record<string, unknown>;
        pushCitation(rec.url || rec.uri || rec.link, rec.title || rec.name, rec.snippet || rec.content);
      }
    }

    // 3. text / model_output -> extract url_citation annotations
    if (Array.isArray(item.annotations)) {
      for (const rawAnn of item.annotations) {
        if (!rawAnn || typeof rawAnn !== 'object') continue;
        const ann = rawAnn as Record<string, unknown>;
        if (ann.type === 'url_citation' || ann.url || ann.uri) {
          pushCitation(ann.url || ann.uri, ann.title, ann.text || ann.snippet);
        }
      }
    }

    // 4. Nested content/parts annotations (fallback if SDK returns nested arrays)
    if (Array.isArray(item.content)) {
      const nested = extractInteractionCitations(item.content);
      for (const c of nested.citations) {
        pushCitation(c.url, c.title, c.snippet);
      }
      for (const q of nested.searchQueries) {
        querySet.add(q);
      }
    }
  }

  return {
    citations: citations.slice(0, 14),
    searchQueries: Array.from(querySet).slice(0, 8),
  };
}

export function extractInteractionText(outputs: unknown): string {
  if (!Array.isArray(outputs)) return '';
  const chunks: string[] = [];
  for (const rawItem of outputs) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    if (item.type === 'text' && typeof item.text === 'string' && item.text.trim()) {
      chunks.push(item.text.trim());
    } else if (typeof item.text === 'string' && item.text.trim() && item.type !== 'thought') {
      chunks.push(item.text.trim());
    }
  }
  return chunks.join('\n\n').trim();
}

export function parseSiteResearchReport(
  rawMarkdown: string,
  placeName: string,
  lang: ResearchLanguage
): Pick<
  SiteResearchReport,
  'summary' | 'geologicalSetting' | 'hazardsAndMonitoring' | 'keyFindings' | 'markdownReport'
> {
  const cleaned = (rawMarkdown || '').replace(/\r\n/g, '\n').trim();
  const fallbackSummary =
    lang === 'en'
      ? `Field geological and environmental synthesis for ${placeName}.`
      : `Synthèse géoscientifique et environnementale pour ${placeName}.`;

  if (!cleaned) {
    return {
      summary: fallbackSummary,
      geologicalSetting: '',
      hazardsAndMonitoring: '',
      keyFindings: [],
      markdownReport: fallbackSummary,
    };
  }

  const sections = cleaned.split(/^#{1,3}\s+/m).filter(Boolean);
  let summary = '';
  let geologicalSetting = '';
  let hazardsAndMonitoring = '';
  const keyFindings: string[] = [];

  for (const sec of sections) {
    const lines = sec.split('\n');
    const heading = (lines[0] || '').toLowerCase();
    const body = lines.slice(1).join('\n').trim();

    if (/synth|summary|résumé|overview|executive/i.test(heading)) {
      summary = body;
    } else if (/g[ée]olog|litho|pedolog|soil|sols|strat|tecton/i.test(heading)) {
      geologicalSetting = body;
    } else if (/al[ée]a|hazard|risk|risque|sism|surveil|monitor/i.test(heading)) {
      hazardsAndMonitoring = body;
    } else if (/point|finding|key|fait|cl[ée]/i.test(heading)) {
      for (const line of lines.slice(1)) {
        const m = line.trim().match(/^[-*•]\s+(.+)$/);
        if (m) keyFindings.push(m[1].trim());
      }
    }
  }

  if (keyFindings.length === 0) {
    for (const line of cleaned.split('\n')) {
      const m = line.trim().match(/^[-*•]\s+(.+)$/);
      if (m && keyFindings.length < 6) {
        keyFindings.push(m[1].trim());
      }
    }
  }

  if (!summary) {
    const firstPara = cleaned.split('\n\n').find((p) => p.trim() && !p.trim().startsWith('#'));
    summary = (firstPara || cleaned).slice(0, 650).trim();
  }

  return {
    summary,
    geologicalSetting,
    hazardsAndMonitoring,
    keyFindings: keyFindings.slice(0, 6),
    markdownReport: cleaned,
  };
}

export async function runSiteWebResearch(req: SiteResearchRequest): Promise<SiteResearchReport> {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();

  if (!apiKey) {
    throw new Error('Clé serveur GEMINI_API_KEY non configurée dans Settings > Secrets.');
  }

  const lang: ResearchLanguage = req.language === 'en' ? 'en' : 'fr';
  const placeName =
    safeTrim(req.placeName, 140) || `${req.latitude.toFixed(4)}, ${req.longitude.toFixed(4)}`;
  const focusTopic = safeTrim(req.focusTopic, 220);
  const telemetrySummary = safeTrim(req.telemetrySummary, 900);

  const prompt =
    lang === 'en'
      ? [
          `You are an Earth observation & field geology researcher preparing a verified site dossier for "${placeName}" (${req.latitude.toFixed(4)}, ${req.longitude.toFixed(4)}).`,
          focusTopic ? `Focus topic requested by user: ${focusTopic}.` : '',
          telemetrySummary ? `Measured satellite telemetry on file:\n${telemetrySummary}` : '',
          'Use Google Search to gather authoritative geological surveys, recent hazard bulletins, terrain/hydrogeological context, and scientific findings about this site.',
          'Respond strictly in English using clean markdown with these 4 exact headings:',
          '## Executive Summary',
          '## Geological Setting & Soils',
          '## Hazards & Monitoring',
          '## Key Findings',
          '- Provide 4 concise, evidence-grounded bullet points under Key Findings.',
        ]
          .filter(Boolean)
          .join('\n\n')
      : [
          `Tu es un chercheur en géosciences et télédétection spatiale préparant un dossier vérifié sur le site "${placeName}" (${req.latitude.toFixed(4)}, ${req.longitude.toFixed(4)}).`,
          focusTopic ? `Sujet prioritaire demandé : ${focusTopic}.` : '',
          telemetrySummary ? `Mesures satellitaires enregistrées sur cette zone :\n${telemetrySummary}` : '',
          'Utilise la recherche Google pour recueillir les données géologiques de référence, la lithologie, les bulletins d’aléas naturels récents et le contexte environnemental.',
          'Réponds strictement en français avec un markdown clair utilisant exactement ces 4 titres :',
          '## Synthèse générale',
          '## Contexte géologique & sols',
          '## Aléas & surveillance',
          '## Points clés',
          '- Fournis 4 puces concises appuyées sur les sources trouvées.',
        ]
          .filter(Boolean)
          .join('\n\n');

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Délai dépassé lors de la recherche web (45s).')), 45_000);
  });

  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model: SITE_RESEARCH_MODEL,
        input: prompt,
        tools: [{ type: 'google_search' }],
        store: false,
      }),
      timeoutPromise,
    ]);

    const outputs = (interaction as unknown as { outputs?: unknown }).outputs;
    const rawText = extractInteractionText(outputs);
    const { citations, searchQueries } = extractInteractionCitations(outputs);
    const parsed = parseSiteResearchReport(rawText, placeName, lang);

    return {
      placeName,
      latitude: req.latitude,
      longitude: req.longitude,
      language: lang,
      model: SITE_RESEARCH_MODEL,
      ...parsed,
      citations,
      searchQueries,
      generatedAt: new Date().toISOString(),
    };
  } catch (err) {
    throw new Error(formatAssistantErrorMessage(err));
  }
}

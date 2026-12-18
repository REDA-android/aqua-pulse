import { GoogleGenAI } from '@google/genai';

export interface VectorDiagramLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  fontSize?: number;
  color?: string;
}

export interface VectorDiagramLayer {
  id: string;
  name: string;
  visible: boolean;
  color: string;
  opacity: number;
  elementsSvg: string;
  labels: VectorDiagramLabel[];
}

export interface VectorDiagramDocument {
  title: string;
  subtitle: string;
  width: number;
  height: number;
  model: string;
  layers: VectorDiagramLayer[];
  svg: string;
  generatedAt: string;
}

export interface VectorDiagramRequest {
  latitude: number;
  longitude: number;
  placeName?: string;
  language?: 'fr' | 'en';
  elevationM?: number | null;
  soilPh?: number | null;
  soilTexture?: string | null;
  clayPct?: number | null;
  sandPct?: number | null;
  siltPct?: number | null;
  seismicCount?: number | null;
  maxQuakeMag?: number | null;
  wetnessPct?: number | null;
  spectralIndex?: string | null;
}

interface GeologicalEnrichment {
  upperStratum: string;
  middleStratum: string;
  basementStratum: string;
  upperColor: string;
  middleColor: string;
  basementColor: string;
  hasActiveFault: boolean;
  summaryNote: string;
  model: string;
}

const GEMINI_FREE_VECTOR_MODEL = 'gemini-helium';

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampHex(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim();
  }
  return fallback;
}

function sanitizeLabel(raw: unknown, fallback: string, maxLen = 48): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.replace(/[<>]/g, '').trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

export function buildDeterministicEnrichment(req: VectorDiagramRequest): GeologicalEnrichment {
  const lang = req.language === 'en' ? 'en' : 'fr';
  const clay = typeof req.clayPct === 'number' ? req.clayPct : 25;
  const sand = typeof req.sandPct === 'number' ? req.sandPct : 42;
  const quakes = typeof req.seismicCount === 'number' ? req.seismicCount : 0;

  const upperStratum =
    lang === 'en'
      ? sand >= 55
        ? 'Alluvial Sand & Regolith'
        : clay >= 35
        ? 'Clay-Rich Pedosol Horizon'
        : 'Loamy Surface Cover'
      : sand >= 55
      ? 'Sables alluviaux & régolithe'
      : clay >= 35
      ? 'Horizon argilo-limoneux'
      : 'Couverture pédologique mixte';

  const middleStratum =
    lang === 'en'
      ? 'Fractured Sedimentary / Carbonate Unit'
      : 'Unité sédimentaire & carbonatée fissurée';

  const basementStratum =
    lang === 'en' ? 'Crystalline Bedrock Basement' : 'Socle cristallin profond';

  return {
    upperStratum,
    middleStratum,
    basementStratum,
    upperColor: sand >= 55 ? '#d97706' : '#0ea5e9',
    middleColor: '#6366f1',
    basementColor: '#334155',
    hasActiveFault: quakes > 0,
    summaryNote:
      lang === 'en'
        ? req.soilTexture || 'Multi-sensor profile'
        : req.soilTexture || 'Coupe multi-capteurs',
    model: 'deterministic-geophysics',
  };
}

async function tryEnrichWithGemini(req: VectorDiagramRequest): Promise<GeologicalEnrichment> {
  const base = buildDeterministicEnrichment(req);
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();
  if (!apiKey) return base;

  const lang = req.language === 'en' ? 'English' : 'French';
  const prompt = [
    `Return strict JSON (no markdown) describing realistic shallow geological cross-section strata for ${req.placeName || 'site'} (${req.latitude.toFixed(3)}, ${req.longitude.toFixed(3)}).`,
    `Language for stratum labels: ${lang}.`,
    `Measured context: elevation=${req.elevationM ?? 'unknown'}m, texture=${req.soilTexture ?? 'unknown'}, clay=${req.clayPct ?? '?'}%, sand=${req.sandPct ?? '?'}%, earthquakes_250km=${req.seismicCount ?? 0}.`,
    `JSON keys: {"upperStratum":"<=34 chars","middleStratum":"<=34 chars","basementStratum":"<=34 chars","upperColor":"#hex","middleColor":"#hex","basementColor":"#hex","hasActiveFault":boolean,"summaryNote":"<=38 chars"}.`,
  ].join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('vector-enrich-timeout')), 12_000)
    );

    const interaction = await Promise.race([
      ai.interactions.create({
        model: GEMINI_FREE_VECTOR_MODEL,
        input: prompt,
        store: false,
      }),
      timeout,
    ]);

    const outputs = (interaction as unknown as { outputs?: unknown }).outputs;
    let rawText = '';
    if (Array.isArray(outputs)) {
      for (const out of outputs) {
        if (out && typeof out === 'object' && typeof (out as { text?: unknown }).text === 'string') {
          rawText += (out as { text: string }).text;
        }
      }
    }

    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return base;
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    return {
      upperStratum: sanitizeLabel(parsed.upperStratum, base.upperStratum, 38),
      middleStratum: sanitizeLabel(parsed.middleStratum, base.middleStratum, 38),
      basementStratum: sanitizeLabel(parsed.basementStratum, base.basementStratum, 38),
      upperColor: clampHex(parsed.upperColor, base.upperColor),
      middleColor: clampHex(parsed.middleColor, base.middleColor),
      basementColor: clampHex(parsed.basementColor, base.basementColor),
      hasActiveFault:
        typeof parsed.hasActiveFault === 'boolean' ? parsed.hasActiveFault : base.hasActiveFault,
      summaryNote: sanitizeLabel(parsed.summaryNote, base.summaryNote, 42),
      model: GEMINI_FREE_VECTOR_MODEL,
    };
  } catch {
    return base;
  }
}

export function serializeLayersToSvg(doc: Omit<VectorDiagramDocument, 'svg'>): string {
  const layerGroups = doc.layers
    .filter((l) => l.visible)
    .map((layer) => {
      const safeOpacity = Number.isFinite(layer.opacity)
        ? Math.max(0.05, Math.min(1, layer.opacity))
        : 1;
      const labelNodes = layer.labels
        .map(
          (lbl) =>
            `<text data-label-id="${escapeXml(lbl.id)}" x="${lbl.x}" y="${lbl.y}" fill="${escapeXml(
              lbl.color || '#f8fafc'
            )}" font-size="${lbl.fontSize || 13}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600">${escapeXml(
              lbl.text
            )}</text>`
        )
        .join('');
      return `<g data-layer-id="${escapeXml(layer.id)}" data-layer-name="${escapeXml(
        layer.name
      )}" opacity="${safeOpacity}" style="color:${escapeXml(layer.color)}">${
        layer.elementsSvg
      }${labelNodes}</g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${doc.width} ${doc.height}" width="100%" height="100%" role="img" aria-label="${escapeXml(
    doc.title
  )}">
<rect width="${doc.width}" height="${doc.height}" rx="16" fill="#070d1a"/>
${layerGroups}
</svg>`;
}

export async function generateGeologicalVectorDiagram(
  req: VectorDiagramRequest
): Promise<VectorDiagramDocument> {
  const enrichment = await tryEnrichWithGemini(req);
  const lang = req.language === 'en' ? 'en' : 'fr';
  const placeName =
    sanitizeLabel(req.placeName, `${req.latitude.toFixed(3)}, ${req.longitude.toFixed(3)}`, 44);
  const elev = typeof req.elevationM === 'number' && Number.isFinite(req.elevationM) ? req.elevationM : 320;
  const wet = typeof req.wetnessPct === 'number' && Number.isFinite(req.wetnessPct) ? req.wetnessPct : 42;
  const quakes = typeof req.seismicCount === 'number' ? req.seismicCount : 0;

  // Parametric surface relief modulation based on elevation & moisture
  const hillAmp = Math.min(44, Math.max(12, Math.round((elev % 900) / 22) + 14));
  const crestY = Math.max(105, 165 - hillAmp);
  const waterY = Math.round(255 - (Math.max(5, Math.min(95, wet)) / 100) * 55);

  const surfacePath = `M 40 165 C 160 ${crestY}, 290 ${185 - Math.round(hillAmp * 0.4)}, 420 ${crestY + 12} C 550 ${crestY - 8}, 670 178, 760 158`;
  const upperPolygon = `${surfacePath} L 760 250 L 40 250 Z`;
  const middlePolygon = `M 40 250 Q 250 236 420 258 T 760 244 L 760 345 Q 520 356 380 340 T 40 348 Z`;
  const basementPolygon = `M 40 348 Q 220 335 380 340 T 760 345 L 760 432 L 40 432 Z`;
  const waterCurve = `M 40 ${waterY} Q 240 ${waterY + 14} 440 ${waterY - 6} T 760 ${waterY + 4}`;
  const faultTrace = `M 455 138 L 430 248 L 402 346 L 382 432`;

  const layers: VectorDiagramLayer[] = [
    {
      id: 'sky-grid',
      name: lang === 'en' ? 'Elevation & Grid' : 'Grille & Repères',
      visible: true,
      color: '#38bdf8',
      opacity: 0.75,
      elementsSvg: [
        '<g stroke="currentColor" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="4 4">',
        '<line x1="40" y1="120" x2="760" y2="120"/>',
        '<line x1="40" y1="220" x2="760" y2="220"/>',
        '<line x1="40" y1="320" x2="760" y2="320"/>',
        '<line x1="40" y1="420" x2="760" y2="420"/>',
        '<line x1="40" y1="88" x2="40" y2="432"/>',
        '<line x1="760" y1="88" x2="760" y2="432"/>',
        '</g>',
      ].join(''),
      labels: [
        {
          id: 'lbl-title',
          text: `${placeName} (${req.latitude.toFixed(2)}°, ${req.longitude.toFixed(2)}°)`,
          x: 42,
          y: 44,
          fontSize: 16,
          color: '#f8fafc',
        },
        {
          id: 'lbl-scale',
          text: `${lang === 'en' ? 'Elevation' : 'Altitude'} ~${Math.round(elev)} m · ${enrichment.summaryNote}`,
          x: 42,
          y: 66,
          fontSize: 12,
          color: '#94a3b8',
        },
      ],
    },
    {
      id: 'strata',
      name: lang === 'en' ? 'Lithological Strata' : 'Strates Géologiques',
      visible: true,
      color: enrichment.middleColor,
      opacity: 0.92,
      elementsSvg: [
        `<path d="${upperPolygon}" fill="${enrichment.upperColor}" fill-opacity="0.34" stroke="${enrichment.upperColor}" stroke-width="1.4"/>`,
        `<path d="${middlePolygon}" fill="currentColor" fill-opacity="0.34" stroke="currentColor" stroke-width="1.5"/>`,
        `<path d="${basementPolygon}" fill="${enrichment.basementColor}" fill-opacity="0.82" stroke="#64748b" stroke-width="1.4"/>`,
      ].join(''),
      labels: [
        {
          id: 'lbl-stratum-upper',
          text: `A · ${enrichment.upperStratum}`,
          x: 58,
          y: 224,
          fontSize: 12,
          color: '#fde68a',
        },
        {
          id: 'lbl-stratum-mid',
          text: `B · ${enrichment.middleStratum}`,
          x: 58,
          y: 306,
          fontSize: 12,
          color: '#c7d2fe',
        },
        {
          id: 'lbl-stratum-base',
          text: `C · ${enrichment.basementStratum}`,
          x: 58,
          y: 396,
          fontSize: 12,
          color: '#cbd5e1',
        },
      ],
    },
    {
      id: 'topography',
      name: lang === 'en' ? 'Surface Topography' : 'Relief & Topographie',
      visible: true,
      color: '#34d399',
      opacity: 1,
      elementsSvg: `<path d="${surfacePath}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>`,
      labels: [
        {
          id: 'lbl-surface',
          text: `${lang === 'en' ? 'Surface' : 'Surface'} (${req.spectralIndex || 'NDWI'})`,
          x: 540,
          y: Math.max(96, crestY - 12),
          fontSize: 12,
          color: '#6ee7b7',
        },
      ],
    },
    {
      id: 'tectonic-water',
      name: lang === 'en' ? 'Aquifer & Faults' : 'Nappe & Failles',
      visible: true,
      color: '#38bdf8',
      opacity: 0.95,
      elementsSvg: [
        `<path d="${waterCurve}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="8 5"/>`,
        enrichment.hasActiveFault || quakes > 0
          ? `<path d="${faultTrace}" fill="none" stroke="#fb7185" stroke-width="2.6" stroke-dasharray="6 3"/>`
          : `<path d="${faultTrace}" fill="none" stroke="#fb7185" stroke-opacity="0.35" stroke-width="1.6" stroke-dasharray="3 5"/>`,
      ].join(''),
      labels: [
        {
          id: 'lbl-water',
          text: `${lang === 'en' ? 'Soil moisture' : 'Saturation'} ${Math.round(wet)}%`,
          x: 560,
          y: Math.max(198, waterY - 10),
          fontSize: 11.5,
          color: '#7dd3fc',
        },
        {
          id: 'lbl-fault',
          text:
            quakes > 0
              ? `${lang === 'en' ? 'Fault zone' : 'Zone faillée'} (${quakes} USGS)`
              : lang === 'en'
              ? 'Structural lineament'
              : 'Linéament structural',
          x: 452,
          y: 332,
          fontSize: 11.5,
          color: '#fda4af',
        },
      ],
    },
    {
      id: 'annotations',
      name: lang === 'en' ? 'Field Callouts' : 'Annotations Terrain',
      visible: true,
      color: '#f59e0b',
      opacity: 1,
      elementsSvg: `<circle cx="420" cy="${crestY + 12}" r="6" fill="currentColor" stroke="#070d1a" stroke-width="2"/>`,
      labels: [
        {
          id: 'lbl-probe',
          text:
            typeof req.soilPh === 'number'
              ? `pH ${req.soilPh.toFixed(1)} · W–E Profile`
              : 'Orbis W–E Section',
          x: 340,
          y: 458,
          fontSize: 11.5,
          color: '#fcd34d',
        },
      ],
    },
  ];

  const baseDoc: Omit<VectorDiagramDocument, 'svg'> = {
    title:
      lang === 'en'
        ? `Geological Cross-Section — ${placeName}`
        : `Coupe Géologique — ${placeName}`,
    subtitle: `${req.latitude.toFixed(4)}°, ${req.longitude.toFixed(4)}°`,
    width: 800,
    height: 480,
    model: enrichment.model,
    layers,
    generatedAt: new Date().toISOString(),
  };

  return {
    ...baseDoc,
    svg: serializeLayersToSvg(baseDoc),
  };
}

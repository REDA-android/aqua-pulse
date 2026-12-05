import { GoogleGenAI, Type } from '@google/genai';
import { formatAssistantErrorMessage } from './aiAssistant.ts';

export const ALLOWED_DOCUMENT_MIMES: ReadonlySet<string> = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'application/json',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024; // 20 MB

export function getGeminiApiKey(): string {
  const key = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();
  if (!key) {
    throw new Error('Clé serveur GEMINI_API_KEY non configurée dans Settings > Secrets.');
  }
  return key;
}

export function createStandardAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: getGeminiApiKey(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function createDecisionsAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: getGeminiApiKey(),
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

/**
 * Pure cosine similarity between two equal-length numeric embedding vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) continue;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 0) return 0;
  return dot / denom;
}

export interface SemanticCandidate {
  id: string;
  title: string;
  text: string;
  meta?: string;
}

export interface SemanticRankedCandidate extends SemanticCandidate {
  similarity: number;
}

export function rankCandidatesByEmbedding(
  queryVec: number[],
  candidates: Array<SemanticCandidate & { vector: number[] }>
): SemanticRankedCandidate[] {
  return candidates
    .map((c) => ({
      id: c.id,
      title: c.title,
      text: c.text,
      meta: c.meta,
      similarity: Number(cosineSimilarity(queryVec, c.vector).toFixed(4)),
    }))
    .sort((a, b) => b.similarity - a.similarity);
}

export async function semanticMatchWithEmbeddings(params: {
  query: string;
  candidates: SemanticCandidate[];
}): Promise<{
  query: string;
  model: string;
  ranked: SemanticRankedCandidate[];
}> {
  const query = params.query.trim().slice(0, 1500);
  if (!query) {
    throw new Error('La requête sémantique est vide.');
  }
  const candidates = params.candidates
    .filter((c) => c && typeof c.id === 'string' && typeof c.text === 'string' && c.text.trim())
    .slice(0, 24);
  if (candidates.length === 0) {
    throw new Error('Fournissez au moins un élément candidat à classer.');
  }

  const ai = createStandardAiClient();
  const model = 'gemini-embedding-2';

  try {
    const texts = [query, ...candidates.map((c) => `${c.title}\n${c.text}`.slice(0, 2000))];
    const vectors = await Promise.all(
      texts.map(async (t) => {
        const res = await ai.models.embedContent({
          model,
          contents: t,
        });
        const vec = res.embeddings?.[0]?.values ?? (res as any).embedding?.values;
        if (!Array.isArray(vec) || vec.length === 0) {
          throw new Error('Réponse embedding vide.');
        }
        return vec;
      })
    );

    const queryVec = vectors[0];
    const ranked = rankCandidatesByEmbedding(
      queryVec,
      candidates.map((c, idx) => ({ ...c, vector: vectors[idx + 1] }))
    );

    return { query, model, ranked };
  } catch (err) {
    throw new Error(formatAssistantErrorMessage(err));
  }
}

export interface DecisionEvaluationRequest {
  preset: 'hydric_triage' | 'scientific_relevance' | 'custom';
  inputText: string;
  customQuestion?: string;
  customType?: 'noul' | 'choice' | 'score';
  choiceOptions?: Record<string, string>;
  scoreRubric?: string[];
}

export interface DecisionEvaluationResponse {
  model: string;
  preset: string;
  answers: Record<string, unknown>;
}

export async function evaluateDecisionWithGemini(
  req: DecisionEvaluationRequest
): Promise<DecisionEvaluationResponse> {
  const inputText = req.inputText.trim().slice(0, 12000);
  if (!inputText) {
    throw new Error("Le texte ou contexte d'entrée à évaluer est vide.");
  }

  const ai = createDecisionsAiClient();
  let questions: Record<string, any>;

  if (req.preset === 'hydric_triage') {
    questions = {
      urgent_hydric_alert: {
        type: 'noul',
        instructions:
          'Does this field report or telemetry reading indicate an acute hydric crisis, flood hazard, or crop drought emergency requiring immediate operational action?',
        criteria: {
          true_description:
            'Severe deficit, flood warning, extreme heatwave/ET0 shock, or critical soil moisture stress.',
          false_description: 'Normal seasonal variation, stable reserves, or non-urgent observation.',
        },
      },
      operational_domain: {
        type: 'choice',
        instructions: 'Which specialist workflow should handle this record?',
        criteria: {
          hydrology_irrigation: 'Water balance, reservoirs, irrigation scheduling, drought.',
          remote_sensing_gee: 'Spectral indices, Sentinel-2/1 tiles, Earth Engine scripts.',
          cheminformatics_lab: 'Molecules, mass spectrometry adducts, chemical assays.',
          climate_weather: 'Extreme weather alerts, storms, temperature or wind hazards.',
        },
      },
      action_priority_score: {
        type: 'score',
        instructions: 'Rate operational urgency on an ordered scale from routine to critical.',
        criteria: [
          'Routine monitoring only',
          'Low priority follow-up within 7 days',
          'Moderate anomaly requiring verification',
          'High risk requiring intervention within 48h',
          'Critical emergency requiring immediate response',
        ],
      },
    };
  } else if (req.preset === 'scientific_relevance') {
    questions = {
      high_impact_evidence: {
        type: 'noul',
        instructions:
          'Does this abstract or record provide quantitative empirical data, reproducible methodology, or direct environmental/chemical applicability?',
        criteria: {
          true_description: 'Contains quantitative metrics, validated datasets, or concrete experimental protocols.',
          false_description: 'Purely speculative commentary or unrelated topic.',
        },
      },
      research_track: {
        type: 'choice',
        instructions: 'Classify the primary scientific discipline of this input.',
        criteria: {
          earth_observation: 'Satellite remote sensing, hydrology, meteorology, climate.',
          cheminformatics_ms: 'Drug discovery, ADMET, molecular docking, MS/MS or adducts.',
          biomed_trials: 'Clinical trials, epidemiology, biomedical preprints.',
          software_dataset: 'Open-source toolkits, code repositories, curated datasets.',
        },
      },
      rigor_rubric: {
        type: 'score',
        instructions: 'Rate methodological clarity and actionable scientific signal.',
        criteria: [
          'Unclear or off-topic',
          'Preliminary concept with limited data',
          'Relevant observational evidence',
          'Strong quantitative methodology',
          'Landmark reproducible reference',
        ],
      },
    };
  } else {
    const qText = (req.customQuestion || '').trim().slice(0, 600);
    if (!qText) {
      throw new Error('Une question d’évaluation est requise pour le mode personnalisé.');
    }
    if (req.customType === 'choice') {
      const entries = Object.entries(req.choiceOptions || {}).filter(
        ([k, v]) => /^[A-Za-z0-9_-]{1,40}$/.test(k) && typeof v === 'string'
      );
      if (entries.length < 2) {
        throw new Error('Fournissez au moins 2 options valides pour une décision de type choice.');
      }
      questions = {
        custom_choice: {
          type: 'choice',
          instructions: qText,
          criteria: Object.fromEntries(entries),
        },
      };
    } else if (req.customType === 'score') {
      const rubric = (req.scoreRubric || [])
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);
      if (rubric.length < 2) {
        throw new Error('Fournissez au moins 2 niveaux de barème pour une décision score.');
      }
      questions = {
        custom_score: {
          type: 'score',
          instructions: qText,
          criteria: rubric,
        },
      };
    } else {
      questions = {
        custom_noul: {
          type: 'noul',
          instructions: qText,
        },
      };
    }
  }

  try {
    const result = await ai.decisions.create({
      model: 'gemini-decision-1',
      input: inputText,
      questions,
    });
    if (!result.answers) {
      throw new Error("Le moteur Decisions n'a renvoyé aucune réponse (contenu filtré ou vide).");
    }
    return {
      model: 'gemini-decision-1',
      preset: req.preset,
      answers: result.answers as Record<string, unknown>,
    };
  } catch (err) {
    throw new Error(formatAssistantErrorMessage(err));
  }
}

export function inferDocumentMimeType(filename: string, providedMime?: string): string {
  const cleanMime = (providedMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_DOCUMENT_MIMES.has(cleanMime)) return cleanMime;
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xlsx'))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.pptx'))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  throw new Error(
    'Format non supporté. Formats acceptés : PDF, DOCX, XLSX, PPTX, CSV, TXT, JSON, PNG, JPEG, WEBP.'
  );
}

export function validateDocumentUpload(params: {
  filename: string;
  mimeType?: string;
  base64Data: string;
}): { mimeType: string; buffer: Buffer } {
  const filename = params.filename.trim() || 'document';
  const mimeType = inferDocumentMimeType(filename, params.mimeType);
  const rawB64 = params.base64Data.includes(',')
    ? params.base64Data.split(',').slice(1).join(',')
    : params.base64Data;
  const buffer = Buffer.from(rawB64.trim(), 'base64');
  if (buffer.byteLength === 0) {
    throw new Error('Le fichier envoyé est vide.');
  }
  if (buffer.byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error('Le fichier dépasse la limite de 20 Mo.');
  }
  return { mimeType, buffer };
}

export interface DocumentAnalysisResponse {
  filename: string;
  mimeType: string;
  model: string;
  summary: string;
  keyMetrics: Array<{ label: string; value: string }>;
  extractedMolecules: Array<{
    name: string;
    formula?: string;
    smilesOrIdentifier?: string;
    context?: string;
  }>;
  answer: string;
}

export async function analyzeUploadedDocument(params: {
  filename: string;
  mimeType?: string;
  base64Data: string;
  question?: string;
  extractMolecules?: boolean;
}): Promise<DocumentAnalysisResponse> {
  const { mimeType, buffer } = validateDocumentUpload({
    filename: params.filename,
    mimeType: params.mimeType,
    base64Data: params.base64Data,
  });

  const ai = createStandardAiClient();
  const question = (params.question || '').trim().slice(0, 1000);

  const instruction = [
    `Analyse ce document (${params.filename}, type ${mimeType}) avec rigueur scientifique en français.`,
    'Fournis : 1) Un résumé exécutif fidèle au document, 2) Les métriques clés/chiffres extraits, 3) Les entités chimiques / molécules / formules / SMILES mentionnés (Doc2Mol) si présents.',
    question
      ? `4) Réponds précisément à la question utilisateur suivante en te fondant uniquement sur le document : "${question}"`
      : '4) Liste les points d’action ou recommandations principales issues du document dans le champ answer.',
  ].join('\n');

  try {
    let filePart: Record<string, unknown>;
    let uploadedFileName: string | null = null;

    if (buffer.byteLength > 8 * 1024 * 1024) {
      const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
      const uploaded = await ai.files.upload({
        file: blob,
        config: { mimeType, displayName: params.filename.slice(0, 100) },
      });
      uploadedFileName = uploaded.name ?? null;
      filePart = {
        fileData: {
          fileUri: uploaded.uri,
          mimeType: uploaded.mimeType || mimeType,
        },
      };
    } else {
      filePart = {
        inlineData: {
          data: buffer.toString('base64'),
          mimeType,
        },
      };
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [filePart as any, { text: instruction }],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              keyMetrics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    value: { type: Type.STRING },
                  },
                  required: ['label', 'value'],
                },
              },
              extractedMolecules: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    formula: { type: Type.STRING },
                    smilesOrIdentifier: { type: Type.STRING },
                    context: { type: Type.STRING },
                  },
                  required: ['name'],
                },
              },
              answer: { type: Type.STRING },
            },
            required: ['summary', 'keyMetrics', 'extractedMolecules', 'answer'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}') as Partial<DocumentAnalysisResponse>;
      return {
        filename: params.filename,
        mimeType,
        model: 'gemini-4-hydrogen',
        summary: parsed.summary || 'Document analysé.',
        keyMetrics: Array.isArray(parsed.keyMetrics) ? parsed.keyMetrics.slice(0, 12) : [],
        extractedMolecules: Array.isArray(parsed.extractedMolecules)
          ? parsed.extractedMolecules.slice(0, 12)
          : [],
        answer: parsed.answer || '',
      };
    } finally {
      if (uploadedFileName) {
        ai.files.delete({ name: uploadedFileName }).catch(() => {});
      }
    }
  } catch (err) {
    throw new Error(formatAssistantErrorMessage(err));
  }
}

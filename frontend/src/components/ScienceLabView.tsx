import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Download,
  ExternalLink,
  GitBranch,
  Loader2,
  Scale,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  evaluateDecision,
  rankSemanticMatches,
  searchLiterature,
} from '../services/api';
import {
  AnalysisResponse,
  CuratedItemDoc,
  CuratedKind,
  DecisionEvaluationResponse,
  LiteratureSource,
  ScientificWorkItem,
  SemanticRankedCandidate,
} from '../types';
import { CheminformaticsPanel } from './CheminformaticsPanel';
import { SiteResearchPanel } from './SiteResearchPanel';
import { EditableVectorLayersPanel } from './EditableVectorLayersPanel';
import { useLanguage } from '../contexts/LanguageContext';
import { buildLabDatasetFilename } from '../config/brand';

export type LabSectionId = 'research' | 'vector' | 'literature' | 'chem' | 'curator';

interface Props {
  analysis: AnalysisResponse | null;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  activeSpectralIndex?: string;
  activeSection?: LabSectionId;
  onChangeSection?: (section: LabSectionId) => void;
  isSignedIn: boolean;
  curatedItems: CuratedItemDoc[];
  onRequireSignIn: () => Promise<void>;
  onCurateItem: (item: {
    idHint?: string;
    kind: CuratedKind;
    title: string;
    source: string;
    summary?: string;
    referenceUrl?: string;
    identifier?: string;
  }) => Promise<void>;
  onDeleteCuratedItem: (itemId: string) => Promise<void>;
}

const LITERATURE_SOURCES: Array<{ id: LiteratureSource | 'all'; label: string }> = [
  { id: 'all', label: 'Toutes revues' },
  { id: 'openalex', label: 'OpenAlex' },
  { id: 'arxiv', label: 'arXiv' },
  { id: 'europepmc', label: 'Europe PMC' },
  { id: 'biorxiv', label: 'bioRxiv' },
  { id: 'trials', label: 'ClinicalTrials' },
  { id: 'github', label: 'GitHub Code' },
];

export const ScienceLabView: React.FC<Props> = React.memo(
  ({
    analysis,
    selectedCoords,
    activeSpectralIndex,
    activeSection,
    onChangeSection,
    isSignedIn,
    curatedItems,
    onRequireSignIn,
    onCurateItem,
    onDeleteCuratedItem,
  }) => {
    const { t } = useLanguage();
    const [internalSection, setInternalSection] = useState<LabSectionId>('research');
    const labSection = activeSection ?? internalSection;
    const setLabSection = (section: LabSectionId) => {
      setInternalSection(section);
      onChangeSection?.(section);
    };

    // Literature, Trials & GitHub state
    const [litQuery, setLitQuery] = useState('');
    const [litSource, setLitSource] = useState<LiteratureSource | 'all'>('all');
    const [litLoading, setLitLoading] = useState(false);
    const [litError, setLitError] = useState<string | null>(null);
    const [litWarnings, setLitWarnings] = useState<string[]>([]);
    const [litItems, setLitItems] = useState<ScientificWorkItem[]>([]);
    const [curatedMark, setCuratedMark] = useState<Record<string, boolean>>({});

    // Semantic Embedding re-rank state (gemini-embedding-2)
    const [semanticFocus, setSemanticFocus] = useState('');
    const [rankingBusy, setRankingBusy] = useState(false);
    const [rankedMap, setRankedMap] = useState<Record<string, number>>({});

    // Decisions triage state on a selected item
    const [triagingId, setTriagingId] = useState<string | null>(null);
    const [triageResults, setTriageResults] = useState<Record<string, DecisionEvaluationResponse>>({});

    // Dataset Curator filter
    const [curatorFilter, setCuratorFilter] = useState<CuratedKind | 'all'>('all');

    const defaultSuggestions = useMemo(() => {
      const place = analysis?.location.name?.split(',')[0];
      return [
        place ? `hydrology drought remote sensing ${place}` : 'Sentinel-2 NDWI soil moisture drought',
        'pesticide water contamination adsorption',
        'evapotranspiration climate forecast',
      ];
    }, [analysis?.location.name]);

    const handleSearchLiterature = async (overrideQuery?: string) => {
      const q = (overrideQuery ?? litQuery).trim();
      if (q.length < 2 || litLoading) return;
      if (overrideQuery) setLitQuery(overrideQuery);
      setLitLoading(true);
      setLitError(null);
      setLitWarnings([]);
      setRankedMap({});
      try {
        const res = await searchLiterature({ query: q, source: litSource, limit: 6 });
        setLitItems(res.items);
        setLitWarnings(res.warnings);
        if (res.items.length === 0) {
          setLitError('Aucun résultat trouvé sur les bases interrogées.');
        }
      } catch (err: any) {
        setLitError(err?.message || 'Recherche scientifique impossible.');
      } finally {
        setLitLoading(false);
      }
    };

    const handleSemanticRerank = async () => {
      if (litItems.length === 0 || rankingBusy) return;
      const focus = (semanticFocus.trim() || litQuery.trim()).slice(0, 400);
      if (!focus) return;
      setRankingBusy(true);
      setLitError(null);
      try {
        const res = await rankSemanticMatches({
          query: focus,
          candidates: litItems.slice(0, 18).map((item) => ({
            id: item.id,
            title: item.title,
            text: `${item.venue} ${item.abstract || ''}`.trim() || item.title,
          })),
        });
        const scoreById: Record<string, number> = {};
        const orderIndex: Record<string, number> = {};
        res.ranked.forEach((r: SemanticRankedCandidate, idx: number) => {
          scoreById[r.id] = r.similarity;
          orderIndex[r.id] = idx;
        });
        setRankedMap(scoreById);
        setLitItems((prev) =>
          [...prev].sort(
            (a, b) => (orderIndex[a.id] ?? 999) - (orderIndex[b.id] ?? 999)
          )
        );
      } catch (err: any) {
        setLitError(err?.message || 'Classement par embeddings indisponible.');
      } finally {
        setRankingBusy(false);
      }
    };

    const handleDecisionTriageItem = async (item: ScientificWorkItem) => {
      if (triagingId) return;
      setTriagingId(item.id);
      try {
        const res = await evaluateDecision({
          preset: 'scientific_relevance',
          inputText: `${item.title}\nSource: ${item.venue}\n${item.abstract || ''}`,
        });
        setTriageResults((prev) => ({ ...prev, [item.id]: res }));
      } catch (err: any) {
        setLitError(err?.message || 'Évaluation Decisions indisponible.');
      } finally {
        setTriagingId(null);
      }
    };

    const handleCurateWork = async (item: ScientificWorkItem) => {
      if (!isSignedIn) {
        await onRequireSignIn();
        return;
      }
      const kind: CuratedKind =
        item.source === 'trials'
          ? 'trial'
          : item.source === 'github'
          ? 'github'
          : 'literature';
      await onCurateItem({
        idHint: `work_${item.source}_${item.id.slice(-24)}`,
        kind,
        title: item.title,
        source: item.venue || item.source,
        summary: item.abstract,
        referenceUrl: item.url,
        identifier: item.doi || item.id,
      });
      setCuratedMark((prev) => ({ ...prev, [item.id]: true }));
    };

    const filteredCurated = curatedItems.filter(
      (c) => curatorFilter === 'all' || c.kind === curatorFilter
    );

    const exportCuratedData = (format: 'json' | 'csv') => {
      if (filteredCurated.length === 0) return;
      let content = '';
      let mime = 'application/json';
      let ext = 'json';
      if (format === 'json') {
        content = JSON.stringify(filteredCurated, null, 2);
      } else {
        mime = 'text/csv;charset=utf-8';
        ext = 'csv';
        const esc = (v?: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows = [
          'id,kind,source,title,identifier,referenceUrl,summary',
          ...filteredCurated.map((c) =>
            [c.id, c.kind, c.source, c.title, c.identifier, c.referenceUrl, c.summary]
              .map(esc)
              .join(',')
          ),
        ];
        content = rows.join('\n');
      }
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildLabDatasetFilename(Date.now(), ext);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    return (
      <section aria-label="Studio Géosciences, Recherche Web & Diagrammes Vectoriels" className="space-y-3">
        {/* Top Lab Navigation (5 responsive clean typography tabs) */}
        <div
          className="orbis-section !rounded-xl grid grid-cols-5 gap-1 p-1"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            data-testid="lab-tab-research"
            aria-selected={labSection === 'research'}
            onClick={() => setLabSection('research')}
            className={`h-8 px-1.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center whitespace-nowrap truncate transition-colors ${
              labSection === 'research'
                ? 'bg-white/[0.11] text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('lab.research')}
          </button>
          <button
            type="button"
            role="tab"
            data-testid="lab-tab-vector"
            aria-selected={labSection === 'vector'}
            onClick={() => setLabSection('vector')}
            className={`h-8 px-1.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center whitespace-nowrap truncate transition-colors ${
              labSection === 'vector'
                ? 'bg-white/[0.11] text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('lab.vector')}
          </button>
          <button
            type="button"
            role="tab"
            data-testid="lab-tab-literature"
            aria-selected={labSection === 'literature'}
            onClick={() => setLabSection('literature')}
            className={`h-8 px-1.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center whitespace-nowrap truncate transition-colors ${
              labSection === 'literature'
                ? 'bg-white/[0.11] text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('lab.literature')}
          </button>
          <button
            type="button"
            role="tab"
            data-testid="lab-tab-chem"
            aria-selected={labSection === 'chem'}
            onClick={() => setLabSection('chem')}
            className={`h-8 px-1.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center whitespace-nowrap truncate transition-colors ${
              labSection === 'chem'
                ? 'bg-white/[0.11] text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('lab.chem')}
          </button>
          <button
            type="button"
            role="tab"
            data-testid="lab-tab-curator"
            aria-selected={labSection === 'curator'}
            onClick={() => setLabSection('curator')}
            className={`h-8 px-1.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center whitespace-nowrap truncate transition-colors ${
              labSection === 'curator'
                ? 'bg-white/[0.11] text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('lab.curator')} ({curatedItems.length})
          </button>
        </div>

        {/* SECTION 0A: Cited Site Web Research */}
        {labSection === 'research' && (
          <SiteResearchPanel analysis={analysis} selectedCoords={selectedCoords} />
        )}

        {/* SECTION 0B: Editable Geological Vector Layers */}
        {labSection === 'vector' && (
          <EditableVectorLayersPanel
            analysis={analysis}
            selectedCoords={selectedCoords}
            activeSpectralIndex={activeSpectralIndex}
          />
        )}

        {/* SECTION 1: Literature (OpenAlex, arXiv, EuropePMC, bioRxiv), ClinicalTrials, GitHub + Embeddings */}
        {labSection === 'literature' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSearchLiterature();
              }}
              className="orbis-section p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-white">
                  Littérature, Essais & Dépôts GitHub
                </h2>
                <span className="text-[10px] font-mono text-slate-400">Open APIs</span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={litQuery}
                  onChange={(e) => setLitQuery(e.target.value)}
                  placeholder="Articles, essais, GitHub..."
                  aria-label="Requête scientifique multi-sources"
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[#050811]/80 border border-white/10 focus:border-sky-400/60 focus:outline-none text-xs text-white placeholder-slate-500"
                />
                <button
                  type="submit"
                  disabled={litLoading || litQuery.trim().length < 2}
                  aria-label="Lancer la recherche documentaire"
                  className="h-9 px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                >
                  {litLoading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                  <span>Explorer</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1">
                {LITERATURE_SOURCES.map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setLitSource(src.id)}
                    className={`h-7 px-2.5 rounded-lg text-[10.5px] font-medium transition-colors ${
                      litSource === src.id
                        ? 'bg-white/[0.1] text-sky-300'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>

              {litItems.length === 0 && (
                <div className="border-t border-white/[0.07] divide-y divide-white/[0.06] pt-1">
                  {defaultSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void handleSearchLiterature(s)}
                      className="w-full py-1.5 text-[11px] text-slate-400 hover:text-sky-200 text-left truncate transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </form>

            {/* Semantic Embedding Re-Ranker */}
            {litItems.length > 1 && (
              <div className="orbis-section p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-sky-300 inline-flex items-center gap-1.5">
                    <Sparkles size={12} />
                    <span>Classement sémantique</span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">Cosinus</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={semanticFocus}
                    onChange={(e) => setSemanticFocus(e.target.value)}
                    placeholder="Critère fin (ex: stress hydrique Sentinel-2 agriculture)..."
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.09] text-[11px] text-white placeholder-slate-500 focus:border-sky-400/55 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={rankingBusy}
                    onClick={() => void handleSemanticRerank()}
                    className="h-8 px-2.5 rounded-lg bg-sky-400/18 hover:bg-sky-400/26 border border-sky-400/35 text-sky-100 text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 transition-colors"
                  >
                    {rankingBusy ? <Loader2 size={12} className="animate-spin" /> : <Scale size={12} />}
                    <span>Classer</span>
                  </button>
                </div>
              </div>
            )}

            {litError && (
              <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                {litError}
              </p>
            )}

            {litWarnings.length > 0 && (
              <p className="text-[10.5px] font-mono text-amber-300/90 px-1">
                Notes sources : {litWarnings.join(' · ')}
              </p>
            )}

            {litItems.length > 0 && (
              <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
                {litItems.map((item) => {
                  const sim = rankedMap[item.id];
                  const triage = triageResults[item.id];
                  const relevanceAnswer = triage?.answers?.rigor_rubric;
                  const evidenceAnswer = triage?.answers?.high_impact_evidence;
                  return (
                    <article key={`${item.source}-${item.id}`} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-mono text-sky-300 truncate tabular-nums">
                            {item.source.toUpperCase()}
                            {item.year ? ` · ${item.year}` : ''}
                            {item.citationCount !== null
                              ? ` · ${item.source === 'github' ? '★' : 'Cit.'} ${item.citationCount}`
                              : ''}
                            {typeof sim === 'number' ? ` · Sim ${(sim * 100).toFixed(1)}%` : ''}
                          </p>
                          <h3 className="text-xs font-bold text-white leading-snug mt-0.5">
                            {item.title}
                          </h3>
                          <p className="text-[10.5px] text-slate-400 truncate mt-0.5">
                            {item.venue}
                            {item.authors.length > 0 ? ` · ${item.authors.slice(0, 2).join(', ')}` : ''}
                          </p>
                        </div>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Ouvrir ${item.title}`}
                          className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] flex items-center justify-center text-sky-300 shrink-0"
                        >
                          {item.source === 'github' ? <GitBranch size={13} /> : <ExternalLink size={12} />}
                        </a>
                      </div>

                      {item.abstract && (
                        <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">
                          {item.abstract}
                        </p>
                      )}

                      {triage && (
                        <div className="rounded-lg bg-white/[0.03] border border-white/[0.07] px-2.5 py-1.5 text-[10.5px] font-mono space-y-0.5">
                          <div className="flex items-center justify-between text-sky-300">
                            <span>Évaluation scientifique</span>
                            {relevanceAnswer && (
                              <span className="tabular-nums">
                                Rigueur: {(Number(relevanceAnswer.score ?? 0) + 1).toFixed(1)}/5
                              </span>
                            )}
                          </div>
                          {evidenceAnswer && (
                            <p className="text-slate-300 tabular-nums">
                              Preuve empirique: {Math.round((evidenceAnswer.noul ?? 0) * 100)}% (conf.{' '}
                              {Math.round((evidenceAnswer.confidence ?? 0) * 100)}%)
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-3 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleCurateWork(item)}
                          className={`text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                            curatedMark[item.id]
                              ? 'text-emerald-300'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {curatedMark[item.id] ? <Check size={12} /> : <BookmarkPlus size={12} />}
                          <span>{curatedMark[item.id] ? 'Enregistré' : 'Curateur'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={triagingId === item.id}
                          onClick={() => void handleDecisionTriageItem(item)}
                          className="text-[11px] font-medium text-sky-300 hover:text-sky-200 inline-flex items-center gap-1 disabled:opacity-40"
                        >
                          {triagingId === item.id ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Scale size={12} />
                          )}
                          <span>Score IA</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SECTION 2: Cheminformatics & Mass Spectrometry */}
        {labSection === 'chem' && (
          <CheminformaticsPanel
            isSignedIn={isSignedIn}
            onRequireSignIn={onRequireSignIn}
            onCurateItem={onCurateItem}
          />
        )}

        {/* SECTION 3: Dataset Curator (Firestore synced + CSV/JSON export) */}
        {labSection === 'curator' && (
          <div className="space-y-3">
            <div className="orbis-section p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-bold text-white">Dataset Curator</h2>
                  <p className="text-[10.5px] text-slate-400">
                    {isSignedIn
                      ? 'Collection synchronisée dans votre espace Firestore'
                      : 'Connectez-vous avec Google pour sauvegarder articles et molécules'}
                  </p>
                </div>
                {!isSignedIn && (
                  <button
                    type="button"
                    onClick={() => void onRequireSignIn()}
                    className="h-8 px-3 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs shrink-0"
                  >
                    Connexion
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                {(['all', 'literature', 'molecule', 'trial', 'github', 'document'] as const).map(
                  (k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setCuratorFilter(k)}
                      className={`h-7 px-2.5 rounded-lg text-[10.5px] font-medium transition-colors ${
                        curatorFilter === k
                          ? 'bg-white/[0.1] text-sky-300'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                      }`}
                    >
                      {k === 'all' ? 'Tout' : k}
                    </button>
                  )
                )}
              </div>

              {filteredCurated.length > 0 && (
                <div className="flex gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => exportCuratedData('csv')}
                    className="flex-1 h-8 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-semibold text-slate-200 inline-flex items-center justify-center gap-1.5"
                  >
                    <Download size={12} />
                    <span>Exporter CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportCuratedData('json')}
                    className="flex-1 h-8 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-semibold text-slate-200 inline-flex items-center justify-center gap-1.5"
                  >
                    <Download size={12} />
                    <span>Exporter JSON</span>
                  </button>
                </div>
              )}
            </div>

            {filteredCurated.length === 0 ? (
              <div className="orbis-section p-6 text-center space-y-1.5">
                <p className="text-xs font-semibold text-slate-300">Aucun élément curé pour le moment</p>
                <p className="text-[11px] text-slate-400">
                  Enregistrez des articles depuis Veille & Code ou des composés depuis Chimie & MS.
                </p>
              </div>
            ) : (
              <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
                {filteredCurated.map((c) => (
                  <article key={c.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono text-sky-300 uppercase">
                          {c.kind} · {c.source}
                        </p>
                        <h3 className="text-xs font-bold text-white leading-snug mt-0.5">
                          {c.title}
                        </h3>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {c.referenceUrl && (
                          <a
                            href={c.referenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Ouvrir ${c.title}`}
                            className="w-7 h-7 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-sky-300 flex items-center justify-center"
                          >
                            <ExternalLink size={12} />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteCuratedItem(c.id)}
                          aria-label={`Supprimer ${c.title}`}
                          className="w-7 h-7 rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 flex items-center justify-center"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    {c.identifier && (
                      <p className="text-[10px] font-mono text-emerald-300 break-all">{c.identifier}</p>
                    )}
                    {c.summary && (
                      <p className="text-[11px] text-slate-400 line-clamp-2">{c.summary}</p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
);

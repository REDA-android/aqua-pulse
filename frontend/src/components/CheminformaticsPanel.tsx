import React, { useState } from 'react';
import {
  Atom,
  BookmarkPlus,
  Check,
  ExternalLink,
  FlaskConical,
  Loader2,
  Scale,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  calculateAdducts,
  runChemWorkflow,
  searchChemicals,
  searchMassSpectralLibrary,
} from '../services/api';
import {
  AdductSummaryResponse,
  ChemicalSearchResult,
  CheminformaticsWorkflowOutput,
  CheminformaticsWorkflowType,
  CuratedKind,
  SpectralMatchItem,
} from '../types';

interface Props {
  isSignedIn: boolean;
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
  initialFormula?: string;
}

const WORKFLOW_OPTIONS: Array<{ id: CheminformaticsWorkflowType; label: string; desc: string }> = [
  { id: 'core', label: 'Core & Ro5', desc: 'Descripteurs physico-chimiques & Lipinski' },
  { id: 'cofolding', label: 'Cofolding', desc: 'Hypothèses d’interaction ligand-protéine' },
  { id: 'ml', label: 'QSAR / ADMET', desc: 'Modélisation prédictive solubilité & toxicité' },
  { id: 'physics', label: 'Physique & Solv.', desc: 'Thermodynamique, logS & liaison H' },
  { id: 'reactions', label: 'Réactions', desc: 'Rétrosynthèse, voies de dégradation & métabolites' },
  { id: 'magma', label: 'MAGMa MS/MS', desc: 'Annotation de sous-structures par fragmentation' },
];

export const CheminformaticsPanel: React.FC<Props> = React.memo(
  ({ isSignedIn, onRequireSignIn, onCurateItem, initialFormula }) => {
    const [subMode, setSubMode] = useState<'molecules' | 'adducts' | 'workflows'>('molecules');

    // ChEMBL + PubChem search state
    const [chemQuery, setChemQuery] = useState('');
    const [chemLoading, setChemLoading] = useState(false);
    const [chemError, setChemError] = useState<string | null>(null);
    const [chemResults, setChemResults] = useState<ChemicalSearchResult[]>([]);
    const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

    // Adduct mass + MassBank/GNPS state
    const [formulaInput, setFormulaInput] = useState(initialFormula || 'C8H10N4O2');
    const [massInput, setMassInput] = useState('');
    const [toleranceDa, setToleranceDa] = useState('0.05');
    const [includeLibrary, setIncludeLibrary] = useState(true);
    const [adductLoading, setAdductLoading] = useState(false);
    const [adductError, setAdductError] = useState<string | null>(null);
    const [adductResult, setAdductResult] = useState<AdductSummaryResponse | null>(null);
    const [polarityFilter, setPolarityFilter] = useState<'all' | 'positive' | 'negative'>('all');
    const [spectralExtra, setSpectralExtra] = useState<SpectralMatchItem[]>([]);

    // Gemini Cheminformatics Workflow state
    const [wfType, setWfType] = useState<CheminformaticsWorkflowType>('core');
    const [wfQuery, setWfQuery] = useState('');
    const [wfSmiles, setWfSmiles] = useState('');
    const [wfTarget, setWfTarget] = useState('');
    const [wfFragments, setWfFragments] = useState('');
    const [wfLoading, setWfLoading] = useState(false);
    const [wfError, setWfError] = useState<string | null>(null);
    const [wfOutput, setWfOutput] = useState<CheminformaticsWorkflowOutput | null>(null);

    const handleSearchChem = async (overrideQuery?: string) => {
      const q = (overrideQuery ?? chemQuery).trim();
      if (q.length < 2 || chemLoading) return;
      if (overrideQuery) setChemQuery(overrideQuery);
      setChemLoading(true);
      setChemError(null);
      try {
        const res = await searchChemicals(q);
        setChemResults(res.items);
        if (res.items.length === 0) {
          setChemError('Aucun composé trouvé dans ChEMBL ou PubChem pour cette requête.');
        }
      } catch (err: any) {
        setChemError(err?.message || 'Erreur lors de la recherche moléculaire.');
      } finally {
        setChemLoading(false);
      }
    };

    const handleComputeAdducts = async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (adductLoading) return;
      const formula = formulaInput.trim();
      const exactMass = massInput.trim() ? Number(massInput.trim()) : undefined;
      if (!formula && !exactMass) {
        setAdductError('Saisissez une formule chimique ou une masse exacte en Da.');
        return;
      }
      setAdductLoading(true);
      setAdductError(null);
      try {
        const res = await calculateAdducts({
          formula: formula || undefined,
          exactMass: exactMass && Number.isFinite(exactMass) ? exactMass : undefined,
          searchLibrary: includeLibrary,
          toleranceDa: Number(toleranceDa) || 0.05,
        });
        setAdductResult(res);
        setSpectralExtra(res.spectralMatches || []);
      } catch (err: any) {
        setAdductError(err?.message || 'Erreur calcul de masse exacte.');
      } finally {
        setAdductLoading(false);
      }
    };

    const handleRunSpectralNameSearch = async (compoundName: string) => {
      setAdductLoading(true);
      setAdductError(null);
      try {
        const res = await searchMassSpectralLibrary({
          query: compoundName,
          toleranceDa: Number(toleranceDa) || 0.05,
        });
        setSpectralExtra(res.matches);
        setSubMode('adducts');
      } catch (err: any) {
        setAdductError(err?.message || 'Recherche MassBank / GNPS indisponible.');
      } finally {
        setAdductLoading(false);
      }
    };

    const handleRunWorkflow = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!wfQuery.trim() || wfLoading) return;
      setWfLoading(true);
      setWfError(null);
      try {
        const res = await runChemWorkflow({
          workflow: wfType,
          query: wfQuery.trim(),
          smiles: wfSmiles.trim() || undefined,
          targetProtein: wfTarget.trim() || undefined,
          fragments: wfFragments.trim() || undefined,
        });
        setWfOutput(res);
      } catch (err: any) {
        setWfError(err?.message || 'Analyse chémoinformatique impossible.');
      } finally {
        setWfLoading(false);
      }
    };

    const handleCurateMolecule = async (item: ChemicalSearchResult) => {
      if (!isSignedIn) {
        await onRequireSignIn();
        return;
      }
      await onCurateItem({
        idHint: `mol_${item.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        kind: 'molecule',
        title: item.name,
        source: item.source === 'chembl' ? 'ChEMBL' : 'PubChem',
        summary: [
          item.formula ? `Formule ${item.formula}` : null,
          item.molecularWeight ? `MW ${item.molecularWeight} Da` : null,
          item.alogp !== null ? `LogP ${item.alogp}` : null,
          item.tpsa !== null ? `TPSA ${item.tpsa}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        referenceUrl: item.url,
        identifier: item.smiles || item.id,
      });
      setSavedIds((prev) => ({ ...prev, [item.id]: true }));
    };

    const visibleAdducts = (adductResult?.adducts || []).filter(
      (a) => polarityFilter === 'all' || a.polarity === polarityFilter
    );

    return (
      <div className="space-y-3">
        {/* Clean 3-tab sub-navigation */}
        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#050811] border border-white/[0.08]"
          role="tablist"
          aria-label="Outils chémoinformatiques"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'molecules'}
            onClick={() => setSubMode('molecules')}
            className={`h-9 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              subMode === 'molecules'
                ? 'bg-sky-400/20 text-sky-200 border border-sky-400/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Atom size={13} />
            <span>ChEMBL / Core</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'adducts'}
            onClick={() => setSubMode('adducts')}
            className={`h-9 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              subMode === 'adducts'
                ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-400/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Scale size={13} />
            <span>Adduits & MS</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'workflows'}
            onClick={() => setSubMode('workflows')}
            className={`h-9 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              subMode === 'workflows'
                ? 'bg-indigo-400/20 text-indigo-200 border border-indigo-400/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <FlaskConical size={13} />
            <span>Modèles IA</span>
          </button>
        </div>

        {/* 1. ChEMBL + PubChem Molecular Search */}
        {subMode === 'molecules' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSearchChem();
              }}
              className="spatial-card rounded-2xl p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-white">ChEMBL & PubChem PUG REST</h3>
                <span className="text-[10px] font-mono text-slate-400">Live API</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={chemQuery}
                  onChange={(e) => setChemQuery(e.target.value)}
                  placeholder="Molécule, minéral, traceur environnemental ou SMILES (ex: Atrazine)..."
                  aria-label="Rechercher une molécule ChEMBL ou PubChem"
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[#050811] border border-white/10 focus:border-sky-400/60 focus:outline-none text-xs text-white placeholder-slate-500"
                />
                <button
                  type="submit"
                  disabled={chemLoading || chemQuery.trim().length < 2}
                  aria-label="Lancer la recherche chimique"
                  className="h-9 px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                >
                  {chemLoading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                  <span>Chercher</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                {['Atrazine', 'Glyphosate', 'PFOA', 'Caffeine'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => void handleSearchChem(preset)}
                    className="px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-sky-400/15 border border-white/[0.08] text-slate-300 hover:text-sky-200 font-mono transition-colors"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </form>

            {chemError && (
              <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                {chemError}
              </p>
            )}

            <div className="space-y-2">
              {chemResults.map((mol) => (
                <article
                  key={`${mol.source}-${mol.id}`}
                  className="spatial-card rounded-xl p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-mono text-sky-300">
                        {mol.source.toUpperCase()} · {mol.id}
                        {mol.formula ? ` · ${mol.formula}` : ''}
                      </p>
                      <h4 className="text-xs font-bold text-white leading-snug mt-0.5 break-words">
                        {mol.name}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCurateMolecule(mol)}
                        title="Enregistrer dans le Curateur"
                        className={`h-8 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 border transition-colors ${
                          savedIds[mol.id]
                            ? 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40'
                            : 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 border-white/10'
                        }`}
                      >
                        {savedIds[mol.id] ? <Check size={12} /> : <BookmarkPlus size={12} />}
                        <span>{savedIds[mol.id] ? 'Sauvé' : 'Curateur'}</span>
                      </button>
                      <a
                        href={mol.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Ouvrir ${mol.name}`}
                        className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center text-sky-300"
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>

                  {/* Numeric physicochemical descriptors (clean tabular-nums) */}
                  <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono tabular-nums bg-[#050811] border border-white/[0.06] rounded-lg p-2">
                    <div>
                      <span className="text-slate-500 block">MW</span>
                      <span className="text-white">{mol.molecularWeight ?? '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">LogP / TPSA</span>
                      <span className="text-white">
                        {mol.alogp ?? '—'} / {mol.tpsa ?? '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">HBD·HBA / Ro5</span>
                      <span className="text-emerald-300">
                        {mol.hbd ?? '—'}·{mol.hba ?? '—'} / {mol.ro5Violations ?? '0'}v
                      </span>
                    </div>
                  </div>

                  {mol.smiles && (
                    <p className="text-[10px] font-mono text-slate-400 break-all bg-[#050811]/70 px-2 py-1 rounded border border-white/[0.05]">
                      SMILES: {mol.smiles}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {mol.formula && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormulaInput(mol.formula!);
                          setMassInput('');
                          setSubMode('adducts');
                        }}
                        className="h-7 px-2 rounded-lg bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 text-[10.5px] font-medium text-emerald-200"
                      >
                        Calculer Adduits MS
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setWfQuery(mol.name);
                        setWfSmiles(mol.smiles || '');
                        setSubMode('workflows');
                      }}
                      className="h-7 px-2 rounded-lg bg-indigo-400/15 hover:bg-indigo-400/25 border border-indigo-400/30 text-[10.5px] font-medium text-indigo-200"
                    >
                      Analyser ADMET / Cofolding
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRunSpectralNameSearch(mol.name)}
                      className="h-7 px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[10.5px] font-medium text-slate-200"
                    >
                      Spectres MassBank
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* 2. Adduct Mass Calculator & MassBank/GNPS Spectral Matching */}
        {subMode === 'adducts' && (
          <div className="space-y-3">
            <form onSubmit={handleComputeAdducts} className="spatial-card rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-white">Masse Exacte, Adduits ESI & MassBank</h3>
                <span className="text-[10px] font-mono text-emerald-300">IUPAC Monoisotopique</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-mono text-slate-400 block mb-1">
                    Formule brute
                  </label>
                  <input
                    type="text"
                    value={formulaInput}
                    onChange={(e) => setFormulaInput(e.target.value)}
                    placeholder="ex: C8H10N4O2"
                    className="w-full h-9 px-2.5 rounded-xl bg-[#050811] border border-white/10 text-xs font-mono text-white focus:border-emerald-400/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono text-slate-400 block mb-1">
                    Ou Masse exacte (Da)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    value={massInput}
                    onChange={(e) => setMassInput(e.target.value)}
                    placeholder="ex: 194.0804"
                    className="w-full h-9 px-2.5 rounded-xl bg-[#050811] border border-white/10 text-xs font-mono text-white focus:border-emerald-400/60 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeLibrary}
                    onChange={(e) => setIncludeLibrary(e.target.checked)}
                    className="rounded border-white/20"
                  />
                  <span>Rechercher MassBank / isobares</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono text-slate-400">±Da</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    max="2"
                    value={toleranceDa}
                    onChange={(e) => setToleranceDa(e.target.value)}
                    className="w-16 h-7 px-2 rounded-lg bg-[#050811] border border-white/10 text-[11px] font-mono text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={adductLoading}
                className="w-full h-9 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                {adductLoading ? <Loader2 size={14} className="animate-spin" /> : <Scale size={14} />}
                <span>Calculer les adduits ESI+ / ESI-</span>
              </button>
            </form>

            {adductError && (
              <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                {adductError}
              </p>
            )}

            {adductResult && (
              <div className="spatial-card rounded-2xl p-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-2 bg-[#050811] border border-white/[0.06] rounded-xl p-2.5 text-[11px] font-mono tabular-nums">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Masse exacte</span>
                    <strong className="text-emerald-300">{adductResult.exactMassDa} Da</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Hill / Nominal</span>
                    <strong className="text-white">
                      {adductResult.normalizedFormula} · {adductResult.nominalMass}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Insaturations (DBE)</span>
                    <strong className="text-sky-300">
                      {adductResult.dbe !== null ? adductResult.dbe : '—'}
                    </strong>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[10.5px]">
                  {(['all', 'positive', 'negative'] as const).map((pol) => (
                    <button
                      key={pol}
                      type="button"
                      onClick={() => setPolarityFilter(pol)}
                      className={`h-7 px-2.5 rounded-lg font-mono border transition-colors ${
                        polarityFilter === pol
                          ? 'bg-sky-400/20 text-sky-200 border-sky-400/40'
                          : 'bg-white/[0.04] text-slate-400 border-white/[0.08]'
                      }`}
                    >
                      {pol === 'all' ? 'Tous (14)' : pol === 'positive' ? 'ESI+' : 'ESI-'}
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-white/[0.06] max-h-64 overflow-y-auto scroller">
                  {visibleAdducts.map((a) => (
                    <div
                      key={a.ion}
                      className="py-1.5 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                    >
                      <div className="min-w-0">
                        <span
                          className={
                            a.polarity === 'positive'
                              ? 'text-sky-300 font-semibold'
                              : 'text-amber-300 font-semibold'
                          }
                        >
                          {a.ion}
                        </span>
                        <span className="text-[10px] text-slate-400 font-sans ml-2">
                          {a.formulaNote}
                        </span>
                      </div>
                      <span className="text-white font-semibold shrink-0">{a.mz.toFixed(4)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {spectralExtra.length > 0 && (
              <div className="spatial-card rounded-2xl p-3 space-y-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                  Correspondances MassBank / Isobares ({spectralExtra.length})
                </h4>
                <div className="space-y-1.5 max-h-56 overflow-y-auto scroller">
                  {spectralExtra.map((m) => (
                    <a
                      key={m.id}
                      href={m.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block p-2 rounded-xl bg-[#050811]/80 hover:bg-sky-400/10 border border-white/[0.07] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-white truncate">{m.title}</span>
                        <span className="text-[10px] font-mono text-emerald-300 shrink-0 tabular-nums">
                          {m.exactMass ?? m.precursorMz ?? '—'} Da
                          {m.massErrorPpm !== null ? ` · ${m.massErrorPpm} ppm` : ''}
                        </span>
                      </div>
                      <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                        {m.id} · {m.formula || '—'} · {m.instrumentType || m.source}
                      </p>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. Cheminformatics AI Workflows (Cofolding, Core, ML, Physics, Reactions, MAGMa) */}
        {subMode === 'workflows' && (
          <div className="space-y-3">
            <form onSubmit={handleRunWorkflow} className="spatial-card rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-white">Assistant Chémoinformatique Gemini 4</h3>
                <span className="text-[10px] font-mono text-indigo-300">Ancré ChEMBL / PubChem</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {WORKFLOW_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWfType(opt.id)}
                    className={`p-2 rounded-xl text-left border transition-colors ${
                      wfType === opt.id
                        ? 'bg-indigo-400/20 border-indigo-400/50 text-white'
                        : 'bg-[#050811] border-white/[0.08] text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <span className="text-[11px] font-semibold block">{opt.label}</span>
                    <span className="text-[9.5px] text-slate-400 line-clamp-1">{opt.desc}</span>
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={wfQuery}
                onChange={(e) => setWfQuery(e.target.value)}
                placeholder="Composé, formule ou réaction (ex: Atrazine degradation pathway)..."
                className="w-full h-9 px-3 rounded-xl bg-[#050811] border border-white/10 text-xs text-white placeholder-slate-500 focus:border-indigo-400/60 focus:outline-none"
              />

              <input
                type="text"
                value={wfSmiles}
                onChange={(e) => setWfSmiles(e.target.value)}
                placeholder="SMILES optionnel (ex: CCNC1=NC(=NC(=N1)Cl)NC(C)C)"
                className="w-full h-8 px-3 rounded-xl bg-[#050811] border border-white/10 text-[11px] font-mono text-white placeholder-slate-500 focus:outline-none"
              />

              {wfType === 'cofolding' && (
                <input
                  type="text"
                  value={wfTarget}
                  onChange={(e) => setWfTarget(e.target.value)}
                  placeholder="Cible protéique / enzyme (ex: Photosystem II D1, CYP1A2)"
                  className="w-full h-8 px-3 rounded-xl bg-[#050811] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none"
                />
              )}

              {wfType === 'magma' && (
                <input
                  type="text"
                  value={wfFragments}
                  onChange={(e) => setWfFragments(e.target.value)}
                  placeholder="Pics fragments MS/MS m/z (ex: 216.10, 174.05, 132.03)"
                  className="w-full h-8 px-3 rounded-xl bg-[#050811] border border-white/10 text-[11px] font-mono text-white placeholder-slate-500 focus:outline-none"
                />
              )}

              <button
                type="submit"
                disabled={wfLoading || !wfQuery.trim()}
                className="w-full h-9 rounded-xl bg-indigo-400 hover:bg-indigo-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                {wfLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                <span>Exécuter le module scientifique</span>
              </button>
            </form>

            {wfError && (
              <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                {wfError}
              </p>
            )}

            {wfOutput && (
              <div className="spatial-card rounded-2xl p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono text-indigo-300">
                      {wfOutput.workflow.toUpperCase()} · {wfOutput.model}
                    </span>
                    <h4 className="text-xs font-bold text-white mt-0.5">{wfOutput.title}</h4>
                  </div>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">{wfOutput.summary}</p>

                {wfOutput.descriptors.length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {wfOutput.descriptors.map((d, idx) => (
                      <div
                        key={idx}
                        className="p-2 rounded-lg bg-[#050811] border border-white/[0.06] text-[11px]"
                      >
                        <span className="text-slate-400 block text-[10px]">{d.label}</span>
                        <span className="font-mono text-white font-semibold">{d.value}</span>
                      </div>
                    ))}
                  </div>
                )}

                {wfOutput.stepsOrHypotheses.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-semibold text-sky-300 uppercase tracking-wider">
                      Étapes & Hypothèses
                    </span>
                    <ul className="space-y-1 text-[11.5px] text-slate-200 list-disc pl-4">
                      {wfOutput.stepsOrHypotheses.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {wfOutput.cautions.length > 0 && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-2.5 space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                      Limites & Vérifications expérimentales
                    </span>
                    <ul className="space-y-0.5 text-[11px] text-amber-100/90 list-disc pl-4">
                      {wfOutput.cautions.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

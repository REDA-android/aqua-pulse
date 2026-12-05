import { GoogleGenAI, Type } from '@google/genai';
import { TtlCache } from './cache.ts';
import { formatAssistantErrorMessage } from './aiAssistant.ts';

const ELECTRON_MASS = 0.000548579909;

// IUPAC monoisotopic atomic masses (most abundant isotope)
export const ATOMIC_MASSES: Record<string, number> = {
  H: 1.007825032,
  D: 2.014101778,
  Li: 7.016003437,
  B: 11.00930536,
  C: 12.0,
  N: 14.003074005,
  O: 15.99491462,
  F: 18.998403163,
  Na: 22.989769282,
  Mg: 23.9850417,
  Al: 26.98153853,
  Si: 27.976926535,
  P: 30.973761998,
  S: 31.972071174,
  Cl: 34.968852682,
  K: 38.963706486,
  Ca: 39.9625909,
  Fe: 55.9349375,
  Cu: 62.9295975,
  Zn: 63.9291422,
  Se: 79.9165218,
  Br: 78.9183376,
  I: 126.9044719,
};

export interface AdductEntry {
  ion: string;
  polarity: 'positive' | 'negative';
  mz: number;
  charge: number;
  multimer: number;
  formulaNote: string;
}

export interface ExactMassSummary {
  formula: string;
  normalizedFormula: string;
  elementCounts: Record<string, number>;
  exactMassDa: number;
  nominalMass: number;
  dbe: number | null;
  adducts: AdductEntry[];
}

export interface ChemicalSearchResult {
  id: string;
  source: 'chembl' | 'pubchem';
  name: string;
  formula: string | null;
  molecularWeight: number | null;
  exactMass: number | null;
  smiles: string | null;
  inchikey: string | null;
  alogp: number | null;
  tpsa: number | null;
  hba: number | null;
  hbd: number | null;
  rotatableBonds: number | null;
  ro5Violations: number | null;
  maxPhase: number | null;
  moleculeType: string | null;
  url: string;
}

export interface SpectralMatchItem {
  id: string;
  source: 'massbank' | 'pubchem_isobar';
  title: string;
  formula: string | null;
  exactMass: number | null;
  precursorMz: number | null;
  adductType: string | null;
  instrumentType: string | null;
  massErrorPpm: number | null;
  url: string;
}

export type CheminformaticsWorkflowType =
  | 'cofolding'
  | 'core'
  | 'doc2mol'
  | 'ml'
  | 'physics'
  | 'reactions'
  | 'magma';

export interface CheminformaticsWorkflowOutput {
  workflow: CheminformaticsWorkflowType;
  title: string;
  summary: string;
  descriptors: Array<{ label: string; value: string }>;
  stepsOrHypotheses: string[];
  cautions: string[];
  model: string;
}

const chemSearchCache = new TtlCache<ChemicalSearchResult[]>(15 * 60 * 1000, 120);
const spectralMatchCache = new TtlCache<SpectralMatchItem[]>(15 * 60 * 1000, 100);

function mergeCounts(target: Record<string, number>, src: Record<string, number>, factor: number): void {
  for (const [el, count] of Object.entries(src)) {
    target[el] = (target[el] ?? 0) + count * factor;
  }
}

/**
 * Parses a standard chemical formula (including nested parentheses/brackets, e.g. "(CH3)2SO", "C8H10N4O2").
 */
export function parseChemicalFormula(rawFormula: string): Record<string, number> {
  const clean = rawFormula.trim().replace(/\s+/g, '');
  if (!clean || clean.length > 120) {
    throw new Error('Formule chimique invalide ou trop longue.');
  }

  let idx = 0;

  function parseGroup(closingChar: string | null): Record<string, number> {
    const counts: Record<string, number> = {};
    while (idx < clean.length) {
      const ch = clean[idx];
      if (closingChar && ch === closingChar) {
        idx++;
        return counts;
      }
      if (ch === '(' || ch === '[') {
        const expectedClose = ch === '(' ? ')' : ']';
        idx++;
        const inner = parseGroup(expectedClose);
        let numStr = '';
        while (idx < clean.length && /[0-9]/.test(clean[idx])) {
          numStr += clean[idx++];
        }
        const mult = numStr ? Number(numStr) : 1;
        if (!Number.isFinite(mult) || mult <= 0 || mult > 2000) {
          throw new Error(`Multiplicateur invalide dans la formule "${rawFormula}".`);
        }
        mergeCounts(counts, inner, mult);
        continue;
      }

      if (/[A-Z]/.test(ch)) {
        let el = clean[idx++];
        while (idx < clean.length && /[a-z]/.test(clean[idx])) {
          el += clean[idx++];
        }
        if (!(el in ATOMIC_MASSES)) {
          throw new Error(`Élément chimique non supporté : "${el}".`);
        }
        let numStr = '';
        while (idx < clean.length && /[0-9]/.test(clean[idx])) {
          numStr += clean[idx++];
        }
        const count = numStr ? Number(numStr) : 1;
        if (!Number.isFinite(count) || count <= 0 || count > 5000) {
          throw new Error(`Compte d'atomes invalide pour "${el}".`);
        }
        counts[el] = (counts[el] ?? 0) + count;
        continue;
      }

      throw new Error(`Caractère inattendu "${ch}" dans la formule "${rawFormula}".`);
    }

    if (closingChar !== null) {
      throw new Error(`Parenthèse ou crochet non fermé dans "${rawFormula}".`);
    }
    return counts;
  }

  const result = parseGroup(null);
  if (Object.keys(result).length === 0) {
    throw new Error('Aucun atome détecté dans la formule.');
  }
  return result;
}

export function formatHillFormula(counts: Record<string, number>): string {
  const keys = Object.keys(counts).filter((k) => counts[k] > 0);
  const ordered: string[] = [];
  if (counts.C) {
    ordered.push('C');
    if (counts.H) ordered.push('H');
  }
  const remaining = keys.filter((k) => k !== 'C' && (counts.C ? k !== 'H' : true)).sort();
  ordered.push(...remaining);
  return ordered.map((el) => `${el}${counts[el] === 1 ? '' : counts[el]}`).join('');
}

export function computeDbe(counts: Record<string, number>): number | null {
  const c = (counts.C ?? 0) + (counts.Si ?? 0);
  if (c === 0 && !counts.N && !counts.P) return null;
  const h = (counts.H ?? 0) + (counts.D ?? 0);
  const halogens = (counts.F ?? 0) + (counts.Cl ?? 0) + (counts.Br ?? 0) + (counts.I ?? 0);
  const n = (counts.N ?? 0) + (counts.P ?? 0);
  return Number((c - (h + halogens) / 2 + n / 2 + 1).toFixed(1));
}

export function computeAdductsFromExactMass(exactMassDa: number): AdductEntry[] {
  if (!Number.isFinite(exactMassDa) || exactMassDa <= 0) {
    throw new Error('La masse exacte doit être un nombre positif en Daltons.');
  }

  const mH = ATOMIC_MASSES.H;
  const mNa = ATOMIC_MASSES.Na;
  const mK = ATOMIC_MASSES.K;
  const mNH4 = ATOMIC_MASSES.N + 4 * ATOMIC_MASSES.H;
  const mH2O = 2 * ATOMIC_MASSES.H + ATOMIC_MASSES.O;
  const mCH3OH = ATOMIC_MASSES.C + 4 * ATOMIC_MASSES.H + ATOMIC_MASSES.O;
  const mACN = 2 * ATOMIC_MASSES.C + 3 * ATOMIC_MASSES.H + ATOMIC_MASSES.N;
  const mCl = ATOMIC_MASSES.Cl;
  const mHCOO = ATOMIC_MASSES.H + ATOMIC_MASSES.C + 2 * ATOMIC_MASSES.O;
  const mCH3COO = 2 * ATOMIC_MASSES.C + 3 * ATOMIC_MASSES.H + 2 * ATOMIC_MASSES.O;

  const round4 = (n: number) => Number(n.toFixed(4));

  return [
    {
      ion: '[M+H]+',
      polarity: 'positive',
      mz: round4(exactMassDa + mH - ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Protonation ESI+',
    },
    {
      ion: '[M+Na]+',
      polarity: 'positive',
      mz: round4(exactMassDa + mNa - ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Adduit sodium ESI+',
    },
    {
      ion: '[M+K]+',
      polarity: 'positive',
      mz: round4(exactMassDa + mK - ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Adduit potassium ESI+',
    },
    {
      ion: '[M+NH4]+',
      polarity: 'positive',
      mz: round4(exactMassDa + mNH4 - ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Adduit ammonium ESI+',
    },
    {
      ion: '[M-H2O+H]+',
      polarity: 'positive',
      mz: round4(exactMassDa - mH2O + mH - ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Perte neutre H2O',
    },
    {
      ion: '[M+CH3OH+H]+',
      polarity: 'positive',
      mz: round4(exactMassDa + mCH3OH + mH - ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Solvat méthanol',
    },
    {
      ion: '[M+ACN+H]+',
      polarity: 'positive',
      mz: round4(exactMassDa + mACN + mH - ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Solvat acétonitrile',
    },
    {
      ion: '[2M+H]+',
      polarity: 'positive',
      mz: round4(2 * exactMassDa + mH - ELECTRON_MASS),
      charge: 1,
      multimer: 2,
      formulaNote: 'Dimère protoné',
    },
    {
      ion: '[M+2H]2+',
      polarity: 'positive',
      mz: round4((exactMassDa + 2 * mH - 2 * ELECTRON_MASS) / 2),
      charge: 2,
      multimer: 1,
      formulaNote: 'Doublement chargé',
    },
    {
      ion: '[M-H]-',
      polarity: 'negative',
      mz: round4(exactMassDa - mH + ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Déprotonation ESI-',
    },
    {
      ion: '[M+Cl]-',
      polarity: 'negative',
      mz: round4(exactMassDa + mCl + ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Adduit chlorure ESI-',
    },
    {
      ion: '[M+HCOO]-',
      polarity: 'negative',
      mz: round4(exactMassDa + mHCOO + ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Adduit formiate',
    },
    {
      ion: '[M+CH3COO]-',
      polarity: 'negative',
      mz: round4(exactMassDa + mCH3COO + ELECTRON_MASS),
      charge: 1,
      multimer: 1,
      formulaNote: 'Adduit acétate',
    },
    {
      ion: '[2M-H]-',
      polarity: 'negative',
      mz: round4(2 * exactMassDa - mH + ELECTRON_MASS),
      charge: 1,
      multimer: 2,
      formulaNote: 'Dimère négatif',
    },
  ];
}

export function calculateExactMassAndAdducts(input: {
  formula?: string;
  exactMass?: number;
}): ExactMassSummary {
  if (input.formula && input.formula.trim()) {
    const counts = parseChemicalFormula(input.formula);
    let exactMass = 0;
    let nominalMass = 0;
    for (const [el, count] of Object.entries(counts)) {
      const m = ATOMIC_MASSES[el];
      exactMass += m * count;
      nominalMass += Math.round(m) * count;
    }
    const roundedExact = Number(exactMass.toFixed(6));
    return {
      formula: input.formula.trim(),
      normalizedFormula: formatHillFormula(counts),
      elementCounts: counts,
      exactMassDa: roundedExact,
      nominalMass,
      dbe: computeDbe(counts),
      adducts: computeAdductsFromExactMass(roundedExact),
    };
  }

  if (typeof input.exactMass === 'number' && Number.isFinite(input.exactMass) && input.exactMass > 0) {
    const exact = Number(input.exactMass.toFixed(6));
    return {
      formula: `M=${exact}`,
      normalizedFormula: `M (${exact} Da)`,
      elementCounts: {},
      exactMassDa: exact,
      nominalMass: Math.round(exact),
      dbe: null,
      adducts: computeAdductsFromExactMass(exact),
    };
  }

  throw new Error('Fournissez une formule chimique (ex: C8H10N4O2) ou une masse exacte en Da.');
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function searchChEMBL(query: string, limit = 8): Promise<ChemicalSearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `https://www.ebi.ac.uk/chembl/api/data/molecule/search.json?q=${encodeURIComponent(
    q
  )}&limit=${Math.min(15, Math.max(1, limit))}`;
  const resp = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE-Science/2.0' },
    signal: AbortSignal.timeout(9000),
  });
  if (!resp.ok) {
    throw new Error(`ChEMBL HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { molecules?: Array<Record<string, any>> };
  const molecules = Array.isArray(data.molecules) ? data.molecules : [];
  return molecules.map((m) => {
    const props = (m.molecule_properties ?? {}) as Record<string, unknown>;
    const structs = (m.molecule_structures ?? {}) as Record<string, unknown>;
    const chemblId = String(m.molecule_chembl_id || '');
    return {
      id: chemblId || String(m.pref_name || 'CHEMBL'),
      source: 'chembl' as const,
      name: String(m.pref_name || chemblId || 'Molécule ChEMBL'),
      formula: typeof props.full_molformula === 'string' ? props.full_molformula : null,
      molecularWeight: toNum(props.full_mwt),
      exactMass: toNum(props.mw_monoisotopic),
      smiles: typeof structs.canonical_smiles === 'string' ? structs.canonical_smiles : null,
      inchikey: typeof structs.standard_inchi_key === 'string' ? structs.standard_inchi_key : null,
      alogp: toNum(props.alogp),
      tpsa: toNum(props.psa),
      hba: toNum(props.hba),
      hbd: toNum(props.hbd),
      rotatableBonds: toNum(props.rtb),
      ro5Violations: toNum(props.num_ro5_violations),
      maxPhase: toNum(m.max_phase),
      moleculeType: typeof m.molecule_type === 'string' ? m.molecule_type : null,
      url: chemblId
        ? `https://www.ebi.ac.uk/chembl/compound_report_card/${encodeURIComponent(chemblId)}/`
        : 'https://www.ebi.ac.uk/chembl/',
    };
  });
}

export async function searchPubChem(query: string): Promise<ChemicalSearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const propsList =
    'MolecularFormula,MolecularWeight,ExactMass,MonoisotopicMass,CanonicalSMILES,ConnectivitySMILES,InChIKey,XLogP,TPSA,HBondDonorCount,HBondAcceptorCount,RotatableBondCount,IUPACName';
  const looksLikeSmiles = /[=#\[\]()@]/.test(q) && !/\s/.test(q);
  const endpoint = looksLikeSmiles
    ? `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encodeURIComponent(
        q
      )}/property/${propsList}/JSON`
    : `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(
        q
      )}/property/${propsList}/JSON`;

  const resp = await fetch(endpoint, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE-Science/2.0' },
    signal: AbortSignal.timeout(9000),
  });
  if (resp.status === 404) return [];
  if (!resp.ok) {
    throw new Error(`PubChem HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    PropertyTable?: { Properties?: Array<Record<string, any>> };
  };
  const items = data.PropertyTable?.Properties ?? [];
  return items.slice(0, 6).map((p) => {
    const cid = String(p.CID || '');
    const mw = toNum(p.MolecularWeight);
    const xlogp = toNum(p.XLogP);
    const hbd = toNum(p.HBondDonorCount);
    const hba = toNum(p.HBondAcceptorCount);
    let ro5 = 0;
    if (mw !== null && mw > 500) ro5++;
    if (xlogp !== null && xlogp > 5) ro5++;
    if (hbd !== null && hbd > 5) ro5++;
    if (hba !== null && hba > 10) ro5++;

    return {
      id: `CID:${cid}`,
      source: 'pubchem' as const,
      name: String(p.IUPACName || q),
      formula: typeof p.MolecularFormula === 'string' ? p.MolecularFormula : null,
      molecularWeight: mw,
      exactMass: toNum(p.MonoisotopicMass ?? p.ExactMass),
      smiles:
        typeof p.CanonicalSMILES === 'string'
          ? p.CanonicalSMILES
          : typeof p.ConnectivitySMILES === 'string'
          ? p.ConnectivitySMILES
          : null,
      inchikey: typeof p.InChIKey === 'string' ? p.InChIKey : null,
      alogp: xlogp,
      tpsa: toNum(p.TPSA),
      hba,
      hbd,
      rotatableBonds: toNum(p.RotatableBondCount),
      ro5Violations: ro5,
      maxPhase: null,
      moleculeType: 'Small molecule',
      url: cid
        ? `https://pubchem.ncbi.nlm.nih.gov/compound/${encodeURIComponent(cid)}`
        : 'https://pubchem.ncbi.nlm.nih.gov/',
    };
  });
}

export async function searchChemicalsCombined(query: string): Promise<ChemicalSearchResult[]> {
  const key = query.trim().toLowerCase();
  if (key.length < 2) return [];
  return chemSearchCache.getOrCompute(key, async () => {
    const [chemblSettled, pubchemSettled] = await Promise.allSettled([
      searchChEMBL(query, 6),
      searchPubChem(query),
    ]);
    const out: ChemicalSearchResult[] = [];
    if (pubchemSettled.status === 'fulfilled') out.push(...pubchemSettled.value);
    if (chemblSettled.status === 'fulfilled') out.push(...chemblSettled.value);
    if (out.length === 0 && chemblSettled.status === 'rejected' && pubchemSettled.status === 'rejected') {
      throw new Error('Bases ChEMBL et PubChem temporairement inaccessibles.');
    }
    return out;
  });
}

export async function searchSpectralLibrary(params: {
  query?: string;
  exactMass?: number;
  toleranceDa?: number;
}): Promise<SpectralMatchItem[]> {
  const q = (params.query || '').trim();
  const mass = typeof params.exactMass === 'number' && Number.isFinite(params.exactMass) ? params.exactMass : null;
  const tol = Math.min(2.0, Math.max(0.001, params.toleranceDa ?? 0.05));
  const cacheKey = `${q.toLowerCase()}|${mass?.toFixed(4) ?? ''}|${tol}`;

  return spectralMatchCache.getOrCompute(cacheKey, async () => {
    const qs = new URLSearchParams();
    if (mass !== null) {
      qs.set('exact_mass', String(mass));
      qs.set('mass_tolerance', String(tol));
    }
    if (q) {
      qs.set('compound_name', q);
    }
    qs.set('limit', '12');

    const matches: SpectralMatchItem[] = [];
    try {
      const resp = await fetch(`https://massbank.eu/MassBank-api/records/search?${qs.toString()}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE-Science/2.0' },
        signal: AbortSignal.timeout(9000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as any;
        const rows = Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.records)
          ? json.records
          : Array.isArray(json)
          ? json
          : [];
        for (const r of rows.slice(0, 12)) {
          const recMass = toNum(r.exact_mass ?? r.exactMass ?? r.precursor_mz);
          const accession = String(r.accession || r.id || '');
          const ppm =
            mass !== null && recMass !== null && mass > 0
              ? Number((((recMass - mass) / mass) * 1e6).toFixed(1))
              : null;
          matches.push({
            id: accession || `MB_${matches.length + 1}`,
            source: 'massbank',
            title: String(r.title || r.compound_name || r.name || accession || 'MassBank Record'),
            formula: typeof r.formula === 'string' ? r.formula : null,
            exactMass: recMass,
            precursorMz: toNum(r.precursor_mz ?? r.precursorMz),
            adductType: typeof r.precursor_type === 'string' ? r.precursor_type : null,
            instrumentType: typeof r.instrument_type === 'string' ? r.instrument_type : null,
            massErrorPpm: ppm,
            url: accession
              ? `https://massbank.eu/MassBank/RecordDisplay?id=${encodeURIComponent(accession)}`
              : 'https://massbank.eu/MassBank/',
          });
        }
      }
    } catch {
      // Fallback below via PubChem exact mass range or name
    }

    if (matches.length === 0 && mass !== null) {
      const minM = Math.max(1, mass - tol).toFixed(4);
      const maxM = (mass + tol).toFixed(4);
      const pcUrl = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/fastexactmass/${minM}:${maxM}/property/MolecularFormula,MonoisotopicMass,IUPACName/JSON`;
      const resp = await fetch(pcUrl, {
        headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE-Science/2.0' },
        signal: AbortSignal.timeout(9000),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          PropertyTable?: { Properties?: Array<Record<string, any>> };
        };
        for (const p of (data.PropertyTable?.Properties ?? []).slice(0, 10)) {
          const recMass = toNum(p.MonoisotopicMass);
          const cid = String(p.CID || '');
          const ppm =
            recMass !== null && mass > 0
              ? Number((((recMass - mass) / mass) * 1e6).toFixed(1))
              : null;
          matches.push({
            id: `CID:${cid}`,
            source: 'pubchem_isobar',
            title: String(p.IUPACName || `PubChem CID ${cid}`),
            formula: typeof p.MolecularFormula === 'string' ? p.MolecularFormula : null,
            exactMass: recMass,
            precursorMz: recMass ? Number((recMass + ATOMIC_MASSES.H - ELECTRON_MASS).toFixed(4)) : null,
            adductType: '[M+H]+ (calculé)',
            instrumentType: 'PubChem Isobar Exact-Mass',
            massErrorPpm: ppm,
            url: `https://pubchem.ncbi.nlm.nih.gov/compound/${encodeURIComponent(cid)}`,
          });
        }
      }
    }

    return matches;
  });
}

const WORKFLOW_TITLES: Record<CheminformaticsWorkflowType, string> = {
  core: 'Descripteurs & Règle de Lipinski / Veber',
  cofolding: 'Hypothèses d’interaction Ligand-Cible (Cofolding)',
  ml: 'Modélisation QSAR / ADMET prédictive',
  physics: 'Thermodynamique, Solvatation & Dynamique moléculaire',
  reactions: 'Analyse Rétrosynthétique & Réactivité',
  doc2mol: 'Extraction Moléculaire Documentaire (Doc2Mol)',
  magma: 'Annotation Substructure MS/MS (MAGMa)',
};

export async function runCheminformaticsWorkflow(params: {
  workflow: CheminformaticsWorkflowType;
  query: string;
  smiles?: string;
  targetProtein?: string;
  fragments?: string;
  notes?: string;
}): Promise<CheminformaticsWorkflowOutput> {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    throw new Error('Clé serveur GEMINI_API_KEY requise pour le module chémoinformatique.');
  }

  let liveGroundedData: ChemicalSearchResult[] = [];
  if (params.query.trim().length >= 2) {
    try {
      liveGroundedData = await searchChemicalsCombined(params.smiles || params.query);
    } catch {
      liveGroundedData = [];
    }
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const groundedContext =
    liveGroundedData.length > 0
      ? `Données réelles PubChem/ChEMBL récupérées :\n${JSON.stringify(liveGroundedData.slice(0, 3), null, 2)}`
      : 'Aucune fiche PubChem/ChEMBL pré-extraite ; reste strictement factuel sur la structure ou formule fournie.';

  const prompt = [
    `Module scientifique demandé : ${WORKFLOW_TITLES[params.workflow]} (${params.workflow}).`,
    `Entrée principale : ${params.query}`,
    params.smiles ? `SMILES : ${params.smiles}` : null,
    params.targetProtein ? `Cible protéique / environnementale : ${params.targetProtein}` : null,
    params.fragments ? `Pics MS/MS ou fragments m/z : ${params.fragments}` : null,
    params.notes ? `Contexte complémentaire : ${params.notes}` : null,
    groundedContext,
    'Réponds en français scientifique rigoureux. Distingue clairement les données observées/calculées des hypothèses théoriques, sans inventer de mesures expérimentales.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            descriptors: {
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
            stepsOrHypotheses: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            cautions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['title', 'summary', 'descriptors', 'stepsOrHypotheses', 'cautions'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}') as Partial<CheminformaticsWorkflowOutput>;
    return {
      workflow: params.workflow,
      title: parsed.title || WORKFLOW_TITLES[params.workflow],
      summary: parsed.summary || 'Analyse synthétisée.',
      descriptors: Array.isArray(parsed.descriptors) ? parsed.descriptors.slice(0, 8) : [],
      stepsOrHypotheses: Array.isArray(parsed.stepsOrHypotheses)
        ? parsed.stepsOrHypotheses.slice(0, 8)
        : [],
      cautions: Array.isArray(parsed.cautions) ? parsed.cautions.slice(0, 4) : [],
      model: 'gemini-4-hydrogen',
    };
  } catch (err) {
    throw new Error(formatAssistantErrorMessage(err));
  }
}

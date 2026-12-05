import { TtlCache } from './cache.ts';

export type LiteratureSource =
  | 'openalex'
  | 'arxiv'
  | 'europepmc'
  | 'biorxiv'
  | 'trials'
  | 'github';

export interface ScientificWorkItem {
  id: string;
  source: LiteratureSource;
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  citationCount: number | null;
  abstract: string;
  url: string;
  doi: string | null;
  tags: string[];
  statusLabel?: string;
}

const searchCache = new TtlCache<ScientificWorkItem[]>(10 * 60 * 1000, 150);

/**
 * Reconstructs plaintext from OpenAlex abstract_inverted_index map.
 */
export function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
  maxWords = 90
): string {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const positioned: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && pos >= 0) {
        positioned.push([pos, word]);
      }
    }
  }
  positioned.sort((a, b) => a[0] - b[0]);
  return positioned
    .slice(0, maxWords)
    .map(([, word]) => word)
    .join(' ')
    .trim();
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure Atom XML feed parser for arXiv API responses.
 */
export function parseArxivAtomFeed(xml: string): ScientificWorkItem[] {
  if (!xml || !xml.includes('<entry>')) return [];
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  const items: ScientificWorkItem[] = [];

  for (const entry of entries) {
    const idRaw = entry.match(/<id>([\s\S]*?)<\/id>/)?.[1]?.trim() ?? '';
    const title = decodeXmlEntities(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const summary = decodeXmlEntities(entry.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? '');
    const published = entry.match(/<published>([\s\S]*?)<\/published>/)?.[1]?.trim() ?? '';
    const yearMatch = published.match(/^(\d{4})/);
    const year = yearMatch ? Number(yearMatch[1]) : null;
    const authorMatches = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) =>
      decodeXmlEntities(m[1])
    );
    const catMatches = [...entry.matchAll(/<category[^>]*term="([^"]+)"/g)].map((m) => m[1]);
    const doiMatch = entry.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/)?.[1]?.trim() ?? null;

    if (title) {
      items.push({
        id: idRaw || `arxiv_${items.length + 1}`,
        source: 'arxiv',
        title,
        authors: authorMatches.slice(0, 5),
        year,
        venue: 'arXiv Preprint',
        citationCount: null,
        abstract: summary.slice(0, 500),
        url: idRaw || 'https://arxiv.org/',
        doi: doiMatch,
        tags: catMatches.slice(0, 4),
      });
    }
  }
  return items;
}

export function parseClinicalTrialsV2(payload: unknown): ScientificWorkItem[] {
  const studies = (payload as { studies?: Array<Record<string, any>> })?.studies;
  if (!Array.isArray(studies)) return [];
  const out: ScientificWorkItem[] = [];

  for (const st of studies) {
    const ps = st.protocolSection ?? {};
    const idMod = ps.identificationModule ?? {};
    const statusMod = ps.statusModule ?? {};
    const descMod = ps.descriptionModule ?? {};
    const designMod = ps.designModule ?? {};
    const condMod = ps.conditionsModule ?? {};
    const nctId = String(idMod.nctId || '');
    const title = String(idMod.briefTitle || idMod.officialTitle || nctId || '');
    if (!title) continue;

    const startDate = String(statusMod.startDateStruct?.date || '');
    const yearMatch = startDate.match(/^(\d{4})/);
    const phases = Array.isArray(designMod.phases) ? designMod.phases.map(String) : [];
    const conditions = Array.isArray(condMod.conditions) ? condMod.conditions.map(String) : [];

    out.push({
      id: nctId || `NCT_${out.length + 1}`,
      source: 'trials',
      title,
      authors: idMod.organization?.fullName ? [String(idMod.organization.fullName)] : [],
      year: yearMatch ? Number(yearMatch[1]) : null,
      venue: `ClinicalTrials.gov · ${phases.join('/') || 'Étude'}`,
      citationCount: null,
      abstract: String(descMod.briefSummary || '').slice(0, 500),
      url: nctId
        ? `https://clinicaltrials.gov/study/${encodeURIComponent(nctId)}`
        : 'https://clinicaltrials.gov/',
      doi: null,
      tags: conditions.slice(0, 4),
      statusLabel: String(statusMod.overallStatus || ''),
    });
  }
  return out;
}

export function parseGitHubRepos(payload: unknown): ScientificWorkItem[] {
  const items = (payload as { items?: Array<Record<string, any>> })?.items;
  if (!Array.isArray(items)) return [];
  return items.map((repo) => ({
    id: `gh_${repo.id ?? repo.full_name}`,
    source: 'github',
    title: String(repo.full_name || repo.name || ''),
    authors: repo.owner?.login ? [String(repo.owner.login)] : [],
    year: typeof repo.updated_at === 'string' ? Number(repo.updated_at.slice(0, 4)) || null : null,
    venue: `GitHub · ${repo.language || 'Code'}`,
    citationCount: typeof repo.stargazers_count === 'number' ? repo.stargazers_count : null,
    abstract: String(repo.description || 'Dépôt open-source scientifique.'),
    url: String(repo.html_url || 'https://github.com/'),
    doi: null,
    tags: Array.isArray(repo.topics) ? repo.topics.slice(0, 4).map(String) : [],
    statusLabel: repo.license?.spdx_id ? String(repo.license.spdx_id) : undefined,
  }));
}

async function fetchOpenAlex(query: string, limit: number): Promise<ScientificWorkItem[]> {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(
    query
  )}&per-page=${limit}&sort=relevance_score:desc`;
  const resp = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE-Science/2.0' },
    signal: AbortSignal.timeout(9000),
  });
  if (!resp.ok) throw new Error(`OpenAlex HTTP ${resp.status}`);
  const data = (await resp.json()) as { results?: Array<Record<string, any>> };
  return (data.results ?? []).map((w) => ({
    id: String(w.id || ''),
    source: 'openalex' as const,
    title: String(w.display_name || w.title || ''),
    authors: Array.isArray(w.authorships)
      ? w.authorships
          .map((a: any) => a?.author?.display_name)
          .filter((n: any): n is string => typeof n === 'string')
          .slice(0, 5)
      : [],
    year: typeof w.publication_year === 'number' ? w.publication_year : null,
    venue: String(w.primary_location?.source?.display_name || 'OpenAlex'),
    citationCount: typeof w.cited_by_count === 'number' ? w.cited_by_count : null,
    abstract: reconstructOpenAlexAbstract(w.abstract_inverted_index),
    url: String(w.doi || w.id || 'https://openalex.org/'),
    doi: typeof w.doi === 'string' ? w.doi.replace(/^https?:\/\/doi\.org\//i, '') : null,
    tags: Array.isArray(w.concepts)
      ? w.concepts
          .map((c: any) => c?.display_name)
          .filter((t: any): t is string => typeof t === 'string')
          .slice(0, 4)
      : [],
  }));
}

async function fetchArxiv(query: string, limit: number): Promise<ScientificWorkItem[]> {
  const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(
    query
  )}&start=0&max_results=${limit}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'AQUA-PULSE-Science/2.0' },
    signal: AbortSignal.timeout(9000),
  });
  if (!resp.ok) throw new Error(`arXiv HTTP ${resp.status}`);
  const xml = await resp.text();
  return parseArxivAtomFeed(xml);
}

async function fetchEuropePmc(
  query: string,
  limit: number,
  preprintOnly: boolean
): Promise<ScientificWorkItem[]> {
  const qExpr = preprintOnly
    ? `(${query}) AND SRC:PPR AND (PUB_TYPE:"preprint")`
    : query;
  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(
    qExpr
  )}&format=json&resultType=core&pageSize=${limit}`;
  const resp = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE-Science/2.0' },
    signal: AbortSignal.timeout(9000),
  });
  if (!resp.ok) throw new Error(`EuropePMC HTTP ${resp.status}`);
  const data = (await resp.json()) as { resultList?: { result?: Array<Record<string, any>> } };
  const results = data.resultList?.result ?? [];
  return results.map((r) => {
    const pmid = r.pmid ? String(r.pmid) : '';
    const pmcid = r.pmcid ? String(r.pmcid) : '';
    const doi = typeof r.doi === 'string' ? r.doi : null;
    const isBiorxiv = preprintOnly || String(r.bookOrReportDetails?.publisher || '').toLowerCase().includes('biorxiv');
    const source: LiteratureSource = preprintOnly ? 'biorxiv' : 'europepmc';
    const docUrl = doi
      ? `https://doi.org/${encodeURIComponent(doi)}`
      : pmcid
      ? `https://europepmc.org/article/PMC/${encodeURIComponent(pmcid)}`
      : pmid
      ? `https://europepmc.org/article/MED/${encodeURIComponent(pmid)}`
      : 'https://europepmc.org/';
    return {
      id: String(r.id || doi || pmid || Math.random()),
      source,
      title: String(r.title || ''),
      authors: typeof r.authorString === 'string' ? r.authorString.split(',').map((s) => s.trim()).slice(0, 5) : [],
      year: r.pubYear ? Number(r.pubYear) || null : null,
      venue: isBiorxiv
        ? String(r.bookOrReportDetails?.publisher || 'bioRxiv / Preprint')
        : String(r.journalTitle || r.source || 'Europe PMC'),
      citationCount: typeof r.citedByCount === 'number' ? r.citedByCount : null,
      abstract: decodeXmlEntities(String(r.abstractText || '')).slice(0, 500),
      url: docUrl,
      doi,
      tags: Array.isArray(r.keywordList?.keyword)
        ? r.keywordList.keyword.slice(0, 4).map(String)
        : [],
    };
  });
}

async function fetchClinicalTrials(query: string, limit: number): Promise<ScientificWorkItem[]> {
  const url = `https://clinicaltrials.gov/api/v2/studies?query.term=${encodeURIComponent(
    query
  )}&pageSize=${limit}`;
  const resp = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE-Science/2.0' },
    signal: AbortSignal.timeout(9000),
  });
  if (!resp.ok) throw new Error(`ClinicalTrials HTTP ${resp.status}`);
  return parseClinicalTrialsV2(await resp.json());
}

async function fetchGitHubRepos(query: string, limit: number): Promise<ScientificWorkItem[]> {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    query
  )}&sort=stars&order=desc&per_page=${limit}`;
  const resp = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'AQUA-PULSE-Science/2.0',
    },
    signal: AbortSignal.timeout(9000),
  });
  if (!resp.ok) throw new Error(`GitHub HTTP ${resp.status}`);
  return parseGitHubRepos(await resp.json());
}

export async function searchScientificLiterature(params: {
  query: string;
  source?: LiteratureSource | 'all';
  limit?: number;
}): Promise<{
  query: string;
  source: string;
  items: ScientificWorkItem[];
  warnings: string[];
}> {
  const q = params.query.trim().slice(0, 200);
  if (q.length < 2) {
    throw new Error('La requête scientifique doit contenir au moins 2 caractères.');
  }
  const source = params.source ?? 'all';
  const perSourceLimit = Math.min(12, Math.max(3, params.limit ?? 6));
  const cacheKey = `${source}|${perSourceLimit}|${q.toLowerCase()}`;

  const cached = searchCache.get(cacheKey);
  if (cached) {
    return { query: q, source, items: cached, warnings: [] };
  }

  const tasks: Array<{ name: LiteratureSource; run: Promise<ScientificWorkItem[]> }> = [];
  if (source === 'all' || source === 'openalex') {
    tasks.push({ name: 'openalex', run: fetchOpenAlex(q, perSourceLimit) });
  }
  if (source === 'all' || source === 'arxiv') {
    tasks.push({ name: 'arxiv', run: fetchArxiv(q, perSourceLimit) });
  }
  if (source === 'all' || source === 'europepmc') {
    tasks.push({ name: 'europepmc', run: fetchEuropePmc(q, perSourceLimit, false) });
  }
  if (source === 'all' || source === 'biorxiv') {
    tasks.push({ name: 'biorxiv', run: fetchEuropePmc(q, perSourceLimit, true) });
  }
  if (source === 'trials') {
    tasks.push({ name: 'trials', run: fetchClinicalTrials(q, perSourceLimit) });
  }
  if (source === 'github') {
    tasks.push({ name: 'github', run: fetchGitHubRepos(q, perSourceLimit) });
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.run));
  const items: ScientificWorkItem[] = [];
  const warnings: string[] = [];

  settled.forEach((res, idx) => {
    const srcName = tasks[idx].name;
    if (res.status === 'fulfilled') {
      items.push(...res.value);
    } else {
      warnings.push(`${srcName}: ${res.reason instanceof Error ? res.reason.message : 'indisponible'}`);
    }
  });

  if (items.length === 0 && warnings.length === tasks.length) {
    throw new Error(`Sources scientifiques temporairement indisponibles (${warnings.join(' · ')}).`);
  }

  searchCache.set(cacheKey, items);
  return { query: q, source, items, warnings };
}

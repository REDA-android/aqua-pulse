const SPECTRAL_INDICES_URL =
  'https://raw.githubusercontent.com/awesome-spectral-indices/awesome-spectral-indices/main/output/spectral-indices-dict.json';
const GEE_DATASETS_URL =
  'https://raw.githubusercontent.com/samapriya/awesome-gee-community-datasets/master/community_datasets.json';

export interface SpectralIndexItem {
  short_name: string;
  long_name: string;
  formula: string;
  bands: string[];
  application_domain: string;
  platforms: string[];
  reference: string;
}

export interface GeeDatasetItem {
  id: string;
  title: string;
  type: string;
  provider: string;
  tags: string[];
  docs: string;
  sample_code: string;
  start_date: string;
  end_date: string;
}

let indicesCache: SpectralIndexItem[] | null = null;
let indicesPromise: Promise<SpectralIndexItem[]> | null = null;
let datasetsCache: GeeDatasetItem[] | null = null;
let datasetsPromise: Promise<GeeDatasetItem[]> | null = null;

export async function loadSpectralIndices(): Promise<SpectralIndexItem[]> {
  if (indicesCache !== null) return indicesCache;
  if (indicesPromise !== null) return indicesPromise;

  indicesPromise = (async () => {
    const resp = await fetch(SPECTRAL_INDICES_URL, { signal: AbortSignal.timeout(20000) });
    if (!resp.ok) {
      throw new Error(`Spectral indices fetch HTTP ${resp.status}`);
    }
    const raw = (await resp.json()) as Record<string, unknown>;
    const indicesMap = (raw.SpectralIndices ?? raw) as Record<string, Record<string, unknown>>;

    const items: SpectralIndexItem[] = [];
    for (const [shortName, meta] of Object.entries(indicesMap)) {
      if (!meta || typeof meta !== 'object') continue;
      items.push({
        short_name: shortName,
        long_name: String(meta.long_name ?? shortName),
        formula: String(meta.formula ?? ''),
        bands: Array.isArray(meta.bands) ? meta.bands.map(String) : [],
        application_domain: String(meta.application_domain ?? 'other'),
        platforms: Array.isArray(meta.platforms) ? meta.platforms.map(String) : [],
        reference: String(meta.reference ?? ''),
      });
    }

    items.sort((a, b) => a.short_name.localeCompare(b.short_name));
    indicesCache = items;
    return items;
  })().finally(() => {
    indicesPromise = null;
  });

  return indicesPromise;
}

export async function loadGeeDatasets(): Promise<GeeDatasetItem[]> {
  if (datasetsCache !== null) return datasetsCache;
  if (datasetsPromise !== null) return datasetsPromise;

  datasetsPromise = (async () => {
    const resp = await fetch(GEE_DATASETS_URL, { signal: AbortSignal.timeout(25000) });
    if (!resp.ok) {
      throw new Error(`GEE datasets fetch HTTP ${resp.status}`);
    }
    const rawList = (await resp.json()) as Record<string, unknown>[];

    const items: GeeDatasetItem[] = [];
    for (const d of rawList) {
      if (!d || typeof d !== 'object') continue;
      const tagsRaw = d.tags;
      let tags: string[] = [];
      if (typeof tagsRaw === 'string') {
        tags = tagsRaw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
      } else if (Array.isArray(tagsRaw)) {
        tags = tagsRaw.map((t) => String(t).trim()).filter(Boolean);
      }

      items.push({
        id: String(d.id ?? ''),
        title: String(d.title ?? d.id ?? 'Dataset'),
        type: String(d.type ?? 'image_collection'),
        provider: String(d.provider ?? ''),
        tags: tags.slice(0, 6),
        docs: String(d.docs ?? ''),
        sample_code: String(d.sample_code ?? ''),
        start_date: String(d.start_date ?? ''),
        end_date: String(d.end_date ?? ''),
      });
    }

    datasetsCache = items;
    return items;
  })().finally(() => {
    datasetsPromise = null;
  });

  return datasetsPromise;
}

export function warmCatalogCache(): void {
  void loadSpectralIndices().catch(() => {});
  void loadGeeDatasets().catch(() => {});
}

export async function querySpectralIndices(
  q = '',
  domain = 'all',
  limit = 30,
  offset = 0
) {
  const allItems = await loadSpectralIndices();
  const ql = q.trim().toLowerCase();
  const dom = domain.trim().toLowerCase();

  const filtered = allItems.filter((item) => {
    if (dom && dom !== 'all' && item.application_domain.toLowerCase() !== dom) {
      return false;
    }
    if (ql) {
      const hay = `${item.short_name} ${item.long_name} ${item.formula} ${item.application_domain}`.toLowerCase();
      if (!hay.includes(ql)) return false;
    }
    return true;
  });

  const domains = Array.from(new Set(allItems.map((i) => i.application_domain))).sort();
  return {
    total_catalog: allItems.length,
    total_matched: filtered.length,
    domains,
    items: filtered.slice(offset, offset + limit),
  };
}

export async function queryGeeDatasets(q = '', limit = 24, offset = 0) {
  const allItems = await loadGeeDatasets();
  const ql = q.trim().toLowerCase();

  const filtered = ql
    ? allItems.filter((item) => {
        const hay = `${item.title} ${item.id} ${item.provider} ${item.tags.join(' ')}`.toLowerCase();
        return hay.includes(ql);
      })
    : allItems;

  return {
    total_catalog: allItems.length,
    total_matched: filtered.length,
    items: filtered.slice(offset, offset + limit),
  };
}

export async function getCatalogStats() {
  const [indices, datasets] = await Promise.all([loadSpectralIndices(), loadGeeDatasets()]);
  const waterCount = indices.filter((i) => i.application_domain.toLowerCase() === 'water').length;
  return {
    spectral_indices_total: indices.length,
    water_indices_total: waterCount,
    gee_datasets_total: datasets.length,
  };
}

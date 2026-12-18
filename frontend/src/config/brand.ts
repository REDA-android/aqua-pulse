/**
 * Shared client-side brand identity configuration for Orbis.
 * Single source of truth for visible UI wordmarks, splash screen labels,
 * export filenames, and report headers.
 */
export const APP_BRAND = {
  name: 'Orbis',
  initials: 'OB',
  slug: 'orbis',
  compactSlug: 'orbis',
  subtitleFr: 'Géosciences & observation planétaire',
  subtitleEn: 'Planetary & Geological Intelligence',
  documentTitle: 'Orbis — Planetary & Geological Intelligence',
  pdfHeaderLine: 'ORBIS | RAPPORT GÉOSCIENCES & ANALYSE SPECTRALE',
  pdfFooterSources:
    'Orbis | Sources : Sentinel-2, AlphaEarth 64D, NASA POWER, SoilGrids, USGS, GBIF',
  defaultChatSessionTitle: 'Session Orbis',
  spectralOverlayName: 'Orbis Spectral Overlay',
  voiceFallbackLabel: 'Orbis · Audio temps réel',
} as const;

export function slugifyExportSegment(raw: string, fallback = 'zone', maxLength = 42): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength);
  return cleaned || fallback;
}

export function buildPdfReportFilename(placeName: string, dateTag: string): string {
  const safePlace = placeName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42) || 'Zone';
  return `${APP_BRAND.name}_${safePlace}_${dateTag}.pdf`;
}

export function buildAoiGeoJsonFilename(aoiName: string): string {
  const slug = slugifyExportSegment(aoiName, 'aoi', 32);
  return `${APP_BRAND.slug}-${slug}.geojson`;
}

export function buildAoiStatsCsvFilename(aoiName: string, indexCode: string): string {
  const slug = slugifyExportSegment(aoiName, 'aoi', 32);
  const safeIndex = indexCode.replace(/[^a-zA-Z0-9_-]+/g, '') || 'INDEX';
  return `${APP_BRAND.slug}-stats-${slug}-${safeIndex}.csv`;
}

export function buildLabDatasetFilename(timestampMs: number, ext: string): string {
  const safeExt = ext.replace(/[^a-zA-Z0-9]+/g, '').toLowerCase() || 'json';
  return `${APP_BRAND.compactSlug}_dataset_${timestampMs}.${safeExt}`;
}

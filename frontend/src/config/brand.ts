/**
 * Shared client-side brand identity configuration for TERRA-PULSE.
 * Single source of truth for visible UI wordmarks, splash screen labels,
 * export filenames, and report headers.
 */
export const APP_BRAND = {
  name: 'TERRA-PULSE',
  initials: 'TP',
  slug: 'terra-pulse',
  compactSlug: 'terrapulse',
  subtitleFr: 'Intelligence hydrique spatiale',
  subtitleEn: 'Spatial Hydric Intelligence',
  documentTitle: 'TERRA-PULSE — Spatial Hydric Intelligence',
  pdfHeaderLine: 'TERRA-PULSE | RAPPORT SCIENTIFIQUE HYDRIQUE & SPECTRAL',
  pdfFooterSources:
    'TERRA-PULSE | Sources : NASA POWER, NASA GIBS SMAP L4, Open-Meteo/WeatherNext, Sentinel-2, SoilGrids, GBIF',
  defaultChatSessionTitle: 'Session TERRA-PULSE',
  spectralOverlayName: 'TERRA-PULSE Spectral Overlay',
  voiceFallbackLabel: 'TERRA-PULSE · Audio temps réel',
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

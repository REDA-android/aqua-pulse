import type { AnalysisResponse, LiveSpectralTile } from '../types';

export type SpectralScope = 'map' | 'zone';

export interface TerrainSuggestion {
  index: string;
  terrainType: string;
  reason: string;
  confidence: 'haute' | 'moyenne';
  secondaryIndex: string;
}

export interface ThresholdStop {
  range: string;
  label: string;
  swatch: string;
}

export interface SpectralLegendSpec {
  index: string;
  title: string;
  fullRange: string;
  displayRange: string;
  minLabel: string;
  maxLabel: string;
  gradient: string;
  thresholds: ThresholdStop[];
}

const WATER_NAME_RE =
  /\b(lac|lake|barrage|dam|r[eé]servoir|reservoir|oued|river|fleuve|rivi[eè]re|marais|wetland|lagune|estuaire|delta|canal|[eé]tang|pond|baie|bay|port|oasis|source)\b/i;

const FOREST_OR_CROP_NAME_RE =
  /\b(for[eê]t|forest|parc|park|plaine|plain|vall[eé]e|valley|agric|verger|ferme|bois|jungle|savane)\b/i;

export function recommendSpectralIndex(analysis: AnalysisResponse | null): TerrainSuggestion {
  if (!analysis) {
    return {
      index: 'NDWI',
      terrainType: 'Exploration globale',
      reason: 'Indice eau par défaut — sélectionnez un point sur la carte pour affiner selon le terrain.',
      confidence: 'moyenne',
      secondaryIndex: 'NDVI',
    };
  }

  const placeName = analysis.location.name || '';
  const rootWet =
    analysis.nasa_power.summary.latest_soil_wetness_root ??
    analysis.nasa_power.summary.mean_soil_wetness_root ??
    analysis.nasa_power.summary.mean_soil_wetness_top;
  const precip30d = analysis.nasa_power.summary.total_precip_30d_mm ?? 0;
  const maxTemp7d = analysis.weathernext.summary.max_temp_7d_c;
  const netBalance7d = analysis.weathernext.summary.net_water_balance_7d_mm ?? 0;
  const elevationM = analysis.weathernext.elevation_m;
  const soilMoisture01 = analysis.earth_science?.soil_depths?.moisture_0_1cm ?? null;

  const soilgrids = analysis.earth_science?.soilgrids;
  const sandPct = soilgrids?.status === 'live' ? soilgrids.sand_pct : null;
  const clayPct = soilgrids?.status === 'live' ? soilgrids.clay_pct : null;
  const organicCarbon = soilgrids?.status === 'live' ? soilgrids.organic_carbon_g_kg : null;

  const gbif = analysis.earth_science?.gbif_biodiversity;
  const plantaeCount = gbif?.status === 'live' ? gbif.kingdom_counts.plantae : 0;

  // 1. Water bodies, dams, rivers & wetlands
  const hasWaterName = WATER_NAME_RE.test(placeName);
  const isWetTerrain =
    (rootWet !== null && rootWet >= 0.7) ||
    (soilMoisture01 !== null && soilMoisture01 >= 0.36 && precip30d >= 50);

  if (hasWaterName || isWetTerrain) {
    const wetPct = rootWet !== null ? `${Math.round(rootWet * 100)}%` : 'élevée';
    return {
      index: 'NDWI',
      terrainType: hasWaterName ? 'Point d’eau / Zone hydrographique' : 'Zone humide / Sol saturé',
      reason: hasWaterName
        ? `Proximité hydrographique détectée (${placeName.split(',')[0]}) · suivi eau libre (B03/B08).`
        : `Humidité racinaire élevée (${wetPct}) et cumul 30j de ${precip30d.toFixed(0)} mm.`,
      confidence: 'haute',
      secondaryIndex: 'MNDWI',
    };
  }

  // 2. High-altitude alpine / nival terrain
  if (elevationM !== null && elevationM >= 2200 && maxTemp7d !== null && maxTemp7d <= 5) {
    return {
      index: 'NDSI',
      terrainType: 'Relief alpin / Neige & fonte',
      reason: `Altitude ${Math.round(elevationM)} m et températures froides (${maxTemp7d.toFixed(1)} °C) propices au suivi nival.`,
      confidence: 'haute',
      secondaryIndex: 'NDWI',
    };
  }

  // 3. Arid, sandy, bare-soil or high thermal stress zones
  const isSandyOrArid =
    (sandPct !== null && sandPct >= 55 && precip30d < 25) ||
    (rootWet !== null && rootWet < 0.35 && precip30d < 18);
  const isHighThermal = maxTemp7d !== null && maxTemp7d >= 35 && netBalance7d < -25;

  if (isHighThermal && analysis.risk.score >= 70) {
    return {
      index: 'NBR',
      terrainType: 'Zone sèche à stress thermique critique',
      reason: `Pic thermique à ${maxTemp7d!.toFixed(1)} °C et déficit hydrique (${netBalance7d.toFixed(0)} mm) — idéal pour détecter les sols dégradés ou brûlés.`,
      confidence: 'haute',
      secondaryIndex: 'BSI',
    };
  }

  if (isSandyOrArid) {
    const details: string[] = [];
    if (sandPct !== null) details.push(`${Math.round(sandPct)}% sable`);
    if (rootWet !== null) details.push(`humidité ${Math.round(rootWet * 100)}%`);
    details.push(`pluie 30j ${precip30d.toFixed(0)} mm`);
    return {
      index: 'BSI',
      terrainType: 'Terrain aride / Sol nu dominant',
      reason: `Sol minéral exposé (${details.join(' · ')}) — BSI isole la nudité et l'érosion des sols.`,
      confidence: 'haute',
      secondaryIndex: 'NDWI',
    };
  }

  // 4. Vegetated, agricultural or forest zones
  const isVegetated =
    FOREST_OR_CROP_NAME_RE.test(placeName) ||
    plantaeCount >= 12 ||
    (organicCarbon !== null && organicCarbon >= 16 && (clayPct === null || clayPct >= 15)) ||
    (precip30d >= 30 && rootWet !== null && rootWet >= 0.45);

  if (isVegetated) {
    if (analysis.risk.score >= 55 || netBalance7d <= -20) {
      return {
        index: 'NDMI',
        terrainType: 'Couvert végétal sous contrainte hydrique',
        reason: `Végétation active avec déficit prévu de ${netBalance7d.toFixed(0)} mm — NDMI mesure la teneur en eau foliaire.`,
        confidence: 'haute',
        secondaryIndex: 'NDVI',
      };
    }
    return {
      index: 'NDVI',
      terrainType: 'Zone végétalisée / Agricole',
      reason:
        plantaeCount >= 12
          ? `Couvert biologique actif (${plantaeCount} occurrences végétales) · suivi de vigueur chlorophyllienne.`
          : `Conditions hydriques favorables (${precip30d.toFixed(0)} mm / 30j) pour le suivi de biomasse.`,
      confidence: 'haute',
      secondaryIndex: 'NDMI',
    };
  }

  // 5. Semi-arid / transitional mixed terrain
  if (rootWet !== null && rootWet < 0.5) {
    return {
      index: 'SAVI',
      terrainType: 'Zone semi-aride à végétation éparse',
      reason: `Couvert discontinu (humidité ${Math.round(rootWet * 100)}%) — SAVI corrige la réflectance du sol nu.`,
      confidence: 'moyenne',
      secondaryIndex: 'NDWI',
    };
  }

  return {
    index: 'NDWI',
    terrainType: 'Bassin mixte / Transition hydrique',
    reason: 'Suivi direct de l’humidité de surface et des réserves hydriques locales à 10 m.',
    confidence: 'moyenne',
    secondaryIndex: 'NDVI',
  };
}

const LEGEND_SPECS: Record<string, SpectralLegendSpec> = {
  NDVI: {
    index: 'NDVI',
    title: 'Vigueur Végétale (Normalized Difference Vegetation)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.20 à +0.85',
    minLabel: '-0.20 · Sol nu',
    maxLabel: '+0.85 · Forêt dense',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
    thresholds: [
      { range: '< 0.00', label: 'Eau, ombre ou minéral', swatch: '#a50026' },
      { range: '0.00 – 0.20', label: 'Sol nu, sable ou bâti', swatch: '#f46d43' },
      { range: '0.20 – 0.50', label: 'Végétation éparse / stress', swatch: '#ffffbf' },
      { range: '> 0.50', label: 'Couvert végétal dense', swatch: '#006837' },
    ],
  },
  NDWI: {
    index: 'NDWI',
    title: 'Eau de Surface (McFeeters Green - NIR)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.60 à +0.60',
    minLabel: '-0.60 · Aride',
    maxLabel: '+0.60 · Eau libre',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    thresholds: [
      { range: '< -0.30', label: 'Sol sec, aride ou roche', swatch: '#a50026' },
      { range: '-0.30 – 0.00', label: 'Couvert sec / urbain', swatch: '#f46d43' },
      { range: '0.00 – 0.20', label: 'Sol saturé / zone humide', swatch: '#74add1' },
      { range: '> 0.20', label: 'Eau libre (lac, barrage)', swatch: '#313695' },
    ],
  },
  MNDWI: {
    index: 'MNDWI',
    title: 'Eau Urbaine & Barrages (Green - SWIR1)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.60 à +0.60',
    minLabel: '-0.60 · Bâti / Sec',
    maxLabel: '+0.60 · Eau pure',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    thresholds: [
      { range: '< 0.00', label: 'Bâti, sol sec ou végétation', swatch: '#f46d43' },
      { range: '0.00 – 0.25', label: 'Zone humide ou vaseuse', swatch: '#74add1' },
      { range: '> 0.25', label: 'Plan d’eau profond sans bruit urbain', swatch: '#313695' },
    ],
  },
  NDMI: {
    index: 'NDMI',
    title: 'Humidité Foliaire (NIR - SWIR1)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.60 à +0.60',
    minLabel: '-0.60 · Stress sec',
    maxLabel: '+0.60 · Hydraté',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    thresholds: [
      { range: '< -0.20', label: 'Sol nu ou stress hydrique sévère', swatch: '#a50026' },
      { range: '-0.20 – 0.10', label: 'Végétation en déficit hydrique', swatch: '#ffffbf' },
      { range: '0.10 – 0.40', label: 'Canopée hydratée modérée', swatch: '#74add1' },
      { range: '> 0.40', label: 'Forte teneur en eau foliaire', swatch: '#313695' },
    ],
  },
  NBR: {
    index: 'NBR',
    title: 'Brûlures & Stress Thermique (NIR - SWIR2)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.50 à +0.60',
    minLabel: '-0.50 · Sévère',
    maxLabel: '+0.60 · Sain',
    gradient: 'linear-gradient(to right, #000004, #57106e, #bc3754, #f98e09, #fcffa4)',
    thresholds: [
      { range: '< -0.25', label: 'Surface fortement brûlée / nue', swatch: '#57106e' },
      { range: '-0.25 – 0.10', label: 'Zone dégradée / sèche', swatch: '#bc3754' },
      { range: '0.10 – 0.35', label: 'Couvert en régénération', swatch: '#f98e09' },
      { range: '> 0.35', label: 'Végétation saine intacte', swatch: '#fcffa4' },
    ],
  },
  BSI: {
    index: 'BSI',
    title: 'Indice de Sol Nu & Érosion (Bare Soil Index)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.50 à +0.60',
    minLabel: '-0.50 · Couvert dense',
    maxLabel: '+0.60 · Sol nu',
    gradient: 'linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)',
    thresholds: [
      { range: '< -0.10', label: 'Eau ou végétation fermée', swatch: '#3b528b' },
      { range: '-0.10 – 0.15', label: 'Transition sol / couvert épars', swatch: '#21918c' },
      { range: '> 0.15', label: 'Sol nu, sable ou minéral exposé', swatch: '#fde725' },
    ],
  },
  SAVI: {
    index: 'SAVI',
    title: 'Végétation Ajustée au Sol (L = 0.5)',
    fullRange: '-1.5 à +1.5',
    displayRange: '-0.20 à +0.85',
    minLabel: '-0.20 · Sol nu',
    maxLabel: '+0.85 · Dense',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
    thresholds: [
      { range: '< 0.10', label: 'Sol nu ou minéral dominant', swatch: '#f46d43' },
      { range: '0.10 – 0.35', label: 'Culture éparse / semi-aride', swatch: '#ffffbf' },
      { range: '> 0.35', label: 'Couvert végétal continu', swatch: '#006837' },
    ],
  },
  EVI: {
    index: 'EVI',
    title: 'Végétation Améliorée (Enhanced Vegetation)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.20 à +0.85',
    minLabel: '-0.20 · Sol nu',
    maxLabel: '+0.85 · Dense',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
    thresholds: [
      { range: '< 0.15', label: 'Sol nu ou surface minérale', swatch: '#f46d43' },
      { range: '0.15 – 0.45', label: 'Prairie / culture modérée', swatch: '#ffffbf' },
      { range: '> 0.45', label: 'Forte densité chlorophyllienne', swatch: '#006837' },
    ],
  },
  NDSI: {
    index: 'NDSI',
    title: 'Couverture Neige & Glace (Green - SWIR1)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.50 à +0.60',
    minLabel: '-0.50 · Sans neige',
    maxLabel: '+0.60 · Neige / Glace',
    gradient: 'linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)',
    thresholds: [
      { range: '< 0.20', label: 'Sol rocheux ou végétation', swatch: '#3b528b' },
      { range: '0.20 – 0.40', label: 'Neige partielle / fonte', swatch: '#21918c' },
      { range: '> 0.40', label: 'Couverture neigeuse / glaciaire', swatch: '#fde725' },
    ],
  },
  AWEInsh: {
    index: 'AWEInsh',
    title: 'Extraction Eau Sans Ombre (AWEI non-shadow)',
    fullRange: '-2.0 à +2.0',
    displayRange: '-0.60 à +0.60',
    minLabel: '-0.60 · Terre sèche',
    maxLabel: '+0.60 · Eau nette',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    thresholds: [
      { range: '< 0.00', label: 'Sol sec ou couverture terrestre', swatch: '#f46d43' },
      { range: '0.00 – 0.25', label: 'Berge humide / faible profondeur', swatch: '#74add1' },
      { range: '> 0.25', label: 'Plan d’eau libre confirmé', swatch: '#313695' },
    ],
  },
  WRI: {
    index: 'WRI',
    title: 'Ratio Eau / Végétation-SWIR (Water Ratio Index)',
    fullRange: '0.0 à +4.0',
    displayRange: '-0.60 à +0.60',
    minLabel: 'Bas · Sec',
    maxLabel: 'Élevé · Eau',
    gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    thresholds: [
      { range: '< 0.80', label: 'Sol sec ou végétation terrestre', swatch: '#f46d43' },
      { range: '0.80 – 1.00', label: 'Zone humide de transition', swatch: '#74add1' },
      { range: '> 1.00', label: 'Surface en eau libre', swatch: '#313695' },
    ],
  },
};

export function getSpectralLegendSpec(
  indexCode: string,
  liveTile?: LiveSpectralTile | null
): SpectralLegendSpec {
  const normalized = (indexCode || 'NDWI').trim();
  const direct = LEGEND_SPECS[normalized] || LEGEND_SPECS[normalized.toUpperCase()];
  if (direct) {
    return {
      ...direct,
      gradient: liveTile?.legend.gradient || direct.gradient,
    };
  }

  const domain = (liveTile?.domain || '').toLowerCase();
  if (domain === 'vegetation') {
    return {
      ...LEGEND_SPECS.NDVI,
      index: normalized,
      title: liveTile?.long_name || `Indice Végétation (${normalized})`,
      gradient: liveTile?.legend.gradient || LEGEND_SPECS.NDVI.gradient,
    };
  }

  if (domain === 'burn') {
    return {
      ...LEGEND_SPECS.NBR,
      index: normalized,
      title: liveTile?.long_name || `Indice Thermique / Brûlure (${normalized})`,
      gradient: liveTile?.legend.gradient || LEGEND_SPECS.NBR.gradient,
    };
  }

  return {
    index: normalized,
    title: liveTile?.long_name || `Indice Spectral (${normalized})`,
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.60 à +0.60',
    minLabel: liveTile?.legend.left || 'Valeur basse (-0.6)',
    maxLabel: liveTile?.legend.right || 'Valeur élevée (+0.6)',
    gradient:
      liveTile?.legend.gradient ||
      'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    thresholds: [
      { range: '< -0.20', label: 'Réponse spectrale faible / sèche', swatch: '#a50026' },
      { range: '-0.20 – 0.15', label: 'Zone intermédiaire de transition', swatch: '#ffffbf' },
      { range: '> 0.15', label: 'Forte réponse du paramètre ciblé', swatch: '#313695' },
    ],
  };
}

/**
 * Computes CSS `clip-path: circle(Rpx at cxpx cypx)` in Leaflet layer-pane coordinates
 * for confining a spectral overlay strictly to the selected analysis perimeter.
 */
export function computeLeafletZoneCircleClip(
  centerPx: { x: number; y: number },
  edgePx: { x: number; y: number },
  minRadiusPx = 28
): string {
  const dx = edgePx.x - centerPx.x;
  const dy = edgePx.y - centerPx.y;
  const radius = Math.max(minRadiusPx, Math.round(Math.hypot(dx, dy)));
  const cx = Math.round(centerPx.x);
  const cy = Math.round(centerPx.y);
  return `circle(${radius}px at ${cx}px ${cy}px)`;
}

/**
 * Computes approximate geographic bounding box (`[[south, west], [north, east]]`) for a radius in meters.
 */
export function computeZoneLatLngBounds(
  lat: number,
  lon: number,
  radiusMeters: number
): [[number, number], [number, number]] {
  const safeRadius = Math.max(500, radiusMeters);
  const dLat = safeRadius / 111_320;
  const cosLat = Math.max(0.15, Math.abs(Math.cos((lat * Math.PI) / 180)));
  const dLon = safeRadius / (111_320 * cosLat);
  return [
    [lat - dLat, lon - dLon],
    [lat + dLat, lon + dLon],
  ];
}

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
  midLabel: string;
  maxLabel: string;
  meaning: string;
  gradient: string;
  thresholds: ThresholdStop[];
}

const YLGNBU_GRADIENT =
  'linear-gradient(to right, #ffffd9, #edf8b1, #7fcdbb, #41b6c4, #225ea8, #081d58)';
const RDYLGN_GRADIENT =
  'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)';
const RDYLGN_REV_GRADIENT =
  'linear-gradient(to right, #006837, #66bd63, #ffffbf, #f46d43, #a50026)';
const RDYLBU_GRADIENT =
  'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)';
const PUBU_GRADIENT =
  'linear-gradient(to right, #fff7fb, #d0d1e6, #74a9cf, #0570b0, #023858)';
const YLORRD_GRADIENT =
  'linear-gradient(to right, #ffffcc, #feb24c, #f03b20, #bd0026)';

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
    displayRange: '-0.10 à +0.85',
    minLabel: 'Sol nu (-0.10)',
    midLabel: 'Épars (0.35)',
    maxLabel: 'Dense (+0.85)',
    meaning: 'Rouge = eau/sol nu · Jaune = végétation éparse · Vert = forêt dense',
    gradient: RDYLGN_GRADIENT,
    thresholds: [
      { range: '< 0.00', label: 'Eau, ombre ou minéral', swatch: '#a50026' },
      { range: '0.00 – 0.20', label: 'Sol nu, sable ou bâti', swatch: '#f46d43' },
      { range: '0.20 – 0.50', label: 'Végétation éparse / culture', swatch: '#ffffbf' },
      { range: '> 0.50', label: 'Couvert végétal dense', swatch: '#006837' },
    ],
  },
  KNDVI: {
    index: 'kNDVI',
    title: 'Végétation Non-Linéaire Noyau (Kernel NDVI)',
    fullRange: '0.0 à +0.76',
    displayRange: '0.00 à +0.45',
    minLabel: 'Sol nu (0.00)',
    midLabel: 'Modéré (0.20)',
    maxLabel: 'Dense (+0.45)',
    meaning: 'Rouge = sans chlorophylle · Jaune = modéré · Vert = couvert dense',
    gradient: RDYLGN_GRADIENT,
    thresholds: [
      { range: '< 0.05', label: 'Eau, sol nu ou minéral', swatch: '#a50026' },
      { range: '0.05 – 0.20', label: 'Végétation éparse', swatch: '#ffffbf' },
      { range: '> 0.20', label: 'Forte activité chlorophyllienne', swatch: '#006837' },
    ],
  },
  NDWI: {
    index: 'NDWI',
    title: 'Eau de Surface (McFeeters Green - NIR)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.50 à +0.50',
    minLabel: 'Sec (-0.50)',
    midLabel: 'Humide (0.00)',
    maxLabel: 'Eau (+0.50)',
    meaning: 'Jaune = sol sec · Turquoise = sol saturé · Bleu foncé = eau libre',
    gradient: YLGNBU_GRADIENT,
    thresholds: [
      { range: '< -0.20', label: 'Sol sec, végétation ou roche', swatch: '#edf8b1' },
      { range: '-0.20 – 0.00', label: 'Berge humide / urbain', swatch: '#7fcdbb' },
      { range: '0.00 – 0.20', label: 'Sol saturé / zone humide', swatch: '#41b6c4' },
      { range: '> 0.20', label: 'Eau libre (lac, barrage)', swatch: '#081d58' },
    ],
  },
  MNDWI: {
    index: 'MNDWI',
    title: 'Eau Urbaine & Barrages (Green - SWIR1)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.50 à +0.50',
    minLabel: 'Sec (-0.50)',
    midLabel: 'Humide (0.00)',
    maxLabel: 'Eau (+0.50)',
    meaning: 'Jaune = sol/bâti sec · Turquoise = zone humide · Bleu = plan d’eau',
    gradient: YLGNBU_GRADIENT,
    thresholds: [
      { range: '< 0.00', label: 'Bâti, sol sec ou végétation', swatch: '#edf8b1' },
      { range: '0.00 – 0.25', label: 'Zone humide ou vaseuse', swatch: '#41b6c4' },
      { range: '> 0.25', label: 'Plan d’eau profond sans bruit urbain', swatch: '#081d58' },
    ],
  },
  NDMI: {
    index: 'NDMI',
    title: 'Humidité Foliaire (NIR - SWIR1)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.40 à +0.55',
    minLabel: 'Sec (-0.40)',
    midLabel: 'Modéré (0.10)',
    maxLabel: 'Hydraté (+0.55)',
    meaning: 'Rouge = stress sec · Jaune = déficit · Bleu = végétation hydratée',
    gradient: RDYLBU_GRADIENT,
    thresholds: [
      { range: '< -0.20', label: 'Sol nu ou stress hydrique sévère', swatch: '#a50026' },
      { range: '-0.20 – 0.10', label: 'Végétation en déficit hydrique', swatch: '#ffffbf' },
      { range: '0.10 – 0.35', label: 'Canopée hydratée modérée', swatch: '#74add1' },
      { range: '> 0.35', label: 'Forte teneur en eau foliaire', swatch: '#313695' },
    ],
  },
  NBR: {
    index: 'NBR',
    title: 'Brûlures & Stress Thermique (NIR - SWIR2)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.35 à +0.65',
    minLabel: 'Brûlé (-0.35)',
    midLabel: 'Sec (0.15)',
    maxLabel: 'Sain (+0.65)',
    meaning: 'Rouge = brûlé ou sol nu · Jaune = sec · Vert = couvert sain intact',
    gradient: RDYLGN_GRADIENT,
    thresholds: [
      { range: '< -0.10', label: 'Surface brûlée ou sol nu sévère', swatch: '#a50026' },
      { range: '-0.10 – 0.15', label: 'Zone sèche / stress thermique', swatch: '#f46d43' },
      { range: '0.15 – 0.35', label: 'Couvert en régénération', swatch: '#ffffbf' },
      { range: '> 0.35', label: 'Végétation saine intacte', swatch: '#006837' },
    ],
  },
  BAI: {
    index: 'BAI',
    title: 'Indice de Zone Brûlée (Burn Area Index)',
    fullRange: '0 à 150+',
    displayRange: '0 à 60',
    minLabel: 'Intact (0)',
    midLabel: 'Modéré (30)',
    maxLabel: 'Brûlé (60+)',
    meaning: 'Jaune = couvert sain · Orange = stress modéré · Rouge = charbon / brûlé',
    gradient: YLORRD_GRADIENT,
    thresholds: [
      { range: '< 15', label: 'Couvert sain / non brûlé', swatch: '#ffffcc' },
      { range: '15 – 35', label: 'Stress thermique ou sol sombre', swatch: '#feb24c' },
      { range: '> 35', label: 'Trace récente d’incendie', swatch: '#bd0026' },
    ],
  },
  BSI: {
    index: 'BSI',
    title: 'Indice de Sol Nu & Érosion (Bare Soil Index)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.35 à +0.40',
    minLabel: 'Couvert (-0.35)',
    midLabel: 'Épars (0.05)',
    maxLabel: 'Sol nu (+0.40)',
    meaning: 'Vert = couvert végétal · Jaune = transition · Rouge = sol nu / sable',
    gradient: RDYLGN_REV_GRADIENT,
    thresholds: [
      { range: '< -0.10', label: 'Eau ou végétation fermée', swatch: '#006837' },
      { range: '-0.10 – 0.15', label: 'Transition sol / couvert épars', swatch: '#ffffbf' },
      { range: '> 0.15', label: 'Sol nu, sable ou minéral exposé', swatch: '#a50026' },
    ],
  },
  NDBI: {
    index: 'NDBI',
    title: 'Indice de Bâti Urbain (Normalized Difference Built-up)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.40 à +0.35',
    minLabel: 'Végétal (-0.40)',
    midLabel: 'Mixte (0.00)',
    maxLabel: 'Bâti (+0.35)',
    meaning: 'Vert = végétation/eau · Jaune = périurbain · Rouge = bâti dense',
    gradient: RDYLGN_REV_GRADIENT,
    thresholds: [
      { range: '< -0.10', label: 'Végétation ou plan d’eau', swatch: '#006837' },
      { range: '-0.10 – 0.10', label: 'Périurbain / sol mixte', swatch: '#ffffbf' },
      { range: '> 0.10', label: 'Zones bâties et surfaces minérales', swatch: '#a50026' },
    ],
  },
  SAVI: {
    index: 'SAVI',
    title: 'Végétation Ajustée au Sol (L = 0.5)',
    fullRange: '-0.5 à +1.0',
    displayRange: '-0.05 à +0.55',
    minLabel: 'Sol nu (-0.05)',
    midLabel: 'Épars (0.25)',
    maxLabel: 'Dense (+0.55)',
    meaning: 'Rouge = sol minéral · Jaune = culture éparse · Vert = couvert dense',
    gradient: RDYLGN_GRADIENT,
    thresholds: [
      { range: '< 0.08', label: 'Sol nu ou minéral dominant', swatch: '#f46d43' },
      { range: '0.08 – 0.30', label: 'Culture éparse / semi-aride', swatch: '#ffffbf' },
      { range: '> 0.30', label: 'Couvert végétal continu', swatch: '#006837' },
    ],
  },
  EVI: {
    index: 'EVI',
    title: 'Végétation Améliorée (Enhanced Vegetation)',
    fullRange: '-0.5 à +1.0',
    displayRange: '-0.05 à +0.65',
    minLabel: 'Sol nu (-0.05)',
    midLabel: 'Modéré (0.30)',
    maxLabel: 'Dense (+0.65)',
    meaning: 'Rouge = sol nu · Jaune = prairie/culture · Vert = biomasse forte',
    gradient: RDYLGN_GRADIENT,
    thresholds: [
      { range: '< 0.10', label: 'Sol nu ou surface minérale', swatch: '#f46d43' },
      { range: '0.10 – 0.35', label: 'Prairie / culture modérée', swatch: '#ffffbf' },
      { range: '> 0.35', label: 'Forte densité chlorophyllienne', swatch: '#006837' },
    ],
  },
  NDSI: {
    index: 'NDSI',
    title: 'Couverture Neige & Glace (Green - SWIR1)',
    fullRange: '-1.0 à +1.0',
    displayRange: '-0.40 à +0.65',
    minLabel: 'Sans neige (-0.4)',
    midLabel: 'Fonte (+0.15)',
    maxLabel: 'Neige (+0.65)',
    meaning: 'Blanc = roche/sol · Bleu ciel = fonte · Bleu foncé = neige/glace',
    gradient: PUBU_GRADIENT,
    thresholds: [
      { range: '< 0.20', label: 'Sol rocheux ou végétation', swatch: '#d0d1e6' },
      { range: '0.20 – 0.40', label: 'Neige partielle / fonte', swatch: '#74a9cf' },
      { range: '> 0.40', label: 'Couverture neigeuse / glaciaire', swatch: '#023858' },
    ],
  },
  AWEINSH: {
    index: 'AWEInsh',
    title: 'Extraction Eau Sans Ombre (AWEI non-shadow)',
    fullRange: '-3.0 à +1.2',
    displayRange: '-1.40 à +0.30',
    minLabel: 'Aride (-1.4)',
    midLabel: 'Seuil (0.0)',
    maxLabel: 'Eau (+0.3)',
    meaning: 'Jaune = sol sec · Turquoise = berge humide · Bleu = eau nette (>0)',
    gradient: YLGNBU_GRADIENT,
    thresholds: [
      { range: '< -0.25', label: 'Sol sec ou couverture terrestre', swatch: '#edf8b1' },
      { range: '-0.25 – 0.00', label: 'Berge humide / transition', swatch: '#7fcdbb' },
      { range: '> 0.00', label: 'Plan d’eau libre confirmé', swatch: '#081d58' },
    ],
  },
  AWEISH: {
    index: 'AWEIsh',
    title: 'Extraction Eau Avec Ombre (AWEI shadow)',
    fullRange: '-1.5 à +1.2',
    displayRange: '-0.80 à +0.60',
    minLabel: 'Aride (-0.8)',
    midLabel: 'Seuil (0.0)',
    maxLabel: 'Eau (+0.6)',
    meaning: 'Jaune = sol sec · Turquoise = berge/ombre · Bleu = eau libre (>0)',
    gradient: YLGNBU_GRADIENT,
    thresholds: [
      { range: '< -0.15', label: 'Sol sec ou minéral', swatch: '#edf8b1' },
      { range: '-0.15 – 0.00', label: 'Zone humide ou ombragée', swatch: '#7fcdbb' },
      { range: '> 0.00', label: 'Surface en eau libre', swatch: '#081d58' },
    ],
  },
  WRI: {
    index: 'WRI',
    title: 'Ratio Eau / Végétation-SWIR (Water Ratio Index)',
    fullRange: '0.2 à +3.0',
    displayRange: '0.35 à 1.45',
    minLabel: 'Sec (0.35)',
    midLabel: 'Humide (0.90)',
    maxLabel: 'Eau (>1.00)',
    meaning: 'Jaune = sol/végétation · Turquoise = humide · Bleu = eau libre (>1.0)',
    gradient: YLGNBU_GRADIENT,
    thresholds: [
      { range: '< 0.80', label: 'Sol sec ou végétation terrestre', swatch: '#edf8b1' },
      { range: '0.80 – 1.00', label: 'Zone humide de transition', swatch: '#41b6c4' },
      { range: '> 1.00', label: 'Surface en eau libre', swatch: '#081d58' },
    ],
  },
};

export function getSpectralLegendSpec(
  indexCode: string,
  liveTile?: LiveSpectralTile | null
): SpectralLegendSpec {
  const normalized = (indexCode || 'NDWI').trim();
  // Only merge liveTile legend fields when liveTile strictly matches the requested indexCode
  const matchedTile =
    liveTile && liveTile.index.trim().toUpperCase() === normalized.toUpperCase()
      ? liveTile
      : null;

  const direct = LEGEND_SPECS[normalized] || LEGEND_SPECS[normalized.toUpperCase()];
  if (direct) {
    return {
      ...direct,
      gradient: matchedTile?.legend.gradient || direct.gradient,
      fullRange: matchedTile?.legend.full_range || direct.fullRange,
      displayRange: matchedTile?.legend.rescale
        ? matchedTile.legend.rescale.replace(',', ' à ')
        : direct.displayRange,
      minLabel: matchedTile?.legend.left || direct.minLabel,
      midLabel: matchedTile?.legend.mid || direct.midLabel,
      maxLabel: matchedTile?.legend.right || direct.maxLabel,
      meaning: matchedTile?.legend.meaning || direct.meaning,
    };
  }

  const domain = (matchedTile?.domain || '').toLowerCase();
  if (domain === 'vegetation') {
    const base = LEGEND_SPECS.NDVI;
    return {
      ...base,
      index: normalized,
      title: matchedTile?.long_name || `Indice Végétation (${normalized})`,
      gradient: matchedTile?.legend.gradient || base.gradient,
      fullRange: matchedTile?.legend.full_range || base.fullRange,
      displayRange: matchedTile?.legend.rescale
        ? matchedTile.legend.rescale.replace(',', ' à ')
        : base.displayRange,
      minLabel: matchedTile?.legend.left || base.minLabel,
      midLabel: matchedTile?.legend.mid || base.midLabel,
      maxLabel: matchedTile?.legend.right || base.maxLabel,
      meaning: matchedTile?.legend.meaning || base.meaning,
    };
  }

  if (domain === 'burn') {
    const base = LEGEND_SPECS.NBR;
    return {
      ...base,
      index: normalized,
      title: matchedTile?.long_name || `Indice Thermique / Brûlure (${normalized})`,
      gradient: matchedTile?.legend.gradient || base.gradient,
      fullRange: matchedTile?.legend.full_range || base.fullRange,
      displayRange: matchedTile?.legend.rescale
        ? matchedTile.legend.rescale.replace(',', ' à ')
        : base.displayRange,
      minLabel: matchedTile?.legend.left || base.minLabel,
      midLabel: matchedTile?.legend.mid || base.midLabel,
      maxLabel: matchedTile?.legend.right || base.maxLabel,
      meaning: matchedTile?.legend.meaning || base.meaning,
    };
  }

  return {
    index: normalized,
    title: matchedTile?.long_name || `Indice Spectral (${normalized})`,
    fullRange: matchedTile?.legend.full_range || '-1.0 à +1.0',
    displayRange: matchedTile?.legend.rescale
      ? matchedTile.legend.rescale.replace(',', ' à ')
      : '-0.50 à +0.60',
    minLabel: matchedTile?.legend.left || 'Bas (-0.50)',
    midLabel: matchedTile?.legend.mid || 'Neutre (0.05)',
    maxLabel: matchedTile?.legend.right || 'Élevé (+0.60)',
    meaning:
      matchedTile?.legend.meaning ||
      'Jaune = faible réponse · Turquoise = modéré · Bleu = forte réponse',
    gradient: matchedTile?.legend.gradient || YLGNBU_GRADIENT,
    thresholds: [
      { range: 'Bas', label: 'Réponse spectrale faible / sèche', swatch: '#edf8b1' },
      { range: 'Moyen', label: 'Zone intermédiaire de transition', swatch: '#41b6c4' },
      { range: 'Élevé', label: 'Forte réponse du paramètre ciblé', swatch: '#081d58' },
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

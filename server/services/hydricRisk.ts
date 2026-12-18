import type { AlphaEarthData } from './alphaEarthGee.ts';
import type { NasaPowerData } from './nasaPower.ts';
import type { WeatherNextData } from './weatherNext.ts';

export interface RiskFactor {
  name: string;
  value: string;
  contribution: number;
  max: number;
}

export interface HydricRisk {
  score: number;
  level: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  label: string;
  factors: RiskFactor[];
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function computeHydricRisk(
  nasa: NasaPowerData,
  weather: WeatherNextData,
  alphaearth?: AlphaEarthData | null
): HydricRisk {
  const nasaSum = nasa.summary;
  const wxSum = weather.summary;
  const wxUnavailable = Boolean(weather.degraded && weather.series.length === 0);

  // 1. Forecast 7-day water balance deficit: P - ET0 (mm)
  const netBalance = wxSum.net_water_balance_7d_mm ?? 0.0;
  const deficitMm = wxUnavailable ? 0.0 : Math.max(0.0, -Number(netBalance));
  const balanceScore = wxUnavailable ? 0.0 : Math.min(40.0, (deficitMm / 35.0) * 40.0);

  // 2. NASA POWER root-zone soil wetness (0.0 = bone dry, 1.0 = saturated)
  const rootWet = nasaSum.latest_soil_wetness_root ?? nasaSum.mean_soil_wetness_root;
  let soilScore = 0.0;
  if (rootWet !== null && rootWet !== undefined) {
    const dryness = Math.max(0.0, Math.min(1.0, (0.75 - Number(rootWet)) / 0.55));
    soilScore = dryness * 35.0;
  }

  // 3. 30-day rainfall scarcity + thermal stress
  const precip30d = Number(nasaSum.total_precip_30d_mm ?? 0.0);
  const rainScarcity = Math.max(0.0, Math.min(1.0, (40.0 - precip30d) / 40.0)) * 15.0;

  const maxTemp = wxUnavailable ? null : wxSum.max_temp_7d_c;
  let thermalStress = 0.0;
  if (maxTemp !== null && maxTemp !== undefined) {
    thermalStress = Math.max(0.0, Math.min(1.0, (Number(maxTemp) - 22.0) / 20.0)) * 10.0;
  }

  // 4. AlphaEarth 64D cosine drift bonus when live GEE is active
  const drift = alphaearth?.mean_cosine_drift ?? null;
  let driftBonus = 0.0;
  if (drift !== null && drift !== undefined) {
    driftBonus = Math.min(15.0, (Number(drift) / 0.25) * 15.0);
  }

  const totalScore = round1(
    Math.min(100.0, balanceScore + soilScore + rainScarcity + thermalStress + driftBonus)
  );

  let level: HydricRisk['level'];
  let label: string;
  if (totalScore >= 75) {
    level = 'CRITICAL';
    label = 'Aléa Terrain & Géologique Critique';
  } else if (totalScore >= 55) {
    level = 'HIGH';
    label = 'Contrainte Terrain & Sol Élevée';
  } else if (totalScore >= 30) {
    level = 'MODERATE';
    label = 'Vigilance Géologique Modérée';
  } else {
    level = 'LOW';
    label = 'Stabilité Terrain & Bilan Favorable';
  }

  const signedNet = wxUnavailable
    ? 'Indisponible'
    : `${netBalance >= 0 ? '+' : ''}${netBalance.toFixed(1)} mm`;
  const factors: RiskFactor[] = [
    {
      name: 'Bilan Eau & Sol 7j (Pluie - ET0)',
      value: signedNet,
      contribution: round1(balanceScore),
      max: 40,
    },
    {
      name: 'Saturation Sol Profond (NASA POWER)',
      value: rootWet !== null && rootWet !== undefined ? `${round1(Number(rootWet) * 100)}%` : 'N/A',
      contribution: round1(soilScore),
      max: 35,
    },
    {
      name: 'Déficit Pluviométrique 30j (NASA)',
      value: `${precip30d.toFixed(1)} mm`,
      contribution: round1(rainScarcity),
      max: 15,
    },
    {
      name: 'Contrainte Thermique Surface 7j',
      value: maxTemp !== null && maxTemp !== undefined ? `${Number(maxTemp).toFixed(1)} °C` : 'Indisponible',
      contribution: round1(thermalStress),
      max: 10,
    },
  ];

  if (drift !== null && drift !== undefined) {
    factors.push({
      name: 'Dérive Spectrale 64D (AlphaEarth GEE)',
      value: Number(drift).toFixed(4),
      contribution: round1(driftBonus),
      max: 15,
    });
  }

  return {
    score: totalScore,
    level,
    label,
    factors,
  };
}

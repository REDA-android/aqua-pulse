import { GoogleGenAI } from '@google/genai';
import type { AlphaEarthData } from './alphaEarthGee.ts';
import type { HydricRisk } from './hydricRisk.ts';
import type { NasaPowerData } from './nasaPower.ts';
import type { WeatherNextData } from './weatherNext.ts';

export interface GemmaAdvisorData {
  engine: string;
  mode: 'cloud_gemma' | 'deterministic_ready' | 'deterministic_fallback';
  error?: string;
  brief: string;
}

function deterministicBrief(
  placeName: string,
  nasa: NasaPowerData,
  weather: WeatherNextData,
  risk: HydricRisk
): string {
  const nasaS = nasa.summary;
  const wxS = weather.summary;
  const net = wxS.net_water_balance_7d_mm ?? 0.0;
  const et0 = wxS.total_et0_7d_mm ?? 0.0;
  const p7 = wxS.total_precip_7d_mm ?? 0.0;
  const p30 = nasaS.total_precip_30d_mm ?? 0.0;
  const root = nasaS.latest_soil_wetness_root;
  const rootPct =
    root !== null && root !== undefined ? `${Math.round(Number(root) * 1000) / 10}%` : 'non mesurée';

  const actions: string[] = [];
  if (risk.level === 'CRITICAL' || risk.level === 'HIGH') {
    actions.push(
      "Basculer immédiatement en irrigation goutte-à-goutte nocturne pour limiter l'évaporation (ET0)."
    );
    actions.push(
      "Prioriser l'eau potable et les cultures pérennes ; appliquer un paillage organique pour protéger l'humidité racinaire."
    );
    actions.push(
      "Vérifier la dérive 64D AlphaEarth dans Google Earth Engine sur les retenues d'eau voisines."
    );
  } else if (risk.level === 'MODERATE') {
    actions.push("Planifier un apport d'eau compensatoire ciblé en fin de journée.");
    actions.push(
      "Surveiller l'évolution de l'humidité racinaire NASA POWER sur les 7 prochains jours."
    );
    actions.push(
      'Comparer la zone dans GEE AlphaEarth pour détecter un stress végétatif localisé.'
    );
  } else {
    actions.push('Maintenir le protocole de suivi terrain sans alerte géologique active.');
    actions.push("Conserver les paramètres d'humidité du sol et de ruissellement comme référence.");
    actions.push('Comparer la signature spectrale Sentinel-2 avec l’archive de référence.');
  }

  const signedNet = `${net >= 0 ? '+' : ''}${net.toFixed(1)}`;
  const weatherUnavailable = Boolean(weather.degraded && weather.series.length === 0);
  const projectionLine = weatherUnavailable
    ? `2. Projection WeatherNext à 7 jours : temporairement indisponible (${weather.warning || 'limite API Open-Meteo'}). L'évaluation continue sur la base des observations NASA POWER et des couches satellitaires.`
    : `2. Projection WeatherNext à 7 jours : ${p7} mm de précipitations prévues face à ${et0} mm d'évapotranspiration (ET0), soit un bilan net sol-atmosphère de ${signedNet} mm.`;

  return (
    `1. Diagnostic terrain (${placeName}) : Indice de contrainte & aléa terrain de ${risk.score}/100 (${risk.label}). ` +
    `Les satellites NASA POWER mesurent ${p30} mm de pluie sur 30 jours et une saturation profonde du sol de ${rootPct}.\n\n` +
    `${projectionLine}\n\n` +
    `3. Actions terrain prioritaires :\n` +
    actions.map((a) => `- ${a}`).join('\n')
  );
}

export function buildFastDeterministicBrief(params: {
  placeName: string;
  nasa: NasaPowerData;
  weather: WeatherNextData;
  risk: HydricRisk;
}): GemmaAdvisorData {
  const { placeName, nasa, weather, risk } = params;
  const hasKey = Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim());
  return {
    engine: hasKey
      ? 'Synthèse Instantanée (Gemma 3 en cours...)'
      : 'Synthèse Scientifique Déterministe',
    mode: 'deterministic_ready',
    brief: deterministicBrief(placeName, nasa, weather, risk),
  };
}

export async function generateGemmaBrief(params: {
  placeName: string;
  lat: number;
  lon: number;
  nasa: NasaPowerData;
  weather: WeatherNextData;
  alphaearth: AlphaEarthData;
  risk: HydricRisk;
}): Promise<GemmaAdvisorData> {
  const { placeName, lat, lon, nasa, weather, alphaearth, risk } = params;
  const key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();

  const nasaS = nasa.summary;
  const wxS = weather.summary;
  const weatherUnavailable = Boolean(weather.degraded && weather.series.length === 0);
  const wxBlock = weatherUnavailable
    ? `WeatherNext 7j -> Temporairement indisponible (${weather.warning || 'HTTP 429'})\n`
    : `WeatherNext 7j -> Pluie prévue: ${wxS.total_precip_7d_mm} mm | ` +
      `Évapotranspiration ET0: ${wxS.total_et0_7d_mm} mm | ` +
      `Bilan net: ${wxS.net_water_balance_7d_mm} mm | ` +
      `Temp Max 7j: ${wxS.max_temp_7d_c} °C | Vent Max: ${wxS.max_wind_7d_kmh} km/h\n`;

  const telemetryBlock =
    `Zone: ${placeName} (${lat.toFixed(4)}, ${lon.toFixed(4)})\n` +
    `Indice Terrain & Aléas: ${risk.score}/100 (${risk.level} - ${risk.label})\n` +
    `NASA POWER 30j -> Pluie totale: ${nasaS.total_precip_30d_mm} mm | ` +
    `Humidité sol racinaire: ${nasaS.latest_soil_wetness_root} | ` +
    `Pic Temp Max: ${nasaS.peak_temp_max_c} °C\n` +
    wxBlock +
    `AlphaEarth 64D GEE -> Mode: ${alphaearth.mode} | Dérive moyenne: ${alphaearth.mean_cosine_drift}`;

  if (key) {
    try {
      const ai = new GoogleGenAI({
        apiKey: key,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const prompt =
        "Tu es un ingénieur géologue et environnemental expert en télédétection spatiale pour Orbis.\n" +
        "À partir UNIQUEMENT des mesures satellitaires et météo réelles ci-dessous (n'invente aucun chiffre), " +
        "rédige un briefing terrain concis en français (max 180 mots) structuré en 3 points :\n" +
        '1. Diagnostic terrain & sols immédiat\n' +
        '2. Risques géologiques, hydrologiques et thermiques à 7 jours\n' +
        '3. 3 actions concrètes prioritaires sur le terrain\n\n' +
        telemetryBlock;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      const text = (response.text ?? '').trim();
      if (text) {
        return {
          engine: 'Gemini 4 Hydrogen (Briefing Géosciences Cloud)',
          mode: 'cloud_gemma',
          brief: text,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        engine: 'Synthèse Scientifique Déterministe (Fallback API Gemma 3)',
        mode: 'deterministic_fallback',
        error: msg.slice(0, 180),
        brief: deterministicBrief(placeName, nasa, weather, risk),
      };
    }
  }

  return {
    engine: 'Synthèse Scientifique Déterministe',
    mode: 'deterministic_ready',
    brief: deterministicBrief(placeName, nasa, weather, risk),
  };
}

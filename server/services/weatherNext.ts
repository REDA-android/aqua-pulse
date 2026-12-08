import { TtlCache } from './cache.ts';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const weatherCache = new TtlCache<WeatherNextData>(10 * 60 * 1000, 150);
const weatherStaleCache = new TtlCache<WeatherNextData>(24 * 60 * 60 * 1000, 300);
const RETRYABLE_WEATHER_STATUSES = new Set([429, 500, 502, 503, 504]);

export type WeatherAlertSeverity = 'critical' | 'high' | 'moderate' | 'info';

export interface WeatherAlert {
  id: string;
  severity: WeatherAlertSeverity;
  category: 'storm' | 'flood' | 'wind' | 'heat' | 'frost' | 'drought' | 'uv';
  title: string;
  description: string;
  metric: string;
  date?: string;
}

export interface WeatherCurrent {
  observed_at: string;
  temperature_c: number | null;
  apparent_temp_c: number | null;
  relative_humidity_pct: number | null;
  precipitation_mm: number | null;
  wind_speed_kmh: number | null;
  wind_gusts_kmh: number | null;
  weather_code: number | null;
  weather_label: string;
}

export interface WeatherDay {
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precip_mm: number;
  et0_mm: number;
  water_balance_mm: number;
  wind_max_kmh: number | null;
  wind_gusts_max_kmh?: number | null;
  uv_index_max?: number | null;
  weather_code?: number | null;
}

export interface WeatherNextData {
  source: string;
  timezone: string;
  elevation_m: number | null;
  degraded?: boolean;
  warning?: string;
  current?: WeatherCurrent;
  alerts?: WeatherAlert[];
  summary: {
    total_precip_7d_mm: number;
    total_et0_7d_mm: number;
    net_water_balance_7d_mm: number;
    max_temp_7d_c: number | null;
    max_wind_7d_kmh: number | null;
    max_gust_7d_kmh?: number | null;
    mean_soil_moisture_top_m3: number | null;
    mean_relative_humidity_pct: number | null;
  };
  series: WeatherDay[];
}

export function describeWmoCode(code: number | null | undefined): string {
  if (code === null || code === undefined || !Number.isFinite(code)) return 'Observation indisponible';
  if (code === 0) return 'Ciel dégagé';
  if (code === 1 || code === 2) return 'Peu nuageux';
  if (code === 3) return 'Couvert';
  if (code === 45 || code === 48) return 'Brouillard / brume';
  if (code >= 51 && code <= 57) return 'Bruine';
  if (code >= 61 && code <= 63) return 'Pluie faible à modérée';
  if (code === 65 || code === 67) return 'Pluie forte / verglaçante';
  if (code >= 71 && code <= 77) return 'Chutes de neige';
  if (code === 80 || code === 81) return 'Averses de pluie';
  if (code === 82) return 'Averses violentes';
  if (code === 85 || code === 86) return 'Averses de neige';
  if (code === 95) return 'Orage actif';
  if (code === 96 || code === 99) return 'Orage violent avec grêle';
  return `Conditions météo (WMO ${code})`;
}

export function deriveWeatherAlerts(input: {
  current?: WeatherCurrent;
  series: WeatherDay[];
  summary: WeatherNextData['summary'];
}): WeatherAlert[] {
  const alerts: WeatherAlert[] = [];
  const { current, series, summary } = input;

  // 1. Live Thunderstorm / Hail (WMO 95-99)
  const stormDay = series.find((d) => (d.weather_code ?? 0) >= 95);
  const currentStorm = (current?.weather_code ?? 0) >= 95;
  if (currentStorm || stormDay) {
    const code = currentStorm ? current!.weather_code! : stormDay!.weather_code!;
    alerts.push({
      id: 'storm-wmo',
      severity: code >= 96 ? 'critical' : 'high',
      category: 'storm',
      title: code >= 96 ? 'Orage violent & risque de grêle' : 'Vigilance orageuse active',
      description: currentStorm
        ? `Activité convective détectée en temps réel (${describeWmoCode(code)}).`
        : `Risque orageux prévu le ${stormDay!.date.slice(5)} (${describeWmoCode(code)}).`,
      metric: `WMO ${code}`,
      date: currentStorm ? current?.observed_at.slice(0, 10) : stormDay?.date,
    });
  }

  // 2. Heavy Rain / Flash Runoff Risk
  let peakPrecipDay: WeatherDay | null = null;
  for (const d of series) {
    if (!peakPrecipDay || d.precip_mm > peakPrecipDay.precip_mm) peakPrecipDay = d;
  }
  const heavyPrecipNow = (current?.precipitation_mm ?? 0) >= 10;
  if (heavyPrecipNow || (peakPrecipDay && peakPrecipDay.precip_mm >= 20)) {
    const isCritical = (peakPrecipDay?.precip_mm ?? 0) >= 40 || (current?.precipitation_mm ?? 0) >= 20;
    alerts.push({
      id: 'heavy-precip',
      severity: isCritical ? 'critical' : 'high',
      category: 'flood',
      title: isCritical ? 'Alerte pluies intenses & crue' : 'Précipitations soutenues',
      description: heavyPrecipNow
        ? `Forte intensité en cours (${current!.precipitation_mm} mm/h) — ruissellement probable.`
        : `Cumul journalier élevé attendu le ${peakPrecipDay!.date.slice(5)} (${peakPrecipDay!.precip_mm} mm).`,
      metric: heavyPrecipNow ? `${current!.precipitation_mm} mm/h` : `${peakPrecipDay!.precip_mm} mm/24h`,
      date: peakPrecipDay?.date,
    });
  }

  // 3. Severe Wind Gusts
  const maxGust = Math.max(
    current?.wind_gusts_kmh ?? 0,
    summary.max_gust_7d_kmh ?? 0,
    summary.max_wind_7d_kmh ?? 0
  );
  if (maxGust >= 50) {
    const isCritical = maxGust >= 75;
    alerts.push({
      id: 'wind-gust',
      severity: isCritical ? 'critical' : 'high',
      category: 'wind',
      title: isCritical ? 'Tempête · Rafales destructrices' : 'Vents forts & rafales',
      description: isCritical
        ? `Rafales critiques estimées jusqu'à ${Math.round(maxGust)} km/h sur la zone.`
        : `Rafales soutenues atteignant ${Math.round(maxGust)} km/h (évaporation accélérée).`,
      metric: `${Math.round(maxGust)} km/h`,
    });
  }

  // 4. Extreme Heatwave
  const peakTemp = Math.max(current?.temperature_c ?? -99, summary.max_temp_7d_c ?? -99);
  if (peakTemp >= 35) {
    const isCritical = peakTemp >= 40;
    alerts.push({
      id: 'heatwave',
      severity: isCritical ? 'critical' : 'high',
      category: 'heat',
      title: isCritical ? 'Canicule extrême · Stress thermique' : 'Forte chaleur & évaporation',
      description: isCritical
        ? `Températures dépassant ${peakTemp.toFixed(1)} °C — stress hydrique critique.`
        : `Pointe thermique à ${peakTemp.toFixed(1)} °C augmentant la demande ET0.`,
      metric: `${peakTemp.toFixed(1)} °C`,
    });
  }

  // 5. Agricultural Frost
  const minTemps = series
    .map((d) => d.temp_min_c)
    .filter((v): v is number => v !== null && v !== undefined);
  const coldest = minTemps.length ? Math.min(...minTemps) : null;
  if (coldest !== null && coldest <= 0) {
    alerts.push({
      id: 'frost',
      severity: coldest <= -3 ? 'high' : 'moderate',
      category: 'frost',
      title: coldest <= -3 ? 'Gel sévère prévu' : 'Risque de gel matinal',
      description: `Température minimale prévue à ${coldest.toFixed(1)} °C sur les 7 prochains jours.`,
      metric: `${coldest.toFixed(1)} °C`,
    });
  }

  // 6. Acute 7-Day Hydric Deficit
  if (summary.net_water_balance_7d_mm <= -35) {
    alerts.push({
      id: 'hydric-deficit',
      severity: summary.net_water_balance_7d_mm <= -55 ? 'high' : 'moderate',
      category: 'drought',
      title: 'Déficit hydrique sévère (7j)',
      description: `Évapotranspiration (ET0 ${summary.total_et0_7d_mm} mm) largement supérieure aux pluies (${summary.total_precip_7d_mm} mm).`,
      metric: `${summary.net_water_balance_7d_mm} mm`,
    });
  }

  // 7. Extreme UV Index
  const maxUv = Math.max(
    0,
    ...series.map((d) => d.uv_index_max ?? 0)
  );
  if (maxUv >= 9) {
    alerts.push({
      id: 'uv-extreme',
      severity: 'moderate',
      category: 'uv',
      title: 'Rayonnement UV très élevé',
      description: `Indice UV prévu jusqu'à ${maxUv.toFixed(1)} — forte radiation solaire de surface.`,
      metric: `UV ${maxUv.toFixed(1)}`,
    });
  }

  const order: Record<WeatherAlertSeverity, number> = {
    critical: 0,
    high: 1,
    moderate: 2,
    info: 3,
  };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

export function buildUnavailableWeatherFallback(reason: string): WeatherNextData {
  return {
    source: 'Open-Meteo / WeatherNext (Temporairement indisponible)',
    timezone: 'UTC',
    elevation_m: null,
    degraded: true,
    warning: reason,
    alerts: [],
    summary: {
      total_precip_7d_mm: 0,
      total_et0_7d_mm: 0,
      net_water_balance_7d_mm: 0,
      max_temp_7d_c: null,
      max_wind_7d_kmh: null,
      max_gust_7d_kmh: null,
      mean_soil_moisture_top_m3: null,
      mean_relative_humidity_pct: null,
    },
    series: [],
  };
}

export async function fetchWeatherNextForecast(
  lat: number,
  lon: number,
  forecastDays = 7
): Promise<WeatherNextData> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)},${forecastDays}`;
  try {
    const fresh = await weatherCache.getOrCompute(cacheKey, () =>
      fetchWeatherNextForecastUncached(lat, lon, forecastDays)
    );
    weatherStaleCache.set(cacheKey, fresh);
    return fresh;
  } catch (err) {
    const stale = weatherStaleCache.get(cacheKey);
    if (stale) {
      return {
        ...stale,
        degraded: true,
        warning:
          "Données météo en cache (limite de requêtes Open-Meteo atteinte). Certaines valeurs peuvent ne pas être à jour.",
      };
    }
    throw err;
  }
}

async function fetchWeatherNextForecastUncached(
  lat: number,
  lon: number,
  forecastDays = 7
): Promise<WeatherNextData> {
  const params = new URLSearchParams({
    latitude: String(roundTo(lat, 4)),
    longitude: String(roundTo(lon, 4)),
    current: [
      'temperature_2m',
      'apparent_temperature',
      'relative_humidity_2m',
      'precipitation',
      'weather_code',
      'wind_speed_10m',
      'wind_gusts_10m',
    ].join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'precipitation_sum',
      'et0_fao_evapotranspiration',
      'wind_speed_10m_max',
      'wind_gusts_10m_max',
      'uv_index_max',
    ].join(','),
    hourly: 'soil_moisture_0_to_1cm,relative_humidity_2m',
    forecast_days: String(forecastDays),
    timezone: 'auto',
  });

  const url = `${OPEN_METEO_URL}?${params.toString()}`;
  let resp: Response | null = null;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      resp = await fetch(url, { signal: AbortSignal.timeout(14000) });
      if (resp.ok) break;
      if (RETRYABLE_WEATHER_STATUSES.has(resp.status) && attempt < 2) {
        const retryAfterSec = Number(resp.headers.get('retry-after'));
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(2500, retryAfterSec * 1000)
            : 450 * 2 ** attempt + Math.round(Math.random() * 180);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      const err = new Error(`Open-Meteo HTTP ${resp.status}`) as Error & { statusCode?: number };
      if (resp.status === 429) err.statusCode = 429;
      throw err;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if ((err as { statusCode?: number }).statusCode === 429) {
        throw err;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
        continue;
      }
      throw lastError;
    }
  }

  if (!resp || !resp.ok) {
    throw lastError ?? new Error('Open-Meteo indisponible');
  }

  const data = (await resp.json()) as {
    timezone?: string;
    elevation?: number;
    current?: {
      time?: string;
      temperature_2m?: number | null;
      apparent_temperature?: number | null;
      relative_humidity_2m?: number | null;
      precipitation?: number | null;
      weather_code?: number | null;
      wind_speed_10m?: number | null;
      wind_gusts_10m?: number | null;
    };
    daily?: {
      time?: string[];
      weather_code?: (number | null)[];
      temperature_2m_max?: (number | null)[];
      temperature_2m_min?: (number | null)[];
      precipitation_sum?: (number | null)[];
      et0_fao_evapotranspiration?: (number | null)[];
      wind_speed_10m_max?: (number | null)[];
      wind_gusts_10m_max?: (number | null)[];
      uv_index_max?: (number | null)[];
    };
    hourly?: {
      soil_moisture_0_to_1cm?: (number | null)[];
      relative_humidity_2m?: (number | null)[];
    };
  };

  const daily = data.daily ?? {};
  const hourly = data.hourly ?? {};
  const curRaw = data.current;

  const times = daily.time ?? [];
  const wcodes = daily.weather_code ?? [];
  const tmax = daily.temperature_2m_max ?? [];
  const tmin = daily.temperature_2m_min ?? [];
  const precip = daily.precipitation_sum ?? [];
  const et0 = daily.et0_fao_evapotranspiration ?? [];
  const wind = daily.wind_speed_10m_max ?? [];
  const gusts = daily.wind_gusts_10m_max ?? [];
  const uvs = daily.uv_index_max ?? [];

  const series: WeatherDay[] = times.map((day, i) => {
    const p = i < precip.length && precip[i] !== null && precip[i] !== undefined ? Number(precip[i]) : 0.0;
    const e = i < et0.length && et0[i] !== null && et0[i] !== undefined ? Number(et0[i]) : 0.0;
    return {
      date: day,
      temp_max_c: i < tmax.length && tmax[i] !== null && tmax[i] !== undefined ? roundTo(Number(tmax[i]), 1) : null,
      temp_min_c: i < tmin.length && tmin[i] !== null && tmin[i] !== undefined ? roundTo(Number(tmin[i]), 1) : null,
      precip_mm: roundTo(p, 2),
      et0_mm: roundTo(e, 2),
      water_balance_mm: roundTo(p - e, 2),
      wind_max_kmh: i < wind.length && wind[i] !== null && wind[i] !== undefined ? roundTo(Number(wind[i]), 1) : null,
      wind_gusts_max_kmh: i < gusts.length && gusts[i] !== null && gusts[i] !== undefined ? roundTo(Number(gusts[i]), 1) : null,
      uv_index_max: i < uvs.length && uvs[i] !== null && uvs[i] !== undefined ? roundTo(Number(uvs[i]), 1) : null,
      weather_code: i < wcodes.length && wcodes[i] !== null && wcodes[i] !== undefined ? Number(wcodes[i]) : null,
    };
  });

  const totalPrecip = roundTo(series.reduce((acc, d) => acc + d.precip_mm, 0), 2);
  const totalEt0 = roundTo(series.reduce((acc, d) => acc + d.et0_mm, 0), 2);
  const netBalance = roundTo(totalPrecip - totalEt0, 2);

  const validMoisture = (hourly.soil_moisture_0_to_1cm ?? []).filter(
    (v): v is number => v !== null && v !== undefined
  );
  const validHumidity = (hourly.relative_humidity_2m ?? []).filter(
    (v): v is number => v !== null && v !== undefined
  );
  const validTmax = series.map((d) => d.temp_max_c).filter((v): v is number => v !== null);
  const validWind = series.map((d) => d.wind_max_kmh).filter((v): v is number => v !== null);
  const validGusts = series.map((d) => d.wind_gusts_max_kmh).filter((v): v is number => v !== null && v !== undefined);

  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

  const summary: WeatherNextData['summary'] = {
    total_precip_7d_mm: totalPrecip,
    total_et0_7d_mm: totalEt0,
    net_water_balance_7d_mm: netBalance,
    max_temp_7d_c: validTmax.length ? Math.max(...validTmax) : null,
    max_wind_7d_kmh: validWind.length ? Math.max(...validWind) : null,
    max_gust_7d_kmh: validGusts.length ? Math.max(...validGusts) : null,
    mean_soil_moisture_top_m3: validMoisture.length ? roundTo(avg(validMoisture), 3) : null,
    mean_relative_humidity_pct: validHumidity.length ? roundTo(avg(validHumidity), 1) : null,
  };

  const current: WeatherCurrent | undefined = curRaw
    ? {
        observed_at: curRaw.time ?? new Date().toISOString(),
        temperature_c:
          curRaw.temperature_2m !== null && curRaw.temperature_2m !== undefined
            ? roundTo(Number(curRaw.temperature_2m), 1)
            : null,
        apparent_temp_c:
          curRaw.apparent_temperature !== null && curRaw.apparent_temperature !== undefined
            ? roundTo(Number(curRaw.apparent_temperature), 1)
            : null,
        relative_humidity_pct:
          curRaw.relative_humidity_2m !== null && curRaw.relative_humidity_2m !== undefined
            ? roundTo(Number(curRaw.relative_humidity_2m), 0)
            : null,
        precipitation_mm:
          curRaw.precipitation !== null && curRaw.precipitation !== undefined
            ? roundTo(Number(curRaw.precipitation), 1)
            : null,
        wind_speed_kmh:
          curRaw.wind_speed_10m !== null && curRaw.wind_speed_10m !== undefined
            ? roundTo(Number(curRaw.wind_speed_10m), 1)
            : null,
        wind_gusts_kmh:
          curRaw.wind_gusts_10m !== null && curRaw.wind_gusts_10m !== undefined
            ? roundTo(Number(curRaw.wind_gusts_10m), 1)
            : null,
        weather_code:
          curRaw.weather_code !== null && curRaw.weather_code !== undefined
            ? Number(curRaw.weather_code)
            : null,
        weather_label: describeWmoCode(curRaw.weather_code),
      }
    : undefined;

  const alerts = deriveWeatherAlerts({ current, series, summary });

  return {
    source: 'Open-Meteo / WeatherNext Agro-Forecast (Live 7-Day)',
    timezone: data.timezone ?? 'UTC',
    elevation_m: data.elevation ?? null,
    current,
    alerts,
    summary,
    series,
  };
}

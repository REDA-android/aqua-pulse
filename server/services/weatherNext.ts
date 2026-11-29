import { TtlCache } from './cache.ts';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const weatherCache = new TtlCache<WeatherNextData>(10 * 60 * 1000, 150);

export interface WeatherDay {
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precip_mm: number;
  et0_mm: number;
  water_balance_mm: number;
  wind_max_kmh: number | null;
}

export interface WeatherNextData {
  source: string;
  timezone: string;
  elevation_m: number | null;
  summary: {
    total_precip_7d_mm: number;
    total_et0_7d_mm: number;
    net_water_balance_7d_mm: number;
    max_temp_7d_c: number | null;
    max_wind_7d_kmh: number | null;
    mean_soil_moisture_top_m3: number | null;
    mean_relative_humidity_pct: number | null;
  };
  series: WeatherDay[];
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

export async function fetchWeatherNextForecast(
  lat: number,
  lon: number,
  forecastDays = 7
): Promise<WeatherNextData> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)},${forecastDays}`;
  return weatherCache.getOrCompute(cacheKey, () => fetchWeatherNextForecastUncached(lat, lon, forecastDays));
}

async function fetchWeatherNextForecastUncached(
  lat: number,
  lon: number,
  forecastDays = 7
): Promise<WeatherNextData> {
  const params = new URLSearchParams({
    latitude: String(roundTo(lat, 4)),
    longitude: String(roundTo(lon, 4)),
    daily: [
      'temperature_2m_max',
      'temperature_2m_min',
      'precipitation_sum',
      'et0_fao_evapotranspiration',
      'wind_speed_10m_max',
    ].join(','),
    hourly: 'soil_moisture_0_to_1cm,relative_humidity_2m',
    forecast_days: String(forecastDays),
    timezone: 'auto',
  });

  const resp = await fetch(`${OPEN_METEO_URL}?${params.toString()}`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    throw new Error(`Open-Meteo HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as {
    timezone?: string;
    elevation?: number;
    daily?: {
      time?: string[];
      temperature_2m_max?: (number | null)[];
      temperature_2m_min?: (number | null)[];
      precipitation_sum?: (number | null)[];
      et0_fao_evapotranspiration?: (number | null)[];
      wind_speed_10m_max?: (number | null)[];
    };
    hourly?: {
      soil_moisture_0_to_1cm?: (number | null)[];
      relative_humidity_2m?: (number | null)[];
    };
  };

  const daily = data.daily ?? {};
  const hourly = data.hourly ?? {};

  const times = daily.time ?? [];
  const tmax = daily.temperature_2m_max ?? [];
  const tmin = daily.temperature_2m_min ?? [];
  const precip = daily.precipitation_sum ?? [];
  const et0 = daily.et0_fao_evapotranspiration ?? [];
  const wind = daily.wind_speed_10m_max ?? [];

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

  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

  return {
    source: 'Open-Meteo / WeatherNext Agro-Forecast (Live 7-Day)',
    timezone: data.timezone ?? 'UTC',
    elevation_m: data.elevation ?? null,
    summary: {
      total_precip_7d_mm: totalPrecip,
      total_et0_7d_mm: totalEt0,
      net_water_balance_7d_mm: netBalance,
      max_temp_7d_c: validTmax.length ? Math.max(...validTmax) : null,
      max_wind_7d_kmh: validWind.length ? Math.max(...validWind) : null,
      mean_soil_moisture_top_m3: validMoisture.length ? roundTo(avg(validMoisture), 3) : null,
      mean_relative_humidity_pct: validHumidity.length ? roundTo(avg(validHumidity), 1) : null,
    },
    series,
  };
}

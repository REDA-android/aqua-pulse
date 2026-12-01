import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveWeatherAlerts, describeWmoCode, type WeatherAlert } from './weatherNext.ts';

test('describeWmoCode returns French descriptions for WMO codes', () => {
  assert.equal(describeWmoCode(0), 'Ciel dégagé');
  assert.equal(describeWmoCode(96), 'Orage violent avec grêle');
  assert.equal(describeWmoCode(null), 'Observation indisponible');
});

test('deriveWeatherAlerts prioritizes critical storms, heatwaves, winds, and deficits', () => {
  const alerts = deriveWeatherAlerts({
    current: {
      observed_at: '2026-11-30T14:00',
      temperature_c: 41.2,
      apparent_temp_c: 43,
      relative_humidity_pct: 18,
      precipitation_mm: 0,
      wind_speed_kmh: 35,
      wind_gusts_kmh: 82,
      weather_code: 96,
      weather_label: 'Orage violent avec grêle',
    },
    series: [
      {
        date: '2026-11-30',
        temp_max_c: 41.2,
        temp_min_c: 22.0,
        precip_mm: 0,
        et0_mm: 8.5,
        water_balance_mm: -8.5,
        wind_max_kmh: 45,
        wind_gusts_max_kmh: 82,
        uv_index_max: 9.8,
        weather_code: 96,
      },
    ],
    summary: {
      total_precip_7d_mm: 2,
      total_et0_7d_mm: 48,
      net_water_balance_7d_mm: -46,
      max_temp_7d_c: 41.2,
      max_wind_7d_kmh: 45,
      max_gust_7d_kmh: 82,
      mean_soil_moisture_top_m3: 0.12,
      mean_relative_humidity_pct: 24,
    },
  });

  assert.equal(alerts[0].severity, 'critical');
  assert.ok(alerts.some((a: WeatherAlert) => a.category === 'storm'));
  assert.ok(alerts.some((a: WeatherAlert) => a.category === 'wind'));
  assert.ok(alerts.some((a: WeatherAlert) => a.category === 'heat'));
  assert.ok(alerts.some((a: WeatherAlert) => a.category === 'drought'));
  assert.ok(alerts.some((a: WeatherAlert) => a.category === 'uv'));
});

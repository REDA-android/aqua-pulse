from typing import Any, Dict, List
import requests


OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


def fetch_weathernext_forecast(lat: float, lon: float, forecast_days: int = 7) -> Dict[str, Any]:
    """
    Fetches real 7-day meteorological & agro-hydrological forecast via Open-Meteo
    (FAO Penman-Monteith evapotranspiration, precipitation, temperature, wind, topsoil moisture).
    """
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "daily": ",".join([
            "temperature_2m_max",
            "temperature_2m_min",
            "precipitation_sum",
            "et0_fao_evapotranspiration",
            "wind_speed_10m_max",
        ]),
        "hourly": "soil_moisture_0_to_1cm,relative_humidity_2m",
        "forecast_days": forecast_days,
        "timezone": "auto",
    }

    resp = requests.get(OPEN_METEO_URL, params=params, timeout=15)
    resp.raise_for_status()
    data = resp.json()

    daily = data.get("daily", {})
    hourly = data.get("hourly", {})

    times = daily.get("time", [])
    tmax = daily.get("temperature_2m_max", [])
    tmin = daily.get("temperature_2m_min", [])
    precip = daily.get("precipitation_sum", [])
    et0 = daily.get("et0_fao_evapotranspiration", [])
    wind = daily.get("wind_speed_10m_max", [])

    series: List[Dict[str, Any]] = []
    for i, day in enumerate(times):
        p = float(precip[i]) if i < len(precip) and precip[i] is not None else 0.0
        e = float(et0[i]) if i < len(et0) and et0[i] is not None else 0.0
        series.append({
            "date": day,
            "temp_max_c": round(float(tmax[i]), 1) if i < len(tmax) and tmax[i] is not None else None,
            "temp_min_c": round(float(tmin[i]), 1) if i < len(tmin) and tmin[i] is not None else None,
            "precip_mm": round(p, 2),
            "et0_mm": round(e, 2),
            "water_balance_mm": round(p - e, 2),
            "wind_max_kmh": round(float(wind[i]), 1) if i < len(wind) and wind[i] is not None else None,
        })

    total_precip = round(sum(d["precip_mm"] for d in series), 2)
    total_et0 = round(sum(d["et0_mm"] for d in series), 2)
    net_balance = round(total_precip - total_et0, 2)

    valid_moisture = [
        float(v) for v in hourly.get("soil_moisture_0_to_1cm", []) if v is not None
    ]
    valid_humidity = [
        float(v) for v in hourly.get("relative_humidity_2m", []) if v is not None
    ]
    valid_tmax = [d["temp_max_c"] for d in series if d["temp_max_c"] is not None]
    valid_wind = [d["wind_max_kmh"] for d in series if d["wind_max_kmh"] is not None]

    return {
        "source": "Open-Meteo / WeatherNext Agro-Forecast (Live 7-Day)",
        "timezone": data.get("timezone", "UTC"),
        "elevation_m": data.get("elevation"),
        "summary": {
            "total_precip_7d_mm": total_precip,
            "total_et0_7d_mm": total_et0,
            "net_water_balance_7d_mm": net_balance,
            "max_temp_7d_c": max(valid_tmax) if valid_tmax else None,
            "max_wind_7d_kmh": max(valid_wind) if valid_wind else None,
            "mean_soil_moisture_top_m3": round(sum(valid_moisture) / len(valid_moisture), 3) if valid_moisture else None,
            "mean_relative_humidity_pct": round(sum(valid_humidity) / len(valid_humidity), 1) if valid_humidity else None,
        },
        "series": series,
    }

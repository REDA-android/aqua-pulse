from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List
import requests


NASA_POWER_URL = "https://power.larc.nasa.gov/api/temporal/daily/point"


def fetch_nasa_power_agro(lat: float, lon: float, days: int = 30) -> Dict[str, Any]:
    """
    Fetches real NASA POWER Agroclimatology daily satellite observations.
    Uses a 5-day lag window to avoid NASA processing latency fill values (-999).
    """
    end_dt = datetime.now(timezone.utc) - timedelta(days=5)
    start_dt = end_dt - timedelta(days=days)

    params = {
        "parameters": "GWETTOP,GWETROOT,PRECTOTCORR,T2M_MAX,ALLSKY_SFC_SW_DWN",
        "community": "AG",
        "longitude": round(lon, 4),
        "latitude": round(lat, 4),
        "start": start_dt.strftime("%Y%m%d"),
        "end": end_dt.strftime("%Y%m%d"),
        "format": "JSON",
    }

    resp = requests.get(NASA_POWER_URL, params=params, timeout=20)
    resp.raise_for_status()
    payload = resp.json()

    properties = payload.get("properties", {}).get("parameter", {})
    gwet_top = properties.get("GWETTOP", {})
    gwet_root = properties.get("GWETROOT", {})
    precip = properties.get("PRECTOTCORR", {})
    t2m_max = properties.get("T2M_MAX", {})
    solar = properties.get("ALLSKY_SFC_SW_DWN", {})

    def clean(val: Any) -> float | None:
        if val is None or val <= -900:
            return None
        return round(float(val), 3)

    dates = sorted(gwet_top.keys())
    series: List[Dict[str, Any]] = []
    valid_top: List[float] = []
    valid_root: List[float] = []
    valid_precip: List[float] = []
    valid_tmax: List[float] = []

    for d in dates:
        vt = clean(gwet_top.get(d))
        vr = clean(gwet_root.get(d))
        vp = clean(precip.get(d))
        vm = clean(t2m_max.get(d))
        vs = clean(solar.get(d))

        if vt is not None:
            valid_top.append(vt)
        if vr is not None:
            valid_root.append(vr)
        if vp is not None:
            valid_precip.append(vp)
        if vm is not None:
            valid_tmax.append(vm)

        if any(x is not None for x in (vt, vr, vp, vm)):
            series.append({
                "date": f"{d[:4]}-{d[4:6]}-{d[6:8]}",
                "soil_wetness_top": vt,
                "soil_wetness_root": vr,
                "precip_mm": vp,
                "temp_max_c": vm,
                "solar_mj_m2": vs,
            })

    return {
        "source": "NASA POWER Agroclimatology (Satellite Daily)",
        "window": {
            "start": start_dt.strftime("%Y-%m-%d"),
            "end": end_dt.strftime("%Y-%m-%d"),
            "days_with_data": len(series),
        },
        "summary": {
            "mean_soil_wetness_top": round(sum(valid_top) / len(valid_top), 3) if valid_top else None,
            "mean_soil_wetness_root": round(sum(valid_root) / len(valid_root), 3) if valid_root else None,
            "latest_soil_wetness_root": valid_root[-1] if valid_root else None,
            "total_precip_30d_mm": round(sum(valid_precip), 2) if valid_precip else 0.0,
            "mean_temp_max_c": round(sum(valid_tmax) / len(valid_tmax), 1) if valid_tmax else None,
            "peak_temp_max_c": round(max(valid_tmax), 1) if valid_tmax else None,
        },
        "series": series,
    }

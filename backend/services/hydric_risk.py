from typing import Any, Dict, List


def compute_hydric_risk(
    nasa: Dict[str, Any],
    weather: Dict[str, Any],
    alphaearth: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Deterministic scientific Hydric Stress & Drought Risk Score (0-100).
    Combines real NASA POWER root-zone soil wetness, WeatherNext 7-day
    water balance deficit (P - ET0), thermal/wind evaporative demand,
    and AlphaEarth 64D land-cover cosine drift (when live GEE is active).
    """
    nasa_sum = nasa.get("summary", {})
    wx_sum = weather.get("summary", {})

    # 1. Forecast 7-day water balance deficit: P - ET0 (mm)
    # Typical severe deficit: -35mm or worse over 7 days
    net_balance = wx_sum.get("net_water_balance_7d_mm", 0.0)
    deficit_mm = max(0.0, -float(net_balance))
    balance_score = min(40.0, (deficit_mm / 35.0) * 40.0)

    # 2. NASA POWER root-zone soil wetness (0.0 = bone dry, 1.0 = saturated)
    root_wet = nasa_sum.get("latest_soil_wetness_root")
    if root_wet is None:
        root_wet = nasa_sum.get("mean_soil_wetness_root")
    if root_wet is not None:
        # < 0.35 is severe agricultural dryness
        dryness = max(0.0, min(1.0, (0.75 - float(root_wet)) / 0.55))
        soil_score = dryness * 35.0
    else:
        soil_score = 0.0

    # 3. 30-day rainfall scarcity + thermal stress
    precip_30d = float(nasa_sum.get("total_precip_30d_mm") or 0.0)
    rain_scarcity = max(0.0, min(1.0, (40.0 - precip_30d) / 40.0)) * 15.0

    max_temp = wx_sum.get("max_temp_7d_c")
    thermal_stress = 0.0
    if max_temp is not None:
        thermal_stress = max(0.0, min(1.0, (float(max_temp) - 22.0) / 20.0)) * 10.0

    # 4. AlphaEarth 64D cosine drift bonus when live GEE is active
    drift = alphaearth.get("mean_cosine_drift")
    drift_bonus = 0.0
    if drift is not None:
        drift_bonus = min(15.0, (float(drift) / 0.25) * 15.0)

    total_score = round(min(100.0, balance_score + soil_score + rain_scarcity + thermal_stress + drift_bonus), 1)

    if total_score >= 75:
        level = "CRITICAL"
        label = "Alerte Sécheresse Critique"
    elif total_score >= 55:
        level = "HIGH"
        label = "Stress Hydrique Élevé"
    elif total_score >= 30:
        level = "MODERATE"
        label = "Vigilance Hydrique Modérée"
    else:
        level = "LOW"
        label = "Équilibre Hydrique Favorable"

    factors: List[Dict[str, Any]] = [
        {
            "name": "Bilan Hydrique 7j (Pluie - ET0)",
            "value": f"{net_balance:+.1f} mm",
            "contribution": round(balance_score, 1),
            "max": 40,
        },
        {
            "name": "Humidité Racinaire Sol (NASA POWER)",
            "value": f"{round(float(root_wet) * 100, 1)}%" if root_wet is not None else "N/A",
            "contribution": round(soil_score, 1),
            "max": 35,
        },
        {
            "name": "Déficit Pluviométrique 30j (NASA)",
            "value": f"{precip_30d:.1f} mm",
            "contribution": round(rain_scarcity, 1),
            "max": 15,
        },
        {
            "name": "Pression Thermique 7j (WeatherNext)",
            "value": f"{max_temp:.1f} °C" if max_temp is not None else "N/A",
            "contribution": round(thermal_stress, 1),
            "max": 10,
        },
    ]

    if drift is not None:
        factors.append({
            "name": "Dérive Spectrale 64D (AlphaEarth GEE)",
            "value": f"{drift:.4f}",
            "contribution": round(drift_bonus, 1),
            "max": 15,
        })

    return {
        "score": total_score,
        "level": level,
        "label": label,
        "factors": factors,
    }

import os
from typing import Any, Dict, Optional


def generate_gemma_brief(
    place_name: str,
    lat: float,
    lon: float,
    nasa: Dict[str, Any],
    weather: Dict[str, Any],
    alphaearth: Dict[str, Any],
    risk: Dict[str, Any],
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Calls Google DeepMind Gemma 3 (gemma-3-27b-it) via Google AI Studio Cloud API
    (no local Ollama needed, mobile-ready). Falls back to a transparent
    deterministic telemetry brief when no API key is provided.
    """
    key = (api_key or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()

    nasa_s = nasa.get("summary", {})
    wx_s = weather.get("summary", {})

    telemetry_block = (
        f"Zone: {place_name} ({lat:.4f}, {lon:.4f})\n"
        f"Score Stress Hydrique: {risk['score']}/100 ({risk['level']} - {risk['label']})\n"
        f"NASA POWER 30j -> Pluie totale: {nasa_s.get('total_precip_30d_mm')} mm | "
        f"Humidité sol racinaire: {nasa_s.get('latest_soil_wetness_root')} | "
        f"Pic Temp Max: {nasa_s.get('peak_temp_max_c')} °C\n"
        f"WeatherNext 7j -> Pluie prévue: {wx_s.get('total_precip_7d_mm')} mm | "
        f"Évapotranspiration ET0: {wx_s.get('total_et0_7d_mm')} mm | "
        f"Bilan net: {wx_s.get('net_water_balance_7d_mm')} mm | "
        f"Temp Max 7j: {wx_s.get('max_temp_7d_c')} °C | Vent Max: {wx_s.get('max_wind_7d_kmh')} km/h\n"
        f"AlphaEarth 64D GEE -> Mode: {alphaearth.get('mode')} | Dérive moyenne: {alphaearth.get('mean_cosine_drift')}"
    )

    if key:
        try:
            from google import genai  # type: ignore

            client = genai.Client(api_key=key)
            prompt = (
                "Tu es un ingénieur hydrologue et agronome expert en télédétection spatiale.\n"
                "À partir UNIQUEMENT des mesures satellitaires et météo réelles ci-dessous (n'invente aucun chiffre), "
                "rédige un briefing terrain concis en français (max 180 mots) structuré en 3 points :\n"
                "1. Diagnostic hydrique immédiat\n"
                "2. Risque à 7 jours (cultures, réserves d'eau, sols)\n"
                "3. 3 actions concrètes prioritaires sur le terrain\n\n"
                f"{telemetry_block}"
            )

            response = client.models.generate_content(
                model="gemma-3-27b-it",
                contents=prompt,
            )
            text = (response.text or "").strip()
            if text:
                return {
                    "engine": "Google DeepMind Gemma 3 (gemma-3-27b-it Cloud API)",
                    "mode": "cloud_gemma",
                    "brief": text,
                }
        except Exception as exc:
            return {
                "engine": "Synthèse Scientifique Déterministe (Erreur API Gemma 3)",
                "mode": "deterministic_fallback",
                "error": str(exc)[:180],
                "brief": _deterministic_brief(place_name, nasa_s, wx_s, risk),
            }

    return {
        "engine": "Synthèse Scientifique Déterministe (Ajoutez une clé Google AI Studio pour Gemma 3 Cloud)",
        "mode": "deterministic_ready",
        "brief": _deterministic_brief(place_name, nasa_s, wx_s, risk),
    }


def _deterministic_brief(
    place_name: str,
    nasa_s: Dict[str, Any],
    wx_s: Dict[str, Any],
    risk: Dict[str, Any],
) -> str:
    net = wx_s.get("net_water_balance_7d_mm", 0.0)
    et0 = wx_s.get("total_et0_7d_mm", 0.0)
    p7 = wx_s.get("total_precip_7d_mm", 0.0)
    p30 = nasa_s.get("total_precip_30d_mm", 0.0)
    root = nasa_s.get("latest_soil_wetness_root")
    root_pct = f"{round(float(root) * 100, 1)}%" if root is not None else "non mesurée"

    actions = []
    if risk["level"] in ("CRITICAL", "HIGH"):
        actions.append("Basculer immédiatement en irrigation goutte-à-goutte nocturne pour limiter l'évaporation (ET0).")
        actions.append("Prioriser l'eau potable et les cultures pérennes ; appliquer un paillage organique pour protéger l'humidité racinaire.")
        actions.append("Vérifier la dérive 64D AlphaEarth dans Google Earth Engine sur les retenues d'eau voisines.")
    elif risk["level"] == "MODERATE":
        actions.append("Planifier un apport d'eau compensatoire ciblé en fin de journée.")
        actions.append("Surveiller l'évolution de l'humidité racinaire NASA POWER sur les 7 prochains jours.")
        actions.append("Comparer la zone dans GEE AlphaEarth pour détecter un stress végétatif localisé.")
    else:
        actions.append("Maintenir le calendrier hydrique standard sans sur-irrigation.")
        actions.append("Profiter de l'équilibre actuel pour stocker les eaux de ruissellement.")
        actions.append("Conserver cette mesure comme référence de base pour la saison sèche.")

    return (
        f"1. Diagnostic ({place_name}) : Indice de stress hydrique de {risk['score']}/100 ({risk['label']}). "
        f"Les satellites NASA POWER mesurent {p30} mm de pluie sur 30 jours et une humidité racinaire de {root_pct}.\n\n"
        f"2. Projection WeatherNext à 7 jours : {p7} mm de précipitations prévues face à {et0} mm d'évapotranspiration (ET0), "
        f"soit un bilan hydrique net de {net:+.1f} mm.\n\n"
        f"3. Actions terrain prioritaires :\n"
        + "\n".join(f"- {a}" for a in actions)
    )

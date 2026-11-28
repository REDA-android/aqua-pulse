from pathlib import Path
from typing import Any, Dict, Optional

import requests
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from services.alphaearth_gee import analyze_alphaearth_gee
from services.gemma_advisor import generate_gemma_brief
from services.hydric_risk import compute_hydric_risk
from services.nasa_power import fetch_nasa_power_agro
from services.weathernext import fetch_weathernext_forecast

load_dotenv()

app = FastAPI(
    title="AQUA-PULSE API",
    description="Planetary Hydric & Drought Early-Warning Engine (AlphaEarth 64D + NASA POWER + WeatherNext + Gemma 3)",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AnalyzeRequest(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    place_name: Optional[str] = Field(default=None, max_length=120)
    radius_m: int = Field(default=2000, ge=500, le=20000)
    gemma_api_key: Optional[str] = Field(default=None, max_length=200)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "AQUA-PULSE Planetary Hydric Engine",
        "sources": [
            "NASA POWER Agroclimatology",
            "Open-Meteo / DeepMind WeatherNext",
            "Google DeepMind AlphaEarth Foundations (GEE)",
            "Google DeepMind Gemma 3 Cloud API",
        ],
    }


@app.get("/api/geocode")
def geocode(q: str = Query(..., min_length=2, max_length=120)) -> Dict[str, Any]:
    """Real geocoding via OpenStreetMap Nominatim."""
    try:
        resp = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": q, "format": "json", "limit": 5},
            headers={"User-Agent": "AQUA-PULSE-HackOut2027/1.0"},
            timeout=10,
        )
        resp.raise_for_status()
        items = resp.json()
        results = [
            {
                "name": item.get("display_name", ""),
                "latitude": float(item["lat"]),
                "longitude": float(item["lon"]),
            }
            for item in items
        ]
        return {"query": q, "results": results}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Geocoding error: {exc}")


@app.post("/api/analyze")
def analyze_location(req: AnalyzeRequest) -> Dict[str, Any]:
    """
    Runs real multi-source satellite & climate hydric analysis for a GPS location.
    Zero mock data.
    """
    place = req.place_name or f"{req.latitude:.4f}, {req.longitude:.4f}"

    try:
        nasa = fetch_nasa_power_agro(req.latitude, req.longitude, days=30)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"NASA POWER API error: {exc}")

    try:
        weather = fetch_weathernext_forecast(req.latitude, req.longitude, forecast_days=7)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"WeatherNext / Open-Meteo API error: {exc}")

    alphaearth = analyze_alphaearth_gee(
        req.latitude, req.longitude, year_start=2023, year_end=2024, radius_m=req.radius_m
    )

    risk = compute_hydric_risk(nasa, weather, alphaearth)
    gemma = generate_gemma_brief(
        place_name=place,
        lat=req.latitude,
        lon=req.longitude,
        nasa=nasa,
        weather=weather,
        alphaearth=alphaearth,
        risk=risk,
        api_key=req.gemma_api_key,
    )

    return {
        "location": {
            "name": place,
            "latitude": req.latitude,
            "longitude": req.longitude,
            "radius_m": req.radius_m,
        },
        "risk": risk,
        "nasa_power": nasa,
        "weathernext": weather,
        "alphaearth_gee": alphaearth,
        "gemma_advisor": gemma,
    }


# Serve compiled PWA frontend in production (Cloud Run / standalone)
FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_pwa(full_path: str):
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")

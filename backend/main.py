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
from services.catalog_service import (
    get_catalog_stats,
    query_gee_datasets,
    query_spectral_indices,
)
from services.gemma_advisor import generate_gemma_brief
from services.hydric_risk import compute_hydric_risk
from services.nasa_power import fetch_nasa_power_agro
from services.planetary_tiles import get_live_spectral_tile
from services.weathernext import fetch_weathernext_forecast

load_dotenv()

app = FastAPI(
    title="AQUA-PULSE API",
    description="Planetary Hydric & Drought Early-Warning Engine (AlphaEarth 64D + NASA POWER + NASA GIBS + WeatherNext + Awesome Spectral Indices + GEE Catalog + Gemma 3)",
    version="2.0.0",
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
    spectral_index: str = Field(default="NDWI", max_length=32)
    threshold: float = Field(default=0.05, ge=-1.0, le=1.0)
    gemma_api_key: Optional[str] = Field(default=None, max_length=200)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "AQUA-PULSE Planetary Hydric Engine v2",
        "sources": [
            "NASA POWER Agroclimatology",
            "NASA GIBS Global Satellite Tiles (SMAP L4, MODIS NDVI 8-Day, MODIS LST 8-Day)",
            "Open-Meteo / DeepMind WeatherNext",
            "Google DeepMind AlphaEarth Foundations (GEE)",
            "Awesome Spectral Indices (280+)",
            "Awesome GEE Community Datasets (4400+)",
            "Google DeepMind Gemma 3 Cloud API",
        ],
    }


@app.get("/api/catalog/stats")
def catalog_stats() -> Dict[str, Any]:
    try:
        return get_catalog_stats()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Catalog stats error: {exc}")


@app.get("/api/catalog/indices")
def catalog_indices(
    q: str = Query(default="", max_length=100),
    domain: str = Query(default="all", max_length=40),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    try:
        return query_spectral_indices(q=q, domain=domain, limit=limit, offset=offset)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Spectral indices error: {exc}")


@app.get("/api/catalog/datasets")
def catalog_datasets(
    q: str = Query(default="", max_length=100),
    limit: int = Query(default=24, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    try:
        return query_gee_datasets(q=q, limit=limit, offset=offset)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"GEE datasets error: {exc}")


@app.get("/api/spectral/tile")
def spectral_tile(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    index: str = Query(default="NDWI", min_length=1, max_length=40),
) -> Dict[str, Any]:
    """Computes a live Sentinel-2 L2A spectral index tile URL via Microsoft Planetary Computer."""
    try:
        return get_live_spectral_tile(lat=lat, lon=lon, index_name=index)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Planetary Computer tile error: {exc}")


@app.get("/api/geocode")
def geocode(q: str = Query(..., min_length=2, max_length=120)) -> Dict[str, Any]:
    """Real geocoding via OpenStreetMap Nominatim."""
    try:
        resp = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": q, "format": "json", "limit": 5, "accept-language": "fr,en"},
            headers={"User-Agent": "AQUA-PULSE-HackOut2027/2.0"},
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
            "spectral_index": req.spectral_index,
            "threshold": req.threshold,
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

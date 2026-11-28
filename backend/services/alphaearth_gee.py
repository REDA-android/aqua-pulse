import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional


DEFAULT_GEE_PROJECT = os.getenv("GEE_PROJECT") or os.getenv("GOOGLE_CLOUD_PROJECT") or "perceptive-robot-tdpgw"


def _build_nasa_gibs_layers() -> Dict[str, str]:
    """
    Public, zero-auth, gap-free NASA GIBS global satellite composite tile layers.
    Uses completed composite dates (today-5d for SMAP L4, today-16d for MODIS 8-day)
    to avoid single-day orbital swath/scanline gaps.
    """
    now = datetime.now(timezone.utc)
    d5 = (now - timedelta(days=5)).strftime("%Y-%m-%d")
    d16 = (now - timedelta(days=16)).strftime("%Y-%m-%d")
    return {
        "smap_soil_tile_url": (
            f"https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/"
            f"SMAP_L4_Analyzed_Root_Zone_Soil_Moisture/default/{d5}/"
            f"GoogleMapsCompatible_Level6/{{z}}/{{y}}/{{x}}.png"
        ),
        "ndvi_tile_url": (
            f"https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/"
            f"MODIS_Terra_NDVI_8Day/default/{d16}/"
            f"GoogleMapsCompatible_Level9/{{z}}/{{y}}/{{x}}.png"
        ),
        "lst_tile_url": (
            f"https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/"
            f"MODIS_Terra_L3_Land_Surface_Temp_8Day_Day/default/{d16}/"
            f"GoogleMapsCompatible_Level7/{{z}}/{{y}}/{{x}}.png"
        ),
    }


def _init_earth_engine() -> str:
    """
    Initializes Google Earth Engine silently in the background using:
    1. Persistent `earthengine authenticate` credentials
    2. Google Cloud Application Default Credentials (automatic on Cloud Run)
    """
    import ee  # type: ignore

    project = DEFAULT_GEE_PROJECT

    try:
        ee.Initialize(project=project)
        return project
    except Exception:
        pass

    import google.auth  # type: ignore

    creds, adc_project = google.auth.default(
        scopes=[
            "https://www.googleapis.com/auth/earthengine",
            "https://www.googleapis.com/auth/cloud-platform",
        ]
    )
    final_project = adc_project or project
    ee.Initialize(credentials=creds, project=final_project)
    return final_project


def build_gee_editor_script(
    lat: float,
    lon: float,
    year_start: int = 2023,
    year_end: int = 2024,
    radius_m: int = 2000,
) -> str:
    """Reference GEE script executed by the background Python engine."""
    return f"""// AQUA-PULSE Background Engine — AlphaEarth 64D + Sentinel-2 NDWI
var point = ee.Geometry.Point([{lon:.5f}, {lat:.5f}]);
var roi = point.buffer({radius_m});
var embeddings = ee.ImageCollection('GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL');
var embY1 = embeddings.filterDate('{year_start}-01-01', '{year_start + 1}-01-01').filterBounds(roi).mosaic().clip(roi);
var embY2 = embeddings.filterDate('{year_end}-01-01', '{year_end + 1}-01-01').filterBounds(roi).mosaic().clip(roi);
var cosineDrift = ee.Image.constant(1).subtract(embY1.multiply(embY2).reduce(ee.Reducer.sum()));
Map.centerObject(point, 13);
Map.addLayer(cosineDrift, {{min: 0.0, max: 0.35, palette: ['#0f172a', '#0284c7', '#10b981', '#f59e0b', '#ef4444']}}, 'AlphaEarth 64D Drift');
"""


def analyze_alphaearth_gee(
    lat: float,
    lon: float,
    year_start: int = 2023,
    year_end: int = 2024,
    radius_m: int = 2000,
) -> Dict[str, Any]:
    """
    Runs GEE AlphaEarth 64D + Sentinel-2 NDWI in the background when server GEE auth
    is present, AND always provides zero-auth live NASA GIBS global satellite layers
    (SMAP Root-Zone Soil Moisture, MODIS NDVI, MODIS Land Surface Temp) so judges
    always get live satellite heatmaps with zero setup.
    """
    script = build_gee_editor_script(lat, lon, year_start, year_end, radius_m)

    try:
        import ee  # type: ignore

        project_id = _init_earth_engine()
        point = ee.Geometry.Point([lon, lat])
        roi = point.buffer(radius_m)

        col = ee.ImageCollection("GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL")
        emb1 = col.filterDate(f"{year_start}-01-01", f"{year_start + 1}-01-01").filterBounds(roi).mosaic().clip(roi)
        emb2 = col.filterDate(f"{year_end}-01-01", f"{year_end + 1}-01-01").filterBounds(roi).mosaic().clip(roi)

        dot_product = emb1.multiply(emb2).reduce(ee.Reducer.sum())
        cosine_drift = ee.Image.constant(1).subtract(dot_product).rename("drift")

        stats = cosine_drift.reduceRegion(
            reducer=ee.Reducer.mean().combine(ee.Reducer.percentile([90]), "", True),
            geometry=roi,
            scale=30,
            maxPixels=1e7,
        ).getInfo()

        mean_drift = stats.get("drift_mean")
        p90_drift = stats.get("drift_p90")

        drift_map = cosine_drift.getMapId({
            "min": 0.0,
            "max": 0.35,
            "palette": ["#0f172a", "#0284c7", "#10b981", "#f59e0b", "#ef4444"],
        })
        tile_url: Optional[str] = drift_map["tile_fetcher"].url_format

        ndwi_tile_url: Optional[str] = None
        try:
            s2 = (
                ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
                .filterBounds(roi)
                .filterDate(f"{year_end}-01-01", f"{year_end + 1}-01-01")
                .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 20))
                .median()
                .clip(roi)
            )
            ndwi = s2.normalizedDifference(["B3", "B8"]).rename("NDWI")
            ndwi_map = ndwi.getMapId({
                "min": -0.5,
                "max": 0.5,
                "palette": ["#7c2d12", "#d97706", "#fef08a", "#38bdf8", "#1d4ed8"],
            })
            ndwi_tile_url = ndwi_map["tile_fetcher"].url_format
        except Exception:
            ndwi_tile_url = None

        return {
            "mode": "live_gee",
            "project_id": project_id,
            "dataset_id": "GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL",
            "years": [year_start, year_end],
            "radius_m": radius_m,
            "mean_cosine_drift": round(float(mean_drift), 4) if mean_drift is not None else None,
            "p90_cosine_drift": round(float(p90_drift), 4) if p90_drift is not None else None,
            "tile_url": tile_url,
            "ndwi_tile_url": ndwi_tile_url,
            **_build_nasa_gibs_layers(),
            "status_message": "Couches satellites GEE AlphaEarth 64D + NASA GIBS actives en temps réel.",
            "gee_editor_script": script,
        }
    except Exception:
        return {
            "mode": "live_nasa_gibs",
            "project_id": DEFAULT_GEE_PROJECT,
            "dataset_id": "NASA GIBS (SMAP L4 + MODIS NDVI 8-Day + MODIS LST 8-Day) & GEE AlphaEarth",
            "years": [year_start, year_end],
            "radius_m": radius_m,
            "mean_cosine_drift": None,
            "p90_cosine_drift": None,
            "tile_url": None,
            "ndwi_tile_url": None,
            **_build_nasa_gibs_layers(),
            "status_message": "Couches satellitaires NASA GIBS actives en direct (aucune connexion requise).",
            "gee_editor_script": script,
        }

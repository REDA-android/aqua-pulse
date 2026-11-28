import os
from typing import Any, Dict, Optional


DEFAULT_GEE_PROJECT = os.getenv("GEE_PROJECT") or os.getenv("GOOGLE_CLOUD_PROJECT") or "perceptive-robot-tdpgw"


def _init_earth_engine() -> str:
    """
    Initializes Google Earth Engine in the background using:
    1. Persistent `earthengine authenticate` credentials
    2. Google Cloud Application Default Credentials (automatic on Cloud Run)
    Returns the active GCP project ID.
    """
    import ee  # type: ignore

    project = DEFAULT_GEE_PROJECT

    # 1. Try persistent Earth Engine credentials first
    try:
        ee.Initialize(project=project)
        return project
    except Exception:
        pass

    # 2. Fallback to Google Cloud ADC (works automatically on Cloud Run / GCE)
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
    """Reference GEE script mirrored by the background Python engine."""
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
    Executes Google DeepMind AlphaEarth Foundations 64D cosine drift & Sentinel-2 NDWI
    silently in the background and returns live GEE XYZ map tile URLs (`getMapId`)
    to render directly inside the mobile PWA map.
    """
    script = build_gee_editor_script(lat, lon, year_start, year_end, radius_m)

    try:
        import ee  # type: ignore

        project_id = _init_earth_engine()

        point = ee.Geometry.Point([lon, lat])
        roi = point.buffer(radius_m)

        # 1. AlphaEarth Foundations 64D Satellite Embeddings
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

        # Generate live XYZ tile URL for direct map embedding in the PWA
        drift_map = cosine_drift.getMapId({
            "min": 0.0,
            "max": 0.35,
            "palette": ["#0f172a", "#0284c7", "#10b981", "#f59e0b", "#ef4444"],
        })
        tile_url: Optional[str] = drift_map["tile_fetcher"].url_format

        # 2. Live Sentinel-2 NDWI (Normalized Difference Water Index) overlay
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
            "status_message": "Couches Google Earth Engine (AlphaEarth 64D + Sentinel-2 NDWI) calculées automatiquement en arrière-plan.",
            "gee_editor_script": script,
        }
    except Exception as exc:
        return {
            "mode": "gee_auth_needed",
            "project_id": DEFAULT_GEE_PROJECT,
            "dataset_id": "GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL",
            "years": [year_start, year_end],
            "radius_m": radius_m,
            "mean_cosine_drift": None,
            "p90_cosine_drift": None,
            "tile_url": None,
            "ndwi_tile_url": None,
            "status_message": (
                f"Moteur GEE prêt en arrière-plan (projet {DEFAULT_GEE_PROJECT}). "
                "Authentifiez votre compte une seule fois via `earthengine authenticate` "
                "pour afficher les tuiles thermiques AlphaEarth 64D directement sur la carte."
            ),
            "auth_detail": str(exc)[:180],
            "gee_editor_script": script,
        }

from typing import Any, Dict


def build_gee_editor_script(lat: float, lon: float, year_start: int = 2023, year_end: int = 2024, radius_m: int = 2000) -> str:
    """
    Generates an exact, ready-to-run Google Earth Engine Code Editor script
    using Google DeepMind's AlphaEarth Foundations 64D Satellite Embeddings.
    """
    return f"""// =========================================================================
// AQUA-PULSE | Google DeepMind AlphaEarth Foundations (64D Satellite Drift)
// Coordinates: {lat:.4f}, {lon:.4f} | Radius: {radius_m}m | {year_start} -> {year_end}
// Paste directly into https://code.earthengine.google.com/ and click Run
// =========================================================================

var point = ee.Geometry.Point([{lon:.5f}, {lat:.5f}]);
var roi = point.buffer({radius_m});

var embeddings = ee.ImageCollection('GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL');

var embY1 = embeddings
  .filterDate('{year_start}-01-01', '{year_start + 1}-01-01')
  .filterBounds(roi)
  .mosaic()
  .clip(roi);

var embY2 = embeddings
  .filterDate('{year_end}-01-01', '{year_end + 1}-01-01')
  .filterBounds(roi)
  .mosaic()
  .clip(roi);

// AlphaEarth embeddings are unit-length 64D vectors (A00..A63).
// Cosine similarity = dot product; Cosine drift = 1 - dot(v1, v2).
var dotProduct = embY1.multiply(embY2).reduce(ee.Reducer.sum());
var cosineDrift = ee.Image.constant(1).subtract(dotProduct).rename('alphaearth_drift');

// Visualization: Blue = Stable land/water, Yellow/Red = High surface/hydric drift
Map.centerObject(point, 13);
Map.addLayer(cosineDrift, {{
  min: 0.0,
  max: 0.35,
  palette: ['#0f172a', '#0284c7', '#10b981', '#f59e0b', '#ef4444']
}}, 'AlphaEarth 64D Drift ({year_start}-{year_end})');

Map.addLayer(roi, {{color: '#38bdf8'}}, 'Analyzed Zone ({radius_m}m)', false);

var stats = cosineDrift.reduceRegion({{
  reducer: ee.Reducer.mean().combine(ee.Reducer.percentile([90]), '', true),
  geometry: roi,
  scale: 20,
  maxPixels: 1e7
}});

print('AQUA-PULSE AlphaEarth 64D Drift Stats:', stats);
"""


def analyze_alphaearth_gee(lat: float, lon: float, year_start: int = 2023, year_end: int = 2024, radius_m: int = 2000) -> Dict[str, Any]:
    """
    Runs live Google DeepMind AlphaEarth Foundations 64D cosine drift analysis
    via Google Earth Engine Python API when credentials are present.
    Always returns the exact tailored GEE Code Editor script.
    """
    script = build_gee_editor_script(lat, lon, year_start, year_end, radius_m)

    try:
        import ee  # type: ignore

        ee.Initialize()

        point = ee.Geometry.Point([lon, lat])
        roi = point.buffer(radius_m)
        col = ee.ImageCollection("GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL")

        emb1 = col.filterDate(f"{year_start}-01-01", f"{year_start + 1}-01-01").filterBounds(roi).mosaic()
        emb2 = col.filterDate(f"{year_end}-01-01", f"{year_end + 1}-01-01").filterBounds(roi).mosaic()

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

        return {
            "mode": "live_gee",
            "dataset_id": "GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL",
            "years": [year_start, year_end],
            "radius_m": radius_m,
            "mean_cosine_drift": round(float(mean_drift), 4) if mean_drift is not None else None,
            "p90_cosine_drift": round(float(p90_drift), 4) if p90_drift is not None else None,
            "status_message": "Calcul 64D exécuté en direct sur Google Earth Engine.",
            "gee_editor_script": script,
        }
    except Exception as exc:
        return {
            "mode": "gee_script_ready",
            "dataset_id": "GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL",
            "years": [year_start, year_end],
            "radius_m": radius_m,
            "mean_cosine_drift": None,
            "p90_cosine_drift": None,
            "status_message": (
                "Script GEE AlphaEarth 64D généré pour votre compte Google Earth Engine. "
                "Exécutez `earthengine authenticate` sur le serveur pour activer le calcul direct Python, "
                "ou collez le script ci-dessous dans code.earthengine.google.com."
            ),
            "auth_detail": str(exc)[:180],
            "gee_editor_script": script,
        }

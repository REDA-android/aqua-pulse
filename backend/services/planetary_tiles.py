import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from urllib.parse import urlencode

import requests

from services.catalog_service import _load_spectral_indices

STAC_SEARCH_URL = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
TILE_BASE_URL = "https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.png"

# Awesome Spectral Indices standard band symbol -> Sentinel-2 L2A asset band
BAND_MAP: Dict[str, str] = {
    "A": "B01",
    "B": "B02",
    "G": "B03",
    "R": "B04",
    "RE1": "B05",
    "RE2": "B06",
    "RE3": "B07",
    "N": "B08",
    "N2": "B8A",
    "WV": "B09",
    "S1": "B11",
    "S2": "B12",
}

# Sensible default constants for parameterized indices (EVI, SAVI, OSAVI, etc.)
CONST_MAP: Dict[str, str] = {
    "L": "0.5",
    "g": "2.5",
    "C1": "6.0",
    "C2": "7.5",
    "c": "1.0",
    "alpha": "0.1",
    "beta": "0.05",
    "gamma": "1.0",
    "omega": "2.0",
    "k": "0.0",
    "fdelta": "0.581",
    "sla": "1.0",
    "slb": "0.0",
    "nexp": "2.0",
    "cexp": "1.16",
    "p": "2.0",
    "lambdaN": "842.0",
    "lambdaR": "665.0",
    "lambdaG": "560.0",
    "lambdaS1": "1610.0",
    "lambdaS2": "2190.0",
}

# Curated high-reliability formulas for top water/vegetation/burn/soil indices
CURATED_FORMULAS: Dict[str, str] = {
    "NDWI": "(B03-B08)/(B03+B08)",
    "MNDWI": "(B03-B11)/(B03+B11)",
    "NDVI": "(B08-B04)/(B08+B04)",
    "NDMI": "(B08-B11)/(B08+B11)",
    "NBR": "(B08-B12)/(B08+B12)",
    "NDBI": "(B11-B08)/(B11+B08)",
    "AWEInsh": "4.0*(B03-B11)-(0.25*B08+2.75*B12)",
    "AWEIsh": "B02+2.5*B03-1.5*(B08+B11)-0.25*B12",
    "WRI": "(B03+B04)/(B08+B11)",
    "LSWI": "(B08-B11)/(B08+B11)",
    "ANDWI": "(B02+B03+B04-B08-B11-B12)/(B02+B03+B04+B08+B11+B12)",
    "SAVI": "1.5*(B08-B04)/(B08+B04+0.5)",
    "EVI": "2.5*(B08-B04)/(B08+6.0*B04-7.5*B02+1.0)",
    "BSI": "((B11+B04)-(B08+B02))/((B11+B04)+(B08+B02))",
}


def _translate_formula_to_s2(short_name: str, raw_formula: str) -> Optional[str]:
    """Converts an Awesome Spectral Indices formula into a Sentinel-2 L2A Titiler band expression."""
    if short_name in CURATED_FORMULAS:
        return CURATED_FORMULAS[short_name]

    if not raw_formula:
        return None

    expr = raw_formula.replace(" ", "")
    # Reject formulas requiring thermal/radar/unsupported math functions
    if any(tok in expr for tok in ("T", "VV", "VH", "HH", "HV", "kNN", "kNR", "kNB", "kNL")):
        return None

    def replace_token(match: re.Match[str]) -> str:
        tok = match.group(0)
        if tok in BAND_MAP:
            return BAND_MAP[tok]
        if tok in CONST_MAP:
            return CONST_MAP[tok]
        return tok

    translated = re.sub(r"\b[A-Za-z][A-Za-z0-9]*\b", replace_token, expr)

    # Verify all remaining alphabetic identifiers are valid Sentinel-2 bands
    remaining_ids = set(re.findall(r"\b[A-Za-z][A-Za-z0-9]*\b", translated))
    valid_bands = set(BAND_MAP.values())
    if not remaining_ids or not remaining_ids.issubset(valid_bands):
        return None

    return translated


def _style_for_domain(domain: str, short_name: str) -> Dict[str, Any]:
    dom = (domain or "").lower()
    if dom == "water" or short_name in ("NDWI", "MNDWI", "AWEInsh", "AWEIsh", "WRI", "ANDWI", "LSWI"):
        return {
            "colormap": "rdylbu",
            "rescale": "-0.6,0.6",
            "legend_left": "Sol sec / Aride (-0.6)",
            "legend_right": "Eau libre / Humide (+0.6)",
            "gradient": "linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)",
        }
    if dom == "vegetation" or short_name in ("NDVI", "EVI", "SAVI"):
        return {
            "colormap": "rdylgn",
            "rescale": "-0.2,0.85",
            "legend_left": "Sol nu (-0.2)",
            "legend_right": "Végétation dense (+0.85)",
            "gradient": "linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)",
        }
    if dom == "burn":
        return {
            "colormap": "inferno",
            "rescale": "-0.5,0.6",
            "legend_left": "Zone brûlée (-0.5)",
            "legend_right": "Couvert sain (+0.6)",
            "gradient": "linear-gradient(to right, #000004, #57106e, #bc3754, #f98e09, #fcffa4)",
        }
    return {
        "colormap": "viridis",
        "rescale": "-0.5,0.6",
        "legend_left": "Valeur basse (-0.5)",
        "legend_right": "Valeur élevée (+0.6)",
        "gradient": "linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)",
    }


def _find_best_s2_item(lat: float, lon: float) -> Optional[Dict[str, Any]]:
    """Queries Microsoft Planetary Computer STAC for the clearest recent Sentinel-2 L2A scene."""
    now = datetime.now(timezone.utc)
    delta = 0.05
    bbox = [lon - delta, lat - delta, lon + delta, lat + delta]

    for days_back, max_cloud in ((120, 25), (365, 45), (540, 80)):
        start = (now - timedelta(days=days_back)).strftime("%Y-%m-%dT00:00:00Z")
        end = now.strftime("%Y-%m-%dT23:59:59Z")
        payload = {
            "collections": ["sentinel-2-l2a"],
            "bbox": bbox,
            "datetime": f"{start}/{end}",
            "query": {"eo:cloud_cover": {"lt": max_cloud}},
            "limit": 12,
        }
        resp = requests.post(STAC_SEARCH_URL, json=payload, timeout=12)
        resp.raise_for_status()
        features = resp.json().get("features", [])
        if features:
            # Prefer lowest cloud cover, then most recent
            features.sort(
                key=lambda f: (
                    float(f.get("properties", {}).get("eo:cloud_cover", 100.0)),
                    -(datetime.fromisoformat(f["properties"]["datetime"].replace("Z", "+00:00")).timestamp()),
                )
            )
            return features[0]
    return None


def get_live_spectral_tile(lat: float, lon: float, index_name: str) -> Dict[str, Any]:
    """
    Resolves a real Sentinel-2 L2A scene at (lat, lon) via Microsoft Planetary Computer
    and returns a live Titiler XYZ tile URL computing the requested spectral index on-the-fly.
    Zero authentication required. Zero mock data.
    """
    indices = _load_spectral_indices()
    target = next((i for i in indices if i["short_name"].lower() == index_name.strip().lower()), None)

    short_name = target["short_name"] if target else index_name.strip().upper()
    long_name = target["long_name"] if target else short_name
    raw_formula = target["formula"] if target else "(G - N) / (G + N)"
    domain = target["application_domain"] if target else "water"

    expression = _translate_formula_to_s2(short_name, raw_formula)
    used_fallback_formula = False
    if not expression:
        # Fallback to NDWI or NDVI depending on domain if index requires non-Sentinel-2 bands (e.g. Thermal/SAR)
        if domain == "vegetation":
            expression = CURATED_FORMULAS["NDVI"]
        else:
            expression = CURATED_FORMULAS["NDWI"]
        used_fallback_formula = True

    item = _find_best_s2_item(lat, lon)
    if not item:
        raise ValueError("Aucune scène Sentinel-2 sans nuages trouvée pour cette coordonnée (zone océanique ou polaire).")

    item_id = item["id"]
    props = item.get("properties", {})
    scene_dt = (props.get("datetime") or "")[:10]
    cloud_cover = round(float(props.get("eo:cloud_cover", 0.0)), 1)

    style = _style_for_domain(domain, short_name)
    params = {
        "collection": "sentinel-2-l2a",
        "item": item_id,
        "expression": expression,
        "asset_as_band": "true",
        "rescale": style["rescale"],
        "colormap_name": style["colormap"],
    }
    tile_url = f"{TILE_BASE_URL}?{urlencode(params)}"

    return {
        "index": short_name,
        "long_name": long_name,
        "domain": domain,
        "formula": raw_formula,
        "s2_expression": expression,
        "used_s2_fallback": used_fallback_formula,
        "scene_id": item_id,
        "scene_date": scene_dt,
        "cloud_cover_pct": cloud_cover,
        "bbox": item.get("bbox"),
        "tile_url": tile_url,
        "legend": {
            "left": style["legend_left"],
            "right": style["legend_right"],
            "gradient": style["gradient"],
        },
        "source": "Microsoft Planetary Computer · Sentinel-2 L2A (10m)",
    }

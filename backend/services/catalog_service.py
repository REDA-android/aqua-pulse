import json
from pathlib import Path
from typing import Any, Dict, List, Optional
import requests


SPECTRAL_INDICES_URL = (
    "https://raw.githubusercontent.com/awesome-spectral-indices/"
    "awesome-spectral-indices/main/output/spectral-indices-dict.json"
)
GEE_DATASETS_URL = (
    "https://raw.githubusercontent.com/samapriya/"
    "awesome-gee-community-datasets/master/community_datasets.json"
)

CACHE_DIR = Path(__file__).resolve().parent.parent / ".cache"
CACHE_DIR.mkdir(exist_ok=True)

_indices_cache: Optional[List[Dict[str, Any]]] = None
_datasets_cache: Optional[List[Dict[str, Any]]] = None


def _load_spectral_indices() -> List[Dict[str, Any]]:
    global _indices_cache
    if _indices_cache is not None:
        return _indices_cache

    cache_file = CACHE_DIR / "spectral_indices.json"
    raw: Dict[str, Any]

    if cache_file.exists():
        raw = json.loads(cache_file.read_text(encoding="utf-8"))
    else:
        resp = requests.get(SPECTRAL_INDICES_URL, timeout=20)
        resp.raise_for_status()
        raw = resp.json()
        cache_file.write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")

    indices_map = raw.get("SpectralIndices", raw)
    items: List[Dict[str, Any]] = []
    for short_name, meta in indices_map.items():
        if not isinstance(meta, dict):
            continue
        items.append({
            "short_name": short_name,
            "long_name": meta.get("long_name", short_name),
            "formula": meta.get("formula", ""),
            "bands": meta.get("bands", []),
            "application_domain": meta.get("application_domain", "other"),
            "platforms": meta.get("platforms", []),
            "reference": meta.get("reference", ""),
        })

    items.sort(key=lambda x: x["short_name"])
    _indices_cache = items
    return items


def _load_gee_datasets() -> List[Dict[str, Any]]:
    global _datasets_cache
    if _datasets_cache is not None:
        return _datasets_cache

    cache_file = CACHE_DIR / "gee_community_datasets.json"
    raw_list: List[Dict[str, Any]]

    if cache_file.exists():
        raw_list = json.loads(cache_file.read_text(encoding="utf-8"))
    else:
        resp = requests.get(GEE_DATASETS_URL, timeout=25)
        resp.raise_for_status()
        raw_list = resp.json()
        cache_file.write_text(json.dumps(raw_list, ensure_ascii=False), encoding="utf-8")

    items: List[Dict[str, Any]] = []
    for d in raw_list:
        if not isinstance(d, dict):
            continue
        tags_raw = d.get("tags", "")
        if isinstance(tags_raw, str):
            tags = [t.strip() for t in tags_raw.split(",") if t.strip()]
        elif isinstance(tags_raw, list):
            tags = [str(t).strip() for t in tags_raw if str(t).strip()]
        else:
            tags = []

        items.append({
            "id": d.get("id", ""),
            "title": d.get("title", d.get("id", "Dataset")),
            "type": d.get("type", "image_collection"),
            "provider": d.get("provider", ""),
            "tags": tags[:6],
            "docs": d.get("docs", ""),
            "sample_code": d.get("sample_code", ""),
            "start_date": d.get("start_date", ""),
            "end_date": d.get("end_date", ""),
        })

    _datasets_cache = items
    return items


def query_spectral_indices(
    q: str = "",
    domain: str = "all",
    limit: int = 30,
    offset: int = 0,
) -> Dict[str, Any]:
    all_items = _load_spectral_indices()
    ql = q.strip().lower()
    dom = domain.strip().lower()

    filtered = []
    for item in all_items:
        if dom and dom != "all" and item["application_domain"].lower() != dom:
            continue
        if ql:
            hay = f"{item['short_name']} {item['long_name']} {item['formula']} {item['application_domain']}".lower()
            if ql not in hay:
                continue
        filtered.append(item)

    domains = sorted({i["application_domain"] for i in all_items})
    return {
        "total_catalog": len(all_items),
        "total_matched": len(filtered),
        "domains": domains,
        "items": filtered[offset : offset + limit],
    }


def query_gee_datasets(
    q: str = "",
    limit: int = 24,
    offset: int = 0,
) -> Dict[str, Any]:
    all_items = _load_gee_datasets()
    ql = q.strip().lower()

    if ql:
        filtered = [
            item
            for item in all_items
            if ql in f"{item['title']} {item['id']} {item['provider']} {' '.join(item['tags'])}".lower()
        ]
    else:
        filtered = all_items

    return {
        "total_catalog": len(all_items),
        "total_matched": len(filtered),
        "items": filtered[offset : offset + limit],
    }


def get_catalog_stats() -> Dict[str, Any]:
    indices = _load_spectral_indices()
    datasets = _load_gee_datasets()
    water_count = sum(1 for i in indices if i["application_domain"].lower() == "water")
    return {
        "spectral_indices_total": len(indices),
        "water_indices_total": water_count,
        "gee_datasets_total": len(datasets),
    }

"""Workspace and live-app tools for Orbis Antigravity agents.

All helpers in this module use only the Python standard library so they can be
imported and unit-tested independently, shared with ``orbis_mcp_server.py``, and
registered directly as custom tools on ``google.antigravity.Agent``.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ORBIS_API_URL = os.environ.get("ORBIS_API_URL", "http://localhost:3000").rstrip("/")

IGNORED_DIRS = frozenset({
    ".git",
    "node_modules",
    "dist",
    "frontend/dist",
    "__pycache__",
    ".gmp_cache",
    "antigravity-sdk-python",
})

ALLOWED_BASEMAPS = frozenset({"apple4k", "sentinel2", "esri", "dark", "osm", "google"})
ALLOWED_VIEW_MODES = frozenset({"2d", "3d"})
ALLOWED_TABS = frozenset({"telemetry", "satellite", "monitoring", "catalog", "lab", "assistant"})


def resolve_workspace_path(relative_path: str, root: Path = PROJECT_ROOT) -> Path:
  """Resolves a relative path safely inside the workspace root."""
  raw = (relative_path or ".").strip()
  if not raw:
    raw = "."
  candidate = (root / raw).resolve()
  resolved_root = root.resolve()
  if candidate != resolved_root and not candidate.is_relative_to(resolved_root):
    raise ValueError(f"Path '{relative_path}' escapes workspace root.")
  return candidate


def list_workspace_files(
    subdir: str = ".",
    max_entries: int = 120,
    root: Path = PROJECT_ROOT,
) -> list[str]:
  """Lists repository files under subdir while skipping build and vendor caches."""
  base = resolve_workspace_path(subdir, root=root)
  resolved_root = root.resolve()
  limit = max(1, min(int(max_entries), 500))
  results: list[str] = []

  if base.is_file():
    return [base.relative_to(resolved_root).as_posix()]

  for current_root, dirs, files in os.walk(base):
    rel_dir = Path(current_root).resolve().relative_to(resolved_root).as_posix()
    dirs[:] = sorted(
        d
        for d in dirs
        if d not in IGNORED_DIRS
        and (rel_dir == "." or f"{rel_dir}/{d}" not in IGNORED_DIRS)
        and not d.startswith(".git")
    )
    for name in sorted(files):
      rel_file = name if rel_dir == "." else f"{rel_dir}/{name}"
      results.append(rel_file)
      if len(results) >= limit:
        return results
  return results


def read_project_file(
    relative_path: str,
    start_line: int = 1,
    end_line: int = 200,
    root: Path = PROJECT_ROOT,
) -> str:
  """Reads a line window from a file inside the Orbis repository."""
  target = resolve_workspace_path(relative_path, root=root)
  if not target.is_file():
    raise FileNotFoundError(f"File not found: {relative_path}")
  start = max(1, int(start_line))
  end = max(start, min(int(end_line), start + 400))
  lines = target.read_text(encoding="utf-8", errors="replace").splitlines()
  sliced = lines[start - 1 : end]
  numbered = [f"{idx}: {line}" for idx, line in enumerate(sliced, start=start)]
  return "\n".join(numbered)


def search_codebase(
    query: str,
    subdir: str = ".",
    max_matches: int = 40,
    root: Path = PROJECT_ROOT,
) -> list[dict[str, Any]]:
  """Searches Orbis source files for a case-insensitive substring."""
  needle = (query or "").strip()
  if len(needle) < 2:
    raise ValueError("Search query must be at least 2 characters.")
  needle_lower = needle.lower()
  limit = max(1, min(int(max_matches), 100))
  matches: list[dict[str, Any]] = []

  for rel_path in list_workspace_files(subdir=subdir, max_entries=500, root=root):
    if not rel_path.endswith((
        ".ts", ".tsx", ".js", ".mjs", ".py", ".json", ".css", ".html", ".md", ".rules"
    )):
      continue
    file_path = resolve_workspace_path(rel_path, root=root)
    try:
      text = file_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
      continue
    for line_no, line in enumerate(text.splitlines(), start=1):
      if needle_lower in line.lower():
        matches.append({
            "file": rel_path,
            "line": line_no,
            "text": line.strip()[:180],
        })
        if len(matches) >= limit:
          return matches
  return matches


def build_api_url(path: str, base_url: str | None = None) -> str:
  """Builds a normalized Orbis backend URL."""
  root = (base_url or os.environ.get("ORBIS_API_URL") or DEFAULT_ORBIS_API_URL).strip().rstrip("/")
  clean_path = path if path.startswith("/") else f"/{path}"
  return f"{root}{clean_path}"


def request_json(
    path: str,
    *,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    base_url: str | None = None,
    timeout: float = 20.0,
) -> dict[str, Any]:
  """Executes a JSON HTTP request against the running Orbis server."""
  url = build_api_url(path, base_url=base_url)
  data = json.dumps(payload).encode("utf-8") if payload is not None else None
  headers = {"Accept": "application/json"}
  if data is not None:
    headers["Content-Type"] = "application/json"

  req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
  try:
    with urllib.request.urlopen(req, timeout=timeout) as resp:
      raw = resp.read().decode("utf-8", errors="replace")
      return json.loads(raw) if raw else {}
  except urllib.error.HTTPError as exc:
    detail = exc.read().decode("utf-8", errors="replace")
    raise RuntimeError(f"Orbis API HTTP {exc.code} on {path}: {detail}") from exc
  except urllib.error.URLError as exc:
    raise RuntimeError(
        f"Cannot reach Orbis backend at {url} ({exc.reason}). Start the dev server on port 3000."
    ) from exc


def make_fly_to_action(
    latitude: float,
    longitude: float,
    place_name: str | None = None,
    analyze: bool = True,
) -> dict[str, Any]:
  if not (-90.0 <= latitude <= 90.0) or not (-180.0 <= longitude <= 180.0):
    raise ValueError("Coordinates out of WGS84 bounds.")
  action: dict[str, Any] = {
      "type": "fly_to",
      "latitude": round(float(latitude), 6),
      "longitude": round(float(longitude), 6),
      "analyze": bool(analyze),
  }
  if place_name and place_name.strip():
    action["placeName"] = place_name.strip()[:120]
  return action


def make_spectral_action(index_code: str, scope: str = "map") -> dict[str, Any]:
  clean = (index_code or "").strip().upper()
  if not clean or len(clean) > 20:
    raise ValueError("Invalid spectral index code.")
  return {
      "type": "apply_spectral_index",
      "index": clean,
      "scope": "zone" if scope == "zone" else "map",
  }


def make_basemap_action(basemap: str) -> dict[str, Any]:
  clean = (basemap or "").strip().lower()
  if clean not in ALLOWED_BASEMAPS:
    raise ValueError(f"Unsupported basemap '{basemap}'. Choose from {sorted(ALLOWED_BASEMAPS)}.")
  return {"type": "set_basemap", "basemap": clean}


def make_view_mode_action(view_mode: str) -> dict[str, Any]:
  clean = (view_mode or "").strip().lower()
  if clean not in ALLOWED_VIEW_MODES:
    raise ValueError("view_mode must be '2d' or '3d'.")
  return {"type": "set_view_mode", "viewMode": clean}


def make_tab_action(tab: str) -> dict[str, Any]:
  clean = (tab or "").strip().lower()
  if clean not in ALLOWED_TABS:
    raise ValueError(f"Unsupported tab '{tab}'. Choose from {sorted(ALLOWED_TABS)}.")
  return {"type": "open_tab", "tab": clean}


def get_app_manifest(base_url: str | None = None) -> dict[str, Any]:
  return request_json("/api/agent/manifest", base_url=base_url)


def get_app_state(session_id: str | None = None, base_url: str | None = None) -> dict[str, Any]:
  suffix = f"?sessionId={urllib.parse.quote(session_id)}" if session_id else ""
  return request_json(f"/api/agent/state{suffix}", base_url=base_url)


def dispatch_app_actions(
    actions: list[dict[str, Any]],
    session_id: str = "default",
    base_url: str | None = None,
) -> dict[str, Any]:
  return request_json(
      "/api/agent/actions",
      method="POST",
      payload={"sessionId": session_id, "actions": actions},
      base_url=base_url,
  )


def analyze_location(
    latitude: float,
    longitude: float,
    place_name: str | None = None,
    spectral_index: str = "NDWI",
    radius_m: int = 2000,
    base_url: str | None = None,
) -> dict[str, Any]:
  payload: dict[str, Any] = {
      "latitude": float(latitude),
      "longitude": float(longitude),
      "radius_m": int(radius_m),
      "spectral_index": spectral_index.strip().upper(),
      "skip_gemma": True,
  }
  if place_name:
    payload["place_name"] = place_name.strip()[:120]
  return request_json("/api/analyze", method="POST", payload=payload, base_url=base_url, timeout=35.0)


def query_earth_science(latitude: float, longitude: float, base_url: str | None = None) -> dict[str, Any]:
  qs = urllib.parse.urlencode({"lat": latitude, "lon": longitude})
  return request_json(f"/api/earth-science?{qs}", base_url=base_url, timeout=25.0)


def query_spectral_indices(
    query: str = "",
    domain: str = "",
    computable_only: bool = True,
    limit: int = 12,
    base_url: str | None = None,
) -> dict[str, Any]:
  params: dict[str, Any] = {"limit": max(1, min(int(limit), 30))}
  if query.strip():
    params["q"] = query.strip()
  if domain.strip():
    params["domain"] = domain.strip()
  if computable_only:
    params["computable"] = "true"
  return request_json(f"/api/catalog/indices?{urllib.parse.urlencode(params)}", base_url=base_url)


def geocode_query(query: str, base_url: str | None = None) -> dict[str, Any]:
  qs = urllib.parse.urlencode({"q": query.strip()})
  return request_json(f"/api/geocode?{qs}", base_url=base_url)

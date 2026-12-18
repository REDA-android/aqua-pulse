"""MCP server exposing Orbis workspace and live application tools to Antigravity."""

from __future__ import annotations

import argparse
import importlib
import json
import sys
from typing import Any, Sequence

from orbis_tools import (
    analyze_location,
    dispatch_app_actions,
    geocode_query,
    get_app_manifest,
    get_app_state,
    list_workspace_files,
    make_basemap_action,
    make_fly_to_action,
    make_spectral_action,
    make_tab_action,
    make_view_mode_action,
    query_earth_science,
    query_spectral_indices,
    read_project_file,
    search_codebase,
)


def _get_mcp_server_class() -> Any:
  for mod_name, attr_name in [
      ("mcp.server.fastmcp", "FastMCP"),
      ("mcp.server.mcpserver", "MCPServer"),
      ("mcp.server", "MCPServer"),
  ]:
    try:
      mod = importlib.import_module(mod_name)
      if hasattr(mod, attr_name):
        return getattr(mod, attr_name)
    except ImportError:
      continue
  raise ImportError(
      "mcp package is not installed. Run `pip install -r agents/requirements.txt` first."
  )


def create_server(port: int = 8081) -> Any:
  mcp_cls = _get_mcp_server_class()
  try:
    mcp = mcp_cls("Orbis Workspace & Live App", host="0.0.0.0", port=port)
  except TypeError:
    mcp = mcp_cls("Orbis Workspace & Live App")

  @mcp.tool()
  def orbis_list_files(subdir: str = ".", max_entries: int = 100) -> str:
    """List repository files in the Orbis workspace safely."""
    return json.dumps(list_workspace_files(subdir=subdir, max_entries=max_entries), indent=2)

  @mcp.tool()
  def orbis_read_file(relative_path: str, start_line: int = 1, end_line: int = 200) -> str:
    """Read lines from a file inside the Orbis repository."""
    return read_project_file(relative_path, start_line=start_line, end_line=end_line)

  @mcp.tool()
  def orbis_search_code(query: str, subdir: str = ".") -> str:
    """Search for text in Orbis TypeScript, React, Python, and CSS files."""
    return json.dumps(search_codebase(query=query, subdir=subdir), indent=2)

  @mcp.tool()
  def orbis_get_manifest() -> str:
    """Fetch Orbis API capabilities, supported UI actions, and catalog counts."""
    return json.dumps(get_app_manifest(), indent=2)

  @mcp.tool()
  def orbis_get_live_state(session_id: str = "default") -> str:
    """Read the currently open Orbis map location, layer, view mode, and telemetry state."""
    return json.dumps(get_app_state(session_id=session_id), indent=2)

  @mcp.tool()
  def orbis_analyze_zone(
      latitude: float,
      longitude: float,
      place_name: str = "",
      spectral_index: str = "NDWI",
  ) -> str:
    """Run live climate, hydro-geological, and satellite telemetry analysis on Orbis."""
    result = analyze_location(
        latitude=latitude,
        longitude=longitude,
        place_name=place_name or None,
        spectral_index=spectral_index,
    )
    return json.dumps(result, indent=2)

  @mcp.tool()
  def orbis_earth_science(latitude: float, longitude: float) -> str:
    """Fetch SoilGrids pedology, USGS seismicity, GBIF biodiversity, and Copernicus ESA scenes."""
    return json.dumps(query_earth_science(latitude, longitude), indent=2)

  @mcp.tool()
  def orbis_find_spectral_indices(query: str = "", domain: str = "") -> str:
    """Search the Awesome Spectral Indices catalog supported by Orbis."""
    return json.dumps(query_spectral_indices(query=query, domain=domain), indent=2)

  @mcp.tool()
  def orbis_geocode(query: str) -> str:
    """Search geographic coordinates and place names via Orbis."""
    return json.dumps(geocode_query(query), indent=2)

  @mcp.tool()
  def orbis_control_ui(
      session_id: str = "default",
      fly_to_lat: float | None = None,
      fly_to_lon: float | None = None,
      place_name: str = "",
      spectral_index: str = "",
      basemap: str = "",
      view_mode: str = "",
      open_tab: str = "",
  ) -> str:
    """Dispatch live UI commands to move the Orbis map, apply spectral layers, or open tabs."""
    actions: list[dict[str, Any]] = []
    if fly_to_lat is not None and fly_to_lon is not None:
      actions.append(make_fly_to_action(fly_to_lat, fly_to_lon, place_name or None, analyze=True))
    if basemap.strip():
      actions.append(make_basemap_action(basemap))
    if view_mode.strip():
      actions.append(make_view_mode_action(view_mode))
    if spectral_index.strip():
      actions.append(make_spectral_action(spectral_index))
    if open_tab.strip():
      actions.append(make_tab_action(open_tab))
    if not actions:
      raise ValueError("Provide at least one UI action parameter.")
    return json.dumps(dispatch_app_actions(actions, session_id=session_id), indent=2)

  return mcp


def main(argv: Sequence[str]) -> None:
  parser = argparse.ArgumentParser(description="Orbis MCP Server for Antigravity SDK.")
  parser.add_argument("--port", type=int, default=8081, help="Port for streamable-http/sse.")
  parser.add_argument(
      "--transport",
      choices=["stdio", "sse", "streamable-http"],
      default="stdio",
      help="MCP transport mode.",
  )
  args = parser.parse_args(argv[1:])

  mcp = create_server(args.port)
  try:
    mcp.run(transport=args.transport, host="0.0.0.0", port=args.port)
  except TypeError:
    mcp.run(transport=args.transport)


if __name__ == "__main__":
  main(sys.argv)

"""Antigravity Python Agent bound to the Orbis repository and running app.

Usage:
  1. Ensure the cloned/PyPI Antigravity runtime dependencies are installed:
       pip install -r agents/requirements.txt
  2. Export GEMINI_API_KEY (and optionally ORBIS_API_URL=http://localhost:3000).
  3. Run an interactive or one-shot task on the Orbis codebase and live app:
       python agents/orbis_agent.py --prompt "Inspect the live map state and analyze Marrakech with NDVI in 3D."
"""

from __future__ import annotations

import argparse
import asyncio
import importlib.util
import json
from pathlib import Path
import sys
from typing import Any

from orbis_tools import (
    PROJECT_ROOT,
    analyze_location,
    dispatch_app_actions,
    geocode_query,
    get_app_state,
    make_basemap_action,
    make_fly_to_action,
    make_spectral_action,
    make_tab_action,
    make_view_mode_action,
    query_earth_science,
    query_spectral_indices,
)

# Make the cloned repository importable for inspection even before pip install.
CLONED_SDK_ROOT = PROJECT_ROOT / "antigravity-sdk-python"
if CLONED_SDK_ROOT.exists() and str(CLONED_SDK_ROOT) not in sys.path:
  sys.path.insert(0, str(CLONED_SDK_ROOT))

SYSTEM_INSTRUCTIONS = """
You are the Orbis Workspace & Geospatial Agent powered by the Google Antigravity SDK.
You have TWO superpowers:
1. Codebase access in the Orbis workspace (`workspaces=[PROJECT_ROOT]`): you can inspect,
   edit, and run sandboxed verification (`npm run lint`, unit tests) across the TypeScript/React app.
2. Live Orbis application tools (`orbis_*` and MCP server): you can read the active user's map
   coordinates, run NASA POWER / Open-Meteo / Sentinel-2 / Earth Science analyses, search spectral
   indices, and control the live Orbis browser map (fly_to, spectral overlays, basemaps, 2D/3D, tabs).

Always inspect relevant files or live state before making changes, verify paths safely inside the
repository, and report concise, factual results grounded in tool outputs.
""".strip()


def orbis_get_state(session_id: str = "default") -> str:
  """Read the active Orbis web session state (coordinates, basemap, spectral index, risk score)."""
  return json.dumps(get_app_state(session_id=session_id), indent=2)


def orbis_analyze_zone(
    latitude: float,
    longitude: float,
    place_name: str = "",
    spectral_index: str = "NDWI",
) -> str:
  """Run live climate, hydro-geological, and satellite analysis on the running Orbis backend."""
  return json.dumps(
      analyze_location(
          latitude=latitude,
          longitude=longitude,
          place_name=place_name or None,
          spectral_index=spectral_index,
      ),
      indent=2,
  )


def orbis_earth_science(latitude: float, longitude: float) -> str:
  """Query SoilGrids pedology, USGS seismicity, GBIF biodiversity, and Copernicus ESA scenes."""
  return json.dumps(query_earth_science(latitude, longitude), indent=2)


def orbis_search_indices(query: str = "", domain: str = "") -> str:
  """Search Orbis Sentinel-2 / Earth observation spectral indices catalog."""
  return json.dumps(query_spectral_indices(query=query, domain=domain), indent=2)


def orbis_geocode(query: str) -> str:
  """Resolve a place name or geological formation to WGS84 coordinates via Orbis."""
  return json.dumps(geocode_query(query), indent=2)


def orbis_drive_ui(
    session_id: str = "default",
    fly_to_lat: float | None = None,
    fly_to_lon: float | None = None,
    place_name: str = "",
    spectral_index: str = "",
    basemap: str = "",
    view_mode: str = "",
    open_tab: str = "",
) -> str:
  """Send validated live UI commands to the open Orbis browser tab."""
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
    raise ValueError("Specify at least one UI action parameter.")
  return json.dumps(dispatch_app_actions(actions, session_id=session_id), indent=2)


def check_antigravity_runtime() -> dict[str, Any]:
  """Checks whether the Antigravity SDK wheel + localharness binary are available."""
  localharness = (
      CLONED_SDK_ROOT / "google" / "antigravity" / "bin" / "localharness"
  )
  spec = importlib.util.find_spec("google.antigravity")
  wheel_installed = spec is not None and any(
      "site-packages" in str(loc) for loc in (spec.submodule_search_locations or [])
  )
  has_pydantic = importlib.util.find_spec("pydantic") is not None
  return {
      "cloned_sdk_present": CLONED_SDK_ROOT.exists(),
      "wheel_installed": wheel_installed,
      "localharness_present": localharness.exists(),
      "pydantic_available": has_pydantic,
      "ready_for_local_harness": has_pydantic and (localharness.exists() or wheel_installed),
  }


def build_agent_config(allow_shell: bool = False) -> Any:
  """Builds a LocalAgentConfig bound to the Orbis workspace and MCP server."""
  from google.antigravity import CapabilitiesConfig, LocalAgentConfig, types
  from google.antigravity.hooks import policy

  mcp_server = types.McpStdioServer(
      name="orbis_live",
      command=sys.executable,
      args=[str(Path(__file__).resolve().parent / "orbis_mcp_server.py"), "--transport=stdio"],
  )

  custom_tools = [
      orbis_get_state,
      orbis_analyze_zone,
      orbis_earth_science,
      orbis_search_indices,
      orbis_geocode,
      orbis_drive_ui,
  ]

  policies = (
      [policy.allow_all()]
      if allow_shell
      else [
          policy.deny_all(),
          policy.allow("view_file"),
          policy.allow("edit_file"),
          policy.allow("create_file"),
          policy.allow("list_directory"),
          policy.allow("search_directory"),
          policy.allow("find_file"),
          policy.allow(mcp_server),
          *[policy.allow(fn.__name__) for fn in custom_tools],
      ]
  )

  return LocalAgentConfig(
      workspaces=[str(PROJECT_ROOT)],
      system_instructions=SYSTEM_INSTRUCTIONS,
      capabilities=CapabilitiesConfig(
          run_command_config=types.RunCommandConfig(enable_sandbox=True),
      ),
      tools=custom_tools,
      mcp_servers=[mcp_server],
      policies=policies,
  )


async def run_agent(prompt: str | None, allow_shell: bool = False) -> None:
  from google.antigravity import Agent

  config = build_agent_config(allow_shell=allow_shell)
  async with Agent(config) as agent:
    if prompt:
      response = await agent.chat(prompt)
      print(await response.text())
      return

    print("Orbis Antigravity Agent ready. Type 'exit' to quit.")
    while True:
      try:
        user_input = input("\nyou> ").strip()
      except EOFError:
        break
      if not user_input or user_input.lower() in {"exit", "quit"}:
        break
      response = await agent.chat(user_input)
      print(f"\norbis-agent>\n{await response.text()}")


def main() -> int:
  parser = argparse.ArgumentParser(description="Run the Orbis Google Antigravity Agent.")
  parser.add_argument("--prompt", type=str, default=None, help="Single prompt to execute.")
  parser.add_argument(
      "--allow-shell",
      action="store_true",
      help="Enable sandboxed run_command inside the Orbis workspace.",
  )
  parser.add_argument(
      "--check",
      action="store_true",
      help="Print runtime readiness and exit without starting the agent harness.",
  )
  args = parser.parse_args()

  status = check_antigravity_runtime()
  if args.check:
    print(json.dumps(status, indent=2))
    return 0

  if not status["ready_for_local_harness"]:
    print(
        json.dumps(
            {
                "error": "google-antigravity runtime dependencies / localharness binary missing.",
                "status": status,
                "install": "pip install -r agents/requirements.txt",
            },
            indent=2,
        ),
        file=sys.stderr,
    )
    return 1

  asyncio.run(run_agent(args.prompt, allow_shell=args.allow_shell))
  return 0


if __name__ == "__main__":
  raise SystemExit(main())

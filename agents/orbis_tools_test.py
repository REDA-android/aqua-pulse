import json
from pathlib import Path
import tempfile
import unittest

import orbis_tools


class OrbisToolsTest(unittest.TestCase):
  def test_resolve_workspace_path_blocks_traversal(self) -> None:
    with tempfile.TemporaryDirectory() as tmp:
      root = Path(tmp)
      (root / "src").mkdir()
      inside = orbis_tools.resolve_workspace_path("src", root=root)
      self.assertEqual(inside, (root / "src").resolve())

      with self.assertRaises(ValueError):
        orbis_tools.resolve_workspace_path("../outside", root=root)

  def test_list_and_search_workspace_files(self) -> None:
    with tempfile.TemporaryDirectory() as tmp:
      root = Path(tmp)
      (root / "src").mkdir()
      (root / "node_modules").mkdir()
      (root / "src" / "app.ts").write_text("export const brand = 'Orbis';\n", encoding="utf-8")
      (root / "node_modules" / "ignored.ts").write_text("Orbis ignored\n", encoding="utf-8")

      files = orbis_tools.list_workspace_files(root=root)
      self.assertEqual(files, ["src/app.ts"])

      matches = orbis_tools.search_codebase("orbis", root=root)
      self.assertEqual(len(matches), 1)
      self.assertEqual(matches[0]["file"], "src/app.ts")
      self.assertEqual(matches[0]["line"], 1)

      excerpt = orbis_tools.read_project_file("src/app.ts", start_line=1, end_line=10, root=root)
      self.assertIn("1: export const brand = 'Orbis';", excerpt)

  def test_action_builders_validate_bounds_and_enums(self) -> None:
    fly = orbis_tools.make_fly_to_action(31.63, -7.99, "Marrakech", analyze=True)
    self.assertEqual(fly["type"], "fly_to")
    self.assertEqual(fly["placeName"], "Marrakech")

    with self.assertRaises(ValueError):
      orbis_tools.make_fly_to_action(120.0, 0.0)

    spectral = orbis_tools.make_spectral_action("ndvi", scope="zone")
    self.assertEqual(spectral, {"type": "apply_spectral_index", "index": "NDVI", "scope": "zone"})

    basemap = orbis_tools.make_basemap_action("apple4k")
    self.assertEqual(basemap, {"type": "set_basemap", "basemap": "apple4k"})

    with self.assertRaises(ValueError):
      orbis_tools.make_basemap_action("invalid_map")

    self.assertEqual(
        orbis_tools.make_view_mode_action("3d"),
        {"type": "set_view_mode", "viewMode": "3d"},
    )
    self.assertEqual(
        orbis_tools.make_tab_action("satellite"),
        {"type": "open_tab", "tab": "satellite"},
    )

  def test_build_api_url_normalizes_paths(self) -> None:
    self.assertEqual(
        orbis_tools.build_api_url("api/agent/state", base_url="http://localhost:3000/"),
        "http://localhost:3000/api/agent/state",
    )
    self.assertEqual(
        orbis_tools.build_api_url("/api/agent/manifest", base_url="https://orbis.vercel.app"),
        "https://orbis.vercel.app/api/agent/manifest",
    )


if __name__ == "__main__":
  unittest.main()

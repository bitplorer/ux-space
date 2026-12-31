"""A graph that is applied before the Peer's script is there is the one it starts with."""

from __future__ import annotations

import json
import subprocess
import unittest
from importlib.resources import files
from pathlib import Path

from ux_space import apply, space
from ux_space.peers.canvas import adapter_path

HARNESS = Path(__file__).resolve().parent / "js" / "late_peer_harness.js"
BRIDGE = files("ux_channel") / "static" / "ux-bridge.js"


class LatePeerTests(unittest.TestCase):
    def test_a_late_peer_starts_with_the_applied_graph(self) -> None:
        page = space("stage").host("stage-3d").node("hero", color="#111111")
        applied = space("stage").host("stage-3d").node("hero", color="#222222")
        out = subprocess.run(
            ["node", str(HARNESS), str(BRIDGE), adapter_path(), json.dumps({"plan": page.plan()}), json.dumps(apply(applied))],
            capture_output=True,
            text=True,
            timeout=30,
            check=True,
        )
        painted = json.loads(out.stdout)
        self.assertIn("#222222", painted)
        self.assertNotIn("#111111", painted)


if __name__ == "__main__":
    unittest.main()

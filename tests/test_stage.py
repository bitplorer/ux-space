"""Graph.stage, turn= and light intensity=: the Plan, and the three.js Peer that runs it.

The Peer is executed under node with a THREE stand-in (no WebGL).
"""

from __future__ import annotations

import json
import subprocess
import unittest
from pathlib import Path

from ux_space import Graph, PlanError, space
from ux_space.peers.threejs import adapter_path

HARNESS = Path(__file__).resolve().parent / "js" / "threejs_stage_harness.js"
ADAPTER = Path(adapter_path())


def _model(**kwargs: object) -> Graph:
    return space("s").host("h").gltf("arch", src="/arch.glb", **kwargs)


def _run(graph: Graph, *steps: dict, **page: object) -> list[dict]:
    out = subprocess.run(
        ["node", str(HARNESS), str(ADAPTER), json.dumps({"plan": graph.plan(), "steps": steps, **page})],
        capture_output=True,
        text=True,
        timeout=30,
        check=True,
    )
    return json.loads(out.stdout)


class StagePlanTests(unittest.TestCase):
    def test_stage_is_a_field_of_the_graph(self) -> None:
        graph = _model().stage(background="transparent", shadows=True, reflections=True, ease=600).plan()["graph"]
        self.assertEqual(
            graph["stage"], {"background": "transparent", "shadows": True, "reflections": True, "ease": 600.0}
        )

    def test_a_plan_without_the_new_fields_does_not_change(self) -> None:
        graph = _model().light("l").plan()["graph"]
        self.assertNotIn("stage", graph)
        self.assertEqual(set(graph["nodes"][0]), {"kind", "id", "src"})
        self.assertEqual(set(graph["nodes"][1]), {"kind", "id", "light"})

    def test_wrong_values_fail_closed(self) -> None:
        for build in (
            lambda: _model().stage(background=" "),
            lambda: _model().stage(shadows="yes"),
            lambda: _model().stage(reflections=1),
            lambda: _model().stage(ease=-1),
            lambda: _model(turn=0.3),
            lambda: _model(turn={"limit": 0.1}),
            lambda: _model(turn={"speed": 0.3, "limit": 0}),
            lambda: _model().light("l", intensity=-1),
        ):
            with self.assertRaises(PlanError):
                build().plan()


class StagePeerTests(unittest.TestCase):
    def test_background(self) -> None:
        self.assertEqual(_run(_model())[0]["background"], "#0b1020")
        self.assertEqual(_run(_model().stage(background="#FAF7F2"))[0]["background"], "#FAF7F2")
        self.assertIsNone(_run(_model().stage(background="transparent"))[0]["background"])

    def test_light_intensity(self) -> None:
        graph = _model().light("a", intensity=2).light("d", light="directional")
        self.assertEqual(_run(graph)[0]["lights"], [2, 1])

    def test_turn_goes_round_or_back_and_forth(self) -> None:
        self.assertGreater(_run(_model(turn={"speed": 1}), {"frames": 60})[1]["model"]["turn"], 5)
        swaying = _run(_model(turn={"speed": 1, "limit": 0.1}), *[{"frames": 1}] * 20)
        turns = [s["model"]["turn"] for s in swaying]
        self.assertLessEqual(max(map(abs, turns)), 0.1)
        self.assertLess(min(turns), 0)
        self.assertGreater(max(turns), 0)

    def test_ease_glides_to_a_new_position(self) -> None:
        up, down = _model(position=(0, 2, 0)).stage(ease=1000), _model(position=(0, 0, 0)).stage(ease=1000)
        _, moved, middle, end = _run(up, {"update": down.plan()}, {"frames": 6}, {"frames": 8})
        self.assertEqual(moved["model"]["position"][1], 2)
        self.assertTrue(0.2 < middle["model"]["position"][1] < 1.8)
        self.assertEqual(end["model"]["position"], [0, 0, 0])

    def test_the_same_plan_again_does_not_restart_a_glide(self) -> None:
        up, down = _model(position=(0, 2, 0)).stage(ease=1000), _model(position=(0, 0, 0)).stage(ease=1000)
        steps = [{"update": down.plan()}, {"frames": 6}, {"update": down.plan()}, {"frames": 6}]
        self.assertEqual(_run(up, *steps)[-1]["model"]["position"][1], 0)

    def test_ease_glides_the_camera(self) -> None:
        near, far = _model().camera("eye", zoom=4).stage(ease=1000), _model().camera("eye", zoom=8).stage(ease=1000)
        first, _, middle, end = _run(near, {"update": far.plan()}, {"frames": 6}, {"frames": 8})
        self.assertAlmostEqual(first["camera"][2], 4)
        self.assertTrue(4 < middle["camera"][2] < 8)
        self.assertAlmostEqual(end["camera"][2], 8)

    def test_without_ease_a_move_is_at_once(self) -> None:
        moved = _run(_model(position=(0, 2, 0)), {"update": _model(position=(0, 0, 0)).plan()})[1]
        self.assertEqual(moved["model"]["position"][1], 0)

    def test_reduced_motion_neither_turns_nor_glides(self) -> None:
        up = _model(position=(0, 2, 0), turn={"speed": 1}).stage(ease=1000)
        down = _model(position=(0, 0, 0), turn={"speed": 1}).stage(ease=1000)
        moved, later = _run(up, {"update": down.plan()}, {"frames": 5}, reduced=True)[1:]
        self.assertEqual(moved["model"]["position"][1], 0)
        self.assertEqual(later["model"]["turn"], 0)
        self.assertEqual(later["waiting"], 0)

    def test_nothing_is_drawn_when_nothing_moves(self) -> None:
        still, later = _run(_model(), {"frames": 2}, {"frames": 10})[1:]
        self.assertGreater(still["renders"], 0)
        self.assertEqual(later["renders"], still["renders"])

    def test_nothing_is_drawn_off_screen(self) -> None:
        graph = _model(turn={"speed": 1})
        hidden, later, back = _run(graph, {"visible": False}, {"frames": 10}, {"visible": True}, {"frames": 3})[1:4]
        self.assertLessEqual(later["renders"] - hidden["renders"], 1)
        self.assertEqual(later["waiting"], 0)
        self.assertEqual(back["waiting"], 1)

    def test_the_host_says_ready_or_error(self) -> None:
        self.assertEqual(_run(_model(), {"frames": 1})[1]["state"], "ready")
        self.assertEqual(_run(_model(), {"frames": 1}, broken=True)[1]["state"], "error")
        self.assertEqual(_run(_model(), noThree=True)[0]["state"], "error")


class SelfHostedTests(unittest.TestCase):
    def test_nothing_comes_from_another_site_or_a_blob(self) -> None:
        js = ADAPTER.read_text(encoding="utf-8")
        for text in ("https://", "createObjectURL", "blob:"):
            self.assertNotIn(text, js.replace('"https://"', ""))

    def test_three_is_in_the_package(self) -> None:
        vendor = ADAPTER.parent / "vendor"
        for name in ("three.module.min.js", "GLTFLoader.js", "BufferGeometryUtils.js", "LICENSE"):
            self.assertTrue((vendor / name).is_file(), name)
        for name in ("GLTFLoader.js", "BufferGeometryUtils.js"):
            self.assertNotIn("from 'three'", (vendor / name).read_text(encoding="utf-8"))
        root = Path(__file__).resolve().parents[1]
        self.assertIn("peers/threejs/vendor/*", (root / "pyproject.toml").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()

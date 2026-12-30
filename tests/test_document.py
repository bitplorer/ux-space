"""The way into a ux-dom / ux-compose page: script tag, served files, host attributes."""

from __future__ import annotations

import importlib.util
import json
import re
import unittest
from pathlib import Path

from ux_space import host_attrs, host_html, space
from ux_space.peers.threejs import adapter_path


class HostTests(unittest.TestCase):
    def test_attributes_hold_the_plan(self) -> None:
        graph = space("stage").host("stage-3d").node("a", shape="box")
        attrs = host_attrs(graph)
        self.assertEqual(attrs["data-channel-bridge-id"], "stage-3d")
        self.assertEqual(attrs["data-channel-bridge-package"], "ux-space")
        self.assertEqual(json.loads(attrs["data-channel-bridge-props"]), {"plan": graph.plan()})

    def test_a_host_is_required(self) -> None:
        with self.assertRaises(ValueError):
            host_attrs(space("stage").node("a", shape="box"))
        self.assertEqual(host_attrs(space("stage").node("a", shape="box"), host="x")["data-channel-bridge-id"], "x")

    def test_html_still_says_the_same(self) -> None:
        self.assertEqual(
            host_html("a", class_name="c"),
            '<div data-channel-bridge-id="a" data-channel-bridge-package="ux-space" class="c"></div>',
        )

    def test_a_paint_keeps_the_canvas(self) -> None:
        # ux-bridge ends and mounts anew every widget whose adapter does not say this.
        self.assertRegex(Path(adapter_path()).read_text(encoding="utf-8"), r"register\(\"ux-space\", \{\s+fills: true,")


@unittest.skipUnless(importlib.util.find_spec("ux_dom"), "needs ux-dom")
class SpaceTests(unittest.TestCase):
    def test_every_file_that_a_script_imports_is_served_beside_it(self) -> None:
        from ux_space.document import Space

        served = {f.url: f.read_bytes().decode("utf-8") for f in Space().served_files()}
        base = "/ux-pkg/ux-space/static/"
        self.assertIn(base + "ux-space.js", served)
        for name in re.findall(r'VENDOR \+ "([^"]+)"', served[base + "ux-space.js"]):
            self.assertIn(base + "vendor/" + name, served)
        for url, text in served.items():
            if "/vendor/" in url:
                for name in re.findall(r"from '\./([^']+)'", text):
                    self.assertIn(base + "vendor/" + name, served)

    def test_one_script_tag(self) -> None:
        from ux_space.document import Space

        (tag,) = Space().document_head()
        self.assertIn('src="/ux-pkg/ux-space/static/ux-space.js"', str(tag))
        self.assertIn("defer", str(tag))


if __name__ == "__main__":
    unittest.main()

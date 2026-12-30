"""Space — the day-1 Peer in a ux-dom ``Document``, and so in a ux-compose app.

    document.use(XElement(), Csp.auto(), Channel.optional(bridge=True), Space())

After the Channel plugin: the adapter registers itself on ``ux-bridge.js``.
Needs ux-dom. Does not import ``ux_channel``.
"""

from __future__ import annotations

from typing import Any

_FILES = (
    "ux-space.js",
    "vendor/three.module.min.js",
    "vendor/GLTFLoader.js",
    "vendor/BufferGeometryUtils.js",
)


class Space:
    plugin_kind = "contribution"
    name = "ux_space"
    URL = "/ux-pkg/ux-space/static/"

    def served_files(self) -> tuple[Any, ...]:
        from ux_dom.plugins.safe_static import SafeStaticFile

        return tuple(
            SafeStaticFile.from_package("ux_space.peers.threejs", file, url=self.URL + file, plugin=self.name)
            for file in _FILES
        )

    def document_head(self) -> tuple[Any, ...]:
        from ux_dom.dom import script

        return (script(src=self.URL + _FILES[0], defer=True),)

    def document_body(self) -> tuple[Any, ...]:
        return ()

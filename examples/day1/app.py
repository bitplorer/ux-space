"""Day-1 Channel(...) demo. Isolation: Channel only through ux_space.wire.

    pip install "ux-space[channel] @ git+https://github.com/bitplorer/ux-space.git" fastapi uvicorn
    PYTHONPATH=. uvicorn examples.day1.app:app --host 127.0.0.1 --port 8080

Cap mint stays Channel (`ch.control`). This Soft applies the graph.
Peer package name is ``ux-space``, wrapping three.js — not the demo name ``three``.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from ux_space import PACKAGE, host_html, space
from ux_space.peers.threejs import adapter_path
from ux_space.wire import ACTIONS, boot, register_actions, register_manifest

STATIC = Path(adapter_path()).resolve().parent

app = FastAPI(title="ux-space day-1")
app.mount("/ux-space", StaticFiles(directory=str(STATIC)), name="ux-space")

ch = boot(
    app,
    secret="dev-secret-key-32chars-minimum!!!!",
)

try:
    register_manifest(
        PACKAGE,
        description="ux-space day-1 Peer (three.js adapter)",
        hub=getattr(ch, "hub", None),
    )
except ImportError:
    pass


# space.apply re-applies this server-authored graph. Channel verifies the
# button's Cap for exactly that action before the handler runs.
register_actions(
    ch,
    space("stage").host("stage-3d").node("hero", shape="box", color="#10b981"),
    host="stage-3d",
)


@app.get("/", response_class=HTMLResponse)
def index():
    graph = space("stage").host("stage-3d").node("hero", shape="box", color="#6366f1")
    host = host_html("stage-3d", plan=graph.plan(), class_name="viewport")
    control = ""
    if hasattr(ch, "control"):
        try:
            attrs = ch.control(ACTIONS["apply"])
            as_dict = getattr(attrs, "as_dict", None)
            if callable(as_dict):
                pairs = " ".join(f'{k}="{v}"' for k, v in as_dict().items())
                control = f"<button type='button' {pairs}>Apply</button>"
        except Exception:
            control = "<p>Channel.control unavailable — Plan still authored in Python.</p>"
    return f"""<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8"/>
  <title>ux-space day-1</title>
  <style>
    body {{ margin: 0; font-family: system-ui, sans-serif; background: #070b16; color: #e2e8f0; }}
    main {{ max-width: 48rem; margin: 2rem auto; padding: 0 1rem; }}
    .viewport {{ height: 22rem; border-radius: 12px; background: #020617; }}
  </style>
</head><body>
<main>
  <h1>ux-space day-1</h1>
  <p>Graph → space.apply → <code>bridge.update</code> → Peer <code>ux-space</code>.</p>
  {host}
  {control}
</main>
<script src="/ux-channel/static/ux-channel.js"></script>
<script src="/ux-channel/static/ux-bridge.js"></script>
<script src="/ux-space/ux-space.js"></script>
</body></html>"""

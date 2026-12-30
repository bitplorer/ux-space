# peers/threejs

Thin Channel bridge adapter. three.js is in `vendor/`: nothing comes from another site.

- **Register:** `uxBridge.register("ux-space", { mount, update, call })`
- **Not:** `uxBridge.register("three", …)` (Channel demo package name)
- **Loads:** `three@0.160.0` from `vendor/` beside this script when `THREE` is absent, so serve the folder
  with its `vendor/`. A page with `script-src 'self'` runs it. A model with pictures inside also needs
  `blob:` in `connect-src` and `img-src`.
- **Says:** `data-space-state` on the host: `loading`, `ready` or `error`
- **Draws:** only when something changes, and never off screen
- **Applies:** Plan IR `graph.nodes` via a thin geometry map
  (Soft 2 leftover: `box` / `sphere` / `plane` / `cylinder` — not the catalog)
  and optional Soft 3 camera/light kinds (`perspective` / `ambient` /
  `directional`) when present. Soft 4 leftover: mesh `rotation` /
  `scale` and `material.type=basic` (color + opacity → MeshBasicMaterial)
  when present. Soft 6 leftover: optional mesh `pickable`. Pointer
  over the canvas raycasts and reports `{node_id, point?}`. Soft 7
  leftover: camera `orbit` / `pan` / `zoom` as a thin spherical pose
  (not OrbitControls). Soft 8 leftover: `material.type` `{basic,
  standard}` — `standard` → MeshStandardMaterial (`metalness` /
  `roughness`). Soft 9 leftover: texture / gltf nodes. TextureLoader
  + r160 JSM GLTFLoader stay inside this adapter (not a public API dump).
  Soft 11: `graph.stage`, `turn` and light `intensity`.
  `material.map` is a texture node id. Load rides Cap-gated `apply`.
  Soft 10 leftover: thin additive `cone` / `torus` (`ConeGeometry` /
  `TorusGeometry`). Soft 2 names KEEP. Not the catalog.
  Mesh nodes still apply without those fields.

`mount` reads optional `props.plan`. `call(..., "apply", [plan])` is the
Cap-gated verb the Python side emits. `update` forwards `props.plan`.

Day-1 default. Soft 5 leftover: [`../canvas/`](../canvas/) proves the
swap under the same `ux-space` register. Core Graph API does not change.

Swap: see [`../README.md`](../README.md).

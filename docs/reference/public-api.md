# Public API

**Diátaxis:** reference. Source: `ux_space/__init__.py` →
`ux_space.core` only. `wire/` is off this `__all__`.

Library version: `0.1.0a2` (`API_VERSION` / `__version__` /
`PEER_VERSION`). Plan IR major: `IR_VERSION` `"1"`.

## `ux_space.__all__`

| Export | Role |
|--------|------|
| `space`, `Graph` | One scene graph |
| `apply` | Cap-gated verb → `bridge.update` with the plan as props; it also reaches a host whose Peer script is not there yet |
| `pick` | Cap-gated verb → `bridge.call` method `pick` |
| `orbit`, `pan`, `zoom` | Cap-gated verbs → methods `orbit` / `pan` / `zoom` |
| `mount`, `update` | Channel-compatible bridge op builders (not verbs) |
| `to_result`, `host_html` | Result dict / SSR host attributes |
| `validate_plan`, `dumps`, `loads` | Plan IR |
| `PACKAGE`, `PEER`, `CONTRACT` | Wire package name + Peer contract |
| `PlanError` | Fail closed |
| `API_VERSION`, `IR_VERSION`, `PEER_VERSION`, `__version__` | Versions |
| `OP_MOUNT`, `OP_UPDATE`, `OP_CALL`, `OP_APPLY` | Bridge op type strings |
| `PICK_METHOD`, `ORBIT_METHOD`, `PAN_METHOD`, `ZOOM_METHOD` | `bridge.call` methods |

Banned public names (`tests/test_isolation.py`): `scene`, `Scene`,
`ux_scene`, `Channel`, `CapService`, `CapMachine`, `mint`.

## `space` / `Graph`

`space(gid=None) -> Graph`. Default id is `space-` + hex
(`tests/test_graph.py`). Empty graph `.plan()` raises `ValueError`.

Frozen builders (`ux_space/core/_graph.py`):

| Method | Soft | Notes |
|--------|------|-------|
| `host(host_id)` | 1 | Non-empty string |
| `stage(*, background=, shadows=, reflections=, ease=)` | 11 | The whole graph. See [plan-ir.md](plan-ir.md) |
| `node(id, *, shape="box", color=, position=, rotation=, scale=, material=, pickable=, turn=)` | 1–4, 6, 10, 11 | Mesh. `shape` Soft 2 + Soft 10. No `kind=` |
| `camera(id, *, camera="perspective", position=, rotation=, orbit=, pan=, zoom=)` | 3, 4, 7 | Not `.node(..., kind=)` |
| `light(id, *, light="ambient", color=, intensity=, position=)` | 3, 11 | |
| `gltf(id, *, src=, position=, rotation=, scale=, turn=)` | 9, 11 | `src` required at validate |
| `texture(id, *, src=)` | 9 | `src` required at validate |
| `plan()` | 1 | Validates IR v1 |
| `apply(*, host=)` | 1 | Result dict via `to_result(apply(...))` |

There is no `Graph.scene`, `Graph.load`, `Graph.cone`, `Graph.torus`,
`Graph.pick`, `Graph.orbit`.

## Verbs

Verbs are plan builders: no Cap, no authorization. `apply` emits one
`bridge.update`, the others one `bridge.call`. Clients reach them only as the Channel actions
`register_actions` adds (see the Isolation door below).

| Function | Args | `method` | Payload |
|----------|------|----------|---------|
| `apply(graph, *, host=, package=PACKAGE)` | Graph or plan mapping | none | props `{plan}` |
| `pick(hit, *, host=, package=PACKAGE)` | `hit` mapping | `pick` | `[{node_id, point?}]` |
| `orbit(orbit, *, host=, package=PACKAGE)` | `{azimuth? and/or polar?}` | `orbit` | same |
| `pan(pan, *, host=, package=PACKAGE)` | `{x? and/or y?}` | `pan` | same |
| `zoom(zoom, *, host=, package=PACKAGE)` | `{distance}` positive | `zoom` | same |

`apply` host comes from `host=` or `plan.graph.host`.
`pick` / `orbit` / `pan` / `zoom` require `host=`.

`mount(host, *, props=, package=)` → `bridge.mount`.
`update(host, props, *, replace=)` → `bridge.update`.
These are builders, not Cap-gated verbs.

`to_result(ops, *, ok=True, action=)` → `{"ok", "ops"}` and optional
`meta.action` (not `meta.cap`).

`host_attrs(graph, *, host=)` gives the same attributes, with the plan in them, for a
ux-dom tag: `div(**host_attrs(graph))`. When a repaint brings another graph, the canvas
stays and the Peer goes to the new graph.

`host_html(host, *, plan=, class_name=, tag="div", inner=)` emits
`data-channel-bridge-id` / `data-channel-bridge-package="ux-space"`.
Package is never `"three"`.

## Isolation door (off `__all__`)

```python
from ux_space.wire import boot, apply, space, mount_channel, as_channel_result
```

`ux_space.wire.__all__` also re-exports `pick`, `orbit`, `pan`, `zoom`,
`host_html`, `to_result`, `PACKAGE`, `register_manifest`.

`register_actions(ch, graph, *, host)` registers the Channel actions in
`ACTIONS`: `space.apply` (emits `graph`), `space.pick`, `space.orbit`,
`space.pan`, `space.zoom` (payload from the Intent args). Channel verifies
each Intent's Cap for exactly that action name. It raises `ValueError` on a
registry with `require_cap=False`.
Cap Host KEEP on Channel (`Channel(...)` / `mount_channel`).
See [ux_space/wire/README.md](../../ux_space/wire/README.md).

## Page door (off `__all__`)

```python
from ux_space.document import Space

document.use(XElement(), Csp.auto(), Channel.optional(bridge=True), Space())
```

`Space()` is a ux-dom `Document` plugin: the script tag of the three.js Peer, and its files
at `/ux-pkg/ux-space/static/`. Needs ux-dom.

## Peer contract

`PACKAGE == "ux-space"`. `PEER["day1"] == "threejs"`.
`PEER["identity"] == "adapter"`.
Methods: `apply`, `update`, `destroy`, `pick`, `orbit`, `pan`, `zoom`.
Adapters: `ux_space/peers/threejs/ux-space.js` (day-1),
`ux_space/peers/canvas/ux-space.js` (Soft 5 swap proof).

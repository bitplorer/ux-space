"""Plan IR v1 — one space graph as additive JSON.

Receivers MUST ignore unknown fields.
A new ``v`` is the only legal breaking change.
Keys are never reused.
"""

from __future__ import annotations

from typing import Any, Mapping

from ux_space.core._version import IR_VERSION

KIND_PLAN = "plan"
KIND_GRAPH = "graph"
KIND_NODE = "node"
KIND_CAMERA = "camera"
KIND_LIGHT = "light"
KIND_GLTF = "gltf"
KIND_TEXTURE = "texture"

KINDS = frozenset({KIND_PLAN, KIND_GRAPH, KIND_NODE})
# Soft 2 leftover: locked set. Soft 10 leftover: thin additive cone/torus.
# HOLD the full three.js catalog.
SHAPES = frozenset({"box", "sphere", "plane", "cylinder", "cone", "torus"})
# Soft 3 leftover: locked node kinds. Soft 9 leftover: gltf / texture.
NODE_KINDS = frozenset({KIND_NODE, KIND_CAMERA, KIND_LIGHT, KIND_GLTF, KIND_TEXTURE})
CAMERAS = frozenset({"perspective"})
LIGHTS = frozenset({"ambient", "directional"})
# Soft 8 leftover: locked thin set beyond Soft 4 basic. HOLD phong/physical catalog.
MATERIALS = frozenset({"basic", "standard"})
# Soft 9 leftover: locked thin loader set. HOLD fbx/obj/usdz catalog.
LOADERS = frozenset({KIND_GLTF, KIND_TEXTURE})


class PlanError(ValueError):
    """Invalid plan IR."""


def _req_str(obj: Mapping[str, Any], key: str, ctx: str) -> str:
    val = obj.get(key)
    if not isinstance(val, str) or not val.strip():
        raise PlanError(f"{ctx}: {key} must be a non-empty string")
    return val


def _is_allowed_src(src: str) -> bool:
    """http(s), root-relative, or schemeless relative. Reject other schemes."""
    s = src.strip()
    if s.startswith(("http://", "https://", "/")):
        return True
    if "://" in s:
        return False
    head, sep, _rest = s.partition(":")
    if sep and head.isalpha():
        return False
    return True


def _req_src(obj: Mapping[str, Any], ctx: str) -> str:
    src = _req_str(obj, "src", ctx)
    if not _is_allowed_src(src):
        raise PlanError(f"{ctx}: src must be a relative path or http(s) URL")
    return src


def _opt_bool(obj: Mapping[str, Any], key: str, ctx: str) -> bool | None:
    if key not in obj:
        return None
    val = obj[key]
    if not isinstance(val, bool):
        raise PlanError(f"{ctx}: {key} must be a boolean")
    return val


def _opt_str(obj: Mapping[str, Any], key: str, ctx: str) -> str | None:
    val = obj.get(key)
    if val is None:
        return None
    if not isinstance(val, str) or not val.strip():
        raise PlanError(f"{ctx}: {key} must be a non-empty string when present")
    return val


def _opt_vec3(node: Mapping[str, Any], key: str, ctx: str) -> list[float] | None:
    if key not in node:
        return None
    val = node[key]
    if (
        not isinstance(val, (list, tuple))
        or len(val) != 3
        or any(isinstance(n, bool) or not isinstance(n, (int, float)) for n in val)
    ):
        raise PlanError(f"{ctx}: {key} must be [x, y, z] numbers")
    return [float(val[0]), float(val[1]), float(val[2])]


def _opt_position(node: Mapping[str, Any], ctx: str) -> list[float] | None:
    return _opt_vec3(node, "position", ctx)


def _opt_rotation(node: Mapping[str, Any], ctx: str) -> list[float] | None:
    return _opt_vec3(node, "rotation", ctx)


def _opt_scale(node: Mapping[str, Any], ctx: str) -> float | list[float] | None:
    if "scale" not in node:
        return None
    val = node["scale"]
    if isinstance(val, bool):
        raise PlanError(f"{ctx}: scale must be a number or [x, y, z] numbers")
    if isinstance(val, (int, float)):
        return float(val)
    if (
        not isinstance(val, (list, tuple))
        or len(val) != 3
        or any(isinstance(n, bool) or not isinstance(n, (int, float)) for n in val)
    ):
        raise PlanError(f"{ctx}: scale must be a number or [x, y, z] numbers")
    return [float(val[0]), float(val[1]), float(val[2])]


def _opt_unit01(obj: Mapping[str, Any], key: str, ctx: str) -> float | None:
    if key not in obj:
        return None
    val = obj[key]
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise PlanError(f"{ctx}: {key} must be a number 0..1")
    if not 0.0 <= float(val) <= 1.0:
        raise PlanError(f"{ctx}: {key} must be a number 0..1")
    return float(val)


def _opt_material(node: Mapping[str, Any], ctx: str) -> dict[str, Any] | None:
    if "material" not in node:
        return None
    mat = node["material"]
    if not isinstance(mat, Mapping):
        raise PlanError(f"{ctx}: material must be an object")
    mtype = mat.get("type", "basic")
    if not isinstance(mtype, str) or mtype not in MATERIALS:
        raise PlanError(f"{ctx}: material.type must be one of {sorted(MATERIALS)}")
    out: dict[str, Any] = {"type": mtype}
    color = _opt_str(mat, "color", f"{ctx}.material")
    if color is not None:
        out["color"] = color
    # Soft 9 leftover: material.map is a texture node id, not a URL dump.
    tex_map = _opt_str(mat, "map", f"{ctx}.material")
    if tex_map is not None:
        out["map"] = tex_map
    # Soft 4 leftover: opacity. Soft 8 leftover: metalness/roughness for standard.
    for key in ("opacity", "metalness", "roughness"):
        unit = _opt_unit01(mat, key, f"{ctx}.material")
        if unit is not None:
            out[key] = unit
    for key, val in mat.items():
        if key not in out:
            out[key] = val
    return out


def _keep_unknown(node: Mapping[str, Any], out: dict[str, Any]) -> dict[str, Any]:
    # Additive: unknown fields are kept so receivers can ignore them.
    for key, val in node.items():
        if key not in out:
            out[key] = val
    return out


def _opt_turn(node: Mapping[str, Any], ctx: str) -> dict[str, Any] | None:
    if "turn" not in node:
        return None
    val = node["turn"]
    if not isinstance(val, Mapping):
        raise PlanError(f"{ctx}: turn must be an object")
    speed = _opt_num(val, "speed", f"{ctx}.turn")
    if speed is None:
        raise PlanError(f"{ctx}.turn: speed is required")
    out: dict[str, Any] = {"speed": speed}
    limit = _opt_num(val, "limit", f"{ctx}.turn")
    if limit is not None:
        if limit <= 0:
            raise PlanError(f"{ctx}.turn: limit must be a positive number")
        out["limit"] = limit
    return _keep_unknown(val, out)


def _validate_mesh_node(node: Mapping[str, Any], nid: str, ctx: str) -> dict[str, Any]:
    shape = node.get("shape", "box")
    if not isinstance(shape, str) or shape not in SHAPES:
        raise PlanError(f"{ctx}: shape must be one of {sorted(SHAPES)}")
    out: dict[str, Any] = {"kind": KIND_NODE, "id": nid, "shape": shape}
    color = _opt_str(node, "color", ctx)
    if color is not None:
        out["color"] = color
    pos = _opt_position(node, ctx)
    if pos is not None:
        out["position"] = pos
    rot = _opt_rotation(node, ctx)
    if rot is not None:
        out["rotation"] = rot
    scale = _opt_scale(node, ctx)
    if scale is not None:
        out["scale"] = scale
    material = _opt_material(node, ctx)
    if material is not None:
        out["material"] = material
    pickable = _opt_bool(node, "pickable", ctx)
    if pickable is not None:
        out["pickable"] = pickable
    turn = _opt_turn(node, ctx)
    if turn is not None:
        out["turn"] = turn
    return _keep_unknown(node, out)


def _opt_num(obj: Mapping[str, Any], key: str, ctx: str) -> float | None:
    if key not in obj:
        return None
    val = obj[key]
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise PlanError(f"{ctx}: {key} must be a number")
    return float(val)


def _opt_orbit(node: Mapping[str, Any], ctx: str) -> dict[str, Any] | None:
    if "orbit" not in node:
        return None
    val = node["orbit"]
    if not isinstance(val, Mapping):
        raise PlanError(f"{ctx}: orbit must be an object")
    out: dict[str, Any] = {}
    azimuth = _opt_num(val, "azimuth", f"{ctx}.orbit")
    if azimuth is not None:
        out["azimuth"] = azimuth
    polar = _opt_num(val, "polar", f"{ctx}.orbit")
    if polar is not None:
        out["polar"] = polar
    for key, item in val.items():
        if key not in out:
            out[key] = item
    return out


def _opt_pan(node: Mapping[str, Any], ctx: str) -> dict[str, Any] | None:
    if "pan" not in node:
        return None
    val = node["pan"]
    if not isinstance(val, Mapping):
        raise PlanError(f"{ctx}: pan must be an object")
    out: dict[str, Any] = {}
    x = _opt_num(val, "x", f"{ctx}.pan")
    if x is not None:
        out["x"] = x
    y = _opt_num(val, "y", f"{ctx}.pan")
    if y is not None:
        out["y"] = y
    for key, item in val.items():
        if key not in out:
            out[key] = item
    return out


def _opt_from_zero(obj: Mapping[str, Any], key: str, ctx: str) -> float | None:
    val = _opt_num(obj, key, ctx)
    if val is not None and val < 0:
        raise PlanError(f"{ctx}: {key} must be 0 or more")
    return val


def _opt_zoom(node: Mapping[str, Any], ctx: str) -> float | None:
    if "zoom" not in node:
        return None
    val = node["zoom"]
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise PlanError(f"{ctx}: zoom must be a number")
    zoom = float(val)
    if zoom <= 0:
        raise PlanError(f"{ctx}: zoom must be a positive number")
    return zoom


def _validate_camera_node(node: Mapping[str, Any], nid: str, ctx: str) -> dict[str, Any]:
    camera = node.get("camera", "perspective")
    if not isinstance(camera, str) or camera not in CAMERAS:
        raise PlanError(f"{ctx}: camera must be one of {sorted(CAMERAS)}")
    out: dict[str, Any] = {"kind": KIND_CAMERA, "id": nid, "camera": camera}
    pos = _opt_position(node, ctx)
    if pos is not None:
        out["position"] = pos
    rot = _opt_rotation(node, ctx)
    if rot is not None:
        out["rotation"] = rot
    orbit = _opt_orbit(node, ctx)
    if orbit is not None:
        out["orbit"] = orbit
    pan = _opt_pan(node, ctx)
    if pan is not None:
        out["pan"] = pan
    zoom = _opt_zoom(node, ctx)
    if zoom is not None:
        out["zoom"] = zoom
    return _keep_unknown(node, out)


def _validate_gltf_node(node: Mapping[str, Any], nid: str, ctx: str) -> dict[str, Any]:
    src = _req_src(node, ctx)
    out: dict[str, Any] = {"kind": KIND_GLTF, "id": nid, "src": src}
    pos = _opt_position(node, ctx)
    if pos is not None:
        out["position"] = pos
    rot = _opt_rotation(node, ctx)
    if rot is not None:
        out["rotation"] = rot
    scale = _opt_scale(node, ctx)
    if scale is not None:
        out["scale"] = scale
    turn = _opt_turn(node, ctx)
    if turn is not None:
        out["turn"] = turn
    return _keep_unknown(node, out)


def _validate_texture_node(node: Mapping[str, Any], nid: str, ctx: str) -> dict[str, Any]:
    src = _req_src(node, ctx)
    out: dict[str, Any] = {"kind": KIND_TEXTURE, "id": nid, "src": src}
    return _keep_unknown(node, out)


def _validate_light_node(node: Mapping[str, Any], nid: str, ctx: str) -> dict[str, Any]:
    light = node.get("light", "ambient")
    if not isinstance(light, str) or light not in LIGHTS:
        raise PlanError(f"{ctx}: light must be one of {sorted(LIGHTS)}")
    out: dict[str, Any] = {"kind": KIND_LIGHT, "id": nid, "light": light}
    color = _opt_str(node, "color", ctx)
    if color is not None:
        out["color"] = color
    intensity = _opt_from_zero(node, "intensity", ctx)
    if intensity is not None:
        out["intensity"] = intensity
    pos = _opt_position(node, ctx)
    if pos is not None:
        out["position"] = pos
    return _keep_unknown(node, out)


def _validate_node(node: Mapping[str, Any], ctx: str) -> dict[str, Any]:
    if not isinstance(node, Mapping):
        raise PlanError(f"{ctx} must be an object")
    kind = node.get("kind", KIND_NODE)
    if kind not in NODE_KINDS:
        raise PlanError(f"{ctx}: kind must be one of {sorted(NODE_KINDS)}")
    nid = _req_str(node, "id", ctx)
    if kind == KIND_CAMERA:
        return _validate_camera_node(node, nid, ctx)
    if kind == KIND_LIGHT:
        return _validate_light_node(node, nid, ctx)
    if kind == KIND_GLTF:
        return _validate_gltf_node(node, nid, ctx)
    if kind == KIND_TEXTURE:
        return _validate_texture_node(node, nid, ctx)
    return _validate_mesh_node(node, nid, ctx)


def _validate_stage(stage: Any, ctx: str) -> dict[str, Any]:
    if not isinstance(stage, Mapping):
        raise PlanError(f"{ctx} must be an object")
    known = {
        "background": _opt_str(stage, "background", ctx),
        "shadows": _opt_bool(stage, "shadows", ctx),
        "reflections": _opt_bool(stage, "reflections", ctx),
        "ease": _opt_from_zero(stage, "ease", ctx),
    }
    return _keep_unknown(stage, {k: v for k, v in known.items() if v is not None})


def _validate_graph(graph: Mapping[str, Any], ctx: str) -> dict[str, Any]:
    if not isinstance(graph, Mapping):
        raise PlanError(f"{ctx} must be an object")
    kind = graph.get("kind", KIND_GRAPH)
    if kind != KIND_GRAPH:
        raise PlanError(f"{ctx}: kind must be {KIND_GRAPH!r}")
    nodes = graph.get("nodes")
    if not isinstance(nodes, list) or not nodes:
        raise PlanError(f"{ctx}: nodes must be a non-empty list")
    out: dict[str, Any] = {
        "kind": KIND_GRAPH,
        "nodes": [_validate_node(n, f"{ctx}.nodes[{i}]") for i, n in enumerate(nodes)],
    }
    host = _opt_str(graph, "host", ctx)
    if host is not None:
        out["host"] = host
    if "stage" in graph:
        out["stage"] = _validate_stage(graph["stage"], f"{ctx}.stage")
    for key, val in graph.items():
        if key not in out:
            out[key] = val
    return out


def validate_plan(plan: Mapping[str, Any]) -> dict[str, Any]:
    """Validate and return a JSON-ready plan. Unknown fields are kept."""
    if not isinstance(plan, Mapping):
        raise PlanError("plan must be an object")
    v = plan.get("v", IR_VERSION)
    if str(v) != IR_VERSION:
        raise PlanError(f"plan.v must be {IR_VERSION!r}")
    kind = plan.get("kind", KIND_PLAN)
    if kind != KIND_PLAN:
        raise PlanError(f"plan.kind must be {KIND_PLAN!r}")
    pid = _req_str(plan, "id", "plan")
    graph = plan.get("graph")
    if not isinstance(graph, Mapping):
        raise PlanError("plan.graph is required")
    out: dict[str, Any] = {
        "v": IR_VERSION,
        "kind": KIND_PLAN,
        "id": pid,
        "graph": _validate_graph(graph, "plan.graph"),
    }
    for key, val in plan.items():
        if key not in out:
            out[key] = val
    return out

/**
 * ux-space Peer — thin three.js adapter.
 * Package name: "ux-space" (wraps three; product surface ≠ Channel demo "three").
 *
 * Plan IR (v: "1"): { graph: { nodes: [{ id, kind, ... }] } }
 * Soft 2 leftover: locked geometry map (box/sphere/plane/cylinder).
 * Soft 10 leftover: thin additive cone / torus (ConeGeometry /
 *   TorusGeometry). Soft 2 names KEEP. Not the catalog.
 * Soft 3 leftover: optional camera/light node kinds
 *   (perspective / ambient / directional). Mesh nodes still apply.
 * Soft 4 leftover: mesh rotation / scale + material {basic}
 *   (color + opacity → MeshBasicMaterial). Default mesh stays
 *   MeshStandardMaterial when material is absent. Camera may take rotation.
 * Soft 8 leftover: material.type {basic, standard}. standard →
 *   MeshStandardMaterial (color / opacity / metalness / roughness).
 * Soft 9 leftover: texture / gltf nodes. TextureLoader + GLTFLoader
 *   stay inside this adapter (not a public API dump). material.map
 *   is a texture node id. Load rides Cap-gated apply — no load()
 *   method.
 * Soft 6 leftover: optional mesh pickable. Pointer over the canvas
 *   raycasts pickable meshes and reports {node_id, point}. Hit becomes
 *   Channel Intent args via uxChannel.runAction when present — not a
 *   new pointer stack.
 * Soft 7 leftover: camera orbit / pan / zoom fields + Cap-gated
 *   call methods. Thin spherical pose — not a controls catalog.
 * Soft 11: graph.stage {background, shadows, reflections, ease}, node
 *   turn {speed, limit}, light intensity. The host element says
 *   data-space-state="loading|ready|error". It draws only when something
 *   changes, and never off screen.
 *
 * vendor/ holds three@0.160.0: build/three.module.min.js,
 *   examples/jsm/loaders/GLTFLoader.js and its BufferGeometryUtils.js,
 *   with the import paths made relative.
 */
(function (global) {
  "use strict";
  if (!global.uxBridge) {
    console.warn("[ux-space] uxBridge missing");
    return;
  }

  // The folder of this script. It is known only while the script itself runs.
  var script = global.document && global.document.currentScript;
  var VENDOR = (script && script.src ? script.src.replace(/[^/]*$/, "") : "/ux-space/") + "vendor/";
  var loading = null;
  var gltfLoading = null;

  function loadThree() {
    if (global.THREE) return Promise.resolve(global.THREE);
    if (!loading) {
      loading = import(VENDOR + "three.module.min.js").catch(function (err) {
        loading = null;
        throw err;
      });
    }
    return loading;
  }

  function isAllowedSrc(src) {
    if (typeof src !== "string" || !src.trim()) return false;
    var s = src.trim();
    if (s.indexOf("http://") === 0 || s.indexOf("https://") === 0 || s.charAt(0) === "/") {
      return true;
    }
    if (s.indexOf("://") !== -1) return false;
    var colon = s.indexOf(":");
    if (colon > 0 && /^[A-Za-z]+$/.test(s.slice(0, colon))) return false;
    return true;
  }

  function loadGltfLoader(THREE) {
    if (THREE.GLTFLoader) return Promise.resolve(THREE.GLTFLoader);
    if (!gltfLoading) {
      gltfLoading = import(VENDOR + "GLTFLoader.js").then(
        function (mod) {
          return mod.GLTFLoader;
        },
        function (err) {
          gltfLoading = null;
          throw err;
        }
      );
    }
    return gltfLoading;
  }

  function setState(el, state) {
    if (el.setAttribute) el.setAttribute("data-space-state", state);
  }

  function stageOf(plan) {
    return ((plan && plan.graph) || plan || {}).stage || {};
  }

  function allNodes(plan) {
    var graph = (plan && plan.graph) || plan || {};
    return graph.nodes || [];
  }

  function isMesh(node) {
    return !node.kind || node.kind === "node";
  }

  function meshNodes(plan) {
    var nodes = allNodes(plan);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      if (isMesh(nodes[i])) out.push(nodes[i]);
    }
    return out;
  }

  function firstCamera(plan) {
    var nodes = allNodes(plan);
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].kind === "camera") return nodes[i];
    }
    return null;
  }

  function lightNodes(plan) {
    var nodes = allNodes(plan);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].kind === "light") out.push(nodes[i]);
    }
    return out;
  }

  function textureNodes(plan) {
    var nodes = allNodes(plan);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].kind === "texture") out.push(nodes[i]);
    }
    return out;
  }

  function gltfNodes(plan) {
    var nodes = allNodes(plan);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].kind === "gltf") out.push(nodes[i]);
    }
    return out;
  }

  // Soft 2 leftover: thin geometry map. Soft 10 leftover: cone / torus.
  // Not the full three.js catalog.
  var GEOMETRY = {
    "box": function (THREE) {
      return new THREE.BoxGeometry(1.4, 1.4, 1.4);
    },
    "sphere": function (THREE) {
      return new THREE.SphereGeometry(0.85, 32, 24);
    },
    "plane": function (THREE) {
      return new THREE.PlaneGeometry(1.8, 1.8);
    },
    "cylinder": function (THREE) {
      return new THREE.CylinderGeometry(0.7, 0.7, 1.4, 32);
    },
    "cone": function (THREE) {
      return new THREE.ConeGeometry(0.75, 1.4, 32);
    },
    "torus": function (THREE) {
      return new THREE.TorusGeometry(0.7, 0.25, 16, 32);
    },
  };

  function geometryFor(THREE, shape) {
    var make = GEOMETRY[shape] || GEOMETRY.box;
    return make(THREE);
  }

  // Soft 4 leftover: material.color wins over top-level color shorthand.
  function meshColor(node) {
    return (node.material && node.material.color) || node.color || "#6366f1";
  }

  // position, rotation and scale as nine numbers. What the node does not say stays as in `last`.
  function poseOf(node, last) {
    var scale = typeof node.scale === "number" ? [node.scale, node.scale, node.scale] : node.scale;
    return (node.position || last.slice(0, 3))
      .concat(node.rotation || last.slice(3, 6))
      .concat(scale || last.slice(6, 9));
  }

  global.uxBridge.register("ux-space", {
    fills: true, // a paint keeps the canvas, and new props go to update
    mount: function (el, props) {
      setState(el, "loading");
      return loadThree().then(function (THREE) {
        props = props || {};
        var plan = props.plan || props;
        el.style.position = el.style.position || "relative";
        el.style.overflow = "hidden";

        var width = el.clientWidth || 640;
        var height = el.clientHeight || 360;

        var scene = new THREE.Scene();

        var camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
        camera.position.set(0, 0.35, 4.2);

        var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height, false);
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.display = "block";
        el.innerHTML = "";
        el.appendChild(renderer.domElement);

        // Drawing. A frame is asked for by a change, and by a frame after which something still moves.
        var running = true;
        var queued = false;
        var visible = true;
        var last = null;
        var clock = 0; // seconds in which this was on screen and moving
        var calm = global.matchMedia ? global.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

        function requestFrame() {
          if (queued || !running || !visible) return;
          queued = true;
          requestAnimationFrame(frame);
        }

        function frame(ms) {
          queued = false;
          if (!running) return;
          var passed = last === null ? 0 : Math.min((ms - last) / 1000, 0.1);
          clock += passed;
          if (Object.keys(glides).length) {
            stepGlides();
            fitShadows();
          }
          var moves = turnObjects(passed) || Object.keys(glides).length > 0;
          renderer.render(scene, camera);
          last = moves && visible ? ms : null;
          if (moves) requestFrame();
        }

        // Glides: numbers that go from where they are to where a later Plan wants them.
        var ease = 0; // seconds
        var glides = {};
        var poses = {};

        function glide(key, to, write) {
          var from = poses[key];
          if (glides[key] && glides[key].to.join() === to.join()) return;
          delete glides[key];
          if (from && ease && !calm.matches && from.join() !== to.join()) {
            glides[key] = { from: from.slice(), to: to, start: clock, write: write };
          } else {
            poses[key] = to;
            write(to);
          }
          requestFrame();
        }

        function stepGlides() {
          for (var key in glides) {
            var g = glides[key];
            var t = calm.matches ? 1 : Math.min((clock - g.start) / ease, 1);
            var k = t * t * (3 - 2 * t);
            poses[key] = t === 1 ? g.to : g.from.map(function (v, i) { return v + (g.to[i] - v) * k; });
            g.write(poses[key]);
            if (t === 1) delete glides[key];
          }
        }

        function forget(key) {
          delete glides[key];
          delete poses[key];
        }

        // Objects: one entry has { object, node, pose, idle }. Its turn comes on top of its pose.
        function placeObject(entry) {
          var p = entry.pose;
          var o = entry.object;
          var turn = entry.node.turn;
          var angle = 0;
          if (turn && !calm.matches) {
            angle = turn.limit ? turn.limit * Math.sin((clock * turn.speed) / turn.limit) : clock * turn.speed;
          }
          o.position.set(p[0], p[1], p[2]);
          o.rotation.set(p[3] + entry.idle * 0.18, p[4] + entry.idle * 0.48 + angle, p[5]);
          o.scale.set(p[6], p[7], p[8]);
        }

        function moveObject(key, entry) {
          var known = (glides[key] && glides[key].to) || poses[key] || [0, 0, 0, 0, 0, 0, 1, 1, 1];
          glide(key, poseOf(entry.node, known), function (pose) {
            entry.pose = pose;
            placeObject(entry);
          });
        }

        // A mesh for which the Plan gives neither rotation nor turn spins, as it always did.
        function turnObjects(passed) {
          var any = false;
          if (calm.matches) passed = 0;
          for (var id in meshes) {
            var entry = meshes[id];
            var idles = !entry.node.rotation && !entry.node.turn;
            entry.idle = idles ? entry.idle + passed : 0;
            if (idles || entry.node.turn) any = true;
            placeObject(entry);
          }
          for (var gid in gltfObjs) {
            if (!gltfObjs[gid].object || !gltfObjs[gid].node.turn) continue;
            any = true;
            placeObject(gltfObjs[gid]);
          }
          return any && !calm.matches;
        }

        // Loading: the host is ready when everything of the first Plan is there.
        var pending = 1;
        var failed = false;

        function loaded(problem) {
          if (!running) return;
          if (problem) {
            failed = true;
            console.warn("[ux-space] " + problem);
          }
          pending--;
          fitShadows();
          requestFrame();
          if (failed) setState(el, "error");
          else if (!pending) setState(el, "ready");
        }

        // Stage: what is behind, around and under the nodes.
        var stage = {};
        var room = null;
        var floor = null;

        function applyStage(next) {
          stage = stageOf(next);
          ease = (stage.ease || 0) / 1000;
          var color = stage.background || "#0b1020";
          scene.background = color === "transparent" ? null : new THREE.Color(color);
          if (stage.reflections && !room) room = makeRoom();
          scene.environment = stage.reflections ? room.texture : null;
          renderer.toneMapping = stage.reflections ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
          renderer.shadowMap.enabled = !!stage.shadows;
          renderer.shadowMap.type = THREE.VSMShadowMap;
        }

        // A plain room with bright panels, seen only in what is shiny.
        function makeRoom() {
          var around = new THREE.Scene();
          function panel(level, size, at) {
            var mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
            mat.color.setScalar(level);
            var mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
            mesh.position.set(at[0], at[1], at[2]);
            around.add(mesh);
          }
          panel(0.45, [20, 12, 20], [0, 0, 0]);
          panel(9, [6, 0.1, 5], [-3, 5.8, 1]);
          panel(5, [0.1, 5, 4], [-9.8, 1, 3]);
          panel(3, [0.1, 6, 3], [9.8, 1, -2]);
          panel(4, [5, 3, 0.1], [2, 2, 9.8]);
          var maker = new THREE.PMREMGenerator(renderer);
          var made = maker.fromScene(around, 0.04);
          maker.dispose();
          around.children.forEach(function (m) {
            m.geometry.dispose();
            m.material.dispose();
          });
          return made;
        }

        function eachMesh(object, visit) {
          object.traverse(function (o) {
            if (o.isMesh) visit(o);
          });
        }

        // The lights see all of the nodes, and the shadow falls on a floor under the lowest one.
        function fitShadows() {
          if (floor) floor.visible = !!stage.shadows;
          if (!stage.shadows) return;
          scene.updateMatrixWorld(); // expandByObject reads the parents' matrices as they are
          var box = new THREE.Box3();
          scene.children.forEach(function (o) {
            if (o === floor || o.isLight) return;
            eachMesh(o, function (m) {
              // What cannot be seen, such as a pickable helper, has no shadow.
              m.castShadow = m.material.opacity !== 0;
              m.receiveShadow = m.castShadow;
              if (m.castShadow) box.expandByObject(m);
            });
          });
          if (box.isEmpty()) return;
          var ball = box.getBoundingSphere(new THREE.Sphere());
          var r = ball.radius * 1.2;
          if (!floor) {
            floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.16 }));
            floor.rotation.x = -Math.PI / 2;
            floor.receiveShadow = true;
            scene.add(floor);
          }
          floor.position.set(ball.center.x, box.min.y, ball.center.z);
          floor.scale.setScalar(r * 20);
          lightObjs.forEach(function (light) {
            if (!light.isDirectionalLight) return;
            var far = light.userData.from;
            light.castShadow = true;
            light.position.set(ball.center.x + far[0], ball.center.y + far[1], ball.center.z + far[2]);
            light.target.position.copy(ball.center);
            light.target.updateMatrixWorld();
            var cam = light.shadow.camera;
            var away = Math.hypot(far[0], far[1], far[2]);
            cam.left = cam.bottom = -r;
            cam.right = cam.top = r;
            cam.near = away - r;
            cam.far = away + r * 6;
            cam.updateProjectionMatrix();
            light.shadow.mapSize.set(1024, 1024);
            light.shadow.radius = 6;
            light.shadow.bias = -0.0006;
          });
        }

        var lightObjs = [];

        function clearLights() {
          for (var i = 0; i < lightObjs.length; i++) {
            scene.remove(lightObjs[i]);
            if (lightObjs[i].dispose) lightObjs[i].dispose();
          }
          lightObjs = [];
        }

        function applyLights(next) {
          clearLights();
          var authored = lightNodes(next);
          if (!authored.length) {
            var amb = new THREE.AmbientLight(0xffffff, 0.5);
            var key = new THREE.DirectionalLight(0xffffff, 1.0);
            key.position.set(3, 4, 5);
            key.userData.from = [3, 4, 5];
            scene.add(amb);
            scene.add(key);
            lightObjs.push(amb, key);
            return;
          }
          for (var i = 0; i < authored.length; i++) {
            var ln = authored[i];
            var color = ln.color || "#ffffff";
            var obj;
            if (ln.light === "directional") {
              obj = new THREE.DirectionalLight(color, ln.intensity != null ? ln.intensity : 1.0);
              var from = ln.position || [3, 4, 5];
              obj.position.set(from[0], from[1], from[2]);
              obj.userData.from = from;
            } else {
              obj = new THREE.AmbientLight(color, ln.intensity != null ? ln.intensity : 0.5);
            }
            scene.add(obj);
            lightObjs.push(obj);
          }
        }

        var control = { orbit: null, pan: null, zoom: null };

        function applyCameraControl(cam) {
          if (!cam) return;
          if (cam.orbit) control.orbit = cam.orbit;
          if (cam.pan) control.pan = cam.pan;
          if (cam.zoom != null) control.zoom = cam.zoom;
          var orbit = control.orbit || {};
          var pan = control.pan || {};
          var distance = typeof control.zoom === "number" ? control.zoom : 4.2;
          var azimuth = orbit.azimuth != null ? orbit.azimuth : 0;
          var polar = orbit.polar != null ? orbit.polar : Math.PI / 2;
          var tx = pan.x != null ? pan.x : 0;
          var ty = pan.y != null ? pan.y : 0;
          forget("camera-pose");
          glide("camera-orbit", [azimuth, polar, tx, ty, distance], function (v) {
            camera.position.set(
              v[2] + v[4] * Math.sin(v[1]) * Math.sin(v[0]),
              v[3] + v[4] * Math.cos(v[1]),
              v[4] * Math.sin(v[1]) * Math.cos(v[0])
            );
            camera.rotation.set(v[1] - Math.PI / 2, v[0], 0);
          });
        }

        function applyCameraNode(next) {
          var cam = firstCamera(next);
          if (!cam) return;
          if (cam.orbit || cam.pan || cam.zoom != null) {
            applyCameraControl(cam);
            return;
          }
          var pose = glides["camera-pose"] ? glides["camera-pose"].to : poses["camera-pose"];
          forget("camera-orbit");
          glide("camera-pose", poseOf(cam, pose || [0, 0.35, 4.2, 0, 0, 0, 1, 1, 1]), function (v) {
            camera.position.set(v[0], v[1], v[2]);
            camera.rotation.set(v[3], v[4], v[5]);
          });
        }

        // One entry per mesh node id: { object, mat, shape, node, pose, idle }.
        var meshes = {};

        function isBasicMaterial(n) {
          return !!(n.material && (n.material.type === "basic" || !n.material.type));
        }

        function isStandardMaterial(n) {
          return !!(n.material && n.material.type === "standard");
        }

        function materialOpacity(n) {
          return n.material && n.material.opacity != null ? n.material.opacity : 1;
        }

        function materialMetalness(n) {
          return n.material && n.material.metalness != null ? n.material.metalness : 0.35;
        }

        function materialRoughness(n) {
          return n.material && n.material.roughness != null ? n.material.roughness : 0.35;
        }

        function applyMeshMaterial(entry, n) {
          var mat = entry.mat;
          var color = meshColor(n);
          if (isBasicMaterial(n)) {
            var opacity = materialOpacity(n);
            if (!mat.isMeshBasicMaterial) {
              try {
                mat.dispose();
              } catch (e) {}
              mat = new THREE.MeshBasicMaterial({
                color: color,
                opacity: opacity,
                transparent: opacity < 1,
              });
              entry.mat = entry.object.material = mat;
            } else {
              mat.color.set(color);
              mat.opacity = opacity;
              mat.transparent = opacity < 1;
            }
            applyMaterialMap(mat, n);
            return;
          }
          var metalness = materialMetalness(n);
          var roughness = materialRoughness(n);
          var stdOpacity = isStandardMaterial(n) ? materialOpacity(n) : 1;
          if (!mat.isMeshStandardMaterial) {
            try {
              mat.dispose();
            } catch (e) {}
            mat = new THREE.MeshStandardMaterial({
              color: color,
              metalness: metalness,
              roughness: roughness,
              opacity: stdOpacity,
              transparent: stdOpacity < 1,
            });
            entry.mat = entry.object.material = mat;
          } else {
            mat.color.set(color);
            mat.metalness = metalness;
            mat.roughness = roughness;
            mat.opacity = stdOpacity;
            mat.transparent = stdOpacity < 1;
          }
          applyMaterialMap(mat, n);
        }

        var textures = {};
        var gltfObjs = {};
        var texLoader = new THREE.TextureLoader();

        function applyMaterialMap(mat, n) {
          var mapId = n.material && n.material.map;
          var entry = mapId ? textures[mapId] : null;
          var tex = entry && entry.texture;
          if (tex) {
            mat.map = tex;
            mat.needsUpdate = true;
          } else if (mat.map) {
            mat.map = null;
            mat.needsUpdate = true;
          }
        }

        function applyTextures(next) {
          var authored = textureNodes(next);
          var keep = {};
          for (var i = 0; i < authored.length; i++) {
            var tn = authored[i];
            keep[tn.id] = true;
            var prev = textures[tn.id];
            if (prev && prev.src === tn.src) continue;
            if (prev && prev.texture) {
              try {
                prev.texture.dispose();
              } catch (e) {}
            }
            textures[tn.id] = { src: tn.src, texture: null };
            (function (id, src) {
              if (!isAllowedSrc(src)) return;
              pending++;
              texLoader.load(
                src,
                function (tex) {
                  if (textures[id] && textures[id].src === src) {
                    textures[id].texture = tex;
                    for (var mid in meshes) applyMeshMaterial(meshes[mid], meshes[mid].node);
                  }
                  loaded();
                },
                undefined,
                function () {
                  loaded("texture " + id + " did not load: " + src);
                }
              );
            })(tn.id, tn.src);
          }
          for (var id in textures) {
            if (!keep[id]) {
              if (textures[id].texture) {
                try {
                  textures[id].texture.dispose();
                } catch (e) {}
              }
              delete textures[id];
            }
          }
        }

        function removeGltf(id) {
          var object = gltfObjs[id].object;
          delete gltfObjs[id];
          forget("gltf-" + id);
          if (!object) return;
          scene.remove(object);
          eachMesh(object, function (m) {
            m.geometry.dispose();
            [].concat(m.material).forEach(function (mat) {
              for (var key in mat) if (mat[key] && mat[key].isTexture) mat[key].dispose();
              mat.dispose();
            });
          });
        }

        function applyGltfNodes(next) {
          var authored = gltfNodes(next);
          var keep = {};
          for (var i = 0; i < authored.length; i++) {
            var gn = authored[i];
            keep[gn.id] = true;
            var prev = gltfObjs[gn.id];
            if (prev && prev.src === gn.src) {
              prev.node = gn;
              if (prev.object) moveObject("gltf-" + gn.id, prev);
              continue;
            }
            if (prev) removeGltf(gn.id);
            if (isAllowedSrc(gn.src)) loadGltf((gltfObjs[gn.id] = { src: gn.src, node: gn, object: null, idle: 0 }));
          }
          for (var gid in gltfObjs) {
            if (!keep[gid]) removeGltf(gid);
          }
        }

        function loadGltf(entry) {
          var id = entry.node.id;
          pending++;
          loadGltfLoader(THREE)
            .then(function (GLTFLoader) {
              return new Promise(function (resolve, reject) {
                new GLTFLoader().load(entry.src, resolve, undefined, reject);
              });
            })
            .then(function (gltf) {
              if (running && gltfObjs[id] === entry) {
                entry.object = gltf.scene;
                scene.add(entry.object);
                moveObject("gltf-" + id, entry);
              }
              loaded();
            })
            .catch(function (err) {
              loaded("model " + id + " did not load: " + entry.src + " (" + err.message + ")");
            });
        }

        function disposeMesh(entry) {
          try {
            entry.object.geometry.dispose();
            entry.mat.dispose();
          } catch (e) {}
        }

        function applyMeshes(next) {
          var authored = meshNodes(next);
          var keep = {};
          for (var i = 0; i < authored.length; i++) {
            var n = authored[i];
            var shape = n.shape || "box";
            var entry = meshes[n.id];
            keep[n.id] = true;
            if (!entry) {
              var mat = new THREE.MeshStandardMaterial({
                color: meshColor(n),
                metalness: 0.35,
                roughness: 0.35,
              });
              entry = meshes[n.id] = {
                object: new THREE.Mesh(geometryFor(THREE, shape), mat),
                mat: mat,
                shape: shape,
                idle: 0,
              };
              scene.add(entry.object);
            } else if (shape !== entry.shape) {
              try {
                entry.object.geometry.dispose();
              } catch (e) {}
              entry.object.geometry = geometryFor(THREE, shape);
              entry.shape = shape;
            }
            entry.node = n;
            applyMeshMaterial(entry, n);
            moveObject("mesh-" + n.id, entry);
            entry.object.userData.node_id = n.id;
            entry.object.userData.pickable = n.pickable === true;
          }
          for (var id in meshes) {
            if (!keep[id]) {
              scene.remove(meshes[id].object);
              disposeMesh(meshes[id]);
              delete meshes[id];
              forget("mesh-" + id);
            }
          }
        }

        var lastHit = null;
        var raycaster = new THREE.Raycaster();
        var pointer = new THREE.Vector2();

        function hitFromEvent(ev) {
          var targets = [];
          for (var id in meshes) {
            if (meshes[id].object.userData.pickable) targets.push(meshes[id].object);
          }
          if (!targets.length) return null;
          var rect = renderer.domElement.getBoundingClientRect();
          var w = rect.width || 1;
          var h = rect.height || 1;
          pointer.x = ((ev.clientX - rect.left) / w) * 2 - 1;
          pointer.y = -((ev.clientY - rect.top) / h) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          var hits = raycaster.intersectObjects(targets, false);
          if (!hits.length) return null;
          var p = hits[0].point;
          return {
            node_id: hits[0].object.userData.node_id,
            point: [p.x, p.y, p.z],
          };
        }

        function reportHit(hit) {
          if (!hit) return;
          lastHit = hit;
          var action = el.getAttribute && el.getAttribute("data-channel-action");
          if (
            action &&
            global.uxChannel &&
            typeof global.uxChannel.runAction === "function"
          ) {
            var cap = el.getAttribute("data-channel-cap") || undefined;
            var target = el.getAttribute("data-channel-target") || undefined;
            global.uxChannel.runAction(action, hit, cap, target);
          }
        }

        function onPointerDown(ev) {
          reportHit(hitFromEvent(ev));
        }
        renderer.domElement.addEventListener("pointerdown", onPointerDown);

        var ro = null;
        if (typeof ResizeObserver !== "undefined") {
          ro = new ResizeObserver(function () {
            var w = el.clientWidth || width;
            var h = el.clientHeight || height;
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h, false);
            requestFrame();
          });
          ro.observe(el);
        }

        var io = null;
        if (typeof IntersectionObserver !== "undefined") {
          io = new IntersectionObserver(function (seen) {
            visible = seen[seen.length - 1].isIntersecting;
            requestFrame();
          });
          io.observe(el);
        }
        if (calm.addEventListener) calm.addEventListener("change", requestFrame);

        function applyPlan(next) {
          applyStage(next);
          applyCameraNode(next);
          applyLights(next);
          applyMeshes(next);
          applyTextures(next);
          applyGltfNodes(next);
          fitShadows();
          requestFrame();
        }
        applyPlan(plan);
        loaded();

        return {
          apply: applyPlan,
          update: applyPlan,
          pick: function (hit) {
            if (hit && hit.node_id) lastHit = hit;
            return lastHit;
          },
          orbit: function (payload) {
            if (payload) applyCameraControl({ orbit: payload, pan: control.pan, zoom: control.zoom });
            return control.orbit;
          },
          pan: function (payload) {
            if (payload) applyCameraControl({ orbit: control.orbit, pan: payload, zoom: control.zoom });
            return control.pan;
          },
          zoom: function (payload) {
            var distance = payload && payload.distance != null ? payload.distance : payload;
            if (distance != null) {
              applyCameraControl({ orbit: control.orbit, pan: control.pan, zoom: distance });
            }
            return control.zoom;
          },
          destroy: function () {
            running = false;
            renderer.domElement.removeEventListener("pointerdown", onPointerDown);
            if (ro) ro.disconnect();
            if (io) io.disconnect();
            if (calm.removeEventListener) calm.removeEventListener("change", requestFrame);
            clearLights();
            if (room) room.dispose();
            for (var mid in meshes) disposeMesh(meshes[mid]);
            try {
              renderer.dispose();
            } catch (e) {}
            for (var tid in textures) {
              if (textures[tid].texture) {
                try {
                  textures[tid].texture.dispose();
                } catch (e) {}
              }
            }
            for (var gid in gltfObjs) {
              removeGltf(gid);
            }
            el.innerHTML = "";
          },
        };
      }).catch(function (err) {
        setState(el, "error");
        throw err;
      });
    },
    update: function (handle, props) {
      if (!handle) return;
      var plan = props && (props.plan || props);
      if (handle.update) handle.update(plan);
      else if (handle.apply) handle.apply(plan);
    },
    call: function (handle, method, args) {
      if (!handle) return;
      if (typeof handle[method] === "function") {
        return handle[method].apply(handle, args || []);
      }
    },
    destroy: function (handle) {
      if (handle && handle.destroy) handle.destroy();
    },
  });
})(typeof window !== "undefined" ? window : globalThis);

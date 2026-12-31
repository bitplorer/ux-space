// Runs the three.js Peer under node with a stand-in for THREE, frames and the page.
// argv: <adapter path> <JSON {plan, steps, reduced, broken, noThree}>
// steps: {frames: n} (100 ms each) | {update: plan} | {visible: bool}
// Prints one snapshot after mount and one after each step.
"use strict";

var input = JSON.parse(process.argv[3]);

function Vec() { this.x = this.y = this.z = 0; }
Vec.prototype.set = function (x, y, z) { this.x = x; this.y = y; this.z = z; };
function Obj() {
  this.position = new Vec();
  this.rotation = new Vec();
  this.scale = new Vec();
  this.userData = {};
  this.traverse = function (visit) { visit(this); };
}
function Material(opts) {
  Object.assign(this, opts);
  this.color = { set: function () {} };
  this.dispose = function () {};
}
function Geometry() { this.dispose = function () {}; }

var scene, camera, renders = 0, frames = [], now = 0, onVisible = null, lights = [];
if (!input.noThree) {
  globalThis.THREE = {
    Scene: function () {
      scene = this;
      this.children = [];
      this.add = function (o) { this.children.push(o); };
      this.remove = function (o) { this.children = this.children.filter(function (c) { return c !== o; }); };
    },
    Color: function (value) { this.value = value; },
    PerspectiveCamera: function () { Obj.call(this); camera = this; this.updateProjectionMatrix = function () {}; },
    WebGLRenderer: function () {
      this.domElement = { style: {}, addEventListener: function () {}, removeEventListener: function () {} };
      this.shadowMap = {};
      this.setPixelRatio = this.setSize = this.dispose = function () {};
      this.render = function () { renders++; };
    },
    AmbientLight: function (color, intensity) { Obj.call(this); lights.push(intensity); },
    DirectionalLight: function (color, intensity) { Obj.call(this); lights.push(intensity); },
    Mesh: function (geometry, material) { Obj.call(this); this.geometry = geometry; this.material = material; },
    MeshStandardMaterial: function (o) { Material.call(this, o); this.isMeshStandardMaterial = true; },
    MeshBasicMaterial: function (o) { Material.call(this, o); this.isMeshBasicMaterial = true; },
    BoxGeometry: Geometry,
    TextureLoader: function () {},
    Raycaster: function () {},
    Vector2: function () {},
    GLTFLoader: function () {
      this.load = function (src, done, progress, fail) {
        if (input.broken) fail(new Error("404"));
        else done({ scene: Object.assign(new Obj(), { src: src }) });
      };
    },
  };
}
globalThis.window = globalThis;
globalThis.requestAnimationFrame = function (f) { frames.push(f); };
globalThis.matchMedia = function () {
  return { matches: !!input.reduced, addEventListener: function () {}, removeEventListener: function () {} };
};
globalThis.IntersectionObserver = function (callback) {
  onVisible = function (visible) { callback([{ isIntersecting: visible }]); };
  this.observe = this.disconnect = function () {};
};
console.warn = function () {};

var adapter;
globalThis.uxBridge = { register: function (name, a) { adapter = a; } };
require(process.argv[2]);

var attributes = {};
var el = {
  style: {}, innerHTML: "", appendChild: function () {},
  getAttribute: function (name) { return attributes[name]; },
  setAttribute: function (name, value) { attributes[name] = value; },
};

function snapshot() {
  var model = scene && scene.children.filter(function (c) { return c.src; })[0];
  return {
    state: attributes["data-space-state"],
    background: scene && scene.background && scene.background.value,
    lights: lights,
    renders: renders,
    waiting: frames.length,
    camera: camera && [camera.position.x, camera.position.y, camera.position.z],
    model: model && { position: [model.position.x, model.position.y, model.position.z], turn: model.rotation.y },
  };
}
function settle() { return new Promise(function (r) { setTimeout(r, 0); }); }

(async function () {
  var handle = null;
  try { handle = await adapter.mount(el, { plan: input.plan }); } catch (e) {}
  await settle();
  var out = [snapshot()];
  for (var step of input.steps || []) {
    for (var i = 0; i < (step.frames || 0); i++) {
      now += 100;
      frames.splice(0).forEach(function (f) { f(now); });
    }
    if (step.update) adapter.update(handle, { plan: step.update });
    if ("visible" in step) onVisible(step.visible);
    await settle();
    out.push(snapshot());
  }
  process.stdout.write(JSON.stringify(out));
})();

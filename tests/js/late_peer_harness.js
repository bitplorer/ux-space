// Runs ux-bridge.js of the installed ux-channel; the canvas Peer's script comes after the ops.
// argv: <ux-bridge.js path> <adapter path> <host props JSON> <ops JSON>
// Prints the colors that the Peer painted.
"use strict";

var painted = [];
var ctx = new Proxy({}, {
  get: function () { return function () {}; },
  set: function (_, name, value) { if (name === "fillStyle") painted.push(value); return true; },
});
var attrs = {
  "data-channel-bridge-id": "stage-3d",
  "data-channel-bridge-package": "ux-space",
  "data-channel-bridge-props": process.argv[4],
};
var host = {
  isConnected: true, style: {}, appendChild: function () {},
  cloneNode: function () { return host; },
  getAttribute: function (name) { return name in attrs ? attrs[name] : null; },
  hasAttribute: function (name) { return name in attrs; },
  setAttribute: function (name, value) { attrs[name] = value; },
};
globalThis.window = globalThis;
globalThis.document = {
  querySelector: function () { return host; },
  querySelectorAll: function () { return [host]; },
  createElement: function () { return { style: {}, getContext: function () { return ctx; }, addEventListener: function () {} }; },
};
console.warn = function () {};

require(process.argv[2]);
uxBridge.scan(document);
JSON.parse(process.argv[5]).forEach(function (op) { uxBridge.apply(op); });
require(process.argv[3]);
setImmediate(function () { process.stdout.write(JSON.stringify(painted)); });

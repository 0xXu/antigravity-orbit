import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import vm from 'node:vm';

const code = readFileSync(new URL('../packages/runtime/dist/channels/ch02-hud.js', import.meta.url), 'utf8');

function mountHud(style) {
  const config = { hud: { style }, visualBudget: 'full-optics' };
  let channel, publish, onMotionChange, frame;
  const motion = {
    matches: false,
    addEventListener(_, fn) { onMotionChange = fn; },
    removeEventListener(_, fn) { assert.equal(fn, onMotionChange); onMotionChange = null; },
  };
  const surface = [];
  const ctx = {
    save() {}, restore() {}, scale() {}, beginPath() {}, clip() {}, roundRect() {},
    moveTo() {}, closePath() {}, stroke() {}, fill() {}, arc() {},
    clearRect() { surface.length = 0; },
    lineTo(_, y) { surface.push(y); },
  };
  const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx };
  const classes = new Set();
  const nodes = {
    'hud-root': { classList: { toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); } } },
    'ao-vial': canvas,
    'ao-pill-ctx': {},
  };
  const shadow = { getElementById(id) { return this.innerHTML.includes(`id="${id}"`) ? nodes[id] : null; } };
  const attrs = new Map();
  const host = {
    attachShadow: () => shadow, getAttribute: (k) => attrs.get(k), setAttribute: (k, v) => attrs.set(k, v),
    remove() {},
  };
  const toolbar = { insertBefore() {} };
  const document = {
    createElement: () => host, addEventListener() {}, removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [{ parentElement: toolbar, closest: () => null }],
  };
  const window = {
    matchMedia: () => motion,
    __antigravityOrbit: {
      getConfig: () => config,
      registerChannel(ch) { channel = ch; ch.mount(document); ch.setBudgetMode(config.visualBudget); },
      onHudUpdate(fn) { publish = fn; return () => { publish = null; }; },
    },
  };
  vm.runInNewContext(code, {
    window, document, performance: { now: () => 0 },
    requestAnimationFrame(fn) { assert.ok(!frame); frame = fn; return 1; },
    cancelAnimationFrame() { frame = null; },
  });
  return {
    channel, attrs, canvas, classes, surface, nodes,
    style(value) { config.hud.style = value; channel.setBudgetMode(config.visualBudget); },
    context(used) { publish({ contextUsed: used, contextLimit: 100, avgTps: 10, cacheHitRate: 0, cacheSavedUsd: 0 }); },
    reduced(value) { motion.matches = value; onMotionChange(); },
    tick(now) { const fn = frame; frame = null; fn(now); },
    get animating() { return !!frame; },
    get subscribed() { return !!(publish || onMotionChange); },
  };
}

it('HUD switches toolbar styles live, animates context usage, and releases the canvas', () => {
  const hud = mountHud('capsules');
  assert.equal(hud.attrs.get('data-hud-mode'), 'toolbar');
  assert.equal(hud.attrs.get('data-hud-style'), 'capsules');
  hud.context(50);
  assert.equal(hud.canvas.width, 0);
  hud.style('vial');
  assert.equal(hud.attrs.get('data-hud-style'), 'vial');
  assert.ok(hud.canvas.width > 0);
  hud.tick(16);
  assert.ok(new Set(hud.surface.slice(0, -1)).size > 1, 'liquid surface should move');
  hud.tick(1200);
  assert.equal(hud.animating, false);
  assert.equal(hud.surface[0], hud.canvas.height / 4, '50% fill at double resolution');
  hud.context(50.1);
  assert.ok(hud.surface[0] < hud.canvas.height / 4);
  assert.equal(hud.animating, false, 'tiny changes should not keep the frame loop alive');
  hud.context(80);
  assert.equal(hud.animating, true);
  hud.style('hybrid');
  assert.equal(hud.attrs.get('data-hud-style'), 'hybrid');
  assert.equal(hud.canvas.width, 0);
  assert.equal(hud.animating, false);
  assert.equal(hud.nodes['ao-pill-ctx'].textContent, '80%');
  hud.channel.dispose();
  assert.equal(hud.subscribed, false);
});

it('HUD updates static levels in eco and reduced motion, and resumes only when visible and focused', () => {
  const hud = mountHud('vial');
  hud.context(20);
  hud.channel.setBudgetMode('silent-eco');
  hud.channel.onWindowBlur(true);
  hud.channel.onWindowBlur(false);
  assert.ok(hud.classes.has('eco-paused'));
  const low = hud.surface[0];
  hud.context(120);
  assert.equal(hud.animating, false);
  assert.ok(hud.surface[0] < low);
  assert.equal(hud.nodes['ao-pill-ctx'].textContent, '100%');
  hud.reduced(true);
  hud.channel.setBudgetMode('full-optics');
  hud.context(0);
  assert.equal(hud.animating, false);
  assert.ok(hud.surface[0] > low);
  hud.reduced(false);
  hud.context(40);
  assert.equal(hud.animating, true);
  hud.channel.onVisibilityChange(true);
  hud.channel.reclaimVram();
  hud.context(70);
  assert.equal(hud.canvas.width, 0);
  assert.equal(hud.animating, false);
  hud.channel.onWindowBlur(true);
  hud.channel.onVisibilityChange(false);
  assert.ok(hud.canvas.width > 0);
  assert.equal(hud.animating, false);
  hud.channel.onWindowBlur(false);
  hud.context(90);
  assert.equal(hud.animating, true);
  hud.channel.dispose();
  assert.equal(hud.canvas.width, 0);
  assert.equal(hud.animating, false);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../WireframeBall.js'), 'utf8');

function setup({ reduced = false } = {}) {
  const target = extra => {
    const listeners = {};
    return Object.assign({
      addEventListener(name, callback) { (listeners[name] ||= []).push(callback); },
      emit(name, event = {}) {
        for (const callback of listeners[name] || []) callback({ type: name, ...event });
      }
    }, extra);
  };
  const strokes = [];
  const points = [];
  const context = {
    clearRect() { strokes.length = 0; points.length = 0; },
    setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() {},
    stroke() { strokes.push(this.strokeStyle); },
    arc(x, y) { points.push([x, y]); }
  };
  const captures = new Set();
  const bounds = { left: 0, top: 0, width: 360, height: 360 };
  const canvas = target({
    style: {}, getContext: () => context, getBoundingClientRect: () => bounds,
    setPointerCapture: id => captures.add(id),
    hasPointerCapture: id => captures.has(id),
    releasePointerCapture(id) { captures.delete(id); this.emit('lostpointercapture'); }
  });
  const host = { getBoundingClientRect: () => bounds };
  const document = target({ hidden: false, readyState: 'complete', body: {},
    getElementById: id => id === 'wireframePanel' ? host : canvas });
  const motion = target({ matches: reduced });
  const frames = new Map();
  let frameId = 0;
  const window = target({ devicePixelRatio: 1, matchMedia: () => motion,
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); }
  });
  const observers = {};
  const observer = name => class {
    constructor(callback) { observers[name] = callback; }
    observe() {}
  };
  let color = '186, 163, 255';
  runInNewContext(source, {
    document, window, getComputedStyle: () => ({ getPropertyValue: () => color }),
    ResizeObserver: observer('resize'), IntersectionObserver: observer('intersection'),
    MutationObserver: observer('theme')
  });
  return { canvas, captures, document, window, motion, frames, points, strokes, observers,
    theme(value) { color = value; observers.theme(); },
    tick(time) {
      const pending = [...frames.values()]; frames.clear();
      pending.forEach(callback => callback(time));
    },
    pointer(name, extra = {}) {
      canvas.emit(name, { pointerId: 1, pointerType: 'mouse', button: 0,
        clientX: 100, clientY: 100, timeStamp: 100, ...extra });
    }
  };
}

test('renders 30 edges and 12 vertices, then rotates', () => {
  const app = setup();
  assert.equal(app.strokes.length, 30);
  assert.equal(app.points.length, 12);
  const before = JSON.stringify(app.points);
  app.tick(16);
  assert.notEqual(JSON.stringify(app.points), before);
  assert.equal(app.frames.size, 1);
});

test('pauses offscreen and when hidden; resumes with one animation loop', () => {
  const app = setup();
  app.observers.intersection([{ isIntersecting: false }]);
  assert.equal(app.frames.size, 0);
  app.observers.intersection([{ isIntersecting: true }]);
  assert.equal(app.frames.size, 1);
  app.document.hidden = true;
  app.document.emit('visibilitychange');
  assert.equal(app.frames.size, 0);
  app.document.hidden = false;
  app.document.emit('visibilitychange');
  app.document.emit('visibilitychange');
  assert.equal(app.frames.size, 1);
});

test('reduced motion disables automatic animation but allows direct dragging', () => {
  const app = setup({ reduced: true });
  assert.equal(app.frames.size, 0);
  const before = JSON.stringify(app.points);
  app.pointer('pointerdown');
  app.pointer('pointermove', { clientX: 150, timeStamp: 120 });
  assert.notEqual(JSON.stringify(app.points), before);
  app.pointer('pointerup');
  assert.equal(app.captures.size, 0);
  assert.equal(app.frames.size, 0);
  app.motion.matches = false;
  app.motion.emit('change');
  assert.equal(app.frames.size, 1);
  app.motion.matches = true;
  app.motion.emit('change');
  assert.equal(app.frames.size, 0);
});

test('blur and hiding release an active drag and allow another drag', () => {
  for (const reason of ['blur', 'hidden']) {
    const app = setup({ reduced: true });
    app.pointer('pointerdown');
    assert.equal(app.captures.size, 1);
    if (reason === 'blur') app.window.emit('blur');
    else { app.document.hidden = true; app.document.emit('visibilitychange'); }
    assert.equal(app.captures.size, 0);
    const before = JSON.stringify(app.points);
    app.pointer('pointermove', { clientX: 180 });
    assert.equal(JSON.stringify(app.points), before);
    app.pointer('pointerdown', { pointerId: 2 });
    assert.ok(app.captures.has(2));
  }
});

test('ignores secondary pointers and releases canceled drags', () => {
  const app = setup({ reduced: true });
  app.pointer('pointerdown', { button: 2 });
  assert.equal(app.captures.size, 0);
  app.pointer('pointerdown');
  const before = JSON.stringify(app.points);
  app.pointer('pointermove', { pointerId: 2, clientX: 180 });
  assert.equal(JSON.stringify(app.points), before);
  app.pointer('pointercancel');
  assert.equal(app.captures.size, 0);
});

test('theme changes redraw even with reduced motion enabled', () => {
  const app = setup({ reduced: true });
  const before = [...app.strokes];
  app.theme('0, 230, 240');
  assert.notDeepEqual(app.strokes, before);
  assert.equal(app.frames.size, 0);
});

test('pixel density updates without a host size change and is capped at 2', () => {
  const app = setup();
  assert.equal(app.canvas.width, 360);
  app.window.devicePixelRatio = 1.5;
  app.window.emit('resize');
  assert.equal(app.canvas.width, 540);
  app.window.devicePixelRatio = 3;
  app.window.emit('resize');
  assert.equal(app.canvas.width, 720);
});

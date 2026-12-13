import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Quaternion, Scene, Vector3 } from 'three';
import { createRun } from '../src/simulation.js';
import { loadSettings } from '../src/records.js';
import { createXR, projectMenuRay } from '../src/xr.js';
import { HEIGHT, WIDTH, menuHit, menuLayout } from '../src/xr-menu.js';

const state = {
  settings: loadSettings(), run: createRun('menu'), tracked: true, weaponTracked: true,
  versionLabel: 'vTest', pauseReason: 'Paused', deathMessage: 'Game over', resultRank: '',
};

test('Quest buttons have separate, reachable hit areas and ignore misses and disabled actions', () => {
  for (const page of ['menu', 'settings', 'paused', 'map', 'angle', 'end', 'results']) {
    const layout = menuLayout(page, state);
    assert.equal(menuHit(layout, 0, 0), undefined);
    assert.ok(layout.buttons.length > 0);
    for (const b of layout.buttons) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= WIDTH && b.y + b.h <= HEIGHT);
      assert.ok(b.w >= 100 && b.h >= 60);
      for (const other of layout.buttons) {
        if (b !== other) assert.ok(b.x + b.w < other.x || other.x + other.w < b.x ||
          b.y + b.h < other.y || other.y + other.h < b.y, b.id + ' overlaps ' + other.id);
      }
      assert.equal(menuHit(layout, b.x + b.w / 2, b.y + b.h / 2), b.style === 'slider' ? 'volumeAt:10' : b.id);
    }
  }
  const disconnected = menuLayout('menu', { ...state, tracked: false });
  assert.equal(menuHit(disconnected, 145, 365), undefined);
  assert.equal(menuHit(disconnected, 145, 455), 'settings');
});

test('each controller uses its own target ray and click edge, even after turning or changing hands', async t => {
  const scene = new Scene(), rig = new Group();
  scene.add(rig);
  const pose = (x, y, z) => ({ position: new Vector3(x, y, z), orientation: new Quaternion() });
  const head = pose(.27, 1.71, -.41);
  head.orientation.setFromAxisAngle(new Vector3(0, 1, 0), .85);
  const pad = (handedness, x) => ({
    handedness, gripSpace: pose(x, 1, -.65), targetRaySpace: pose(x, 1.17, -.72),
    gamepad: { buttons: [{ pressed: false }], axes: [] },
  });
  const right = pad('right', .49), left = pad('left', .02);
  const session = Object.assign(new EventTarget(), { inputSources: [right, left] });
  const frame = { getViewerPose: () => ({ transform: head }), getPose: transform => ({ transform }) };
  const ctx = new Proxy({}, { get: () => () => {} });
  const globals = {
    document: { createElement: () => ({ getContext: () => ctx }) },
    Image: class {},
    navigator: { xr: { requestSession: async () => session } },
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  const xr = createXR({ xr: { setSession: async () => {}, getReferenceSpace: () => ({}) } }, scene, rig);
  await xr.enter(() => {});
  xr.reset(-1.1);
  const settings = { ...state.settings };
  const sample = phase => xr.sample(frame, state.run.player, settings, phase);
  const update = () => {
    sample('paused');
    xr.sync(state.run.player);
    return xr.menu('settings', { ...state, settings });
  };
  update();
  const panel = scene.getObjectByProperty('renderOrder', 1000);
  const point = (source, x, y) => {
    const { width, height } = panel.geometry.parameters;
    const target = new Vector3(width * (x / WIDTH - .5), height * (.5 - y / HEIGHT), 0)
      .applyQuaternion(panel.quaternion).add(panel.position);
    const ray = source.targetRaySpace;
    ray.orientation.setFromUnitVectors(new Vector3(0, 0, -1), target.sub(ray.position).normalize());
    return projectMenuRay(panel, { position: ray.position, quaternion: ray.orientation });
  };
  const hit = point(left, 584, 134);
  assert.ok(Math.abs(hit.x - 584) < 1e-6 && Math.abs(hit.y - 134) < 1e-6);
  point(right, 732, 302);
  assert.equal(update(), undefined);
  right.gamepad.buttons[0].pressed = true;
  assert.equal(update(), 'toggle:leftHanded');
  settings.leftHanded = true;
  assert.equal(update(), undefined);
  left.gamepad.buttons[0].pressed = true;
  assert.equal(update(), 'light:1');
  assert.equal(update(), undefined);
  left.gamepad.buttons[0].pressed = false;
  update();
  assert.equal(point(left, -10, 300), null);
  left.gamepad.buttons[0].pressed = true;
  assert.equal(update(), undefined);
  xr.hidePanel();
  assert.equal(scene.getObjectByName('left menu ray').visible, false);
  assert.equal(sample('playing').fireHeld, false);
  left.gamepad.buttons[0].pressed = false;
  sample('playing');
  left.gamepad.buttons[0].pressed = true;
  assert.equal(sample('playing').fire, true);
  xr.finish();
});

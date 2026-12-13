import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Quaternion, Scene, Vector3 } from 'three';
import { enterBody } from '../src/body.js';
import { createRun } from '../src/simulation.js';
import { loadSettings } from '../src/records.js';
import { createXR, projectMenuRay } from '../src/xr.js';
import { HEIGHT, WIDTH, menuHit, menuLayout } from '../src/xr-menu.js';

const state = {
  settings: loadSettings(), run: createRun('menu'), tracked: true, weaponTracked: true,
  versionLabel: 'vTest', pauseReason: 'Paused', deathMessage: 'Game over', resultRank: '',
};

test('Quest buttons have separate, reachable hit areas and ignore misses and disabled actions', () => {
  const run = createRun('panels');
  enterBody(run.player);
  for (const page of ['menu', 'gear', 'controls', 'settings', 'waves', 'paused', 'map', 'angle', 'end', 'results']) {
    const layout = menuLayout(page, { ...state, run });
    assert.equal(menuHit(layout, 0, 0), undefined);
    assert.ok(layout.buttons.length > 0);
    for (const b of layout.buttons) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= WIDTH && b.y + b.h <= HEIGHT);
      assert.ok(b.w >= 100 && b.h >= 60);
      for (const other of layout.buttons) {
        if (b !== other) assert.ok(b.x + b.w < other.x || other.x + other.w < b.x ||
          b.y + b.h < other.y || other.y + other.h < b.y, b.id + ' overlaps ' + other.id);
      }
      assert.equal(menuHit(layout, b.x + b.w / 2, b.y + b.h / 2), b.style === 'disabled' ? undefined : b.style === 'slider' ? 'volumeAt:10' : b.id);
    }
  }
  const disconnected = menuLayout('menu', { ...state, tracked: false });
  assert.equal(menuHit(disconnected, 145, 365), undefined);
  assert.equal(menuHit(disconnected, 145, 455), 'settings');
});

function mockXR(t, scene, rig, session) {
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
  return createXR({ xr: { setSession: async () => {}, getReferenceSpace: () => ({}) } }, scene, rig);
}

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
  const xr = mockXR(t, scene, rig, session);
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
  const hit = point(left, 480, 53);
  assert.ok(Math.abs(hit.x - 480) < 1e-6 && Math.abs(hit.y - 53) < 1e-6);
  point(right, 732, 302);
  assert.equal(update(), undefined);
  right.gamepad.buttons[0].pressed = true;
  assert.equal(update(), 'toggle:leftHanded');
  settings.leftHanded = true;
  assert.equal(update(), undefined);
  left.gamepad.buttons[0].pressed = true;
  assert.equal(update(), 'waves');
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

test('both Quest power selectors offer six choices and show the next run setting', () => {
  const setup = { ...state, settings: { ...state.settings, startingPower: 3, startingWave: 40 } };
  for (const page of ['settings', 'results']) {
    const layout = menuLayout(page, setup);
    const powers = layout.buttons.filter(b => b.id.startsWith('power:'));
    assert.deepEqual(powers.map(b => b.text), ['1', '2', '3', '4', 'Test 5', 'Test 6']);
    assert.deepEqual(powers.filter(b => b.style === 'selected').map(b => b.id), ['power:3']);
    assert.ok(layout.labels.some(l => l.text.includes('Wide 7.8 m') && l.text.includes('Focus 10.6 m')));
    for (const b of powers) assert.equal(menuHit(layout, b.x + 15, b.y + 15), b.id);
  }
});

test('the Quest watch continues updating during a test run', t => {
  const scene = new Scene();
  const xr = mockXR(t, scene, new Group());
  const dial = scene.children.find(child => child.material?.map?.image.width === 384).material.map;
  const hand = { position: new Vector3(.2, 1, -.5) };
  const view = { position: new Vector3(0, 1.7, 0) };
  const run = createRun('watch', { startingWave: 5 });
  for (const battery of [.8, .15, 0]) {
    xr.drawWatch(run, hand, view);
    const first = dial.version;
    run.player.battery = battery;
    xr.drawWatch(run, hand, view);
    assert.ok(dial.version > first);
  }
});

test('returning controller poses require release before a new grip, trigger or lamp action', async t => {
  const transform = { position: new Vector3(0, 1.65, 0), orientation: new Quaternion() };
  const controller = handedness => ({
    handedness, gripSpace: { position: new Vector3(.23, 1, -.15), orientation: new Quaternion() },
    gamepad: { buttons: [], axes: [] },
  });
  const right = controller('right'), left = controller('left');
  const session = Object.assign(new EventTarget(), { inputSources: [right, left] });
  const xr = mockXR(t, new Scene(), new Group(), session);
  const run = createRun('restore');
  enterBody(run.player);
  await xr.enter(() => {});
  xr.reset();
  let lost = false;
  const frame = {
    getViewerPose: () => ({ transform }),
    getPose: pose => ({ transform: pose, emulatedPosition: lost && pose === right.gripSpace }),
  };
  const sample = () => xr.sample(frame, run.player, state.settings, 'playing', run);
  assert.equal(sample().hands.right.target, 'pistol');
  lost = true;
  assert.equal(sample().weaponTracked, false);
  const buttons = right.gamepad.buttons;
  for (const i of [0, 1, 4, 5]) buttons[i] = { pressed: true };
  lost = false;
  const check = (input, expected) => {
    assert.equal(input.hands.right.grip, expected);
    assert.equal(input.hands.right.down, expected);
    assert.equal(input.hands.right.click, expected);
    assert.equal(input.reload, expected);
    assert.equal(input.cycleWeapon, expected);
  };
  check(sample(), false);
  check(sample(), false);
  buttons.forEach(b => b.pressed = false);
  check(sample(), false);
  buttons.forEach(b => b.pressed = true);
  check(sample(), true);
  xr.finish();
});

test('Quest wave jumps are reachable from settings and results', () => {
  const setup = { ...state, settings: { ...state.settings, startingWave: 40 } };
  const choices = menuLayout('waves', setup).buttons.filter(b => b.id.startsWith('wave:'));
  assert.deepEqual(choices.map(b => b.id), [1,5,10,15,20,25,30,35,40].map(w => 'wave:' + w));
  assert.equal(choices.find(b => b.style === 'selected').id, 'wave:40');
  for (const page of ['settings', 'results']) {
    const layout = menuLayout(page, setup);
    const wave = layout.buttons.find(b => b.id === 'waves');
    assert.equal(menuHit(layout, wave.x + 10, wave.y + 10), 'waves');
  }
});

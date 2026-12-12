import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Group, Quaternion, Scene, Vector3 } from 'three';
import { mouseLook, screenAim, slotForKey } from '../src/desktop.js';
import { createRun, stepRun } from '../src/simulation.js';
import { createXR } from '../src/xr.js';

test('screen aiming stays at the center of the view regardless of hand position', () => {
  const view = { position: new Vector3(3, 1.63, -2), quaternion: new Quaternion().setFromEuler(new Euler(.3, -.8, 0)) };
  for (const x of [-.2, .2]) {
    const origin = new Vector3(x, 1.33, -.4);
    const aim = screenAim(view, origin);
    assert.deepEqual(aim.origin, view.position);
    assert.deepEqual(aim.effectOrigin, origin);
    const local = aim.ray.clone().applyQuaternion(view.quaternion.clone().invert());
    assert.ok(local.distanceTo(new Vector3(0, 0, -1)) < 1e-8);
  }
});

test('mouse focus slows look speed and inversion only changes vertical input', () => {
  const prefs = { sensitivity: 1.5, invertY: false };
  const normal = mouseLook(prefs, 0);
  const focus = mouseLook(prefs, 1);
  const inverted = mouseLook({ ...prefs, invertY: true }, 0);
  assert.ok(focus.x > 0 && focus.x < normal.x);
  assert.equal(inverted.x, normal.x);
  assert.equal(inverted.y, -normal.y);
});

test('desktop quick slots, both wheel directions and Quest cycling share the run inventory', () => {
  const run = createRun('switch', { populate: false });
  const p = run.player;
  assert.equal(slotForKey('KeyQ'), null);
  assert.equal(slotForKey('Digit0'), null);
  assert.equal(slotForKey('Digit6'), null);
  assert.equal(stepRun(run, { slot: slotForKey('Digit5') }).length, 0);
  assert.equal(p.weapon, 'pistol');
  p.magazines.shotgun = 2;
  stepRun(run, { cycleWeapon: -1 });
  assert.equal(p.weapon, 'shotgun');
  stepRun(run, { cycleWeapon: true });
  assert.equal(p.weapon, 'pistol');
  stepRun(run, { slot: slotForKey('Numpad2') });
  assert.equal(p.weapon, 'flaregun');
  stepRun(run, { cycleWeapon: 1 });
  assert.equal(p.weapon, 'shotgun');
  assert.equal(p.ammo, 2);
  assert.equal(stepRun(run, { slot: slotForKey('Digit3') }).length, 0);
});

test('standing XR uses the floor, preserves screen heading and ignores movement during tracking loss', async t => {
  const controller = { handedness: 'right', gripSpace: {}, gamepad: { axes: [0, 0] } };
  const session = Object.assign(new EventTarget(), { inputSources: [controller] });
  const globals = {
    document: { createElement: () => ({ getContext: () => ({}) }) },
    Image: class {},
    navigator: { xr: { requestSession: async (type, options) => {
      assert.equal(type, 'immersive-vr');
      assert.deepEqual(options.requiredFeatures, ['local-floor']);
      return session;
    } } },
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  const xr = createXR({ xr: { setSession: async () => {}, getReferenceSpace: () => ({}) } }, new Scene(), new Group());
  const player = createRun('transfer').player;
  const position = new Vector3(.4, 1.84, -3);
  const orientation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), .52);
  const pose = { transform: { position, orientation } };
  const frame = { getViewerPose: () => pose, getPose: () => pose };
  await xr.enter(() => {});
  xr.reset(.81);
  const sample = phase => xr.sample(frame, player, {}, phase);
  const paused = sample('paused');
  assert.ok(Math.abs(paused.yaw - .81) < 1e-8);
  assert.equal(xr.sync(player).view.position.y, 1.84);
  position.y = 1.09;
  assert.equal(sample('playing').eyeHeight, 1.09);
  assert.equal(xr.sync(player).view.position.y, 1.09);
  assert.equal(xr.sample({ getViewerPose: () => null }, player, {}, 'playing'), null);
  position.x += 1;
  const recovered = sample('playing');
  assert.equal(Math.hypot(recovered.roomX, recovered.roomZ), 0);
  controller.gamepad.axes[0] = 1;
  sample('playing');
  assert.ok(Math.abs(xr.orientation().yaw - .81 - Math.PI/6) < 1e-8);
  xr.finish();
  assert.equal(xr.active, null);
  assert.equal(xr.orientation(), null);
});

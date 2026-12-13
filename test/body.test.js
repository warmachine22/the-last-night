import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { createTorso, enterBody, gripTarget, handleSlot, leaveBody, slots, toggleHead } from '../src/body.js';
import { createRun, setLoot, STEP, stepRun } from '../src/simulation.js';
import { glintStrength } from '../src/salvage.js';

function standing(left = false) {
  const run = createRun('body', { populate: false });
  enterBody(run.player, left);
  return run;
}

const aim = { origin: { x: 0, y: 1.4, z: 0 }, ray: { x: 0, y: 0, z: -1 } };
const trigger = item => ({ item, aim, click: true });

test('each item can move between hands via its slot, with no duplication or forced replacement', () => {
  for (const left of [false, true]) {
    const p = standing(left).player;
    const main = left ? 'left' : 'right', other = left ? 'right' : 'left';
    assert.equal(p.body[main], 'pistol');
    assert.equal(p.body[other], 'lamp');
    assert.equal(handleSlot(p, other, 'flaregun'), false);
    assert.equal(handleSlot(p, main, 'pistol'), true);
    assert.equal(handleSlot(p, main, 'shotgun'), false);
    assert.ok(toggleHead(p, other));
    Object.assign(p.magazines, { carbine: 16, shotgun: 5, smg: 24 });
    for (const id of Object.keys(slots)) {
      assert.ok(handleSlot(p, main, id));
      assert.equal(handleSlot(p, other, id), false);
      assert.ok(handleSlot(p, main, id));
      assert.ok(handleSlot(p, other, id));
      assert.equal(p.weapon, id);
      assert.ok(handleSlot(p, other, id));
    }
    leaveBody(p);
    assert.equal(p.body, null);
    assert.equal(Object.keys(p.magazines).length, 5);
  }
});

test('a clipped lamp follows the item through storage and is recoverable in either hand', () => {
  const p = standing().player;
  assert.ok(handleSlot(p, 'left', 'clip'));
  assert.equal(p.body.mount, 'pistol');
  assert.equal(p.body.left, null);
  assert.ok(handleSlot(p, 'right', 'pistol'));
  assert.equal(toggleHead(p, 'right'), false);
  assert.ok(handleSlot(p, 'left', 'pistol'));
  assert.ok(handleSlot(p, 'right', 'clip'));
  assert.equal(p.body.right, 'lamp');
  assert.ok(handleSlot(p, 'right', 'head'));
  assert.ok(handleSlot(p, 'right', 'flaregun'));
  assert.equal(toggleHead(p, 'left'), false);
  assert.equal(p.body.mount, 'head');
});

test('standing targets scale with eye height, stay fixed during a downward glance and reject missing tracking', () => {
  const p = standing().player;
  handleSlot(p, 'left', 'head');
  handleSlot(p, 'right', 'pistol');
  Object.assign(p.magazines, { carbine: 16, shotgun: 5, smg: 24 });
  for (const height of [1.35, 1.65, 1.95]) {
    const view = { position: new Vector3(4, height, 2), quaternion: new Quaternion() };
    const torso = createTorso(), first = torso.update(view, STEP);
    view.quaternion.setFromAxisAngle(new Vector3(1,0,0), -1.35);
    const current = torso.update(view, STEP);
    assert.equal(gripTarget(p, 'left', {}, current, view.position), null);
    for (const [id, s] of Object.entries(first)) {
      for (const position of [s.reach, s.position].filter(Boolean)) {
        assert.equal(gripTarget(p, 'left', { left: { position } }, current, view.position), id);
      }
      assert.ok(s.position.distanceTo(current[id].position) < .05);
    }
    const temple = view.position.clone().add(new Vector3(.2, 0, -.05));
    assert.equal(gripTarget(p, 'right', { right: { position: temple } }, current, view.position), 'head');
  }
});

test('two triggers have separate shot events and cooldowns and cannot spill onto a different item', () => {
  const run = standing(), p = run.player;
  handleSlot(p, 'left', 'head');
  handleSlot(p, 'left', 'flaregun');
  const input = { actions: { left: trigger('flaregun'), right: trigger('pistol') } };
  const shots = stepRun(run, input).filter(e => e.type === 'shot');
  assert.deepEqual(shots.map(e => [e.hand, e.weapon]), [['left', 'flaregun'], ['right', 'pistol']]);
  assert.equal(p.magazines.pistol, 11);
  assert.equal(p.magazines.flaregun, 0);
  assert.equal(p.reload, null);
  assert.equal(run.signalFlares.length, 1);
  assert.ok(!stepRun(run, input).some(e => e.type === 'shot'));
  for (let i = 0; i < .3 / STEP; i++) stepRun(run);
  assert.ok(p.body.cooldowns.flaregun > 0);
  assert.equal(p.body.cooldowns.pistol, 0);
  stepRun(run, { actions: { right: trigger('flaregun') } });
  assert.equal(p.magazines.pistol, 11);
  stepRun(run, input);
  assert.equal(p.magazines.pistol, 10);
});

test('Quest reload requires a manual press and a free, tracked hand, and cancels if the hand fills', () => {
  const run = standing(), p = run.player;
  const command = { reload: true, bothTracked: true };
  p.ammo = 1;
  stepRun(run, { actions: { right: trigger('pistol') } });
  assert.equal(p.ammo, 0);
  assert.equal(p.reload, null);
  stepRun(run, command);
  assert.equal(p.reload, null);
  toggleHead(p, 'left');
  for (let i = 0; i < 1 / STEP; i++) stepRun(run);
  stepRun(run, { actions: { right: trigger('pistol') } });
  assert.equal(p.reload, null);
  stepRun(run, { ...command, braced: true });
  stepRun(run, { ...command, bothTracked: false });
  assert.equal(p.reload, null);
  stepRun(run, command);
  assert.ok(p.reload);
  handleSlot(p, 'left', 'flaregun');
  assert.equal(p.reload, null);
  stepRun(run, command);
  assert.equal(p.reload, null);
  handleSlot(p, 'left', 'flaregun');
  stepRun(run, command);
  for (let i = 0; i < 2 / STEP; i++) stepRun(run);
  assert.equal(p.magazines.pistol, 12);
  assert.equal(p.reserve, 48);
});

test('only a free hand can collect floor equipment, supplies still collect on contact', () => {
  const run = standing(), p = run.player;
  setLoot(run, 'shotgun', p.x, p.z);
  setLoot(run, 'ammo', p.x, p.z);
  stepRun(run, { pickupHand: 'left', interact: true });
  assert.equal(p.reserve, 66);
  assert.equal(p.magazines.shotgun, undefined);
  toggleHead(p, 'right');
  stepRun(run, { pickupHand: 'right' });
  stepRun(run, { pickupHand: 'left', braced: true });
  assert.equal(p.magazines.shotgun, undefined);
  const pickup = stepRun(run, { pickupHand: 'left' }).find(e => e.type === 'pickup');
  assert.equal(pickup.hand, 'left');
  assert.equal(p.body.left, 'shotgun');
  assert.equal(p.body.right, 'pistol');
  assert.equal(run.offer, null);
});

test('floor reflections need a clear path and a live beam within range and angle', () => {
  const beam = { ...aim, range: 4, angle: .3 };
  const point = { x: 0, y: 1.4, z: -3 };
  const world = { clear: () => true };
  assert.ok(glintStrength(world, beam, point, 0, 0) > 0);
  assert.equal(glintStrength(world, null, point, 0, 0), 0);
  assert.equal(glintStrength(world, beam, { ...point, x: 2 }, 0, 0), 0);
  assert.equal(glintStrength(world, beam, { ...point, z: -5 }, 0, 0), 0);
  assert.equal(glintStrength({ clear: () => false }, beam, point, 0, 0), 0);
});

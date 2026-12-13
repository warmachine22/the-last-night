import test from 'node:test';
import assert from 'node:assert/strict';
import { createShakeDetector, lampPower, runtime, stepBattery } from '../src/flashlight.js';
import { createRun, setLoot, STEP, stepRun } from '../src/simulation.js';
import { enterBody, handleSlot, toggleClip } from '../src/body.js';

test('26 to 32 seconds of runtime, no free refill, no drain while unavailable', () => {
  for (const cells of [0, 1, 2]) {
    const run = createRun('runtime', { populate: false }), p = run.player;
    p.battery = .5;
    for (let i = 0; i < cells; i++) setLoot(run, 'battery', p.x, p.z);
    stepRun(run, { lampUnavailable: true });
    assert.equal(p.battery, .5);
    assert.equal(runtime(p), 26 + 3 * cells);
    for (let i = 0; i < 10; i++) stepRun(run, { shake: true });
    assert.ok(Math.abs(p.battery - (1 - STEP / runtime(p))) < 1e-6);
    p.battery = 1;
    for (let i = 0; i < runtime(p) / STEP - 1; i++) stepBattery(p, {}, STEP);
    assert.ok(p.battery > 0);
    stepBattery(p, {}, STEP);
    assert.equal(p.battery, 0);
    stepBattery(p, { shake: true }, STEP);
    assert.ok(Math.abs(p.battery * runtime(p) - (2.6 - STEP)) < 1e-6);
  }
});

test('a stowed or untracked carrier cannot light, drain or recharge the cell', () => {
  const run = createRun('carrier', { populate: false }), p = run.player;
  const lamp = { origin: { x: 0, y: 1, z: 0 }, ray: { x: 0, y: 0, z: -1 } };
  enterBody(p, false);
  toggleClip(p);
  p.battery = .4;
  stepRun(run, { lamp, shake: true, lampUnavailable: true });
  assert.equal(run.beam, null);
  assert.equal(p.battery, .4);
  handleSlot(p, 'right', 'pistol');
  stepRun(run, { lamp, shake: true });
  assert.equal(run.beam, null);
  assert.equal(p.battery, .4);
  handleSlot(p, 'left', 'pistol');
  stepRun(run, { lamp, shake: true });
  assert.ok(run.beam && p.battery > .4);
});

test('flicker is limited to the last fifth and suppressed with Reduced flashes', () => {
  const samples = (charge, reduced) => new Set(Array.from({ length: 180 }, (_, i) => lampPower(charge, i * STEP, reduced)));
  assert.deepEqual(samples(.2), new Set([1]));
  assert.ok(samples(.12).size > 5);
  assert.equal(samples(.12, true).size, 1);
  assert.ok(lampPower(.01, 0) < lampPower(.1, 0));
  assert.deepEqual(samples(0), new Set([0]));
});

const head = { x: 0, y: 1.65, z: 0 };
const hand = x => ({ x, y: 1.15, z: -.4 });
test('rhythmic shakes register at multiple frame rates and on either axis', () => {
  for (const hz of [30, 60, 72, 90, 120]) {
    for (const axis of ['x', 'y', 'z']) {
      const d = createShakeDetector();
      let count = 0;
      for (let i = 0; i < 2 * hz; i++) {
        const grip = hand(0);
        grip[axis] += .055 * Math.sin(2 * Math.PI * 2.5 * i / hz);
        count += d.sample('left:lamp', grip, head, 1 / hz);
      }
      assert.ok(count >= 6 && count <= 10, [hz, axis, count].join(' '));
    }
  }
});

test('walking, jitter, isolated reaches, slow sweeps and tracking loss give no charge', () => {
  const d = createShakeDetector(), dt = 1 / 72;
  for (let i = 0; i < 360; i++) {
    const sway = Math.sin(i * dt * 12) * .08, x = i * dt;
    const grip = { x: x + .005 * Math.cos(i), y: 1 + sway, z: .25 * Math.sin(x * .8) };
    assert.equal(d.sample('left', grip, { ...head, x, y: head.y + sway }, dt), false);
  }
  for (const interrupt of [
    () => d.sample(null, null, head, dt),
    () => d.sample('left', hand(.2), head, .3),
    () => d.sample('right', hand(.2), head, dt),
    () => d.sample('left', hand(1.6), head, dt),
  ]) {
    d.reset();
    for (let i = 0; i < 4; i++) {
      for (const x of [.2, .24, .28, .24, .2]) assert.equal(d.sample('left', hand(x), head, dt), false);
      assert.equal(interrupt(), false);
    }
  }
});

test('mode changes alternate between two working beams, including after depletion and recharge', () => {
  const run = createRun('two-beams', { populate: false });
  const lamp = { origin: { x: 0, y: 1.4, z: 0 }, ray: { x: 0, y: 0, z: -1 } };
  assert.equal(run.startingPower, 2);
  const p = run.player;
  stepRun(run, { lamp });
  const wide = run.beam;
  assert.equal(wide.range, 6.8);
  assert.ok(wide.intensity > 39);
  for (let i = 0; i < 12; i++) {
    const events = stepRun(run, { lamp, toggleBeam: true });
    const expected = i % 2 ? 'wide' : 'focus';
    assert.equal(p.beamMode, expected);
    assert.equal(events.find(e => e.type === 'light').mode, expected);
    assert.ok(run.beam && run.beam.power > 0);
    if (expected === 'wide') assert.deepEqual(run.beam, wide);
    else {
      assert.equal(run.beam.range, 9.2);
      assert.ok(run.beam.angle < wide.angle);
      assert.ok(run.beam.intensity > wide.intensity);
    }
  }
  p.battery = 0;
  stepRun(run, { lamp, toggleBeam: true });
  assert.equal(run.beam, null);
  stepRun(run, { lamp, shake: true });
  assert.equal(run.beam.range, 9.2);
  assert.ok(p.battery > 0 && p.battery < .2);
});

test('six increasing power levels work on all starts with identical drain for either beam', () => {
  const lamp = { origin: { x: 0, y: 1.4, z: 0 }, ray: { x: 0, y: 0, z: -1 } };
  for (const startingWave of [1, 40]) {
    let previous;
    for (let startingPower = 1; startingPower <= 6; startingPower++) {
      const run = createRun('power', { startingPower, startingWave });
      assert.equal(run.startingPower, startingPower);
      const duration = startingWave > 1 ? 32 : 26;
      stepRun(run, { lamp });
      const wide = run.beam;
      stepRun(run, { lamp, toggleBeam: true });
      const focus = run.beam;
      assert.ok(focus.angle < wide.angle && focus.range > wide.range && focus.intensity > wide.intensity);
      if (previous) {
        assert.ok(wide.range > previous.wide.range && wide.intensity > previous.wide.intensity);
        assert.ok(focus.range > previous.focus.range && focus.intensity > previous.focus.intensity);
      } else {
        assert.equal(wide.range, 5.8);
        assert.equal(wide.intensity, 39);
      }
      assert.ok(Math.abs(run.player.battery - (1 - 2 * STEP / duration)) < 1e-7);
      previous = { wide, focus };
    }
  }
});

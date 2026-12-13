import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_SIZES } from '../src/difficulty.js';
import {
  circuitPower,
  DIG_TIME,
  ESCAPE_RADIUS,
  groundWarning,
  pointedSwitch,
  SEARCH_TIME,
  stepGround,
} from '../src/encounters.js';
import { createRun, stepRun, STEP } from '../src/simulation.js';
import { distance } from '../src/world.js';

function isolated(seed = 'dig', arenaSize = 'grand') {
  const run = createRun(seed, { arenaSize });
  // Hold the gates so an ordinary attack cannot end the movement test.
  run.wave.burstTimer = Infinity;
  return run;
}

function advance(run, seconds, input = {}) {
  const events = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) events.push(...stepRun(run, input));
  return events;
}

test('digging gives 25 full seconds of warning, survives a shift and ends the run once', () => {
  const run = isolated();
  run.player.armor = 3;
  assert.ok(!advance(run, SEARCH_TIME - STEP).some((e) => e.type === 'dig'));
  const start = stepRun(run);
  const dig = run.ground.dig;
  assert.ok(start.some((e) => e.type === 'dig' && e.beat === 0));
  assert.ok(distance(dig, run.player) <= 0.9);
  assert.match(groundWarning(run), /Digging/);
  const events = advance(run, DIG_TIME - STEP);
  assert.ok(events.some((e) => e.type === 'earthShift'));
  assert.ok(events.filter((e) => e.type === 'dig').length > 12);
  assert.equal(run.ground.dig, dig);
  assert.ok(!run.world.blocks(dig.x, dig.z, 0.45));
  assert.equal(run.status, 'playing');
  assert.match(groundWarning(run), /1s/);
  assert.equal(stepRun(run).filter((e) => e.type === 'death').length, 1);
  assert.equal(run.status, 'dead');
  assert.equal(run.death.kind, 'buried');
  assert.ok(Math.abs(run.time - 40) < 1e-6);
  assert.deepEqual(advance(run, 1), []);
  assert.equal(run.roster.length, 0);
  assert.equal(run.player.kills, 0);
});

test('the warning tracks a small path across tiles and ignores facing and head height', () => {
  for (const loop of [true, false]) {
    const run = isolated();
    for (let i = 1; i <= 40 / STEP; i++) {
      const t = (run.time = i * STEP);
      Object.assign(run.player, {
        x: 2 * Math.sin(t),
        z: loop ? 2 * Math.cos(t) : 0.2 * Math.cos(t * 3),
        yaw: t * 4,
        eyeHeight: 1.55 + 0.25 * Math.cos(t),
      });
      stepGround(run);
    }
    assert.equal(run.status, 'dead');
    assert.ok(distance(run.ground.dig.center, { x: 0, z: 0 }) < 0.04);
  }
});

test('covering ground prevents a warning, and escaping on the deadline cancels it', () => {
  const walker = isolated();
  for (let i = 0; i < 60 / STEP; i++) {
    walker.time += STEP;
    walker.player.x = Math.sin(walker.time * 0.4) * 5;
    stepGround(walker);
  }
  assert.equal(walker.ground.dig, null);
  for (const controls of ['stick', 'room']) {
    const run = isolated();
    advance(run, SEARCH_TIME + DIG_TIME - STEP);
    const p = run.player;
    const dest = run.world.arena.tiles.find(
      (t) => !t.solid && distance(p, t) > 3 && run.world.clearWalk(p, t, 0.27),
    );
    const x = dest.x / distance(p, dest),
      z = dest.z / distance(p, dest);
    p.x = (ESCAPE_RADIUS - 0.04) * x;
    p.z = (ESCAPE_RADIUS - 0.04) * z;
    const events = stepRun(
      run,
      controls === 'stick' ? { moveX: x, moveZ: z } : { roomX: 0.08 * x, roomZ: 0.08 * z },
    );
    assert.ok(events.some((e) => e.type === 'digEscape'));
    assert.equal(groundWarning(run), '');
    assert.equal(run.status, 'playing');
    assert.ok(!advance(run, SEARCH_TIME).some((e) => e.type === 'dig'));
    assert.ok(advance(run, 2).some((e) => e.type === 'dig'));
  }
});

function aimAt(run, c) {
  const { x, z } = c.approach;
  const origin = { x, y: run.player.eyeHeight, z };
  const delta = [c.x - x, c.y - origin.y, c.z - z];
  const [dx, dy, dz] = delta.map((v) => v / Math.hypot(...delta));
  Object.assign(run.player, { x, z });
  return { origin, ray: { x: dx, y: dy, z: dz } };
}

test('seeded switches are on reachable faces and redeal after each shift at every size', () => {
  for (const key of Object.keys(ARENA_SIZES)) {
    const run = isolated('breaker', key);
    const sites = (run) => run.switches.map((c) => [c.x, c.z, c.lamp, c.mode, c.duration]);
    assert.deepEqual(sites(run), sites(isolated('breaker', key)));
    if (key === 'grand') assert.ok([3, 4].includes(run.switches.length));
    if (key === 'vast') assert.ok([7, 9].includes(run.switches.length));
    const initial = run.switches;
    run.time = 29.99;
    stepRun(run);
    assert.notEqual(initial, run.switches);
    assert.ok(run.switches.length);
    assert.equal(pointedSwitch(run, aimAt(run, run.switches[0])), null);
    advance(run, 2);
    for (const c of run.switches) {
      assert.ok(c.tile.solid && c.tile.height > 4);
      const aim = aimAt(run, c);
      assert.ok(!run.world.blocks(aim.origin.x, aim.origin.z, 0.27));
      assert.equal(pointedSwitch(run, aim), c);
      assert.equal(pointedSwitch(run, { ...aim, ray: { x: 0, y: -1, z: 0 } }), null);
      run.player.x = c.x - c.nx * 1.3;
      run.player.z = c.z - c.nz * 1.3;
      assert.equal(pointedSwitch(run, aim), null);
      run.player.x = c.x + c.nx * 4;
      run.player.z = c.z + c.nz * 4;
      assert.equal(pointedSwitch(run, aim), null);
    }
    stepRun(run, { panelClick: initial[0] });
    assert.ok(run.switches.every((c) => c.start == null));
  }
});

test('wall lights pick distinct open patches to either side or behind the player in each layout', () => {
  for (const key of Object.keys(ARENA_SIZES)) {
    const directions = new Set();
    for (let i = 0; i < 12; i++) {
      const run = isolated('wiring-' + i, key);
      for (let layout = 0; layout < 3; layout++) {
        if (layout) {
          run.time = run.arenaShift.nextAt - 0.01;
          advance(run, 2);
        }
        assert.ok(run.switches.length);
        for (const c of run.switches) {
          const lamp = c.lamp;
          assert.ok(distance(c, lamp) >= 2 && distance(c, lamp) <= 5.5);
          assert.ok(!run.world.blocks(lamp.x, lamp.z, 0.6));
          assert.ok(run.world.clearWalk(c.approach, lamp, 0.3));
          assert.ok(run.world.arena.faces.every(f => distance(f.ceilingLamp, lamp) >= 1.6));
          for (const other of run.switches) {
            assert.ok(distance(lamp, other) >= 2);
            if (other !== c) assert.ok(distance(lamp, other.lamp) >= 2.8);
          }
          directions.add(Math.sign((lamp.x - c.x) * c.nz - (lamp.z - c.z) * c.nx));
        }
      }
    }
    assert.equal(directions.size, 3, key);
  }
});

test('click, E and controller presses share one-use batteries and two light slots', () => {
  const run = isolated('breaker');
  const [a, b, c] = run.switches;
  const aim = aimAt(run, a);
  const first = stepRun(run, { aim, fire: true, fireHeld: true });
  assert.ok(first.some((e) => e.type === 'powerOn' && distance(e, a) === 0));
  assert.equal(run.metrics.shots, 0);
  assert.equal(run.panelTarget, a);
  assert.ok(stepRun(run, { aim }).some((e) => e.type === 'powerBuzz' && distance(e, a.lamp) === 0));
  assert.ok(a.remaining < 1);
  stepRun(run, { aim: aimAt(run, b), interact: true });
  const third = stepRun(run, { panelRays: [aimAt(run, c)], panelClick: c });
  assert.ok(third.some((e) => e.type === 'powerOff' && distance(e, a.lamp) === 0));
  assert.equal(a.remaining, 0);
  assert.ok(b.start && c.start);
  const again = stepRun(run, { aim: aimAt(run, a), interact: true });
  assert.ok(!again.some((e) => e.type === 'powerOn'));
  assert.equal(circuitPower(a, run.time + 0.5, false), 0);
  assert.equal(advance(run, 21).filter((e) => e.type === 'powerOff').length, 2);
  assert.equal(b.remaining + c.remaining, 0);
});

test('faulty circuits flicker, reduced flashes smooths their output and all batteries die', () => {
  for (const mode of ['steady', 'fading', 'unstable', 'weak']) {
    const c = { start: 1, mode, remaining: 1, duration: 10, seed: 7 };
    const normal = [],
      calm = [];
    for (let i = 1; i < 80; i++) {
      normal.push(circuitPower(c, 1.3 + i / 10, false));
      calm.push(circuitPower(c, 1.3 + i / 10, true));
    }
    assert.equal(normal.includes(0), ['unstable', 'weak'].includes(mode));
    assert.ok(calm.every((value, i) => value > 0 && (!i || value <= calm[i - 1])));
    assert.equal(circuitPower(c, 11, true), 0);
    assert.equal(circuitPower(c, 11, false), 0);
  }
});

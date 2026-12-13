import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_SIZES } from '../src/difficulty.js';
import { createRun, STEP, stepRun, waveProfile } from '../src/simulation.js';
import { distance } from '../src/world.js';

test('a lone shambler has an audible approach before the first shift, in every size', () => {
  for (const arenaSize of Object.keys(ARENA_SIZES)) {
    const run = createRun('footsteps', { arenaSize });
    run.player.protection = 60;
    run.ground.next = Infinity; // Keep the observer at the center for the full approach.
    let gate, voice, foot, windup;
    for (let i = 0; i < 36 / STEP; i++) {
      for (const ev of stepRun(run)) {
        if (ev.type === 'doorBurst') {
          assert.equal(gate, undefined);
          assert.ok(Math.abs(run.time - 9) < STEP);
          assert.equal(ev.count, 1);
          const face = run.world.arena.faces[ev.doors[0]];
          assert.ok(Math.abs(face.nx) > .5);
          gate = run.time;
        }
        if (ev.type === 'voice' || ev.type === 'footfall') {
          assert.equal(ev.kind, 'shambler');
          assert.equal(ev.opening, true);
          assert.ok(distance(ev, run.enemies[0]) < .1);
          if (ev.type === 'voice') voice ??= run.time;
          else foot ??= run.time;
        }
        if (ev.type === 'windup') windup ??= run.time;
      }
      assert.equal(run.roster.length, run.time + 1e-6 < 9 ? 0 : 1);
    }
    // The optional 60 m room has another ten metres of approach.
    if (arenaSize === 'vast') {
      for (let i = 0; i < 20 / STEP && !windup; i++) {
        for (const ev of stepRun(run)) if (ev.type === 'windup') windup = run.time;
      }
    }
    assert.ok(voice > gate + .85 && voice < gate + 1.2);
    assert.ok(foot < windup - 3 && voice < windup - 3);
  }
});

test('a missed first cell grants a little more time, without stalling the gates', () => {
  function timings(takeCell) {
    const run = createRun('salvage');
    run.ground.next = Infinity; // Isolate the gate schedule with a stationary observer.
    run.player.protection = 100;
    const gates = [];
    for (let i = 0; i < 75 / STEP; i++) {
      for (const event of stepRun(run)) {
        if (event.kind === 'battery' && event.type === 'supply' && takeCell) {
          run.player.x = event.x;
          run.player.z = event.z;
        }
        if (event.type === 'doorBurst') {
          assert.equal(event.count, 1);
          gates.push(run.time);
        }
      }
      if (run.time < 60) assert.ok(run.enemies.length <= 2);
    }
    assert.equal(run.player.upgrades.battery > 0, takeCell);
    assert.equal(gates.length, 3);
    return gates;
  }
  const taken = timings(true), missed = timings(false);
  assert.ok(taken[1] >= 36 - STEP && missed[1] >= 39 - STEP);
  assert.ok(missed[1] - taken[1] >= 3 - STEP);
  assert.deepEqual(timings(false), missed);
});

test('fast clears still get two waves of single shamblers with time to listen', () => {
  for (const seed of ['night', 'hurry', 'echo', 'shifts']) {
    const run = createRun(seed);
    run.ground.next = Infinity; // Isolate the gate schedule with a stationary observer.
    const gates = [], cast = [];
    while (run.status === 'playing' && run.wave.number < 3 && run.time < 160) {
      const events = stepRun(run);
      for (const event of events.filter(e => e.type === 'doorBurst')) {
        assert.equal(event.count, 1);
        assert.ok(run.arenaShift.nextAt - run.time > 3 && !run.arenaShift.moving);
        gates.push(run.time);
      }
      for (const enemy of run.enemies) {
        cast.push(enemy.kind);
        enemy.dead = true;
      }
    }
    assert.equal(run.wave.number, 3);
    assert.deepEqual(cast, Array(7).fill('shambler'));
    assert.ok(gates[1] >= 32 - STEP);
    for (let i = 1; i < gates.length; i++) {
      const minimum = i === 3 ? 6 : gates[i - 1] < 60 ? 11 : 8;
      assert.ok(gates[i] - gates[i - 1] >= minimum - STEP);
    }
  }
  assert.deepEqual([1, 2, 3, 4, 5].map(n => waveProfile(n).total), [3, 4, 5, 6, 7]);
});

test('first cells remain accessible from tight positions near the perimeter', () => {
  for (const [arenaSize, seed] of [['compact', 25], ['compact', 40], ['compact', 61], ['spacious', 128], ['spacious', 139]]) {
    const run = createRun('celltest:' + seed, { arenaSize });
    const [spot] = run.world.arena.openFloorPoints(20);
    Object.assign(run.player, { x: spot.x, z: spot.z, yaw: seed * Math.PI / 6 });
    run.nextRelief = 0;
    const cell = stepRun(run).find(e => e.type === 'supply');
    assert.equal(cell.kind, 'battery');
    assert.ok(distance(cell, run.player) > 1.5 && distance(cell, run.player) < 5);
    assert.ok(!run.world.blocks(cell.x, cell.z, .28));
    assert.ok(run.world.clearWalk(run.player, cell, .28));
  }
});

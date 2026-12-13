import assert from 'node:assert/strict';
import test from 'node:test';
import { CAST, ROOMS } from '../src/night.js';
import { debuts, familyWeights, paceAt, restDuration } from '../src/progression.js';
import { addEnemy, createRun, setLoot, STEP, stepRun } from '../src/simulation.js';

test('room effects respect the opening and ordinary infected remain in the mix', () => {
  for (const room of ROOMS) {
    assert.deepEqual(familyWeights(debuts.shrieker - 1, room), { shambler: 1, shrieker: 0, brute: 0 });
    assert.equal(familyWeights(debuts.brute - 1, room).brute, 0);
    for (const time of [420, 720, 1500, 3600, 7200]) {
      const { shambler, shrieker, brute } = familyWeights(time, room);
      assert.ok(shambler >= .36 && shrieker > 0 && brute > 0);
      assert.ok(Math.abs(shambler + shrieker + brute - 1) < 1e-6);
    }
  }
  const clocks = [0, 72, 110, 300, 480, 720, 1080, 1500, 3000];
  assert.deepEqual(clocks.map(t => paceAt(t).active), [2, 3, 4, 7, 9, 11, 15, 18, 18]);
  assert.deepEqual(clocks.map(t => paceAt(t).group), [1, 1, 1, 2, 3, 3, 4, 5, 5]);
});

test('even instant clears respect solo debuts, unpredictable quiet and the independent shift clock', () => {
  const run = createRun('dread');
  run.ground.next = Infinity; // Isolate the gate schedule with a stationary observer.
  const seen = new Set(), patterns = new Set();
  let rest, returns = 0;
  for (let i = 0; i < 960 / STEP; i++) {
    const events = stepRun(run);
    patterns.add(run.pacing.pattern);
    if (run.pacing.quiet) {
      assert.equal(run.enemies.length, 0);
      assert.ok(!events.some(e => e.type === 'doorBurst' || e.type === 'supply'));
    }
    for (const e of events) {
      if (e.type === 'waveClear' && e.quiet) {
        assert.ok(run.time >= 240);
        rest = run.time;
      }
      if (e.type !== 'doorBurst') continue;
      assert.ok(e.count <= paceAt(run.time).group);
      if (rest) {
        assert.ok(run.time - rest >= 12);
        assert.equal(e.count, 1);
        assert.ok(e.opening);
        returns++;
        rest = undefined;
      }
      for (const z of run.enemies) {
        assert.ok(run.time >= debuts[z.appearance]);
        if (!seen.has(z.appearance) && debuts[z.appearance]) assert.equal(e.count, 1);
        seen.add(z.appearance);
        z.dead = true;
      }
    }
  }
  assert.equal(run.arenaShift.version, 32);
  assert.deepEqual(seen, new Set(Object.keys(CAST)));
  assert.deepEqual(patterns, new Set(['hunt', 'trail', 'crossing', 'pack']));
  assert.ok(returns >= 2);
});

test('a quiet clear near a shift leaves time for the walls to settle', () => {
  const run = createRun('quiet');
  run.time = 355;
  run.arenaShift.nextAt = 360;
  run.pacing.nextQuiet = 350;
  const duration = restDuration(run);
  assert.ok(duration >= 5 + 1.6 + 12 && duration <= 5 + 1.6 + 17);
  assert.equal(run.pacing.quiet, true);
  assert.ok(run.pacing.nextQuiet >= run.time + duration + 130);
});

function lateRun(pattern) {
  const run = createRun(pattern);
  run.time = 3000;
  run.arenaShift.nextAt = 3030;
  Object.assign(run.wave, { number: 30, total: 48, burstTimer: 0 });
  Object.assign(run.pacing, { pattern, debut: Object.values(debuts).filter(t => t > 0).length });
  return run;
}

test('opposite gates, neighbouring packs and single-file trails use distinct approaches', () => {
  const gates = run => stepRun(run).find(e => e.type === 'doorBurst').doors;
  const crossing = gates(lateRun('crossing'));
  assert.equal(crossing.length, 2);
  assert.equal(Math.abs(crossing[1] - crossing[0]), 3);
  const pack = gates(lateRun('pack'));
  assert.ok(pack.length >= 4);
  for (let i = 1; i < pack.length; i++) assert.equal(pack[i], (pack[i - 1] + 1) % 6);
  const trail = lateRun('trail');
  const first = gates(trail);
  assert.equal(first.length, 1);
  trail.wave.burstTimer = 0;
  assert.deepEqual(gates(trail), first);
});

test('overtime resets when the player is still clearing the last group', () => {
  const run = lateRun('hunt');
  run.wave.spawned = run.wave.total;
  run.wave.reinforceAt = run.time;
  const one = addEnemy(run, 'shambler', 0, -2);
  const two = addEnemy(run, 'shambler', 0, 2);
  one.dead = true;
  assert.ok(!stepRun(run).some(e => e.type === 'doorBurst'));
  assert.ok(run.wave.reinforceAt >= run.time + 18);
  two.dead = true;
  assert.ok(stepRun(run).some(e => e.type === 'waveClear'));
});

test('a stockpile of spare lenses cannot skip a stage, and testing presets still work', () => {
  const run = createRun('optics');
  for (const [time, level] of [[34, 1], [149, 1], [150, 2], [329, 2], [330, 3]]) {
    run.time = time;
    run.arenaShift.nextAt = time + 30;
    for (let i = 0; i < 3; i++) setLoot(run, 'light', run.player.x, run.player.z);
    stepRun(run);
    assert.equal(run.player.upgrades.light, level);
  }
  const preset = createRun('optics', { startingLight: 3 });
  stepRun(preset);
  assert.equal(preset.player.upgrades.light, 3);
});

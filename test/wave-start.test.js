import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_SIZES } from '../src/difficulty.js';
import { nightTime, pressure } from '../src/night.js';
import { debuts, gateLimit, paceAt, START_WAVES } from '../src/progression.js';
import { createRun, GUNS, inventorySnapshot, MAX_LENS_UPGRADES, STEP, stepRun, waveProfile } from '../src/simulation.js';
import { recordRun } from '../src/records.js';

test('each test wave starts with full gear, a clear floor and the matching threat level', () => {
  assert.deepEqual(START_WAVES, [1, 5, 10, 15, 20, 25, 30, 35, 40]);
  let previous = 0;
  for (const startingWave of START_WAVES.slice(1)) {
    const run = createRun('test-kit', { startingWave });
    const profile = waveProfile(startingWave);
    const p = run.player;
    assert.equal(run.wave.number, startingWave);
    assert.equal(run.wave.total, profile.total);
    assert.equal(run.wave.spawned, 0);
    assert.equal(inventorySnapshot(run).time, 0);
    assert.equal(p.kills, 0);
    assert.equal(run.loot.length, 0);
    assert.equal(p.armor, 1);
    assert.equal(p.reserve, 300);
    assert.equal(p.flares, 36);
    assert.equal(p.upgrades.light, MAX_LENS_UPGRADES);
    for (const [id, gun] of Object.entries(GUNS)) assert.equal(p.magazines[id], gun.capacities[0]);
    assert.ok(nightTime(run) > previous);
    previous = nightTime(run);
    assert.equal(run.pacing.debut, Object.values(debuts).filter(t => t > 0 && t <= previous).length);
    assert.equal(gateLimit(run), paceAt(previous).active);
    assert.equal(pressure(run), pressure({ time: previous, wave: run.wave }));
    assert.ok(run.pacing.pattern);
    const initial = run.arenaShift.version;
    assert.ok(initial > 0);
    assert.equal(run.arenaShift.nextAt, 30);
    let firstGate;
    for (let i = 0; i < 1 / STEP; i++) {
      for (const e of stepRun(run)) {
        assert.ok(!['earthShift', 'shiftWarning', 'supply', 'dig', 'waveClear'].includes(e.type));
        if (e.type === 'doorBurst') {
          assert.equal(e.opening, false);
          firstGate ??= run.time;
        }
      }
    }
    assert.ok(Math.abs(firstGate - .5) < STEP);
    assert.ok(run.roster.length > 0);
    for (const zombie of run.roster) {
      assert.equal(zombie.maxHp, profile.hp[zombie.kind]);
      assert.equal(zombie.waveSpeed, profile.speedScale);
    }
    assert.deepEqual(recordRun(run, 'test', 'ABC'), { testing: true, saved: false, place: 0 });
  }
});

test('wave tests preserve brighter presets and never grant equipment for invalid or normal starts', () => {
  for (const startingLight of [0, 1, 2, 3, 4, 5]) {
    const testRun = createRun('light', { startingLight, startingWave: 5 });
    assert.equal(testRun.startingLight, Math.max(3, startingLight));
    assert.equal(testRun.player.upgrades.light, testRun.startingLight);
    assert.equal(createRun('normal', { startingLight }).startingLight, startingLight);
  }
  for (const startingWave of [undefined, null, 1, '40', -5, 0, 3, 5.5, 45, Infinity]) {
    const run = createRun('fallback', { startingWave });
    assert.equal(run.startingWave, 1);
    assert.equal(run.wave.number, 1);
    assert.equal(nightTime(run), 0);
    assert.equal(run.arenaShift.version, 0);
    assert.equal(run.player.armor, 0);
    assert.equal(run.player.upgrades.light, 0);
    assert.deepEqual(run.player.magazines, { pistol: 12, flaregun: 1 });
  }
});

test('jumping preserves the spawn clearance for every arena size and generates a repeatable room', () => {
  for (const arenaSize of Object.keys(ARENA_SIZES)) {
    for (const startingWave of START_WAVES.slice(1)) {
      const run = createRun('start-layout', { arenaSize, startingWave });
      const arena = run.world.arena;
      assert.ok(arena.tiles.every(t => t.targetHeight === t.height));
      assert.ok(!arena.blocks(0, 0, arena.cellSize));
      const again = createRun('start-layout', { arenaSize, startingWave });
      assert.equal(run.arenaShift.room, again.arenaShift.room);
      assert.equal(run.pacing.pattern, again.pacing.pattern);
      assert.deepEqual(arena.tiles.map(t => t.height), again.world.arena.tiles.map(t => t.height));
    }
  }
});

test('wave 40 reaches late pressure, with fresh digging and shift clocks and no excess live enemies', () => {
  const run = createRun('test', { startingWave: 40 });
  run.player.protection = 60;
  const initial = run.arenaShift.version;
  let dig, shift, max = 0;
  for (let i = 0; i < 31 / STEP; i++) {
    for (const e of stepRun(run)) {
      if (e.type === 'dig') dig ??= run.time;
      if (e.type === 'earthShift') shift ??= run.time;
      if (e.type === 'supply') assert.notEqual(e.kind, 'light');
    }
    max = Math.max(max, run.roster.length);
  }
  assert.equal(max, 18);
  assert.ok(Math.abs(dig - 15) < STEP);
  assert.ok(Math.abs(shift - 30) < STEP);
  assert.equal(run.arenaShift.version, initial + 1);
});

test('clearing a test wave continues the same run and remains unranked past the jump menu limit', () => {
  const run = createRun('beyond', { startingWave: 40 });
  run.ground.next = Infinity;
  while (run.time < 140 && run.wave.number === 40) {
    stepRun(run);
    for (const e of run.roster) e.dead = true;
  }
  assert.equal(run.wave.number, 41);
  assert.equal(run.startingWave, 40);
  assert.equal(recordRun(run, 'late', 'ABC').testing, true);
});

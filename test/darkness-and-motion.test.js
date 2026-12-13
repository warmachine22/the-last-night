import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { addEnemy, beamSettings, createRun, inBeam, setLoot, STEP, stepRun, UPGRADES } from '../src/simulation.js';
import { enemyMotion, solvedEnemyPose } from '../src/enemy-motion.js';
import { GAITS, WALKS, SPRINTS } from '../src/gaits.js';
import { CAST, ceilingPower, OUTFITS, ROOMS } from '../src/night.js';
import { ARENA_SIZES } from '../src/difficulty.js';
import { distance } from '../src/world.js';

const lamp = { origin: { x: 0, y: 1.4, z: 0 }, ray: { x: 0, y: 0, z: -1 } };

test('the opening stays dark, ceiling circuits are mostly off and Reduced flashes is steady', () => {
  for (const room of ROOMS) {
    const shift = { room, circuit: 3, version: 1 };
    for (let rank = 0; rank < 6; rank++) {
      let lit = 0;
      for (let i = 0; i < 900; i++) {
        const t = i * STEP;
        assert.equal(ceilingPower({ ...shift, version: 0 }, t, rank), 0);
        assert.equal(ceilingPower(shift, t, rank, true), ceilingPower(shift, 0, rank, true));
        if (ceilingPower(shift, t, rank) > 0) lit++;
      }
      assert.ok(lit < 900 * 0.2);
      assert.equal(lit > 0, rank < room.lights && rank < 2);
    }
  }
});

test('the beam cannot find a target three metres away until the first optics pickup', () => {
  const run = createRun('night', { populate: false });
  const target = { x: 0, y: 1.4, z: -3 };
  const ranges = [
    [1.65, 2],
    [3.4, 4.5],
    [5.8, 7.5],
    [9, 12],
  ];
  let intensity = 0;
  for (const [level, [wide, focus]] of ranges.entries()) {
    if (level) setLoot(run, 'light', 0, 0);
    stepRun(run, { lamp });
    assert.equal(run.beam.range, wide);
    assert.ok(run.beam.powerScale > intensity);
    intensity = run.beam.powerScale;
    assert.equal(inBeam(run.world, run.beam, target), level > 0);
    stepRun(run, { lamp, toggleBeam: true });
    assert.equal(run.beam.range, focus);
    assert.equal(inBeam(run.world, run.beam, target), level > 0);
    stepRun(run, { lamp, toggleBeam: true });
    assert.equal(run.beam, null);
    stepRun(run, { lamp, toggleBeam: true });
  }
  setLoot(run, 'light', 0, 0);
  stepRun(run, { lamp });
  assert.equal(run.player.upgrades.light, UPGRADES.light.cap);
  assert.equal(beamSettings('wide', createRun(run.seed)).range, 1.65);
});

test('all starting flashlight levels select real optics and leave earned upgrades in the current run', () => {
  for (const [level, [wide, focus]] of [[1.65, 2], [3.4, 4.5], [5.8, 7.5], [9, 12]].entries()) {
    const options = { startingLight: level, populate: false };
    const run = createRun('night', options);
    assert.equal(run.startingLight, level);
    assert.equal(run.metrics.upgrades, 0);
    assert.equal(beamSettings('wide', run).range, wide);
    assert.equal(beamSettings('focus', run).range, focus);
    setLoot(run, 'light', 0, 0);
    stepRun(run, { lamp });
    assert.equal(run.player.upgrades.light, Math.min(3, level + 1));
    assert.equal(run.metrics.upgrades, level === 3 ? 0 : 1);
    assert.equal(run.startingLight, level);
    assert.equal(createRun(run.seed, options).player.upgrades.light, level);
  }
});

test('maximum starting optics leave the first supply slot open for a different upgrade', () => {
  const run = createRun('night', { startingLight: 3 });
  run.nextRelief = 0;
  const drop = stepRun(run).find((event) => event.type === 'supply');
  assert.ok(drop && drop.kind !== 'light');
  assert.ok(!run.loot.some(item => item.kind === 'light'));
});

test('first timed supply is a reachable lens even without finishing a wave', () => {
  for (const arenaSize of Object.keys(ARENA_SIZES)) {
    const run = createRun('night', { arenaSize });
    run.player.protection = 100;
    let drop;
    for (let i = 0; i < 35 / STEP; i++) {
      const events = stepRun(run);
      drop ||= events.find((event) => event.type === 'supply');
      if (run.time < 34) assert.equal(drop, undefined);
    }
    assert.equal(drop.kind, 'light');
    assert.ok(distance(drop, run.player) < 5);
    assert.ok(run.world.clearWalk(run.player, drop, 0.28));
    assert.ok(run.loot.some((l) => l.kind === 'light' && l.x === drop.x && l.z === drop.z));
  }
});

test('the seeded cast changes outfit and walk on repeats, with no back-to-back identical models', () => {
  const a = createRun('costumes', { populate: false }),
    b = createRun('costumes', { populate: false });
  const walks = new Set(),
    last = new Map();
  for (const kind of ['shambler', 'shrieker', 'brute']) {
    let previous;
    for (let i = 0; i < 15; i++) {
      const actor = addEnemy(a, kind, 0, -5),
        replay = addEnemy(b, kind, 0, -5);
      const { appearance, walk, outfit, pace } = actor;
      assert.deepEqual([appearance, walk, outfit, pace], [replay.appearance, replay.walk, replay.outfit, replay.pace]);
      assert.notEqual(appearance, previous);
      assert.ok(WALKS[appearance].includes(walk) && OUTFITS[outfit]);
      const prior = last.get(appearance);
      if (prior) {
        assert.notEqual(outfit, prior.outfit);
        if (WALKS[appearance].length > 1) assert.notEqual(walk, prior.walk);
      }
      walks.add(walk);
      previous = appearance;
      last.set(appearance, actor);
    }
  }
  assert.equal(last.size, Object.keys(CAST).length);
  assert.equal(walks.size, 11);
});

test('all fourteen locomotion cycles loop cleanly and keep planted feet still on the floor', () => {
  for (const [appearance, styles] of Object.entries(WALKS)) {
    const kind = appearance.split('-')[0];
    for (const walk of [...styles, SPRINTS[appearance]].filter(Boolean)) {
      const actor = { kind, walk, gait: 0, stride: 1 };
      const profile = GAITS[walk];
      const sample = (phase) => {
        actor.gait = phase * 2 * Math.PI;
        const { rig, joints } = solvedEnemyPose(actor, 0.6, false);
        const point = (name) => new Vector3().setFromMatrixPosition(joints[rig.bones.indexOf(name)].matrix);
        return {
          head: point('Head'),
          ankle: [point('FootL'), point('FootR')],
          floor: joints[rig.bones.indexOf('ShinL')].position.y * 0.25,
        };
      };
      assert.ok(sample(0).head.distanceTo(sample(0.99999).head) < 0.001);
      for (let i = 0; i < 64; i++) {
        const phase = i / 64;
        const { ankle, floor } = sample(phase);
        for (const [j, foot] of ankle.entries()) {
          const local = (phase + (j ? profile.offset : 0)) % 1;
          const stance = profile.stance[j];
          if (local >= stance) continue;
          assert.ok(Math.abs(foot.y - floor) < 0.012, walk + ' foot above floor at ' + phase);
          assert.ok(Math.abs(foot.z + profile.stride * (local - stance * 0.5)) < 0.009, walk + ' sliding at ' + phase);
        }
      }
    }
  }
});

test('Hush reacts once to light in range and charges even under a steady beam', () => {
  const run = createRun('night', { populate: false });
  const e = addEnemy(run, 'shambler', 0, -5, { yaw: Math.PI });
  Object.assign(e, { appearance: 'shambler-hush', walk: 'Creep' });
  stepRun(run, { lamp });
  assert.equal(e.freezeUntil, undefined);
  run.player.upgrades.light = 2;
  stepRun(run, { lamp });
  const start = e.z,
    end = e.freezeUntil;
  assert.ok(end > run.time);
  for (let i = 0; i < 15; i++) stepRun(run, { lamp });
  assert.equal(e.z, start);
  for (let i = 0; i < 35; i++) stepRun(run, { lamp });
  assert.equal(e.freezeUntil, end);
  assert.ok(e.z > start + 0.5 && e.moveSpeed > 1);
});

test('Scuttler weaves in a clear lane and uses its own low sprint after the warning', () => {
  const run = createRun('night', { populate: false });
  const e = addEnemy(run, 'shrieker', 0, -7, { yaw: Math.PI });
  Object.assign(e, { appearance: 'shrieker-scuttler', walk: 'Scramble' });
  for (let i = 0; i < 12; i++) stepRun(run);
  assert.ok(Math.abs(e.x) > 0.08);
  e.nextBurst = 0;
  assert.ok(stepRun(run).some((event) => event.type === 'shriek'));
  for (let i = 0; i < 16; i++) stepRun(run);
  assert.ok(enemyMotion(e, 0.44).some(([clip, , weight]) => clip === 'Pounce' && weight > 0.9));
});

test('late-wave speed limits preserve differences in pace and footstep timing', () => {
  function travel(walk) {
    const run = createRun('night', { populate: false });
    run.wave.number = 33;
    run.time = 750;
    run.arenaShift.nextAt = 780;
    const e = addEnemy(run, 'shambler', 0, -8, { yaw: Math.PI });
    Object.assign(e, { walk, pace: GAITS[walk].speed, gait: 0 });
    const steps = [];
    for (let i = 0; i < 55; i++) {
      const sound = stepRun(run).find((event) => event.type === 'footfall');
      if (sound) steps.push([i, sound.drag]);
    }
    return { travelled: e.z + 8, steps };
  }
  const slow = travel('Hitch'),
    fast = travel('Haul');
  assert.ok(fast.travelled > slow.travelled + 0.45);
  assert.ok(slow.steps.some(([, drag]) => drag) && !fast.steps.some(([, drag]) => drag));
  assert.notDeepEqual(
    slow.steps.map(([t]) => t),
    fast.steps.map(([t]) => t),
  );
});

test('only the first four optics are earned and both testing beams suppress every lens drop', () => {
  assert.equal(UPGRADES.light.cap, 3);
  const maximum = createRun('bright', { startingLight: 3 });
  let previous = beamSettings('wide',maximum).powerScale;
  for (const [startingLight,wide,focus] of [[4,18,24],[5,32,48]]) {
    const run = createRun('bright', { startingLight });
    run.pacing.nextQuiet = Infinity; // Exercise both reward sources on every simulated clear.
    assert.equal(beamSettings('wide',run).range, wide);
    assert.equal(beamSettings('focus',run).range, focus);
    assert.ok(beamSettings('wide',run).powerScale > previous);
    previous = beamSettings('wide',run).powerScale;
    for (const time of [34,151,331,1500]) {
      run.time = time;
      run.nextRelief = time;
      run.arenaShift.nextAt = time+30;
      run.wave.spawned = run.wave.total;
      run.wave.intermission = 0;
      const batch = stepRun(run, { lamp });
      assert.ok(batch.some(e => e.type === 'supply' && e.kind !== 'light'));
      assert.ok(batch.some(e => e.type === 'waveClear'));
      assert.ok(!run.loot.some(item => item.kind === 'light'));
      assert.equal(run.player.upgrades.light, startingLight);
      assert.equal(run.beam.range, wide);
      run.wave.number++;
    }
  }
});

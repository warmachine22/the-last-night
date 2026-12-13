import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { debuts } from '../src/progression.js';
import { CAST, ROOMS, nextRoom, pressure } from '../src/night.js';
import { addEnemy, createRun, ENEMIES, setLoot, STEP, stepRun, UPGRADES } from '../src/simulation.js';
import { burstPhase, solvedEnemyPose } from '../src/enemy-motion.js';
import { ARENA_SIZES } from '../src/difficulty.js';
import { MAX_ACTIVE_ZOMBIES } from '../src/horde.js';
import { loadSettings, listScores, recordRun, saveSettings } from '../src/records.js';
import { questButtons } from '../src/xr.js';
import { distance } from '../src/world.js';

function play(run, seconds) {
  const events = [];
  for (let t = 0; t < Math.round(seconds / STEP); t++) events.push(...stepRun(run));
  return events;
}

test('a new game starts in the 40 m arena and a seeded replay deals every room once per cycle', () => {
  for (const seed of ['clank', 'night', 'whisper', 'salt']) {
    const run = createRun(seed);
    assert.equal(run.world.sizeMeters, 40);
    assert.equal(run.arenaSize, 'grand');
    const a = run.arenaShift,
      b = createRun(seed).arenaShift;
    for (let cycle = 0; cycle < 40; cycle++) {
      const visited = new Set();
      for (let i = 0; i < ROOMS.length; i++) {
        const { room, circuit } = a;
        visited.add(room);
        assert.equal(nextRoom(a, a.random), nextRoom(b, b.random));
        assert.notEqual(a.room.surface, room.surface);
        assert.notEqual(a.circuit, circuit);
      }
      assert.equal(visited.size, ROOMS.length);
    }
  }
});

test('the 3-second warning and layout change run on the clock, even with no wave queued', () => {
  for (const arenaSize of Object.keys(ARENA_SIZES)) {
    const run = createRun('subfloor', { populate: false, arenaSize });
    const arena = run.world.arena;
    const open = arena.openFloorPoints(20).filter((t) => !arena.blocks(t.x, t.z, 0.35));
    open.forEach((t) => setLoot(run, 'battery', t.x, t.z));
    const events = play(run, 32);
    assert.deepEqual(
      events.filter((e) => ['shiftWarning', 'earthShift'].includes(e.type)).map((e) => e.type),
      ['shiftWarning', 'earthShift'],
    );
    assert.equal(run.arenaShift.version, 1);
    assert.equal(run.arenaShift.nextAt, 60);
    assert.equal(run.arenaShift.moving, false);
    assert.ok(!arena.blocks(run.player.x, run.player.z, 0.27));
    for (const item of run.loot) assert.ok(!arena.blocks(item.x, item.z, 0.28));
  }
});

test('time pressure, timed salvage and reinforcements continue when a wave is stalled', () => {
  const run = createRun('overtime');
  run.ground.next = Infinity; // Isolate the gate schedule with a stationary observer.
  run.player.protection = 1000;
  const initial = pressure(run);
  const events = play(run, 120);
  assert.ok(pressure(run) > initial);
  assert.equal(run.wave.number, 1);
  assert.ok(run.wave.spawned > 3);
  assert.ok(run.enemies.length <= MAX_ACTIVE_ZOMBIES);
  assert.ok(events.filter((e) => e.type === 'supply' && e.kind in UPGRADES).length >= 3);
  assert.ok(events.filter((e) => e.type === 'earthShift').length === 4);
  assert.ok(events.some((e) => e.type === 'footfall'));
  run.roster.forEach((e) => {
    e.dead = true;
  });
  assert.ok(stepRun(run).some((e) => e.type === 'waveClear'));
  play(run, 8);
  assert.equal(run.wave.number, 2);
});

test('the active enemy limit holds even with more late-wave groups due', () => {
  const run = createRun('swarm');
  run.player.protection = 999;
  run.wave.number = 25;
  run.time = 4000;
  run.arenaShift.nextAt = 4020;
  run.wave.total = 40;
  run.wave.burstTimer = 0;
  run.pacing.debut = Object.values(debuts).filter(t => t > 0).length;
  run.pacing.pattern = 'pack';
  play(run, 25);
  assert.equal(run.enemies.length, MAX_ACTIVE_ZOMBIES);
  assert.equal(run.roster.length, MAX_ACTIVE_ZOMBIES);
  assert.ok(run.wave.spawned < run.wave.total);
  assert.ok(pressure(run) > 0.97);
});

test('each of the eight models has matching animation bones, dye regions and a finite pose', () => {
  const seen = new Set();
  const run = createRun('lineup', { populate: false });
  for (const [kind, stats] of Object.entries(ENEMIES)) {
    const models = Object.keys(CAST).filter((key) => key.split('-')[0] === kind);
    for (let i = 0; i < models.length; i++) {
      const actor = addEnemy(run, kind, i, -2);
      const key = actor.appearance;
      assert.ok(CAST[key] && !seen.has(key));
      seen.add(key);
      const glb = readFileSync(new URL('../assets/art/' + key + '.glb', import.meta.url));
      assert.equal(glb.readUInt32LE(8), glb.length);
      const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
      const rig = json.skins[0].joints.map((j) => json.nodes[j].name);
      const { joints, rig: pose } = solvedEnemyPose(actor, stats.windup);
      assert.deepEqual(new Set(rig), new Set(pose.bones));
      assert.equal(json.meshes.length, 1);
      const { fabric } = json.nodes.find((n) => n.mesh === 0).extras;
      const vertices = json.accessors[json.meshes[0].primitives[0].attributes.COLOR_0].count;
      assert.ok(fabric.length);
      assert.ok(fabric.every(([start, count, zone]) => start >= 0 && start + count <= vertices && zone <= 2));
      assert.ok(joints.every((j) => j.matrix.elements.every(Number.isFinite)));
    }
  }
  assert.equal(seen.size, 8);
});

test('Shriekers signal their sprint, accelerate down an open passage, then brake', () => {
  const run = createRun('night', { populate: false });
  const enemy = addEnemy(run, 'shrieker', 0, -7, { yaw: Math.PI });
  enemy.nextBurst = 0;
  assert.ok(stepRun(run).some((e) => e.type === 'shriek'));
  assert.equal(burstPhase(enemy), 'BurstLoad');
  play(run, 1);
  assert.equal(burstPhase(enemy), 'Sprint');
  assert.ok(enemy.moveSpeed > run.rules.speedLimit);
  play(run, 0.45);
  assert.equal(burstPhase(enemy), 'Brake');
});

test('automatic salvage, radius, upgrade caps, gear confirmation and reset on replay', () => {
  const run = createRun('night', { populate: false });
  setLoot(run, 'magnet', 0, 0);
  setLoot(run, 'shotgun', 0, -0.5);
  for (let i = 0; i < 3; i++) setLoot(run, 'stride', 0, -1.8);
  stepRun(run);
  assert.equal(run.player.upgrades.magnet, 1);
  assert.equal(run.player.upgrades.stride, 0);
  assert.equal(run.offer.kind, 'shotgun');
  assert.equal(run.player.weapon, 'pistol');
  stepRun(run, { interact: true });
  assert.equal(run.player.upgrades.stride, 2);
  assert.equal(run.player.weapon, 'shotgun');
  assert.equal(createRun(run.seed).player.upgrades.stride, 0);
});

test('an unguarded player dies, leaving a frozen scene and the name of the attacker', () => {
  const run = createRun('still', { populate: false });
  const enemy = addEnemy(run, 'shambler', 0, -0.8, { yaw: Math.PI });
  assert.ok(distance(enemy, run.player) < 1);
  assert.equal(play(run, 4).filter((e) => e.type === 'death').length, 1);
  assert.equal(run.death.name, CAST[enemy.appearance]);
  const time = run.time;
  play(run, 3);
  assert.equal(run.time, time);
});

test('Quest controls keep A/B/X/Y fixed while swapping the hand tools', () => {
  const pad = (...buttons) => ({ buttons: Array.from({ length: 6 }, (_, i) => ({ pressed: buttons.includes(i) })) });
  for (const left of [true, false]) {
    const keys = questButtons(pad(0, 4, 5), pad(5), left);
    assert.ok(keys.pause && keys.cycleWeapon && keys.reload);
    assert.equal(keys.fire, !left);
    assert.equal(keys.toggleBeam, left);
    assert.equal(questButtons(pad(), pad(4), left).lampButton, true);
  }
});

test('legacy preferences migrate once, size persists, best times beat kills and old records survive', () => {
  const old = globalThis.localStorage;
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => values.get(key),
      setItem: (key, value) => values.set(key, value),
    },
  });
  try {
    saveSettings(null);
    assert.equal(loadSettings().arenaSize, 'grand');
    saveSettings({ mode: 'arena', arenaSize: 'compact', seated: true, invertY: true, fov: 180, sensitivity: -2 });
    const prefs = loadSettings();
    assert.ok(!Object.hasOwn(prefs, 'seated'));
    assert.equal(Object.hasOwn(prefs, 'startingLight'), false);
    assert.equal(prefs.startingWave, 1);
    assert.equal(prefs.startingPower, 2);
    for (const bad of [0, -1, 7, 2.5, null, '4']) {
      saveSettings({ ...prefs, startingPower: bad });
      assert.equal(loadSettings().startingPower, 2);
      assert.equal(createRun('invalid', { startingPower: bad }).startingPower, 2);
    }
    for (let startingPower = 1; startingPower <= 6; startingPower++) {
      saveSettings({ ...prefs, startingPower });
      assert.equal(loadSettings().startingPower, startingPower);
      if (startingPower > 4) {
        const run = createRun('power-test', { startingPower });
        assert.equal(recordRun(run, 'high-power', 'TST').testing, true);
        assert.ok(!listScores().some(row => row.id === 'high-power'));
      }
    }
    for (const bad of [-1, 0, 4, 16, 45, '40', null]) {
      saveSettings({ ...prefs, startingWave: bad });
      assert.equal(loadSettings().startingWave, 1);
    }
    saveSettings({ ...prefs, startingWave: 40, startingLight: 1 });
    assert.equal(loadSettings().startingWave, 40);
    assert.equal(Object.hasOwn(loadSettings(), 'startingLight'), false);
    const testRun = createRun('wave test', { startingWave: 5 });
    assert.equal(recordRun(testRun, 'test', 'TST').testing, true);
    assert.ok(!listScores().some(row => row.id === 'test'));
    assert.ok(prefs.invertY);
    assert.equal(prefs.fov, 85);
    assert.equal(prefs.sensitivity, .25);
    assert.equal(prefs.arenaSize, 'grand');
    saveSettings({ ...prefs, arenaSize: 'compact' });
    assert.equal(loadSettings().arenaSize, 'compact');
    const run = createRun('records', { startingLight: 1 });
    run.player.upgrades.battery = 2;
    values.set('thelastnight.scores.v1', JSON.stringify([{ id: 'archived', difficulty: 'legacy' }]));
    run.time = 45;
    run.player.kills = 26;
    recordRun(run, 'one', 'AA');
    run.player.kills = 10;
    run.time = 95;
    recordRun(run, 'two', 'BB');
    assert.deepEqual(
      listScores().map((r) => r.id),
      ['two', 'one'],
    );
    assert.equal(listScores('compact').length, 0);
    assert.equal(Object.hasOwn(listScores()[0], 'startingLight'), false);
    assert.equal(listScores()[0].startingPower, 2);
    assert.match(values.get('thelastnight.scores.v1'), /archived/);
  } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: old });
    else delete globalThis.localStorage;
  }
});

test('when camping an entry the entire next burst arrives from the rear', () => {
  for (let door = 0; door < 6; door++) {
    const run = createRun('rear-' + door);
    const front = run.world.arena.faces[door];
    run.time = 900;
    run.arenaShift.nextAt = 930;
    run.wave.number = 15;
    run.pacing.debut = Object.values(debuts).filter(t => t > 0).length;
    run.pacing.pattern = 'pack';
    run.pacing.draw = () => 0; // Three doors in this pack.
    run.wave.burstTimer = 0;
    run.wave.lastFrontDoor = door;
    run.wave.frontDoorSpawns = 2;
    const events = stepRun(run, { yaw: Math.atan2(front.cx, -front.cz) });
    const burst = events.find((e) => e.type === 'doorBurst');
    assert.equal(new Set(burst.doors).size, 3);
    for (const id of burst.doors) {
      const f = run.world.arena.faces[id];
      assert.ok(f.nx * front.nx + f.nz * front.nz < 0);
    }
  }
});

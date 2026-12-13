import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, FLARE_BURN, shoot, STEP, stepRun } from '../src/simulation.js';
import { ARENA_HEIGHT } from '../src/arena.js';
import { ARENA_SIZES } from '../src/difficulty.js';

function room() {
  const run = createRun('sticky', { populate: false });
  run.player.weapon = 'flaregun';
  for (const tile of run.world.arena.tiles) Object.assign(tile, { solid: false, height: 0, targetHeight: 0 });
  return run;
}

function launch(run, origin, ray, viewOrigin) {
  shoot(run, { origin, ray, viewOrigin });
  for (let i = 0; i < 12; i++) stepRun(run);
  const flare = run.signalFlares[0];
  assert.ok(flare?.settled);
  return flare;
}

test('ceiling and floor flares point into the room, remain fixed and burn out', () => {
  for (const y of [1, -1]) {
    const run = room();
    const f = launch(run, { x: 0, y: 1.5, z: 0 }, { x: 0, y, z: 0 });
    assert.equal(f.surface, y > 0 ? 'ceiling' : 'floor');
    assert.equal(f.normal.y, -y);
    assert.ok(Math.abs(f.y - (y > 0 ? ARENA_HEIGHT - .045 : .045)) < .001);
    const position = [f.x, f.y, f.z];
    while (run.time < FLARE_BURN - .1) stepRun(run);
    assert.equal(run.signalFlares.length, 1);
    assert.deepEqual([f.x, f.y, f.z], position);
    for (let i = 0; i < 5; i++) stepRun(run);
    assert.equal(run.signalFlares.length, 0);
  }
});

test('all six wall faces anchor flares, including a shot already against cover', () => {
  for (let i = 0; i < 6; i++) {
    const run = room();
    const { faces, apothem } = run.world.arena;
    const { nx, nz, tx, tz } = faces[i];
    const point = d => ({ x: nx * (apothem - d) + 3 * tx, y: 1.6, z: nz * (apothem - d) + 3 * tz });
    const f = launch(run, point(i ? 3 : -.15), { x: nx, y: 0, z: nz }, point(3.2));
    assert.equal(f.surface, 'wall');
    assert.ok(f.normal.x * nx + f.normal.z * nz < -.99);
    assert.ok(Math.abs(f.x * nx + f.z * nz - (apothem - .045)) < .001);
  }
});

test('a raised wall carries its flare down until it rests on the floor', () => {
  const run = room();
  const tile = run.world.arena.tiles.find(t => t.canRaise && t.z < -4 && Math.abs(t.x) < 2);
  Object.assign(tile, { solid: true, height: ARENA_HEIGHT, targetHeight: ARENA_HEIGHT });
  const f = launch(run, { x: tile.x, y: 1.55, z: tile.z + 3 }, { x: 0, y: 0, z: -1 });
  assert.equal(f.pillar, tile);
  const height = f.y;
  tile.targetHeight = 0;
  stepRun(run);
  assert.ok(f.y < height);
  for (let i = 0; i < 2 / STEP; i++) stepRun(run);
  assert.equal(f.surface, 'floor');
  assert.equal(f.y, .045);
  assert.equal(f.pillar, undefined);
});

test('silent reachable flare pairs recur independently of the first battery supply in every room size', () => {
  for (const arenaSize of Object.keys(ARENA_SIZES)) {
    const run = createRun('packs', { arenaSize });
    run.wave.burstTimer = run.ground.next = Infinity;
    run.player.flares = 0;
    const times = [];
    let cell;
    for (let i = 0; i < 85 / STEP; i++) {
      const events = stepRun(run);
      cell ||= events.find(e => e.type === 'supply' && e.kind === 'battery');
      const pack = run.loot.find(l => l.kind === 'flareAmmo' && l.born === run.time);
      if (!pack) continue;
      times.push(run.time);
      assert.equal(pack.amount, 2);
      assert.ok(run.world.clearWalk(run.player, pack, .28));
      assert.ok(!events.some(e => e.type === 'supply' && e.kind === 'flareAmmo'));
      if (times.length === 1) {
        Object.assign(run.player, { x: pack.x, z: pack.z });
        stepRun(run);
        assert.equal(run.player.flares, 2);
      }
    }
    assert.ok(cell);
    assert.ok(Math.abs(times[0] - 18) <= STEP);
    assert.ok(times.length >= 3);
    for (let j = 1; j < times.length; j++) {
      const gap = times[j] - times[j-1];
      assert.ok(gap >= 22 && gap < 32);
    }
  }
});

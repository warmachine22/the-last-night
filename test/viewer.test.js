import test from 'node:test';
import assert from 'node:assert/strict';
import { specimens, previewEnemy } from '../src/specimens.js';
import { CAST } from '../src/night.js';
import { WALKS, SPRINTS } from '../src/gaits.js';
import { ENEMIES, waveProfile } from '../src/simulation.js';
import { enemyMotion, solvedEnemyPose } from '../src/enemy-motion.js';

test('viewer lists the full cast with their actual base stats and applicable animations', () => {
  assert.deepEqual(specimens.map(s => s.appearance), Object.keys(CAST));
  for (const s of specimens) {
    assert.equal(s.name, CAST[s.appearance]);
    assert.ok(s.notes);
    assert.equal(s.stats, ENEMIES[s.kind]);
    assert.equal(s.stats.hp, waveProfile(1).hp[s.kind]);
    const ids = s.clips.map(([id]) => id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(ids.slice(0, s.walks.length), WALKS[s.appearance]);
    assert.equal(ids.includes('Burst'), s.kind === 'shrieker');
    assert.equal(ids.includes('Ambush'), s.kind === 'shambler');
    for (const id of ['Idle', 'Attack', 'TurnL', 'TurnR', 'Start', 'Stumble']) assert.ok(ids.includes(id));
    for (const side of ['Front','Left','Right','Back']) {
      assert.ok(ids.includes('Hit' + side));
      assert.ok(ids.includes('Fall' + side));
    }
  }
});

test('every viewer action drives the live rig with valid poses, including repeat cycles', () => {
  for (const s of specimens) {
    for (const [id] of s.clips) {
      const sampled = new Set();
      const poses = new Set();
      for (const time of [0, .10, .23, .4, .54, .86, 1.14, 1.56, 1.88, 2.2, 3.6, 5.73]) {
        const actor = previewEnemy(s, id, time);
        const motion = enemyMotion(actor, s.stats.windup);
        assert.ok(Math.abs(motion.reduce((n, clip) => n + clip[2], 0) - 1) < 1e-6);
        for (const [name,, weight] of motion) if (weight > 0) sampled.add(name);
        const { rig, joints } = solvedEnemyPose(actor, s.stats.windup);
        assert.ok(joints.every(j => j.matrix.elements.every(Number.isFinite)));
        poses.add(joints[rig.bones.indexOf('Head')].matrix.elements.join(','));
      }
      assert.ok(poses.size > 1, s.name + ' ' + id);
      if (id === 'Burst') {
        for (const name of ['BurstLoad', SPRINTS[s.appearance] ?? 'Sprint', 'Brake'])
          assert.ok(sampled.has(name), s.name + ' ' + name);
      } else if (id === 'Idle' && ['Scramble', 'Creep'].includes(s.walks[0])) {
        assert.ok(sampled.has(s.walks[0]));
      } else assert.ok(sampled.has(id), s.name + ' ' + id);
    }
  }
});

test('when a walk is selected its cadence is independent of hit reactions', () => {
  for (const s of specimens) for (const walk of s.walks) {
    const actor = previewEnemy(s, walk, .13);
    assert.equal(actor.hitAge, undefined);
    assert.deepEqual(enemyMotion(actor, s.stats.windup).filter(([, , w]) => w > 0),
      [[walk, actor.gait / (2 * Math.PI), 1]]);
  }
});

test('the Buried preview loops and the first hand breaks through before the face', () => {
  const listener = specimens.find(s => s.appearance === 'shambler');
  function heightAt(time,name) {
    const actor = previewEnemy(listener, 'Emerge', time);
    const { rig, joints } = solvedEnemyPose(actor, listener.stats.windup);
    return joints[rig.bones.indexOf(name)].matrix.elements[13];
  }
  assert.ok(heightAt(1,'FingersL') > 0 && heightAt(1,'Head') < 0);
  assert.ok(heightAt(10,'Head') > 0 && heightAt(24.9,'Head') > .8);
  assert.ok(heightAt(26,'Head') < 0 && heightAt(27,'Head') < 0);
});

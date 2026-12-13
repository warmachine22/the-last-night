import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { addEnemy, createRun, stepRun } from '../src/simulation.js';
import { fallDuration, solvedEnemyPose, animatedAnchors } from '../src/enemy-motion.js';
import { specimens, previewDuration, previewEnemy } from '../src/specimens.js';
import { SPRINTS } from '../src/gaits.js';

const pose = (s, id, t) => solvedEnemyPose(previewEnemy(s, id, t), s.stats.windup);
const joint = (pose, name) => pose.joints[pose.rig.bones.indexOf(name)];
const position = (pose, name) => new Vector3().setFromMatrixPosition(joint(pose, name).matrix);

test('the new torso, shoulder, fingertip and toe joints move on all eight rigs', () => {
  for (const s of specimens) {
    const poses = Array.from({ length: 12 }, (_, i) => pose(s, s.walks[0], i / 12));
    assert.equal(poses[0].joints.length, 24);
    for (const name of ['Chest', 'ClavicleL', 'ClavicleR', 'FingersL', 'FingersR', 'ToeL', 'ToeR']) {
      const start = joint(poses[0], name).rotation;
      assert.ok(
        poses.some((p) => start.angleTo(joint(p, name).rotation) > 0.028),
        s.name + ' ' + name,
      );
    }
  }
});

test('at 90 Hz no clip flips a joint or changes bone lengths, including the full rush and first-step recovery', () => {
  for (const s of specimens)
    for (const [id] of s.clips) {
      const duration = previewDuration(s, id);
      assert.ok(Number.isFinite(duration) && duration > 0);
      let previous = pose(s, id, 0);
      const samples = Math.floor(duration * 90) + (id === 'Start' ? 4 : 0);
      for (let i = 1; i <= samples; i++) {
        const next = pose(s, id, i / 90);
        for (let j = 0; j < next.joints.length; j++) {
          const a = previous.joints[j],
            b = next.joints[j];
          assert.ok(
            a.rotation.angleTo(b.rotation) < 0.32,
            s.name + ' ' + id + ' ' + next.rig.bones[j] + ' frame ' + i,
          );
          if (j > 0) assert.ok(a.position.equals(b.position));
        }
        previous = next;
      }
    }
});

test('fall direction, ground contact and final rest are consistent across the cast', () => {
  for (const s of specimens)
    for (const dir of ['Front', 'Back', 'Left', 'Right']) {
      const action = 'Fall' + dir,
        duration = fallDuration(s.kind);
      const end = pose(s, action, duration);
      const head = position(end, 'Head');
      assert.ok(head.y < 0.29 && head.y > 0.065, s.name + ' ' + dir);
      assert.ok(position(end, 'Hips').y < 0.33);
      assert.ok({ Front: -head.z, Back: head.z, Left: head.x, Right: -head.x }[dir] > 0.65);
      // Look for knee flips and sliding after the impact.
      for (let i = 0; i < 60; i++) {
        const sample = pose(s, action, (i * duration) / 60);
        for (const name of ['ShinL', 'ShinR', 'FootL', 'FootR']) {
          assert.ok(position(sample, name).y > 0.025, s.name + ' ' + dir + ' ' + name);
        }
      }
      const rest = pose(s, action, duration + 0.5);
      assert.ok(rest.joints.every((j, i) => j.matrix.equals(end.joints[i].matrix)));
    }
});

test('every strike reaches the target at its gameplay contact time, with a separate ambush path', () => {
  for (const s of specimens) {
    for (const id of ['Attack', ...(s.kind === 'shambler' ? ['Ambush'] : [])]) {
      const actor = previewEnemy(s, id, s.stats.windup);
      Object.assign(actor, { x: 0, y: 0, z: 0, yaw: 0 });
      const points = animatedAnchors(actor, s.stats.windup);
      assert.ok(
        [points[6], points[12]].some((p) => Math.abs(p.x) < 0.16 && p.y > 1 && -p.z > 0.98),
        s.name,
      );
      const run = createRun('night', { populate: false });
      const e = addEnemy(run, s.kind, 0, -1.36, { yaw: Math.PI });
      Object.assign(e, { appearance: s.appearance, walk: s.walks[0], ambushUntil: id === 'Ambush' ? 2 : 0 });
      for (let i = 0; i < 45 && run.status === 'playing'; i++) stepRun(run);
      assert.equal(e.attackClip, id);
      assert.equal(run.death?.name, s.name);
      assert.equal(e.attackAge, e.attackWindup);
    }
    if (s.kind === 'shambler') {
      const root = (id) => position(pose(s, id, s.stats.windup), 'Hips');
      assert.ok(root('Ambush').z > root('Attack').z + 0.08);
    }
  }
});

test('low sneaking, stumbling and isolated sprint cycles have distinct support and timing', () => {
  const hush = specimens.find((s) => s.name === 'Hush');
  const listener = specimens.find((s) => s.name === 'Listener');
  const hip = (s, id, t) => position(pose(s, id, t), 'Hips').y;
  assert.ok(hip(hush, 'Creep', 0.13) < hip(listener, 'Hitch', 0.13) - 0.09);
  assert.ok(hip(listener, 'Stumble', 0.42) < hip(listener, 'Hitch', 0.42) - 0.1);
  for (const s of specimens.filter((s) => s.kind === 'shrieker')) {
    const id = SPRINTS[s.appearance];
    assert.ok(s.clips.some(([name]) => name === id));
    const period = previewDuration(s, id);
    for (const foot of ['FootL', 'FootR']) {
      const ankle = (t) => position(pose(s, id, t), foot);
      assert.ok(ankle(0).distanceTo(ankle(period - 0.0001)) < 0.002);
      assert.ok(ankle(0).distanceTo(ankle(period * 0.5)) > 0.2);
    }
  }
});

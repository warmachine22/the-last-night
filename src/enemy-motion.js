import { angleDelta, clamp } from './world.js';
import { ENEMY_RIGS } from './enemy-rigs.js';
import { GAITS, stridePose, SPRINTS, WALKS } from './gaits.js';
import { author, ramp } from './kinematics.js';
import { emergePose, attackPose, collapsePose, reactionPose } from './actions.js';
import { Matrix4, Quaternion, Vector3 } from 'three';

export const HIT_SEGMENTS = [
  [0, 1, 'head', 'head'],
  [2, 3, 'body', 'body'],
  [4, 5, 'arm', 'arm'],
  [5, 6, 'arm', 'arm'],
  [7, 8, 'leg', 'leftLeg'],
  [8, 9, 'leg', 'leftLeg'],
  [10, 11, 'arm', 'arm'],
  [11, 12, 'arm', 'arm'],
  [13, 14, 'leg', 'rightLeg'],
  [14, 15, 'leg', 'rightLeg'],
];

const tau = Math.PI * 2;
const unitScale = new Vector3(1, 1, 1);
const cache = new WeakMap();
export const attackContact = (kind) => ENEMY_RIGS[kind].contact;
export const hitRadii = (kind) => ENEMY_RIGS[kind].radii;
export const fallDuration = (kind) => (kind === 'brute' ? 1.47 : kind === 'shrieker' ? 1.06 : 1.24);
export const stumbleDuration = (kind) => (kind === 'brute' ? 1.12 : kind === 'shrieker' ? 0.78 : 0.96);
export const BURST_LOAD = 0.3;
export const BURST_RUN = 1.06;
export const BURST_BRAKE = 0.46;
const ease = (progress) => ramp(progress, 0, 1);

export function burstPhase(enemy, time = enemy.poseTime) {
  if (enemy.kind !== 'shrieker') return null;
  if (time < enemy.burstStart) return 'BurstLoad';
  if (time < enemy.burst) return 'Sprint';
  if (time < enemy.brakeUntil) return 'Brake';
  return null;
}

export function interpolateEnemyTransform(enemy, alpha, position) {
  const from = enemy.previousTransform || enemy;
  position.set(
    from.x + (enemy.x - from.x) * alpha,
    from.y + (enemy.y - from.y) * alpha,
    from.z + (enemy.z - from.z) * alpha,
  );
  return from.yaw + angleDelta(enemy.yaw, from.yaw) * alpha;
}

export function attackDirection(enemy, ray) {
  const front = -Math.sin(enemy.yaw) * ray.x + Math.cos(enemy.yaw) * ray.z;
  const side = Math.cos(enemy.yaw) * ray.x + Math.sin(enemy.yaw) * ray.z;
  return Math.abs(front) >= Math.abs(side) ? (front >= 0 ? 'Front' : 'Back') : side >= 0 ? 'Left' : 'Right';
}

export function enemyMotion(enemy, windup) {
  if (enemy.emerging != null) {
    const retreat = enemy.retreat ?? 0;
    return [['Emerge', enemy.emerging, 1 - retreat], ['Emerge', 0, retreat]];
  }
  const { kind } = enemy;
  const t = enemy.poseTime ?? 0,
    cycle = (enemy.gait / tau) % 1;
  if (enemy.fallAge !== undefined) {
    const weight = ramp(enemy.fallAge, 0, 0.18);
    return [
      ...(enemy.fallFrom || []).map(([name, phase, blend]) => [name, phase, blend * (1 - weight)]),
      [
        'Fall' + (enemy.hitFrom || 'Front'),
        clamp(enemy.fallAge / fallDuration(kind), 0, 1),
        enemy.fallFrom ? weight : 1,
      ],
    ];
  }
  // Low actors settle into the current step. Blending to the upright idle
  // at every turn or flashlight pause would pull their heads up abruptly.
  const low = enemy.walk === 'Scramble' || enemy.walk === 'Creep';
  const idle = low
    ? [enemy.walk, cycle, 1]
    : [enemy.hiding ? 'Cover' : 'Idle', (t * 0.49 + (enemy.id ?? 0) * 0.37) % 1, 1];
  if (enemy.attackAge !== undefined) {
    const phase = (enemy.attackAge * attackContact(kind)) / (enemy.attackWindup ?? windup);
    // Carry the actual incoming pose through anticipation. The recovery
    // returns to the character's own stance, including low approaches.
    const incoming = enemy.attackFrom || [idle];
    const entry = 1 - ramp(phase, 0, 0.24);
    const release = ramp(phase, 0.78, 1);
    return [
      ...incoming.map(([name, at, blend]) => [name, at, blend * entry]),
      [enemy.attackClip || 'Attack', clamp(phase, 0, 1), 1 - entry - release],
      [idle[0], idle[1], release],
    ];
  }
  const speed = enemy.stride ?? 0;
  const walk = low ? 1 : ease(speed / 0.55) * ramp(enemy.startAge ?? 1, 0, 0.24);
  let base = [
    [idle[0], idle[1], 1 - walk],
    [enemy.walk || 'Walk', cycle, walk],
  ];
  const phase = burstPhase(enemy, t);
  const sprint = SPRINTS[enemy.appearance] || 'Sprint';
  if (phase === 'BurstLoad') {
    const progress = 1 - (enemy.burstStart - t) / BURST_LOAD;
    const weight = ease(progress / 0.66);
    base = [...base.map(([name, at, blend]) => [name, at, blend * (1 - weight)]), [phase, progress, weight]];
  } else if (phase === 'Sprint') {
    const weight = ease((t - enemy.burstStart) / 0.15);
    base = [
      ['BurstLoad', 1, 1 - weight],
      [sprint, cycle, weight],
    ];
  } else if (phase === 'Brake') {
    const progress = 1 - (enemy.brakeUntil - t) / BURST_BRAKE;
    const weight = ease(progress / 0.42);
    const release = ease((progress - 0.5) / 0.5);
    base = [
      [sprint, cycle, 1 - weight],
      [phase, progress, weight * (1 - release)],
      ...base.map(([name, at, blend]) => [name, at, blend * weight * release]),
    ];
  }
  if (low && phase) {
    // Retain the crouch through the sprint warning and braking poses.
    const clip = base.find(([name]) => name === 'BurstLoad' || name === 'Brake');
    if (clip) {
      const hold = clip[2] * 0.67;
      clip[2] -= hold;
      base.push([enemy.walk, cycle, hold]);
    }
  }
  const additions = [];
  if (!phase && enemy.stumble > 0) {
    const phase = clamp(1 - enemy.stumble / enemy.stumbleDuration, 0, 1);
    additions.push(['Stumble', phase, ramp(phase, 0, 0.28) * (1 - ramp(phase, 0.66, 1))]);
  } else if (!phase && speed > 0.12 && Math.abs(enemy.turnRate ?? 0) > 1.5) {
    additions.push([
      enemy.turnRate > 0 ? 'TurnR' : 'TurnL',
      cycle,
      clamp((Math.abs(enemy.turnRate) - 1.5) * 0.14, 0, 0.4),
    ]);
  } else if (!phase && enemy.startAge < 0.19) {
    const phase = enemy.startAge / 0.19;
    additions.push(['Start', phase, 0.36 * Math.sin(Math.PI * phase)]);
  }
  if (enemy.hitAge < 0.36) {
    const u = enemy.hitAge / 0.36;
    additions.push(['Hit' + (enemy.hitFrom || 'Front'), u, 0.74 * ramp(u, 0, 0.36) * (1 - ramp(u, 0.44, 1))]);
  }
  if (low)
    for (const clip of additions) clip[2] *= clip[0] === 'Stumble' ? 0.8 : clip[0].startsWith('Turn') ? 0.18 : 0.42;
  const scale = additions.reduce((total, clip) => total * (1 - clip[2]), 1);
  const totalWeight = additions.reduce((total, clip) => total + clip[2], 0);
  for (const clip of additions) clip[2] *= (1 - scale) / (totalWeight || 1);
  return [...base.map(([name, at, weight]) => [name, at, weight * scale]), ...additions];
}

// Compile once, independent of the number of zombies or rendered eyes.
// A frame is one root translation plus one local quaternion per joint.
// Bone lengths always come from the exact bind pose used by the mesh.
function compile(rig) {
  const body = author(rig),
    size = 3 + 4 * rig.bones.length;
  function add(name, frames, draw, additive = false) {
    const data = new Float32Array((frames + 1) * size);
    for (let i = 0; i <= frames; i++) {
      draw(i / frames);
      body.write(data, i * size);
    }
    if (additive) {
      // Store a local rotation delta from neutral for the upper body. A
      // flinch must not pull the legs out of their current stance.
      const neutral = rig.clips.Idle,
        q = new Quaternion(),
        rest = new Quaternion();
      for (let i = 0; i <= frames; i++) {
        const base = Math.round((i * neutral.frames) / frames) * size;
        for (let j = 0; j < rig.bones.length; j++) {
          const off = 3 + j * 4;
          q.fromArray(data, i * size + off);
          rest.fromArray(neutral.data, base + off);
          rest
            .invert()
            .multiply(q)
            .toArray(data, i * size + off);
        }
      }
    }
    if (name.startsWith('Fall')) {
      // A planted palm starts flexing before the wrist reaches the floor.
      // Smooth that constraint over adjacent samples once, at compile time.
      for (const side of ['L', 'R']) {
        const off = 3 + rig.bones.indexOf('Hand' + side) * 4;
        const keys = Array.from({ length: frames + 1 }, (_, k) => new Quaternion().fromArray(data, k * size + off));
        const q = new Quaternion(),
          around = new Quaternion();
        for (let k = 1; k < frames; k++) {
          q.copy(keys[k]);
          for (let j = 1; j <= 3; j++) {
            around.slerpQuaternions(keys[Math.max(0, k - j)], keys[Math.min(frames, k + j)], 0.5);
            q.slerp(around, [0, 0.6, 0.3, 0.12][j]);
          }
          q.toArray(data, k * size + off);
        }
      }
    }
    rig.clips[name] = { data, frames, size, additive };
  }
  if (rig.kind === 'shambler') add('Emerge', 500, t => emergePose(body, t));
  for (const action of ['Idle', 'Start', 'TurnL', 'TurnR', 'Stumble', 'Cover', 'BurstLoad', 'Brake']) {
    add(action, 48, (t) => reactionPose(body, rig.kind, action, t), ['TurnL', 'TurnR', 'Start'].includes(action));
  }
  for (const dir of ['Front', 'Back', 'Left', 'Right']) {
    add('Hit' + dir, 24, (t) => reactionPose(body, rig.kind, 'Hit' + dir, t), true);
    add('Fall' + dir, 90, (t) => collapsePose(body, rig.kind, dir, t));
  }
  for (const [appearance, walks] of Object.entries(WALKS)) {
    if (appearance.split('-')[0] !== rig.kind) continue;
    for (const style of [...walks, SPRINTS[appearance]]) {
      if (style && !rig.clips[style]) add(style, 64, (t) => stridePose(body, style, t));
    }
    add(appearance + '/Attack', 75, (t) => attackPose(body, appearance, false, t, rig.contact));
    if (rig.kind === 'shambler')
      add(appearance + '/Ambush', 75, (t) => attackPose(body, appearance, true, t, rig.contact));
  }
  rig.clips.Walk = rig.clips[WALKS[rig.kind][0]];
}
for (const rig of Object.values(ENEMY_RIGS)) compile(rig);

export function solvedEnemyPose(enemy, windup, correct = true) {
  const rig = ENEMY_RIGS[enemy.kind];
  const motion = enemyMotion(enemy, windup).filter((clip) => clip[2] > 0);
  const feet = correct ? enemy.footing : null;
  const signature =
    (enemy.appearance ? enemy.appearance + '/' + enemy.poseTime + '/' : '') +
    motion.map((clip) => clip.join('/')).join(':') +
    (feet ? '/' + feet.flat().join(',') : '');
  let solved = cache.get(enemy);
  if (solved?.signature === signature) return solved;
  const size = rig.bones.length;
  if (!solved) {
    solved = {
      rig,
      joints: Array.from({ length: size }, () => ({
        position: new Vector3(),
        rotation: new Quaternion(),
        matrix: new Matrix4(),
      })),
    };
    cache.set(enemy, solved);
  }
  const t = enemy.poseTime || 0,
    g = enemy.gait,
    id = enemy.id ?? 0;
  const breath = Math.sin(t * (2.55 + 0.18 * (id % 7)) + id);
  const twitch = Math.pow(Math.max(0, Math.sin(t * (2.1 + 0.17 * (id % 9)) + id)), 12);
  const firstRotation = new Quaternion(),
    q0 = new Quaternion(),
    q1 = new Quaternion();
  const layers = motion.map(([name, phase, weight]) => {
    const style = name === 'Attack' || name === 'Ambush' ? (enemy.appearance || enemy.kind) + '/' + name : name;
    const clip = rig.clips[style],
      frame = clamp(phase, 0, 1) * clip.frames;
    const from = Math.floor(frame);
    return {
      additive: clip.additive,
      data: clip.data,
      from: from * clip.size,
      to: Math.min(clip.frames, from + 1) * clip.size,
      fraction: frame - from,
      weight,
    };
  });
  const blend = layers.filter((layer) => !layer.additive);
  const overlays = layers.filter((layer) => layer.additive);
  const baseWeight = blend.reduce((sum, b) => sum + b.weight, 0);
  for (let i = 0; i < size; i++) {
    const joint = solved.joints[i],
      offset = 3 + i * 4;
    joint.position.fromArray(rig.offsets[i]);
    if (i === 0) joint.position.setScalar(0);
    let rx = 0,
      ry = 0,
      rz = 0,
      rw = 0;
    for (let j = 0; j < blend.length; j++) {
      const { data, from, to, fraction, weight } = blend[j];
      if (i === 0) {
        joint.position.x += (data[from] + (data[to] - data[from]) * fraction) * weight;
        joint.position.y += (data[from + 1] + (data[to + 1] - data[from + 1]) * fraction) * weight;
        joint.position.z += (data[from + 2] + (data[to + 2] - data[from + 2]) * fraction) * weight;
      }
      q0.fromArray(data, from + offset);
      q1.fromArray(data, to + offset);
      q0.slerp(q1, fraction);
      if (j === 0) firstRotation.copy(q0);
      const signed = firstRotation.dot(q0) < 0 ? -weight : weight;
      rx += q0.x * signed;
      ry += q0.y * signed;
      rz += q0.z * signed;
      rw += q0.w * signed;
    }
    if (!i) joint.position.divideScalar(baseWeight);
    joint.rotation.set(rx, ry, rz, rw).normalize();
    if (overlays.length && rig.upperBody[i]) {
      for (const { data, from, to, fraction, weight } of overlays) {
        q0.fromArray(data, from + offset).slerp(q1.fromArray(data, to + offset), fraction);
        joint.rotation.multiply(q1.identity().slerp(q0, weight));
      }
    }
    // Secondary motion is part of the solved pose so collision follows the visible head.
    if (enemy.appearance && (enemy.fallAge === undefined || enemy.fallAge < 0.18)) {
      const attack = enemy.attackAge ?? 0;
      const duration = (enemy.attackWindup ?? windup) / rig.contact;
      const weight =
        (1 - 0.84 * ramp(attack, 0, 0.17) * (1 - ramp(attack, duration * 0.78, duration))) *
        (1 - ramp(enemy.fallAge ?? 0, 0, 0.18));
      const rotate = (x, y, z) => joint.rotation.multiply(q0.set(x * weight, y * weight, z * weight, 1).normalize());
      switch (rig.bones[i]) {
        case 'Head':
          rotate(
            0.035 * breath - 0.095 * twitch,
            0.074 * Math.sin(t * 1.71 + id),
            0.13 * twitch + 0.045 * Math.sin(g),
          );
          break;
        case 'Jaw':
          rotate(0.06 * breath + (enemy.kind === 'shrieker' ? 0.11 : 0), 0, 0);
          break;
        case 'Spine':
          rotate(0.021 * breath, 0.026 * Math.sin(g), 0.019 * breath);
          break;
      }
    }
    joint.matrix.compose(joint.position, joint.rotation, unitScale);
    const parent = rig.parents[i];
    if (parent >= 0) joint.matrix.premultiply(solved.joints[parent].matrix);
  }
  if (feet)
    for (const [i, offset] of feet.entries()) {
      if (offset) fitLeg(solved, i ? 'R' : 'L', offset);
    }
  solved.signature = signature;
  return solved;
}

function fitLeg({ rig, joints }, side, offset) {
  const [hip, knee, ankle] = ['Thigh', 'Shin', 'Foot'].map((part) => rig.bones.indexOf(part + side));
  const top = joints[hip],
    lower = joints[knee],
    foot = joints[ankle];
  const start = new Vector3().setFromMatrixPosition(top.matrix);
  const middle = new Vector3().setFromMatrixPosition(lower.matrix);
  const end = new Vector3().setFromMatrixPosition(foot.matrix);
  const oldUpper = middle.clone().sub(start),
    oldLower = end.clone().sub(middle);
  const footRotation = new Quaternion().setFromRotationMatrix(foot.matrix);
  const target = end.clone().add(new Vector3(...offset).clampLength(0, 0.15));
  const line = target.sub(start),
    upperLength = oldUpper.length(),
    lowerLength = oldLower.length();
  if (line.lengthSq() < 0.001) return;
  const distance = clamp(
    line.length(),
    Math.abs(upperLength - lowerLength) + 0.002,
    upperLength + lowerLength - 0.003,
  );
  line.normalize();
  const legPlane = oldUpper.clone();
  legPlane.addScaledVector(line, -legPlane.dot(line)).normalize();
  if (legPlane.lengthSq() < 0.5) return;
  const along = (distance * distance + upperLength * upperLength - lowerLength * lowerLength) / (2 * distance);
  const bent = legPlane
    .multiplyScalar(Math.sqrt(Math.max(0, upperLength * upperLength - along * along)))
    .addScaledVector(line, along);
  const shinVector = line.multiplyScalar(distance).sub(bent);
  const rotate = (original, direction, joint) =>
    new Quaternion()
      .setFromUnitVectors(original.normalize(), direction.clone().normalize())
      .multiply(new Quaternion().setFromRotationMatrix(joint.matrix));
  const upperRotation = rotate(oldUpper, bent, top),
    lowerRotation = rotate(oldLower, shinVector, lower);
  function setRotation(index, worldRotation) {
    const joint = joints[index],
      parent = joints[rig.parents[index]];
    joint.rotation.setFromRotationMatrix(parent.matrix).invert().multiply(worldRotation).normalize();
    joint.matrix.compose(joint.position, joint.rotation, unitScale).premultiply(parent.matrix);
  }
  setRotation(hip, upperRotation);
  setRotation(knee, lowerRotation);
  setRotation(ankle, footRotation);
  const toe = joints[rig.bones.indexOf('Toe' + side)];
  toe.matrix.compose(toe.position, toe.rotation, unitScale).premultiply(foot.matrix);
}

export function updateEnemyFooting(world, enemy, windup, gap) {
  if (
    gap > 12 ||
    enemy.stride < 0.14 ||
    enemy.attackAge !== undefined ||
    enemy.stumble > 0 ||
    enemy.hitAge < 0.36 ||
    burstPhase(enemy)
  ) {
    enemy.footing = null;
    enemy.plantLocks = null;
    return;
  }
  const turn = Math.cos(enemy.yaw),
    cross = Math.sin(enemy.yaw);
  const phase = (enemy.gait / tau) % 1,
    walk = GAITS[enemy.walk];
  const { rig, joints } = solvedEnemyPose(enemy, windup, false);
  enemy.plantLocks ||= [null, null];
  enemy.footing = ['L', 'R'].map((side, i) => {
    const fraction = (phase + (i ? (walk?.offset ?? 0.5) : 0)) % 1;
    const stance = walk?.stance[i] ?? 0.6;
    if (fraction >= stance) {
      enemy.plantLocks[i] = null;
      return null;
    }
    const ankle = new Vector3().setFromMatrixPosition(joints[rig.bones.indexOf('Foot' + side)].matrix);
    const x = enemy.x - turn * ankle.x + cross * ankle.z,
      z = enemy.z - cross * ankle.x - turn * ankle.z;
    let lock = enemy.plantLocks[i];
    if (!lock || fraction < lock.fraction) lock = enemy.plantLocks[i] = { x, z };
    lock.fraction = fraction;
    const blend =
      clamp(Math.min(fraction / 0.1, (stance - fraction) / 0.12), 0, 1) * Math.min(1, enemy.stride / 0.43);
    const dx = lock.x - x,
      dz = lock.z - z;
    const dy = world.height(lock.x, lock.z) - enemy.y;
    return [(-turn * dx - cross * dz) * blend, dy * blend, (cross * dx - turn * dz) * blend];
  });
}

export function animatedAnchors(enemy, windup, count = 16) {
  const solved = solvedEnemyPose(enemy, windup);
  const c = Math.cos(enemy.yaw),
    s = Math.sin(enemy.yaw),
    position = new Vector3();
  return solved.rig.anchors.slice(0, count).map(([joint, x, y, z]) => {
    const at = position.set(x, y, z).applyMatrix4(solved.joints[joint].matrix);
    return { x: enemy.x - c * at.x + s * at.z, y: enemy.y + at.y, z: enemy.z - s * at.x - c * at.z };
  });
}

// Clip authoring in metres, facing +Z. Rotations are specified in character
// space so an elbow, ankle or gaze can stay fixed while its parent turns.
import { Euler, Quaternion, Vector3 } from 'three';
import { clamp } from './world.js';

export const pi = Math.PI;
export const vec = (...v) => new Vector3(...v);
export const rotation = (x, y = 0, z = 0, order = 'YXZ') => new Quaternion().setFromEuler(new Euler(x, y, z, order));
export const ramp = (t, a, b) => {
  const k = clamp((t - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
export const pulse = (t, a, peak, b) => ramp(t, a, peak) * (1 - ramp(t, peak, b));

// Shape-preserving cubic Hermite keys. Carry velocity through intermediate
// keys and stop at reversals without overshooting floor contacts.
export function curve(t, ...keys) {
  let i = 0;
  while (i + 2 < keys.length && t > keys[i + 2]) i += 2;
  if (i + 2 === keys.length || t <= keys[0]) return keys[i + 1];
  const dt = keys[i + 2] - keys[i],
    u = (t - keys[i]) / dt;
  function tangent(j) {
    if (!j || j + 2 === keys.length) return 0;
    const a = (keys[j + 1] - keys[j - 1]) / (keys[j] - keys[j - 2]);
    const b = (keys[j + 3] - keys[j + 1]) / (keys[j + 2] - keys[j]);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  }
  return (
    keys[i + 1] +
    (keys[i + 3] - keys[i + 1]) * u * u * (3 - 2 * u) +
    dt * u * (1 - u) * ((1 - u) * tangent(i) - u * tangent(i + 2))
  );
}

const up = vec(0, 1, 0);
function pointAlong(q, axis) {
  const from = up.clone().applyQuaternion(q);
  return new Quaternion().setFromUnitVectors(from, axis.normalize()).multiply(q);
}

// Stop a falling limb at the ground by changing the joint angle, never
// shortening the bone. Use the outward direction if pointing straight down.
function floorLimit(q, height, length, floor, sign) {
  const axis = up.clone().applyQuaternion(q);
  const limit = clamp((floor - height) / length, -0.999, 0.99);
  if (axis.y >= limit) return q;
  axis.y = 0;
  if (axis.lengthSq() < 0.0001) axis.set(sign, 0, 0.3);
  axis.setLength(Math.sqrt(1 - limit * limit));
  axis.y = limit;
  return pointAlong(q, axis);
}

export function author(rig) {
  const { scale, width, bones, parents, offsets } = rig;
  const index = Object.fromEntries(bones.map((name, i) => [name, i]));
  const positions = offsets.map((v) => vec(...v).divideScalar(scale));
  const at = bones.map(() => vec()),
    rotations = bones.map(() => new Quaternion());
  const local = bones.map(() => new Quaternion());
  function put(name, q, relative = false) {
    const i = index[name],
      parent = parents[i];
    if (parent < 0) {
      rotations[i].copy(q);
      local[i].copy(q);
      return;
    }
    at[i].copy(positions[i]).applyQuaternion(rotations[parent]).add(at[parent]);
    if (relative) {
      local[i].copy(q);
      rotations[i].multiplyQuaternions(rotations[parent], q);
    } else {
      rotations[i].copy(q);
      local[i].copy(rotations[parent]).invert().multiply(q);
    }
  }
  const point = (name) => at[index[name]];
  const length = (name) => positions[index[name]].y;
  function torso(p) {
    const {
      x = 0,
      y,
      z = 0,
      pelvis = 0,
      swivel = 0,
      bank = 0,
      lean,
      twist = 0,
      roll = 0,
      gaze = 0,
      nod = 0.08,
      tilt = 0,
      jaw = 0,
      waist = lean * 0.6,
      sideFall = 0,
    } = p;
    at[0].set(x, y, z);
    const tiltBody = (a, b, c, amount) => rotation(0, 0, amount * sideFall).multiply(rotation(a, b, c));
    put('Hips', tiltBody(pelvis, swivel, bank, 0.88));
    put('Spine', tiltBody(waist, 0.54 * twist + 0.46 * swivel, 0.55 * roll + 0.45 * bank, 0.96));
    put('Chest', tiltBody(lean, twist, roll, 1));
    put('Neck', tiltBody(0.48 * lean + 0.52 * nod, 0.42 * twist + 0.58 * gaze, 0.64 * roll + 0.36 * tilt, 1));
    put('Head', tiltBody(nod, gaze, tilt, 1));
    put('Jaw', rotation(1.81 + jaw), true);
  }
  function arm(
    s,
    { reach, bend, spread, cross = 0, wrist = 0.2, curl = 0.26, shrug = 0, push = 0, twist = 0, ground = false },
  ) {
    const side = s < 0 ? 'L' : 'R';
    put('Clavicle' + side, rotation(0, -s * push, s * shrug), true);
    const shoulder = point('Clavicle' + side)
      .clone()
      .add(positions[index['Arm' + side]].clone().applyQuaternion(rotations[index['Clavicle' + side]]));
    const joint = (angle, out, yaw) => rotation(pi - angle, s * yaw, -s * out, 'XZY');
    let upper = joint(reach, spread, twist * 0.33);
    if (ground) upper = floorLimit(upper, shoulder.y, length('Fore' + side), 0.089, s);
    put('Arm' + side, upper);
    let lower = joint(reach + bend, -cross, twist);
    if (ground) {
      const elbow = shoulder.y + up.clone().applyQuaternion(upper).y * length('Fore' + side);
      lower = floorLimit(lower, elbow, length('Hand' + side), 0.064, s);
    }
    put('Fore' + side, lower);
    let hand;
    if (ground) {
      const height = point('Fore' + side).y + up.clone().applyQuaternion(lower).y * length('Hand' + side);
      hand = floorLimit(lower.clone().multiply(rotation(wrist)), height, 0.205, 0.049, s);
    } else hand = joint(reach + bend - wrist, -cross * 0.84, twist);
    put('Hand' + side, hand);
    put('Fingers' + side, rotation(-curl), true);
  }
  function foot(s, pitch, yaw, toe, roll = 0) {
    const side = s < 0 ? 'L' : 'R';
    put('Foot' + side, rotation(pitch, yaw, roll));
    put('Toe' + side, rotation(-toe), true);
  }
  function plant(s, { x, y = 0.105, z, pitch = 1.701, yaw = s * 0.1, toe = 0, pole = 0.14 }) {
    const side = s < 0 ? 'L' : 'R';
    const hip = positions[index['Thigh' + side]].clone().applyQuaternion(rotations[0]).add(at[0]);
    const a = length('Shin' + side),
      b = length('Foot' + side);
    const axis = vec(x, y, z).sub(hip);
    const d = clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 0.002);
    axis.normalize();
    // Choose a knee plane perpendicular to the ankle line even when
    // landing seated. A fixed +Z pole flips as the heel passes hip height.
    const forward = vec(s * pole, axis.z, -axis.y);
    forward.addScaledVector(axis, -forward.dot(axis)).normalize();
    const along = (d * d + a * a - b * b) / (2 * d);
    const thigh = forward.multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(axis, along);
    const shin = axis.multiplyScalar(d).sub(thigh);
    const rest = rotation(pi, s * 0.08);
    put('Thigh' + side, pointAlong(rest, thigh));
    put('Shin' + side, pointAlong(rest, shin));
    foot(s, pitch, yaw, toe);
  }
  function fold(s, upper, lower, boot) {
    const side = s < 0 ? 'L' : 'R';
    const hip = positions[index['Thigh' + side]].clone().applyQuaternion(rotations[0]).add(at[0]);
    upper = floorLimit(upper, hip.y, length('Shin' + side), 0.105, s);
    const kneeY = hip.y + up.clone().applyQuaternion(upper).y * length('Shin' + side);
    const sole = vec(0, 1, 0).applyQuaternion(boot.clone().multiply(rotation(-1.701)).invert());
    const clearance =
      0.069 * Math.abs(sole.x) +
      Math.max(0.104 * sole.y, -0.026 * sole.y) +
      Math.max(-0.197 * sole.z, 0.081 * sole.z);
    put('Thigh' + side, upper);
    put('Shin' + side, floorLimit(lower, kneeY, length('Foot' + side), clearance, s));
    put('Foot' + side, boot);
    put('Toe' + side, rotation(0), true);
  }
  function write(buffer, start) {
    at[0].clone().multiplyScalar(scale).toArray(buffer, start);
    local.forEach((q, i) => q.toArray(buffer, start + 3 + i * 4));
  }
  return { torso, arm, plant, fold, write, scale, hip: (0.116 * width) / scale };
}

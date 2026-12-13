import { pi, ramp, pulse } from './kinematics.js';

// A stride is one whole cycle in metres. Stance is the planted fraction of
// each foot's cycle. A delayed right heel strike gives a limp its uneven beat.
const walk = (stride, speed, bias, bounce, options = {}) => ({
  stride,
  speed,
  bias,
  bounce,
  offset: 0.5,
  stance: [0.59, 0.59],
  lift: [0.1, 0.1],
  ...options,
});

export const GAITS = {
  Hitch: walk(0.97, 0.91, 0.32, 0.11, { offset: 0.36, stance: [0.68, 0.55], lift: [0.13, 0.026] }),
  Haul: walk(1.13, 1.05, -0.16, 0.18, { offset: 0.55, lift: [0.068, 0.09] }),
  Lurch: walk(1.04, 1.09, 0.29, 0.08, { offset: 0.44, stance: [0.64, 0.57], lift: [0.08, 0.14] }),
  Creep: walk(0.94, 0.82, -0.08, 0.09, { stance: [0.67, 0.67], lift: [0.052, 0.052] }),
  Bound: walk(1.22, 1.12, 0.04, 0.19, { stance: [0.5, 0.5], lift: [0.19, 0.16] }),
  Reach: walk(1.04, 0.87, -0.22, 0.08, { offset: 0.56, lift: [0.046, 0.09] }),
  Reel: walk(1.11, 0.99, 0.31, 0.11, { offset: 0.43, lift: [0.13, 0.05] }),
  Scramble: walk(1.07, 1.04, -0.14, 0.15, { stance: [0.53, 0.53], lift: [0.1, 0.17] }),
  Pounce: walk(1.59, 1, 0, 0, { stance: [0.41, 0.41], lift: [0.18, 0.24] }),
  Sprint: walk(1.83, 1, 0, 0, { stance: [0.38, 0.38], lift: [0.235, 0.22] }),
  Rush: walk(1.72, 1, 0, 0, { stance: [0.42, 0.42], lift: [0.22, 0.17] }),
  Heave: walk(1.12, 0.84, 0.19, 0.21, { offset: 0.45, stance: [0.65, 0.59], lift: [0.12, 0.062] }),
  March: walk(1.29, 1.11, 0.04, 0.2, { lift: [0.18, 0.18] }),
  Drag: walk(1.11, 0.93, -0.29, 0.07, { offset: 0.62, stance: [0.57, 0.68], lift: [0.027, 0.12] }),
};

export const SPRINTS = {
  shrieker: 'Sprint',
  'shrieker-scuttler': 'Pounce',
  'shrieker-alt': 'Rush',
};

export const WALKS = {
  shambler: ['Hitch', 'Lurch'],
  'shambler-alt': ['Haul', 'Hitch'],
  'shambler-hush': ['Creep'],
  shrieker: ['Bound', 'Reel'],
  'shrieker-alt': ['Reach', 'Bound'],
  'shrieker-scuttler': ['Scramble'],
  brute: ['Heave', 'Drag'],
  'brute-alt': ['March', 'Heave'],
};

// Neutral heights, torso pitch, lateral load transfer, shoulder counterturn,
// vertical excursion and roll. Differences in timing are authored below.
const profiles = {
  Hitch: [0.813, 0.42, 0.056, 0.2, 0.027, 0.12],
  Haul: [0.822, 0.31, 0.077, 0.32, 0.037, 0.19],
  Lurch: [0.787, 0.46, 0.048, 0.23, 0.033, 0.14],
  Creep: [0.652, 0.82, 0.059, 0.16, 0.016, 0.076],
  Bound: [0.766, 0.59, 0.044, 0.31, 0.056, 0.13],
  Reach: [0.786, 0.32, 0.053, 0.19, 0.023, 0.12],
  Reel: [0.75, 0.58, 0.085, 0.34, 0.039, 0.29],
  Scramble: [0.598, 1.26, 0.075, 0.32, 0.044, 0.23],
  Pounce: [0.64, 1.08, 0.038, 0.38, 0.066, 0.16],
  Rush: [0.724, 0.69, 0.038, 0.4, 0.063, 0.14],
  Sprint: [0.74, 0.53, 0.034, 0.45, 0.072, 0.12],
  Heave: [0.79, 0.45, 0.102, 0.31, 0.038, 0.265],
  March: [0.82, 0.2, 0.045, 0.24, 0.044, 0.085],
  Drag: [0.778, 0.48, 0.081, 0.22, 0.028, 0.18],
};

export function stridePose(body, name, cycle) {
  const walk = GAITS[name];
  const [height, pitch, shift, turn, bounce, sway] = profiles[name];
  const a = cycle * 2 * pi;
  const run = walk.stance[0] < 0.5;
  const heavy = ['March', 'Heave', 'Drag', 'Haul'].includes(name);
  const sneak = name === 'Creep',
    low = name === 'Scramble' || name === 'Pounce';
  const swing = Math.cos(a - 0.19),
    transfer = Math.sin(a + 0.21);
  const compress = Math.cos(2 * a - 0.82);
  const lag = heavy ? 0.48 : 0.29;
  const hitch = Math.max(0, -Math.sin(a - 0.28)) ** 2;
  const badLeg = name === 'Hitch' || name === 'Lurch' ? hitch : name === 'Drag' ? Math.max(0, Math.sin(a)) ** 2 : 0;
  const drop = name === 'Lurch' ? 0.32 : 0.19;
  const lean = pitch + drop * badLeg + (0.035 + bounce * 0.55) * Math.sin(2 * a - 0.96);
  const roll =
    sway * Math.sin(a - lag) +
    (name === 'Hitch'
      ? 0.12 + 0.18 * hitch
      : name === 'Reach' || name === 'Lurch'
        ? -0.14
        : name === 'Drag'
          ? -0.21
          : 0);
  const twist = -turn * Math.cos(a - lag) + (name === 'Lurch' ? 0.22 : 0);
  const x = -shift * transfer,
    bank = -0.067 * Math.sin(a + 0.55),
    swivel = 0.13 * swing;
  const feet = [];
  let y = height - bounce * compress - badLeg * 0.074;
  for (const s of [-1, 1]) {
    const i = s < 0 ? 0 : 1;
    const phase = (cycle + (i ? walk.offset : 0)) % 1;
    const stance = walk.stance[i],
      u = Math.max(0, (phase - stance) / (1 - stance));
    const drag = walk.lift[i] < 0.04;
    const lift = Math.sin(pi * u) ** 2;
    const push = pulse(u, 0, 0.23, 0.69);
    const land = pulse(u, 0.58, 0.83, 1);
    // Heel first on a long step. A creeping foot tests the floor with
    // its toe. A dragging foot sweeps out instead of clearing the floor.
    const toeOff = drag ? 0.09 : sneak ? 0.22 : run ? 0.82 : 0.46;
    const heel = sneak ? -0.08 : drag ? 0.028 : 0.17;
    const foot = {
      x: s * (body.hip + 0.018 + (drag ? 0.088 : heavy ? 0.053 : 0.033) * lift),
      y: 0.105 + walk.lift[i] * lift + 0.096 * toeOff * push + 0.064 * Math.abs(heel) * land,
      z: (walk.stride / body.scale) * (stance * 0.5 - phase + ramp(u, 0, 1)),
      pitch: 1.701 + toeOff * push - heel * land,
      toe: toeOff * 0.8 * push,
      yaw: s * (0.105 + (drag ? 0.34 : 0.07) * lift),
    };
    // Lower the pelvis before a straight knee would force a foot to slip.
    const dx = foot.x - x - s * body.hip,
      dz = foot.z + 0.01 + s * body.hip * swivel;
    const limit = foot.y + Math.sqrt(Math.max(0.1, 0.801 ** 2 - dx * dx - dz * dz)) - s * body.hip * bank;
    y = Math.min(y, limit);
    feet.push(foot);
  }
  body.torso({
    x,
    y,
    bank,
    swivel,
    lean,
    roll,
    twist,
    pelvis: 0.09 + 0.045 * compress,
    waist: lean * 0.67 - 0.04 * Math.cos(2 * a),
    nod: 0.18 * lean + 0.064 * Math.sin(2 * a - 1.25) + 0.09 * badLeg,
    tilt:
      0.29 * roll + (name === 'Hitch' ? -0.28 : name === 'Reach' ? 0.23 : sneak ? -0.16 : 0.05 * Math.sin(a - 0.92)),
    gaze: (sneak ? 0.21 : 0.055) * Math.sin(a - 0.81) - 0.21 * twist,
    jaw: 0.055 * Math.sin(2 * a - 1.6) + (run ? 0.21 : 0.04),
  });
  for (const s of [-1, 1]) {
    body.plant(s, feet[s < 0 ? 0 : 1]);
    const drive = s * Math.cos(a - lag - 0.11);
    const trailing = s * Math.cos(a - lag - 0.64);
    let reach,
      bend,
      spread,
      cross = 0.08,
      wrist = 0.18 + 0.15 * trailing,
      curl = 0.28 + 0.12 * drive;
    switch (name) {
      case 'Hitch':
        reach = s > 0 ? 1.03 + 0.32 * drive : 0.09 + 0.32 * drive;
        bend = s > 0 ? 0.42 + 0.18 * trailing : 0.14;
        spread = 0.18;
        cross = s > 0 ? 0.21 : -0.08;
        break;
      case 'Haul':
        reach = 0.2 + 0.67 * drive;
        bend = 0.28 + 0.19 * trailing;
        spread = 0.26;
        cross = -0.12;
        break;
      case 'Lurch':
        reach = s < 0 ? 1.21 + 0.39 * drive : 0.34 + 0.26 * drive;
        bend = s < 0 ? 0.31 : 0.87 + 0.22 * trailing;
        spread = 0.23;
        cross = 0.33;
        break;
      case 'Creep':
        reach = 0.36 + 0.2 * drive;
        bend = 1.88 - 0.26 * trailing;
        spread = 0.07 + 0.05 * drive;
        cross = 0.53 + 0.1 * trailing;
        wrist = -0.14;
        curl = 0.56 + 0.12 * trailing;
        break;
      case 'Bound':
        reach = 0.14 + 0.93 * drive;
        bend = 1.06 + 0.23 * trailing;
        spread = 0.25;
        cross = 0.32;
        break;
      case 'Reach':
        reach = 1.26 - 0.16 * s + 0.23 * drive;
        bend = 0.37 - 0.15 * trailing;
        spread = 0.12;
        cross = 0.33;
        wrist = 0.46 + 0.16 * trailing;
        break;
      case 'Reel':
        reach = 0.51 + 0.58 * drive;
        bend = 0.56 + 0.21 * trailing;
        spread = 0.54 + 0.23 * s * transfer;
        cross = -0.09;
        break;
      case 'Scramble':
      case 'Pounce':
        reach = 0.57 + (run ? 1.07 : 0.78) * drive;
        bend = 0.74 + 0.32 * trailing;
        spread = 0.65 - 0.21 * drive;
        cross = 0.19;
        wrist = 0.49;
        break;
      case 'Rush':
        reach = s < 0 ? 1.1 + 0.53 * drive : 0.33 + 1.03 * drive;
        bend = s < 0 ? 0.48 - 0.2 * trailing : 0.88 + 0.32 * trailing;
        spread = 0.29 - 0.12 * drive;
        cross = 0.35;
        break;
      case 'Sprint':
        reach = 0.19 + 1.21 * drive;
        bend = 1.28 + 0.22 * trailing;
        spread = 0.24;
        cross = 0.34;
        break;
      case 'Heave':
        reach = 0.29 + 0.51 * drive;
        bend = 0.53 + 0.22 * trailing;
        spread = 0.46;
        cross = 0.17;
        break;
      case 'March':
        reach = 0.13 + 0.69 * drive;
        bend = 0.43 + 0.15 * trailing;
        spread = 0.26;
        cross = 0.1;
        curl = 0.65 + 0.09 * trailing;
        break;
      case 'Drag':
        reach = s < 0 ? 0.78 + 0.34 * drive : -0.07 + 0.21 * drive;
        bend = s < 0 ? 0.62 - 0.25 * trailing : 0.18;
        spread = 0.39;
        cross = s < 0 ? 0.38 : -0.12;
        break;
    }
    body.arm(s, {
      reach,
      bend,
      spread,
      cross,
      wrist,
      curl,
      twist: 0.22 * trailing,
      push: 0.08 + 0.13 * drive,
      shrug: (low ? 0.17 : 0.035) + 0.086 * s * Math.sin(a - 0.52),
    });
  }
}

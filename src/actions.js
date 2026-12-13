import { curve, pi, pulse, ramp, rotation } from './kinematics.js';

// Lead side, backswing, outward arc, height of the load, second hand.
// A heavy overhead blow has a different silhouette and path from a hook.
const styles = {
  shambler: [1, 0.76, 1.03, 0.06, false],
  'shambler-alt': [-1, 1.69, 0.87, 0.38, false],
  'shambler-hush': [-1, 0.46, 0.31, -0.09, true],
  shrieker: [-1, 0.41, 1.12, 0.11, false],
  'shrieker-alt': [1, 1.05, 0.64, 0.21, true],
  'shrieker-scuttler': [1, -0.41, 0.72, -0.19, false],
  brute: [-1, 2.15, 0.65, 0.47, true],
  'brute-alt': [1, 1.22, 1.16, 0.24, false],
};

export function attackPose(body, appearance, ambush, t, contact) {
  const [side, backswing, arc, loadHeight, both] = styles[appearance];
  const heavy = appearance.startsWith('brute');
  const low = appearance === 'shrieker-scuttler' || appearance === 'shambler-hush';
  // Normalized time before contact. Keep anticipation long, drive the weight
  // off the rear foot, then let the hand arrive after the hips and shoulder.
  const a = t / contact;
  const recovery = (t - contact) / (1 - contact);
  const load = pulse(a, 0, 0.55, 0.93);
  const drive = ramp(a, 0.49, 0.976) * (1 - ramp(recovery, 0.24, 1));
  const follow = pulse(recovery, -0.04, 0.28, 0.94);
  const lead = ambush ? 0.34 : heavy ? 0.2 : 0.235;
  const step = ramp(a, 0.43, 0.91) * (1 - ramp(recovery, 0.43, 1));
  const air = pulse(a, 0.43, 0.67, 0.91) + pulse(recovery, 0.43, 0.71, 1);
  const z = lead * drive - (ambush ? 0.13 : 0.084) * load + 0.031 * follow;
  const x = side * (0.07 * load - 0.068 * drive - 0.042 * follow);
  const pitch =
    (low ? 0.81 : 0.36) +
    (low ? 0.11 : -loadHeight) * load +
    (low ? 0.08 : ambush ? 0.56 : 0.35) * drive +
    0.13 * follow;
  const wind = (ambush ? 0.26 : 0.54) * pulse(a, 0.08, 0.54, 0.94);
  const strike = ramp(a, 0.62, 1.02) * (1 - ramp(recovery, 0.35, 0.98));
  const twist = side * (wind - (ambush ? 0.18 : 0.38) * strike - 0.27 * follow);
  const height = low ? 0.66 : 0.821;
  body.torso({
    x,
    y: height - (ambush ? 0.143 : 0.094) * load + (low ? 0.036 : ambush ? -0.122 : -0.072) * drive - 0.059 * follow,
    z,
    pelvis: 0.08 + 0.22 * drive,
    swivel: side * (0.19 * load - 0.18 * drive),
    bank: side * 0.065 * step,
    lean: pitch,
    waist: pitch * 0.74,
    twist,
    roll: side * (0.125 * load - 0.155 * drive - 0.09 * follow),
    nod: 0.12 - 0.18 * load - (low ? 0.28 : 0.16) * drive + 0.36 * follow,
    gaze: -twist * 0.25,
    tilt: side * (0.1 - 0.23 * drive),
    jaw: 0.06 + 0.37 * pulse(a, 0.33, 0.91, 1.44),
  });
  for (const s of [-1, 1]) {
    const front = s === side;
    const footZ = front ? 0.052 + step * (lead + 0.16) : -0.081 + 0.115 * drive;
    body.plant(s, {
      x: s * (body.hip + 0.052 + 0.046 * air),
      z: footZ,
      y: 0.105 + (front ? 0.139 * air : 0.069 * drive),
      pitch: 1.701 + (front ? 0.29 * air : 0.53 * drive),
      toe: front ? 0.22 * air : 0.44 * drive,
    });
    if (front || ambush || both) {
      const delay = front ? 0 : 0.076;
      const b = a - delay;
      const ready = pulse(b, 0.015, 0.53, 0.98);
      const whip = ramp(b, low ? 0.52 : 0.605, 1.01) * (1 - ramp(recovery, 0.24, 1));
      const drag = pulse(recovery - delay, -0.015, 0.32, 0.9);
      const extension = ramp(b, 0.69, 1.01) * (1 - ramp(recovery, 0.07, 0.74));
      const rest = low ? 0.52 : 0.37;
      const loaded = ambush ? -0.26 : front ? backswing : backswing * 0.76;
      const overhead = loaded > 1.55;
      const contactReach = heavy ? 1.76 : low || ambush ? 1.96 : 1.87;
      const reach = rest + (loaded - rest) * ready + (contactReach - rest) * whip - (overhead ? 1.08 : 0.67) * drag;
      const bend = 0.64 + (ambush ? 0.28 : overhead ? 0.73 : 0.47) * ready - 0.53 * extension + 0.12 * drag;
      body.arm(s, {
        reach,
        bend,
        spread:
          0.26 +
          ((ambush ? 0.59 : arc) - 0.26) * ready -
          (ambush || both ? 0.155 : 0.32) * whip -
          (ambush || both ? 0.1 : 0.38) * drag,
        cross: 0.17 - 0.28 * ready + (ambush || both ? 0.07 : heavy ? 0.31 : 0.19) * whip + 0.23 * drag,
        push: 0.04 - 0.28 * ready + 0.36 * whip,
        shrug: 0.035 + 0.26 * ready + 0.08 * whip,
        wrist: 0.27 + 0.41 * ready - 0.39 * extension + 0.47 * drag,
        twist: 0.17 - 0.49 * ready + 0.46 * drag,
        curl: 0.41 + 0.35 * ready - 0.39 * extension + 0.44 * drag,
      });
    } else {
      // The off arm counterbalances the trunk and drags behind in recovery.
      body.arm(s, {
        reach: 0.38 + 0.71 * load - 0.84 * drive,
        bend: 0.8 + 0.41 * load - 0.59 * drive,
        spread: 0.26 + 0.32 * drive,
        cross: 0.38 - 0.57 * drive,
        shrug: -0.14 * load,
        push: -0.17 * drive,
      });
    }
  }
}

// Reactions use a distinct base of support rather than bending an upright
// walk in half. A stumble drives a catch step then brings the rear foot up.
export function reactionPose(body, kind, action, t) {
  const heavy = kind === 'brute',
    fast = kind === 'shrieker';
  const cycle = t * 2 * pi;
  const breath = Math.sin(cycle);
  const hit = action.startsWith('Hit');
  const stumble = action === 'Stumble',
    cover = action === 'Cover';
  const load = action === 'BurstLoad',
    brake = action === 'Brake';
  const launch = action === 'Start';
  const turn = action === 'TurnL' ? -1 : action === 'TurnR' ? 1 : 0;
  const front = action === 'HitFront' ? -1 : action === 'HitBack' ? 1 : 0;
  const side = action === 'HitLeft' ? 1 : action === 'HitRight' ? -1 : 0;
  const kick = hit ? pulse(t, 0, 0.29, 0.95) : 0;
  const snag = stumble ? pulse(t, 0.02, 0.34, 0.74) : 0;
  const catchStep = stumble ? pulse(t, 0.25, 0.58, 1) : 0;
  const brace = brake ? pulse(t, 0, 0.4, 1) : 0;
  const crouch = load ? pulse(t, 0, 0.66, 1.23) : 0;
  const start = launch ? ramp(t, 0, 0.8) : 0;
  const sway = 0.024 * breath;
  const lean =
    (cover ? 0.73 : fast ? 0.47 : heavy ? 0.29 : 0.34) +
    0.043 * breath +
    0.43 * front * kick +
    0.53 * snag +
    0.46 * catchStep -
    0.54 * brace +
    0.49 * crouch +
    0.29 * start;
  body.torso({
    x: sway + 0.047 * side * kick - 0.094 * snag + 0.126 * catchStep + 0.088 * turn,
    y:
      (cover ? 0.684 : 0.828) +
      0.013 * Math.cos(cycle) -
      0.092 * kick -
      0.16 * snag -
      0.133 * catchStep -
      0.11 * brace -
      0.19 * crouch -
      0.1 * start,
    z: 0.083 * front * kick + 0.09 * snag + 0.055 * catchStep - 0.092 * brace - 0.085 * crouch + 0.08 * start,
    pelvis: 0.08 + 0.13 * snag,
    bank: 0.14 * snag - 0.16 * catchStep,
    swivel: 0.16 * turn - 0.16 * snag,
    lean,
    roll: 0.088 * breath - 0.39 * side * kick + 0.29 * snag - 0.32 * catchStep - 0.17 * turn,
    twist: 0.085 * Math.cos(cycle) + 0.34 * turn - 0.29 * catchStep + 0.21 * snag + 0.25 * side * kick,
    nod: 0.13 + 0.052 * Math.sin(cycle - 0.7) + 0.54 * front * kick + 0.62 * snag + 0.17 * catchStep - 0.32 * crouch,
    tilt: 0.11 * Math.cos(cycle + 0.3) - 0.54 * side * kick + 0.31 * snag - 0.19 * catchStep,
    gaze: 0.18 * Math.sin(cycle - 0.38) + 0.48 * turn + 0.31 * side * kick + (cover ? 0.39 : 0),
    jaw: 0.08 + 0.064 * breath + 0.32 * crouch + 0.17 * snag + 0.12 * kick,
  });
  for (const s of [-1, 1]) {
    const lead = s === 1;
    const lift = stumble ? (lead ? pulse(t, 0.17, 0.36, 0.54) : pulse(t, 0.56, 0.7, 0.9)) : 0;
    const step = stumble ? (lead ? ramp(t, 0.19, 0.54) : ramp(t, 0.53, 0.89)) : 0;
    body.plant(s, {
      x: s * (body.hip + 0.05 + 0.105 * lift + 0.035 * brace),
      y: 0.105 + 0.136 * lift + 0.09 * start * (lead ? 1 : 0),
      z:
        (lead ? -0.12 : 0.09) +
        (lead ? 0.39 : -0.21) * step +
        0.23 * s * brace -
        0.14 * s * crouch -
        0.18 * s * start,
      pitch: 1.701 + 0.56 * lift,
      toe: 0.34 * lift,
    });
    const out = stumble ? pulse(t, lead ? 0.22 : 0.08, lead ? 0.54 : 0.36, 0.96) : 0;
    const swing = turn * 0.47 * Math.cos(cycle) * s;
    body.arm(s, {
      reach:
        (cover ? 0.66 : 0.28) +
        s * 0.16 +
        0.12 * breath +
        0.34 * kick +
        (lead ? 1.34 : -0.81) * out +
        0.94 * brace -
        0.68 * s * crouch +
        swing,
      bend: (cover ? 1.52 : 0.54) - 0.28 * out + 0.21 * kick + 0.28 * crouch - 0.12 * breath,
      spread: 0.28 + 0.39 * kick + (lead ? 0.32 : 0.89) * out + 0.28 * brace + 0.14 * crouch,
      cross: (cover ? 0.53 : 0.13) - 0.18 * kick - (lead ? 0.09 : 0.82) * out + 0.3 * crouch,
      wrist: 0.27 + 0.29 * out + 0.34 * kick,
      curl: 0.37 + 0.19 * Math.sin(cycle - 0.66) - 0.36 * out,
      push: 0.06 + 0.29 * s * out,
      shrug: 0.19 * kick + 0.23 * out + 0.24 * crouch,
    });
  }
}

// Separate pelvis, rib, shoulder and skull impacts. Motion is keyed in
// normalized time so heavy bodies can take longer without a slow-motion tail.
export function collapsePose(body, kind, direction, t) {
  const forward = direction === 'Back';
  const side = direction === 'Right' ? -1 : direction === 'Left' ? 1 : 0;
  const heavy = kind === 'brute',
    light = kind === 'shrieker';
  const buckle = pulse(t, 0.045, 0.28, 0.54);
  const shock = pulse(t, 0, 0.105, 0.31);
  const loose = ramp(t, 0.1, 0.52);
  const ground = heavy ? 0.19 : 0.155;
  const lag = heavy ? 0.03 : 0;
  const flop = curve(t, 0, 0, 0.25, 0.094, 0.51, 0.44, 0.72, 0.52, 1, 0.535);
  const slide = curve(t, 0, 0, 0.16, 0.036, 0.4, 0.24, 0.58, 0.395, 0.73, 0.432, 1, 0.44);
  if (side) {
    const tip = curve(t, 0, 0, 0.14, 0.15, 0.31, 0.39, 0.52, 0.96, 0.645, 1.6, 0.7, 1.52, 0.79, 1.59, 1, 1.58);
    const y = curve(
      t,
      0,
      0.82,
      0.12,
      0.785,
      0.27,
      0.645,
      0.52,
      ground + 0.083,
      0.585,
      ground + 0.127,
      0.665,
      ground + 0.078,
      1,
      ground + 0.073,
    );
    body.torso({
      x: side * slide,
      y,
      z: 0.048 * buckle + 0.094 * loose,
      sideFall: -side * (tip + 0.184 * ramp(t, 0.43, 0.72)),
      pelvis: 0.18 + 0.29 * buckle,
      waist: 0.21 + 0.42 * buckle,
      lean: 0.34 + 0.37 * buckle - 0.18 * loose,
      bank: -side * 0.13 * shock,
      swivel: side * 0.31 * loose,
      twist: side * (0.16 - 1.035 * loose),
      roll: -side * (0.25 * shock + 0.156 * loose),
      gaze: -side * 0.97 * loose,
      nod: 0.18 + 0.39 * buckle + 0.18 * loose,
      tilt:
        side * curve(t, 0, 0, 0.12, -0.32, 0.42, 0.26, 0.62, 0.21, 0.707, -0.68, 0.78, -0.36, 0.89, -0.58, 1, -0.56),
      jaw: 0.31 * shock + 0.1 * loose,
    });
  } else if (forward) {
    // Trip onto both knees, throw the palms down, then fold at the elbows.
    const y = curve(
      t,
      0,
      0.812,
      0.11,
      0.85,
      0.23,
      0.681,
      0.39,
      0.465,
      0.438,
      0.497,
      0.55,
      0.421,
      0.715,
      ground,
      0.77,
      ground + 0.025,
      0.86,
      ground,
      1,
      ground,
    );
    body.torso({
      x: 0.081 * buckle - 0.085 * loose,
      y,
      z: flop,
      pelvis: curve(t, 0, 0.07, 0.36, 0.37, 0.54, 0.62, 0.74, 1.51, 1, 1.53),
      waist: curve(t, 0, 0.17, 0.39, 0.73, 0.54, 1.05, 0.7, 1.6, 0.77, 1.51, 1, 1.55),
      lean: curve(t, 0, 0.39, 0.13, 0.74, 0.34, 0.61, 0.55, 1.25, 0.689, 1.63, 0.752, 1.49, 0.88, 1.57, 1, 1.57),
      twist: 0.25 * buckle - 0.08 * loose,
      roll: 0.17 * buckle - 0.105 * loose,
      nod: curve(t, 0, 0.13, 0.19, 0.81, 0.39, 0.35, 0.58, 1.14, 0.71, 1.77, 0.763, 1.39, 0.846, 1.6, 1, 1.54),
      tilt: -0.14 * buckle,
      gaze: 0.14 * shock + 0.98 * ramp(t, 0.48, 0.79),
      jaw: 0.19 * buckle + 0.1 * loose,
    });
  } else {
    // Heels skid out. The pelvis hits first, the ribs and head trail it.
    body.torso({
      x: -0.064 * buckle + 0.065 * loose,
      y: curve(
        t,
        0,
        0.816,
        0.12,
        0.84,
        0.26,
        0.676,
        0.41,
        0.414,
        0.528,
        ground,
        0.585,
        ground + 0.044,
        0.674,
        ground,
        1,
        ground,
      ),
      z: -slide,
      pelvis: curve(
        t,
        0,
        0.065,
        0.19,
        -0.045,
        0.41,
        -0.41,
        0.535,
        -0.72,
        0.7,
        -1.4,
        0.79,
        -1.31,
        0.9,
        -1.45,
        1,
        -1.51,
      ),
      waist: curve(
        t,
        0,
        0.19,
        0.21,
        0.09,
        0.4,
        -0.13,
        0.54,
        -0.69,
        0.697,
        -1.58,
        0.757,
        -1.47,
        0.87,
        -1.59,
        1,
        -1.59,
      ),
      lean: curve(
        t,
        0,
        0.34,
        0.144,
        -0.19,
        0.321,
        0.25,
        0.505,
        -0.18,
        0.606,
        -0.88,
        0.69,
        -1.65,
        0.762,
        -1.44,
        0.86,
        -1.58,
        1,
        -1.61,
      ),
      twist: 0.34 * shock - 0.23 * buckle + 0.09 * loose,
      roll: -0.11 * buckle + 0.09 * loose,
      nod: curve(
        t,
        0,
        0.1,
        0.138,
        -0.53,
        0.31,
        0.3,
        0.55,
        0.15,
        0.667,
        -0.84,
        0.735,
        -1.81,
        0.805,
        -1.36,
        0.884,
        -1.57,
        1,
        -1.69,
      ),
      tilt: 0.19 * shock - 0.21 * loose,
      gaze: 0.53 * ramp(t, 0.51, 0.83),
      jaw: 0.26 * shock + 0.12 * loose,
    });
  }
  for (const s of [-1, 1]) {
    const beat = t - (s > 0 ? 0.04 : 0);
    const flail = pulse(beat, 0.045, 0.31, 0.682);
    const settle = ramp(beat, 0.37, 0.77 + lag);
    const rebound = pulse(beat, 0.63, 0.72, 0.87);
    if (side) {
      const under = s === side;
      const roll = -side * curve(t, 0, 0, 0.28, 0.22, 0.55, 1.26, 0.66, 1.58, 0.8, 1.47, 1, 1.51);
      const fold = 0.4 + ((under ? 0.71 : 1.12) - 0.4) * loose + 0.33 * buckle;
      const tilt = rotation(0, 0, roll + (under ? 0 : side * 0.39 * settle));
      body.fold(
        s,
        tilt.clone().multiply(rotation(pi - fold)),
        tilt.clone().multiply(rotation(pi + 0.4 - 0.03 * loose + 0.38 * buckle)),
        tilt.clone().multiply(rotation(1.701 + 0.78 * loose, s * 0.19)),
      );
      body.arm(s, {
        reach: under ? 0.41 + 0.87 * loose : 0.29 + 0.84 * flail + 0.46 * loose,
        spread: under ? 0.21 + 0.27 * flail : 0.34 + 0.91 * flail + 0.57 * settle,
        bend: under ? 0.41 - 0.35 * loose : 0.31 - 0.24 * settle,
        cross: under ? 0.09 : 0.38 * settle,
        wrist: 0.09,
        twist: 0.44 * s * settle,
        push: under ? 0.45 * loose : 0,
        shrug: 0.15 * flail,
        curl: 0.23 + 0.27 * settle,
        ground: true,
      });
    } else if (forward) {
      const knee = curve(
        t,
        0,
        0.38,
        0.22,
        0.59,
        0.404,
        0.19,
        0.54,
        -0.19,
        0.724,
        -1.44,
        0.77,
        -1.36,
        0.9,
        -1.5,
        1,
        -1.5,
      );
      const shin = curve(
        t,
        0,
        -0.4,
        0.245,
        -0.87,
        0.4,
        -1.57,
        0.58,
        -1.78,
        0.739,
        -2.29,
        0.85,
        -1.49,
        0.935,
        -1.68,
        1,
        -1.48,
      );
      body.fold(
        s,
        rotation(pi - knee, 0, -s * (0.104 + 0.22 * loose), 'XZY'),
        rotation(pi - shin + s * 0.065 * loose, 0, -s * 0.18, 'XZY'),
        rotation(1.701 + 1.55 * ramp(t, 0.13, 0.45) + 1.09 * ramp(t, 0.66, 0.92), s * 0.32),
      );
      body.arm(s, {
        reach: 0.27 + 0.59 * flail + 0.36 * settle,
        bend: 0.41 - 0.24 * flail + 0.68 * settle,
        spread: 0.23 + 0.23 * flail + 0.76 * settle,
        cross: 0.1 + 0.33 * settle,
        push: 0.24 * flail,
        shrug: -0.13 * settle,
        wrist: 0.09 - 0.47 * flail + 0.32 * settle,
        curl: 0.21,
        ground: true,
      });
    } else {
      const slideFoot = ramp(beat, 0.275, 0.649);
      const lift = pulse(beat, 0.37, 0.56, 0.76);
      body.plant(s, {
        x: s * (body.hip + 0.021 + (0.13 + (light ? 0.07 : 0)) * slideFoot),
        y: 0.105 + lift * (s < 0 ? 0.186 : 0.082),
        z: s * 0.069 * (1 - slideFoot) + (s < 0 ? 0.286 : 0.326) * slideFoot,
        pitch: 1.701 - 1.36 * slideFoot,
        yaw: s * (0.09 + 0.42 * slideFoot),
        pole: 0.14 + 0.14 * slideFoot,
      });
      body.arm(s, {
        reach: 0.35 + flail * (s > 0 ? 1.45 : 0.81) - 0.45 * settle + 0.34 * rebound,
        bend: 0.53 + 0.53 * flail - 0.37 * settle,
        spread: 0.26 + 0.72 * flail + (s > 0 ? 1.02 : 0.63) * settle,
        cross: 0.17 - 0.48 * flail - (s > 0 ? 1.04 : 0.73) * settle,
        twist: -0.52 * settle,
        wrist: 0.25 + 0.52 * flail - 0.39 * settle,
        curl: 0.23 + 0.24 * settle,
        ground: true,
      });
    }
  }
}

// The Buried climbs through the floor in uneven pulls. One hand breaks
// through first, then the other plants while the neck and shoulders turn.
export function emergePose(body, progress) {
  const t = progress * 25; // Keys below are authored in seconds on the 25 s clip.
  const struggle = Math.sin(2.9*t + .45*Math.sin(1.3*t));
  const lift = curve(t, 0,-1.32, .68,-.884, 1.2,-.91, 2.8,-.793, 4.5,-.62,
    5.8,-.49, 7.1,-.52, 8.3,-.38, 11,-.32, 12.8,-.33, 14.3,-.17, 17,-.09,
    18,-.14, 19.6,.01, 22,.12, 23.9,.07, 24.7,.42, 25,.4);
  const pull = pulse(t, 4, 6, 8) + pulse(t, 11, 14, 16) + pulse(t, 18, 19.5, 21);
  const grab = ramp(t, 23.7, 24.88);
  const lean = .46 + .21*pull + .065*struggle - .24*grab;
  body.torso({
    x: .042*struggle, y: lift + .014*struggle, z: -.15 + .14*grab,
    pelvis: .14, lean, waist: lean*.6, twist: .24*struggle, roll: -.13*struggle,
    nod: .18 - .84*ramp(t, 4, 7) + .28*pull + .09*Math.sin(t*2.1),
    gaze: .1*Math.sin(t*1.7), tilt: -.18 + .12*struggle,
    jaw: .2 + .15*Math.sin(t*3.3) + .22*grab,
  });
  for (const side of [-1, 1]) {
    const delay = side < 0 ? 0 : 2.35;
    const first = ramp(t, delay, .58 + delay) * (1 - ramp(t, 2.7 + delay, 7.5 + delay));
    const claw = .5 + .5*side*struggle;
    const stretch = claw * ramp(t, 5, 9);
    const brace = .48*pulse(t, 5.9, 10.8, 19)*(1-.64*claw);
    const reach = 1.3 + 1.37*first - .78*ramp(t, 6, 11) + stretch*.89 + brace;
    body.arm(side, {
      reach: reach*(1-grab) + 1.91*grab, bend: .3 + .57*(1-claw)*(1-grab),
      spread: .25 + .28*claw - .18*grab, cross: .06 + .16*claw,
      push: .21*stretch + .32*grab, shrug: .12*first, wrist: .39 - .24*stretch,
      curl: .17 + .72*(1-claw) + .17*grab,
    });
    body.plant(side, { x: side*.17, y: lift-.71, z: -.46 + .13*side });
  }
}

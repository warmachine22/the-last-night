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
  Rush: walk(1.72, 1, 0, 0, { stance: [0.42, 0.42], lift: [0.22, 0.17] }),
  Heave: walk(1.12, 0.84, 0.19, 0.21, { offset: 0.45, stance: [0.65, 0.59], lift: [0.12, 0.062] }),
  March: walk(1.29, 1.11, 0.04, 0.2, { lift: [0.18, 0.18] }),
  Drag: walk(1.11, 0.93, -0.29, 0.07, { offset: 0.62, stance: [0.57, 0.68], lift: [0.027, 0.12] }),
};

export const SPRINTS = {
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

// Describe the silhouette in rig space. Angles are in radians. Arm angles
// measure forward from hanging straight down, with a separate elbow bend.
// These functions run when compiling clips, never per actor or rendered eye.
export function keyframe(style, angle) {
  const sway = Math.sin(angle),
    swing = Math.cos(angle);
  const stomp = Math.sin(2 * angle),
    drop = Math.cos(2 * angle);
  const hitch = Math.max(0, -sway) ** 2;
  const body = (height, shift, lean, roll, twist, headTilt, left, right) => ({
    height,
    shift,
    lean,
    roll,
    twist,
    headTilt,
    left,
    right,
  });
  // Arms are [shoulder reach, elbow bend, outward spread, inward curl].
  switch (style) {
    case 'Hitch': // Drop the bad hip, with a searching right hand and a dead left arm.
      return body(
        0.81 - 0.085 * hitch - 0.018 * drop,
        -0.074 * sway,
        0.46 + 0.24 * hitch,
        0.17 + 0.22 * hitch,
        -0.19 * swing,
        -0.34 + 0.14 * sway,
        [0.03 - 0.24 * swing, 0.09, 0.16],
        [1.09 + 0.25 * swing, 0.36 - 0.15 * sway, 0.19, 0.18],
      );
    case 'Haul': // Weight swings through both shoulders like a pendulum.
      return body(
        0.81 - 0.029 * drop,
        -0.09 * sway,
        0.28 + 0.1 * stomp,
        -0.22 * sway,
        -0.31 * swing,
        0.12 * sway,
        [0.24 - 0.62 * swing, 0.29, 0.23],
        [0.16 + 0.61 * swing, 0.22, 0.29],
      );
    case 'Lurch':
      return body(
        0.79 - 0.07 * hitch,
        -0.054 * sway,
        0.38 + 0.42 * hitch,
        -0.18 + 0.19 * sway,
        0.22 - 0.23 * swing,
        0.26,
        [1.27 - 0.28 * swing, 0.37, 0.24, 0.29],
        [0.34 + 0.23 * swing, 0.74, 0.15, 0.38],
      );
    case 'Creep': // Bent knees and hands folded under the chin.
      return body(
        0.685 - 0.012 * drop,
        -0.035 * sway,
        0.71 + 0.035 * stomp,
        0.07 * sway,
        -0.12 * swing,
        -0.16 + 0.09 * swing,
        [0.38 - 0.1 * swing, 1.69, 0.26, 0.49],
        [0.56 + 0.13 * swing, 1.64, 0.19, 0.45],
      );
    case 'Bound':
      return body(
        0.79 - 0.049 * drop,
        -0.042 * sway,
        0.6 + 0.1 * stomp,
        -0.12 * sway,
        -0.25 * swing,
        -0.09,
        [0.13 - 0.84 * swing, 1.12 - 0.17 * swing, 0.26, 0.32],
        [0.13 + 0.84 * swing, 1.12 + 0.17 * swing, 0.26, 0.32],
      );
    case 'Reach':
      return body(
        0.76 - 0.024 * drop,
        -0.055 * sway,
        0.27 + 0.1 * sway,
        -0.13 - 0.14 * sway,
        -0.21 * swing,
        0.24,
        [1.4 - 0.19 * swing, 0.36, 0.22, 0.22],
        [1.1 + 0.29 * swing, 0.43 + 0.12 * stomp, 0.38, 0.41],
      );
    case 'Reel':
      return body(
        0.75 - 0.062 * hitch,
        -0.089 * sway,
        0.55 + 0.14 * sway,
        0.35 * sway,
        -0.32 * swing,
        -0.31 * sway,
        [0.51 - 0.54 * swing, 0.46, 0.68, 0.11],
        [0.71 + 0.55 * swing, 0.23, 0.54],
      );
    case 'Scramble': // Fold nearly double, elbows splayed, hands raking low.
      return body(
        0.615 - 0.037 * drop,
        -0.083 * sway,
        1.13 + 0.09 * stomp,
        -0.2 * sway,
        -0.34 * swing,
        0.14 * swing,
        [0.03 - 0.68 * swing, 0.76, 0.62, 0.26],
        [0.03 + 0.68 * swing, 0.76, 0.62, 0.26],
      );
    case 'Pounce':
      return body(
        0.676 - 0.064 * stomp,
        -0.043 * sway,
        1.03 + 0.12 * stomp,
        -0.14 * sway,
        -0.28 * swing,
        0.09 * swing,
        [0.58 - 1.02 * swing, 0.66, 0.48, 0.23],
        [0.58 + 1.02 * swing, 0.66, 0.48, 0.23],
      );
    case 'Rush':
      return body(
        0.764 - 0.064 * stomp,
        -0.04 * sway,
        0.56 + 0.13 * stomp,
        -0.12 * sway,
        -0.18 * swing,
        -0.09,
        [1.26 - 0.36 * swing, 0.4, 0.24, 0.31],
        [0.63 + 0.68 * swing, 0.78, 0.22, 0.21],
      );
    case 'Heave':
      return body(
        0.782 - 0.04 * drop,
        -0.106 * sway,
        0.44 + 0.12 * stomp,
        0.3 * sway,
        -0.28 * swing,
        -0.14 * sway,
        [0.26 - 0.42 * swing, 0.4, 0.47],
        [0.39 + 0.39 * swing, 0.57, 0.41, 0.22],
      );
    case 'March':
      return body(
        0.825 - 0.038 * drop,
        -0.045 * sway,
        0.145 + 0.053 * stomp,
        -0.073 * sway,
        -0.2 * swing,
        0.085,
        [0.11 - 0.61 * swing, 0.43, 0.2],
        [0.11 + 0.61 * swing, 0.43, 0.2],
      );
    case 'Drag':
      return body(
        0.775 - 0.075 * Math.max(0, sway) ** 2,
        -0.083 * sway,
        0.51 + 0.14 * sway,
        -0.32 - 0.14 * sway,
        0.15 - 0.15 * swing,
        0.22,
        [0.78 - 0.18 * swing, 0.68, 0.37, 0.42],
        [-0.08 + 0.14 * swing, 0.1, 0.24],
      );
  }
}

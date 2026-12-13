// Bake original single-draw skinned characters against the simulation bind poses.
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';
import { ENEMY_RIGS } from '../src/enemy-rigs.js';
import { CAST } from '../src/night.js';
import { random } from '../src/world.js';

globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const V = (...args) => new T.Vector3(...args);
const tau = Math.PI * 2;
for (const [key, name] of Object.entries(CAST)) {
  const kind = key.split('-')[0],
    rng = random(name),
    spec = ENEMY_RIGS[kind].spec;
  const bones = spec.map(([id, t, q]) => {
    const b = new T.Bone();
    b.name = id;
    b.position.fromArray(t);
    if (q) b.quaternion.fromArray(q);
    return b;
  });
  spec.forEach(([, , , kids], i) => kids?.forEach((j) => bones[i].add(bones[j])));
  const rig = new T.Skeleton(bones);
  const bone = (id) => rig.getBoneByName(id);
  const world = (id) => bone(id).getWorldPosition(V());
  const H = world('Head'),
    k = H.y / 1.496,
    w = Math.abs(world('ArmL').x) / 0.23;
  const rings = [],
    fabric = [],
    idx = [],
    pos = [],
    uv = [],
    colors = [],
    weights = [],
    joints = [];
  const listen = name === 'Listener',
    porter = name === 'Porter',
    whistle = name === 'Whistler',
    veil = name === 'Veil',
    diver = name === 'Diver',
    boss = name === 'Foreman',
    hush = name === 'Hush',
    scuttler = name === 'Scuttler';
  const skin = hush
    ? 0x787563
    : scuttler
      ? 0x796452
      : whistle
        ? 0x805847
        : porter
          ? 0x625342
          : boss
            ? 0x796956
            : 0x77745d;
  const cloth = 0x485553;
  const blood = 0x481314,
    ink = 0x170e10,
    boneWhite = 0xc8b183,
    iron = 0x4e4841,
    brass = 0x926038;
  const pant = diver ? 0x313940 : whistle ? 0x463331 : veil ? 0x746658 : boss ? 0x393d3b : 0x332f2d;
  // Each colour region replaces only fabric, never the surrounding skin.
  function fabricRegion(first, count, color) {
    const zone = [cloth, pant, 0x532c21].indexOf(color);
    if (zone !== -1) fabric.push([first, count, zone, color]);
  }
  // Rings run bottom to top. Each contour carries a pair of bones and a blend.
  function shell(id, profile, color, n = 12, rough = 0.04, sculpt = null) {
    const first = pos.length / 3;
    fabricRegion(first, profile.length * (n + 1), color);
    // Record the coarse contours for distant actors. Tiny facial details drop out first.
    if (profile.some((row) => row[3] > 0.014 || row[4] > 0.02)) rings.push([first, n, profile.length]);
    profile.forEach(([x, y, z, rx, rz, tone = 1, other = id, blend = 0], j) => {
      for (let i = 0; i <= n; i++) {
        const a = (tau * i) / n - Math.PI,
          u = Math.sin(a),
          v = Math.cos(a);
        const f = 1 + rough * (Math.sin(5 * a + 32 * y) + Math.cos(3 * a - y * 60)) * 0.5;
        const p = V(x + rx * u * f, y, z + rz * v * f);
        const shade = sculpt?.(p, j, u, v, a) ?? 1;
        pos.push(...p.toArray());
        const tint = new T.Color(color).multiplyScalar(tone * shade * (0.9 + 0.18 * rng()));
        // Dirt collects under folds and along torn hems. Vary the wear by
        // height and circumference so stains follow the skinned surface.
        if (color === cloth || color === pant || color === 0x532c21) {
          const wear = Math.sin(7 * a + 17 * y) * Math.cos(3 * a - 27 * y) + 0.47 * Math.cos(13 * a - 5 * y);
          tint.multiplyScalar(0.85 + 0.21 * wear - 0.23 * Math.max(0, 1 - y / 0.48));
        }
        colors.push(...tint.toArray());
        uv.push((i / n) * 1.7, (j / (profile.length - 1)) * 1.35);
        joints.push(bones.indexOf(bone(id)), bones.indexOf(bone(other)), 0, 0);
        weights.push(1 - blend, blend, 0, 0);
        const b = first + j * (n + 1) + i;
        if (j && i) idx.push(b - n - 2, b - n - 1, b, b - n - 2, b, b - 1);
      }
    });
  }
  function form(id, x, y, z, rx, ry, rz, c, n = 10, slant = 0) {
    shell(
      id,
      [-1, -0.78, -0.34, 0.2, 0.72, 1].map((t) => {
        const f = Math.sqrt(1 - t * t);
        return [x + slant * t, y + ry * t, z, rx * f, rz * f, 0.84 + t * 0.16];
      }),
      c,
      n,
      0.018,
    );
  }
  function band(id, x, y, z, rx, rz, h, c, n = 14) {
    shell(
      id,
      [
        [-1, 0.88],
        [-0.86, 1],
        [0.86, 1],
        [1, 0.9],
      ].map(([t, f]) => [x, y + h * t, z, rx * f, rz * f, t < 0 ? 0.65 : 1]),
      c,
      n,
      0.01,
    );
  }
  // Sweep a tube over a curved path, keeping all detail in the same draw call.
  function curve(id, points, radius, color, segments = 7) {
    const line = new T.CatmullRomCurve3(points.map((p) => V(...p)));
    const tube = new T.TubeGeometry(line, points.length * 2, radius, segments, false);
    const base = pos.length / 3;
    const { position, uv: coords } = tube.attributes;
    fabricRegion(base, position.count, color);
    for (let i = 0; i < position.count; i++) {
      pos.push(position.getX(i), position.getY(i), position.getZ(i));
      colors.push(...new T.Color(color).multiplyScalar(0.76 + 0.24 * rng()).toArray());
      uv.push(coords.getX(i), coords.getY(i));
      weights.push(1, 0, 0, 0);
      joints.push(bones.indexOf(bone(id)), 0, 0, 0);
    }
    for (const index of tube.index.array) idx.push(base + index);
  }
  const girth = hush ? 1.09 : scuttler ? 0.86 : porter ? 1.17 : whistle ? 0.82 : diver ? 1.15 : 1;
  const torso = whistle ? skin : cloth;
  shell(
    'Spine',
    [
      [0.82, 0.108, 0.1, 0.4, 1],
      [0.85, 0.192, 0.14, 0.72, 1],
      [0.94, 0.179, 0.13, 0.6, 0.96],
      [1, 0.17, 0.126, 0.78, 0.66],
      [1.05, 0.16, 0.11, 0.68, 0.36],
      [1.12, 0.154, 0.118, 0.65, 0.08],
      [1.18, 0.175, 0.132, 1, 0],
      [1.24, 0.203, 0.145, 0.83, 0],
      [1.3, 0.226, 0.137, 1, 0],
      [1.35, 0.231, 0.114, 0.8, 0],
      [1.387, 0.19, 0.098, 0.94, 0],
      [1.425, 0.088, 0.073, 0.49, 0],
      [1.43, 0, 0, 0.4, 0],
    ].map(([y, x, r, c, t]) => [0, y * k, (y > 1.18 ? 0.023 : 0) * k, x * w * girth, r * k * girth, c, 'Hips', t]),
    torso,
    24,
    0.08,
    (p, j, u, v, a) => {
      if (j === 0) p.y -= 0.052 * (1 + Math.sin(a * 11));
      if (j < 3 && !whistle) return 0.67 + 0.26 * Math.cos(7 * a + j);
      if (j > 8) return 0.71 + 0.25 * Math.abs(u);
      return v > 0.98 ? 0.6 : 1;
    },
  );
  band('Hips', 0, 0.936 * k, 0, 0.191 * w * girth, 0.146 * k * girth, 0.026 * k, pant);
  form('Hips', 0, 0.93 * k, 0.142 * k * girth, 0.046, 0.034, 0.013, iron);
  if (porter)
    shell(
      'Spine',
      [
        [0, 0.53, 0.14, 0.23, 0.077, 0.42, 'Hips', 1],
        [0, 0.91, 0.11, 0.222, 0.07, 0.7, 'Hips', 1],
        [0, 1.18, 0.126, 0.166, 0.066, 1],
        [0, 1.33, 0.134, 0.13, 0.056, 1],
      ],
      0x532c21,
      18,
      0.1,
      (p, j, u, v, a) => {
        if (!j) p.y += Math.sin(11 * a) * 0.052;
        return 1;
      },
    );
  if (listen || boss || scuttler) band('Spine', 0, 1.26 * k, 0.023 * k, 0.223 * w, 0.153 * k, 0.015, 0xadb599, 20);
  if (veil) {
    shell(
      'Hips',
      [
        [0, 0.35, 0, 0.259, 0.186, 0.55],
        [0, 0.64, 0, 0.238, 0.165],
        [0, 0.88, 0, 0.197, 0.152],
        [0, 0.97, 0, 0.17, 0.128],
      ],
      cloth,
      32,
      0.13,
      (p, j, u, v, a) => {
        if (!j) p.y += 0.12 * Math.sin(15 * a) + 0.064 * Math.cos(6 * a);
        return 0.75 + 0.22 * Math.sin(12 * a);
      },
    );
  }
  if (hush) {
    // Torn hospital smock with a doubled hem and a diagonal restraint.
    shell(
      'Hips',
      [
        [0, 0.57, 0, 0.255, 0.193, 0.49],
        [0, 0.68, 0, 0.239, 0.191, 0.7],
        [0, 0.85, 0, 0.221, 0.166, 0.93],
        [0, 1, 0, 0.183, 0.14, 0.68],
      ],
      cloth,
      28,
      0.065,
      (p, j, u, v, a) => {
        if (!j) p.y += 0.055 * Math.cos(a * 9) + 0.045 * u;
        return 0.81 + 0.18 * Math.sin(10 * a);
      },
    );
    for (const d of [-1, 1])
      curve(
        'Spine',
        [
          [-0.18, 1.33 + d * 0.015, 0.113],
          [-0.05, 1.23 + d * 0.015, 0.176],
          [0.1, 1.123 + d * 0.015, 0.146],
          [0.16, 1.07 + d * 0.015, 0.065],
        ],
        0.016,
        0x412f28,
      );
  }
  if (whistle) {
    for (const s of [-1, 1])
      for (let j = 0; j < 5; j++) {
        const y = (1.07 + j * 0.038) * k;
        curve(
          'Spine',
          [
            [s * 0.015, y, 0.112],
            [s * 0.07, y + 0.023, 0.112],
            [s * 0.125, y + 0.018, 0.077],
            [s * 0.139, y + 0.002, 0.018],
          ],
          j === 2 ? 0.014 : 0.01,
          j < 2 ? blood : 0x94705a,
        );
      }
    curve(
      'Spine',
      [
        [0, 1.035 * k, 0.096],
        [0, 1.12 * k, 0.11],
        [0, 1.23 * k, 0.14],
        [0, 1.3 * k, 0.142],
      ],
      0.014,
      blood,
    );
  }
  if (diver) {
    for (const s of [-1, 1])
      curve(
        'Spine',
        [
          [s * 0.154, 1.42 * k, 0.063],
          [s * 0.27, 1.33 * k, 0.201],
          [s * 0.195, 1.07 * k, 0.207],
          [s * 0.12, 1.14 * k, 0.22],
        ],
        0.023,
        0x201b18,
      );
    form('Spine', 0, 1.155 * k, 0.193 * k, 0.134, 0.087, 0.04, iron);
    for (const s of [-1, 1]) form('Spine', s * 0.059, 1.155 * k, 0.23 * k, 0.044, 0.046, 0.015, brass);
  }
  if (listen || boss) {
    for (const s of [-1, 1]) {
      const x = s * w * 0.103;
      form('Spine', x, 1.198 * k, 0.146 * k, 0.065 * w, 0.055 * k, 0.022, cloth, 10);
      band('Spine', x, 1.223 * k, 0.147 * k, 0.066 * w, 0.028, 0.012, cloth);
      form('Spine', x, 1.212 * k, 0.173 * k, 0.009, 0.01, 0.007, iron, 6);
    }
    for (let i = 0; i < 5; i++) form('Spine', 0.009, (1.13 + i * 0.044) * k, 0.166 * k, 0.008, 0.008, 0.009, iron, 6);
  }
  if (veil || diver || boss)
    for (const s of [-1, 1])
      form('Spine', s * 0.115 * w, 1.2 * k, 0.142 * girth * k, 0.024 * k, 0.19 * k, 0.022, ink, 9, 0.048 * s);
  shell(
    'Neck',
    [
      [0, 1.34 * k, 0.022, 0.089 * w, 0.084, 0.6],
      [0, 1.446 * k, 0.042, 0.068 * w, 0.067, 0.62],
      [0, 1.556 * k, 0.054, 0.056 * w, 0.06, 0.63],
    ],
    skin,
  );
  if (boss || porter || hush) {
    // Raised, ragged collar and a dark wound climbing up one side of the throat.
    shell(
      'Neck',
      [
        [0, 1.37 * k, 0.024, 0.117 * w, 0.112 * k, 0.6],
        [0, 1.433 * k, 0.033, 0.096 * w, 0.095 * k, 0.79],
        [0, 1.455 * k, 0.039, 0.107 * w, 0.092 * k, 0.88],
        [0, 1.463 * k, 0.039, 0.073 * w, 0.071 * k, 0.5],
      ],
      cloth,
      18,
      0.04,
      (p, j, u, v, a) => {
        if (j > 1) p.y += 0.015 * Math.sin(8 * a) - 0.034 * v;
        return v > 0.86 ? 0.55 : 1;
      },
    );
    curve(
      'Neck',
      [
        [-0.04 * w, 1.424 * k, 0.091],
        [-0.031 * w, 1.477 * k, 0.094],
        [-0.051 * w, 1.525 * k, 0.1],
      ],
      0.012,
      blood,
    );
  }
  if (listen || diver)
    band('Neck', 0, 1.439 * k, 0.039, (diver ? 0.186 : 0.109) * w, 0.116 * k, 0.059 * k, diver ? brass : cloth);
  for (const s of [-1, 1]) {
    const l = s < 0 ? 'L' : 'R';
    const A = 'Arm' + l,
      B = 'Fore' + l,
      C = 'Hand' + l,
      D = 'Thigh' + l,
      E = 'Shin' + l,
      F = 'Foot' + l;
    // Contoured sleeves, tapering along the elbow and wrist.
    function limb(parent, child, r, c, rows) {
      const a = world(parent),
        b = world(child);
      shell(
        parent,
        rows.map(([t, scale, shade = 1, blend = 0]) => {
          const p = a.clone().lerp(b, t);
          return [...p.toArray(), r * scale, r * scale * 1.09, shade, child, blend];
        }),
        c,
        13,
        0.08,
      );
    }
    const muscle = w * (hush ? 1.18 : scuttler ? 0.78 : whistle ? 0.81 : diver ? 1.26 : 1);
    limb(A, B, 0.077 * muscle, whistle || scuttler || (porter && s === 1) ? skin : cloth, [
      [1.12, 0.45, 0.5, 1],
      [1, 0.71, 0.6, 0.5],
      [0.8, 0.69],
      [0.68, 0.77],
      [0.49, 0.89],
      [0.18, 1.15],
      [0, 1.22],
      [-0.17, 0.91],
      [-0.26, 0],
    ]);
    limb(B, C, 0.064 * muscle, diver || veil || hush ? cloth : skin, [
      [1.12, 0.4, 0.45, 1],
      [1, 0.58, 0.6, 0.6],
      [0.86, 0.6],
      [0.68, 0.65],
      [0.33, 0.96],
      [0.16, 1.04],
      [0, 0.91],
      [-0.14, 0.44],
    ]);
    const wrist = world(C);
    form(C, wrist.x, wrist.y - 0.044 * k, wrist.z + 0.021, 0.047 * w, 0.082 * k, 0.037 * k, diver ? pant : skin);
    const palm = diver ? pant : skin;
    form(
      C,
      wrist.x - s * 0.041 * w,
      wrist.y - 0.063 * k,
      wrist.z + 0.061,
      0.018 * w,
      0.052 * k,
      0.021,
      palm,
      8,
      s * 0.014 * w,
    );
    for (let i = -1.5; i < 2; i++) {
      const x = wrist.x + i * 0.017 * w,
        y = wrist.y - (0.135 - 0.009 * Math.abs(i)) * k;
      const z = wrist.z + 0.043 + rng() * 0.014;
      form(C, x, y, z, 0.011 * w, (0.052 + rng() * 0.018) * k, 0.014, diver ? pant : skin, 6, i * 0.006 * w);
      form(C, x + i * 0.005 * w, y - 0.053 * k, z + 0.008, 0.008 * w, 0.021, 0.01, blood, 5);
    }
    if (scuttler) {
      // Splintered black nails trail the hand as it sweeps past the floor.
      for (let i = -1.5; i <= 1.5; i++) {
        const x = wrist.x + i * 0.018 * w,
          y = wrist.y - 0.16 * k;
        curve(
          C,
          [
            [x, y, wrist.z + 0.05],
            [x + i * 0.007, y - 0.039, wrist.z + 0.064],
            [x + i * 0.013, y - 0.084, wrist.z + 0.092],
          ],
          0.007,
          ink,
          5,
        );
      }
    }
    if (veil || boss || hush || (porter && s === -1)) {
      limb(B, C, 0.064 * muscle, veil ? 0x584038 : 0x302723, [
        [0.92, 0.64],
        [0.88, 0.74],
        [0.65, 0.75],
        [0.63, 0.65],
      ]);
    }
    if ((listen && s === 1) || boss) {
      limb(A, B, 0.077 * muscle, 0x999176, [
        [0.616, 0.86],
        [0.54, 0.92],
      ]);
    }
    if (listen || whistle || porter) {
      for (let i = 0; i < 3; i++) {
        const t = 0.2 + i * 0.068;
        limb(B, C, 0.064 * muscle, i === 1 ? blood : 0x582720, [
          [t + 0.03, 1.04 - i * 0.039],
          [t, 1.05 - i * 0.039],
        ]);
      }
    }
    limb(D, E, 0.106 * w, pant, [
      [1.12, 0.64, 0.6, 1],
      [1, 0.74, 0.66, 0.48],
      [0.86, 0.78],
      [0.65, 0.82],
      [0.33, 0.92],
      [0.15, 1],
      [0, 0.99],
      [-0.15, 0.8],
      [-0.25, 0],
    ]);
    limb(E, F, 0.081 * w, pant, [
      [1, 0.83, 0.5, 0.66],
      [0.78, 0.78],
      [0.48, 0.84],
      [0.29, 1],
      [0.16, 0.99],
      [0, 1],
      [-0.15, 0.65],
    ]);
    if (whistle && s === 1) {
      limb(E, F, 0.085 * w, skin, [
        [0.88, 0.81],
        [0.77, 0.83],
        [0.48, 0.91],
        [0.32, 1.04],
        [0.15, 1.03],
      ]);
      limb(E, F, 0.091 * w, blood, [
        [0.87, 0.78],
        [0.82, 0.84],
      ]);
    }
    if (boss || listen) {
      limb(E, F, 0.091 * w, 0x201d1c, [
        [0.34, 0.93],
        [0.16, 0.97],
        [0, 1.02],
        [-0.12, 0.96],
      ]);
      const knee = world(E);
      form(E, knee.x, knee.y - 0.038, knee.z + 0.064 * w, 0.078 * w, 0.102 * w, 0.039, iron);
    }
    const foot = world(F);
    form(F, foot.x, 0.067 * k, foot.z + 0.058 * k, 0.075 * w, 0.069 * k, 0.148 * k, 0x271f1c, 13);
    band(F, foot.x, 0.026 * k, foot.z + 0.058 * k, 0.074 * w, 0.143 * k, 0.019 * k, 0x151111);
    if (boss || diver) {
      const arm = world(A);
      form(A, arm.x, arm.y + 0.016, arm.z, 0.134, 0.125, 0.144, diver ? iron : cloth);
      band(E, foot.x, 0.265 * k, 0, 0.08 * w, 0.091, 0.021, brass);
    }
  }
  // Skull coordinates in millimetres. Recess the orbits, temples and cheeks.
  const X = k * (whistle ? 0.98 : porter ? 1.14 : scuttler ? 1.11 : 1.04),
    face = (x, y, z) => [(x * X) / 1000, H.y + (y * k) / 1000, H.z + (z * k) / 1000];
  const feature = (x, y, z, rx, ry, rz, c, n = 10, tilt = 0, id = 'Head') =>
    form(id, ...face(x, y, z), (rx * X) / 1000, (ry * k) / 1000, (rz * k) / 1000, c, n, (tilt * X) / 1000);
  const hood = veil || diver;
  if (hood) {
    feature(0, 129, -48, diver ? 154 : 136, diver ? 176 : 166, 126, cloth, 20);
    const surround = (rx, ry, z, r, c) =>
      curve(
        'Head',
        Array.from({ length: 23 }, (_, i) => {
          const a = (i * tau) / 22;
          return face(rx * Math.sin(a), 131 + ry * Math.cos(a), z + 14 * Math.cos(a));
        }),
        r * k,
        c,
      );
    surround(100, 121, 54, diver ? 0.044 : 0.036, cloth);
    if (diver) {
      surround(106, 119, 87, 0.018, brass);
      surround(87, 104, 86, 0.01, iron);
    }
  }
  shell(
    'Head',
    [
      [30, 36, 41],
      [53, 65, 65],
      [79, 68, 88],
      [99, 76, 86],
      [115, 89, 89],
      [127, 86, 86],
      [143, 86, 91],
      [154, 84, 94],
      [164, 89, 98],
      [180, 93, 96],
      [206, 94, 86],
      [229, 82, 70],
      [246, 63, 55],
      [257, 35, 33],
      [262, 0, 0],
    ].map(([y, r, d]) => [...face(0, y, 0), (r * X) / 1000, (d * k) / 1000, y < 100 ? 0.52 : 1]),
    skin,
    32,
    0.025,
    (p, j, u, v) => {
      if (v < 0.28) return 0.78;
      const eye = Math.exp(-((Math.abs(u) - 0.42) ** 2 / 0.055 + (j - 6) ** 2 / 1.55));
      const cheek = Math.exp(-((Math.abs(u) - 0.69) ** 2 / 0.062 + (j - 3) ** 2 / 1.1));
      p.z -= 0.026 * eye + 0.015 * cheek;
      return 1 - 0.88 * eye - 0.56 * cheek;
    },
  );
  for (const d of [-1, 1]) {
    feature(91 * d, 118, -4, 15, 30, 13, skin);
    feature(36 * d, 139, 76, 32, 27, 14, ink, 14);
    feature(38 * d, 160, 79, 23, 13, 17, skin, 11, d * 14);
    feature(59 * d, 112, 66, 18, 23, 20, skin, 10, -d * 9);
    if ((d === 1 || !listen) && !(scuttler && d === 1)) {
      feature(36 * d, 138, 89, 10, 8, 8, 0xb0af8c);
      feature(36 * d, 138, 96, 3, 5, 2, 0x5a4329);
    }
    feature(12 * d, 111, 101, 8, 10, 9, ink, 8);
    feature(45 * d, 72, 78, 10, 34, 11, blood, 9, 9 * d);
  }
  // Asymmetric exposed cheek and temple. Keep a dark socket around the eye.
  const torn = porter || scuttler || veil ? 1 : -1;
  for (let i = 0; i < 4; i++) {
    const x = (56 + i * 6) * torn,
      z = 78 - i * 6;
    curve(
      'Head',
      [face(x, 119 - i * 3, z), face(x + 7 * torn, 92, z - 6), face(x - 8 * torn, 64 - i * 5, z + 3)],
      0.008 - i * 0.0008,
      i === 1 ? ink : blood,
      5,
    );
  }
  feature(0, 128, 95, 13, 29, 17, whistle ? blood : skin, 12);
  feature(0, whistle ? 53 : 66, 86, whistle ? 41 : 48, whistle ? 47 : 32, 18, ink, 16);
  for (const s of [-1, 1]) {
    curve(
      'Head',
      [face(s * 24, 130, 84), face(s * 31, 112, 81), face(s * 41, 92, 77), face(s * 34, 76, 92)],
      0.0045,
      blood,
    );
  }
  feature(0, whistle ? 3 : 31, 75, 49, 23, 27, skin, 13, 0, 'Jaw');
  for (let i = -4; i <= 4; i++) {
    const z = 105 - 1.1 * i * i;
    feature(i * 9, 80 + Math.abs(i), z, 4.2, 5 + rng() * 6, 5, boneWhite, 6);
    if (i !== -2) feature(i * 9, (whistle ? 22 : 49) + Math.abs(i), z - 4, 4.3, 8, 5, boneWhite, 6, 0, 'Jaw');
  }
  if (listen || porter) {
    for (let i = 0; i < (listen ? 42 : 15); i++) {
      const a = rng() * tau,
        y = 165 + rng() * 65;
      feature(
        Math.sin(a) * 84,
        y - 24,
        Math.cos(a) * 83,
        6 + rng() * 6,
        28 + rng() * 62,
        9,
        0x221b19,
        6,
        Math.sin(a) * -7,
      );
    }
    feature(0, 222, -24, 96, 51, 96, 0x251f1b, 14);
    if (porter) {
      for (let i = -3; i <= 3; i++)
        feature(i * 14, 39 + Math.abs(i) * 4, 82 - i * i, 12, 21 + rng() * 22, 17, 0x322720, 7, i * 2, 'Jaw');
    }
  }
  if (veil) {
    feature(0, 78, 103, 77, 55, 28, 0x312e2e, 16);
    for (const s of [-1, 1]) feature(63 * s, 68, 117, 31, 32, 23, iron);
  }
  if (hush) {
    // Blood-soaked layers pulled across the eye sockets, a short loose tail.
    for (let i = 0; i < 4; i++) {
      shell(
        'Head',
        [-1, 1].map((d) => [
          ...face(0, 118 + i * 22, 1),
          (0.108 + i * 0.002) * k,
          (0.111 + i * 0.002) * k,
          0.87 + d * 0.13,
        ]),
        i === 1 ? 0x754132 : 0x898062,
        23,
        0.036,
        (p, j, u, v) => {
          p.y += j * 0.028 + u * (i % 2 ? 0.027 : -0.016);
          return v > 0.84 && u > 0.15 ? 0.43 : 1;
        },
      );
    }
    curve('Head', [face(-110, 150, 22), face(-136, 92, 3), face(-129, 34, -4), face(-152, -28, 8)], 0.014, 0x998662);
  }
  if (scuttler) {
    feature(0, 221, -8, 103, 64, 108, 0x20191b, 16);
    // Swept-back mane and clumps stuck to one side of the face.
    for (let i = 0; i < 17; i++) {
      const a = i * 0.29 + 0.33,
        x = 91 * Math.sin(a),
        z = 88 * Math.cos(a);
      curve(
        'Head',
        [
          face(x * 0.68, 258, z * 0.7),
          face(x, 198, z),
          face(x * 1.18, 117, z - 9),
          face(x * 1.34, 18 + rng() * 76, z - 48),
          face(x * 1.36, -25 + rng() * 79, z - 100),
        ],
        0.009 + rng() * 0.009,
        i % 3 ? 0x20191b : 0x392520,
        5,
      );
    }
    for (const d of [-1, 1]) feature(d * 57, 85, 79, 14, 53, 18, 0x69201c, 9, d * 23);
  }
  if (boss) {
    feature(0, 212, -6, 115, 76, 111, 0x9b5923, 18);
    band('Head', ...face(0, 185, 15), 0.142, 0.156, 0.011, brass, 22);
  }
  if (diver) {
    for (let i = 0; i < 10; i++) {
      const a = (i * tau) / 10;
      feature(106 * Math.sin(a), 131 + 119 * Math.cos(a), 105 + 14 * Math.cos(a), 9, 9, 8, iron, 8);
    }
  }
  // Distribute bends across the actual joint seams. The four slots are
  // already present in the skinned vertex format, including on distant LODs.
  const smooth = value => T.MathUtils.smoothstep(value, 0, 1);
  const links = [];
  function transfer(from, to, weight) {
    const src = bones.indexOf(bone(from)), dst = bones.indexOf(bone(to));
    links.push({ src, dst, weight });
  }
  transfer('Spine', 'Chest', (x, y) => smooth((y / k - 1.09) / .22));
  transfer('Neck', 'Chest', (x, y) => .86 * smooth((1.46 - y / k) / .11));
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? -1 : 1;
    const shoulder = world('Arm' + side), wrist = world('Hand' + side), foot = world('Foot' + side);
    const elbow = world('Fore' + side), knee = world('Shin' + side);
    transfer('Chest', 'Clavicle' + side, (x,y) =>
      .78 * smooth((sign * x / w - .075) / .145) * smooth((y / k - 1.20) / .14));
    transfer('Arm' + side, 'Clavicle' + side, (x,y) =>
      smooth((y - shoulder.y + .14 * k) / (.21 * k)) * (.85 - .54 * smooth((sign * x / w - .19) / .12)));
    transfer('Fore' + side, 'Arm' + side, (x,y) => .57 * smooth((y - elbow.y + .058 * k) / (.096 * k)));
    transfer('Shin' + side, 'Thigh' + side, (x,y) => .62 * smooth((y - knee.y + .085 * k) / (.142 * k)));
    transfer('Thigh' + side, 'Hips', (x,y) => .92 * smooth((y / k - .79) / .18));
    transfer('Hand' + side, 'Fingers' + side, (x,y) => smooth(((wrist.y - y) / k - .078) / .053));
    transfer('Foot' + side, 'Toe' + side, (x,y,z) => smooth(((z - foot.z) / k - .065) / .081));
    if (veil || hush || porter) transfer('Hips','Thigh'+side, (x,y) =>
      .63 * smooth((.87 - y/k) / .29) * smooth((sign*x + .108) / .216));
  }
  for (let i = 0; i < pos.length / 3; i++) {
    const first = i * 4, end = first + 4;
    for (const { src, dst, weight } of links) {
      let a = first, b = first;
      while (a < end && (joints[a] !== src || !weights[a])) a++;
      if (a === end) continue;
      const amount = weights[a] * weight(pos[3*i], pos[3*i+1], pos[3*i+2]);
      if (amount < .001) continue;
      while (b < end && weights[b] && joints[b] !== dst) b++;
      if (b === end) continue;
      joints[b] = dst;
      weights[b] += amount;
      weights[a] -= amount;
    }
  }
  const geo = new T.BufferGeometry();
  for (const [label, values, size] of [
    ['position', pos, 3],
    ['uv', uv, 2],
    ['color', colors, 3],
    ['skinIndex', joints, 4],
    ['skinWeight', weights, 4],
  ]) {
    geo.setAttribute(
      label,
      new (label === 'skinIndex' ? T.Uint16BufferAttribute : T.Float32BufferAttribute)(values, size),
    );
  }
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const actor = new T.SkinnedMesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: T.DoubleSide }),
  );
  const root = new T.Group();
  root.name = name;
  root.add(actor, bone('Hips'));
  root.updateMatrixWorld(true);
  actor.bind(rig);
  actor.userData.rings = rings;
  actor.userData.fabric = fabric;
  const data = await new GLTFExporter().parseAsync(root, { binary: true });
  writeFileSync('assets/art/' + key + '.glb', Buffer.from(data));
  console.log(name, idx.length / 3, 'triangles');
}

import bind from '../scripts/bind.json' with { type: 'json' };

// Preserve the existing body proportions and contact markers when inserting
// joints. The mesh baker and animation compiler read this same hierarchy.
const profiles = {
  brute: {
    radii: [
      0.16632, 0.2706, 0.10824, 0.08052000000000001, 0.14256, 0.10164000000000001, 0.10824, 0.08052000000000001,
      0.14256, 0.10164000000000001,
    ],
    anchors: [
      ['Head', 0, 0.08362, 0.01243],
      ['Head', 0, 0.19209, 0.01243],
      ['Spine', 0, 0.30089, 0.01141],
      ['Hips', 0, 0.0565, -0.01582],
      ['ArmL', -0.00302, 0.01043, 0.00731],
      ['ForeL', 0.0014, 0.00401, -0.00259],
      ['HandL', 0.00116, 0.08923, -0.00825],
      ['ThighL', 0.00321, 0.03318, 0.0096],
      ['ShinL', -0.00271, -0.0079, 0.00335],
      ['FootL', 0.00132, 0.08679, 0.02733],
      ['ArmR', 0.00302, 0.01043, 0.00731],
      ['ForeR', -0.0014, 0.00401, -0.00259],
      ['HandR', -0.00116, 0.08923, -0.00825],
      ['ThighR', -0.00321, 0.03318, 0.0096],
      ['ShinR', 0.00271, -0.0079, 0.00335],
      ['FootR', -0.00132, 0.08679, 0.02733],
    ],
    contact: 0.6,
  },
  shambler: {
    radii: [0.113, 0.205, 0.082, 0.061, 0.108, 0.077, 0.082, 0.061, 0.108, 0.077],
    anchors: [
      ['Head', 0, 0.074, 0.011],
      ['Head', 0, 0.17, 0.011],
      ['Spine', 0, 0.26628, 0.0101],
      ['Hips', 0, 0.05, -0.014],
      ['ArmL', -0.00237, 0.00883, 0.00612],
      ['ForeL', 0.00107, 0.00358, -0.00225],
      ['HandL', 0.00088, 0.07897, -0.00729],
      ['ThighL', 0.00243, 0.02938, 0.00853],
      ['ShinL', -0.00205, -0.007, 0.00295],
      ['FootL', 0.001, 0.07681, 0.02419],
      ['ArmR', 0.00237, 0.00883, 0.00612],
      ['ForeR', -0.00107, 0.00358, -0.00225],
      ['HandR', -0.00088, 0.07897, -0.00729],
      ['ThighR', -0.00243, 0.02938, 0.00853],
      ['ShinR', 0.00205, -0.007, 0.00295],
      ['FootR', -0.001, 0.07681, 0.02419],
    ],
    contact: 0.6,
  },
  shrieker: {
    radii: [
      0.1059774011299435, 0.16809999999999997, 0.06724, 0.050019999999999995, 0.08856, 0.06314, 0.06724,
      0.050019999999999995, 0.08856, 0.06314,
    ],
    anchors: [
      ['Head', 0, 0.0694, 0.09941],
      ['Head', 0, 0.15944, 0.09941],
      ['Spine', 0, 0.24974, 0.00947],
      ['Hips', 0, 0.04689, -0.01313],
      ['ArmL', -0.00199, 0.00804, 0.00552],
      ['ForeL', 0.00088, 0.00338, -0.00208],
      ['HandL', 0.00072, 0.07406, -0.00684],
      ['ThighL', 0.00199, 0.02757, 0.00802],
      ['ShinL', -0.00168, -0.00657, 0.00276],
      ['FootL', 0.00082, 0.07204, 0.02268],
      ['ArmR', 0.00199, 0.00804, 0.00552],
      ['ForeR', -0.00088, 0.00338, -0.00208],
      ['HandR', -0.00072, 0.07406, -0.00684],
      ['ThighR', -0.00199, 0.02757, 0.00802],
      ['ShinR', 0.00168, -0.00657, 0.00276],
      ['FootR', -0.00082, 0.07204, 0.02268],
    ],
    contact: 0.56,
  },
};

function makeRig(kind) {
  const spec = structuredClone(bind[kind]);
  const find = (name) => spec.findIndex((row) => row[0] === name);
  const scale = spec[find('Hips')][1][1] / 0.91;
  const width = spec[find('ArmR')][1][0] / 0.23;
  function insert(name, parent, position, children = []) {
    const links = (spec[find(parent)][3] ??= []);
    const moved = children.map(find);
    for (const i of moved) {
      links.splice(links.indexOf(i), 1);
      spec[i][1] = spec[i][1].map((x, j) => x - position[j]);
    }
    links.push(spec.length);
    spec.push([name, position, null, moved]);
  }
  insert('Chest', 'Spine', [0, 0.144 * scale, 0], ['Neck', 'ArmL', 'ArmR']);
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? -1 : 1;
    insert('Clavicle' + side, 'Chest', [sign * 0.047 * width, 0.105 * scale, 0], ['Arm' + side]);
    insert('Fingers' + side, 'Hand' + side, [0, 0.096 * scale, -0.012 * scale]);
    insert('Toe' + side, 'Foot' + side, [0, 0.111 * scale, 0.05 * scale]);
  }
  const bones = [],
    parents = [],
    offsets = [];
  function visit(i, parent) {
    const [name, xyz, , children] = spec[i];
    const index = bones.length;
    bones.push(name);
    parents.push(parent);
    offsets.push(xyz);
    for (const child of children || []) visit(child, index);
  }
  visit(find('Hips'), -1);
  const { radii, anchors, contact } = profiles[kind];
  const markers = anchors.map(([name, x, y, z]) =>
    name === 'Spine' ? [bones.indexOf('Chest'), x, y - 0.144 * scale, z] : [bones.indexOf(name), x, y, z],
  );
  const upperBody = bones.map((name) => !/^(Hips|Thigh|Shin|Foot|Toe)/.test(name));
  return {
    kind,
    spec,
    scale,
    width,
    bones,
    upperBody,
    parents,
    offsets,
    anchors: markers,
    radii,
    contact,
    clips: {},
  };
}

export const ENEMY_RIGS = Object.fromEntries(Object.keys(bind).map((kind) => [kind, makeRig(kind)]));

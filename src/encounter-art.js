import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA_HEIGHT } from './arena.js';
import { clamp, random } from './world.js';
import { circuitPower, LAMP_HEIGHT, PANEL_HEIGHT } from './encounters.js';
import { ramp } from './kinematics.js';

function coverMap() {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 512;
  const ctx = canvas.getContext('2d'),
    draw = random('breaker');
  const rect = (color, x, y, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  rect('#423830', 0, 0, 384, 512);
  rect('#b2a18a', 6, 7, 372, 496);
  rect('#615b50', 10, 10, 364, 488);
  rect('#292826', 17, 20, 350, 470);
  rect('#c89944', 32, 40, 320, 93);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#241f19';
  ctx.font = '900 46px sans-serif';
  ctx.fillText('AUX LIGHT', 192, 91);
  ctx.font = 'bold 19px monospace';
  ctx.fillText('EMERGENCY  /  DC', 192, 119);
  rect('#131716', 79, 154, 226, 63);
  rect('#76746b', 92, 231, 200, 204);
  rect('#151712', 99, 237, 186, 191);
  for (let i = 0; i < 9; i++) {
    for (const side of [33, 309]) rect('#aaa193', side, 232 + i * 22, 39, 5);
    ctx.fillStyle = '#e6ae40';
    ctx.beginPath();
    for (const [x, y] of [
      [0, 0],
      [19, 0],
      [37, -27],
      [18, -27],
    ])
      ctx.lineTo(38 + i * 34 + x, 478 + y);
    ctx.fill();
  }
  for (const x of [25, 359])
    for (const y of [27, 482]) {
      ctx.fillStyle = '#b7ad93';
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, 2 * Math.PI);
      ctx.fill();
      rect('#211c17', x - 7, y - 2, 14, 4);
    }
  for (let i = 0; i < 2300; i++) {
    const x = draw() * 384,
      y = draw() * 512;
    const edge = Math.min(x, 384 - x, y, 512 - y) < 25;
    rect(draw() < 0.45 ? '#a1421c70' : '#10100e59', x, y, draw() * (edge ? 12 : 4), draw() * (edge ? 18 : 6));
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// The conduits disappear into the ceiling. Nothing on the wall gives
// away which suspended fixture this panel powers.
function housings() {
  const parts = [];
  const paint = (g, value) => {
    const color = new THREE.Color(value);
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    parts.push(g);
  };
  const box = (x, y, z, w, h, d, tint) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), tint);
  box(0, 0, -0.067, 0.455, 0.595, 0.14, 0x524139);
  box(0, 0, 0.005, 0.43, 0.575, 0.035, 0x938069);
  box(0, -0.09, 0.048, 0.215, 0.196, 0.067, 0x373a36);
  for (const s of [-1, 1]) {
    box(s * 0.105, -0.09, 0.094, 0.022, 0.23, 0.1, 0x807368);
    box(s * 0.083, 0.315, -0.056, 0.067, 0.071, 0.075, 0x413628);
    const cable = new THREE.CatmullRomCurve3(
      [
        [s * 0.08, 0.33, -0.058],
        [s * 0.105, 0.52, 0],
        [s * 0.059, 0.83, -0.076],
        [s * 0.06, 1.69, -0.079],
        [s * 0.07, ARENA_HEIGHT - PANEL_HEIGHT, -0.079],
      ].map((p) => new THREE.Vector3(...p)),
    );
    paint(new THREE.TubeGeometry(cable, 18, 0.014, 5, false), s === 1 ? 0xa45128 : 0x444941);
  }
  const panel = mergeGeometries(parts);
  parts.length = 0;
  const drop = ARENA_HEIGHT - LAMP_HEIGHT;
  for (const s of [-1, 1]) {
    box(s * 0.45, 0.04, 0, 0.038, 0.16, 0.165, 0x4c4941);
    box(s * 0.38, drop / 2, 0, 0.024, drop, 0.024, 0x534b44);
  }
  box(0, 0.084, 0, 1.06, 0.106, 0.21, 0x797e73);
  return { panel, fixture: mergeGeometries(parts) };
}

export function encounterArt(scene) {
  const temp = new THREE.Object3D(),
    color = new THREE.Color();
  const batch = (geometry, material, n = 18) => {
    const mesh = new THREE.InstancedMesh(geometry, material, n);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  };
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.22 });
  const { panel, fixture } = housings();
  const boxes = batch(panel, metal);
  boxes.name = 'Emergency panels';
  const fixtures = batch(fixture, metal);
  fixtures.name = 'Emergency fixtures';
  const faces = batch(
    new THREE.PlaneGeometry(0.423, 0.566),
    new THREE.MeshStandardMaterial({ map: coverMap(), roughness: 0.58 }),
  );
  const bars = batch(new THREE.BoxGeometry(0.042, 0.036, 0.015), new THREE.MeshBasicMaterial(), 72);
  const handles = batch(
    new THREE.BoxGeometry(0.19, 0.077, 0.092),
    new THREE.MeshStandardMaterial({ roughness: 0.46 }),
  );
  const tubes = batch(new THREE.BoxGeometry(0.89, 0.06, 0.089), new THREE.MeshBasicMaterial());
  tubes.name = 'Emergency tubes';

  const pits = new THREE.Group();
  scene.add(pits);
  const rng = random('shattered deck');
  const hole = new THREE.Shape();
  for (let i = 0; i < 54; i++) {
    const a = (i * Math.PI) / 27,
      r = 0.38 + rng() * 0.1 + (i % 6 === 1 ? 0.23 : 0);
    hole.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.83);
  }
  hole.closePath();
  const opening = new THREE.Mesh(new THREE.ShapeGeometry(hole), new THREE.MeshBasicMaterial({ color: 0x050303 }));
  opening.rotation.x = -Math.PI / 2;
  pits.add(opening);
  const chips = batch(new THREE.DodecahedronGeometry(1), new THREE.MeshStandardMaterial({ roughness: 0.95 }), 36);
  pits.add(chips);
  const rubble = Array.from({ length: 36 }, (_, i) => {
    chips.setColorAt(i, color.setHex([0x68594b, 0x494843, 0x756a5b, 0x3e3836][i % 4]));
    return { a: i * 2.4, r: 0.36 + rng() * 0.16, s: 0.04 + rng() * 0.114, phase: rng() * 6.28 };
  });
  function breach(run) {
    const dig = run.ground.dig;
    pits.visible = !!dig;
    if (!dig) return;
    const age = run.time - dig.start;
    const scale =
      (0.26 * ramp(age, 0, 0.5) + 0.74 * ramp(age, 0.3, 6)) *
      (dig.escaped == null ? 1 : 1 - ramp(run.time - dig.escaped, 0.44, 0.8));
    pits.position.set(dig.x, 0, dig.z);
    pits.scale.setScalar(Math.max(0.001, scale));
    pits.rotation.y = -dig.yaw;
    for (const [i, { a, r, s, phase }] of rubble.entries()) {
      const push = Math.max(0, Math.sin(age * 4 + phase)) ** 12;
      const bounce = (0.018 + 0.055 * ramp(age, 21, 25)) * push;
      temp.position.set(Math.sin(a) * r, 0.006 + bounce, Math.cos(a) * r * 0.83);
      temp.rotation.set(phase * 0.17 + bounce, a, phase * 0.09);
      temp.scale.set(s, 0.035, s * 0.66);
      temp.updateMatrix();
      chips.setMatrixAt(i, temp.matrix);
    }
    chips.count = rubble.length;
    chips.instanceMatrix.needsUpdate = true;
  }

  let previous, previousTarget, previousActive, moving;
  const batches = [boxes, faces, handles, fixtures, tubes, bars];
  const anchor = new THREE.Matrix4();
  const at = (mesh, index, x, y, z, roll = 0) => {
    temp.position.set(x, y, z);
    temp.rotation.set(roll, 0, 0);
    temp.scale.setScalar(1);
    temp.updateMatrix();
    mesh.setMatrixAt(index, temp.matrix.premultiply(anchor));
  };
  return (run, settings, pools) => {
    const { switches, time } = run;
    const changed = previous !== switches || moving || previousTarget !== run.panelTarget;
    moving = run.arenaShift.moving;
    for (const m of batches) m.visible = !moving;
    breach(run);
    if (moving) return 0;
    let active = 0;
    for (const [i, c] of switches.entries()) {
      const on = c.start != null && c.remaining > 0;
      const power = circuitPower(c, time, settings.reducedFlashes);
      if (on) {
        const light = pools[active++];
        light.position.copy(c.lamp);
        light.color.setHex(0xffe4a5);
        light.distance = 4.6;
        light.intensity = power * (settings.visibility ? 72 : 52);
      }
      if (!changed && !on && !previousActive) continue;
      const a = Math.atan2(c.nx, c.nz);
      anchor.makeRotationY(a).setPosition(c.x, c.y, c.z);
      at(boxes, i, 0, 0, 0);
      at(faces, i, 0, 0, 0.024);
      const thrown = c.start == null ? 0 : ramp(time - c.start, 0, 0.17);
      at(handles, i, 0, -0.03 - 0.12 * thrown, 0.134, 0.38 - 0.76 * thrown);
      handles.setColorAt(i, color.setHex(!c.remaining ? 0x4b4236 : c === run.panelTarget ? 0xffb544 : 0xe34c1a));
      for (let k = 0; k < 4; k++) {
        const ix = i * 4 + k;
        at(bars, ix, (k - 1.5) * 0.054, 0.077, 0.036);
        bars.setColorAt(ix, color.setHex(c.remaining <= k / 4 ? 0x0a0907 : on ? 0xffbc46 : 0x120e08));
      }
      const yaw = Math.atan2(c.approach.x - c.lamp.x, c.approach.z - c.lamp.z);
      anchor.makeRotationY(yaw).setPosition(c.lamp.x, c.lamp.y, c.lamp.z);
      at(fixtures, i, 0, 0, 0);
      at(tubes, i, 0, 0, 0);
      tubes.setColorAt(i, color.setHex(0xffe4a5).multiplyScalar(power * 3 + 0.003));
    }
    if (changed || active || previousActive) {
      for (const m of batches) {
        m.count = switches.length * (m === bars ? 4 : 1);
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    previousActive = active;
    previous = switches;
    previousTarget = run.panelTarget;
    return active;
  };
}

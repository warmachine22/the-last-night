import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { surfaces } from './presentation.js';
import { solvedEnemyPose } from './enemy-motion.js';
import { previewEnemy } from './specimens.js';

function mesh(parent, geometry, material, x, y, z) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

function paintedPlane(room, width, height, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const paint = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false });
  const plane = mesh(room, new THREE.PlaneGeometry(width, height), paint, 0, 0, 0);
  return { plane, map, ctx: canvas.getContext('2d') };
}

function intakeBay(room) {
  const metal = new THREE.MeshStandardMaterial({ color: 0x313439, metalness: .55, roughness: .6 });
  const floor = mesh(room, new THREE.PlaneGeometry(14, 14), surfaces.floor, 0, -.012, 0);
  const uv = floor.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 14);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  // Leave enough room behind the mark to rotate a fallen brute.
  const backdrop = new THREE.Group();
  backdrop.position.z = -.58;
  room.add(backdrop);
  const wall = new THREE.BoxGeometry(1.98, 4, .2);
  const concrete = surfaces.wall.clone();
  concrete.color.setHex(0x6a7375);
  for (let i = -3; i <= 3; i++) mesh(backdrop, wall, concrete, i * 2, 2, -1.45).receiveShadow = true;
  mesh(backdrop, new THREE.BoxGeometry(14, .22, .17), metal, 0, .1, -1.29);
  const pipe = new THREE.CylinderGeometry(.046, .046, 4, 14);
  const collar = new THREE.CylinderGeometry(.06, .06, .064, 14);
  for (const x of [-1.85, -1.67, 1.39, 1.59]) {
    mesh(backdrop, pipe, surfaces.pipe, x, 2, -1.21);
    for (const y of [.3, 1.84, 2.71]) mesh(backdrop, collar, metal, x, y, -1.21);
  }
  const strip = new THREE.MeshBasicMaterial({ color: 0xff5b42, toneMapped: false });
  mesh(backdrop, new THREE.BoxGeometry(.15, 1.65, .11), metal, 1.12, 1.3, -1.26);
  mesh(backdrop, new THREE.BoxGeometry(.053, 1.55, .08), strip, 1.12, 1.3, -1.18);
  const spill = new THREE.PointLight(0xff200c, 3.6, 2.7);
  spill.position.set(1.12, 1.3, -.84);
  const fill = new THREE.HemisphereLight(0xd5e8f0, 0xa99d90, 1.15);
  const key = new THREE.SpotLight(0xffefe0, 52, 6, .63, .77);
  key.position.set(-1.5, 3, 2);
  key.target.position.set(0, 1, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.camera.near = .3;
  key.shadow.normalBias = .016;
  key.shadow.bias = -.0004;
  const rim = new THREE.PointLight(0xb4e9ff, 6, 3.9);
  rim.position.set(-.51, 2.35, -.61);
  backdrop.add(spill);
  room.add(fill, key, key.target, rim);

  // Painted position mark on the floor and a metric scale on the back wall.
  const ring = paintedPlane(room, 2.1, 2.1, 512);
  ring.plane.rotation.x = -Math.PI / 2;
  ring.plane.position.y = -.009;
  ring.plane.receiveShadow = true;
  const g = ring.ctx;
  const contact = g.createRadialGradient(256, 256, 2, 256, 256, 167);
  contact.addColorStop(0, '#000000ed');
  contact.addColorStop(1, '#00000000');
  g.fillStyle = contact;
  g.fillRect(0, 0, 512, 512);
  g.translate(256, 256);
  g.strokeStyle = '#c6b99b66';
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc(0, 0, 226, .06, Math.PI / 2 - .06);
    g.lineWidth = 5;
    g.stroke();
    g.rotate(Math.PI / 2);
    g.fillStyle = '#de4a30ac';
    g.fillRect(-5, -246, 10, 38);
  }
  const chart = paintedPlane(backdrop, 2.5, 2.5, 768);
  chart.plane.position.set(-.39, 1.25, -1.345);
  return number => {
    const c = chart.ctx;
    c.clearRect(0, 0, 768, 768);
    c.fillStyle = '#ddd8c480';
    c.font = '24px monospace';
    for (let i = 4; i <= 23; i++) {
      const y = 768 - i * 30.72;
      c.fillRect(257, y, i % 5 ? 19 : 44, 3);
      if (!(i % 5)) c.fillText((i / 10).toFixed(1), 200, y + 9);
    }
    c.font = '133px Anton, sans-serif';
    c.fillStyle = '#d5dac951';
    c.fillText(number, 102, 418, 93);
    chart.map.needsUpdate = true;
  };
}

export function createViewerStage(art) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, .035, 20);
  scene.background = new THREE.Color(0x070b0e);
  scene.fog = new THREE.FogExp2(0x090f13, .064);
  const room = new THREE.Group();
  scene.add(room);
  const mark = intakeBay(room);
  const actors = new Map();
  let model, bones, xrPanel;

  function select(specimen, number) {
    const { appearance, kind } = specimen;
    if (model) room.remove(model);
    if (!actors.has(appearance)) {
      const model = clone(art[appearance].scene);
      const body = model.getObjectByProperty('isSkinnedMesh', true);
      body.frustumCulled = false;
      body.castShadow = body.receiveShadow = true;
      const { rig } = solvedEnemyPose({ kind, gait: 0 }, specimen.stats.windup);
      actors.set(appearance, { model, body, bones: rig.bones.map(name => model.getObjectByName(name)) });
    }
    ({ model, bones } = actors.get(appearance));
    room.add(model);
    mark(number);
  }

  function outfit(specimen, index) {
    actors.get(specimen.appearance).body.geometry = art[specimen.appearance].wardrobe[index][0];
  }

  function enter(sample) {
    if (xrPanel) xrPanel.visible = !!sample;
    if (!sample) {
      room.position.set(0, 0, 0);
      room.rotation.y = 0;
      return;
    }
    // Anchor once in local-floor space. Head movement never drags the model.
    room.rotation.y = -sample.yaw;
    room.position.set(-.58, 0, -2.15).applyQuaternion(room.quaternion);
    room.position.x += sample.origin.x;
    room.position.z += sample.origin.z;
    if (!xrPanel) {
      const canvas = document.createElement('canvas');
      canvas.width = 896;
      canvas.height = 896;
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      xrPanel = mesh(room, new THREE.PlaneGeometry(1.33, 1.33),
        new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false }), 1.45, 1.37, .23);
      xrPanel.rotation.y = -.41;
    }
    xrPanel.position.y = Math.max(.94, sample.eyeHeight - .24);
    return xrPanel.material.map;
  }

  function resize(rect, specimen, action, zoom) {
    const { width, height, x, y } = rect;
    const falling = action.startsWith('Fall');
    const emerging = action === 'Emerge';
    const low = specimen.appearance === 'shrieker-scuttler' && action !== 'Attack' && !falling;
    const h = specimen.stats.height * (low ? .72 : 1);
    const close = zoom && !falling && !emerging;
    const distance = 4.1;
    const span = Math.max(emerging ? (zoom ? 1.58 : 2.15) : close ? h * .67 : h * (height < 455 ? 1.49 : 1.35),
      (falling ? (zoom ? 3.1 : 4.05) : close ? 1 : 1.8) * height / width);
    camera.position.set(0, emerging ? 2.2 : falling ? 2.4 : close ? h * .87 : h * .76, distance);
    camera.lookAt(0, emerging ? .56 : falling ? .68 : close ? h * .74 : h * .46, 0);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(span / (2 * distance)));
    camera.setViewOffset(width, height, -x, -y, innerWidth, innerHeight);
    camera.updateProjectionMatrix();
  }

  function draw(renderer, specimen, action, time, angle) {
    const enemy = previewEnemy(specimen, action, time);
    const { joints } = solvedEnemyPose(enemy, specimen.stats.windup);
    for (let i = 0; i < bones.length; i++) {
      bones[i].position.copy(joints[i].position);
      bones[i].quaternion.copy(joints[i].rotation);
    }
    model.rotation.y = angle;
    renderer.render(scene, camera);
  }
  return { enter, select, outfit, resize, draw };
}

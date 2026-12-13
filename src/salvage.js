import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GUNS, inBeam } from './simulation.js';
import { clamp, hash } from './world.js';

// Bake each rigid prop once. Dropped equipment keeps the original mesh
// and colors but never inherits the first-person materials.
function colored(geometry, tint) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const color = new THREE.Color(tint);
  for (const key of Object.keys(g.attributes)) if (!['position', 'normal'].includes(key)) g.deleteAttribute(key);
  const rgb = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  return g;
}

function gearMesh(scene, layout) {
  const parts = [];
  scene.updateMatrixWorld(true);
  scene.traverse(node => {
    if (node.isMesh) parts.push(colored(node.geometry, node.material.color).applyMatrix4(node.matrixWorld));
  });
  const geo = mergeGeometries(parts);
  geo.scale(layout.scale, layout.scale, layout.scale);
  return geo.translate(...layout.offset.toArray());
}

function salvageMesh(id) {
  const parts = [];
  const steel = 0x989b93, iron = 0x353935, black = 0x171e1f, brass = 0xcb944a, red = 0xb63a22;
  const box = (x, y, z, w, h, d, tint) =>
    parts.push(colored(new THREE.BoxGeometry(w, h, d), tint).translate(x, y, z));
  const tube = (x, y, z, radius, length, tint, tilt = 0) =>
    parts.push(colored(new THREE.CylinderGeometry(radius, radius, length, 16), tint)
      .rotateX(tilt).translate(x, y, z));
  if (id === 'ammo' || id === 'capacity') {
    const long = id === 'capacity';
    for (const x of long ? [0] : [-.046, .046]) {
      const d = long ? .265 : .18;
      box(x, .023, 0, .082, .046, d, iron);
      box(x, .026, d / 2, .091, .052, .027, long ? brass : black);
      for (const s of [-1, 1]) box(x + s * .022, .046, 0, .008, .005, d * .79, steel);
      for (let i = 0; i < 4; i++) tube(x, .046, -.05 + i * .032, .005, .002, black);
      box(x, .024, -d / 2, .058, .028, .018, brass);
    }
  } else if (id === 'flareAmmo' || id === 'flarePair') {
    const pair = id === 'flarePair';
    for (const x of pair ? [-.031, .031] : [-.061, 0, .061]) {
      tube(x, .032, 0, .029, .174, red, Math.PI / 2);
      tube(x, .032, .085, .031, .027, brass, Math.PI / 2);
      tube(x, .032, -.068, .03, .02, 0xefe5cc, Math.PI / 2);
    }
    box(0, .033, 0, pair ? .13 : .19, .065, .03, iron);
  } else if (id === 'battery') {
    for (const x of [-.039, .039]) {
      tube(x, .038, 0, .037, .177, 0x386077, Math.PI / 2);
      tube(x, .038, -.074, .038, .025, brass, Math.PI / 2);
      tube(x, .038, -.094, .018, .015, steel, Math.PI / 2);
      tube(x, .038, .079, .0375, .018, steel, Math.PI / 2);
      box(x,.075,-.036,.027,.002,.006,0xffebc8);
      box(x,.075,-.036,.006,.002,.027,0xffebc8);
    }
    box(0, .038, .019, .152, .077, .042, black);
  } else if (id === 'armor1') {
    box(0,.044,.049,.39,.086,.36,0x3b4841);
    box(0,.095,.02,.29,.034,.25,iron);
    for (const s of [-1,1]) {
      box(s*.136,.052,-.176,.086,.064,.16,0x404a40);
      box(s*.136,.084,-.164,.09,.018,.038,steel);
      box(s*.198,.047,.045,.042,.07,.17,black);
    }
    for (const x of [-.115,0,.115]) box(x,.122,.11,.096,.062,.136,0x545a49);
    for (let i=0;i<3;i++) box(0,.116,-.074+i*.041,.282,.013,.018,black);
  } else if (id === 'stride') {
    tube(0,.034,0,.034,.21,0x5e9975,Math.PI/2);
    for (const z of [-.094,.094]) tube(0,.034,z,.036,.038,steel,Math.PI/2);
    tube(0,.034,.122,.018,.045,0xb36329,Math.PI/2);
    box(0,.065,0,.028,.01,.115,0xc3eed3);
  } else if (id === 'magnet') {
    parts.push(colored(new THREE.TorusGeometry(.075,.027,8,18,Math.PI),red).rotateX(-Math.PI/2));
    for (const x of [-.075,.075]) {
      box(x,0,.044,.051,.046,.09,red);
      box(x,0,.094,.052,.047,.038,steel);
    }
  } else {
    // A strapped first aid pouch and color-banded upgrade cases.
    const ward = id === 'ward';
    const accent = { damage: red, pierce: 0x669cb4, reload: brass }[id];
    box(0,.047,0,.225,.088,.158,ward ? 0x666449 : iron);
    box(0,.091,0,.23,.025,.162,ward ? 0x898165 : 0x545c5c);
    for (const s of [-1,1]) {
      box(s*.085,.056,0,.019,.112,.168,black);
      box(s*.085,.114,.036,.022,.008,.032,steel);
    }
    if (ward) {
      box(0,.107,0,.111,.009,.035,0xede9ce);
      box(0,.107,0,.035,.01,.109,0xede9ce);
    } else {
      const n = { damage: 1, pierce: 2, reload: 3 }[id];
      for (let i=0;i<n;i++) box((i-(n-1)/2)*.037,.108,0,.024,.009,.124,accent);
      box(0,.069,.084,.039,.035,.01,brass);
    }
  }
  return mergeGeometries(parts);
}

function reflection() {
  const map = document.createElement('canvas');
  map.width = map.height = 64;
  const ctx = map.getContext('2d');
  ctx.translate(32,32);
  const spot = ctx.createRadialGradient(0,0,1,0,0,30);
  spot.addColorStop(0,'white');
  spot.addColorStop(.21,'#fafbff99');
  spot.addColorStop(1,'#c4deff00');
  ctx.fillStyle = spot;
  for (let j=0;j<2;j++) {
    ctx.fillRect(-31,-2,62,4);
    ctx.rotate(Math.PI/2);
  }
  ctx.fillRect(-8,-8,16,16);
  return new THREE.CanvasTexture(map);
}

export function glintStrength(world, beam, point, time, phase) {
  if (!inBeam(world, beam, point)) return 0;
  const d = Math.hypot(point.x - beam.origin.x, point.y - beam.origin.y, point.z - beam.origin.z);
  const pulse = Math.max(0, Math.cos(time * 4.25 + phase)) ** 10;
  return (beam.power ?? 1) * (.16 + .74 * pulse) * clamp((beam.range - d) / .3, 0, 1);
}

export function createSalvage(scene, art, layouts) {
  const floor = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .51, metalness: .21 });
  const worn = floor.clone();
  worn.emissive.setHex(0x080a0a);
  const stowed = {}, batches = new Map(), scratch = new THREE.Object3D();
  for (const id of Object.keys(GUNS)) stowed[id] = new THREE.Mesh(gearMesh(art[id].scene, layouts[id]), worn);
  function batch(id) {
    if (!batches.has(id)) {
      const geo = stowed[id] ? stowed[id].geometry.clone().rotateZ(Math.PI / 2) : salvageMesh(id);
      geo.center(); geo.computeBoundingBox();
      const height = geo.boundingBox.max.y * 2;
      geo.translate(0,height / 2,0);
      const mesh = new THREE.InstancedMesh(geo, floor, 16);
      mesh.name = 'Salvage ' + id;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      mesh.count = 0;
      batches.set(id, { mesh, height });
    }
    return batches.get(id);
  }
  const stars = [], map = reflection(), target = new THREE.Vector3();
  function update(run, beam) {
    for (const {mesh} of batches.values()) mesh.count = 0;
    let visible = 0;
    for (const item of run.loot) {
      const d = Math.hypot(item.x-run.player.x,item.z-run.player.z);
      if (item.lost || d > Math.max(18,beam?.range || 0)) continue;
      const entry = batch(item.kind === 'flareAmmo' && item.amount === 2 ? 'flarePair' : item.kind);
      let mesh = entry.mesh;
      if (mesh.count === mesh.instanceMatrix.count) {
        const larger = new THREE.InstancedMesh(mesh.geometry, floor, mesh.count*2);
        larger.instanceMatrix.array.set(mesh.instanceMatrix.array);
        larger.count = mesh.count;
        larger.name = mesh.name;
        larger.frustumCulled = false;
        larger.receiveShadow = true;
        scene.remove(mesh);
        mesh.dispose();
        scene.add(larger);
        entry.mesh = mesh = larger;
      }
      const orientation = hash(item.id) * .0000021;
      scratch.position.set(item.x,item.y+.003,item.z);
      scratch.rotation.set(0,orientation,0);
      scratch.updateMatrix();
      mesh.setMatrixAt(mesh.count++,scratch.matrix);
      if (!beam || d > beam.range+1) continue;
      target.set(item.x,item.y+entry.height+.01,item.z);
      const opacity = glintStrength(run.world,beam,target,run.time,orientation);
      if (!opacity) continue;
      if (!stars[visible]) {
        const star = new THREE.Sprite(new THREE.SpriteMaterial({
          map, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false,
        }));
        star.name = 'Reflected light';
        scene.add(star);
        stars.push(star);
      }
      const star = stars[visible++];
      star.visible = true;
      star.position.copy(target);
      star.material.opacity = opacity;
      star.material.rotation = .31 + Math.sin(run.time + orientation) * .25;
      star.scale.setScalar(clamp(.045 + d*.019, .055, .35));
    }
    for (let i=visible;i<stars.length;i++) stars[i].visible = false;
    for (const {mesh} of batches.values()) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }
  return { update, stowed };
}

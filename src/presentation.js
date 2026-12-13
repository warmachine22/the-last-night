import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { clamp, distance, random } from './world.js';
import { ENEMIES, FLARE_MAX_ACTIVE, GUNS, isSupply, LOOT, signalFlarePower, STEP } from './simulation.js';
import { ARENA_DOOR_HEIGHT, ARENA_DOOR_WIDTH, ARENA_HEIGHT } from './arena.js';
import { reloadMount } from './held-tools.js';
import { burstPhase, interpolateEnemyTransform, solvedEnemyPose } from './enemy-motion.js';
import { DIG_TIME } from './encounters.js';
import { encounterArt } from './encounter-art.js';
import { CAST, ceilingPower, OUTFITS } from './night.js';
import { beamAir, beamTexture } from './night-lighting.js';

const textures = new THREE.TextureLoader();
const models = new GLTFLoader();
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const temp = new THREE.Object3D();
const baseBox = new THREE.BoxGeometry(1, 1, 1);
const laserColors = { head: 0xffcf65, armor: 0x9eb2c4, cover: 0xf3f7ff };

function image(name) {
  const tex = textures.load(new URL('./assets/art/' + name + '.webp', import.meta.url).href);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 2;
  return tex;
}

function finish(name,repeat=1) {
  const map = image(name), normalMap = image(name+'-n');
  normalMap.colorSpace = THREE.NoColorSpace;
  for (const tex of [map, normalMap]) tex.repeat.setScalar(repeat);
  return {map, normalMap};
}
const finishes = Object.fromEntries(['tile','cement','iron'].map(n => [n,finish(n)]));
const skin = finish('skin');
export const surfaces = {
  floor: new THREE.MeshStandardMaterial({ ...finish('deck',.24), color: 0x909aa0, roughness:.39, metalness:.23 }),
  wall: new THREE.MeshStandardMaterial({ ...finishes.cement, color: 0xc2c6cb, roughness:.76 }),
  ceiling: new THREE.MeshStandardMaterial({ ...finish('iron',.18), color: 0x646a70, roughness:.88 }),
  pipe: new THREE.MeshStandardMaterial({ color: 0x65584c, roughness: .53, metalness:.26 }),
};
const duct = new THREE.CylinderGeometry(1,1,1,10);
const lightMats = Array.from({length:6}, () => new THREE.MeshBasicMaterial({toneMapped:false}));
const beaconMats = lightMats.map(m => m.clone());
const glowMats = lightMats.map(m => new THREE.SpriteMaterial({
  map:radialTexture(), transparent:true, opacity:.24, blending:THREE.AdditiveBlending, depthWrite:false,
}));

const enemyModels = Object.keys(CAST);
const modelNames = [...Object.keys(GUNS), 'flashlight', 'glove', ...enemyModels];

function makeLamp(map = beamTexture()) {
  const lamp = new THREE.SpotLight(0xffedd2, 0, 18, 0.49, 0.64, 1.36);
  lamp.map = map;
  lamp.castShadow = true;
  lamp.shadow.autoUpdate = false;
  lamp.shadow.mapSize.set(512, 512);
  lamp.shadow.camera.near = 0.06;
  lamp.shadow.camera.far = 30;
  lamp.shadow.bias = -0.00019;
  lamp.shadow.normalBias = 0.028;
  return lamp;
}
// Reuse the skinned vertex buffers. Distant actors only need a sparse index
// along the body contours, preserving the original pose and joint weights.
function distantGeometry(mesh) {
  const geo = new THREE.BufferGeometry();
  for (const [key, buffer] of Object.entries(mesh.geometry.attributes)) geo.setAttribute(key, buffer);
  const index = [];
  for (const [first, sides, rows] of mesh.userData.rings) {
    const columns = Math.max(4, Math.round(sides / 2.6));
    for (let row = 0; row < rows-1; row += 2) {
      const start = first + row * (sides + 1);
      const stride = Math.min(rows-1-row, 2) * (sides+1);
      for (let i = 0; i < columns; i++) {
        const a = start + Math.round(sides*i/columns);
        const b = start + Math.round(sides*(i+1)/columns);
        index.push(a,b,b+stride, a,b+stride,a+stride);
      }
    }
  }
  geo.setIndex(index);
  return geo;
}

// Share every GPU buffer except vertex colours. Both detail levels use
// the same dyed fabric, including after this actor returns to the pool.
function wardrobe(mesh) {
  const near = mesh.geometry, far = distantGeometry(mesh);
  const source = near.attributes.color;
  const original = new THREE.Uint16BufferAttribute(new Uint16Array(source.count*3),3,true);
  for (let i=0; i<source.count; i++) original.setXYZ(i,source.getX(i),source.getY(i),source.getZ(i));
  return OUTFITS.map(palette => {
    const color=original.clone();
    for (const [first,count,zone,base] of mesh.userData.fabric) {
      const dye=new THREE.Color(palette[zone]).multiplyScalar(1 / new THREE.Color(base).r);
      for (let i=first; i<first+count; i++) {
        const tone=source.getX(i);
        color.setXYZ(i, dye.r*tone, dye.g*tone, dye.b*tone);
      }
    }
    return [near,far].map(sourceGeo => {
      const geo=new THREE.BufferGeometry();
      geo.setIndex(sourceGeo.index);
      for (const [name,attr] of Object.entries(sourceGeo.attributes)) geo.setAttribute(name, name==='color'?color:attr);
      return geo;
    });
  });
}

export async function loadArt() {
  const source = await Promise.all(modelNames.map(name =>
    models.loadAsync(new URL('./assets/art/' + name + '.glb', import.meta.url).href)));
  const art = Object.fromEntries(modelNames.map((name, i) => [name, source[i]]));
  for (const model of enemyModels) art[model].scene.traverse(m => {
    if (!m.isMesh) return;
    art[model].wardrobe = wardrobe(m);
    delete m.userData.rings;
    delete m.userData.fabric;
    Object.assign(m.material, skin);
    m.material.normalScale.set(.55,.55);
    m.material.roughness=.63;
  });
  return art;
}

function place(mesh, index, x, y, z, sx, sy, sz, angle, color, rotX = 0, rotZ = 0) {
  temp.position.set(x, y, z);
  temp.rotation.set(rotX, angle || 0, rotZ, 'YXZ');
  temp.scale.set(sx, sy, sz);
  temp.updateMatrix();
  mesh.setMatrixAt(index, temp.matrix);
  if (color) mesh.setColorAt(index, color);
}

function instance(group, geo, mat, count, castShadow = false, receiveShadow = true) {
  if (!count) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  group.add(mesh);
  return mesh;
}

function radialTexture(hard = false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (hard) {
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(.32, 'rgba(255,204,132,.86)');
    grad.addColorStop(.68, 'rgba(255,134,54,.27)');
    grad.addColorStop(1, 'rgba(255,112,34,0)');
  } else {
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(.27, 'rgba(255,255,255,.53)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function labelCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { ctx, texture };
}

function makeDoorSignTexture(labelText = 'BREACH') {
  const { ctx, texture } = labelCanvas(256, 80);
  ctx.fillStyle = '#181410';
  ctx.fillRect(0, 0, 256, 80);
  // Diagonal hazard stripes along left/right edges
  ctx.fillStyle = '#d49a2a';
  for (let x = -40; x < 280; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + 12, 0); ctx.lineTo(x + 2, 16); ctx.lineTo(x - 10, 16); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, 64); ctx.lineTo(x + 12, 64); ctx.lineTo(x + 2, 80); ctx.lineTo(x - 10, 80); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#d49a2a';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 18, 250, 44);
  ctx.fillStyle = '#f2c155';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(labelText, 128, 49);
  texture.needsUpdate = true;
  return texture;
}

function makeThresholdTexture() {
  const { ctx, texture } = labelCanvas(256, 64);
  ctx.fillStyle = '#1e1c18';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#b98324';
  for (let x = -32; x < 280; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + 15, 0); ctx.lineTo(x - 10, 64); ctx.lineTo(x - 25, 64); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#6e4c19';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  texture.needsUpdate = true;
  return texture;
}

function lootIcon(kind) {
  const { ctx, texture } = labelCanvas(128, 128);
  const color = LOOT[kind]?.color || '#d8d8c8';
  ctx.fillStyle = 'rgba(14, 17, 20, 0.82)';
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.stroke();

  const drawBullet = (cx, cy, h, w) => {
    ctx.fillStyle = '#c8a654';
    ctx.fillRect(cx - w / 2, cy - h * 0.25, w, h * 0.65);
    ctx.fillStyle = '#d4824a';
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy - h * 0.25);
    ctx.quadraticCurveTo(cx, cy - h * 0.72, cx + w / 2, cy - h * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#dfd2a6';
    ctx.fillRect(cx - w * 0.56, cy + h * 0.35, w * 1.12, h * 0.12);
  };

  if (['stride','magnet','ward'].includes(kind)) {
    ctx.font='bold 59px monospace';
    ctx.textAlign='center';
    ctx.fillText(({stride:'»',magnet:'+',ward:'◇'})[kind],64,83);
  } else if (kind === 'ammo') {
    drawBullet(40, 68, 56, 15);
    drawBullet(64, 62, 62, 16);
    drawBullet(88, 68, 56, 15);
  } else if (kind === 'flareAmmo') {
    for (const dx of [-16, 16]) {
      const cx = 64 + dx;
      ctx.fillStyle = '#d94426';
      ctx.fillRect(cx - 10, 44, 20, 48);
      ctx.fillStyle = '#ff9d57';
      ctx.fillRect(cx - 10, 44, 20, 11);
      ctx.fillStyle = '#d8b25a';
      ctx.fillRect(cx - 11, 88, 22, 9);
    }
    ctx.fillStyle = '#ffe29c';
    ctx.beginPath();
    ctx.arc(64, 30, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'armor1') {
    ctx.fillStyle = '#6f92ad';
    ctx.strokeStyle = '#c3ddf2';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(42, 32); ctx.lineTo(52, 32); ctx.lineTo(64, 46); ctx.lineTo(76, 32); ctx.lineTo(86, 32);
    ctx.lineTo(94, 52); ctx.lineTo(88, 60); ctx.lineTo(90, 96); ctx.lineTo(38, 96); ctx.lineTo(40, 60); ctx.lineTo(34, 52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(46, 56, 36, 12);
    ctx.strokeRect(46, 72, 16, 14);
    ctx.strokeRect(66, 72, 16, 14);
  } else if (kind === 'pistol') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(30, 46); ctx.lineTo(96, 46); ctx.lineTo(96, 60); ctx.lineTo(56, 60);
    ctx.lineTo(46, 92); ctx.lineTo(32, 90); ctx.lineTo(40, 60); ctx.lineTo(30, 60);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeRect(52, 60, 14, 12);
  } else if (kind === 'shotgun') {
    ctx.fillStyle = color;
    ctx.fillRect(26, 50, 74, 9);
    ctx.fillRect(46, 60, 44, 7);
    ctx.fillStyle = '#b47c48';
    ctx.fillRect(54, 61, 22, 8);
    ctx.beginPath();
    ctx.moveTo(26, 55); ctx.lineTo(44, 55); ctx.lineTo(38, 78); ctx.lineTo(20, 76);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'smg') {
    ctx.fillStyle = color;
    ctx.fillRect(36, 46, 52, 14);
    ctx.fillRect(88, 50, 14, 6);
    ctx.fillRect(62, 60, 10, 28);
    ctx.fillRect(40, 60, 10, 22);
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 48, 12, 12);
  } else if (kind === 'carbine') {
    ctx.fillStyle = color;
    ctx.fillRect(34, 49, 68, 9);
    ctx.fillRect(24, 52, 20, 16);
    ctx.fillRect(54, 39, 18, 6);
    ctx.beginPath();
    ctx.moveTo(64, 58); ctx.lineTo(73, 58); ctx.lineTo(78, 86); ctx.lineTo(68, 86);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'flaregun') {
    ctx.fillStyle = color;
    ctx.fillRect(34, 44, 54, 16);
    ctx.beginPath();
    ctx.moveTo(38, 60); ctx.lineTo(52, 60); ctx.lineTo(44, 92); ctx.lineTo(30, 90);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff0a8';
    ctx.beginPath();
    ctx.arc(92, 52, 9, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'light') {
    // Flashlight optics upgrade: lens barrel + radiating light cone
    ctx.fillStyle = '#5c7288';
    ctx.fillRect(26, 56, 32, 16);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(58, 52); ctx.lineTo(68, 46); ctx.lineTo(68, 82); ctx.lineTo(58, 76);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(210, 240, 255, 0.52)';
    ctx.beginPath();
    ctx.moveTo(68, 50); ctx.lineTo(106, 30); ctx.lineTo(106, 98); ctx.lineTo(68, 78);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'damage') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(64, 24); ctx.lineTo(94, 62); ctx.lineTo(76, 62); ctx.lineTo(76, 98);
    ctx.lineTo(52, 98); ctx.lineTo(52, 62); ctx.lineTo(34, 62);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'pierce') {
    ctx.fillStyle = '#758290';
    ctx.fillRect(64, 30, 6, 68);
    ctx.fillRect(80, 30, 6, 68);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(26, 58); ctx.lineTo(84, 58); ctx.lineTo(84, 48); ctx.lineTo(106, 64);
    ctx.lineTo(84, 80); ctx.lineTo(84, 70); ctx.lineTo(26, 70);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'reload') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(64, 64, 28, 0.35 * Math.PI, 1.85 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(98, 52); ctx.lineTo(84, 66); ctx.lineTo(76, 44);
    ctx.closePath();
    ctx.fill();
  } else {
    // capacity upgrade: magazine + brass rounds
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.strokeRect(42, 32, 44, 66);
    ctx.fillStyle = color;
    for (let i = 0; i < 4; i++) ctx.fillRect(50, 40 + i * 14, 28, 8);
  }
  texture.needsUpdate = true;
  return texture;
}

export function createPresentation(scene, art, layouts) {
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.Fog(0x030608, 2.5, 12.2);
  const ambient = new THREE.HemisphereLight(0x7395a0, 0x3e3834, .038);
  scene.add(ambient);


  const signs = Array.from({length:6}, (_, i) => new THREE.MeshStandardMaterial({
    map: makeDoorSignTexture('SECTOR  0' + (i+1)), roughness: 0.45, metalness: 0.25,
  }));
  const thresholdMat = new THREE.MeshStandardMaterial({
    map: makeThresholdTexture(), roughness: 0.72, metalness: 0.12,
  });
  const doorFrameMat = new THREE.MeshStandardMaterial({
    color: 0x8d4c2d, roughness: 0.55, metalness: 0.35,
  });
  const flashPattern = beamTexture(true);
  const lamp = makeLamp();
  const air = beamAir(radialTexture());
  scene.add(air.slices,air.dust);

  // Single unshadowed muzzle flash SpotLight + bounce PointLight, service lighting & 3 persistent flare PointLights
  // Keeping light count constant avoids shader recompiles when firing guns or flares.
  const muzzle = new THREE.SpotLight(0xffcb8c, 0, 18, 0.92, 0.78, 1.5);
  muzzle.map = flashPattern;
  muzzle.castShadow = false;

  const muzzleBounce = new THREE.PointLight(0xffb470, 0, 11, 1.75);
  const updateEncounters = encounterArt(scene);
  const pools = Array.from({length:2},()=>new THREE.PointLight(0x81e0ee,0,7.7,1.65));
  const fill = new THREE.PointLight(0xb6d8f5,0,3.7,1.5);
  const gatePulse = new Float32Array(6);
  const shadowMat = new THREE.MeshBasicMaterial({map:radialTexture(),color:0x000000,transparent:true,opacity:.82,depthWrite:false});
  const shadowGeo = new THREE.PlaneGeometry(1.4,1.25);
  const lamps = [];
  const idleTint = new THREE.Color(0x3b1713), red = new THREE.Color(0xff4628);
  const haze = new THREE.Color(), tint = new THREE.Color();
  let roomSeen = null;
  function mood(run,settings,dt,beam){
    const {room,circuit,nextAt}=run.arenaShift;
    const warn = nextAt - run.time < 3;
    if(roomSeen!==room){
      roomSeen=room;
      Object.assign(surfaces.wall,finishes[room.surface]);
      surfaces.wall.roughness=room.surface==='tile' ? .45 :.78;
      haze.setHex(room.fog);
      tint.setHex(room.tint);
    }
    const mix=run.time<STEP ? 1 : 1-Math.exp(-dt*2.6);
    air.update(beam,run.time);
    const opening = run.arenaShift.version===0;

    scene.fog.color.lerp(haze,mix);
    scene.background.copy(scene.fog.color);
    // Keep the first few metres crisp. Let distant shapes disappear into
    // the dark between lamps without washing the room in a bright haze.
    // Test beams need their own sight distance so normal room fog
    // doesn't hide the extra reach. Return to room fog when switched off.
    const sight = room.sight * (settings.visibility ? 1.65 : 1);
    const far = beam?.testDecay ? Math.max(sight, beam.range * 1.45) : sight;
    scene.fog.far += (far - scene.fog.far) * mix;
    // The room loses power after some clears. Leave the player's light,
    // flares, pickup markers and shift warnings alone.
    // Late processions sometimes approach under a failed lighting circuit.
    // Ambient intensity fades smoothly and the room clock keeps running.
    const outage = run.time >= 1080 && run.pacing.pattern === 'trail' && nextAt - run.time > 15;
    const dark = run.pacing.quiet || outage;
    const bright = dark ? .022 : opening ? .038 : room.name === 'Blackout' ? .045 : .11;
    ambient.intensity+=(bright*(settings.visibility?4:1)-ambient.intensity)*mix;
    ambient.color.lerp(tint,mix*.42);
    // Door warnings are independent of the overhead circuit. Only the
    // fixtures assigned to this room can cast light, even during an alarm.
    // Reuse the two existing light slots, so switching the power on never
    // adds another lighting pass or changes the shader program on Quest.
    const reserved = updateEncounters(run, settings, pools);
    for (let i=0;i<6;i++) {
      gatePulse[i]=Math.max(0,gatePulse[i]-dt);
      beaconMats[i].color.lerp(gatePulse[i]>0 || warn ? red : idleTint, Math.min(1,mix*1.7));
      const rank=(circuit-i+6)%6;
      const power = dark || rank >= pools.length - reserved ? 0 : ceilingPower(run.arenaShift,run.time,rank,settings.reducedFlashes);
      lightMats[i].color.copy(tint).multiplyScalar(power*.72);
      glowMats[i].color.copy(tint);
      glowMats[i].opacity=power*.27;
      if (rank < pools.length - reserved) {
        const light = pools[rank + reserved];
        light.distance = 7.7;
        light.position.copy(lamps[i]);
        light.color.copy(tint);
        light.intensity=power*(settings.visibility ? 19 : 12);
      }
    }
    // Tight pool on the floor for orientation. Never let the bounce reveal
    // a figure beyond the lens cutoff, including in standing VR.
    fill.distance = beam ? Math.min(beam.range, 2.15) : 0;
    fill.intensity=beam ? (settings.visibility ? 1.3 : .98) : 0;
    if(beam) fill.position.copy(beam.origin);
  }
  const flareLights = Array.from({ length: FLARE_MAX_ACTIVE }, () => new THREE.PointLight(0xff5a22, 0, 14, 1.35));
  scene.add(lamp, lamp.target, muzzle, muzzle.target, muzzleBounce, fill, ...pools, ...flareLights);

  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 9, 6),
    new THREE.MeshBasicMaterial({ color: 0xf54a36, toneMapped: false, fog: false }));
  dot.visible = false;
  scene.add(dot);

  const attackerLabel = labelCanvas(256, 64);
  const label = attackerLabel.ctx;
  label.fillStyle = '#20251bed'; label.fillRect(0, 0, 256, 64);
  label.strokeStyle = '#d0ab73'; label.lineWidth = 4; label.strokeRect(2, 2, 252, 60);
  label.fillStyle = '#f5e0af'; label.font = 'bold 25px monospace'; label.textAlign = 'center';
  label.fillText('FATAL ATTACKER', 128, 41);
  attackerLabel.texture.needsUpdate = true;
  const attackerMarker = new THREE.Sprite(new THREE.SpriteMaterial({
    map: attackerLabel.texture, toneMapped: false, transparent: true, depthWrite: false,
  }));
  attackerMarker.visible = false;
  scene.add(attackerMarker);

  const glow = radialTexture();
  const burst = radialTexture(true);
  const spark = new THREE.Sprite(new THREE.SpriteMaterial({
    map: burst, color: 0xffcf87, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  spark.visible = false;
  scene.add(spark);
  const flashState = { muzzle, bounce: muzzleBounce, spark, shot: null };

  const weaponMount = new THREE.Group();
  const lampMount = new THREE.Group();
  const offhandMount = new THREE.Group();
  const weaponAnchor = new THREE.Group();
  const lampAnchor = new THREE.Group();
  const supportAnchor = new THREE.Group();
  scene.add(weaponAnchor, lampAnchor, supportAnchor);
  weaponAnchor.add(weaponMount);
  lampAnchor.add(lampMount);
  supportAnchor.add(offhandMount);

  function tool(name, mount) {
    const model = art[name].scene.clone();
    model.position.copy(layouts[name].offset);
    model.scale.setScalar(layouts[name].scale);
    mount.add(model);
    return model;
  }
  const gloveR = tool('glove', weaponMount);
  const gloveL = tool('glove', offhandMount);
  const flashlight = tool('flashlight', lampMount);
  const guns = Object.fromEntries(
    Object.keys(GUNS).map(w => [w, tool(w, weaponMount)]),
  );
  const firstPersonMats = new Map();
  for (const model of [gloveR, gloveL, flashlight, ...Object.values(guns)]) {
    model.traverse(node => {
      if (!node.isMesh) return;
      if (!firstPersonMats.has(node.material)) {
        const lit = node.material.clone();
        lit.emissive.copy(lit.color).multiplyScalar(0.095);
        firstPersonMats.set(node.material, lit);
      }
      node.material = firstPersonMats.get(node.material);
    });
  }

  const iconTextures = Object.fromEntries(Object.keys(LOOT).map(kind => [kind, lootIcon(kind)]));
  const enemyMeshes = new Map();
  const pickups = new Map();
  const flareSprites = new Map();
  const pool = Object.fromEntries(enemyModels.map(name => [name, []]));
  const effects = [];
  const effectGeometry = new THREE.TetrahedronGeometry(0.038);
  const effectMaterials = {
    body: new THREE.MeshStandardMaterial({ color: 0x6b0608 }),
    other: new THREE.MeshStandardMaterial({ color: 0xb09b7e }),
    armor: new THREE.MeshBasicMaterial({ color: 0xb4d8ff, toneMapped: false }),
    casing: new THREE.MeshStandardMaterial({ color: 0x988257, roughness: 0.4, metalness: 0.5 }),
  };

  // Single-draw-call instanced blood droplets + floor splatters & lightweight crimson wound mist
  const MAX_BLOOD = 144;
  const bloodMesh = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(0.044, 0),
    new THREE.MeshStandardMaterial({
      color: 0x990b0f, emissive: 0x450405, emissiveIntensity: 0.95, roughness: 0.22, metalness: 0.14,
    }),
    MAX_BLOOD,
  );
  bloodMesh.count = 0;
  bloodMesh.visible = false;
  bloodMesh.frustumCulled = false;
  scene.add(bloodMesh);
  const bloodDrops = [];
  const mistPool = Array.from({ length: 14 }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow, color: 0x9c0f12, depthWrite: false, transparent: true, opacity: 0,
    }));
    s.visible = false;
    scene.add(s);
    return { sprite: s, active: false, age: 0, life: 0.30, base: 0.26, growth: 0.56 };
  });

  const flashTuning = {
    pistol: { power: 520, bouncePower: 14, bounceRange: 11, size: 1.15, duration: 0.22 },
    shotgun: { power: 680, bouncePower: 18, bounceRange: 13.5, size: 1.45, duration: 0.24 },
    smg: { power: 360, bouncePower: 10, bounceRange: 9.5, size: 0.90, duration: 0.16 },
    carbine: { power: 580, bouncePower: 16, bounceRange: 12.5, size: 1.25, duration: 0.22 },
    flaregun: { power: 380, bouncePower: 11, bounceRange: 10, size: 1.0, duration: 0.22 },
    dry: { power: 0, bouncePower: 4.2, bounceRange: 3.6, size: 0.36, duration: 0.12 },
  };

  const presentationState = { buzz: null };
  let impactPool = [];
  let quality = 3;

  let tick = 0;
  let currentRun = null;
  let artworkLit = null;
  let shadowDirty = true;
  let arenaGroup = null;
  let pillarMesh = null;
  let lastArenaShiftVersion = -1;
  const lastLamp = { ox: 0, oy: 0, oz: 0, rx: 0, ry: 0, rz: 0, active: false, mode: '' };

  function makeArenaView(arena) {
    const group = new THREE.Group();
    // A single arena-sized triangle can clip across the eye on some mobile GPUs.
    // Keep the floor and ceiling in short sections and preserve world-space UVs.
    const span = 2 * (arena.circumradius + 3.2);
    const divisions = Math.ceil(span / 3);
    const floorGeo = new THREE.PlaneGeometry(span, span, divisions, divisions);
    const uv = floorGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (uv.getX(i) - .5) * span, (uv.getY(i) - .5) * span);
    }
    const floor = new THREE.Mesh(floorGeo, surfaces.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    floor.receiveShadow = true;
    floor.userData.disposeGeometry = true;
    group.add(floor);

    const ceilGeo = floorGeo;
    const ceil = new THREE.Mesh(ceilGeo, surfaces.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = ARENA_HEIGHT;
    ceil.receiveShadow = false;
    // Shared geometry is disposed with the floor.
    group.add(ceil);

    const wallMesh = instance(group, baseBox, surfaces.wall, arena.wallSegments.length, true, true);
    for (const [i, w] of arena.wallSegments.entries()) {
      place(wallMesh, i, w.x, w.y, w.z, w.w, w.h, w.d, w.angleY, new THREE.Color(0xa5a19d));
    }
    wallMesh?.computeBoundingSphere();

    lamps.length=0;
    const pipes = instance(group,duct,surfaces.pipe,18,false,true);
    const cables = instance(group,duct,surfaces.pipe,6*2*12,false,true);
    let cableIndex = 0;
    const up = v3(0, 1, 0);
    const unit = v3(0, 0, 0);
    const segment = (a,b,width) => {
      unit.subVectors(b,a);
      temp.position.lerpVectors(a,b,.5);
      temp.scale.set(width, unit.length() + .012, width);
      temp.quaternion.setFromUnitVectors(up, unit.normalize());
      temp.updateMatrix();
      cables.setMatrixAt(cableIndex++,temp.matrix);
    };
    const girders=instance(group,baseBox,surfaces.pipe,24,false,true);
    const rng=random('pipes'+arena.diameter);
    for(const f of arena.faces){
      const i=f.id, angleY=Math.atan2(-f.nx,-f.nz);
      const at=(dist,h)=>v3(f.nx*dist,h,f.nz*dist);
      // Overhead conduits and paired support rails trace each wall.
      for(let j=0;j<3;j++){
        const p=at(arena.apothem*.72+j*.35,3.70-j*.16);
        const size=.07+j*.04;
        place(pipes,i*3+j,p.x,p.y,p.z,size,arena.sideLen*.90,size,angleY,null,0,Math.PI/2);
      }
      for(let j=0;j<4;j++){
        const p=at(arena.apothem-.22,1.98);
        const u=Math.sign(j-1.5)*(1.98+Math.floor(Math.abs(j-1.5))*(arena.sideLen*.42-1.98));
        place(girders,i*4+j,p.x+u*f.tx,p.y,p.z+u*f.tz,.18,4,.27,angleY);
      }
      const pos=at(arena.apothem*.53,3.39);
      lamps.push(pos);
      // Paired sagging electrical lines cross the aisles just below the ceiling.
      for (let wire=0; wire<2; wire++) {
        const span=arena.apothem*.46;
        const depth=.65 + .56*rng();
        const anchor = at(arena.apothem*(.33+wire*.014),4.29);
        let prev;
        for (let j=0; j<=12; j++) {
          const t=j/12, u=(t-.5)*span*2;
          const node=v3(anchor.x+u*f.tx, anchor.y-depth*Math.sin(t*Math.PI),anchor.z+u*f.tz);
          if (prev) segment(prev,node,wire ? .016 :.033);
          prev=node;
        }
      }
      const bar=new THREE.Mesh(baseBox,lightMats[i]);
      bar.position.copy(pos); bar.rotation.y=angleY; bar.scale.set(1.9,.085,.134);
      const halo = new THREE.Sprite(glowMats[i]);
      halo.position.copy(pos);halo.scale.set(4,1.6,1);
      const beacon=bar.clone();beacon.material=beaconMats[i];beacon.position.copy(at(arena.apothem-.29,2.73));beacon.scale.x=1.45;
      group.add(bar,halo,beacon);
    }
    const dustGeo=new THREE.BufferGeometry();
    const points=Array.from({length:520},()=>[(rng()-.5)*arena.diameter,rng()*3.9,(rng()-.5)*arena.diameter]);
    dustGeo.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));
    const dust=new THREE.Points(dustGeo,new THREE.PointsMaterial({color:0x718989,size:.016,transparent:true,opacity:.32,depthWrite:false}));
    dust.userData.disposeGeometry=dust.userData.disposeMaterial=true;
    group.userData.dust=dust;
    group.add(dust);

    // Clearly mark all 6 zombie entrances with steel jamb trim, hazard threshold & overhead sign
    const trimMesh = instance(group, baseBox, doorFrameMat, arena.faces.length * 3, false, true);
    let trimIdx = 0;
    const doorSignGeo = new THREE.PlaneGeometry(1.75, 0.52);
    const threshGeo = new THREE.PlaneGeometry(ARENA_DOOR_WIDTH - 0.1, 0.72);
    for (const f of arena.faces) {
      const angleY = Math.atan2(-f.nx, -f.nz);
      const jambX = ARENA_DOOR_WIDTH / 2 + 0.08;
      place(trimMesh, trimIdx++, f.cx - f.tx * jambX - f.nx * 0.08, ARENA_DOOR_HEIGHT / 2, f.cz - f.tz * jambX - f.nz * 0.08,
        0.16, ARENA_DOOR_HEIGHT, 0.36, angleY);
      place(trimMesh, trimIdx++, f.cx + f.tx * jambX - f.nx * 0.08, ARENA_DOOR_HEIGHT / 2, f.cz + f.tz * jambX - f.nz * 0.08,
        0.16, ARENA_DOOR_HEIGHT, 0.36, angleY);
      place(trimMesh, trimIdx++, f.cx - f.nx * 0.08, ARENA_DOOR_HEIGHT + 0.07, f.cz - f.nz * 0.08,
        ARENA_DOOR_WIDTH + 0.32, 0.16, 0.36, angleY);

      const sign = new THREE.Mesh(doorSignGeo, signs[f.id]);
      sign.position.set(f.cx - f.nx * 0.19, ARENA_DOOR_HEIGHT + 0.42, f.cz - f.nz * 0.19);
      sign.rotation.y = angleY;
      sign.userData.disposeGeometry = true;
      sign.receiveShadow = true;
      group.add(sign);

      const thresh = new THREE.Mesh(threshGeo, thresholdMat);
      thresh.position.set(f.cx - f.nx * 0.32, 0.012, f.cz - f.nz * 0.32);
      thresh.rotation.set(-Math.PI / 2, angleY, 0, 'YXZ');
      thresh.userData.disposeGeometry = true;
      thresh.receiveShadow = true;
      group.add(thresh);
    }
    trimMesh?.computeBoundingSphere();

    pillarMesh = instance(group, baseBox, surfaces.wall, arena.raiseTiles.length, true, true);
    if (pillarMesh) {
      pillarMesh.frustumCulled = false;
      for (let i = 0; i < arena.raiseTiles.length; i++) {
        pillarMesh.setColorAt(i, new THREE.Color(0xcfd0c8));
      }
    }
    scene.add(group);
    return group;
  }

  function syncArenaPillars(arena, run, force = false) {
    if (!pillarMesh) return;
    const ver = run.arenaShift?.version ?? 0;
    const moving = Boolean(run.arenaShift?.moving);
    if (!force && !moving && ver === lastArenaShiftVersion) return;
    lastArenaShiftVersion = ver;
    const pad = arena.cellSize * 0.94;
    for (let i = 0; i < arena.raiseTiles.length; i++) {
      const t = arena.raiseTiles[i];
      const h = t.height > 0.04 ? t.height : 0.04;
      const y = t.height > 0.04 ? h / 2 : -0.12;
      place(pillarMesh, i, t.x, y, t.z, pad, h, pad, 0);
    }
    pillarMesh.instanceMatrix.needsUpdate = true;
    shadowDirty = true;
  }

  function reset(run) {
    currentRun = run;
    gatePulse.fill(0);
    shadowDirty = true;
    lastArenaShiftVersion = -1;
    if (arenaGroup) {
      discardGroup(arenaGroup);
      arenaGroup = null;
      pillarMesh = null;
    }
    for (const visual of enemyMeshes.values()) releaseEnemy(visual);
    enemyMeshes.clear();
    for (const view of pickups.values()) discardLoot(view);
    pickups.clear();
    for (const s of flareSprites.values()) {
      s.group.removeFromParent();
      s.halo.material.dispose();
      s.ember.material.dispose();
    }
    flareSprites.clear();
    for (const light of flareLights) light.intensity = 0;
    for (const effect of effects.splice(0)) { effect.mesh.visible = false; impactPool.push(effect.mesh); }
    bloodDrops.length = 0;
    bloodMesh.count = 0;
    bloodMesh.visible = false;
    for (const m of mistPool) { m.active = false; m.sprite.visible = false; }
    flashState.shot = null;
    arenaGroup = makeArenaView(run.world.arena);
    syncArenaPillars(run.world.arena, run, true);
  }

  function discardGroup(group) {
    group.traverse(node => {
      if (node.userData.disposeGeometry) node.geometry.dispose();
      if (node.userData.disposeMaterial) node.material.dispose();
      if (node.isInstancedMesh) node.dispose();
    });
    group.removeFromParent();
  }

  function borrowEnemy(kind, appearance) {
    const model = appearance;
    const reused = pool[model].pop();
    if (reused) {
      reused.root.visible = true;
      reused.poseSignature = null;
      reused.headPopped = false;
      return reused;
    }
    const source = art[model];
    const root = new THREE.Group(), character = clone(source.scene);
    const shadow=new THREE.Mesh(shadowGeo,shadowMat);
    shadow.rotation.x=-Math.PI/2; shadow.position.y=.03;
    root.add(character,shadow);
    character.rotation.y = Math.PI;
    character.traverse(m => {
      if (!m.isMesh) return;
      if (m.isSkinnedMesh) m.boundingSphere = new THREE.Sphere(v3(0, 0.94, 0), 1.76);
      m.receiveShadow = true;
    });
    scene.add(root);
    const currentPose = solvedEnemyPose({ kind, gait: 0 }, ENEMIES[kind].windup);
    const bones = currentPose.rig.bones.map(name => character.getObjectByName(name));
    const headBones = currentPose.rig.bones.flatMap((name, i) => name === 'Head' || name === 'Jaw' ? [i] : []);
    const poseBuffer = () => bones.map(() => ({ position: new THREE.Vector3(), rotation: new THREE.Quaternion() }));
    const mesh=character.getObjectByProperty('isSkinnedMesh',true);
    return { root, character, mesh, shadow, bones, headBones, headPopped:false, targets:poseBuffer(), previous:poseBuffer(), model };
  }

  function releaseEnemy(v) {
    if (v.mesh.castShadow) shadowDirty=true;
    v.root.visible = false;
    v.character.rotation.set(0, Math.PI, 0);
    v.character.position.set(0, 0, 0);
    if (v.headPopped && v.bones) {
      for (const hi of v.headBones) v.bones[hi]?.scale.setScalar(1);
      v.headPopped = false;
    }
    pool[v.model].push(v);
  }

  // This actor belongs to the floor. It has no gate, AI slot or wave count.
  const buried = { id: -1, kind: 'shambler', appearance: 'shambler', outfit: 3, gait: 0 };
  function updateEnemies(run, dt, aimedIds, aims, alpha = 1, frozen) {
    tick++;
    let casterSet=false;
    const desired = new Set();
    const corpses = run.corpses.filter(e => run.time - e.diedAt < 8).slice(-8);
    const actors = [...run.enemies, ...corpses];
    const dig = run.ground.dig;
    if (dig) {
      const time = dig.escaped ?? run.time;
      const age = time - dig.start;
      const drop = clamp((run.time-time)/.8, 0, 1);
      Object.assign(buried, { x: dig.x, z: dig.z, yaw: dig.yaw, y: -1.94*drop*drop,
        poseTime: age, emerging: Math.min(1, age / DIG_TIME) });
      actors.push(buried);
    }
    for (const e of actors) {
      if (distance(e, run.player) > Math.max(32, run.beam?.range ?? 0)) continue;
      desired.add(e.id);
      let v = enemyMeshes.get(e.id);
      if (!v) { v = borrowEnemy(e.kind, e.appearance ?? e.kind); enemyMeshes.set(e.id, v); }
      const d = distance(e, run.player), dead = e.diedAt !== undefined;
      // The last live transform stays fixed as the collapse moves the hips.
      v.root.rotation.y = -interpolateEnemyTransform(e, dead ? 1 : alpha, v.root.position);

      const cutoff = 5 + 2 * quality;
      const [near,far] = art[v.model].wardrobe[e.outfit ?? 0];
      if (d > cutoff + 1) v.mesh.geometry = far;
      else if (d < cutoff || !v.poseSignature) v.mesh.geometry = near;
      v.shadow.visible = d < 14 && e !== buried;
      const fallen = dead ? clamp((run.time-e.diedAt)/.86,0,1) : 0;
      v.shadow.scale.setScalar(1+.62*fallen);
      const caster = quality > 1 && !dead && d < 7 && !casterSet && lamp.intensity > 0 &&
        (e.x - lamp.position.x) * (lamp.target.position.x - lamp.position.x) +
        (e.z - lamp.position.z) * (lamp.target.position.z - lamp.position.z) > 0;
      if (caster) { casterSet=true; shadowDirty=true; }
      const leavingShadow = v.mesh.castShadow && !caster;
      if (v.mesh.castShadow!==caster) { v.mesh.castShadow=caster; shadowDirty=true; }
      const skip = d < 12 || (d < 22 && burstPhase(e)) || e.attackAge !== undefined || dead ? 1 : 2;
      const gun = GUNS[run.player.weapon];
      const initial = !v.poseSignature;
      const sample = frozen || initial || (tick + e.id) % skip === 0 || aimedIds.includes(e.id) ||
        (d <= gun.range && aims.some(({ origin, ray }) =>
          (e.x - origin.x) * ray.x + (e.z - origin.z) * ray.z >= 0 &&
          Math.abs((e.x - origin.x) * ray.z - (e.z - origin.z) * ray.x) <= 1 + d * gun.spread));
      if (dead) {
        v.character.position.y = -clamp((run.time - e.diedAt - 7) * 0.3, 0, 0.34);
        if (e.headshot && !v.headPopped) {
          for (const hi of v.headBones) v.bones[hi]?.scale.setScalar(0.001);
          v.headPopped = true;
        }
      }
      if (sample) {
        const { joints, signature } = solvedEnemyPose(e, ENEMIES[e.kind].windup);
        if (v.poseSignature !== signature) {
          // Keep both simulation poses so the limbs and the world position
          // interpolate on the same clock, even at 72, 90 or 120 Hz.
          [v.previous, v.targets] = [v.targets, v.previous];
          v.poseSignature = signature;
          for (const [i, target] of v.targets.entries()) {
            target.position.copy(joints[i].position);
            target.rotation.copy(joints[i].rotation);
            if (initial) {
              v.previous[i].position.copy(target.position);
              v.previous[i].rotation.copy(target.rotation);
            }
          }
        }
      }
      const blend = frozen || initial ? 1 : skip===1 ? alpha : 1-Math.exp(-dt/(STEP*1.45));
      for (let i=0; i<v.bones.length; i++) {
        const bone = v.bones[i], from = v.previous[i], to = v.targets[i];
        if (skip===1) {
          bone.position.lerpVectors(from.position,to.position,blend);
          bone.quaternion.slerpQuaternions(from.rotation,to.rotation,blend);
        } else {
          bone.position.lerp(to.position,blend);
          bone.quaternion.slerp(to.rotation,blend);
        }
      }
      // Three r162 stamps shadow skeletons with the next frame number. A pooled
      // actor leaving that pass needs its new pose uploaded immediately.
      if (leavingShadow) {
        v.root.updateMatrixWorld(true);
        v.mesh.skeleton.update();
      }
    }
    for (const [id, v] of enemyMeshes) if (!desired.has(id)) { releaseEnemy(v); enemyMeshes.delete(id); }
  }

  function discardLoot(view) {
    view.group.removeFromParent();
    view.icon.material.dispose();
  }

  const lootSpot = v3(0, 0, 0);
  function coneReaches(world, from, ray, tx, ty, tz, range, cosAngle) {
    const dx = tx - from.x, dy = ty - from.y, dz = tz - from.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > range) return false;
    const along = dx * ray.x + dy * ray.y + dz * ray.z;
    if (along <= cosAngle * d) return false;
    lootSpot.set(tx, ty, tz);
    return world.clear(from, lootSpot);
  }

  function updateLoot(run, beam, flashLitIntensity) {
    const desired = new Set();
    const p = run.player;
    const flashBoost = flashLitIntensity > 0 ? clamp(flashLitIntensity / 3.5, 0, 1) : 0;
    const cosAngle = beam ? Math.cos(beam.angle) : 1;
    for (const item of run.loot) {
      const d = distance(item, p);
      if (item.lost || d > 22) continue;
      desired.add(item.id);
      let view = pickups.get(item.id);
      if (!view) {
        const group = new THREE.Group();
        let model = null;
        if (item.kind in GUNS) {
          model = art[item.kind].scene.clone();
          const sc = item.kind === 'pistol' || item.kind === 'flaregun' ? 1.32 : 0.96;
          model.scale.setScalar(sc);
          model.position.set(0, 0.22, 0);
          model.rotation.set(0.16, 0, 0.14);
          model.traverse(node => {
            if (!node.isMesh) return;
            node.material = firstPersonMats.get(node.material) || node.material;
          });
          group.add(model);
        }
        const icon = new THREE.Sprite(new THREE.SpriteMaterial({
          map: iconTextures[item.kind], color: 0xffffff, depthWrite: false, transparent: true, toneMapped: false,
        }));
        group.add(icon);
        scene.add(group);
        group.position.set(item.x, item.y, item.z);
        view = { group, icon, model };
        pickups.set(item.id, view);
      }
      const distFade = clamp((18 - d) / 6, 0, 1);
      const beamLit = beam && coneReaches(run.world, beam.origin, beam.ray, item.x, item.y + 0.4, item.z, beam.range, cosAngle);
      const flareLit = run.signalFlares.some(f => Math.hypot(f.x - item.x, f.z - item.z) < 8);
      view.group.position.set(item.x,item.y,item.z);
      const strength = Math.max(isSupply(item.kind) ? .26 : .83, beamLit ? 0.92 : 0, flareLit ? 0.85 : 0, flashBoost * (d < 12 ? 0.92 : 0)) * distFade;
      view.icon.visible = strength > 0.02;
      view.icon.material.opacity = strength;
      if (view.model) {
        view.model.visible = distFade > 0.02;
        view.model.rotation.y = run.time * 0.9 + item.x;
        view.icon.position.y = 0.56;
        view.icon.scale.set(0.36, 0.36, 1);
      } else {
        const scale = item.kind==='light' ? .56 : isSupply(item.kind) ? 0.30 : 0.44;
        view.icon.scale.set(scale, scale, 1);
        view.icon.position.y = 0.36;
      }
    }
    for (const [id, view] of pickups) if (!desired.has(id)) { discardLoot(view); pickups.delete(id); }
  }

  function spawnBlood(event) {
    const head = Boolean(event.head);
    const kill = Boolean(event.kill);
    const rx = event.rx || 0, ry = event.ry || 0, rz = event.rz || 0;
    const headBurst = head && kill;
    const count = quality === 1 ? (headBurst ? 9 : 7) : headBurst ? 26 : kill ? 20 : 16;
    for (let i = 0; i < count; i++) {
      const ooze = !headBurst && i >= Math.ceil(count * 0.65);
      const sprayBack = !headBurst && i < Math.ceil(count * 0.28);
      const dirSign = sprayBack ? -0.68 : 0.82;
      const speed = ooze ? 0.25 + Math.random() * 0.65 : (headBurst ? 3.2 : 2.1) + Math.random() * 2.5;
      const spread = ooze ? 0.60 : headBurst ? 1.45 : 1.15;
      const vx = rx * speed * (ooze ? 0.2 : dirSign) + (Math.random() - 0.5) * speed * spread;
      const vy = (ooze ? -0.25 + Math.random() * 0.45 : (headBurst ? 1.85 : 0.90) + Math.random() * (headBurst ? 2.8 : 2.1));
      const vz = rz * speed * (ooze ? 0.2 : dirSign) + (Math.random() - 0.5) * speed * spread;
      const sc = (headBurst ? 1.45 : 1.12) + Math.random() * 0.78;
      const drop = {
        x: event.x + (Math.random() - 0.5) * 0.09,
        y: event.y + (Math.random() - 0.5) * 0.09,
        z: event.z + (Math.random() - 0.5) * 0.09,
        vx, vy, vz,
        sc,
        ooze,
        splat: false,
        age: ooze ? 0.85 + Math.random() * 0.45 : headBurst ? 1.55 + Math.random() * 0.55 : 1.35 + Math.random() * 0.55,
      };
      if (bloodDrops.length >= MAX_BLOOD) bloodDrops.shift();
      bloodDrops.push(drop);
    }

    const mist = mistPool.find(m => !m.active) || mistPool[0];
    mist.active = true;
    mist.age = 0;
    mist.life = headBurst ? 0.44 : 0.34;
    mist.base = headBurst ? 0.38 : 0.28;
    mist.growth = headBurst ? 0.98 : 0.68;
    mist.sprite.position.set(event.x, event.y, event.z);
    mist.sprite.scale.setScalar(mist.base);
    mist.sprite.material.opacity = headBurst ? 0.94 : 0.86;
    mist.sprite.visible = true;
  }

  function debris(event, weapon = '') {
    if (!weapon && event.surface === 'body') {
      spawnBlood(event);
      return;
    }
    const amount = weapon ? 1 : quality > 1 ? 5 : 2;
    for (let i = 0; i < amount; i++) {
      if (effects.length > 60) return;
      const mesh = impactPool.pop() || new THREE.Mesh(effectGeometry);
      mesh.material = weapon ? effectMaterials.casing : effectMaterials[event.surface] || effectMaterials.other;
      mesh.scale.setScalar(weapon ? 0.52 : 0.95);
      mesh.position.set(event.x, event.y, event.z);
      mesh.visible = true;
      if (!mesh.parent) scene.add(mesh);
      const vx = (Math.random() - 0.5) * 2.4;
      const vz = (Math.random() - 0.5) * 2.4;
      effects.push({
        mesh,
        velocity: v3(weapon ? 1.5 : vx, 0.6 + Math.random() * 2.0, vz),
        age: weapon ? 0.75 : 0.16 + Math.random() * 0.20,
      });
    }
  }

  function events(batch) {
    for (const event of batch) {
      if (event.type === 'doorBurst') { for(const id of event.doors) gatePulse[id]=1.35; }
      else if (event.type === 'shot') {
        flashState.shot = { ...event, elapsed: 0, fresh: true };
        if (quality > 1) debris({ x: event.x, y: event.y, z: event.z }, event.weapon);
      } else if (event.type === 'dry' && event.spark) {
        flashState.shot = { ...event, weapon: 'dry', blocked: false, elapsed: 0, fresh: true };
      } else if (event.type === 'impact' || event.type === 'dotHit') {
        debris(event);
      } else if (event.type === 'deflect') {
        debris({ ...event, surface: 'armor' });
      }
    }
  }

  function updateTools(run, dt, settings, tracking, active, inspecting, stereo, calibration, beam) {
    const p = run.player, gun = guns[p.weapon];
    const showHands = active || inspecting;
    for (const [k, m] of Object.entries(guns)) m.visible = k === p.weapon;
    weaponAnchor.visible = (showHands || calibration) && !!tracking.weapon;
    lampAnchor.visible = showHands && !!tracking.lamp;
    const hand = tracking.support || tracking.lamp;
    supportAnchor.visible = showHands && !!hand;
    if (tracking.weapon) {
      weaponAnchor.position.copy(tracking.weapon.position);
      weaponAnchor.quaternion.copy(tracking.weapon.quaternion);
    }
    if (tracking.lamp) {
      lampAnchor.position.copy(tracking.lamp.position);
      lampAnchor.quaternion.copy(tracking.lamp.quaternion);
    }
    if (hand) {
      supportAnchor.position.copy(hand.position);
      supportAnchor.quaternion.copy(hand.quaternion);
    }
    const left = settings.leftHanded;
    gloveR.scale.x = left ? -1 : 1;
    gloveL.scale.x = left ? 1 : -1;
    const { progress: showReload, dip, y, pitch, roll } = reloadMount(!calibration && p.reload, left);
    const free = 1 - (tracking.brace ?? 0);
    weaponMount.rotation.set(pitch * free, 0, roll * free);
    weaponMount.position.y = y * free;
    const slide = gun.getObjectByName('Slide'), mag = gun.getObjectByName('Magazine'), pump = gun.getObjectByName('Pump');
    if (slide) slide.position.z = (tracking.gunKick || 0) * 1.35 + (showReload > 0.72 && showReload < 0.91 ? 0.019 : 0);
    if (mag) {
      mag.position.y = dip * (p.weapon === 'smg' || p.weapon === 'carbine' ? -0.16 : -0.10);
      mag.visible = p.weapon !== 'shotgun' || dip > 0.13;
    }
    if (pump) pump.position.z = tracking.pumpTravel;
    const breech = gun.getObjectByName('Breech');
    if (breech) breech.rotation.x = -1.03 * dip;
    updateFlash(flashState, currentRun.world, dt, settings, active);
    const power = 0.72 + 0.28 * clamp(p.battery / 0.16, 0, 1);
    updateLamp(lamp, beam, power);
    const litByLamp = lamp.intensity > 0 || calibration;
    if (artworkLit !== litByLamp) {
      artworkLit = litByLamp;
      for (const mat of firstPersonMats.values()) mat.emissiveIntensity = litByLamp ? 0.85 : 0.08;
    }
  }

  function updateLamp(light, beam, power) {
    if (!beam) {
      light.intensity = 0;
      lastLamp.active = false;
      return;
    }
    const ox = beam.origin.x, oy = beam.origin.y, oz = beam.origin.z;
    const rx = beam.ray.x, ry = beam.ray.y, rz = beam.ray.z;
    const focus = beam.mode === 'focus';
    const scale = beam.powerScale ?? 1;
    light.position.set(ox, oy, oz);
    light.target.position.set(ox + rx, oy + ry, oz + rz);
    light.angle = beam.angle;
    light.distance = beam.range;
    light.decay = beam.testDecay ?? 1.36;
    light.intensity = (focus ? 73 : 40) * power * scale;
    const moved = !lastLamp.active || lastLamp.mode !== beam.mode || shadowDirty
      || Math.abs(ox - lastLamp.ox) + Math.abs(oy - lastLamp.oy) + Math.abs(oz - lastLamp.oz) > 0.015
      || Math.abs(rx - lastLamp.rx) + Math.abs(ry - lastLamp.ry) + Math.abs(rz - lastLamp.rz) > 0.008;
    if (moved && (quality > 1 || tick % 2 === 0)) {
      light.shadow.needsUpdate = true;
      shadowDirty = false;
      lastLamp.ox = ox; lastLamp.oy = oy; lastLamp.oz = oz;
      lastLamp.rx = rx; lastLamp.ry = ry; lastLamp.rz = rz;
      lastLamp.active = true;
      lastLamp.mode = beam.mode;
    }
  }

  function updateSignals(run) {
    for (const light of flareLights) light.intensity = 0;
    const desired = new Set(run.signalFlares.map(f => f.id));
    for (const [id, s] of flareSprites) {
      if (!desired.has(id)) {
        s.group.removeFromParent();
        s.halo.material.dispose();
        s.ember.material.dispose();
        flareSprites.delete(id);
      }
    }
    for (const [idx, flare] of run.signalFlares.entries()) {
      let s = flareSprites.get(flare.id);
      if (!s) {
        const group = new THREE.Group();
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glow, color: 0xff6228, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false,
        }));
        const ember = new THREE.Sprite(new THREE.SpriteMaterial({
          map: burst, color: 0xffd29a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false,
        }));
        group.add(halo, ember);
        scene.add(group);
        s = { group, halo, ember };
        flareSprites.set(flare.id, s);
      }
      const age = Math.max(0, run.time - flare.born);
      const pulse = 0.88 + 0.12 * Math.sin(run.time * 21 + idx * 1.9);
      const power = signalFlarePower(age) * pulse;
      s.group.position.set(flare.x, flare.y + 0.05, flare.z);
      s.halo.scale.setScalar(0.85 + power * 0.75);
      s.halo.material.opacity = clamp(0.18 + power * 0.45, 0, 0.75);
      s.ember.scale.setScalar(0.24 + power * 0.16);
      s.ember.material.opacity = clamp(0.45 + power * 0.55, 0, 1);
      if (idx < flareLights.length) {
        flareLights[idx].position.set(flare.x, flare.y + 0.16, flare.z);
        flareLights[idx].intensity = 15 * power;
      }
    }
  }

  function updateFlash(flash, world, dt, settings, active) {
    const { muzzle, bounce, spark, shot } = flash;
    muzzle.intensity = 0;
    bounce.intensity = 0;
    spark.visible = false;
    if (!active || !shot) { flash.shot = null; return; }
    const tuning = flashTuning[shot.weapon] || flashTuning.pistol;
    if (shot.elapsed >= tuning.duration) { flash.shot = null; return; }
    const o = v3(shot.x, shot.y, shot.z), ray = v3(shot.ray.x, shot.ray.y, shot.ray.z);
    if (shot.fresh && !shot.blocked) {
      const range = shot.range || 20;
      const cover = world.raycast(o, ray, range);
      muzzle.distance = cover ? Math.max(0.25, cover.t + 0.25) : range;
      muzzle.position.copy(o);
      muzzle.target.position.copy(o).add(ray);
      if (muzzle.castShadow && tuning.power > 0) muzzle.shadow.needsUpdate = true;
      const bounceOffset = cover ? Math.min(0.6, cover.t * 0.45) : 0.45;
      bounce.position.copy(o).addScaledVector(ray, bounceOffset);
      bounce.distance = tuning.bounceRange;
    }
    const fade = Math.max(0, 1 - shot.elapsed / tuning.duration);
    const reduced = settings.reducedFlashes ? 0.32 : 1;
    muzzle.intensity = shot.blocked ? 0 : tuning.power * fade ** 1.35 * reduced;
    bounce.intensity = shot.blocked ? 0 : tuning.bouncePower * fade ** 1.45 * reduced;
    bounce.color.setHex(shot.weapon === 'dry' ? 0xff7b28 : 0xffb874);
    spark.position.copy(o).addScaledVector(ray, shot.blocked ? 0 : 0.095);
    spark.material.opacity = Math.max(0, 1 - shot.elapsed / Math.min(0.08, tuning.duration)) * 0.92 * reduced;
    spark.material.rotation = shot.elapsed * 11;
    spark.scale.set(0.38 * tuning.size, 0.27 * tuning.size, 1);
    spark.visible = spark.material.opacity > 0;
    shot.fresh = false;
    shot.elapsed += dt;
  }

  function updateAimDot(marker, hit, viewpoint) {
    marker.visible = Boolean(hit && viewpoint);
    if (!marker.visible) return;
    marker.position.set(hit.point.x, hit.point.y, hit.point.z);
    const away = v3(viewpoint.x, viewpoint.y, viewpoint.z).sub(marker.position);
    const scale = clamp(away.length() / 9, 0.65, 2.8);
    marker.position.addScaledVector(away.normalize(), 0.025 + 0.009 * scale);
    marker.scale.setScalar(scale);
    marker.material.color.setHex(laserColors[hit.zone] ?? 0xf35347);
  }

  function update(run, dt, settings, tracking,
      { active, inspecting, stereo, calibration, menu, beam, aimHit, aim, viewpoint, enemyAlpha }) {
    if (run !== currentRun) reset(run);
    const p = run.player;
    const frozen = run.status !== 'playing';
    syncArenaPillars(run.world.arena, run);
    arenaGroup.userData.dust.position.y=.09*Math.sin(run.time*.81);
    arenaGroup.userData.dust.rotation.y=run.time*.006;
    mood(run, settings, dt, beam);
    updateEnemies(run, dt, [aimHit?.e?.id], [aim].filter(Boolean), enemyAlpha, frozen);
    updateTools(run, dt, settings, tracking, active, inspecting, stereo, calibration, beam);
    updateSignals(run);
    updateLoot(run, beam, Math.max(flashState.bounce.intensity, flashState.muzzle.intensity * 0.05));
    updateAimDot(dot, aimHit, viewpoint);

    const attacker = inspecting ? run.death?.attacker : null;
    attackerMarker.visible = Boolean(attacker && viewpoint);
    if (attackerMarker.visible) {
      attackerMarker.position.set(attacker.x, attacker.y + 0.08, attacker.z);
      const width = clamp(attackerMarker.position.distanceTo(viewpoint) * 0.31, 0.12, 0.48);
      attackerMarker.scale.set(width, width / 4, 1);
    }

    for (let i = effects.length - 1; i >= 0; i--) {
      const effect = effects[i];
      effect.velocity.y -= 9.5 * dt;
      effect.mesh.position.addScaledVector(effect.velocity, dt);
      if ((effect.age -= dt) <= 0 || effect.mesh.position.y < 0) {
        effect.mesh.visible = false;
        impactPool.push(effect.mesh);
        effects.splice(i, 1);
      }
    }

    if (bloodDrops.length) {
      for (let i = bloodDrops.length - 1; i >= 0; i--) {
        const d = bloodDrops[i];
        d.age -= dt;
        if (d.age <= 0) {
          bloodDrops.splice(i, 1);
          continue;
        }
        if (!d.splat) {
          d.vy -= (d.ooze ? 3.8 : 9.8) * dt;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;
          if (d.y <= 0.014) {
            d.y = 0.014;
            d.vx = d.vy = d.vz = 0;
            d.splat = true;
            d.age = Math.min(d.age, 1.0);
          }
        }
      }
      for (let i = 0; i < bloodDrops.length; i++) {
        const d = bloodDrops[i];
        if (d.splat) {
          const fade = Math.min(1, d.age * 2.5);
          place(bloodMesh, i, d.x, d.y, d.z, d.sc * 2.1 * fade, d.sc * 0.14, d.sc * 2.1 * fade, i * 0.9);
        } else {
          place(bloodMesh, i, d.x, d.y, d.z, d.sc * (d.ooze ? 0.72 : 1), d.sc * (d.ooze ? 1.85 : 1), d.sc * (d.ooze ? 0.72 : 1), i);
        }
      }
      bloodMesh.count = bloodDrops.length;
      bloodMesh.visible = bloodDrops.length > 0;
      if (bloodDrops.length > 0) bloodMesh.instanceMatrix.needsUpdate = true;
    } else if (bloodMesh.visible) {
      bloodMesh.count = 0;
      bloodMesh.visible = false;
    }

    for (const m of mistPool) {
      if (!m.active) continue;
      m.age += dt;
      if (m.age >= m.life) {
        m.active = false;
        m.sprite.visible = false;
        continue;
      }
      const prog = m.age / m.life;
      const sz = m.base + m.growth * prog;
      m.sprite.scale.set(sz, sz, 1);
      m.sprite.material.opacity = (1 - prog) * 0.68;
    }
  }

  for (const name of enemyModels) {
    releaseEnemy(borrowEnemy(name.split('-')[0], name));
  }

  return {
    update,
    events,
    state: presentationState,
    setQuality(value) {
      quality = value;
      const size = value >= 3 ? 512 : value === 2 ? 384 : 256;
      if (lamp.shadow.mapSize.x !== size) {
        lamp.shadow.map?.dispose();
        lamp.shadow.map = null;
        lamp.shadow.mapSize.set(size, size);
        shadowDirty = true;
      }
    },

  };
}

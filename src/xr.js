import { createTorso, gripTarget, HANDS, isTool } from './body.js';
import * as THREE from 'three';
import { MAX_LENS_UPGRADES } from './simulation.js';
import { pointedSwitch } from './encounters.js';
import { formatTime } from './records.js';
import { WIDTH, HEIGHT, menuHit, menuLayout, paintMenu } from './xr-menu.js';

const forward = new THREE.Vector3(0, 0, -1);
const up = new THREE.Vector3(0, 1, 0);

function vec(p) { return new THREE.Vector3(p.x, p.y, p.z); }
function quat(q) { return new THREE.Quaternion(q.x, q.y, q.z, q.w); }
function poseOf(pose) { return { position: vec(pose.transform.position), quaternion: quat(pose.transform.orientation) }; }
const toolPose = source => source && { ...source.grip, pointer: source.aim?.quaternion };
const button = (gamepad, index) => Boolean(gamepad?.buttons?.[index]?.pressed);
const axis = (gamepad, index) => gamepad?.axes?.[gamepad.axes.length >= 4 ? index + 2 : index] || 0;

export function questButtons(right, left, leftHanded) {
  const weapon = leftHanded ? left : right;
  const light = leftHanded ? right : left;
  return {
    fire: button(weapon, 0), interact: button(weapon, 1),
    reload: button(right, 4), cycleWeapon: button(right, 5),
    toggleLight: button(light, 0),
    toggleBeam: button(left, 4),
    pause: button(left, 5),
    menuDifficulty: button(left, 4),

    toggleMap: button(right, 5),
  };
}

const panelWidth = 1.91;
const panelHeight = panelWidth * HEIGHT / WIDTH;

// The panel and both target rays live in local-floor coordinates under the
// same rig. A snap turn or a custom tool angle must never offset a click.
export function projectMenuRay(panel, pose) {
  const inverse = panel.quaternion.clone().invert();
  const hit = pose.position.clone().sub(panel.position).applyQuaternion(inverse);
  const ray = forward.clone().applyQuaternion(pose.quaternion).applyQuaternion(inverse);
  if (hit.z <= 0 || ray.z >= -.001) return null;
  const length = -hit.z / ray.z;
  hit.addScaledVector(ray, length);
  if (Math.abs(hit.x) > panelWidth / 2 || Math.abs(hit.y) > panelHeight / 2) return null;
  return { hit, length, x: WIDTH * (.5 + hit.x / panelWidth), y: HEIGHT * (.5 - hit.y / panelHeight) };
}

function menuPointer(rig, panel, hand, color) {
  const overlay = { color, transparent: true, fog: false, toneMapped: false, depthTest: false, depthWrite: false };
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.0024, .0016, 1, 8)
    .rotateX(-Math.PI / 2).translate(0, 0, -.5),
    new THREE.MeshBasicMaterial({ ...overlay, opacity: .81 }));
  const cursor = new THREE.Mesh(new THREE.CircleGeometry(.0115, 24), new THREE.MeshBasicMaterial(overlay));
  const rim = new THREE.Mesh(new THREE.RingGeometry(.0115, .015, 24),
    new THREE.MeshBasicMaterial({ ...overlay, color: 0x080d11 }));
  cursor.add(rim);
  beam.name = hand + ' menu ray';
  cursor.name = hand + ' cursor';
  beam.renderOrder = panel.renderOrder + 2;
  cursor.renderOrder = rim.renderOrder = panel.renderOrder + 3;
  beam.visible = cursor.visible = false;
  rig.add(beam);
  panel.add(cursor);
  return { hand, beam, cursor, down: true };
}

export function createXR(renderer, scene, rig) {
  let active = null, offsetYaw = 0, rawView = null, priorView = null, entryYaw = null;
  let menuKey = '', hoverKey = '', layout;
  let turnHeld = false, recoveredAt = 0, angleHeld = false;
  let edges = {}, sources = {}, baseHeight = 1.63, current = null;
  let changeListener;
  const torso = createTorso();
  let lastPoseAt = 0;
  function pulse(hand, strength = .23, ms = 34) {
    sources[hand]?.gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms)?.catch?.(() => {});
  }
  const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelWidth, panelHeight),
    new THREE.MeshBasicMaterial({ map, fog: false, transparent: true, depthTest: false, toneMapped: false, depthWrite: false }));
  panel.renderOrder = 1000;
  panel.visible = false;
  const aimMarker = new THREE.Mesh(new THREE.RingGeometry(.009, .014, 20),
    new THREE.MeshBasicMaterial({ color: 0xffcc54, transparent: true, fog: false, toneMapped: false, depthTest: false, depthWrite: false }));
  aimMarker.visible = false;
  aimMarker.renderOrder = panel.renderOrder + 1;
  panel.add(aimMarker);
  rig.add(panel);
  const pointers = [menuPointer(rig, panel, 'right', 0x78eaff), menuPointer(rig, panel, 'left', 0xffaa7a)];
  const promptCanvas = document.createElement('canvas'); promptCanvas.width = 640; promptCanvas.height = 96;
  const promptContext = promptCanvas.getContext('2d');
  const promptTexture = new THREE.CanvasTexture(promptCanvas); promptTexture.colorSpace = THREE.SRGBColorSpace;
  const prompt = new THREE.Mesh(new THREE.PlaneGeometry(.82, .123),
    new THREE.MeshBasicMaterial({ map: promptTexture, transparent: true, toneMapped: false, depthWrite: false }));
  scene.add(prompt);
  prompt.visible = false;
  const cover = new Image();
  cover.src = new URL('./assets/art/intake.webp', import.meta.url).href;
  let promptText = '';

  // The display follows the support hand. Let the player lower it out of sight.
  const readout = document.createElement('canvas');
  readout.width = 384;
  readout.height = 144;
  const dial = readout.getContext('2d');
  const dialTexture = new THREE.CanvasTexture(readout);
  dialTexture.colorSpace = THREE.SRGBColorSpace;
  dialTexture.generateMipmaps = false;
  dialTexture.minFilter = THREE.LinearFilter;
  const watch = new THREE.Mesh(new THREE.PlaneGeometry(.166, .06225),
    new THREE.MeshBasicMaterial({ map: dialTexture, fog: false, toneMapped: false }));
  watch.visible = false;
  scene.add(watch);
  let lastReading = '';
  function drawWatch(run, hand, view) {
    watch.visible = !!(hand && view && hand.position.y < view.position.y - .1 &&
      hand.position.distanceToSquared(view.position) > .09);
    if (!watch.visible) return;
    watch.position.copy(hand.position);
    watch.position.y += .093;
    watch.lookAt(view.position);
    const p = run.player;
    const time = formatTime(run.time);
    const nextWave = !run.pacing.quiet && run.wave.intermission > 0;
    const wait = Math.ceil(nextWave ? run.wave.intermission : run.arenaShift.nextAt - run.time);
    const counter = (nextWave ? 'NEXT ' : 'SHIFT ') + wait + 's';
    const dual = p.body && HANDS.every(h => isTool(p.body[h]));
    const rounds = p.reload ? 'RELOADING' : dual ? 'L' + p.magazines[p.body.left] + ' R' + p.magazines[p.body.right]
      : p.body && !HANDS.some(h => isTool(p.body[h])) ? 'FREE' : p.ammo + ' / ' + p.equippedReserve;
    const key = [time, run.wave.number, counter, rounds, p.armor, p.upgrades.light].join('|');
    if (lastReading === key) return;
    lastReading = key;
    dial.fillStyle = '#0a0d0f';
    dial.fillRect(0, 0, 384, 144);
    dial.fillStyle = wait <= 3 ? '#ff5437' : '#93d4cd';
    dial.fillRect(0, 0, 6, 144);
    dial.font = 'bold 31px monospace';
    dial.fillText(counter, 195, 116, 180);
    dial.fillStyle = '#eedcc9';
    dial.font = 'bold 49px monospace';
    dial.fillText(time, 18, 60, 161);
    dial.font = 'bold 33px monospace';
    dial.fillText('WAVE ' + run.wave.number, 195, 56, 169);
    dial.font = 'bold 30px monospace';
    dial.fillText(rounds, 18, 115, 159);
    dial.fillStyle = p.armor ? '#96e3ff' : '#483d3a';
    dial.fillRect(352, 28, 13, 32);
    // Three blue segments below the countdown show collected optics.
    if (p.upgrades.light > MAX_LENS_UPGRADES) {
      dial.fillStyle = '#ffc36b';
      dial.font = 'bold 18px monospace';
      dial.fillText('TEST ' + (p.upgrades.light + 1), 195, 138);
    } else {
      for (let i=0; i<MAX_LENS_UPGRADES; i++) {
        dial.fillStyle = i<p.upgrades.light ? '#a8d5ff' : '#2c373e';
        dial.fillRect(195+i*57,128,51,7);
      }
    }
    dialTexture.needsUpdate = true;
  }

  async function supported() {
    return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
  }

  async function enter(onVisibility) {
    const session = await navigator.xr.requestSession('immersive-vr', {
      requiredFeatures: ['local-floor'], optionalFeatures: ['bounded-floor'],
    });
    active = session;
    changeListener = () => onVisibility(session.visibilityState);
    session.addEventListener('visibilitychange', changeListener);
    try {
      await renderer.xr.setSession(session);
    } catch (error) {
      if (active === session) {
        session.removeEventListener('visibilitychange', changeListener);
        active = null;
      }
      await session.end().catch(() => {});
      throw error;
    }
    if (session.supportedFrameRates && Array.from(session.supportedFrameRates).includes(72))
      session.updateTargetFrameRate?.(72).catch(() => {});
  }

  function reset(facing = null) {
    torso.reset();
    entryYaw = facing;
    offsetYaw = 0;
    turnHeld = false;
    current = rawView = priorView = null;
    hidePanel();
    for (const pointer of pointers) {
      pointer.down = pointer.consumed = pointer.squeezing = true;
      pointer.item = pointer.target = null;
    }
    edges = {}; sources = {};
    angleHeld = false;
    panel.visible = prompt.visible = watch.visible = false;
    recoveredAt = performance.now();
  }

  function finish() {
    active?.removeEventListener('visibilitychange', changeListener);
    active = null;
    reset();
  }

  function controller(frame, reference, source) {
    if (!source) return null;
    const grip = source.gripSpace && frame.getPose(source.gripSpace, reference);
    if (!grip || grip.emulatedPosition) return null;
    const aim = source.targetRaySpace && frame.getPose(source.targetRaySpace, reference);
    return { grip: poseOf(grip), aim: aim && poseOf(aim), gamepad: source.gamepad };
  }

  function sample(frame, p, settings, phase, run) {
    if (!frame || !active) return null;
    const reference = renderer.xr.getReferenceSpace();
    const view = reference && frame.getViewerPose(reference);
    if (!view) {
      current = priorView = null;
      sources = {};
      for (const pointer of pointers) {
        pointer.down = pointer.consumed = pointer.squeezing = true;
        pointer.item = pointer.target = null;
      }
      hidePanel();
      return null;
    }
    rawView = poseOf(view);
    const now = performance.now();
    const sockets = torso.update(rawView, Math.min(.1, (now - lastPoseAt) / 1000));
    lastPoseAt = now;
    // local-floor already measures eye height. Keep natural standing, leaning and ducking.
    baseHeight = rawView.position.y;
    if (entryYaw !== null) {
      const facing = forward.clone().applyQuaternion(rawView.quaternion);
      offsetYaw = entryYaw - Math.atan2(facing.x, -facing.z);
      entryYaw = null;
    }
    const previousSources = sources;
    sources = {};
    const supportHand = settings.leftHanded ? 'right' : 'left';
    let supportGrip = null;
    for (const s of active.inputSources) {
      if (s.handedness === 'right' || s.handedness === 'left')
        sources[s.handedness] = controller(frame, reference, s);
      if (s.handedness === supportHand) supportGrip = s.gamepad?.buttons?.[1]?.pressed ?? null;
    }
    // A physical trigger belongs to the hand that pointed. Switching tool
    // hands while a trigger is down cannot generate a second selection.
    for (const pointer of pointers) {
      const source = sources[pointer.hand];
      const down = button(source?.gamepad, 0);
      pointer.click = !!source && !pointer.down && down;
      pointer.down = !source || down;
      if (!source) pointer.consumed = true;
      else if (!down) pointer.consumed = false;
      else if (phase !== 'playing') pointer.consumed = true;
    }
    const right = sources.right?.gamepad, left = sources.left?.gamepad;
    const gunSource = sources[settings.leftHanded ? 'left' : 'right'];
    const handed = gunSource?.gamepad;
    const gp = questButtons(right, left, settings.leftHanded);
    const panelRays = [];
    let panelClick;
    if (phase === 'playing' && run) {
      // Use the same physical target rays as the menu, independent of
      // handedness or calibration. Keep the held trigger until release.
      const turn = new THREE.Quaternion().setFromAxisAngle(up, -offsetYaw);
      for (const pointer of pointers) {
        const source = sources[pointer.hand];
        const pose = source?.aim || source?.grip;
        if (!pose) continue;
        const origin = pose.position.clone().sub(rawView.position).applyQuaternion(turn);
        origin.x += p.x;
        origin.y += baseHeight;
        origin.z += p.z;
        const aim = { origin, ray: forward.clone().applyQuaternion(pose.quaternion).applyQuaternion(turn) };
        panelRays.push(aim);
        if (!pointer.click || pointer.consumed) continue;
        const hit = pointedSwitch(run, aim);
        if (hit) {
          pointer.consumed = true;
          panelClick ??= hit;
          source.gamepad?.hapticActuators?.[0]?.pulse?.(.3, 42)?.catch?.(() => {});
        }
      }
    }
    if (phase === 'playing') {
      if (pointers[settings.leftHanded ? 1 : 0].consumed) gp.fire = false;
      if (pointers[settings.leftHanded ? 0 : 1].consumed) gp.toggleLight = false;
    }
    // Press edges belong to a physical hand and its current item. A
    // controller returning already squeezed must be released first.
    const hands = {};
    const poses = { left: toolPose(sources.left), right: toolPose(sources.right) };
    for (const pointer of pointers) {
      const h = pointer.hand, source = sources[h];
      const squeezing = button(source?.gamepad, 1);
      const enabled = !!source && phase === 'playing' && !!p.body;
      const grip = enabled && squeezing && !pointer.squeezing;
      pointer.squeezing = !source || squeezing;
      const target = enabled ? gripTarget(p, h, poses, sockets, rawView.position, pointer.target) : null;
      if (target && target !== pointer.target) pulse(h, .14, 20);
      pointer.target = target;
      if (pointer.click) pointer.item = p.body?.[h];
      if (enabled && pointer.down && pointer.item !== p.body[h]) pointer.consumed = true;
      hands[h] = { grip, target, squeezing: enabled && squeezing,
        click: enabled && !pointer.consumed && pointer.click,
        down: enabled && !pointer.consumed && pointer.down, item: pointer.item };
    }
    const pressed = {};
    for (const key of Object.keys(gp)) pressed[key] = gp[key] && !edges[key];
    // Returning with a face button held must not move the lamp, reload
    // or resume a run. The first pose provides a new button baseline.
    if (!previousSources.right) pressed.reload = pressed.cycleWeapon = pressed.toggleMap = false;
    if (!previousSources.left) pressed.pause = pressed.toggleBeam = pressed.menuDifficulty = false;
    edges = gp;
    const rx = axis(right, 0);
    if ((phase === 'playing' || phase === 'inspect') && Math.abs(rx) > .68 && !turnHeld)
      offsetYaw += Math.sign(rx) * Math.PI / 6;
    turnHeld = Math.abs(rx) > .42;
    const turn = new THREE.Quaternion().setFromAxisAngle(up, -offsetYaw);
    const delta = phase === 'playing' && priorView ? rawView.position.clone().sub(priorView).applyQuaternion(turn) : new THREE.Vector3();
    priorView = rawView.position.clone();
    const yaw = Math.atan2(heading().x, -heading().z);
    const lx = axis(left, 0), ly = axis(left, 1);
    const validMovement = Math.hypot(lx, ly) > .16;
    const moveX = validMovement ? Math.cos(yaw) * lx - Math.sin(yaw) * ly : 0;
    const moveZ = validMovement ? Math.sin(yaw) * lx + Math.cos(yaw) * ly : 0;
    const walk = Math.hypot(lx, ly) < .55;
    const tracked = !!sources.left && !!sources.right;
    const weaponTracked = p.body ? HANDS.every(h => !isTool(p.body[h]) || !!sources[h]) && !!(right || left) : Boolean(gunSource);
    if (weaponTracked) recoveredAt = performance.now();
    const ax = axis(handed, 0), ay = axis(handed, 1);
    const angleReady = Math.max(Math.abs(ax), Math.abs(ay)) > .68 && !angleHeld;
    angleHeld = Math.max(Math.abs(ax), Math.abs(ay)) > .42;
    current = { ...pressed, hands, sockets, poses, panelRays, panelClick, fireHeld: gp.fire, yaw, eyeHeight: baseHeight, roomX: delta.x, roomZ: delta.z,
      moveX, moveZ, walk, tracked, weaponTracked, supportGrip,
      origin: rawView.position, lx, ly, rx, ry: axis(right, 1),
      tools: { weapon: toolPose(gunSource), lamp: toolPose(sources[supportHand]) },
      angleYaw: angleReady && Math.abs(ax) >= Math.abs(ay) ? -Math.sign(ax) : 0,
      anglePitch: angleReady && Math.abs(ay) > Math.abs(ax) ? -Math.sign(ay) : 0,
      missingFor: (performance.now() - recoveredAt) / 1000 };
    return current;
  }

  function heading() {
    const turn = new THREE.Quaternion().setFromAxisAngle(up, -offsetYaw);
    return rawView ? forward.clone().applyQuaternion(rawView.quaternion).applyQuaternion(turn) : forward.clone();
  }

  function orientation() {
    if (!rawView) return null;
    const facing = heading();
    return {
      yaw: Math.atan2(facing.x, -facing.z),
      pitch: Math.atan2(facing.y, Math.hypot(facing.x, facing.z)),
    };
  }

  function sync(p) {
    if (!rawView) return { tracking: {}, view: null };
    rig.rotation.set(0, -offsetYaw, 0);
    const rotated = rawView.position.clone().applyQuaternion(rig.quaternion);
    rig.position.set(p.x - rotated.x, p.y + baseHeight - rotated.y, p.z - rotated.z);
    rig.updateMatrixWorld(true);
    const asWorld = local => local && ({
      position: rig.localToWorld(local.position.clone()),
      quaternion: rig.quaternion.clone().multiply(local.quaternion),
    });
    const worldTool = local => {
      const pose = asWorld(local);
      if (pose && local.pointer) pose.pointer = rig.quaternion.clone().multiply(local.pointer);
      return pose;
    };
    const weapon = worldTool(current?.tools.weapon);
    const lamp = worldTool(current?.tools.lamp);
    const hands = { left: worldTool(toolPose(sources.left)), right: worldTool(toolPose(sources.right)) };
    const sockets = {};
    if (current?.sockets) for (const [key, local] of Object.entries(current.sockets)) sockets[key] = asWorld(local);
    return { tracking: { weapon, lamp, hands, sockets }, view: asWorld(rawView) };
  }

  function hidePanel() {
    panel.visible = aimMarker.visible = false;
    for (const { beam, cursor } of pointers) beam.visible = cursor.visible = false;
    menuKey = '';
  }

  function menu(page, state) {
    if (!rawView) return;
    const first = !panel.visible;
    if (first) {
      const facing = forward.clone().applyQuaternion(rawView.quaternion).setY(0);
      if (facing.lengthSq() < .001) facing.copy(forward);
      panel.position.copy(rawView.position).addScaledVector(facing.normalize(), 1.76);
      panel.position.y -= .12;
      panel.rotation.y = Math.atan2(-facing.x, -facing.z);
      panel.visible = true;
    }
    const key = [page, state.revision, state.tracked, state.weaponTracked, cover.naturalWidth].join('/');
    const changed = key !== menuKey;
    if (changed) layout = menuLayout(page, state);
    const hovered = [];
    let action;
    for (const pointer of pointers) {
      const { hand, beam, cursor } = pointer;
      const source = sources[hand];
      const pose = source?.aim || source?.grip;
      beam.visible = !!pose;
      cursor.visible = false;
      if (!pose) continue;
      const point = projectMenuRay(panel, pose);
      beam.position.copy(pose.position);
      beam.quaternion.copy(pose.quaternion);
      beam.scale.z = point ? point.length : 1.95;
      if (!point) continue;
      const id = menuHit(layout, point.x, point.y);
      cursor.visible = true;
      cursor.position.set(point.hit.x, point.hit.y, .004);
      cursor.scale.setScalar(id ? 1.35 : 1);
      if (!id) continue;
      hovered.push(id.startsWith('volumeAt:') ? 'volumeAt' : id);
      if (!first && pointer.click && !action) {
        action = id;
        source.gamepad?.hapticActuators?.[0]?.pulse?.(.25, 26)?.catch?.(() => {});
      }
    }
    // The cursor is a separate mesh. Upload the canvas only on a change.
    const hover = hovered.join('/');
    if (changed || hoverKey !== hover) {
      paintMenu(ctx, layout, state, cover, hovered);
      map.needsUpdate = true;
      menuKey = key;
      hoverKey = hover;
    }
    return action;
  }

  function drawPrompt(text, view) {
    if (!text || !view) { prompt.visible = false; return; }
    if (text !== promptText) {
      promptText = text;
      promptContext.clearRect(0, 0, 640, 96);
      promptContext.fillStyle = '#121212e8'; promptContext.fillRect(0,0,640,96);
      promptContext.font = 'bold 25px monospace'; promptContext.fillStyle = '#e7e8cf';
      promptContext.textAlign = 'center'; promptContext.fillText(text, 320, 59, 602);
      promptTexture.needsUpdate = true;
    }
    const face = heading().setY(0).normalize();
    prompt.position.copy(view.position).addScaledVector(face, 1.2);
    prompt.position.y -= .37;
    prompt.rotation.y = Math.atan2(-face.x, -face.z);
    prompt.visible = true;
  }

  function drawAimPreview(aim) {
    aimMarker.visible = false;
    if (!aim || !panel.visible) return;
    const local = panel.worldToLocal(aim.origin.clone());
    const ray = aim.ray.clone().applyQuaternion(panel.getWorldQuaternion(new THREE.Quaternion()).invert());
    if (ray.z >= -.01 || local.z <= 0) return;
    local.addScaledVector(ray, -local.z / ray.z);
    if (Math.abs(local.x) > panelWidth / 2 || Math.abs(local.y) > panelHeight / 2) return;
    aimMarker.position.set(local.x, local.y, .002);
    aimMarker.visible = true;
  }

  function haptic(kind, settings, braced = false, offhand = false) {
    const leftHand = settings.leftHanded !== offhand;
    const s = sources[leftHand ? 'left' : 'right'];
    const strengths = {
      shotgun: [.79, 52], smg: [.37, 22], armor: [.89, 125],
      carbine: [.64, 40], pistol: [.51, 32], flaregun: [.54, 40], dry: [.18, 16],
      wallBump: [.22, 18], hazardStep: [.30, 24], dotHit: [.42, 26], earthShift: [.38, 220],
    };
    const spec = strengths[kind];
    if (!spec) return;
    const [strength, duration] = spec;
    const pulse = (source, force) => source?.gamepad?.hapticActuators?.[0]?.pulse?.(force, duration)?.catch?.(() => {});
    pulse(s, strength);
    if (braced) pulse(sources[leftHand ? 'right' : 'left'], strength * .43);
  }

  return { supported, enter, reset, finish, sample, sync, pulse, orientation, drawWatch, menu, hidePanel, drawPrompt, drawAimPreview, haptic,
    get active() { return active; },
  };
}

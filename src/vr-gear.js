import * as THREE from 'three';
import { HANDS, canLoad, inHand, isTool, otherHand, handleSlot, toggleHead } from './body.js';
import { createGunHandling, heldPose, mountedAim, reloadMount, shotgunPumpTravel } from './held-tools.js';

const forward = new THREE.Vector3(0, 0, -1);
const shift = (pose, offset) => ({
  position: offset.applyQuaternion(pose.quaternion).add(pose.position),
  quaternion: pose.quaternion,
});

export function createHands(xr, layouts, settings) {
  const motion = { left: createGunHandling(), right: createGunHandling() };
  const tuning = { left: { ...settings, leftHanded: true }, right: { ...settings, leftHanded: false } };
  let shotAt = -Infinity;

  function reset(p) {
    for (const hand of HANDS) motion[hand].reset(isTool(p.body?.[hand]) ? p.body[hand] : 'pistol', true);
    shotAt = -Infinity;
  }

  function input(p, sample, queued, dt) {
    const b = p.body;
    if (!sample || !b) return;
    const preferred = settings.leftHanded ? 'right' : 'left';
    if (sample.cycleWeapon) {
      const moved = toggleHead(p, preferred);
      xr.pulse('right', moved ? .32 : .1, moved ? 40 : 95);
    }
    for (const h of HANDS) {
      const key = sample.hands[h];
      if (!sample.poses[h]) {
        delete queued[h];
        if (queued.pickupHand === h) delete queued.pickupHand;
      }
      if (!key.grip || sample.cycleWeapon) continue;
      if (key.target) {
        if (handleSlot(p, h, key.target)) xr.pulse(h, .35);
      } else if (!b[h]) queued.pickupHand = h;
    }
    for (const h of HANDS) {
      const key = sample.hands[h], item = b[h], opposite = otherHand(h);
      if (key.click && key.item === item) {
        if (item === 'lamp') queued.toggleLight = true;
        else if (isTool(item)) queued[h] = item;
      }
      if (!isTool(item)) { motion[h].reset('pistol'); continue; }
      const tracking = { weapon: heldPose(sample.poses[h], true), lamp: heldPose(sample.poses[opposite], true) };
      Object.assign(tuning[h], settings, { leftHanded: h === 'left' });
      const spare = sample.hands[opposite];
      motion[h].updateBrace(item, tracking, layouts[item], tuning[h], !b[opposite] && !p.reload,
        !tracking.lamp ? null : spare.squeezing && !spare.target, dt);
    }
    if (sample.reload) {
      if (canLoad(p) && sample.tracked && !braced()) queued.reload = true;
      else xr.pulse('right', .18, 110);
    }
    if (sample.toggleBeam) queued.toggleBeam = true;
  }

  function resolve(p, view, lead, reference, time) {
    const b = p.body, t = view.tracking;
    const hands = {}, aims = {}, tools = {}, kicks = {};
    for (const h of HANDS) hands[h] = heldPose(t.hands[h], true);
    for (const h of HANDS) {
      const item = b[h], other = otherHand(h);
      if (!isTool(item) || !hands[h]) continue;
      const pump = item === 'shotgun' ? shotgunPumpTravel(time + lead - shotAt, p.reload) : 0;
      const solved = motion[h].resolve({ weapon: hands[h], lamp: b[other] ? null : hands[other] },
        layouts[item], view.view, tuning[h], true, false, lead, reference, pump);
      if (!b[other] && solved.support) hands[other] = solved.support;
      const reload = reloadMount(p.reload?.weapon === item ? p.reload : null, h === 'left');
      const pose = shift(solved.weapon, new THREE.Vector3(0, reload.y, 0));
      pose.quaternion = pose.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(
        new THREE.Euler(reload.pitch, 0, reload.roll)));
      hands[h] = tools[item] = pose;
      kicks[item] = { kick: solved.gunKick, pump, reload };
      aims[h] = { ...mountedAim(pose, layouts[item], view.view), item };
    }
    const lampHand = inHand(b, 'lamp');
    let light, scale = 1;
    if (lampHand) light = hands[lampHand];
    else if (b.mount === 'head' && view.view) {
      const ray = forward.clone().applyQuaternion(view.view.quaternion);
      view.beam = { origin: view.view.position.clone().addScaledVector(ray, .15), ray };
    } else if (isTool(b.mount)) {
      const pose = tools[b.mount] || (!inHand(b, b.mount) && t.sockets[b.mount]);
      if (pose) {
        scale = .48;
        light = shift(pose, layouts[b.mount].muzzle.clone().add(new THREE.Vector3(.047, -.016, .12)));
      }
    }
    if (light && (lampHand || tools[b.mount])) {
      view.beam = mountedAim(light, { muzzle: layouts.flashlight.muzzle.clone().multiplyScalar(scale) }, view.view);
    }
    view.aim = aims[inHand(b, p.weapon)];
    view.tracking = { body: b, hands, tools, sockets: t.sockets, light, scale, kicks, aims };
    return view;
  }

  function actions(sample, queued, tracking) {
    const actions = {};
    for (const h of HANDS) {
      const key = sample?.hands[h];
      actions[h] = { aim: tracking.aims?.[h], item: queued[h] || key?.item, click: !!queued[h], down: key?.down };
    }
    return { actions, bothTracked: !!sample?.tracked, braced: braced() };
  }
  function shot(e, time) {
    motion[e.hand].kick(e.hand === 'left');
    if (e.weapon === 'shotgun') shotAt = time;
    xr.haptic(e.weapon, settings, motion[e.hand].braced, (e.hand === 'left') !== settings.leftHanded);
  }
  const braced = () => HANDS.some(h => motion[h].braced);
  const advance = dt => HANDS.forEach(h => motion[h].advance(dt));
  return { reset, input, resolve, actions, shot, advance };
}

// Render held items, mounted light and stored gear with the same poses
// used for interactions. Keep the desktop arms independent of this rig.
export function createBodyArt(scene, tool, props) {
  const root = new THREE.Group();
  root.name = 'Standing inventory';
  scene.add(root);
  const anchor = name => { const group = new THREE.Group(); group.name = name; root.add(group); return group; };
  const gloves = {}, items = {}, models = {}, stored = {};
  for (const h of HANDS) {
    gloves[h] = anchor(h);
    tool('glove', gloves[h]).scale.x = h === 'left' ? -1 : 1;
  }
  const lamp = anchor('lamp');
  tool('flashlight', lamp);
  for (const id of Object.keys(props.stowed)) {
    items[id] = anchor('held-' + id);
    models[id] = tool(id, items[id]);
    stored[id] = anchor('slot-' + id);
    stored[id].add(props.stowed[id]);
  }
  function place(node, pose) {
    node.visible = !!pose;
    if (!pose) return;
    node.position.copy(pose.position);
    node.quaternion.copy(pose.quaternion);
  }
  return (p, t, show) => {
    root.visible = !!t.body && show;
    if (!root.visible) return;
    for (const h of HANDS) place(gloves[h], t.hands[h]);
    place(lamp, t.light);
    lamp.scale.setScalar(t.scale);
    for (const [id, model] of Object.entries(models)) {
      place(stored[id], Object.hasOwn(p.magazines, id) && !inHand(t.body, id) && t.sockets[id]);
      place(items[id], t.tools[id]);
      if (!t.tools[id]) continue;
      const { kick, pump, reload } = t.kicks[id];
      const slide = model.getObjectByName('Slide'), mag = model.getObjectByName('Magazine');
      const fore = model.getObjectByName('Pump'), breech = model.getObjectByName('Breech');
      if (slide) slide.position.z = (kick || 0) * 1.35;
      if (mag) {
        mag.position.y = -.12 * reload.dip;
        mag.visible = id !== 'shotgun' || reload.dip > .13;
      }
      if (fore) fore.position.z = pump;
      if (breech) breech.rotation.x = -1.03 * reload.dip;
    }
  };
}

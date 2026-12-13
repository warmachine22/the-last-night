// Quest inventory. Only hands store a reference to a held item. Owned items
// missing from both hands are in their assigned sockets.
import { Vector3, Quaternion, Euler } from 'three';

export const HANDS = ['left', 'right'];
export const otherHand = hand => hand === 'right' ? 'left' : 'right';
export const slots = { pistol: 'Right hip', flaregun: 'Left hip', smg: 'Chest', shotgun: 'Left shoulder', carbine: 'Right shoulder' };
export const inHand = (body, item) => HANDS.find(h => body[h] === item);
export const isTool = item => Object.hasOwn(slots, item);
export const freeHand = body => HANDS.find(h => !body[h]);

export function enterBody(p, leftHanded) {
  const main = leftHanded ? 'left' : 'right';
  p.body = { [main]: p.weapon, [otherHand(main)]: p.reload ? null : 'lamp',
    mount: p.reload ? 'head' : 'hand', cooldowns: { [p.weapon]: p.cooldown } };
}

export function leaveBody(p) {
  if (!p.body) return;
  p.cooldown = p.body.cooldowns[p.weapon] || 0;
  p.body = null;
}

export function canLoad(p) {
  return !p.body || Boolean(inHand(p.body, p.weapon) && freeHand(p.body));
}

// A toggle is a single transaction, even if both controllers squeeze on
// the same frame. Never silently discard gear or move the other hand's item.
export function handleSlot(p, hand, slot) {
  const b = p.body;
  if (!b || !HANDS.includes(hand) || !slot) return false;
  const held = b[hand];
  if (slot === 'head' || slot === 'clip') {
    const mount = slot === 'head' ? 'head' : b[otherHand(hand)];
    if (slot === 'clip' && !isTool(mount)) return false;
    if (held === 'lamp') {
      b.mount = mount;
      b[hand] = null;
    } else if (!held && b.mount === mount) {
      b[hand] = 'lamp';
      b.mount = 'hand';
    } else return false;
  } else if (!isTool(slot) || !Object.hasOwn(p.magazines, slot)) return false;
  else if (held === slot) b[hand] = null;
  else if (!held && !inHand(b, slot)) {
    b[hand] = slot;
    p.weapon = slot;
  } else return false;
  const equipped = HANDS.map(h => b[h]).filter(isTool);
  if (equipped.length && !equipped.includes(p.weapon)) p.weapon = equipped[0];
  if (!canLoad(p) || (p.reload && p.reload.weapon !== p.weapon)) p.reload = null;
  return true;
}

export function toggleHead(p, preferred) {
  const b = p.body;
  if (b.mount === 'head') return handleSlot(p, !b[preferred] ? preferred : freeHand(b), 'head');
  if (b.mount === 'hand') return handleSlot(p, inHand(b, 'lamp'), 'head');
  // A clipped light stays with the stowed item until it is drawn again.
  if (!inHand(b, b.mount)) return false;
  b.mount = 'head';
  return true;
}

// Work in local-floor space. Ignore pitch and roll, and keep the torso
// steady while looking down. A snap turn transforms the whole rig together.
export function createTorso() {
  let yaw, height;
  const up = new Vector3(0, 1, 0);
  return {
    reset() { yaw = height = undefined; },
    update(view, dt) {
      const dir = new Vector3(0, 0, -1).applyQuaternion(view.quaternion);
      const facing = Math.atan2(-dir.x, -dir.z);
      yaw ??= facing;
      const change = Math.atan2(Math.sin(facing - yaw), Math.cos(facing - yaw));
      if (Math.abs(dir.y) < .74 && Math.abs(change) > .15)
        yaw += change * (1 - Math.exp(-dt * 9));
      const turn = new Quaternion().setFromAxisAngle(up, yaw);
      const measured = Math.min(2.05, Math.max(1.3, view.position.y));
      height ??= measured;
      if (Math.abs(dir.y) < .4) height += (measured - height) * (1 - Math.exp(-dt * 2));
      const scale = height / 1.65;
      const pitch = Math.max(0, -dir.y * .045);
      const point = (x, y, z) => new Vector3(x * scale, y * scale, z * scale + pitch)
        .applyQuaternion(turn).add(view.position);
      // The back models sit behind the torso. Reach for the shoulder in
      // front of it so that the headset can still see the controller.
      const socket = (x, y, z, angle, roll, radius, reach, swivel = 0) => ({
        position: point(x, y, z), reach,
        quaternion: turn.clone().multiply(new Quaternion().setFromEuler(new Euler(angle, swivel, roll, 'ZXY'))),
        radius: radius * Math.max(.9, scale),
      });
      return {
        pistol: socket(.225, -.69, -.165, -1.42, .1, .225),
        flaregun: socket(-.225, -.69, -.165, -1.42, -.1, .225),
        smg: socket(-.045, -.45, -.035, 0, .15, .17, point(0, -.37, -.19), -Math.PI / 2),
        shotgun: socket(-.24, -.13, .185, -1.67, .14, .24, point(-.24, -.13, .035)),
        carbine: socket(.24, -.13, .185, -1.67, -.14, .24, point(.24, -.13, .035)),
      };
    },
  };
}

export function gripTarget(p, hand, poses, sockets, head, previous) {
  const b = p.body, here = poses[hand]?.position;
  if (!b || !here) return null;
  const held = b[hand], opposite = b[otherHand(hand)], there = poses[otherHand(hand)]?.position;
  // Allow a little extra room on exit to prevent buzz at zone boundaries.
  const extra = key => previous === key ? .035 : 0;
  if (there && isTool(opposite) && (held === 'lamp' || (!held && b.mount === opposite))
      && here.distanceTo(there) < .235 + extra('clip')) return 'clip';
  if ((held === 'lamp' || (!held && b.mount === 'head')) &&
      here.y >= head.y - .085 && here.distanceTo(head) < .285 + extra('head')) return 'head';
  if (held === 'lamp') return null;
  let best = null, score = Infinity;
  for (const [id, at] of Object.entries(sockets)) {
    if (held ? held !== id : !Object.hasOwn(p.magazines, id) || inHand(b, id)) continue;
    const gap = Math.min(here.distanceTo(at.position), at.reach ? here.distanceTo(at.reach) : Infinity);
    if (gap <= at.radius + extra(id) && gap < score) { best = id; score = gap; }
  }
  return best;
}

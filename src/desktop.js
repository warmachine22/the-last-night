// Screen-only camera controls. WebXR supplies its own projection and pointing poses.
import { Vector3 } from 'three';

export const SCREEN_HEIGHT = 1.63;

export function mouseLook(settings, focus) {
  const speed = .00215 * settings.sensitivity * (1 - .32 * focus);
  return { x: speed, y: settings.invertY ? -speed : speed };
}

export function screenAim(view, effectOrigin) {
  return {
    origin: view.position,
    ray: new Vector3(0, 0, -1).applyQuaternion(view.quaternion),
    effectOrigin,
  };
}

export function slotForKey(code) {
  const key = /^(?:Digit|Numpad)([1-5])$/.exec(code);
  return key ? Number(key[1]) : null;
}

export function drawSlots(container, player) {
  const names = { pistol: 'Pistol', flaregun: 'Flares', shotgun: 'Shotgun', smg: 'SMG', carbine: 'Carbine' };
  const slots = Object.keys(player.magazines);
  const key = [player.weapon, ...slots].join('|');
  if (container.dataset.loadout === key) return;
  container.dataset.loadout = key;
  container.replaceChildren(...slots.map((kind, i) => {
    const item = document.createElement('span');
    const number = document.createElement('kbd');
    number.textContent = i + 1;
    item.append(number, names[kind]);
    if (kind === player.weapon) item.className = 'selected';
    return item;
  }));
}

import { Vector3 } from 'three';
import { clamp } from './world.js';

// Starting power stays fixed for a run. Beam shape and battery capacity
// are independent of each other and never change that choice.
export const DEFAULT_POWER = 2;
export const POWER_LEVELS = [
  // [wide reach, focused reach, peak wide intensity]
  [5.8, 7.8, 39], // Same wide beam as v4.2
  [6.8, 9.2, 53],
  [7.8, 10.6, 69],
  [9, 12.3, 90],
  [11.5, 15.5, 135],
  [15, 20, 205],
].map(([wide, focus, intensity], i) => ({
  level: i + 1,
  testing: i >= 4,
  wide: { range: wide, angle: .54, intensity },
  focus: { range: focus, angle: .29, intensity: intensity * 1.75 },
}));

export function powerProfile(level) {
  return POWER_LEVELS.find(p => p.level === level) ?? POWER_LEVELS[DEFAULT_POWER - 1];
}

export const CELL_LIMIT = 2;
export const LOW_CHARGE = .2;
export const runtime = player => 26 + 3 * player.upgrades.battery;

export function stepBattery(player, input, dt) {
  if (input.lampUnavailable) return;
  const seconds = runtime(player);
  if (input.shake) player.battery = Math.min(1, player.battery + 2.6 / seconds);
  player.battery -= dt / seconds;
  if (player.battery < 1e-7) player.battery = 0;
}

// Only the final fifth of a charge sags. Vary the timing and depth of
// short dropouts without consuming any gameplay randomness.
export function lampPower(charge, time, reduced = false) {
  if (charge <= 0) return 0;
  if (charge >= LOW_CHARGE) return 1;
  const weak = 1 - charge / LOW_CHARGE;
  const base = (1 - .45 * weak) * clamp(charge / .025, 0, 1);
  if (reduced) return base;
  const phase = time * 1.32 + .15 * Math.sin(time * 2.83);
  const depth = .57 + .41 * Math.sin(Math.floor(phase) * 42.81);
  const sag = Math.max(0, 1 - Math.abs(phase % 1 - .45) * 7);
  return base * (1 - sag * depth * Math.sqrt(weak));
}

// Use raw, head-relative grip positions, before virtual locomotion, snap
// turns, recoil and hand animations. Require repeated reversals rather than
// counting a reach, a single sweep or a controller tracking jump.
export function createShakeDetector() {
  const last = new Vector3(), here = new Vector3(), start = new Vector3();
  const stroke = new Vector3(), axis = new Vector3();
  let source, age, reversals, since;
  function reset() {
    source = null;
    age = reversals = since = 0;
    axis.set(0, 0, 0);
  }
  reset();
  function sample(id, grip, head, dt) {
    if (!grip || !head || !id || !(dt > 0) || dt > .12) {
      reset();
      return false;
    }
    here.subVectors(grip, head);
    if (id !== source || here.distanceTo(last) > .045 + dt * 4.5) {
      reset();
      source = id;
      last.copy(here);
      start.copy(here);
      return false;
    }
    last.copy(here);
    since += dt;
    age += dt;
    if (age > .38) {
      start.copy(here);
      axis.set(0, 0, 0);
      age = reversals = 0;
      return false;
    }
    stroke.subVectors(here, start);
    // Measure each return from the farthest point of the outgoing
    // stroke. Otherwise small shakes disappear at some frame rates.
    if (axis.dot(stroke) > 0) {
      start.copy(here);
      age = 0;
      return false;
    }
    const distance = stroke.length();
    if (distance < (axis.lengthSq() ? .065 : .038) || distance < age * .28) return false;
    stroke.normalize();
    const dot = axis.dot(stroke);
    if (dot < -.58) {
      reversals++;
      age = 0;
    } else if (dot < .58) {
      reversals = age = 0;
    }
    axis.copy(stroke);
    start.copy(here);
    if (dot >= -.58 || reversals < 2 || since < .125) return false;
    since = 0;
    return true;
  }
  return { sample, reset };
}

import { createArena } from './arena.js';

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export const direction = yaw => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });

export function hash(value) {
  let h = 2166136261;
  for (const char of String(value)) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function random(seed) {
  let state = hash(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function makeClearWalk(blocksFn) {
  return (a, b, radius = 0.25) => {
    const dx = b.x - a.x, dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.16) return true;
    const steps = Math.max(2, Math.ceil(dist / 0.40));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (blocksFn(a.x + dx * t, a.z + dz * t, radius)) return false;
    }
    return true;
  };
}

export function createWorld(seed, opts = {}) {
  const arena = createArena(seed, { diameter: opts.diameter || 40, cellSize: opts.cellSize || 2.5, initialDensity: opts.initialDensity });
  const move = (point, dx, dz, radius, allowDoorAlcove = false) => {
    if (!arena.blocks(point.x + dx, point.z + dz, radius, allowDoorAlcove)) {
      point.x += dx;
      point.z += dz;
      return { clipped: false };
    }
    let movedAny = false;
    if (Math.abs(dx) > 1e-6 && !arena.blocks(point.x + dx, point.z, radius, allowDoorAlcove)) {
      point.x += dx;
      movedAny = true;
    }
    if (Math.abs(dz) > 1e-6 && !arena.blocks(point.x, point.z + dz, radius, allowDoorAlcove)) {
      point.z += dz;
      movedAny = true;
    }
    return { clipped: !movedAny || Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6 };
  };
  const clear = (a, b, ground = false) => {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    return len <= 0.14 || !arena.raycast(a, { x: dx / len, y: dy / len, z: dz / len }, len - 0.12, ground);
  };
  return {
    seed,
    phase: 0,
    arena,
    start: arena.start,
    bounds: { min: -arena.circumradius, max: arena.circumradius },
    sizeMeters: arena.diameter,
    height: () => 0,
    blocks: arena.blocks,
    move,
    raycast: arena.raycast,
    clear,
    clearWalk: makeClearWalk(arena.blocks),
  };
}

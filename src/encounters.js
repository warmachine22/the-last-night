// The switch, digging and gate schedules use independent clocks and random streams.
import { clamp, distance, random } from './world.js';

export const SEARCH_TIME = 15;
export const DIG_TIME = 25;
export const ESCAPE_RADIUS = 2.6;
const SAMPLE_PERIOD = 0.25;
const HOLD_RADIUS = 2.25;

export function newGroundWatch(p) {
  return { samples: [{ x: p.x, z: p.z }], next: SAMPLE_PERIOD, dig: null };
}

// Test the whole recent path, including where the player was 15 seconds ago.
// A small loop can start on its rim. Using its centre avoids resetting the
// clock on every half lap. Once the sound starts this centre stays fixed.
function confined(watch, p) {
  const path = watch.samples;
  path.push({ x: p.x, z: p.z });
  const count = SEARCH_TIME / SAMPLE_PERIOD + 1;
  if (path.length < count) return null;
  if (path.length > count) path.shift();
  let left = p.x,
    right = p.x,
    top = p.z,
    bottom = p.z;
  for (const at of path) {
    left = Math.min(left, at.x);
    right = Math.max(right, at.x);
    top = Math.min(top, at.z);
    bottom = Math.max(bottom, at.z);
  }
  const center = { x: (left + right) / 2, z: (top + bottom) / 2 };
  return path.every((at) => distance(at, center) <= HOLD_RADIUS) ? center : null;
}

function breachSite(run) {
  const { player: p, world } = run;
  // Prefer a spot just in front, close enough for even the starter beam.
  for (const r of [0.86, 0.56, 0.32]) {
    for (const offset of [0.32, -0.32, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
      const yaw = p.yaw + offset;
      const at = { x: p.x + r * Math.sin(yaw), z: p.z - r * Math.cos(yaw) };
      if (!world.blocks(at.x, at.z, 0.48) && world.clearWalk(p, at, 0.25)) return at;
    }
  }
  return { x: p.x, z: p.z };
}

export function stepGround(run) {
  if (!run.populate) return;
  const { player: p, ground: watch, time, events } = run;
  if (!watch.dig) {
    if (time + 1e-7 < watch.next) return;
    // Keep quarter-second samples aligned across 30 Hz ticks.
    watch.next = Math.max(time, watch.next + SAMPLE_PERIOD);
    const center = confined(watch, p);
    if (!center) return;
    const at = breachSite(run);
    watch.dig = {
      ...at,
      center,
      start: time,
      end: time + DIG_TIME,
      next: time,
      beat: 0,
      yaw: Math.atan2(p.x - at.x, at.z - p.z),
    };
  }
  const dig = watch.dig;
  if (dig.escaped != null) {
    if (time - dig.escaped >= 0.8) {
      watch.dig = null;
      watch.next = time;
    }
    return;
  }
  // Movement on the final simulation tick counts. The shift clock, armor
  // and flashlight cannot reset the threat or buy time.
  if (distance(p, dig.center) >= ESCAPE_RADIUS) {
    dig.escaped = time;
    watch.samples = [];
    events.push({ type: 'digEscape', x: dig.x, y: 0.1, z: dig.z });
    return;
  }
  if (time + 1e-7 >= dig.end) {
    run.status = 'dead';
    run.death = { kind: 'buried', name: 'Buried', yaw: 0, attacker: { id: 'buried', x: dig.x, y: 1.15, z: dig.z } };
    events.push({ type: 'death', ...run.death });
    return;
  }
  if (time >= dig.next) {
    const progress = (time - dig.start) / DIG_TIME;
    events.push({ type: 'dig', x: dig.x, y: 0.12, z: dig.z, progress, beat: dig.beat });
    dig.next = time + (1.8 - 1.16 * progress) * (dig.beat++ % 2 ? 1.14 : 0.86);
  }
}

export function groundWarning(run, vr = false) {
  const dig = run.ground.dig;
  if (!dig || dig.escaped != null) return '';
  const left = Math.ceil(dig.end - run.time);
  if (left <= 6) return (vr ? 'LEFT STICK  ·  MOVE AWAY' : 'MOVE AWAY') + '  ·  ' + Math.max(1, left) + 's';
  if (run.time - dig.start < 4 || left === 15) {
    return vr ? 'Digging below  ·  Use left stick to flee' : 'Digging below  ·  Move out of this area';
  }
  return '';
}

export const PANEL_HEIGHT = 1.31;
export const LAMP_HEIGHT = 3.12;

function battery(draw) {
  const n = draw();
  if (n < 0.3) return ['steady', 15 + draw() * 5];
  if (n < 0.7) return ['unstable', 10 + draw() * 6];
  if (n < 0.9) return ['fading', 8 + draw() * 6];
  return ['weak', 4 + draw() * 3];
}

// Look one or two cells along the aisle, across it, or diagonally into
// an opening. Use the incoming layout while the old walls are still moving.
function nearbyLamp(arena, panel, panels, draw) {
  const { approach } = panel;
  const cell = (dx, dz) => arena.tileGrid[approach.r + dz]?.[approach.c + dx];
  const choices = [];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const steps = Math.abs(dx) + Math.abs(dz);
      if (!steps || steps > 2) continue;
      const tile = cell(dx, dz);
      if (!tile || tile.targetHeight || tile.nearDoor) continue;
      const gap = distance(panel, tile);
      if (gap < 2 || gap > 5.5) continue;
      // Leave a clear view from the switch, including both corners of a diagonal.
      if (steps === 2) {
        if (cell(Math.sign(dx), 0)?.targetHeight !== 0 || cell(0, Math.sign(dz))?.targetHeight !== 0) continue;
      }
      if (arena.faces.some((f) => tile.x * f.nx + tile.z * f.nz > arena.apothem - 0.9)) continue;
      if (arena.faces.some((f) => distance(f.ceilingLamp, tile) < 1.6)) continue;
      if (panels.some((p) => distance(p.lamp, tile) < 2.8 || distance(p, tile) < 2)) continue;
      choices.push(tile);
    }
  }
  if (!choices.length) return null;
  const { x, z } = choices[Math.floor(draw() * choices.length)];
  return { x, y: LAMP_HEIGHT, z };
}

export function placeSwitches(run) {
  const {
    world: { arena },
    arenaShift,
    time,
    player,
  } = run;
  const draw = random(run.seed + ':circuits:' + arenaShift.version);
  const wiring = random(run.seed + ':lamps:' + arenaShift.version);
  const [low, high] =
    time < 180 ? [3, 4] : time < 480 ? [3, 5] : time < 900 ? [4, 6] : time < 1500 ? [5, 7] : [6, 8];
  const total = Math.max(1, Math.round((low + Math.floor(draw() * (high - low + 1))) * (arena.diameter / 40) ** 2));
  const candidates = [];
  const pitch = arena.cellSize;
  for (const tile of arena.raiseTiles) {
    if (!tile.targetHeight) continue;
    for (const [nx, nz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const open = arena.tileGrid[tile.r + nz]?.[tile.c + nx];
      if (
        !open ||
        open.targetHeight ||
        open.nearDoor ||
        arena.faces.some((f) => open.x * f.nx + open.z * f.nz > arena.apothem - 0.55)
      )
        continue;
      const face = pitch * 0.47 + 0.13;
      candidates.push({
        tile,
        nx,
        nz,
        x: tile.x + face * nx,
        y: PANEL_HEIGHT,
        z: tile.z + face * nz,
        approach: open,
        order: draw(),
      });
    }
  }
  candidates.sort((a, b) => a.order - b.order);
  // Bias one circuit toward the player's neighbourhood on larger floors.
  const nearby = candidates.find((c) => distance(c.approach, player) < 8);
  if (nearby) candidates.unshift(nearby);
  const panels = [];
  for (const separation of [6, 3, 0]) {
    for (const c of candidates) {
      if (panels.length === total) return panels;
      if (panels.some((p) => p.tile === c.tile || distance(p.approach, c.approach) < Math.max(1, separation))) continue;
      if (panels.some((p) => distance(p.lamp, c) < 2)) continue;
      const lamp = nearbyLamp(arena, c, panels, wiring);
      if (!lamp) continue;
      const [mode, duration] = battery(draw);
      panels.push({ ...c, lamp, mode, duration, seed: draw() * 100, start: null, remaining: 1 });
    }
  }
  return panels;
}

// Normalised output uses elapsed game time. Reduced flashes keeps the
// same lifetime and slow fade without any intermittent cut-outs.
export function circuitPower(c, time, reduced) {
  if (c.start == null || !c.remaining) return 0;
  const age = time - c.start,
    charge = clamp(1 - age / c.duration, 0, 1);
  const envelope = clamp(age * 4, 0, 1) * clamp(charge * 6, 0, 1);
  if (!envelope) return 0;
  if (c.mode === 'fading') return envelope * (0.18 + 0.82 * charge);
  if (reduced || c.mode === 'steady') return envelope * (c.mode === 'weak' ? 0.65 : 1);
  const flutter = Math.sin(age * 6.3 + c.seed) + Math.sin(age * 4.1 + c.seed * 2);
  const threshold = c.mode === 'weak' ? -0.45 : -1.12;
  return envelope * clamp((flutter - threshold) * 3, 0, 1);
}

export function pointedSwitch(run, pointer) {
  if (!pointer || run.arenaShift.moving) return null;
  const { ray, origin } = pointer;
  for (const c of run.switches) {
    if (distance(run.player, c) > 2.6) continue;
    const dot = ray.x * c.nx + ray.z * c.nz;
    if (dot >= -0.1) continue;
    const t = ((c.x - origin.x) * c.nx + (c.z - origin.z) * c.nz) / dot;
    if (t < 0 || t > 3.1) continue;
    const dx = origin.x + t * ray.x - c.x,
      dz = origin.z + t * ray.z - c.z;
    if (Math.abs(origin.y + t * ray.y - c.y) > 0.4 || Math.hypot(dx, dz) > 0.33) continue;
    const eye = { x: run.player.x, y: run.player.eyeHeight, z: run.player.z };
    if ((eye.x - c.x) * c.nx + (eye.z - c.z) * c.nz > 0 && run.world.clear(eye, c) && run.world.clear(origin, c))
      return c;
  }
  return null;
}

export function stepCircuits(run, input) {
  for (const c of run.switches) {
    if (c.start == null || !c.remaining) continue;
    c.remaining = Math.max(0, 1 - (run.time - c.start) / c.duration);
    if (!c.remaining) run.events.push({ type: 'powerOff', ...c.lamp });
    else if (run.time >= c.nextBuzz) {
      run.events.push({ type: 'powerBuzz', ...c.lamp, charge: c.remaining });
      c.nextBuzz = run.time + 0.84;
    }
  }
  const target = input.panelRays
    ? input.panelRays.map((ray) => pointedSwitch(run, ray)).find(Boolean)
    : pointedSwitch(run, input.aim);
  run.panelTarget = target;
  const pressed = (!input.panelRays && input.fire) || input.interact;
  const selected = input.panelClick ?? (pressed ? target : null);
  if (!selected || !run.switches.includes(selected) || run.arenaShift.moving) return false;
  if (selected.start == null) {
    const active = run.switches.filter((c) => c.start != null && c.remaining > 0);
    if (active.length >= 2) {
      const oldest = active.sort((a, b) => a.start - b.start)[0];
      oldest.remaining = 0;
      run.events.push({ type: 'powerOff', ...oldest.lamp });
    }
    selected.start = run.time;
    selected.nextBuzz = run.time;
    run.events.push({ type: 'powerOn', x: selected.x, y: selected.y, z: selected.z });
  }
  return true;
}

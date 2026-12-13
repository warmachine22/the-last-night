import { HANDS, canLoad, handleSlot, inHand, isTool } from './body.js';
import { newGroundWatch, placeSwitches, stepGround, stepCircuits } from './encounters.js';
import { ARENA_SIZES, arenaSizeKey } from './difficulty.js';
import { GAITS, SPRINTS, WALKS } from './gaits.js';
import { CAST, OUTFITS, ROOMS, nextRoom, nightTime, pressure } from './night.js';
import {
  animatedAnchors, attackContact, attackDirection, burstPhase, BURST_BRAKE, BURST_LOAD, BURST_RUN,
  enemyMotion, HIT_SEGMENTS, hitRadii, stumbleDuration, updateEnemyFooting,
} from './enemy-motion.js';
import { syncActiveRoster } from './horde.js';
import {
  restDuration, createPacing, drawAppearance, gateEnemy, gateLimit, groupSize,
  nextGap, nextPattern, reinforcementDelay, startingWaveNumber, waveOffset,
} from './progression.js';
import { ARENA_SHIFT_INTERVAL } from './arena.js';
import { updateHordeTactics } from './tactics.js';
import { angleDelta, clamp, createWorld, direction, distance, random } from './world.js';

export const STEP = 1 / 30;
export const BUILD = '4.1.0';

export const GUNS = {
  pistol: { name: 'Service pistol', capacities: [12, 16, 20, 24], reload: 1.45, interval: 0.28, range: 48, damage: 1, noise: 22, rounds: 1, spread: 0 },
  shotgun: { name: 'Pump shotgun', capacities: [5, 6, 7, 8], reload: 2.1, interval: 0.78, range: 28, damage: 1, noise: 28, rounds: 7, spread: 0.072 },
  smg: { name: 'Compact SMG', capacities: [24, 28, 32, 36], reload: 1.75, interval: 0.10, range: 42, damage: 1, noise: 24, rounds: 1, spread: 0.02 },
  carbine: { name: 'Ranger carbine', capacities: [16, 20, 24, 28], reload: 1.9, interval: 0.22, range: 56, damage: 1, noise: 26, rounds: 1, spread: 0 },
  flaregun: { name: 'Flare gun', capacities: [1, 1, 1, 1], reload: 1.35, interval: 0.42 },
};

// Regular zombies die in 1 headshot or 2-3 body shots (shrieker: 2 body, shambler: 3 body).
// Brutes require 3 headshots (2 dmg each) or 6 body shots (1 dmg each).
// Base movement before the room, elapsed time and wave modifiers.
export const ENEMIES = {
  shambler: { speed: 0.57, chaseSpeed: 1.38, height: 1.77, width: 0.28, hp: 3, windup: 0.60, reach: 1.19 },
  shrieker: { speed: 0.73, chaseSpeed: 1.74, height: 1.66, width: 0.23, hp: 2, windup: 0.44, reach: 1.16 },
  brute: { speed: 0.49, chaseSpeed: 1.20, height: 2.0, width: 0.36, hp: 6, windup: 0.82, reach: 1.35 },
};

// Hard cutoffs measured from the lens, in metres. Three's distance
// attenuation starts fading the beam before it reaches each cutoff.
// Stored settings and records use the original zero-based upgrade count.
// Display levels 1–4 for normal optics, with two manual test presets above.
export const MAX_LENS_UPGRADES = 3;
export const OPTICS = [
  { wide: 1.65, focus: 2, powerScale: .22 },
  { wide: 3.4, focus: 4.5, powerScale: .45 },
  { wide: 5.8, focus: 7.5, powerScale: .72 },
  { wide: 9, focus: 12, powerScale: 1 },
  { wide: 18, focus: 24, powerScale: 1.55, testDecay: 1.10 },
  { wide: 32, focus: 48, powerScale: 2.1, testDecay: .88 },
];
export const lightName = index => (index > MAX_LENS_UPGRADES ? 'Test ' : 'Level ') + (index + 1);
export function startingLightLevel(value) {
  return Number.isInteger(value) && value >= 0 && value < OPTICS.length ? value : 0;
}

export const UPGRADES = {
  stride: { name: 'Adrenaline', cap: 2, color: '#6ce4be', description: '+6% movement speed' },
  magnet: { name: 'Scavenger', cap: 2, color: '#abbafe', description: '+0.65 m pickup radius' },
  ward: { name: 'Second wind', cap: 2, color: '#ffc49a', description: '+0.7 s protection after armor breaks' },
  light: { name: 'Flashlight optics', icon: '☀', cap: MAX_LENS_UPGRADES, color: '#a8d5ff', description: 'A brighter beam with longer reach in both modes' },
  damage: { name: 'Hot loads', icon: '▲', cap: 3, color: '#ff8b70', description: '+damage & impact stagger' },
  pierce: { name: 'Piercing rounds', icon: '»', cap: 2, color: '#ffb36c', description: '+1 target per shot' },
  reload: { name: 'Speed loader', icon: '↻', cap: 3, color: '#f1cd86', description: '15% faster reload' },
  capacity: { name: 'Extended Capacity', icon: '▤', cap: 3, color: '#e2d18d', description: 'Larger firearm magazine' },
};

export const LOOT = {
  ...UPGRADES,
  ammo: { name: 'Spare rounds', icon: 'ammo', color: '#bac5b8' },
  flareAmmo: { name: 'Spare flares', icon: 'flareAmmo', color: '#ff9664' },
  pistol: { name: 'Service pistol', icon: 'pistol', color: '#f0cc91' },
  shotgun: { name: 'Pump shotgun', icon: 'shotgun', color: '#ffd299' },
  smg: { name: 'Compact SMG', icon: 'smg', color: '#ebbc91' },
  carbine: { name: 'Ranger carbine', icon: 'carbine', color: '#e5ce98' },
  flaregun: { name: 'Flare gun', icon: 'flaregun', color: '#ff9c66' },
  armor1: { name: 'Padded vest', icon: 'armor1', color: '#9cb9ce' },
};

const POINT = { x: 0, y: 0, z: -1 };
const ARENA_RESERVE_MAX = 300;
const FLARE_RESERVE_MAX = 36;
export const FLARE_BURN = 18;
export const FLARE_MAX_ACTIVE = 3;
const FLARE_FLIGHT = 2.5;
const FLARE_SPEED = 22;
const FLARE_GRAVITY = 16;
const MUZZLE_LIGHT_DURATION = 0.22;
const MUZZLE_LIGHT_RANGE = 20;
const DRY_SPARK_RANGE = 3.5;
const beamCycle = { wide: 'focus', focus: 'off', off: 'wide' };

const eye = (world, next, tall = 1.4) => ({ x: next.x, y: world.height(next.x, next.z) + tall, z: next.z });

export function magazineCapacity(player) {
  return GUNS[player.weapon].capacities[player.upgrades.capacity];
}

export function isSupply(kind) {
  return kind === 'ammo' || kind === 'flareAmmo';
}

export function signalFlarePower(age) {
  const fade = clamp(1 - age / FLARE_BURN, 0, 1);
  return fade * fade * (3 - 2 * fade);
}

export function beamSettings(mode = 'wide', run = null) {
  const focus = mode === 'focus';
  const lens = OPTICS[run?.player?.upgrades?.light ?? 0];
  return {
    range: focus ? lens.focus : lens.wide,
    angle: focus ? 0.25 : 0.49,
    powerScale: lens.powerScale,
    ...(lens.testDecay ? { testDecay: lens.testDecay } : {}),
  };
}

const FIRST_LENS = ARENA_SHIFT_INTERVAL + 4;
const lightLimit = time => time < 150 ? 1 : time < 330 ? 2 : MAX_LENS_UPGRADES;

export function waveProfile(waveNumber = 1) {
  const w = Math.max(1, Math.floor(waveNumber));
  const total = Math.min(48, w + 2 + Math.max(0, w - 8));
  // Let encounters evolve through timing and movement. Durability grows
  // slowly and eventually stops, even when survival time keeps increasing.
  const speedScale = 1 + .14 * (1 - Math.exp(-(w - 1) / 16));
  const shamblerHp = Math.min(8, 3 + Math.floor((w - 1) / 6));
  const shriekerHp = Math.min(6, 2 + Math.floor((w - 1) / 7));
  const bruteHp = Math.min(15, 6 + Math.floor((w - 1) / 4));
  return {
    wave: w,
    total,
    speedScale,
    hp: { shambler: shamblerHp, shrieker: shriekerHp, brute: bruteHp },
    shotsToKill: {
      shambler: { head: Math.ceil(shamblerHp / 3), body: shamblerHp },
      shrieker: { head: Math.ceil(shriekerHp / 3), body: shriekerHp },
      brute: { head: Math.ceil(bruteHp / 2), body: bruteHp },
    },
  };
}

export function activeBeams(run) {
  return run.player.flashlight ? [run.beam].filter(Boolean) : [];
}

export function resolvedBeam(world, lamp, head) {
  if (!lamp || !head) return lamp;
  const delta = { x: lamp.origin.x - head.x, y: lamp.origin.y - head.y, z: lamp.origin.z - head.z };
  const range = Math.hypot(delta.x, delta.y, delta.z);
  if (range <= 0.01) return lamp;
  const ray = norm(delta), hit = world.raycast(head, ray, range, false);
  if (!hit) return lamp;
  return hit.t > 0.12 ? { ...lamp, origin: rayPoint(head, ray, hit.t - 0.12) } : null;
}

export function resolvePlayerBeam(run, lamp, head) {
  const p = run.player, mode = p.beam;
  if (!mode || mode === 'off') return null;
  const cast = resolvedBeam(run.world, lamp, head);
  return cast ? { ...cast, ...beamSettings(mode, run), mode } : null;
}

export function inBeam(world, beam, at) {
  if (!beam) return false;
  const dx = at.x - beam.origin.x, dy = at.y - beam.origin.y, dz = at.z - beam.origin.z;
  const d = Math.hypot(dx, dy, dz);
  return d < beam.range && dx * beam.ray.x + dy * beam.ray.y + dz * beam.ray.z >= Math.cos(beam.angle) * d
    && world.clear(beam.origin, at);
}

function norm(v) {
  const length = Math.hypot(v.x, v.y, v.z);
  return length > 0 ? { x: v.x / length, y: v.y / length, z: v.z / length } : POINT;
}

export function enemyPose(enemy) {
  const [chin, brow, chest, hips] = animatedAnchors(enemy, ENEMIES[enemy.kind].windup, 4);
  const center = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
  return { head: center(chin, brow), torso: center(chest, hips) };
}

function raySphere(origin, ray, center, radius) {
  const x = center.x - origin.x, y = center.y - origin.y, z = center.z - origin.z;
  const projection = x * ray.x + y * ray.y + z * ray.z;
  const c = x * x + y * y + z * z - radius * radius;
  if (c <= 0) return 0;
  const h = projection * projection - c;
  return h >= 0 && projection >= 0 ? Math.max(0, projection - Math.sqrt(h)) : Infinity;
}

function rayCapsule(origin, ray, first, last, radius) {
  const dx = last.x - first.x, dy = last.y - first.y, dz = last.z - first.z;
  const x = origin.x - first.x, y = origin.y - first.y, z = origin.z - first.z;
  const length2 = dx * dx + dy * dy + dz * dz;
  const projection = dx * ray.x + dy * ray.y + dz * ray.z;
  const from = dx * x + dy * y + dz * z;
  const originRay = x * ray.x + y * ray.y + z * ray.z;
  const a = length2 - projection * projection;
  const b = length2 * originRay - from * projection;
  const c = length2 * (x * x + y * y + z * z - radius * radius) - from * from;
  if (c <= 0 && from >= 0 && from <= length2) return 0;
  const d = b * b - a * c;
  if (a > 1e-8 && d >= 0) {
    const t = (-b - Math.sqrt(d)) / a, across = from + t * projection;
    if (t >= 0 && across >= 0 && across <= length2) return t;
  }
  return Math.min(raySphere(origin, ray, first, radius), raySphere(origin, ray, last, radius));
}

const rayPoint = (origin, ray, t) => ({
  x: origin.x + ray.x * t, y: origin.y + ray.y * t, z: origin.z + ray.z * t,
});

function muzzleCover(world, aim) {
  if (!aim.viewOrigin) return null;
  const head = aim.viewOrigin, o = aim.origin;
  const dx = o.x - head.x, dy = o.y - head.y, dz = o.z - head.z;
  const range = Math.hypot(dx, dy, dz);
  if (range <= 0.01) return null;
  const ray = { x: dx / range, y: dy / range, z: dz / range };
  const hit = world.raycast(head, ray, range);
  return hit && hit.t <= range ? { zone: 'cover', surface: hit.kind, point: rayPoint(head, ray, hit.t), ray } : null;
}

function prepareTargets(run, origin, ray, range, spread = 0) {
  const targets = [];
  const horizontal = Math.hypot(ray.x, ray.z);
  for (const e of run.enemies) {
    if (e.dead) continue;
    const x = e.x - origin.x, z = e.z - origin.z, gap = Math.hypot(x, z);
    if (gap > range + 1.2) continue;
    if (horizontal > 0.01 && (x * ray.x + z * ray.z < -horizontal || Math.abs(x * ray.z - z * ray.x) / horizontal > 0.98 + gap * spread * 1.8)) continue;
    targets.push({ e, points: animatedAnchors(e, ENEMIES[e.kind].windup), radii: hitRadii(e.kind) });
  }
  return targets;
}

function traceRay(world, origin, ray, range, targets) {
  const solid = world.raycast(origin, ray, range);
  const limit = solid?.t ?? range;
  const hits = [];
  for (const { e, points, radii } of targets) {
    let best = limit, zone = null;
    for (const [i, [a, b, tag]] of HIT_SEGMENTS.entries()) {
      const radius = tag === 'head' ? radii[i] * 1.18 : radii[i];
      const t = rayCapsule(origin, ray, points[a], points[b], radius);
      if (t < best) { best = t; zone = tag; }
    }
    if (zone) hits.push({ e, t: best, zone, head: zone === 'head', point: rayPoint(origin, ray, best) });
  }
  hits.sort((a, b) => a.t - b.t);
  return { hits, cover: solid && { zone: 'cover', surface: solid.kind, point: rayPoint(origin, ray, solid.t) } };
}

export function traceAim(run, aim) {
  if (!aim?.origin || !aim?.ray) return null;
  const blocked = muzzleCover(run.world, aim);
  if (blocked) return blocked;
  const item = aim.item ?? run.player.weapon;
  const range = GUNS[item].range ?? 44, ray = norm(aim.ray);
  const { hits, cover } = traceRay(run.world, aim.origin, ray, range, item === 'flaregun' ? [] : prepareTargets(run, aim.origin, ray, range));
  if (!hits.length) return cover;
  const first = hits[0];
  return { ...first, zone: first.head ? 'head' : 'armor' };
}

function emit(run, type, data = {}) {
  run.events.push({ type, ...data });
}

function pickSpawnDoor(run, usedDoors, forceRear) {
  const arena = run.world.arena, p = run.player, wave = run.wave;
  const fwd = direction(p.yaw);
  const scored = arena.faces.map(f => {
    const dx = f.cx - p.x, dz = f.cz - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const lookDot = (dx * fwd.x + dz * fwd.z) / d;
    return { id: f.id, d, lookDot, inFront: lookDot > 0.32 };
  });

  // Vary angles while avoiding spawn camping and unavoidable close encounters.
  const front = [...scored].sort((a, b) => b.lookDot - a.lookDot)[0];
  if (wave.lastFrontDoor !== front.id) {
    wave.lastFrontDoor = front.id;
    wave.frontDoorSpawns = 0;
  }
  const far = scored.filter(s => s.d > 5);
  if (wave.number === 1 && wave.spawned < 3 && !forceRear) {
    // Keep the first gate audible even if the player has crossed the room.
    // Favour a distinct left/right cue, and vary the next bearing.
    const audible = far.filter(s => s.d >= 7 && s.d <= 23);
    let candidates = audible.length ? audible : far;
    const fresh = candidates.filter(s => s.id !== wave.previousDoor);
    if (fresh.length) candidates = fresh;
    const side = candidates.filter(s => Math.abs(s.lookDot) < .83);
    if (side.length) candidates = side;
    const pick = candidates[Math.floor(run.rng() * candidates.length)];
    wave.previousDoor = pick.id;
    return pick.id;
  }
  const behind = forceRear || wave.frontDoorSpawns >= 2 || run.rng() < .24 + .41 * pressure(run);
  let pool = far.filter(s => !behind || s.lookDot <= .25);
  if (!pool.length) pool = far;
  const fresh = pool.filter(s => !usedDoors.includes(s.id));
  if (fresh.length) pool = fresh;
  // Crossings arrive on opposite sides. Packs use neighbouring gates,
  // while trails reuse the previous entry if it is still far enough away.
  const pattern = run.pacing.pattern;
  let preferred;
  if (pattern === 'crossing' && usedDoors.length) preferred = (usedDoors[0] + 3) % 6;
  if (pattern === 'pack' && usedDoors.length) preferred = (usedDoors.at(-1) + 1) % 6;
  if (pattern === 'trail' && wave.lastShift === run.arenaShift.version) preferred = wave.previousDoor;
  const coordinated = forceRear ? pool : far;
  const pick = coordinated.find(s => s.id === preferred && !usedDoors.includes(s.id)) ??
    pool[Math.floor(run.rng() * pool.length)];
  wave.previousDoor = pick.id;
  wave.lastShift = run.arenaShift.version;
  wave.frontDoorSpawns = pick.inFront ? wave.frontDoorSpawns + 1 : 0;
  return pick.id;
}

function newWave(number) {
  return {
    number, total: waveProfile(number).total, spawned: 0, burstTimer: number === 1 ? 9 : .5,
    intermission: 0, lastFrontDoor: -1, frontDoorSpawns: 0,
  };
}

function availableUpgrades(run) {
  const levels = run.player.upgrades;
  return Object.keys(UPGRADES).filter(k => levels[k] < (k === 'light' ? lightLimit(nightTime(run)) : UPGRADES[k].cap));
}

function spawnWaveRewards(run, clearedWave) {
  const arena = run.world.arena;
  const p = run.player;
  const spots = arena.openFloorPoints(arena.tiles.length)
    .filter(t => !arena.blocks(t.x, t.z, .32))
    .sort((a,b) => Math.abs(distance(a,p) - 4) - Math.abs(distance(b,p) - 4)).slice(0, 8);
  let idx = 0;
  const place = (kind, amount = 0) => {
    const pt = spots[idx % spots.length] || { x: 0, z: 0 };
    idx++;
    const angle = (idx * 2.1);
    const rx = spots.length ? pt.x : Math.cos(angle) * 2.5;
    const rz = spots.length ? pt.z : Math.sin(angle) * 2.5;
    setLoot(run, kind, rx, rz, `wave:${clearedWave}:${kind}:${idx}`, amount, LOOT[kind].name);
  };

  // Generous ammunition + separate flare rewards
  place('ammo', 16 + clearedWave * 4);
  place('ammo', 14 + clearedWave * 4);
  place('ammo', 12 + clearedWave * 3);
  place('flareAmmo', 3);

  // Better guns across early waves
  if (clearedWave === 1 && !Object.hasOwn(p.magazines, 'shotgun')) place('shotgun');
  else if (clearedWave === 2 && !Object.hasOwn(p.magazines, 'smg')) place('smg');
  else if (clearedWave >= 3 && !Object.hasOwn(p.magazines, 'carbine')) place('carbine');
  else if (p.armor < 1) place('armor1');

  if (p.armor < 1 && clearedWave % 2 === 0 && clearedWave <= 3) place('armor1');

  // Reserve a slot for the next lens once its time threshold is reached.
  const upgradePool = availableUpgrades(run);
  if (upgradePool.includes('light')) {
    place('light');
    const rest = upgradePool.filter(u => u !== 'light');
    if (rest.length) place(rest[Math.floor(run.rng() * rest.length)]);
  } else if (upgradePool.length) {
    const first = upgradePool[(clearedWave - 1 + Math.floor(run.rng() * upgradePool.length)) % upgradePool.length];
    place(first);
    const secondPool = upgradePool.filter(u => u !== first);
    if (secondPool.length) {
      place(secondPool[Math.floor(run.rng() * secondPool.length)]);
    }
  }
}

// Preserve manual Test 5 and 6 optics and the player's normal saved preference.
export function initialLight(level, wave) {
  return Math.max(startingLightLevel(level), startingWaveNumber(wave) > 1 ? MAX_LENS_UPGRADES : 0);
}

export function createRun(seed = 'last-night', { populate = true, arenaSize = 'grand', startingLight = 0, startingWave = 1 } = {}) {
  startingWave = startingWaveNumber(startingWave);
  const startOffset = waveOffset(startingWave);
  const key = arenaSizeKey(arenaSize);
  const rules = ARENA_SIZES[key];
  // Advance the room deck only. Generate one settled layout using the
  // normal spawn clearance, without replaying skipped gameplay or rewards.
  const arenaShift = {
    nextAt: ARENA_SHIFT_INTERVAL, version: Math.floor(startOffset / ARENA_SHIFT_INTERVAL),
    moving: false, room: ROOMS[0], circuit: 0, deck: ROOMS.slice(1), random: random(seed + ':cycle'),
  };
  for (let i = 0; i < arenaShift.version; i++) nextRoom(arenaShift, arenaShift.random);
  const world = createWorld(seed, { ...rules, initialDensity: arenaShift.room.walls });
  const upgrades = Object.fromEntries(Object.keys(UPGRADES).map(k => [k, 0]));
  upgrades.light = initialLight(startingLight, startingWave);
  const magazines = { pistol: GUNS.pistol.capacities[0], flaregun: GUNS.flaregun.capacities[0] };

  const run = {
    seed,
    mode: 'arena',
    difficulty: key,
    arenaSize: key,
    startingLight: upgrades.light, startingWave, startOffset,
    rules,
    world,
    populate,
    rng: random(seed + ':run'),
    cast: { random: random(seed + ':cast'), bags: {}, last: {}, wardrobe: {}, lastWalk: {} },
    time: 0,
    status: 'playing',
    player: {
      x: world.start.x,
      z: world.start.z,
      y: world.height(world.start.x, world.start.z),
      yaw: 0,
      eyeHeight: 1.63,
      weapon: 'pistol',
      magazines,
      get ammo() { return this.magazines[this.weapon]; },
      set ammo(value) { this.magazines[this.weapon] = value; },
      reserve: 60,
      flares: 6,
      get equippedReserve() { return this.weapon === 'flaregun' ? this.flares : this.reserve; },
      set equippedReserve(value) { if (this.weapon === 'flaregun') this.flares = value; else this.reserve = value; },
      armor: 0,
      protection: 0,
      cooldown: 0,
      reload: null,
      flashlight: true,
      battery: 1,
      beam: 'wide',
      upgrades,
      kills: 0,
      headshots: 0,
      stepTimer: 0,
      travelX: 0,
      travelZ: 0,
      lastWallBump: -9,
    },
    roster: [],
    enemies: [],
    corpses: [],
    loot: [],
    noises: [],
    signalFlares: [],
    events: [],
    offer: null,
    beam: null,
    wave: newWave(startingWave),
    pacing: createPacing(seed, startOffset),
    arenaShift,
    nextRelief: FIRST_LENS, nextFootfall: 0,
    nextId: 1,
    nextAttack: 0,
    nextTacticsTick: 0,
    metrics: { shots: 0, dryFire: 0, roundsPicked: 0, flaresPicked: 0, upgrades: 0, pickups: {}, damage: {} },
  };

  if (startOffset) {
    const { player } = run;
    for (const [id, gun] of Object.entries(GUNS)) player.magazines[id] = gun.capacities[0];
    player.armor = 1;
    player.reserve = ARENA_RESERVE_MAX;
    player.flares = FLARE_RESERVE_MAX;
    run.pacing.pattern = nextPattern(run);
    run.nextRelief = 20 + run.rng() * 8;
  }
  run.ground = newGroundWatch(run.player);
  run.switches = placeSwitches(run);
  return run;
}

export function addEnemy(run, kind, x, z, meta = {}) {
  const prof = waveProfile(meta.wave ?? run.wave.number);
  const hp = prof.hp[kind];
  // Deal each silhouette once per bag without repeating at the boundary.
  // Presentation choices have their own stream so they don't reroll the room.
  const { wardrobe, lastWalk, random: draw } = run.cast;
  // Directly created actors (e.g. animation tests) can use the whole cast.
  const appearance = drawAppearance(run.cast, kind, meta.gate ? nightTime(run) : Infinity, meta.appearance);
  const styles = WALKS[appearance];
  const walk = lastWalk[appearance] === styles[0] && styles.length > 1 ? styles[1] : styles[0];
  lastWalk[appearance] = walk;
  const outfit = wardrobe[appearance] === undefined ? Math.floor(draw() * OUTFITS.length) :
    (wardrobe[appearance] + 1 + Math.floor(draw() * (OUTFITS.length-1))) % OUTFITS.length;
  wardrobe[appearance] = outfit;
  const enemy = {
    id: run.nextId++,
    kind,
    appearance, walk, outfit,
    x,
    z,
    y: run.world.height(x, z),
    yaw: meta.yaw ?? run.rng() * Math.PI * 2,
    hp,
    maxHp: hp,
    waveSpeed: prof.speedScale,
    flankSide: (run.nextId % 2) ? 1 : -1,
    pace: (0.86 + run.rng() * 0.30) * GAITS[walk].speed,
    gait: run.rng() * Math.PI * 2,
    moveSpeed: 0,
    stride: 0,
    turnRate: 0,
    startAge: 0,
    hitAge: 1,
    hitFrom: 'Front',
    poseTime: run.time,
    previousTransform: { x, y: run.world.height(x, z), z, yaw: 0 },
    footing: null,
    plantLocks: null,
    turnSide: run.rng() < 0.5 ? 1 : -1,
    stuck: 0,
    stun: 0,
    slow: 0,
    windup: 0,
    recover: 0,
    stumble: 0,
    stumbleDuration: 0.7,
    nextStumble: run.time + 4 + run.rng() * 6,
    burstStart: 0,
    burst: 0,
    brakeUntil: 0,
    nextBurst: run.time + 2 + run.rng() * 3,
    nextVoice: 1 + run.rng() * 4,
    quietUntil: 0, opening: false,
    lastVoice: -9,
    voiceBand: 2,
    voiceVariation: run.rng(),
    dead: false,
    alerted: true, dormant: false,
    coverUntil: 0, nextCover: run.time + 4 + run.rng()*3,
    tactic: null,
  };
  enemy.previousTransform.yaw = enemy.yaw;
  if (!run.roster.includes(enemy)) run.roster.push(enemy);
  if (!run.enemies.includes(enemy)) run.enemies.push(enemy);
  return enemy;
}

export function setLoot(run, kind, x, z, id = 'drop:' + run.nextId++, amount = 0, name = '') {
  if (run.loot.some(item => item.id === id || (!item.lost && kind in GUNS && item.kind === kind))) return null;
  const y = run.world.height(x, z);
  const loot = { id, kind, x, z, y, born: run.time, amount, name };
  run.loot.push(loot);
  return loot;
}

function eliminate(run, e, headshot) {
  const p = run.player;
  e.dead = true;
  e.hp = 0;
  p.kills++;
  if (headshot) p.headshots++;
  run.corpses.push({
    ...e,
    headshot,
    diedAt: run.time,
    fallAge: 0,
    footing: null, plantLocks: null,
    fallFrom: enemyMotion(e, ENEMIES[e.kind].windup),
  });
  if (run.corpses.length > 20) run.corpses.shift();
  // Leave room to hear the last fall before another gate opens.
  if (run.wave.number === 1) run.wave.burstTimer = Math.max(3, run.wave.burstTimer);
  emit(run, 'kill', { ...enemyPose(e).torso, kind: e.kind, headshot });
  const dropChance = e.kind === 'brute' ? 1 : .66;
  if (run.rng() < dropChance) {
    const amount = 6 + Math.floor(run.rng() * 7);
    setLoot(run, 'ammo', e.x, e.z, undefined, amount);
  }
}

function createSignalFlare(aim, blocked) {
  const ray = norm(aim.ray);
  if (blocked) {
    const point = rayPoint(blocked.point, blocked.ray, -0.09);
    return { x: point.x, y: point.y, z: point.z, vx: 0, vy: 0, vz: 0, settled: true };
  }
  const point = rayPoint(aim.origin, ray, 0.06);
  return { x: point.x, y: point.y, z: point.z, vx: ray.x * FLARE_SPEED, vy: ray.y * FLARE_SPEED, vz: ray.z * FLARE_SPEED, settled: false };
}

function advanceFlare(world, flare, dt) {
  if (flare.settled) return;
  flare.vy -= FLARE_GRAVITY * dt;
  const dx = flare.vx * dt, dy = flare.vy * dt, dz = flare.vz * dt;
  const stepDist = Math.hypot(dx, dy, dz);
  if (stepDist > 0.0001) {
    const dir = { x: dx / stepDist, y: dy / stepDist, z: dz / stepDist };
    const hit = world.raycast({ x: flare.x, y: flare.y, z: flare.z }, dir, stepDist + 0.06, false);
    if (hit) {
      const stopT = Math.max(0, hit.t - 0.06);
      flare.x += dir.x * stopT;
      flare.y += dir.y * stopT;
      flare.z += dir.z * stopT;
      flare.vx = flare.vy = flare.vz = 0;
      flare.settled = true;
      return;
    }
  }
  flare.x += dx;
  flare.y += dy;
  flare.z += dz;
  const floor = world.height(flare.x, flare.z) + 0.04;
  if (flare.y <= floor) {
    flare.y = floor;
    flare.vx = flare.vy = flare.vz = 0;
    flare.settled = true;
  }
}

function updateSignalFlares(run, dt) {
  for (const flare of run.signalFlares) {
    if (!flare.settled) advanceFlare(run.world, flare, dt);
  }
  run.signalFlares = run.signalFlares.filter(f => run.time - f.born < FLARE_BURN);
}

export function shoot(run, aim) {
  const { player: p, world } = run, gun = GUNS[p.weapon];
  if (run.status !== 'playing' || p.cooldown > 0 || p.reload) return;
  const o = aim.origin, center = norm(aim.ray);
  const blocked = muzzleCover(world, aim);
  const flashOrigin = blocked ? rayPoint(blocked.point, blocked.ray, -0.045) : (aim.effectOrigin ?? o);

  if (!p.ammo) {
    if (!p.body && startReload(run)) return;
    run.metrics.dryFire++;
    p.cooldown = 0.34;
    emit(run, 'dry', {
      reason: 'Out of ammo — weak spark',
      x: flashOrigin.x, y: flashOrigin.y, z: flashOrigin.z,
      ray: center,
      range: DRY_SPARK_RANGE,
      duration: 0.12,
      spark: true,
    });
    return;
  }

  p.ammo--;
  p.cooldown = gun.interval;
  if (p.weapon === 'flaregun') {
    run.signalFlares.push({ ...createSignalFlare(aim, blocked), id: 'signal:' + run.nextId++, born: run.time });
    while (run.signalFlares.length > FLARE_MAX_ACTIVE) run.signalFlares.shift();
    emit(run, 'shot', {
      ...flashOrigin,
      ray: center,
      weapon: 'flaregun',
      blocked: Boolean(blocked),
      range: 12,
      duration: MUZZLE_LIGHT_DURATION,
    });
    if (!p.body && !p.ammo) startReload(run);
    return;
  }

  run.metrics.shots++;
  emit(run, 'shot', {
    ...flashOrigin,
    ray: center,
    weapon: p.weapon,
    blocked: Boolean(blocked),
    range: MUZZLE_LIGHT_RANGE,
    duration: MUZZLE_LIGHT_DURATION,
  });
  if (!p.body && !p.ammo) startReload(run);

  if (!blocked) {
    const possible = prepareTargets(run, o, center, gun.range, gun.spread);
    const hits = new Map();
    for (let shot = 0; shot < gun.rounds; shot++) {
      const spread = p.weapon === 'shotgun' && shot === 0 ? 0 : gun.spread;
      const ray = spread === 0 ? center : norm({
        x: center.x + (run.rng() - 0.5) * spread * 2,
        y: center.y + (run.rng() - 0.5) * spread * 2,
        z: center.z + (run.rng() - 0.5) * spread * 2,
      });
      const { hits: candidates, cover } = traceRay(world, o, ray, gun.range, possible);
      const penetrates = 1 + (p.weapon === 'shotgun' && shot !== 0 ? 0 : p.upgrades.pierce);
      for (let i = 0; i < Math.min(penetrates, candidates.length); i++) {
        const hit = candidates[i];
        const current = hits.get(hit.e) || { head: false, leg: false, point: hit.point, zone: hit.zone };
        if (hit.head) { current.head = true; current.point = hit.point; current.zone = 'head'; }
        if (hit.zone === 'leg') current.leg = true;
        hits.set(hit.e, current);
      }
      if (cover && shot === 0 && candidates.length < penetrates) {
        emit(run, 'impact', { ...cover.point, surface: cover.surface });
      }
    }

    for (const [enemy, hit] of hits) {
      enemy.dormant = false;
      enemy.alerted = true;
      enemyVoice(run, enemy, 'shriek');

      // Base: 3 headshot dmg (2 vs armored-skull Brute), 1 body dmg
      const bodyBonus = Math.floor((p.upgrades.damage || 0) / 2);
      const headBonus = p.upgrades.damage || 0;
      const dmg = hit.head ? (enemy.kind === 'brute' ? 2 : 3) + headBonus : 1 + bodyBonus;
      enemy.hp -= dmg;
      emit(run, 'impact', {
        ...hit.point,
        surface: 'body',
        head: hit.head,
        zone: hit.zone,
        rx: center.x,
        ry: center.y,
        rz: center.z,
        kill: enemy.hp <= 0,
      });

      if (enemy.hp <= 0) {
        eliminate(run, enemy, hit.head);
      } else {
        enemy.stun = 0.08 + p.upgrades.damage * 0.04;
        enemy.hitFrom = attackDirection(enemy, center);
        enemy.hitAge = 0;
        if (hit.leg) enemy.slow = 0.6;
      }
    }
  } else {
    emit(run, 'impact', { ...blocked.point, surface: blocked.surface });
  }

}

export function startReload(run) {
  const p = run.player, gun = GUNS[p.weapon];
  if (!canLoad(p) || p.reload || !p.equippedReserve || p.ammo >= magazineCapacity(p) || run.status !== 'playing') return false;
  const duration = gun.reload * 0.85 ** p.upgrades.reload;
  p.reload = { duration, left: duration, weapon: p.weapon };
  emit(run, 'reload', { weapon: p.weapon });
  return true;
}

function takeLoot(run, confirm, hand) {
  const p = run.player;
  const nearby = run.loot.filter(l => !l.lost && distance(l, p) < 1.32 + p.upgrades.magnet * .65)
    .sort((a, b) => distance(a, p) - distance(b, p));
  run.offer = null;

  for (const l of nearby) {
    const k = l.kind;
    if (k === 'light' && run.populate && p.upgrades.light >= lightLimit(nightTime(run))) continue;
    if (Object.hasOwn(p.magazines, k) || (k.startsWith('armor') && Number(k.at(-1)) <= p.armor)) continue;
    if (!run.world.clear(eye(run.world, p, 0.6), { ...l, y: l.y + 0.44 })) continue;

    if (k in GUNS || k.startsWith('armor')) {
      run.offer ??= l;
      continue;
    }

    if (k === 'ammo') {
      const cap = ARENA_RESERVE_MAX;
      const got = Math.max(0, Math.min(cap - p.reserve, l.amount || 6));
      if (!got) continue;
      p.reserve += got;
      run.metrics.roundsPicked += got;
      take(run, l, '+' + got + ' rounds');
    } else if (k === 'flareAmmo') {
      const got = Math.max(0, Math.min(FLARE_RESERVE_MAX - p.flares, l.amount || 3));
      if (!got) continue;
      p.flares += got;
      run.metrics.flaresPicked = (run.metrics.flaresPicked || 0) + got;
      take(run, l, '+' + got + ' flares');
    } else if (k in UPGRADES && p.upgrades[k] < UPGRADES[k].cap) {
      p.upgrades[k]++;
      run.metrics.upgrades++;
      const effect = k === 'light'
        ? lightName(p.upgrades.light) + ' · ' + beamSettings('wide', run).range + ' m wide'
        : k === 'capacity'
        ? magazineCapacity(p) + (p.weapon === 'shotgun' ? ' shells' : ' rounds')
        : UPGRADES[k].description;
      take(run, l, UPGRADES[k].name + ' · ' + effect);
    }
  }

  const item = run.offer;
  if (!confirm || !item) return;
  if (p.body && (!HANDS.includes(hand) || p.body[hand] || p.reload)) return;
  if (item.kind in GUNS) {
    const cap = GUNS[item.kind].capacities[p.upgrades.capacity];
    p.magazines[item.kind] = cap;
    if (p.body) {
      handleSlot(p, hand, item.kind);
      p.body.cooldowns[item.kind] = 0.25;
    } else equipWeapon(p, item.kind);
  } else {
    p.armor = Number(item.kind.at(-1));
  }
  take(run, item, LOOT[item.kind].name, hand);
  run.offer = null;
}

function equipWeapon(player, weapon) {
  player.weapon = weapon;
  player.reload = null;
  player.cooldown = Math.max(player.cooldown, 0.25);
}

function selectSlot(run, slot, cycle) {
  const p = run.player, weapons = Object.keys(p.magazines);
  if (weapons.length < 2) return;
  const step = cycle === -1 ? -1 : 1;
  const next = slot != null ? weapons[slot - 1]
    : weapons[(weapons.indexOf(p.weapon) + step + weapons.length) % weapons.length];
  if (!next || next === p.weapon) return;
  equipWeapon(p, next);
  emit(run, 'weaponSwitch', { weapon: next });
}

function take(run, loot, message, hand) {
  loot.lost = true;
  run.metrics.pickups[loot.kind] = (run.metrics.pickups[loot.kind] || 0) + 1;
  emit(run, 'pickup', { kind: loot.kind, message, hand });
}

function hurt(run, enemy) {
  const p = run.player;
  if (p.protection > 0) return;
  run.metrics.damage[enemy.kind] = (run.metrics.damage[enemy.kind] || 0) + 1;
  if (p.armor > 0) {
    p.armor--;
    p.protection = .82 + p.upgrades.ward * .7;
    emit(run, 'armorHit', { armor: p.armor, kind: enemy.kind });
    return;
  }
  p.reload = null;
  run.status = 'dead';
  run.death = {
    kind: enemy.kind,
    name: CAST[enemy.appearance],
    yaw: angleDelta(Math.atan2(enemy.x - p.x, p.z - enemy.z), p.yaw),
    attacker: { id: enemy.id, x: enemy.x, y: enemy.y + ENEMIES[enemy.kind].height, z: enemy.z },
  };
  emit(run, 'death', { ...run.death });
}

function enemyVoice(run, enemy, type, contactPoint) {
  const height = type === 'swing' ? 1.1 : ENEMIES[enemy.kind].height * 0.84;
  const position = contactPoint || { x: enemy.x, y: enemy.y + height, z: enemy.z };
  emit(run, type, { id: enemy.id, ...position, kind: enemy.kind, opening: enemy.opening });
}

function voiceCadence(run, enemy, gap) {
  const { time } = run;
  if (time < enemy.quietUntil && gap > 3) return;
  const band = gap <= 5 ? 0 : gap <= 12 ? 1 : 2;
  if (band < enemy.voiceBand) {
    enemy.nextVoice = Math.min(enemy.nextVoice, Math.max(time, enemy.lastVoice + 0.48));
    enemy.voiceBand = band;
  }
  if (gap > 12.65) enemy.voiceBand = 2;
  else if (gap > 5.65 && enemy.voiceBand === 0) enemy.voiceBand = 1;
  if (time < enemy.lastVoice + 0.48 || time < enemy.nextVoice) return;
  enemyVoice(run, enemy, 'voice');
  enemy.lastVoice = time;
  const variation = (enemy.voiceVariation + time * 0.53) % 1;
  enemy.nextVoice = time + (gap <= 5 ? 1.2 + variation * 0.4 : gap <= 12 ? 1.8 + variation * 0.8 : 2.3 + variation * 1.1);
}

function attack(run, enemy, gap, dt) {
  const p = run.player, shape = ENEMIES[enemy.kind];
  const toward = Math.atan2(p.x - enemy.x, enemy.z - p.z);
  const torso = { x: p.x, y: p.y + Math.min(1.17, p.eyeHeight * 0.73), z: p.z };
  const canReach = range => distance(enemy, p) < range && run.world.clear(eye(run.world, enemy, 1.02), torso);
  enemy.recover = Math.max(0, enemy.recover - dt);

  if (enemy.attackAge !== undefined) {
    const age = enemy.attackAge, windup = enemy.attackWindup;
    const contact = attackContact(enemy.kind);
    if (age < windup) {
      enemy.yaw += clamp(angleDelta(toward, enemy.yaw), -dt * 3.0, dt * 3.0);
      const power = Math.min(run.rules.speedLimit, shape.chaseSpeed * 0.85);
      if (age > windup * 0.58 && gap > 0.74 && Math.abs(angleDelta(toward, enemy.yaw)) < 0.52) {
        const stepX = Math.sin(enemy.yaw) * power * dt;
        const stepZ = -Math.cos(enemy.yaw) * power * dt;
        run.world.move(enemy, stepX, stepZ, shape.width * 0.83);
        enemy.y = run.world.height(enemy.x, enemy.z);
      }
    }
    enemy.attackAge = age + dt;
    enemy.windup = Math.max(0, windup - enemy.attackAge);
    if (age < windup && enemy.attackAge + 1e-9 >= windup) {
      enemy.attackAge = windup;
      enemy.windup = 0;
      const hands = animatedAnchors(enemy, shape.windup);
      const right = hands[12], left = hands[6];
      const reaches = (elbow, hand) => {
        const x = hand.x - elbow.x, z = hand.z - elbow.z;
        const t = clamp(((torso.x - elbow.x) * x + (torso.z - elbow.z) * z) / (x * x + z * z || 1), 0, 1);
        const arm = { x: elbow.x + t * x, z: elbow.z + t * z, y: elbow.y + t * (hand.y - elbow.y) };
        const body = { ...torso, y: clamp(arm.y, p.y + 0.69, torso.y) };
        return Math.hypot(arm.x - body.x, arm.y - body.y, arm.z - body.z) < 0.50 && run.world.clear(arm, body);
      };
      if (canReach(shape.reach + 0.48) && (reaches(hands[11], right) || reaches(hands[5], left))) hurt(run, enemy);
      enemyVoice(run, enemy, 'swing', distance(right, p) < distance(left, p) ? right : left);
    }
    if (enemy.attackAge >= windup / contact) {
      enemy.attackAge = undefined;
      enemy.attackFrom = null;
      enemy.recover = enemy.kind === 'brute' ? 0.65 : 0.28;
    }
    return true;
  }

  const triggerReach = shape.reach + (enemy.kind === 'shrieker' ? 0.54 : 0.36);
  if (enemy.recover <= 0 && run.nextAttack <= run.time && canReach(triggerReach)) {
    enemy.attackFrom = enemyMotion(enemy, shape.windup).filter(clip => clip[2] > 0);
    enemy.burstStart = enemy.burst = enemy.brakeUntil = 0;
    enemy.attackClip = enemy.ambushUntil > run.time ? 'Ambush' : 'Attack';
    enemy.attackWindup = shape.windup * (1.10 - .22 * pressure(run));
    enemy.attackAge = 0;
    enemy.windup = enemy.attackWindup;
    enemy.moveSpeed = enemy.stride = enemy.turnRate = 0;
    enemy.footing = enemy.plantLocks = null;
    run.nextAttack = run.time + 0.33;
    enemyVoice(run, enemy, 'windup');
    enemy.lastVoice = run.time;
    return true;
  }
  return false;
}

function navigate(run, e, tx, tz, dt, lamps) {
  const cfg = ENEMIES[e.kind], { time, world } = run;
  const arena = world.arena;
  const gap = distance(e,run.player);
  const heat = pressure(run);
  const room = run.arenaShift.room;
  const clear = gap < 11 && world.clearWalk(e,run.player,cfg.width);
  // Hush recoils once in a clear beam. Holding the light on it cannot
  // permanently pin it, and the pause telegraphs the following lunge.
  if (e.appearance === 'shambler-hush' && !e.freezeUntil && gap > 1.8 && gap < 7.5 &&
      lamps.some(beam => inBeam(world,beam,{x:e.x,y:e.y+1.02,z:e.z}))) {
    e.freezeUntil = time + .82;
    e.ambushUntil = e.freezeUntil + 2.1;
    e.stumble = 0;
  }
  if (time < e.freezeUntil) {
    e.moveSpeed = e.stride = 0;
    e.footing = e.plantLocks = null;
    return;
  }
  if (e.kind === 'shrieker' && time >= e.nextBurst && clear && gap > 3.4 && !e.stun && !e.recover) {
    e.burstStart = time + BURST_LOAD;
    e.burst = e.burstStart + BURST_RUN;
    e.brakeUntil = e.burst + BURST_BRAKE;
    e.nextBurst = e.brakeUntil + 5 - heat*3 + run.rng()*2;
    e.stumble = 0;
    enemyVoice(run,e,'shriek');
  }
  if (e.kind === 'shambler' && time >= e.nextCover && gap > 3 && gap < 7 && !clear) {
    const trailing = run.pacing.pattern === 'trail';
    e.coverUntil = time + (trailing ? 1.1 : .5) + run.rng() * (trailing ? 1.7 : .9);
    e.nextCover = time + 10;
    e.ambushUntil = e.coverUntil + 4;
  }
  e.hiding = e.coverUntil > time && !clear && gap > 2;
  if (e.hiding) {
    e.stride = e.moveSpeed = 0;
    e.plantLocks = e.footing = null;
    return;
  }
  const radius = cfg.width * 0.83;
  const inArenaDoorway = Boolean(arena && arena.faces.some(f => e.x * f.nx + e.z * f.nz > arena.apothem - 1.25));
  let stepTarget;
  if (arena) {
    const shiftVer = run.arenaShift?.version || 0;
    const navKey = `a:${Math.round(tx * 2)}:${Math.round(tz * 2)}:${shiftVer}`;
    if (!inArenaDoorway && world.clearWalk(e, { x: tx, z: tz }, radius)) {
      stepTarget = { x: tx, z: tz };
    } else if (e._path && e._path.key === navKey && time < e._path.until && distance(e, e._path.target) > 0.35) {
      stepTarget = e._path.target;
    } else {
      stepTarget = arena.findStep(e, { x: tx, z: tz }, radius);
      e._path = { key: navKey, target: stepTarget, until: time + 0.24 };
    }
  }

  // Weave only in an open lane. Commit to the normal straight, audible sprint.
  const weave = e.appearance === 'shrieker-scuttler' && clear && gap>2.8 && !burstPhase(e)
    ? .61*Math.sin(3.8*time+e.id) : 0;
  const desired = Math.atan2(stepTarget.x - e.x, e.z - stepTarget.z) + weave;
  let vx = Math.sin(desired), vz = -Math.cos(desired);
  const sepWeight = inArenaDoorway ? 0.20 : 1.15;
  for (const other of run.enemies) {
    if (other === e || other.dead) continue;
    const dx = e.x - other.x, dz = e.z - other.z, d = dx * dx + dz * dz;
    if (d > 0.001 && d < 0.92) {
      vx += dx * (0.92 - d) / Math.sqrt(d) * sepWeight;
      vz += dz * (0.92 - d) / Math.sqrt(d) * sepWeight;
    }
  }

  const targetAngle = Math.atan2(vx, -vz), look = e.kind === 'brute' ? 3.2 : 5.2;
  const turnDelta = clamp(angleDelta(targetAngle, e.yaw), -dt * look, dt * look);
  e.yaw += turnDelta;
  e.turnRate += (turnDelta / dt - e.turnRate) * (1 - Math.exp(-dt*12));

  const burst = burstPhase(e, time), isBurst = burst === 'Sprint';
  const phase = e.gait;
  const walk = GAITS[e.walk];
  const stepPace = 1 + walk.bounce * Math.sin(2 * phase) + walk.bias * Math.sin(phase);
  const progress = e.stumble > 0 ? 1 - e.stumble / e.stumbleDuration : 0;
  const stumblePace = progress > 0 ? 1 - 0.43 * Math.sin(Math.PI * progress) + 0.16 * Math.sin(2 * Math.PI * progress) : 1;

  const waveMult = e.waveSpeed || 1;
  const maxRunSpeed = run.rules.speedLimit * room.pace * (1 + heat*.77);
  const surge = e.ambushUntil > time ? (e.freezeUntil ? 1.49 : 1.23) : 1;
  const baseSpeed = cfg.chaseSpeed * run.rules.aggroScale * waveMult * room.pace * (1 + heat*.63);
  // Apply individual rhythm after limiting wave pressure so the entire
  // horde doesn't converge on one speed in late waves.
  // Ease off over the last few metres while the player is learning to
  // read footsteps. Keep the gait tied to actual distance travelled.
  const approach = e.opening ? .68 + .27 * clamp((gap - 2) / 5, 0, 1) : 1;
  const cruise = Math.min(baseSpeed, maxRunSpeed * .94) * surge * approach;
  const sprint = maxRunSpeed * (1.44 + .16*e.pace);
  const speedTarget = (isBurst ? sprint : cruise * e.pace * stepPace * stumblePace)
    * (e.slow > 0 ? 0.58 : 1) * (e.stun > 0 ? 0.45 : 1) * (e.recover > 0.32 ? 0.35 : 1);
  const previous = e.moveSpeed;
  const targetSpeed = Math.min(isBurst ? sprint : maxRunSpeed, burst === 'BurstLoad' ? 0.22 : burst === 'Brake' ? speedTarget * 0.66 : speedTarget);
  const speed = e.moveSpeed += clamp(targetSpeed - e.moveSpeed, -dt * 5.6, dt * (e.kind === 'brute' ? 2.6 : 5.4));
  if (previous < 0.13 && speed >= 0.13) e.startAge = 0;

  const oldX = e.x, oldZ = e.z;
  const allowAlcove = Boolean(arena);
  const turnAngles = inArenaDoorway ? [0, 0.35, -0.35, 0.72, -0.72, 1.15, -1.15] : [0, 0.59, -0.59, 1.15, -1.15, 1.72, -1.72, 2.22];
  const baseProbe = inArenaDoorway ? Math.max(0.32, speed * 0.24) : Math.max(0.64, speed * 0.44);
  for (const turn of turnAngles) {
    const vector = direction(e.yaw + turn * e.turnSide);
    if (world.blocks(e.x + vector.x * baseProbe, e.z + vector.z * baseProbe, radius + 0.05, allowAlcove)) continue;
    world.move(e, vector.x * dt * speed, vector.z * dt * speed, radius, allowAlcove);
    if (turn) e.yaw += clamp(turn * e.turnSide, -dt * look, dt * look);
    if (distance(e, { x: oldX, z: oldZ }) > 0.001) break;
  }

  const moved = Math.hypot(e.x - oldX, e.z - oldZ);
  e.stuck = moved < 0.001 ? e.stuck + dt : Math.max(0, e.stuck - dt * 3);
  if (e.stuck > 0.85) { e.turnSide *= -1; e.stuck = 0; }
  if (moved > 0.012 && !burst && time > e.nextStumble) {
    e.stumbleDuration = stumbleDuration(e.kind) * (1.17 - 0.19 * e.pace);
    e.stumble = e.stumbleDuration;
    e.nextStumble = time + 3.7 + run.rng() * 6.5;
  }
  e.stride = moved / dt;
  const running = isBurst || burst === 'Brake';
  const stride = running ? GAITS[SPRINTS[e.appearance]].stride : walk.stride;
  e.gait += moved * Math.PI * 2 / stride;
  const landed = offset => Math.floor(phase/(2*Math.PI)+offset) !== Math.floor(e.gait/(2*Math.PI)+offset);
  const right = landed(running ? .5 : walk.offset);
  if ((right || landed(0)) && gap < (e.opening ? 14 : 10) && time >= run.nextFootfall) {
    const drag = !running && walk.lift[Number(right)] < .055;
    emit(run, 'footfall', { x:e.x, y:e.y+.15, z:e.z, drag, pace:e.pace, kind:e.kind, opening:e.opening });
    run.nextFootfall = time + .085;
  }
  e.y = world.height(e.x, e.z);
  updateEnemyFooting(world, e, cfg.windup, distance(run.player, e));
}

function updateEnemies(run, dt, lamps) {
  const { player: p, time } = run;
  syncActiveRoster(run);
  if (time >= run.nextTacticsTick) {
    updateHordeTactics(run);
    run.nextTacticsTick = time + 0.30;
  }

  // Restrict ambient/threat vocalizations to ONLY the 4 closest living zombies.
  // When a closest zombie dies and a new survivor enters the top 4, immediately hand off voice cadence.
  const prevAudible = run.audibleIds || new Set();
  const audible = run.enemies
    .filter(e => !e.dead)
    .map(e => ({ e, id: e.id, gap: distance(e, p) }))
    .filter(entry => entry.gap <= (entry.e.opening && run.arenaSize === 'vast' ? 35 : 28))
    .sort((a, b) => a.gap - b.gap)
    .slice(0, 4);
  const voiceAllowed = new Set(audible.map(entry => entry.id));
  for (const entry of audible) {
    if (!prevAudible.has(entry.id)) {
      entry.e.nextVoice = Math.min(entry.e.nextVoice, time + 0.08);
    }
  }
  run.audibleIds = voiceAllowed;

  for (const e of run.enemies) {
    if (e.dead) continue;
    const gap = distance(e, p);

    e.stun = Math.max(0, e.stun - dt);
    e.slow = Math.max(0, e.slow - dt);
    e.stumble = Math.max(0, e.stumble - dt);
    e.poseTime = time;
    Object.assign(e.previousTransform, { x: e.x, y: e.y, z: e.z, yaw: e.yaw });
    e.startAge += dt;
    e.hitAge += dt;
    if (attack(run, e, gap, dt)) {
      if (run.status === 'dead') return;
      continue;
    }

    const nav = e.tactic || p;
    navigate(run, e, nav.x, nav.z, dt, lamps);
    if (!e.hiding && voiceAllowed.has(e.id)) voiceCadence(run, e, gap);
  }
}

export function inspectFlashlights(run, input) {
  const p = run.player;
  if (input.toggleLight) {
    if (!p.flashlight && p.battery <= 0) emit(run, 'light', { on: false, empty: true });
    else { p.flashlight = !p.flashlight; emit(run, 'light', { on: p.flashlight }); }
  }
  if (input.toggleBeam) {
    p.beam = beamCycle[p.beam] || 'wide';
    if (p.beam !== 'off') p.flashlight = true;
    emit(run, 'beam', { mode: p.beam });
  }
}

function lensSite(world, player, sites) {
  const facing = direction(player.yaw);
  const near = sites.filter(t => distance(t, player) > 1.5 && distance(t, player) < 5 &&
    world.clearWalk(player, t, .28));
  if (near.length) {
    return near.find(t => (t.x - player.x) * facing.x + (t.z - player.z) * facing.z >
      .45 * distance(t, player)) ?? near[0];
  }
  // At the perimeter the nearest tile centres may all be behind cover.
  // Search the walkable space between centres before falling back to a detour.
  for (const radius of [3.4, 2.5, 1.75]) {
    for (let i = 0; i < 24; i++) {
      const offset = direction(player.yaw + i * Math.PI / 12);
      const point = { x: player.x + offset.x * radius, z: player.z + offset.z * radius };
      if (!world.blocks(point.x, point.z, .32) && world.clearWalk(player, point, .28)) return point;
    }
  }
  return sites[0];
}

function supply(run) {
  const p = run.player;
  const recentLens = run.loot.some(item => item.kind === 'light' && !item.lost && run.time - item.born < 35);
  const available = availableUpgrades(run).filter(k => k !== 'light' || !recentLens);
  const kind = available.includes('light') ? 'light' :
    available.length ? available[Math.floor(run.rng()*available.length)] : p.armor ? 'ammo' : 'armor1';
  const sites = run.world.arena.openFloorPoints(run.world.arena.tiles.length)
    .filter(t => !run.world.blocks(t.x,t.z,.3));
  // The first lens must be discoverable even when the room is almost black.
  const reach = kind === 'light' ? 3.6 : 5;
  sites.sort((a,b) => Math.abs(distance(a,p)-reach) - Math.abs(distance(b,p)-reach));
  const site = kind === 'light' ? lensSite(run.world, p, sites) : sites[0];
  if (!site) return;
  setLoot(run,kind,site.x,site.z,undefined,24);
  emit(run,'supply',{x:site.x,y:.5,z:site.z,kind});
}

function openGates(run, count) {
  const { wave, pacing, time, world } = run;
  const doors = [];
  const forceRear = wave.frontDoorSpawns >= 2;
  const opening = nightTime(run) < 120;
  for (let i = 0; i < count; i++) {
    const id = pickSpawnDoor(run, doors, forceRear);
    doors.push(id);
    const face = world.arena.faces[id];
    const side = (run.rng() - .5) * .45, back = run.rng() * .4;
    const x = face.spawnX + face.tx * side + face.nx * back;
    const z = face.spawnZ + face.tz * side + face.nz * back;
    const { kind, appearance } = gateEnemy(run);
    const zombie = addEnemy(run, kind, x, z, { yaw: face.yaw, gate: true, appearance });
    zombie.opening = opening;
    if (opening || pacing.quiet) zombie.quietUntil = time + .95;
    wave.spawned++;
  }
  if (wave.spawned === wave.total) wave.reinforceAt = time + reinforcementDelay(run);
  wave.burstTimer = nextGap(run, count);
  // Preserve the first solo approach. Let a quick clear advance after the shift.
  if (wave.number === 1 && wave.spawned === 1) wave.burstTimer = Math.max(wave.burstTimer, 32 - time);
  emit(run, 'doorBurst', { count, wave: wave.number, doors, opening: opening || pacing.quiet });
  if (pacing.quiet) {
    pacing.quiet = false;
    run.nextRelief = Math.max(run.nextRelief, time + 4);
  }
}

function stepArenaState(run, dt) {
  const { world, player: p, wave, arenaShift } = run;
  const arena = world.arena;
  if (run.populate && !run.pacing.quiet && run.time >= run.nextRelief) {
    supply(run);
    run.nextRelief = run.time + 20 + run.rng()*8;
  }
  if (!arenaShift.warned && run.time >= arenaShift.nextAt - 3) {
    arenaShift.warned = true;
    emit(run, 'shiftWarning');
  }

  // 1) 30-second shifting floor cubes (never trapping player or any zombie)
  if (run.time + 1e-7 >= arenaShift.nextAt) {
    const occupants = [{ x: p.x, z: p.z, radius: 0.65 }];
    for (const e of run.enemies) {
      if (!e.dead) occupants.push({ x: e.x, z: e.z, radius: 0.55 });
    }
    const breach = run.ground.dig;
    if (breach) occupants.push({ x: breach.x, z: breach.z, radius: .55 });
    arenaShift.warned = false;
    const room = nextRoom(arenaShift, arenaShift.random);
    run.pacing.pattern = nextPattern(run);
    arena.shiftLayout(occupants, false, room.walls);
    // Rescue uncollected rewards when the floor closes beneath them.
    const open = arena.openFloorPoints(arena.tiles.length).filter(t => !arena.blocks(t.x,t.z,.35));
    for (const loot of run.loot) {
      if (arena.tileAt(loot.x,loot.z)?.targetHeight && open.length) {
        const tile = open.pop();
        loot.x = tile.x;
        loot.z = tile.z;
      }
    }
    arenaShift.version++;
    run.switches = placeSwitches(run);
    arenaShift.nextAt += ARENA_SHIFT_INTERVAL;
    for (const e of run.enemies) e._path = null;
    emit(run, 'earthShift', { x: p.x, y: p.y, z: p.z, version: arenaShift.version });
  }
  arenaShift.moving = arena.stepAnimation(dt);

  if (!run.populate || !wave) return;

  if (wave.intermission > 0) {
    wave.intermission = Math.max(0, wave.intermission - dt);
    if (!wave.intermission) {
      run.wave = newWave(wave.number + 1);
      emit(run, 'waveStart', { wave: run.wave.number, quiet: run.pacing.quiet });
    }
    return;
  }

  if (run.roster.some(e => e.dead)) {
    run.roster = run.roster.filter(e => !e.dead);
    // Overtime only penalizes a stalled wave. Give a player still making
    // progress time to find the last straggler before adding another group.
    if (wave.spawned === wave.total) wave.reinforceAt = run.time + reinforcementDelay(run);
  }
  const alive = run.roster.length;
  if (wave.spawned === wave.total && !alive) {
    run.enemies = [];
    spawnWaveRewards(run, wave.number);
    wave.intermission = restDuration(run);
    emit(run, 'waveClear', { wave: wave.number, nextWave: wave.number + 1, quiet: run.pacing.quiet });
    return;
  }

  // Decide group size at the gate so a delayed arrival can't bypass a
  // shift, first appearance or active limit. Do not bank missed groups.
  wave.burstTimer -= dt;
  if (wave.burstTimer > 1e-7) return;
  const space = gateLimit(run) - alive;
  if (space <= 0) return;
  if (wave.spawned === wave.total) {
    if (run.time < wave.reinforceAt) return;
    wave.total += Math.min(space, 1 + Math.floor(pressure(run) * 3));
  }
  openGates(run, Math.min(space, wave.total - wave.spawned, groupSize(run)));
}

export function stepRun(run, input = {}, dt = STEP) {
  run.events = [];
  if (run.status !== 'playing') return [];
  const p = run.player, world = run.world;
  run.time += dt;
  if (input.yaw !== undefined) p.yaw = input.yaw;
  if (input.eyeHeight !== undefined) p.eyeHeight = input.eyeHeight;
  p.protection = Math.max(0, p.protection - dt);
  p.cooldown = Math.max(0, p.cooldown - dt);
  if (p.body) {
    for (const key of Object.keys(p.body.cooldowns))
      p.body.cooldowns[key] = Math.max(0, p.body.cooldowns[key] - dt);
    if (p.reload && (!canLoad(p) || p.reload.weapon !== p.weapon)) p.reload = null;
  }

  if (p.reload) {
    p.reload.left -= dt;
    if (p.reload.left <= 0) {
      const need = magazineCapacity(p) - p.ammo;
      const takeRounds = Math.min(need, p.equippedReserve);
      p.ammo += takeRounds;
      p.equippedReserve -= takeRounds;
      p.reload = null;
      emit(run, 'reloaded', { weapon: p.weapon, ammo: p.ammo });
    }
  }

  if (input.reload && (!p.body || (input.bothTracked && !input.braced))) startReload(run);
  if (!p.body && (input.slot != null || input.cycleWeapon)) selectSlot(run, input.slot, input.cycleWeapon);
  inspectFlashlights(run, input);

  // Continuous infinite flashlight charge (never depletes; toggle on/off or wide/focus anytime)
  p.battery = 1;
  const activeLight = p.flashlight && p.beam !== 'off' && !input.lampUnavailable;

  stepArenaState(run, dt);

  const moveX = input.moveX || 0, moveZ = input.moveZ || 0;
  const length = Math.hypot(moveX, moveZ);
  const speed = input.walk ? 1.25 : 2.65 * (1 + p.upgrades.stride*.06);
  const oldX = p.x, oldZ = p.z;
  const dx = (length > 1 ? moveX / length : moveX) * speed * dt + (input.roomX || 0);
  const dz = (length > 1 ? moveZ / length : moveZ) * speed * dt + (input.roomZ || 0);
  if (dx || dz) {
    const moveRes = world.move(p, dx, dz, 0.27);
    if (moveRes.clipped && run.time >= p.lastWallBump) {
      p.lastWallBump = run.time + 0.45;
      emit(run, 'wallBump', { x: p.x, y: p.y, z: p.z });
    }
  }
  p.y = world.height(p.x, p.z);
  p.travelX = (p.x - oldX) / dt;
  p.travelZ = (p.z - oldZ) / dt;

  const moved = Math.hypot(p.x - oldX, p.z - oldZ);
  if (moved > 0.005) {
    p.stepTimer += moved;
    if (p.stepTimer >= 0.72) {
      p.stepTimer = 0;
      const running = !input.walk && moved / dt > 1.55;
      emit(run, 'step', { x: p.x, y: p.y, z: p.z, running });
    }
  }
  if (run.loot.length) run.loot = run.loot.filter(l => !l.lost && (l.kind in GUNS || run.time-l.born < 105)
    && (l.kind !== 'light' || p.upgrades.light < (run.populate ? lightLimit(nightTime(run)) : UPGRADES.light.cap)));

  stepGround(run);
  if (run.status === 'dead') return run.events;
  const usingPanel = stepCircuits(run, input);
  if (!input.fireHeld) run.panelHeld = false;
  if (usingPanel && input.fire) run.panelHeld = !!input.fireHeld;
  if (p.body) {
    // Physical triggers have separate clocks. The active selection used by
    // the HUD must not decide which controller generated a game action.
    const selected = p.weapon;
    for (const hand of HANDS) {
      const action = input.actions?.[hand], kind = p.body[hand];
      if (!isTool(kind) || !action?.aim || action.item !== kind || p.reload) continue;
      if (!action.click && !(action.down && kind === 'smg')) continue;
      p.weapon = kind;
      p.cooldown = p.body.cooldowns[kind] || 0;
      const start = run.events.length;
      shoot(run, action.aim);
      p.body.cooldowns[kind] = p.cooldown;
      for (let i = start; i < run.events.length; i++) {
        const e = run.events[i];
        if (e.type === 'shot' || e.type === 'dry') e.hand = hand;
      }
    }
    p.weapon = selected;
    p.cooldown = p.body.cooldowns[selected] || 0;
  } else if (!usingPanel && !run.panelHeld && (input.fire || (input.fireHeld && p.weapon === 'smg')) && !input.weaponUnavailable && input.aim) {
    shoot(run, input.aim);
  }

  takeLoot(run, p.body ? !!input.pickupHand && !input.braced : input.interact && !usingPanel, input.pickupHand);

  const head = eye(world, p, p.eyeHeight);
  run.beam = activeLight ? resolvePlayerBeam(run, input.lamp, head) : null;
  updateSignalFlares(run, dt);
  updateEnemies(run, dt, activeBeams(run));
  for (const corpse of run.corpses) corpse.fallAge = Math.min(1.5, corpse.fallAge + dt);
  return run.events;
}

export function inventorySnapshot(run) {
  const p = run.player;
  return {
    mode: run.mode,
    wave: run.wave?.number || 0,
    weapons: Object.entries(p.magazines).map(([k, mag]) => ({
      key: k,
      name: GUNS[k].name,
      equipped: p.body ? !!inHand(p.body, k) : p.weapon === k,
      ammo: mag,
      capacity: GUNS[k].capacities[p.upgrades.capacity],
    })),
    reserve: p.reserve,
    flares: p.flares,
    equippedReserve: p.equippedReserve,
    armor: p.armor,
    kills: p.kills,
    time: run.time,
    difficulty: run.rules.name,
    upgrades: Object.entries(UPGRADES).map(([k, u]) => ({
      key: k,
      name: u.name,
      level: p.upgrades[k],
      cap: u.cap,
    })),
  };
}

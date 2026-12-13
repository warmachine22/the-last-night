import { MAX_ACTIVE_ZOMBIES } from './horde.js';
import { CAST, nightTime, pressure } from './night.js';
import { clamp, random } from './world.js';

// Approximate arrival times for quick clears, rounded to a fresh 30 s room.
// Wave duration varies with player performance. These are testing presets.
const startSeconds = { 1: 0, 5: 240, 10: 510, 15: 810, 20: 1140, 25: 1470, 30: 1770, 35: 2100, 40: 2370 };
export const START_WAVES = Object.keys(startSeconds).map(Number);
export const startingWaveNumber = value => START_WAVES.includes(value) ? value : 1;
export const waveOffset = wave => startSeconds[startingWaveNumber(wave)];

// Time is difficulty time in seconds. Interpolate between these points so a
// clock threshold never releases a whole wave. Group limits are hard ceilings.
const stages = [
  // time, seconds between groups, live limit, group limit, runner weight, brute weight
  [   0, 15.0,  2, 1, .00, .00],
  [  60, 13.0,  3, 1, .00, .00],
  [ 110, 11.8,  4, 1, .04, .00],
  [ 180, 10.0,  5, 2, .12, .00],
  [ 300,  8.0,  7, 2, .19, .05],
  [ 480,  6.0,  9, 3, .24, .10],
  [ 720,  4.6, 11, 3, .29, .15],
  [1080,  3.2, 15, 4, .33, .19],
  [1500,  2.4, 18, 5, .36, .21],
  [2100,  1.9, 18, 5, .34, .23],
  [3000,  1.4, 18, 5, .36, .24],
];

export function paceAt(time) {
  let i = 0;
  while (i + 1 < stages.length && time >= stages[i + 1][0]) i++;
  const a = stages[i], b = stages[i + 1] ?? a;
  const t = (time - a[0]) / (b[0] - a[0] || 1);
  const mix = k => a[k] + t * (b[k] - a[k]);
  return { interval: mix(1), active: Math.floor(mix(2)), group: a[3], runner: mix(4), heavy: mix(5) };
}

// First eligible gate, including overtime. No asset is locked in the viewer.
export const debuts = {
  shambler: 0, 'shambler-alt': 0, 'shambler-hush': 72,
  shrieker: 135, 'shrieker-alt': 240, brute: 330,
  'shrieker-scuttler': 480, 'brute-alt': 660,
};
const introductions = Object.keys(debuts).filter(id => debuts[id] > 0);

export function createPacing(seed, offset = 0) {
  const draw = random(seed + ':pacing');
  return {
    draw, nextQuiet: offset ? 130 + 115 * draw() : 240 + 75 * draw(),
    quiet: false, pattern: offset ? null : 'hunt',
    debut: introductions.filter(id => debuts[id] <= offset).length,
    nextSpecial: 0, nextBrute: 0, consecutiveSpecials: 0,
  };
}

export function nextPattern(run) {
  const time = nightTime(run);
  const { pacing } = run;
  if (time + 1e-7 < 180) return 'hunt';
  const choices = ['hunt', 'trail'];
  if (time + 1e-7 >= 360) choices.push('crossing');
  if (time + 1e-7 >= 540) choices.push('pack');
  const available = choices.filter(p => p === 'hunt' || p !== pacing.pattern);
  return available[Math.floor(pacing.draw() * available.length)];
}

export function gateLimit(run) {
  const time = nightTime(run);
  const { player, arenaShift } = run;
  // Let the first lone arrival and the sound of the first shift breathe.
  if (time < 180 && (arenaShift.nextAt - run.time <= 4 || arenaShift.moving)) return 0;
  if (time >= 30 && time < 32) return 0;
  if (time < (player.upgrades.battery ? 36 : 39)) return 1;
  return Math.min(MAX_ACTIVE_ZOMBIES, paceAt(time).active);
}

export function nextGap(run, count) {
  const time = nightTime(run);
  const { arenaShift, pacing } = run;
  const pace = paceAt(time);
  const variation = .82 + pacing.draw() * .36;
  const room = 1 + (arenaShift.room.delay - 1) * Math.min(1, time / 480);
  // A trail is a series of footsteps following each other through one area.
  // Leave more space after a large group breaks through together.
  const spacing = pacing.pattern === 'trail' ? .68 : count >= 3 ? 1.18 : 1;
  const floor = time < 60 ? 11 : time < 120 ? 8 : time < 300 ? 6 : 1.1;
  // Fast clears shorten the next gap. A crowded room automatically
  // removes that pressure, without changing a successful hit.
  const space = run.roster.length <= count && time >= 42 ? .91 : 1;
  return Math.max(floor, pace.interval * variation * room * spacing * space);
}

export function groupSize(run) {
  const time = nightTime(run);
  const { pacing } = run;
  const id = introductions[pacing.debut];
  if (pacing.quiet || (id && time >= debuts[id]) || pacing.pattern === 'trail') return 1;
  const max = paceAt(time).group;
  if (pacing.pattern === 'crossing') return 2;
  if (pacing.pattern === 'pack') return max - Math.floor(pacing.draw() * 2);
  return 1 + Math.floor(pacing.draw() * max);
}

// Weights for ordinary draws. Special debuts, recovery time between them and
// a guaranteed shambler after two specials also shape the actual lineup.
export function familyWeights(time, room) {
  const pace = paceAt(time);
  const runner = time < debuts.shrieker ? 0 :
    clamp(pace.runner + room.runner * .48, .05, .45);
  const heavy = time < debuts.brute ? 0 :
    clamp(pace.heavy + room.heavy * .40, .03, Math.min(.30, .63 - runner));
  return { shambler: 1 - runner - heavy, shrieker: runner, brute: heavy };
}

export function gateEnemy(run) {
  const time = nightTime(run), p = run.pacing;
  const debut = introductions[p.debut];
  let kind = 'shambler', appearance;
  if (debut && time >= debuts[debut]) {
    appearance = debut;
    kind = debut.split('-')[0];
    p.debut++;
  } else if (time >= p.nextSpecial && p.consecutiveSpecials < 2) {
    const weights = familyWeights(time, run.arenaShift.room);
    const roll = p.draw();
    if (roll < weights.brute) {
      if (time >= p.nextBrute) kind = 'brute';
    } else if (roll < weights.brute + weights.shrieker) kind = 'shrieker';
  }
  if (kind === 'shambler') p.consecutiveSpecials = 0;
  else {
    p.consecutiveSpecials++;
    p.nextSpecial = time + (time < 300 ? 28 : time < 480 ? 12 : time < 720 ? 5 : 0);
    if (kind === 'brute') p.nextBrute = time + (time < 600 ? 32 : time < 1080 ? 10 : 3);
  }
  return { kind, appearance };
}

export function drawAppearance(cast, kind, time, debut) {
  const { bags, last, random: draw } = cast;
  if (debut || !bags[kind]?.length) {
    bags[kind] = Object.keys(CAST).filter(id => id.split('-')[0] === kind && time >= debuts[id]);
  }
  const pool = bags[kind].filter(id => id !== last[kind] || bags[kind].length === 1);
  const appearance = debut ?? pool[Math.floor(draw() * pool.length)];
  bags[kind].splice(bags[kind].indexOf(appearance), 1);
  last[kind] = appearance;
  return appearance;
}

// Quiet is earned only after the last living enemy is gone. If a shift is
// imminent, let its warning and wall sounds finish before the silence.
export function restDuration(run) {
  const { time, arenaShift, pacing } = run;
  const untilShift = arenaShift.nextAt - time;
  if (time < pacing.nextQuiet || (untilShift > 7 && untilShift < 17)) return 6;
  const prelude = untilShift <= 7 ? untilShift + 1.6 : arenaShift.moving ? 1.6 : 0;
  const duration = 12 + pacing.draw() * 5;
  const wait = prelude + (untilShift <= 7 ? duration : Math.min(duration, untilShift - prelude - 4));
  pacing.nextQuiet = time + wait + 130 + pacing.draw() * 115;
  pacing.quiet = true;
  return wait;
}

export function reinforcementDelay(run) {
  return 34 - 16 * pressure(run);
}

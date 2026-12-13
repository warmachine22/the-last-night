import { DEFAULT_POWER, powerProfile } from './flashlight.js';
import { BUILD } from './simulation.js';
import { startingWaveNumber } from './progression.js';
import { gunAngle } from './held-tools.js';
import { ARENA_SIZES, arenaSizeKey } from './difficulty.js';

const scoresKey = 'thelastnight.scores.v1';
const settingsKey = 'thelastnight.settings.v1';
const defaults = {
  leftHanded: false,
  sensitivity: 1,
  fov: 69,
  invertY: false,
  reducedFlashes: false,
  visibility: false,
  wristDisplay: true,
  laserDot: false,
  volume: 0.75,
  initials: 'YOU',
  gunPitch: 0,
  gunYaw: 0,
  arenaSize: 'grand',
  startingWave: 1,
  startingPower: DEFAULT_POWER,
};
let fallbackScores = [];

function read(key, otherwise) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : otherwise;
  } catch {
    return otherwise;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function initials(text) {
  return (
    String(text)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3) || 'YOU'
  );
}

export function loadSettings() {
  const value = read(settingsKey, {});
  const settings = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (typeof value?.[key] === typeof defaults[key]) settings[key] = value[key];
  }
  settings.sensitivity = Math.max(0.25, Math.min(3, settings.sensitivity));
  settings.fov = Math.round(Math.max(60, Math.min(85, settings.fov)));
  settings.startingWave = startingWaveNumber(settings.startingWave);
  settings.startingPower = powerProfile(settings.startingPower).level;
  settings.volume = Math.max(0, Math.min(1, settings.volume));
  settings.initials = initials(settings.initials);
  settings.gunPitch = gunAngle(settings.gunPitch);
  settings.gunYaw = gunAngle(settings.gunYaw);
  settings.arenaSize = Object.hasOwn(value ?? {}, 'mode') ? 'grand' : arenaSizeKey(settings.arenaSize);
  return settings;
}

export function saveSettings(settings) {
  write(settingsKey, settings);
}

export function formatTime(seconds) {
  const s = Math.floor(Math.max(0, seconds));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

export function rapidSeed() {
  return Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => n.toString(36)).join('-');
}

export const SCORE_BUCKETS = [
  ...Object.entries(ARENA_SIZES).map(([k, v]) => ['arena:' + k, 'Tight Space · ' + v.name]),
];

const bucketKey = (value) => 'arena:' + arenaSizeKey(String(value).replace(/^arena:/, ''));

function allScores() {
  const stored = read(scoresKey, []);
  const scores = new Map(
    (Array.isArray(stored) ? stored : [])
      .filter(
        (row) =>
          typeof row?.id === 'string' &&
          Number.isFinite(row.time) &&
          Number.isFinite(row.kills) &&
          typeof row.initials === 'string',
      )
      .map((row) => [row.id, row]),
  );
  for (const row of fallbackScores) scores.set(row.id, row);
  return [...scores.values()]
    .filter((row) => String(row.difficulty).startsWith('arena:'))
    .map((row) => ({ ...row, difficulty: bucketKey(row.difficulty) }));
}

export function listScores(bucket = 'grand') {
  const key = bucketKey(bucket);
  return allScores()
    .filter((row) => row.difficulty === key)
    .sort(compare)
    .slice(0, 10);
}

function compare(a, b) {
  return b.time - a.time || b.kills - a.kills || a.id.localeCompare(b.id);
}

export function recordRun(run, id, label) {
  if (run.startingWave > 1 || powerProfile(run.startingPower).testing) return { testing: true, saved: false, place: 0 };
  const bucket = bucketKey(run.arenaSize);
  const entry = {
    id,
    initials: initials(label),
    time: Math.floor(run.time * 100) / 100,
    kills: run.player.kills,
    headshots: run.player.headshots,
    wave: run.wave.number,
    shifts: run.arenaShift.version,
    seed: run.seed,
    startingPower: run.startingPower,
    version: BUILD,
    difficulty: bucket,
  };
  const scores = [...allScores().filter((row) => row.id !== id), entry].sort(compare);
  const validBuckets = SCORE_BUCKETS.map(([k]) => k);
  const records = validBuckets.flatMap((level) => scores.filter((row) => row.difficulty === level).slice(0, 10));
  fallbackScores = records;
  const old = read(scoresKey, []);
  const archive = Array.isArray(old) ? old.filter((r) => !String(r?.difficulty).startsWith('arena:')) : [];
  const saved = write(scoresKey, [...archive, ...records]);
  return {
    saved,
    place: records.filter((row) => row.difficulty === entry.difficulty).findIndex((row) => row.id === id) + 1,
  };
}

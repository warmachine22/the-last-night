import { DIG_TIME } from './encounters.js';
import { ramp } from './kinematics.js';
import { CAST } from './night.js';
import { GAITS, SPRINTS, WALKS } from './gaits.js';
import { ENEMIES } from './simulation.js';
import {
  attackContact,
  BURST_BRAKE,
  BURST_LOAD,
  BURST_RUN,
  enemyMotion,
  fallDuration,
  stumbleDuration,
} from './enemy-motion.js';

const notes = {
  shambler: 'Drags one foot and reaches with a single hand. It can wait out of sight, then lunge around a corner.',
  'shambler-alt': 'Swings its shoulders with each heavy step. Watch for a sudden lunge when it comes out of cover.',
  'shambler-hush':
    'Creeps forward with its hands under its chin. Your light can freeze it once, just before it lunges.',
  shrieker: 'Alternates between bounding strides and a staggering run. A shriek gives away its next sprint.',
  'shrieker-alt':
    'Reaches with both arms as it closes in. After a warning cry, it rushes forward with one arm leading.',
  'shrieker-scuttler': 'Weaves low across open ground. When it shrieks, it commits to a straight pounce.',
  brute: 'Hauls its weight from side to side and sometimes drags a leg. Slow to swing, with a long reach.',
  'brute-alt':
    'Marches upright with high, heavy steps. Its armored skull and long reach make close encounters dangerous.',
};

const directions = ['Front', 'Back', 'Left', 'Right'];

export const specimens = Object.entries(CAST).map(([appearance, name]) => {
  const kind = appearance.split('-')[0];
  const walks = WALKS[appearance];
  const clips = walks.map((id) => [id, (id === 'Creep' ? 'Sneak · ' : 'Walk · ') + id]);
  if (appearance === 'shambler') clips.push(['Emerge', 'The Buried · Emerge']);
  if (kind === 'shrieker') {
    const sprint = SPRINTS[appearance];
    clips.push(['Burst', 'Full burst · ' + sprint], [sprint, 'Run · ' + sprint]);
  }
  clips.push(['Idle', 'Idle'], ['Attack', 'Attack']);
  if (kind === 'shambler') {
    if (appearance !== 'shambler-hush') clips.push(['Cover', 'Take cover']);
    clips.push(['Ambush', 'Ambush · Lunge']);
  }
  clips.push(['Start', 'First step'], ['TurnL', 'Turn left'], ['TurnR', 'Turn right'], ['Stumble', 'Stumble']);
  for (const action of ['Hit', 'Fall']) {
    for (const dir of directions) clips.push([action + dir, action + ' · ' + dir]);
  }
  return { appearance, name, kind, notes: notes[appearance], stats: ENEMIES[kind], walks, clips };
});

const burstLength = BURST_LOAD + BURST_RUN + BURST_BRAKE + 0.6;
const sprintSpeed = 2.8;
export function previewDuration({ kind, appearance, walks, stats }, action) {
  if (walks.includes(action)) return GAITS[action].stride / (stats.chaseSpeed * GAITS[action].speed);
  if (action === SPRINTS[appearance]) return GAITS[action].stride / sprintSpeed;
  if (action === 'Attack' || action === 'Ambush') return stats.windup / attackContact(kind) + 0.45;
  if (action === 'Emerge') return DIG_TIME + 1.25;
  if (action === 'Burst') return burstLength;
  if (action === 'Stumble') return stumbleDuration(kind) + 0.85;
  if (action === 'Start') return 1.85;
  if (action.startsWith('Fall')) return fallDuration(kind) + 0.97;
  if (action.startsWith('Hit')) return 1.25;
  if (action === 'Idle' || action === 'Cover') return 1 / 0.49;
  return GAITS[walks[0]].stride / (stats.chaseSpeed * GAITS[walks[0]].speed);
}

// Drive the same blend states as a live enemy, in place and without a run.
// Brief actions include their recovery or a hold so the result stays visible.
export function previewEnemy(specimen, action, time) {
  const { appearance, kind, stats, walks } = specimen;
  const walk = walks.includes(action) ? action : walks[0];
  const style = GAITS[walk];
  const stride = stats.chaseSpeed * style.speed;
  const e = { kind, appearance, walk, poseTime: time, gait: (time * Math.PI * 2 * stride) / style.stride, stride };
  if (walks.includes(action)) return e;
  const clock = time % previewDuration(specimen, action);
  if (action === 'Emerge') {
    // The preview adds a short retreat so repeated viewings loop smoothly.
    e.emerging = Math.min(1, clock / DIG_TIME);
    e.retreat = ramp(clock, DIG_TIME, DIG_TIME + 1.25);
    e.gait = 0;
    return e;
  }
  if (action === SPRINTS[appearance]) {
    // Let a tester isolate the running cycle without the wind-up and stop.
    e.burstStart = -1;
    e.burst = Infinity;
    e.gait = (time * Math.PI * 2 * sprintSpeed) / GAITS[action].stride;
  } else if (action === 'Idle' || action === 'Cover') {
    e.stride = e.gait = 0;
    e.hiding = action === 'Cover';
  } else if (action === 'Burst') {
    const bursts = Math.floor(time / burstLength);
    e.burstStart = bursts * burstLength + BURST_LOAD;
    e.burst = e.burstStart + BURST_RUN;
    e.brakeUntil = e.burst + BURST_BRAKE;
    const sprintStride = GAITS[SPRINTS[appearance]].stride;
    const running = bursts * BURST_RUN + Math.max(0, Math.min(BURST_RUN, time - e.burstStart));
    e.gait =
      Math.PI * 2 * ((running * sprintSpeed) / sprintStride + ((e.poseTime - running) * stride) / style.stride);
  } else if (action === 'Ambush' || action === 'Attack') {
    e.attackAge = clock;
    e.attackClip = action;
    e.gait = e.stride = 0;
  } else if (action.startsWith('Fall')) {
    e.gait = 0;
    e.fallFrom = enemyMotion(e, stats.windup);
    e.fallAge = clock;
    e.hitFrom = action.slice(4);
  } else if (directions.some((dir) => action === 'Hit' + dir)) {
    e.hitAge = clock;
    e.hitFrom = action.slice(3);
  } else if (action === 'Stumble') {
    e.stumbleDuration = stumbleDuration(kind);
    e.stumble = e.stumbleDuration - clock;
  } else if (action === 'Start') {
    e.startAge = clock;
    const period = previewDuration(specimen, action);
    const cycles = Math.round(((period - 0.36) * stride) / style.stride);
    const speed = cycles / (period - 0.36);
    const distance = (x) => x * x * x * (1 - x * 0.5);
    const phase =
      clock < 0.36
        ? 0.36 * speed * distance(clock / 0.36)
        : clock > period - 0.36
          ? cycles - 0.36 * speed * distance((period - clock) / 0.36)
          : speed * (clock - 0.18);
    e.gait = phase * Math.PI * 2;
    e.stride = speed * style.stride * ramp(clock, 0, 0.36) * (1 - ramp(clock, period - 0.36, period));
  } else if (action === 'TurnR' || action === 'TurnL') {
    e.turnRate = (kind === 'brute' ? 3.2 : 5.2) * (action === 'TurnR' ? 1 : -1);
  }
  return e;
}

import { CAST } from './night.js';
import { GAITS, SPRINTS, WALKS } from './gaits.js';
import { ENEMIES } from './simulation.js';
import { attackContact, BURST_BRAKE, BURST_LOAD, BURST_RUN, enemyMotion } from './enemy-motion.js';

const notes = {
  shambler: 'Drags one foot and reaches with a single hand. It can wait out of sight, then lunge around a corner.',
  'shambler-alt': 'Swings its shoulders with each heavy step. Watch for a sudden lunge when it comes out of cover.',
  'shambler-hush': 'Creeps forward with its hands under its chin. Your light can freeze it once, just before it lunges.',
  shrieker: 'Alternates between bounding strides and a staggering run. A shriek gives away its next sprint.',
  'shrieker-alt': 'Reaches with both arms as it closes in. After a warning cry, it rushes forward with one arm leading.',
  'shrieker-scuttler': 'Weaves low across open ground. When it shrieks, it commits to a straight pounce.',
  brute: 'Hauls its weight from side to side and sometimes drags a leg. Slow to swing, with a long reach.',
  'brute-alt': 'Marches upright with high, heavy steps. Its armored skull and long reach make close encounters dangerous.',
};

const directions = ['Front', 'Back', 'Left', 'Right'];

export const specimens = Object.entries(CAST).map(([appearance, name]) => {
  const kind = appearance.split('-')[0];
  const walks = WALKS[appearance];
  const clips = walks.map(id => [id, 'Walk · ' + id]);
  if (kind === 'shrieker') clips.push(['Burst', 'Burst · ' + (SPRINTS[appearance] || 'Sprint')]);
  clips.push(['Idle', 'Idle'], ['Attack', 'Attack']);
  if (kind === 'shambler') {
    if (appearance !== 'shambler-hush') clips.push(['Cover', 'Take cover']);
    clips.push(['Ambush', 'Ambush']);
  }
  clips.push(['Start', 'First step'], ['TurnL', 'Turn left'], ['TurnR', 'Turn right'], ['Stumble', 'Stumble']);
  for (const action of ['Hit', 'Fall']) {
    for (const dir of directions) clips.push([action + dir, action + ' · ' + dir]);
  }
  return { appearance, name, kind, notes: notes[appearance], stats: ENEMIES[kind], walks, clips };
});

// Drive the same blend states as a live enemy, in place and without a run.
// Brief actions include their recovery or a hold so the result stays visible.
export function previewEnemy(specimen, action, time) {
  const { appearance, kind, stats, walks } = specimen;
  const walk = walks.includes(action) ? action : walks[0];
  const style = GAITS[walk];
  const stride = stats.chaseSpeed * style.speed;
  const e = { kind, appearance, walk, poseTime: time, gait: time * Math.PI * 2 * stride / style.stride, stride };
  if (walks.includes(action)) return e;
  if (action === 'Idle' || action === 'Cover') {
    e.stride = e.gait = 0;
    e.hiding = action === 'Cover';
  } else if (action === 'Burst') {
    const cycle = BURST_LOAD + BURST_RUN + BURST_BRAKE + .6;
    const bursts = Math.floor(time / cycle);
    e.burstStart = bursts * cycle + BURST_LOAD;
    e.burst = e.burstStart + BURST_RUN;
    e.brakeUntil = e.burst + BURST_BRAKE;
    const sprintStride = GAITS[SPRINTS[appearance]]?.stride ?? 1.95 * stats.height / ENEMIES.shambler.height;
    const running = bursts * BURST_RUN + Math.max(0, Math.min(BURST_RUN, time - e.burstStart));
    e.gait = Math.PI * 2 * (running * 2.8 / sprintStride + (e.poseTime - running) * stride / style.stride);
  } else if (action === 'Ambush' || action === 'Attack') {
    e.attackAge = time % (stats.windup / attackContact(kind) + .45);
    e.attackClip = action;
    e.gait = e.stride = 0;
  } else if (action.startsWith('Fall')) {
    e.gait = 0;
    e.fallFrom = enemyMotion(e, stats.windup);
    e.fallAge = time % 2.65;
    e.hitFrom = action.slice(4);
  } else if (directions.some(dir => action === 'Hit' + dir)) {
    e.hitAge = time % 1.25;
    e.hitFrom = action.slice(3);
  } else if (action === 'Stumble') {
    e.stumbleDuration = { brute: .92, shrieker: .49, shambler: .75 }[kind];
    e.stumble = e.stumbleDuration - time % (e.stumbleDuration + .85);
  } else if (action === 'Start') {
    e.startAge = time % 1.5;
    e.gait = e.startAge * Math.PI * 2 * stride / style.stride;
    e.stride = Math.min(stride, e.startAge * (kind === 'brute' ? 2.6 : 5.4));
  } else if (action === 'TurnR' || action === 'TurnL') {
    e.turnRate = (kind === 'brute' ? 3.2 : 5.2) * (action === 'TurnR' ? 1 : -1);
  }
  return e;
}

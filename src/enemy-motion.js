import { angleDelta, clamp } from './world.js';
import { ENEMY_RIGS } from './enemy-rigs.js';
import { GAITS, keyframe, SPRINTS, WALKS } from './gaits.js';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

export const HIT_SEGMENTS = [
  [0, 1, 'head', 'head'], [2, 3, 'body', 'body'],
  [4, 5, 'arm', 'arm'], [5, 6, 'arm', 'arm'], [7, 8, 'leg', 'leftLeg'], [8, 9, 'leg', 'leftLeg'],
  [10, 11, 'arm', 'arm'], [11, 12, 'arm', 'arm'], [13, 14, 'leg', 'rightLeg'], [14, 15, 'leg', 'rightLeg'],
];

const tau = Math.PI * 2;
const unitScale = new Vector3(1, 1, 1);
const cache = new WeakMap(), decoded = new WeakMap();
export const attackContact = kind => ENEMY_RIGS[kind].contact;
export const hitRadii = kind => ENEMY_RIGS[kind].radii;
export const BURST_LOAD = .30;
export const BURST_RUN = 1.06;
export const BURST_BRAKE = .46;
const ease = progress => {
  const t = clamp(progress, 0, 1);
  return t * t * (3 - 2 * t);
};

export function burstPhase(enemy, time = enemy.poseTime) {
  if (enemy.kind !== 'shrieker') return null;
  if (time < enemy.burstStart) return 'BurstLoad';
  if (time < enemy.burst) return 'Sprint';
  if (time < enemy.brakeUntil) return 'Brake';
  return null;
}

export function interpolateEnemyTransform(enemy, alpha, position) {
  const from = enemy.previousTransform || enemy;
  position.set(from.x + (enemy.x - from.x) * alpha, from.y + (enemy.y - from.y) * alpha,
    from.z + (enemy.z - from.z) * alpha);
  return from.yaw + angleDelta(enemy.yaw, from.yaw) * alpha;
}

export function attackDirection(enemy, ray) {
  const front = -Math.sin(enemy.yaw)*ray.x + Math.cos(enemy.yaw)*ray.z;
  const side = Math.cos(enemy.yaw)*ray.x + Math.sin(enemy.yaw)*ray.z;
  return Math.abs(front) >= Math.abs(side) ? (front >= 0 ? 'Front' : 'Back') : (side >= 0 ? 'Left' : 'Right');
}

export function enemyMotion(enemy, windup) {
  const { kind } = enemy;
  const t = enemy.poseTime ?? 0, cycle = (enemy.gait / tau) % 1;
  if (enemy.fallAge !== undefined) {
    const weight = clamp(enemy.fallAge / .16, 0, 1);
    return [...(enemy.fallFrom || []).map(([name, phase, blend]) => [name, phase, blend * (1-weight)]),
      ['Fall' + (enemy.hitFrom || 'Front'), clamp(enemy.fallAge / (kind === 'brute' ? 1.46 : 1.21), 0, 1),
        enemy.fallFrom ? weight : 1]];
  }
  // Low actors settle into the current step. Blending to the upright idle
  // at every turn or flashlight pause would pull their heads up abruptly.
  const low = enemy.walk === 'Scramble' || enemy.walk === 'Creep';
  const idle = low ? [enemy.walk,cycle,1] : [enemy.hiding ? 'Cover' : 'Idle', (t * .49 + (enemy.id ?? 0)*.37) % 1, 1];
  if (enemy.attackAge !== undefined) {
    const phase = enemy.attackAge * attackContact(kind) / (enemy.attackWindup ?? windup);
    const weight = ease(Math.min(phase * 13, (1 - phase) * 6));
    const entry = enemy.attackFrom ? 1 - ease(enemy.attackAge / .18) : 0;
    const incoming = enemy.attackFrom || [];
    return [[idle[0], idle[1], (1 - weight) * (1 - entry)],
      ...incoming.map(([name, at, blend]) => [name, at, blend * entry * (1 - weight)]),
      [enemy.attackClip || 'Attack', clamp(phase, 0, 1), weight]];
  }
  const speed = enemy.stride ?? 0;
  const walk = low ? 1 : ease(speed / .45);
  let base = [[idle[0], idle[1], 1 - walk], [enemy.walk || 'Walk', cycle, walk]];
  const phase = burstPhase(enemy, t);
  const sprint = SPRINTS[enemy.appearance] || 'Sprint';
  if (phase === 'BurstLoad') {
    const progress = 1 - (enemy.burstStart - t) / BURST_LOAD;
    const weight = ease(progress / .66);
    base = [...base.map(([name, at, blend]) => [name, at, blend * (1 - weight)]), [phase, progress, weight]];
  } else if (phase === 'Sprint') {
    const weight = ease((t - enemy.burstStart) / .15);
    base = [['BurstLoad', 1, 1 - weight], [sprint, cycle, weight]];
  } else if (phase === 'Brake') {
    const progress = 1 - (enemy.brakeUntil - t) / BURST_BRAKE;
    const weight = ease(progress / .42);
    const release = ease((progress - .50) / .5);
    base = [[sprint, cycle, 1 - weight], [phase, progress, weight * (1 - release)],
      ...base.map(([name, at, blend]) => [name, at, blend * weight * release])];
  }
  if (low && phase) {
    // Retain the crouch through the sprint warning and braking poses.
    const clip = base.find(([name]) => name === 'BurstLoad' || name === 'Brake');
    if (clip) {
      const hold = clip[2]*.67;
      clip[2] -= hold;
      base.push([enemy.walk,cycle,hold]);
    }
  }
  const additions = [];
  if (!phase && enemy.stumble > 0) {
    const phase = clamp(1 - enemy.stumble / enemy.stumbleDuration, 0, 1);
    additions.push(['Stumble', phase, Math.sin(phase * Math.PI) ** .56]);
  } else if (!phase && speed > .12 && Math.abs(enemy.turnRate ?? 0) > 1.5) {
    additions.push([enemy.turnRate > 0 ? 'TurnR' : 'TurnL', cycle, clamp((Math.abs(enemy.turnRate)-1.5)*.14, 0, .40)]);
  } else if (!phase && enemy.startAge < .19) {
    const phase = enemy.startAge / .19;
    additions.push(['Start', phase, .36 * Math.sin(Math.PI * phase)]);
  }
  if (enemy.hitAge < .29)
    additions.push(['Hit' + (enemy.hitFrom || 'Front'), enemy.hitAge / .29, .83 * Math.sin(Math.PI * enemy.hitAge / .29)**.55]);
  if (low) for (const clip of additions) clip[2] *= clip[0].startsWith('Turn') ? .18 : .42;
  const scale = additions.reduce((total, clip) => total * (1 - clip[2]), 1);
  const totalWeight = additions.reduce((total, clip) => total + clip[2], 0);
  for (const clip of additions) clip[2] *= (1 - scale) / (totalWeight || 1);
  return [...base.map(([name, at, weight]) => [name, at, weight * scale]), ...additions];
}

function samples(clip) {
  if (decoded.has(clip)) return decoded.get(clip);
  const bytes = Uint8Array.from(atob(clip.samples), char => char.charCodeAt(0));
  const values = new Int16Array(bytes.buffer);
  decoded.set(clip, values);
  return values;
}

export function solvedEnemyPose(enemy, windup, correct = true) {
  const rig = ENEMY_RIGS[enemy.kind];
  const motion = enemyMotion(enemy, windup).filter(clip => clip[2] > 0);
  const feet = correct ? enemy.footing : null;
  const signature = (enemy.appearance ? enemy.appearance + '/' + enemy.poseTime + '/' : '') + motion.map(clip => clip.join('/')).join(':') + (feet ? '/' + feet.flat().join(',') : '');
  let solved = cache.get(enemy);
  if (solved?.signature === signature) return solved;
  const size = rig.bones.length;
  if (!solved) {
    solved = { rig, joints: Array.from({length:size}, () => ({
      position: new Vector3(), rotation: new Quaternion(), matrix: new Matrix4(),
    })) };
    cache.set(enemy, solved);
  }
  const t=enemy.poseTime || 0, g=enemy.gait, id=enemy.id ?? 0;
  const breath = Math.sin(t*(2.55 + .18*(id%7)) + id);
  const twitch = Math.pow(Math.max(0,Math.sin(t*(2.1 + .17*(id%9)) + id)),12);
  const firstRotation = new Quaternion(), q0 = new Quaternion(), q1 = new Quaternion();
  const blend = motion.map(([name, phase, weight]) => {
    const clip = rig.clips[name], frame = clamp(phase,0,1) * clip.frames;
    const from = Math.floor(frame);
    return { data:samples(clip), from:from*size*7, to:Math.min(clip.frames,from+1)*size*7, fraction:frame-from, weight };
  });
  for (let i=0; i<size; i++) {
    const joint = solved.joints[i], offset = i*7;
    let x=0, y=0, z=0, rx=0, ry=0, rz=0, rw=0;
    for (let j=0; j<blend.length; j++) {
      const { data, from, to, fraction, weight } = blend[j], a=from+offset, b=to+offset;
      x += (data[a] + (data[b]-data[a])*fraction)*weight;
      y += (data[a+1] + (data[b+1]-data[a+1])*fraction)*weight;
      z += (data[a+2] + (data[b+2]-data[a+2])*fraction)*weight;
      q0.set(data[a+3],data[a+4],data[a+5],data[a+6]).normalize();
      q1.set(data[b+3],data[b+4],data[b+5],data[b+6]).normalize();
      q0.slerp(q1,fraction);
      if (j===0) firstRotation.copy(q0);
      const signed = firstRotation.dot(q0) < 0 ? -weight : weight;
      rx+=q0.x*signed; ry+=q0.y*signed; rz+=q0.z*signed; rw+=q0.w*signed;
    }
    joint.position.set(x*.0001,y*.0001,z*.0001);
    joint.rotation.set(rx,ry,rz,rw).normalize();
    // Secondary motion is part of the solved pose so collision follows the visible head.
    if (enemy.appearance && enemy.fallAge === undefined) {
      const weight = enemy.attackAge === undefined ? 1 : .16;
      const rotate = (x,y,z) => joint.rotation.multiply(q0.set(x*weight,y*weight,z*weight,1).normalize());
      switch (rig.bones[i]) {
        case 'Head':
          rotate(.035*breath-.095*twitch, .074*Math.sin(t*1.71+id), .13*twitch + .045*Math.sin(g));
          break;
        case 'Jaw': rotate(.06*breath+(enemy.kind==='shrieker' ? .11 :0),0,0); break;
        case 'Spine': rotate(.021*breath, .026*Math.sin(g), .019*breath); break;
      }
    }
    joint.matrix.compose(joint.position,joint.rotation,unitScale);
    const parent = rig.parents[i];
    if (parent >= 0) joint.matrix.premultiply(solved.joints[parent].matrix);
  }
  if (feet) for (const [i, offset] of feet.entries()) {
    if (offset) fitLeg(solved, i ? 'R' : 'L', offset);
  }
  solved.signature = signature;
  return solved;
}

function fitLeg({rig,joints}, side, offset, plant = null) {
  const [hip,knee,ankle] = ['Thigh','Shin','Foot'].map(part => rig.bones.indexOf(part+side));
  const top=joints[hip], lower=joints[knee], foot=joints[ankle];
  const start=new Vector3().setFromMatrixPosition(top.matrix);
  const middle=new Vector3().setFromMatrixPosition(lower.matrix);
  const end=new Vector3().setFromMatrixPosition(foot.matrix);
  const oldUpper=middle.clone().sub(start), oldLower=end.clone().sub(middle);
  const footRotation=new Quaternion().setFromRotationMatrix(foot.matrix);
  const target=plant ?? end.clone().add(new Vector3(...offset).clampLength(0,.15));
  const line=target.sub(start), upperLength=oldUpper.length(), lowerLength=oldLower.length();
  if (line.lengthSq()<.001) return;
  const distance=clamp(line.length(),Math.abs(upperLength-lowerLength)+.002,upperLength+lowerLength-.003);
  line.normalize();
  // Authored steps bend towards a forward knee pole. Live corrections keep
  // the clip's knee direction even when the foot slides past the hip.
  const legPlane=plant ? new Vector3(side==='L' ? -.14 : .14,0,1) : oldUpper.clone();
  legPlane.addScaledVector(line,-legPlane.dot(line)).normalize();
  if (legPlane.lengthSq()<.5) return;
  const along=(distance*distance+upperLength*upperLength-lowerLength*lowerLength)/(2*distance);
  const bent=legPlane.multiplyScalar(Math.sqrt(Math.max(0,upperLength*upperLength-along*along))).addScaledVector(line,along);
  const shinVector=line.multiplyScalar(distance).sub(bent);
  const rotate=(original, direction, joint) => new Quaternion().setFromUnitVectors(original.normalize(),direction.clone().normalize())
    .multiply(new Quaternion().setFromRotationMatrix(joint.matrix));
  const upperRotation=rotate(oldUpper,bent,top), lowerRotation=rotate(oldLower,shinVector,lower);
  function setRotation(index, worldRotation) {
    const joint=joints[index], parent=joints[rig.parents[index]];
    joint.rotation.setFromRotationMatrix(parent.matrix).invert().multiply(worldRotation).normalize();
    joint.matrix.compose(joint.position,joint.rotation,unitScale).premultiply(parent.matrix);
  }
  setRotation(hip,upperRotation);
  setRotation(knee,lowerRotation);
  setRotation(ankle,footRotation);
}

export function updateEnemyFooting(world, enemy, windup, gap) {
  if (gap>12 || enemy.stride<.14 || enemy.attackAge!==undefined || enemy.stumble>0 || enemy.hitAge<.29 ||
      burstPhase(enemy)) {
    enemy.footing=null;
    enemy.plantLocks=null;
    return;
  }
  const turn=Math.cos(enemy.yaw), cross=Math.sin(enemy.yaw);
  const phase=(enemy.gait/tau)%1, walk=GAITS[enemy.walk];
  const {rig,joints}=solvedEnemyPose(enemy,windup,false);
  enemy.plantLocks ||= [null,null];
  enemy.footing = ['L','R'].map((side,i) => {
    const fraction=(phase+(i ? walk?.offset ?? .5 : 0))%1;
    const stance=walk?.stance[i] ?? .6;
    if (fraction>=stance) { enemy.plantLocks[i]=null; return null; }
    const ankle=new Vector3().setFromMatrixPosition(joints[rig.bones.indexOf('Foot'+side)].matrix);
    const x=enemy.x-turn*ankle.x+cross*ankle.z, z=enemy.z-cross*ankle.x-turn*ankle.z;
    let lock=enemy.plantLocks[i];
    if (!lock || fraction<lock.fraction) lock=enemy.plantLocks[i]={x,z};
    lock.fraction=fraction;
    const blend=clamp(Math.min(fraction/.10,(stance-fraction)/.12),0,1)*Math.min(1,enemy.stride/.43);
    const dx=lock.x-x, dz=lock.z-z;
    const dy=world.height(lock.x,lock.z)-enemy.y;
    return [(-turn*dx-cross*dz)*blend,dy*blend,(cross*dx-turn*dz)*blend];
  });
}

export function animatedAnchors(enemy, windup, count = 16) {
  const solved = solvedEnemyPose(enemy, windup);
  const c = Math.cos(enemy.yaw), s = Math.sin(enemy.yaw), position = new Vector3();
  return solved.rig.anchors.slice(0,count).map(([joint,x,y,z]) => {
    const at = position.set(x,y,z).applyMatrix4(solved.joints[joint].matrix);
    return { x:enemy.x-c*at.x+s*at.z, y:enemy.y+at.y, z:enemy.z-s*at.x-c*at.z };
  });
}

// Compile each authored cycle once into the existing compact clip format.
// The pose blender, attack transitions, hit volumes and renderer all sample
// the same data. No extra skeleton, draw or per-frame IK pass is needed.
function compileWalk(kind, name) {
  const pose = solvedEnemyPose({kind, gait:0, stride:1}, 1, false);
  const {rig, joints} = pose, walk = GAITS[name];
  const frames = 32, clip = {frames};
  const data = new Int16Array((frames+1)*joints.length*7);
  const scale = joints[rig.bones.indexOf('ShinL')].position.y / .42;
  const width = Math.abs(joints[rig.bones.indexOf('ThighL')].position.x);
  const q = new Quaternion(), angles = new Euler();
  // Author in model coordinates, store rotations local to each parent.
  function orient(bone, pitch, yaw = 0, roll = 0) {
    const i = rig.bones.indexOf(bone), joint = joints[i], parent = joints[rig.parents[i]];
    q.setFromEuler(angles.set(pitch,yaw,roll,'ZYX'));
    if (parent) joint.rotation.setFromRotationMatrix(parent.matrix).invert().multiply(q);
    else joint.rotation.copy(q);
    joint.matrix.compose(joint.position,q,unitScale);
    if (parent) joint.matrix.setPosition(joint.position.clone().applyMatrix4(parent.matrix));
  }
  for (let frame=0; frame<frames; frame++) {
    const cycle=frame/frames, angle=cycle*tau;
    const {height,shift,lean,roll,twist,headTilt,left,right}=keyframe(name,angle);
    joints[0].position.set(shift*scale,height*scale,0);
    orient('Hips', .04, -.52*twist, -.11*Math.cos(angle));
    orient('Spine',lean,twist,roll);
    orient('Neck',.62*lean,.48*twist,.74*roll);
    orient('Head',.23*lean+.055*Math.sin(2*angle-.6),-.25*twist,headTilt+.32*roll);
    for (const i of [0,1]) {
      const side=i?'R':'L', sign=i?1:-1;
      const [reach,bend,spread,curl=0] = i?right:left;
      orient('Arm'+side, Math.PI-reach, sign*.15, sign*spread);
      orient('Fore'+side, Math.PI-reach-bend, -sign*curl, sign*.04);
      orient('Hand'+side, Math.PI-reach-bend+.35+.15*Math.sin(angle+.5), -sign*curl, sign*.12);
      const phase=(cycle+(i?walk.offset:0))%1, stance=walk.stance[i];
      const swing=Math.max(0,(phase-stance)/(1-stance));
      const lift=Math.sin(Math.PI*swing)**2;
      // Constant rearward travel relative to the hip during stance exactly
      // cancels forward motion. Ease back through the air during recovery.
      const z=walk.stride*(stance*.5-phase+ease(swing));
      const x=sign*(width+.018+(.025+Math.abs(shift)*.42)*lift);
      const y=.105*scale+walk.lift[i]*lift;
      orient('Thigh'+side, Math.PI);
      orient('Shin'+side, Math.PI);
      orient('Foot'+side, 1.70+.32*lift*Math.cos(Math.PI*swing), sign*.09);
      fitLeg(pose,side,null,new Vector3(x,y,z));
    }
    let index=frame*joints.length*7;
    for (const {position,rotation} of joints) {
      for (const v of position) data[index++]=Math.round(v*1e4);
      for (const v of rotation) data[index++]=Math.round(v*32767);
    }
  }
  const size=joints.length*7;
  data.copyWithin(frames*size,0,size);
  decoded.set(clip,data);
  rig.clips[name]=clip;
}

for (const [model, names] of Object.entries(WALKS)) {
  const kind=model.split('-')[0];
  for (const name of [...names, SPRINTS[model]]) {
    if (name && !ENEMY_RIGS[kind].clips[name]) compileWalk(kind,name);
  }
}

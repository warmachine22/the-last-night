import { distance } from './world.js';

function assignFlankTarget(world, e, p, chaserRank, sameLineAhead) {
  const d = distance(e, p);
  // Once close inside lethal ambush range, commit straight to the player
  if (d < 2.35 || (chaserRank < 1 && !sameLineAhead)) {
    return { role: 'pursuit', x: p.x, z: p.z };
  }

  const side = e.flankSide || (e.id % 2 === 0 ? 1 : -1);
  const baseAngle = Math.atan2(e.z - p.z, e.x - p.x);
  const arcSpread = chaserRank >= 4 ? 1.85 : 1.15; // rear wrap or wide 65-105 deg lateral flank
  const standOff = Math.min(4.8, Math.max(2.3, d * 0.68));

  for (const trySide of [side, -side]) {
    for (const distScale of [1, 0.72, 1.3]) {
      const ang = baseAngle + trySide * arcSpread;
      const fx = p.x + Math.cos(ang) * standOff * distScale;
      const fz = p.z + Math.sin(ang) * standOff * distScale;
      if (!world.blocks(fx, fz, 0.34)) {
        return { role: 'flank', x: fx, z: fz };
      }
    }
  }

  return { role: 'pursuit', x: p.x, z: p.z };
}

export function updateHordeTactics(run) {
  const { player: p, world } = run;
  const arena = world.arena;


  // Gather active pursuers sorted closest -> furthest to detect queues & pack flanking
  const chasers = [];
  for (const e of run.enemies) {
    if (e.dead) continue;
    {
      if (!e.flankSide) e.flankSide = e.id % 2 === 0 ? 1 : -1;
      const dx = p.x - e.x, dz = p.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      chasers.push({ e, d, ux: dx / d, uz: dz / d });
    }
  }
  chasers.sort((a, b) => a.d - b.d);

  const packSize = chasers.length;
  const directKeep = [];
  for (let i = 0; i < chasers.length; i++) {
    const item = chasers[i];
    const { e } = item;
    const targetGoal = p;
    const sameLineAhead = directKeep.some(front =>
      Math.hypot(front.e.x - e.x, front.e.z - e.z) < 3.6 && (front.ux * item.ux + front.uz * item.uz) > 0.78);

    const crossing = run.pacing.pattern === 'crossing' || run.arenaShift.room.name === 'Isolation';
    const direct = run.pacing.pattern === 'pack' ? 3 : crossing ? 1 : 2;
    const shouldFlank = (packSize >= direct + 1 && i >= direct) || sameLineAhead;
    if (shouldFlank) {
      const inAlcove = arena && arena.faces.some(f => e.x * f.nx + e.z * f.nz > arena.apothem - 0.5);
      e.tactic = inAlcove
        ? { role: 'pursuit', x: targetGoal.x, z: targetGoal.z }
        : assignFlankTarget(world, e, targetGoal, i, sameLineAhead);
    } else {
      directKeep.push(item);
      e.tactic = { role: 'pursuit', x: targetGoal.x, z: targetGoal.z };
    }
  }
}

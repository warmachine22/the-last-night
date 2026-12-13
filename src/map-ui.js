import { inventorySnapshot, UPGRADES } from './simulation.js';
import { formatTime } from './records.js';

export function drawFieldMapAndInventory(ctx, width, height, run, showHint = true) {
  const snap = inventorySnapshot(run);
  const room = run.arenaShift.room;
  const left = 44,
    right = Math.round(width * 0.56);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0c0d0ef9';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#dc3021';
  ctx.fillRect(0, 0, width, 6);

  const label = (text, x, y, color, size, max = width - x - left) => {
    ctx.fillStyle = color;
    ctx.font = 'bold ' + size + 'px monospace';
    ctx.fillText(text, x, y, max);
  };
  const white = '#ede8df',
    red = '#ff6955',
    gray = '#bbb5af';
  label('SURVIVAL KIT', left, 62, white, 36);
  label(formatTime(snap.time) + '  /  ' + snap.kills + ' KILLS', right, 60, white, 26);
  label('WAVE ' + snap.wave + '  /  ' + room.name.toUpperCase(), left, 103, red, 21);
  label('SHIFT IN ' + Math.ceil(run.arenaShift.nextAt - run.time) + 's', right, 103, red, 21);
  ctx.fillStyle = '#3e3c39';
  ctx.fillRect(left, 128, width - left * 2, 2);
  label('EQUIPMENT', left, 168, white, 22);
  label('RUN UPGRADES', right, 168, white, 22);
  for (const [i, item] of snap.weapons.entries()) {
    const y = 205 + i * 33;
    const color = item.equipped ? '#ffca86' : gray;
    label((item.equipped ? '▶ ' : '  ') + item.name, left, y, color, 21);
    label(item.ammo + '/' + item.capacity, right - 122, y, color, 21);
  }
  label(snap.reserve + ' RESERVE   /   ' + snap.flares + ' FLARES', left, 392, white, 20);
  label(snap.armor ? '◆  ARMOR READY' : '◇  NO ARMOR', left, 425, gray, 20);
  for (const [i, item] of snap.upgrades.entries()) {
    const y = 205 + i * 32;
    const color = item.level ? UPGRADES[item.key].color : '#898582';
    label(item.name, right, y, color, 20, width - right - 120);
    const value = item.level + '/' + item.cap;
    label(value, width - 100, y, color, 20);
  }
  label('POWER ' + run.startingPower + '   /   ' + run.player.beamMode.toUpperCase() + '   /   ' + Math.ceil(run.player.battery * 100) + '%', left, 460, '#8fe0ca', 20);
  if (showHint) label(room.hint, left, height - 46, gray, 22);
}

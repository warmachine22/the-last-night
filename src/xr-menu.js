import { HANDS, slots, inHand, otherHand, isTool } from './body.js';
import { ARENA_SIZES } from './difficulty.js';
import { drawFieldMapAndInventory } from './map-ui.js';
import { formatTime } from './records.js';
import { START_WAVES } from './progression.js';
import { GUNS, initialLight, lightName, MAX_LENS_UPGRADES, OPTICS } from './simulation.js';

// Canvas pixels are also the pointer hit coordinates. All pages use the same
// physical panel, including when a setting changes or a submenu opens.
export const WIDTH = 1024, HEIGHT = 597;
const paper = '#f7f1e7', muted = '#c3c8ca', red = '#ff7869', mint = '#8ae5ce';
const switches = [
  ['wristDisplay', 'Wrist display'], ['leftHanded', 'Start left-handed'],
  ['visibility', 'Brighter night'], ['reducedFlashes', 'Reduced flashes'],
  ['laserDot', 'Laser dot'],
];

export function menuLayout(page, state) {
  const { settings: s, run, tracked, weaponTracked, versionLabel, pauseReason, deathMessage, resultRank } = state;
  const buttons = [], labels = [];
  const label = (text, x, y, size, color = paper, max = WIDTH - x - 44, font = 'bold sans-serif') =>
    labels.push({ text, x, y, size, color, max, font });
  const button = (id, text, x, y, w, h = 65, style = '') =>
    buttons.push({ id, text, x, y, w, h, style });
  const pair = (y, a, b) => {
    button(a[0], a[1], 44, y, 460, 78, a[2]);
    button(b[0], b[1], 520, y, 460, 78, b[2]);
  };
  const title = text => label(text, 44, 56, 43);
  const note = text => label(text, 44, 553, 24, muted);
  const testWave = s.startingWave > 1;
  const level = initialLight(s.startingLight, s.startingWave), lens = OPTICS[level];
  const waveButton = (x, w) => button('waves', 'Starting wave   /   ' + s.startingWave + '   ›', x, 23, w, 61,
    testWave ? 'selected' : '');
  const lightChoices = y => {
    label(testWave ? 'Test light · 4+' : lens.testDecay ? 'Test only · Unranked' : 'Starting light',
      44, y + 16, 25, testWave || lens.testDecay ? red : paper, 260);
    label(lens.wide + ' m wide  /  ' + lens.focus + ' m focus', 44, y + 48, 20, muted, 258);
    OPTICS.forEach((_, i) => button('light:' + i, lightName(i), 316 + i * 112, y, 104, 65,
      testWave && i < MAX_LENS_UPGRADES ? 'disabled' : level === i ? 'selected' : ''));
  };
  const stats = () => label(formatTime(run.time) + '   /   Wave ' + run.wave.number + '   /   ' +
    run.player.kills + ' kills   /   ' + run.rules.name, 44, 155, 28, mint);
  switch (page) {
    case 'menu':
      label('BLACKWATER   /   STANDING VR', 48, 64, 25, red, 600, 'bold monospace');
      label(versionLabel, 830, 64, 27, paper, 155, 'bold monospace');
      label('THE LAST NIGHT', 44, 157, 86, paper, 690, 'Anton, sans-serif');
      label(ARENA_SIZES[s.arenaSize].name + '    /    Flashlight ' + lightName(level), 48, 245, 29);
      label(testWave ? 'Wave ' + s.startingWave + '   /   Full gear   /   Unranked test'
        : 'Search walls for switches. Hear digging? Move away.', 48, 290, 26, testWave ? mint : muted);
      button('start', tracked ? 'Start run' : 'Connect both controllers', 44, 339, 490, 81, tracked ? 'primary' : 'disabled');
      button('exit', 'Exit VR', 550, 339, 250, 81);
      button('settings', 'Settings', 44, 435, 370, 76);
      button('viewer', 'Zombie viewer', 430, 435, 370, 76);
      button('controls', 'Controls', 816, 435, 164, 76);
      note('Point with either controller and press its trigger.    Y pauses a run.');
      break;
    case 'settings':
      title('Settings');
      waveButton(316, 460);
      button('back', 'Done', 792, 23, 188, 61, 'primary');
      lightChoices(99);
      label('Arena size', 44, 209, 26);
      Object.entries(ARENA_SIZES).forEach(([key, size], i) =>
        button('size:' + key, size.diameter + ' m', 346 + i * 129, 176, 119, 65, s.arenaSize === key ? 'selected' : ''));
      for (const [i, [key, text]] of switches.entries()) {
        button('toggle:' + key, text, 44 + (i % 2) * 476, 263 + Math.floor(i / 2) * 76,
          460, 65, s[key] ? 'on' : 'off');
      }
      button('angle', 'Gun angle   ›', 520, 415, 460);
      label('Volume   ' + Math.round(s.volume * 100) + '%', 44, 536, 27);
      button('volume:-1', '−', 346, 503, 105, 65, s.volume <= 0 ? 'disabled' : '');
      button('volumeAt', '', 459, 503, 408, 65, 'slider');
      button('volume:1', '+', 875, 503, 105, 65, s.volume >= 1 ? 'disabled' : '');
      break;
    case 'waves':
      title('Starting wave');
      button('back', 'Back', 792, 23, 188, 61, 'primary');
      label('Choose a wave for the next run. Wave 1 restores the normal start.', 44, 116, 26, muted);
      START_WAVES.forEach((wave, i) => {
        button('wave:' + wave, wave === 1 ? '1  /  Normal' : 'Wave ' + wave,
          44 + i % 3 * 316, 158 + Math.floor(i / 3) * 97, 302, 84, wave === s.startingWave ? 'selected' : '');
      });
      label('Waves 5–40 are unranked tests.', 44, 493, 27, mint);
      label('All five weapons, full ammo, armor and at least a Level 4 flashlight.', 44, 540, 24, paper);
      break;
    case 'paused':
      title('Paused');
      label(pauseReason, 44, 111, 26, muted);
      stats();
      pair(212, ['resume', weaponTracked ? 'Resume' : 'Reconnect controller', weaponTracked ? 'primary' : 'disabled'], ['settings', 'Settings']);
      pair(306, ['kit', 'Survival kit'], ['angle', 'Gun angle']);
      pair(400, ['exit', 'Exit VR'], ['end', 'End run', 'danger']);
      button('gear', 'Body slots', 44, 494, 460, 70);
      button('controls', 'Controls', 520, 494, 460, 70);
      break;
    case 'controls': {
      title('Standing controls');
      button('back', 'Back', 792, 23, 188, 61, 'primary');
      const lines = [
        ['Grip', 'Tap at a slot to draw or return gear. Either hand works.'],
        ['Hips', 'Left · Flare gun      /      Right · Pistol'],
        ['Shoulders', 'Left · Shotgun      /      Right · Carbine      /      Chest · SMG'],
        ['Flashlight', 'B moves it to your head or a free hand. X cycles the beam.'],
        ['Clip light', 'Bring hands close. Tap grip on the light or empty hand.'],
        ['Trigger', 'Use the item in that hand or activate a wall switch.'],
        ['Pick up', 'Tap grip with an empty hand near floor gear.'],
        ['Reload', 'A needs a free hand. Release the support grip first.'],
        ['Move / turn', 'Left stick / right stick. Stay inside your play area.'],
        ['Pause', 'Y opens the menu. Body slots lets you manage both hands.'],
      ];
      lines.forEach(([a,b],i) => {
        label(a, 44, 126+i*47, 25, mint, 187);
        label(b, 245, 126+i*47, 25, paper, 734);
      });
      break;
    }
    case 'gear': {
      const body = run.player.body;
      title('Body slots');
      button('back', 'Back', 792, 23, 188, 61, 'primary');
      if (!body) break;
      label('Choose the hand to draw or put away each item.', 44, 103, 23, muted);
      let y = 133;
      for (const [id, name] of Object.entries(slots)) {
        const owner = inHand(body, id), owned = Object.hasOwn(run.player.magazines,id);
        label(name, 44, y+31, 23, muted, 192);
        label(owned ? GUNS[id].name : 'Empty', 249, y+31, 24, owned ? paper : muted, 225);
        for (const [i,h] of HANDS.entries()) {
          const current = owner === h;
          const disabled = !owned || (!current && (owner || body[h]));
          button(h+':'+id, (current ? 'Stow ' : 'Draw ') + h, 494+i*250, y, 235, 60,
            current ? 'selected' : disabled ? 'disabled' : '');
        }
        y += 66;
      }
      const held = inHand(body, 'lamp');
      const status = held ? held + ' hand' : body.mount === 'head' ? 'head' : GUNS[body.mount].name;
      label('Light  /  ' + status, 44, 508, 24, mint, 432);
      const hand = held || inHand(body, body.mount);
      const canClip = hand && (held ? isTool(body[otherHand(hand)]) : !body[otherHand(hand)]);
      const canMove = body.mount === 'head' ? !body.left || !body.right : hand;
      button('head', body.mount === 'head' ? 'To hand' : 'To head', 494, 477, 235, 62, canMove ? '' : 'disabled');
      button((held || otherHand(hand))+':clip', held ? 'Clip light' : 'Unclip light', 744, 477, 235, 62, canClip ? '' : 'disabled');
      label('A clipped light goes dark while its item is stowed.',44,566,21,muted);
      break;
    }
    case 'end':
      title('End this run?');
      label('You will return to the title without a score.', 44, 111, 26, muted);
      stats();
      pair(306, ['back', 'Cancel', 'primary'], ['home', 'End run', 'danger']);
      break;
    case 'map':
      pair(483, ['back', 'Pause menu'], ['resume', 'Resume', weaponTracked ? 'primary' : 'disabled']);
      break;
    case 'angle':
      title('Gun angle');
      label('The yellow ring shows the current alignment.', 44, 116, 26, muted);
      for (const [i, key] of ['gunPitch', 'gunYaw'].entries()) {
        const x = 44 + 476 * i;
        button(key + ':-1', '−', x, 367, 100, 72);
        label((i ? 'Yaw  ' : 'Pitch  ') + s[key] + '°', x + 145, 403, 28);
        button(key + ':1', '+', x + 360, 367, 100, 72);
      }
      pair(465, ['reset', 'Reset'], ['back', 'Done', 'primary']);
      break;
    case 'results':
      title('Night over');
      waveButton(520, 460);
      label(deathMessage, 44, 111, 26, muted);
      stats();
      label((run.startingWave > 1 ? 'From wave ' + run.startingWave + '   /   ' : '') + lightName(run.startingLight) + '   /   ' + resultRank + 'Seed ' + run.seed, 44, 200, 23, muted);
      lightChoices(249);
      pair(351, ['start', tracked ? 'New run' : 'Connect both controllers', tracked ? 'primary' : 'disabled'],
        ['rematch', 'Same seed', tracked ? '' : 'disabled']);
      pair(445, ['inspect', 'Look around'], ['home', 'Main menu']);
      break;
  }
  return { page, labels, buttons };
}

export function menuHit(layout, x, y) {
  const target = layout.buttons.find(b => b.style !== 'disabled' && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  if (target?.style === 'slider') {
    const fraction = (x - target.x - 19) / (target.w - 38);
    return 'volumeAt:' + Math.round(Math.min(1, Math.max(0, fraction)) * 20);
  }
  return target?.id;
}

export function paintMenu(ctx, layout, state, cover, hovered) {
  const { page, buttons, labels } = layout;
  ctx.save();
  if (page === 'map') {
    drawFieldMapAndInventory(ctx, WIDTH, HEIGHT, state.run, false);
  } else {
    ctx.fillStyle = '#101416';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (page === 'menu' && cover.naturalWidth) {
      ctx.drawImage(cover, 0, 0, WIDTH, HEIGHT);
      const shade = ctx.createLinearGradient(0, 0, WIDTH, 0);
      shade.addColorStop(0, '#080b0efc');
      shade.addColorStop(.5, '#080b0edb');
      shade.addColorStop(1, '#080b0e30');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
    ctx.fillStyle = '#ed4936';
    ctx.fillRect(0, 0, WIDTH, 7);
  }
  if (page === 'settings') {
    ctx.fillStyle = '#343f44';
    ctx.fillRect(44, 250, 936, 2);
  }
  ctx.textBaseline = 'middle';
  for (const item of labels) {
    ctx.font = item.font.replace(/(sans-serif|monospace|Anton)/, item.size + 'px $1');
    ctx.fillStyle = item.color;
    ctx.fillText(item.text, item.x, item.y, item.max);
  }
  for (const { id, text, x, y, w, h, style } of buttons) {
    if (style === 'slider') {
      const volume = state.settings.volume;
      const start = x + 19, length = w - 38, middle = y + h/2;
      ctx.fillStyle = '#435057';
      ctx.fillRect(start, middle - 6, length, 12);
      ctx.fillStyle = mint;
      ctx.fillRect(start, middle - 6, length * volume, 12);
      ctx.fillStyle = hovered.includes(id) ? '#ffffff' : mint;
      ctx.beginPath();
      ctx.arc(start + length * volume, middle, hovered.includes(id) ? 17 : 13, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    const hot = hovered.includes(id), active = style === 'selected' || style === 'on';
    const toggle = style === 'on' || style === 'off';
    const primary = style === 'primary';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 9);
    ctx.fillStyle = primary ? (hot ? '#e24433' : '#c43728') :
      active ? (hot ? '#216a5b' : '#19463e') : hot ? '#435861' : '#222b30';
    ctx.fill();
    ctx.strokeStyle = hot ? '#ffffff' : primary ? '#ff7e6d' : active ? mint : '#526065';
    ctx.lineWidth = hot ? 4 : 2;
    ctx.stroke();
    ctx.fillStyle = style === 'disabled' ? '#90999c' : style === 'danger' ? red : paper;
    ctx.font = 'bold ' + (id.startsWith('light:') ? 23 : w < 110 ? 40 : w < 200 ? 26 : 29) + 'px sans-serif';
    ctx.textAlign = toggle ? 'left' : 'center';
    ctx.fillText(text, toggle ? x + 22 : x + w / 2, y + h / 2 + 1, w - (toggle ? 125 : 22));
    if (toggle) {
      ctx.textAlign = 'right';
      ctx.font = 'bold 25px monospace';
      ctx.fillStyle = active ? mint : muted;
      ctx.fillText(active ? 'ON' : 'OFF', x + w - 23, y + h / 2 + 1);
    }
  }
  ctx.restore();
}

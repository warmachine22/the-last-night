import { OUTFITS } from './night.js';
import { previewDuration, specimens } from './specimens.js';
import { createViewerStage } from './viewer-stage.js';

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const count = (i, total) => pad(i + 1) + ' / ' + pad(total);
const colors = ['Spruce', 'Rust', 'Slate', 'Ochre', 'Khaki', 'Charcoal'];
const attributes = stats => [
  ['Base HP', stats.hp], ['Chase', stats.chaseSpeed + ' m/s'],
  ['Reach', stats.reach + ' m'], ['Windup', stats.windup.toFixed(2) + ' s'],
];

function drawCard(map, specimen, index, clip, outfit, paused, speed) {
  const c = map.image.getContext('2d');
  c.fillStyle = '#0c1012';
  c.fillRect(0, 0, 896, 896);
  c.fillStyle = '#ef4537';
  c.fillRect(0, 0, 896, 8);
  function line(y, text, font = '32px sans-serif', color = '#f1eee8') {
    c.font = font;
    c.fillStyle = color;
    c.fillText(text, 50, y, 796);
  }
  const accent = '#ff695b';
  line(75, 'ZOMBIE VIEWER    /    ' + count(index, specimens.length), '32px monospace', accent);
  line(181, specimen.name.toUpperCase(), '92px Anton, sans-serif');
  line(236, specimen.kind.toUpperCase(), 'bold 33px monospace', accent);
  let row = '', y = 295;
  c.font = '32px sans-serif';
  for (const word of specimen.notes.split(' ')) {
    if (c.measureText(row + word).width > 788) {
      line(y, row);
      row = '';
      y += 39;
    }
    row += word + ' ';
  }
  line(y, row);
  const stats = attributes(specimen.stats).map(([key, value]) => key + '  ' + value);
  line(441, stats.slice(0, 2).join('     /     '), '31px monospace');
  line(486, stats.slice(2).join('    /    '), '31px monospace');
  line(560, count(clip, specimen.clips.length) + '    ' + specimen.clips[clip][1], 'bold 38px monospace', accent);
  line(610, 'Outfit  ' + colors[outfit] + '     /     ' + (paused ? 'Paused' : speed + '×'));
  line(693, 'X   Next zombie       A   Next animation', '31px monospace');
  line(742, 'Y   Outfit            B   Main menu', '31px monospace');
  line(791, 'Trigger   Play / pause    Grip   Speed', '30px monospace');
  line(840, 'L  Browse    R  Rotate / scrub time', '30px monospace');
  map.needsUpdate = true;
}

export function createViewer(art, close) {
  const dropdown = $('viewer-clip');
  const drag = $('viewer-drag');
  const timeline = $('viewer-time');
  let duration;
  const speeds = [...document.querySelectorAll('[data-speed]')];
  let stage, panel, specimen, index, clip, outfit, time, paused, speed, angle, zoom, stickHeld, dirty;
  const swatches = OUTFITS.map(([fabric], i) => {
    const button = document.createElement('button');
    button.style.setProperty('--fabric', '#' + fabric.toString(16).padStart(6, '0'));
    button.title = colors[i];
    button.setAttribute('aria-label', colors[i]);
    button.onclick = () => { outfit = i; refresh(); };
    $('viewer-outfits').append(button);
    return button;
  });

  function resize() {
    dirty = true;
    if (!panel && !$('viewer').hidden)
      stage.resize($('viewer-stage').getBoundingClientRect(), specimen, dropdown.value, zoom);
  }

  function refresh() {
    stage.outfit(specimen, outfit);
    if (panel) return drawCard(panel, specimen, index, clip, outfit, paused, speed);
    dropdown.selectedIndex = clip;
    $('clip-number').textContent = count(clip, specimen.clips.length);
    $('outfit-name').textContent = colors[outfit];
    swatches.forEach((button, i) => button.setAttribute('aria-pressed', i === outfit));
    speeds.forEach(button => button.setAttribute('aria-pressed', +button.dataset.speed === speed));
    $('viewer-play').querySelector('span').textContent = paused ? 'Play' : 'Pause';
    const icon = $('viewer-play').querySelector('path');
    icon.setAttribute('d', paused ? 'M5 4v16l14-8Z' : 'M6 4v16m12-16v16');
    icon.setAttribute('stroke-width', paused ? 2 : 5);
    icon.setAttribute('fill', paused ? 'currentColor' : 'none');
    $('viewer-zoom').setAttribute('aria-pressed', zoom);
    $('viewer-zoom').querySelector('span').textContent = zoom ? 'Full body' : 'Close-up';
    $('viewer-zoom').querySelector('path').setAttribute('d', 'm15 15 6 6M7 10h6' + (zoom ? '' : 'm-3-3v6'));
    resize();
  }

  function animation(number, progress = 0) {
    clip = (number + specimen.clips.length) % specimen.clips.length;
    duration = previewDuration(specimen, specimen.clips[clip][0]);
    time = duration * progress;
    refresh();
  }

  function select(number) {
    const current = specimen?.clips[clip]?.[0];
    const walking = specimen?.walks.includes(current);
    index = (number + specimens.length) % specimens.length;
    specimen = specimens[index];
    stage.select(specimen, pad(index + 1));
    if (!panel) {
      $('viewer-kind').textContent = specimen.kind;
      $('viewer-number').textContent = count(index, specimens.length);
      $('viewer-name').textContent = specimen.name;
      $('viewer-notes').textContent = specimen.notes;
      $('viewer-stats').replaceChildren(...attributes(specimen.stats).map(([title, value]) => {
        const group = document.createElement('div');
        const term = document.createElement('dt'), detail = document.createElement('dd');
        term.textContent = title;
        detail.textContent = value;
        group.append(term, detail);
        return group;
      }));
      dropdown.replaceChildren(...specimen.clips.map(([id, label]) => new Option(label, id)));
    }
    // Keep comparable actions selected when stepping through the cast.
    const match = walking ? 0 : specimen.clips.findIndex(([id]) => id === current);
    animation(Math.max(0,match), paused && match >= 0 ? (time % duration)/duration : 0);
  }

  function open(sample) {
    stage ??= createViewerStage(art);
    panel = stage.enter(sample);
    specimen = null;
    angle = panel ? .24 : -.21;
    speed = 1;
    paused = zoom = stickHeld = false;
    outfit = 0;
    select(0);
    if (!panel) {
      $('viewer-details').scrollTop = 0;
      $('viewer-exit').focus({ preventScroll: true });
    }
  }

  function toggle() { paused = !paused; refresh(); }
  function seek(at) {
    // Preserve the current stride and secondary motion on later loops.
    const start = time - time % duration;
    time = start + Math.max(0, Math.min(at, duration-.0001));
    if (!paused) toggle();
    dirty = true;
  }
  timeline.oninput = () => seek(duration * timeline.valueAsNumber / 1000);
  $('viewer-replay').onclick = () => { time = 0; paused = false; refresh(); };
  $('viewer-exit').onclick = close;
  $('viewer-prev').onclick = () => select(index - 1);
  $('viewer-next').onclick = () => select(index + 1);
  $('clip-prev').onclick = () => animation(clip - 1);
  $('clip-next').onclick = () => animation(clip + 1);
  dropdown.onchange = () => animation(dropdown.selectedIndex);
  $('viewer-play').onclick = toggle;
  for (const button of speeds) button.onclick = () => { speed = +button.dataset.speed; refresh(); };
  $('viewer-zoom').onclick = () => { zoom = !zoom; refresh(); };
  $('viewer-rotate').onclick = () => { angle += Math.PI / 4; dirty = true; };
  let startX, startAngle;
  drag.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    startX = e.clientX;
    startAngle = angle;
    drag.setPointerCapture(e.pointerId);
  };
  drag.onpointermove = e => {
    if (!drag.hasPointerCapture(e.pointerId)) return;
    angle = startAngle + (e.clientX - startX) * .012;
    dirty = true;
  };
  window.addEventListener('resize', resize);

  function keydown(e) {
    if (e.code === 'Escape') return close();
    if (e.target === dropdown && !['Comma','Period'].includes(e.code)) return;
    if (e.target === timeline && e.code.startsWith('Arrow')) return;
    switch (e.code) {
      case 'Comma': seek(time % duration - 1/60); break;
      case 'Period': seek(time % duration + 1/60); break;
      case 'ArrowLeft': select(index - 1); break;
      case 'ArrowRight': select(index + 1); break;
      case 'ArrowUp': animation(clip - 1); break;
      case 'ArrowDown': animation(clip + 1); break;
      case 'Space': if (!e.repeat) toggle(); break;
      default: return;
    }
    e.preventDefault();
  }

  function update(sample, dt) {
    if (sample.cycleWeapon) return close();
    if (sample.menuDifficulty) select(index + 1);
    if (sample.reload) animation(clip + 1);
    if (sample.pause) { outfit = (outfit + 1) % OUTFITS.length; refresh(); }
    if (sample.fire) toggle();
    if (sample.interact) { speed = speed === 1 ? .5 : speed === .5 ? .25 : 1; refresh(); }
    const { lx, ly, rx, ry } = sample;
    if (Math.abs(rx) > .17 && Math.abs(rx) >= Math.abs(ry)) angle += rx * dt * 2.6;
    else if (Math.abs(ry) > .46) seek(time % duration - ry * dt * duration * .48);
    const amount = Math.max(Math.abs(lx), Math.abs(ly));
    if (!stickHeld && amount > .67) {
      if (Math.abs(lx) > Math.abs(ly)) select(index + Math.sign(lx));
      else animation(clip + Math.sign(ly));
      stickHeld = true;
    } else if (amount < .4) stickHeld = false;
  }

  function draw(renderer, dt) {
    // A stationary screen preview needs no new frames. XR always tracks the head.
    if (paused && !panel && !dirty) return;
    dirty = false;
    if (!paused) time += dt * speed;
    if (!panel) {
      const clock = time % duration;
      timeline.value = Math.round(clock / duration * 1000);
      $('viewer-clock').textContent = clock.toFixed(2) + ' / ' + duration.toFixed(2) + ' s';
    }
    stage.draw(renderer, specimen, specimen.clips[clip][0], time, angle);
  }

  return { open, keydown, update, draw };
}

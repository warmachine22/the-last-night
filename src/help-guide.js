import { CAST, ROOMS } from './night.js';
import { UPGRADES } from './simulation.js';

export function renderHelpGuide(target) {
  const section = (title, content) => `<section class="help-section"><h3>${title}</h3>${content}</section>`;
  const list = (rows) =>
    '<dl>' + rows.map(([label, detail]) => `<div><dt>${label}</dt><dd>${detail}</dd></div>`).join('') + '</dl>';
  target.innerHTML = [
    section(
      'One life',
      '<p>Survival time is your score. Six gates feed the arena. The alarm gives you three seconds before the walls move. Listen for metal impacts to locate a gate opening behind you. Armor buys you one hit. Without it, contact can end your run.</p>',
    ),
    section(
      'First contact',
      '<p>Sweep the flashlight over the floor to find your way. The first gate opens after nine seconds. Turn toward the clang, then follow the growls and scraping steps. A shot lights the path for an instant. A flare holds the light for longer. Infected enter one at a time for the first three minutes. If you clear them quickly, the gaps get shorter.</p>',
    ),
    section(
      'Emergency lights',
      '<p>Sweep the raised walls for an AUX LIGHT panel. Get close and point either controller at it, then squeeze the trigger. On PC, center it and click or press E. Listen for the hum to find which nearby light came on. Four bars show the remaining charge. The next shift cuts the power and moves the switches.</p>',
    ),
    section(
      'The Buried',
      '<p>Stay in a small area for 15 seconds and you’ll hear digging. Shine your light at the floor to see what’s coming. You have 25 seconds to escape the area. Circling in place, armor and room shifts won’t save you. In VR, use the left stick to move away and stay within your play space.</p>',
    ),
    section('The shifts', list(ROOMS.map((r) => [r.name, r.hint]))),
    section(
      'The infected',
      list([
        [CAST.shambler + ' / ' + CAST['shambler-alt'], 'Shamblers wait around blind turns before lunging.'],
        [CAST['shambler-hush'], 'Look for the blindfold. Hush freezes once in your beam, then lunges.'],
        [CAST.shrieker + ' / ' + CAST['shrieker-alt'], 'Shriekers cry out just before a sprint.'],
        [CAST['shrieker-scuttler'], 'Scuttler weaves low and straightens its path when it sprints.'],
        [CAST.brute + ' / ' + CAST['brute-alt'], 'Brutes are slower, tougher and have a long reach.'],
      ]),
    ),
    section(
      'Salvage',
      '<p>Sweep the floor with your light. Walk over supplies and upgrades to collect them. Near equipment, tap grip with an empty hand on Quest or press E on PC. On Quest, tap grip at a body slot to stow an item. Press Y and choose Body slots to check your hands. Upgrades last for the current run.</p>' +
        list(Object.values(UPGRADES).map((u) => [u.name, u.description + ' · ' + u.cap + ' levels'])),
    ),
    section(
      'Stay oriented',
      '<p>Choose your starting flashlight in Settings. Level 1 gives you only a few feet of light. Listen for footsteps. Collect lenses from the floor to extend your beam up to level 4. Test levels 5 and 6 give longer reach, disable optics drops and keep test runs out of Records. Blue bars on your wrist show your optics level. Focus for more reach. Flares light up a small area. Open the Survival Kit to pause and check your inventory.</p>',
    ),
  ].join('');
}

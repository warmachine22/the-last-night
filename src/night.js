// The environmental cycle is independent of wave progress, even during salvage time.
export const ROOMS = [
  {
    name: 'Intake',
    surface: 'cement',
    fog: 0x030608,
    tint: 0x83dbed,
    sight: 12.2,
    lights: 2,
    walls: 0.24,
    pace: 1,
    delay: 1,
    runner: 0,
    heavy: 0,
    hint: 'Watch the six gates',
  },
  {
    name: 'Furnace',
    surface: 'iron',
    fog: 0x0a0302,
    tint: 0xff5327,
    sight: 10.8,
    lights: 2,
    walls: 0.29,
    pace: 0.94,
    delay: 1.12,
    runner: -0.09,
    heavy: 0.22,
    hint: 'Heavy footsteps',
  },
  {
    name: 'Isolation',
    surface: 'tile',
    fog: 0x020807,
    tint: 0x72ffcb,
    sight: 11.5,
    lights: 1,
    walls: 0.36,
    pace: 1.06,
    delay: 0.85,
    runner: 0.12,
    heavy: -0.04,
    hint: 'Flankers in the alleys',
  },
  {
    name: 'Blackout',
    surface: 'iron',
    fog: 0x010106,
    tint: 0x798eff,
    sight: 8.8,
    lights: 0,
    walls: 0.27,
    pace: 0.97,
    delay: 1.18,
    runner: -0.08,
    heavy: 0.05,
    hint: 'Listen for the gates',
  },
  {
    name: 'Surge',
    surface: 'cement',
    fog: 0x090603,
    tint: 0xffba52,
    sight: 13.5,
    lights: 2,
    walls: 0.19,
    pace: 1.13,
    delay: 0.76,
    runner: 0.3,
    heavy: -0.12,
    hint: 'Faster movement in the open',
  },
  {
    name: 'The Sump',
    surface: 'tile',
    fog: 0x040702,
    tint: 0xc4eb72,
    sight: 9.7,
    lights: 1,
    walls: 0.32,
    pace: 1.03,
    delay: 0.9,
    runner: 0.07,
    heavy: 0.08,
    hint: 'Short sightlines',
  },
];

// The opening has no mains power. In later rooms each live circuit gets
// one brief, uneven pulse every 9–13 seconds. Sample game time so pause,
// replay, headset refresh rate and frame skips cannot change the rhythm.
export function ceilingPower(shift, time, rank, reducedFlashes = false) {
  if (!shift.version || rank >= shift.room.lights) return 0;
  if (reducedFlashes) return .085;
  const seed = shift.circuit + shift.version * 3 + rank * 7;
  const period = 9 + (seed % 5);
  const phase = (time + seed * 2.37) % period;
  const fade = (center, width) => Math.max(0, 1 - Math.abs(phase - center) / width);
  return .36 * fade(.16, .14) + fade(.88, .5);
}

export const CAST = {
  shambler: 'Listener',
  'shambler-alt': 'Porter',
  'shambler-hush': 'Hush',
  shrieker: 'Whistler',
  'shrieker-alt': 'Veil',
  'shrieker-scuttler': 'Scuttler',
  brute: 'Diver',
  'brute-alt': 'Foreman',
};

// Base fabrics in sRGB. Vertex wear and stains are preserved by the renderer.
// Each entry contains the coat, trousers and apron colour respectively.
export const OUTFITS = [
  [0x34554d, 0x343a36, 0x655346],
  [0x652f28, 0x45342e, 0x782f21],
  [0x36465c, 0x333341, 0x413d3c],
  [0x79552f, 0x524839, 0x7d4a25],
  [0x676153, 0x3d4644, 0x797264],
  [0x38333f, 0x513131, 0x3a2d30],
];

export function nextRoom(shift, random) {
  // Deal all six without replacement. Also avoid repeating a surface across cycles.
  if (!shift.deck.length) shift.deck = [...ROOMS];
  // Don't leave the last two rooms with identical wall material.
  const pool = shift.deck.filter((candidate) => {
    if (candidate.surface === shift.room.surface) return false;
    const remaining = shift.deck.filter((r) => r !== candidate);
    return remaining.every(
      (r) =>
        remaining.filter((other) => other.surface === r.surface).length <=
        Math.floor((remaining.length + Number(r.surface !== candidate.surface)) / 2),
    );
  });
  shift.room = pool[Math.floor(random() * pool.length)];
  shift.deck.splice(shift.deck.indexOf(shift.room), 1);
  shift.circuit = (shift.circuit + 1 + Math.floor(random() * 5)) % 6;
  return shift.room;
}

// Wave tests advance difficulty without crediting any survival time or
// fast-forwarding timers for movement, digging, supplies or room shifts.
export function nightTime(run) {
  return run.time + (run.startOffset ?? 0);
}

export function pressure(run) {
  // The clock drives pursuit even if a player holds the last zombie alive.
  // A fast clear has only a small effect on the next encounter.
  return 1 - Math.exp(-nightTime(run) / 1100 - Math.min(.12, (run.wave.number - 1) * .005));
}

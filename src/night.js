// The environmental cycle is independent of wave progress, even during salvage time.
export const ROOMS = [
  {
    name: 'Intake',
    surface: 'cement',
    fog: 0x122028,
    tint: 0x83dbed,
    density: 0.04,
    lights: 3,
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
    fog: 0x290e09,
    tint: 0xff5327,
    density: 0.056,
    lights: 3,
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
    fog: 0x102222,
    tint: 0x72ffcb,
    density: 0.052,
    lights: 2,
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
    fog: 0x070912,
    tint: 0x798eff,
    density: 0.06,
    lights: 1,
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
    fog: 0x24180f,
    tint: 0xffba52,
    density: 0.036,
    lights: 4,
    walls: 0.19,
    pace: 1.13,
    delay: 0.76,
    runner: 0.3,
    heavy: -0.12,
    hint: 'Runners in the open',
  },
  {
    name: 'The Sump',
    surface: 'tile',
    fog: 0x142119,
    tint: 0xc4eb72,
    density: 0.071,
    lights: 2,
    walls: 0.32,
    pace: 1.03,
    delay: 0.9,
    runner: 0.07,
    heavy: 0.08,
    hint: 'Short sightlines',
  },
];

export const CAST = {
  shambler: 'Listener',
  'shambler-alt': 'Porter',
  shrieker: 'Whistler',
  'shrieker-alt': 'Veil',
  brute: 'Diver',
  'brute-alt': 'Foreman',
};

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

export function pressure(run) {
  // Time matters even when the player avoids finishing a wave.
  return 1 - Math.exp(-run.time / 225 - (run.wave.number - 1) * 0.045);
}

export const ARENA_SIZES = {
  compact: {
    name: 'Compact (16 m)',
    diameter: 16,
    cellSize: 2.0,
    speedLimit: 1.62,
    aggroScale: 0.96,
  },
  medium: {
    name: 'Medium (24 m)',
    diameter: 24,
    cellSize: 2.2,
    speedLimit: 1.66,
    aggroScale: 1.0,
  },
  spacious: {
    name: 'Large (32 m)',
    diameter: 32,
    cellSize: 2.4,
    speedLimit: 1.70,
    aggroScale: 1.02,
  },
  grand: {
    name: 'Extra Large (40 m)',
    diameter: 40,
    cellSize: 2.5,
    speedLimit: 1.74,
    aggroScale: 1.05,
  },
  vast: {
    name: 'Vast (60 m)',
    diameter: 60,
    cellSize: 2.5,
    speedLimit: 1.74,
    aggroScale: 1.05,
  },
};

export const arenaSizeKey = value => (Object.hasOwn(ARENA_SIZES, value) ? value : 'grand');

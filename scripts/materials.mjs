// Offline, seamless material bakes. Run with Node and ImageMagick.
import { execFileSync } from 'node:child_process';
import { random } from '../src/world.js';

const rng = random('blackwater');
const n = 512;
const grid = Float32Array.from({ length: n * n }, () => rng() - 0.5);
function noise(x, y, scale) {
  const i = Math.floor(x / scale),
    j = Math.floor(y / scale);
  const u = x / scale - i,
    v = y / scale - j,
    m = n / scale - 1;
  const get = (a, b) => grid[(a & m) + (b & m) * n];
  return (1 - v) * ((1 - u) * get(i, j) + u * get(i + 1, j)) + v * ((1 - u) * get(i, j + 1) + u * get(i + 1, j + 1));
}
for (const name of ['iron', 'tile', 'cement', 'skin', 'deck']) {
  const buf = Buffer.alloc(n * n * 3);
  const height = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const grain = noise(x, y, 1),
        grit = noise(x, y, 4),
        pits = noise(x, y, 16),
        moss = noise(x, y, 64);
      const leak = noise(x, y / 8, 8) * Math.sin((y * Math.PI) / n);
      const stone = grain * 0.21 + grit * 0.18 + pits * 0.24 + moss * 0.22 + leak * 0.26;
      let h = stone * 0.32,
        s = 0.75 + stone,
        r = 1,
        g = 1,
        b = 1;
      const tile = name === 'tile',
        deck = name === 'deck',
        skin = name === 'skin',
        iron = name === 'iron';
      const w = tile ? 64 : deck ? 128 : 256;
      const dx = Math.min(x % w, w - (x % w)),
        dy = Math.min(y % w, w - (y % w));
      const edge = Math.min(dx, dy) + grain;
      if (skin) {
        const scab = noise(x, y, 32) * 0.45 + pits * 0.35 + leak * 0.34 + grit * 0.23 + grain * 0.22;
        s = 0.93 + stone * 0.7;
        if (scab > 0.21) {
          r = 0.61;
          g = 0.21;
          b = 0.18;
          h -= 0.16;
        } else if (scab > 0.15) {
          r = 0.79;
          g = 0.6;
          b = 0.54;
        }
        if (Math.abs(noise(x + Math.round(grit * 5 + pits * 11), y, 16)) < 0.021 && moss < -0.04) {
          g *= 0.69;
          b *= 0.73;
        }
      } else {
        s *= 0.76 + noise(Math.floor(x / w), Math.floor(y / w), 1) * 0.24;
        if (edge < 1.4) {
          h -= 0.5;
          s *= 0.2;
        } else if (edge < 3) {
          s *= 1.28;
          h += 0.08;
        }
        if (!tile && Math.hypot(dx - 10, dy - 10) < 4) {
          h -= 0.42;
          s *= 0.38;
        }
        if (iron || deck) {
          if (dx < 6 || dy < 6) {
            h += 0.32;
            s *= 0.73;
          }
          if (iron && (x % 32 < 3 || x % 32 > 29)) {
            s *= 0.64;
            h -= 0.21;
          }
          if (deck && dx < 23 && dy > 10 && y % 11 < 5) {
            h -= 0.3;
            s *= 0.32;
          }
          if (iron && y > 386 && y < 413) {
            s *= (x + y) % 64 < 32 ? 1.5 : 0.35;
            g = 0.72;
            b = 0.29;
          }
        }
        if (tile) {
          r = 0.74;
          g = 0.92;
          s *= 1.1;
        }
        if (pits * 0.29 + grit * 0.25 + leak * 0.63 + moss * 0.64 + grain * 0.21 > 0.24) {
          r = 0.76;
          g = 0.39;
          b = 0.23;
          h += 0.09;
        }
        if (!deck) s *= 0.48 + 0.52 * Math.min(1, dy / 54);
      }
      height[y * n + x] = h;
      for (let i = 0; i < 3; i++) buf[(y * n + x) * 3 + i] = Math.min(255, Math.max(0, 255 * s * [r, g, b][i]));
    }
  function save(filename) {
    execFileSync(
      'convert',
      ['-size', n + 'x' + n, '-depth', '8', 'rgb:-', '-quality', '85', 'assets/art/' + filename + '.webp'],
      { input: buf },
    );
  }
  save(name);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const get = (i, j) => height[(i & 511) + (j & 511) * n];
      const u = (get(x - 1, y) - get(x + 1, y)) * 2.2,
        v = (get(x, y + 1) - get(x, y - 1)) * 2.2;
      const k = 127 / Math.hypot(u, v, 1);
      for (let i = 0; i < 3; i++) buf[(y * n + x) * 3 + i] = 128 + [u, v, 1][i] * k;
    }
  save(name + '-n');
}

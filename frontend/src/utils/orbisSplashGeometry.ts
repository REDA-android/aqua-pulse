export interface SplashLeafParticle {
  id: string;
  letter: 'o' | 'r' | 'b' | 'i' | 's';
  x: number;
  y: number;
  angleDeg: number;
  scale: number;
  delayMs: number;
  toneIndex: 0 | 1 | 2;
}

export const ORBIS_WORDMARK_VIEWBOX = '0 0 268 112';

export const ORBIS_GLYPH_PATHS = {
  o: 'M 44 43.5 C 56.2 43.5 65 53.4 65 67 C 65 80.6 56.2 90.5 44 90.5 C 31.8 90.5 23 80.6 23 67 C 23 53.4 31.8 43.5 44 43.5 Z M 44 46.1 C 35.2 46.1 29.2 54.6 29.2 67 C 29.2 79.4 35.2 87.9 44 87.9 C 52.8 87.9 58.8 79.4 58.8 67 C 58.8 54.6 52.8 46.1 44 46.1 Z',
  r: 'M 78.5 44.8 L 87.6 43.8 L 87.6 51.5 C 91.2 45.8 97.4 43.5 103.5 43.5 C 107.8 43.5 110.8 45.4 110.8 48.8 C 110.8 51.3 108.9 53.0 106.5 53.0 C 104.2 53.0 102.7 51.4 102.4 49.4 C 102.1 47.7 100.7 46.8 98.5 46.8 C 93.4 46.8 88.2 52.4 88.2 60.5 L 88.2 88.2 L 92.2 89.2 L 92.2 90 L 78.5 90 L 78.5 89.2 L 82.4 88.2 L 82.4 47.2 L 78.5 45.8 Z',
  b: 'M 121 17.5 L 130.5 16 L 130.5 51.2 C 134.5 45.8 140.4 43.5 147.2 43.5 C 159.4 43.5 168 53.4 168 67 C 168 80.6 159.2 90.5 146.4 90.5 C 139.2 90.5 133.5 87.6 130.2 83.2 L 128.4 90 L 124.8 90 L 124.8 19.6 L 121 18.6 Z M 146.2 46.2 C 137.4 46.2 130.5 54.4 130.5 67 C 130.5 79.6 137.4 87.8 146.2 87.8 C 155.4 87.8 161.6 79.4 161.6 67 C 161.6 54.6 155.4 46.2 146.2 46.2 Z',
  i: 'M 180.5 45.6 L 189.6 44 L 189.6 88.2 L 193.4 89.2 L 193.4 90 L 180.5 90 L 180.5 89.2 L 183.8 88.2 L 183.8 47.4 L 180.5 46.5 Z',
  s: 'M 239.2 45.2 L 239.2 55.6 L 238.1 55.6 C 236.2 49.4 231.5 45.9 225.4 45.9 C 219.6 45.9 215.6 49.0 215.6 53.6 C 215.6 58.2 219.8 60.8 227.6 63.8 C 236.8 67.3 242.4 71.2 242.4 78.4 C 242.4 86.2 235.2 90.5 225.4 90.5 C 219.5 90.5 213.8 88.8 209.6 86.6 L 209.6 74.8 L 210.8 74.8 C 212.9 82.6 218.2 87.9 225.6 87.9 C 232.0 87.9 236.2 84.5 236.2 79.8 C 236.2 74.8 231.8 71.9 223.8 68.8 C 214.6 65.2 209.8 61.2 209.8 54.6 C 209.8 47.6 216.2 43.5 225.4 43.5 C 230.8 43.5 235.6 44.6 239.2 45.2 Z',
} as const;

function buildStemLeaves(
  letter: 'o' | 'r' | 'b' | 'i' | 's',
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  steps: number,
  baseDelayMs: number,
  prefix: string
): SplashLeafParticle[] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const baseAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const out: SplashLeafParticle[] = [];

  for (let i = 0; i < steps; i++) {
    const t = steps <= 1 ? 0.5 : i / (steps - 1);
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    const side = i % 2 === 0 ? 1 : -1;
    out.push({
      id: `${prefix}_${i}`,
      letter,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      angleDeg: Number((baseAngle + side * 34).toFixed(1)),
      scale: Number((0.76 + (i % 3) * 0.14).toFixed(2)),
      delayMs: baseDelayMs + i * 26,
      toneIndex: (i % 3) as 0 | 1 | 2,
    });
  }
  return out;
}

function buildEllipseLeaves(
  letter: 'o' | 'b',
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  steps: number,
  startRad: number,
  endRad: number,
  baseDelayMs: number,
  prefix: string
): SplashLeafParticle[] {
  const out: SplashLeafParticle[] = [];
  for (let i = 0; i < steps; i++) {
    const t = steps <= 1 ? 0 : i / (steps - 1);
    const theta = startRad + (endRad - startRad) * t;
    const x = cx + rx * Math.cos(theta);
    const y = cy + ry * Math.sin(theta);
    const tangentRad = Math.atan2(ry * Math.cos(theta), -rx * Math.sin(theta));
    const tangentDeg = (tangentRad * 180) / Math.PI;
    const side = i % 2 === 0 ? 28 : -28;
    out.push({
      id: `${prefix}_${i}`,
      letter,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      angleDeg: Number((tangentDeg + side).toFixed(1)),
      scale: Number((0.72 + (i % 3) * 0.14).toFixed(2)),
      delayMs: baseDelayMs + i * 18,
      toneIndex: (i % 3) as 0 | 1 | 2,
    });
  }
  return out;
}

/**
 * Generates deterministic botanical mini-leaf coordinates tracing every glyph
 * of the "orbis" wordmark for the foliage-to-typography reveal sequence.
 */
export function buildOrbisWordmarkLeaves(): SplashLeafParticle[] {
  const oLeaves = buildEllipseLeaves(
    'o',
    44,
    67,
    18,
    22.2,
    22,
    -Math.PI * 0.5,
    Math.PI * 1.45,
    980,
    'o_ring'
  );

  const rLeaves = [
    ...buildStemLeaves('r', 85.2, 88, 85.2, 46, 8, 1080, 'r_stem'),
    ...buildStemLeaves('r', 87, 52, 106, 46.5, 5, 1180, 'r_arm'),
  ];

  const bLeaves = [
    ...buildStemLeaves('b', 127.6, 88, 127.6, 18.5, 12, 1140, 'b_stem'),
    ...buildEllipseLeaves(
      'b',
      146.5,
      67,
      17.5,
      21.5,
      18,
      Math.PI * 0.85,
      -Math.PI * 0.85,
      1210,
      'b_bowl'
    ),
  ];

  const iLeaves = buildStemLeaves('i', 186.6, 88, 186.6, 46, 8, 1240, 'i_stem');

  // Parametric S-curve leaf spine for 's'
  const sPoints: Array<[number, number, number]> = [
    [237, 48, -145],
    [229, 45, -172],
    [220, 46, 165],
    [214, 52, 115],
    [216, 59, 45],
    [225, 65, 22],
    [234, 70, 32],
    [239, 77, 75],
    [236, 85, 145],
    [227, 88, 178],
    [218, 87, -155],
    [211, 82, -125],
  ];
  const sLeaves: SplashLeafParticle[] = sPoints.map(([x, y, angle], idx) => ({
    id: `s_curve_${idx}`,
    letter: 's',
    x,
    y,
    angleDeg: angle + (idx % 2 === 0 ? 22 : -22),
    scale: Number((0.75 + (idx % 3) * 0.13).toFixed(2)),
    delayMs: 1290 + idx * 20,
    toneIndex: (idx % 3) as 0 | 1 | 2,
  }));

  return [...oLeaves, ...rLeaves, ...bLeaves, ...iLeaves, ...sLeaves];
}

export const ORBIS_WORDMARK_LEAVES: readonly SplashLeafParticle[] = buildOrbisWordmarkLeaves();

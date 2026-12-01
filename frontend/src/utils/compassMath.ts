export function normalizeBearing(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const mod = ((deg % 360) + 360) % 360;
  return Math.round(mod) % 360;
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] as const;

export function formatCardinalDirection(deg: number): string {
  const norm = normalizeBearing(deg);
  const idx = Math.round(norm / 45) % 8;
  return CARDINALS[idx];
}

export function computeAngleFromDialCenter(
  clientX: number,
  clientY: number,
  centerX: number,
  centerY: number
): number {
  const dx = clientX - centerX;
  const dy = clientY - centerY;
  // 0 deg at top (12 o'clock), increasing clockwise
  const rad = Math.atan2(dx, -dy);
  return normalizeBearing((rad * 180) / Math.PI);
}

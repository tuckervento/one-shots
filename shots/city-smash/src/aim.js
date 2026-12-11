// Cursor aim: where the cursor is in the WINDOW sets the cannon's angle. Pure: no three.js, no DOM.
//
// Angles are in radians. The cannon faces +x; yaw turns it right (+z), pitch tilts it up.
const DEGREE = Math.PI / 180;

export const YAW_MAX = 55 * DEGREE; // either way: past the city's nearest corners
export const PITCH_MIN = -5 * DEGREE;
export const PITCH_MAX = 60 * DEGREE;
// Full range is reached this fraction of the window before its edge, where the cursor is easy to lose.
export const EDGE = 0.04;
// > 1 gives the low tilts, where the buildings are, more of the window's height than the high lobs.
const PITCH_CURVE = 1.6;

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

/**
 * @param {number} x cursor, px from the window's left edge
 * @param {number} y cursor, px from the window's top edge
 * @returns {{ yaw: number, pitch: number }}
 */
export function aimFromCursor(x, y, width, height) {
  for (const value of [x, y, width, height]) {
    if (!Number.isFinite(value)) throw new Error(`aimFromCursor: expected finite numbers, got (${x}, ${y}) in ${width}x${height}`);
  }
  if (!(width > 0 && height > 0)) throw new Error(`aimFromCursor: the window must have a size, got ${width}x${height}`);
  const inner = 1 - 2 * EDGE;
  const across = clamp((x / width - EDGE) / inner, 0, 1); // 0 left, 1 right
  const up = clamp((1 - y / height - EDGE) / inner, 0, 1); // 0 bottom, 1 top
  return {
    yaw: (across * 2 - 1) * YAW_MAX,
    pitch: PITCH_MIN + (PITCH_MAX - PITCH_MIN) * up ** PITCH_CURVE,
  };
}

/** Unit vector the cannon points along. */
export function aimDirection({ yaw, pitch }) {
  return { x: Math.cos(pitch) * Math.cos(yaw), y: Math.sin(pitch), z: Math.cos(pitch) * Math.sin(yaw) };
}

/** The angle that points from `from` straight at `to` (not limited to the cursor's range). */
export function aimToward(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  if (!(Math.hypot(dx, dy, dz) > 1e-6)) throw new Error(`aimToward: need two different finite points, got ${JSON.stringify(from)} and ${JSON.stringify(to)}`);
  return { yaw: Math.atan2(dz, dx), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

// Pure play-editing logic for the board: no DOM. Every function returns a new play and
// never mutates the one it was given.
import { INDEX, OFFENSE_IDS, MAX_X, MAX_OFFENSE_Y, MIN_OFFENSE_Y, MAX_PATH_POINTS, validatePlay } from '../sim/contract.js';
import { clamp, distanceToLine } from '../sim/geometry.js';

function offenseIndex(play, id) {
  if (!OFFENSE_IDS.includes(id)) throw new Error(`board: "${id}" is not an offensive player`);
  return INDEX[id];
}

function withPlayer(play, id, change) {
  const i = offenseIndex(play, id);
  const players = play.players.slice();
  players[i] = { ...players[i], ...change(players[i]) };
  return { ...play, players };
}

/** How far out and how far back a player may line up, wherever the board is showing. */
export const FIELD_LIMITS = { x: MAX_X, y: MIN_OFFENSE_Y };

/** Where a player may stand: within `limits` and behind the line of scrimmage. */
export function clampToField(x, y, limits = FIELD_LIMITS) {
  return { x: clamp(x, -limits.x, limits.x), y: clamp(y, limits.y, MAX_OFFENSE_Y) };
}

/** Moves a player (clamped) and translates their arrow by the distance they actually moved. */
export function movePlayer(play, id, x, y, limits = FIELD_LIMITS) {
  return withPlayer(play, id, (p) => {
    const to = clampToField(x, y, limits);
    const dx = to.x - p.x;
    const dy = to.y - p.y;
    return { ...to, path: p.path.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })) };
  });
}

export function setPath(play, id, path) {
  const next = withPlayer(play, id, () => ({ path: path.map((pt) => ({ x: pt.x, y: pt.y })) }));
  validatePlay(next);
  return next;
}

export function clearPath(play, id) {
  return setPath(play, id, []);
}

export function setCarrier(play, id) {
  offenseIndex(play, id);
  const next = { ...play, carrier: id };
  validatePlay(next);
  return next;
}

// Ramer-Douglas-Peucker over route = [start, ...points]; returns indexes to keep. Measured to
// the segment, not the endless line through it, or an arrow that doubles back loses its turn.
function rdp(route, epsilon) {
  const keep = new Set([0, route.length - 1]);
  const stack = [[0, route.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    let far = -1;
    let farDist = epsilon;
    for (let i = lo + 1; i < hi; i++) {
      const d = distanceToLine(route[i], [route[lo], route[hi]]);
      if (d > farDist) { far = i; farDist = d; }
    }
    if (far !== -1) {
      keep.add(far);
      stack.push([lo, far], [far, hi]);
    }
  }
  return keep;
}

/**
 * Thins a freehand line to at most `max` points by raising the tolerance until it fits.
 * `start` is where the line begins (the player); it anchors the line and is not returned.
 */
export function simplifyPath(points, start, max = MAX_PATH_POINTS) {
  if (points.length === 0) return [];
  const route = [start, ...points];
  let epsilon = 0.15; // yards: drops wobble but keeps real corners
  let keep = rdp(route, epsilon);
  while (keep.size - 1 > max) {
    epsilon *= 1.25;
    keep = rdp(route, epsilon);
  }
  return [...keep].filter((i) => i > 0).sort((a, b) => a - b).map((i) => ({ x: route[i].x, y: route[i].y }));
}

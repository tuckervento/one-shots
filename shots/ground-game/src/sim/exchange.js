// How the ball gets from the quarterback to the carrier. Decided from the play's geometry
// before the snap, never from a timer (the prototype's timer pitched at the wrong moments).
import { INDEX } from './contract.js';

/** A carrier whose route passes this close to the QB takes a handoff; any wider is a pitch. */
export const HANDOFF_REACH = 3.5;
const NO_PATH_DEPTH = 2; // with no arrow drawn, the carrier is assumed to run straight ahead to here

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const along = lengthSq === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq;
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Closest a player's whole route (start, then path) comes to `point`. */
export function routeDistance(player, point) {
  const start = { x: player.x, y: player.y };
  const rest = player.path.length > 0 ? player.path : [{ x: player.x, y: NO_PATH_DEPTH }];
  const route = [start, ...rest];
  let best = Infinity;
  for (let i = 1; i < route.length; i++) best = Math.min(best, distanceToSegment(point, route[i - 1], route[i]));
  return best;
}

/** @returns {'handoff' | 'pitch' | 'keep'} */
export function exchangeMode(play) {
  if (play.carrier === 'QB') return 'keep';
  const carrier = play.players[INDEX[play.carrier]];
  const qb = play.players[INDEX.QB];
  return routeDistance(carrier, qb) <= HANDOFF_REACH ? 'handoff' : 'pitch';
}

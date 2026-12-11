// How the ball gets from the quarterback to the carrier. Decided from the play's geometry
// before the snap, never from a timer (the prototype's timer pitched at the wrong moments).
import { INDEX } from './contract.js';
import { closestOnSegment, distance } from './geometry.js';

/** A carrier whose route passes this close to the QB takes a handoff; any wider is a pitch. */
export const HANDOFF_REACH = 3.5;
const NO_PATH_DEPTH = 2; // with no arrow drawn, the carrier is assumed to run straight ahead to here
const MESH_Y = -0.8; // handoffs happen behind the line

/** The spot on a player's whole route (start, then path) closest to `point`, and which leg it's on. */
function closestOnRoute(player, point) {
  const start = { x: player.x, y: player.y };
  const rest = player.path.length > 0 ? player.path : [{ x: player.x, y: NO_PATH_DEPTH }];
  const route = [start, ...rest];
  let best = null;
  for (let i = 1; i < route.length; i++) {
    const spot = closestOnSegment(point, route[i - 1], route[i]);
    const gap = distance(point, spot);
    if (best === null || gap < best.distance) best = { ...spot, distance: gap, leg: i - 1 };
  }
  return best;
}

/** Closest a player's whole route (start, then path) comes to `point`. */
export function routeDistance(player, point) {
  return closestOnRoute(player, point).distance;
}

/** @returns {'handoff' | 'pitch' | 'keep'} */
export function exchangeMode(play) {
  if (play.carrier === 'QB') return 'keep';
  const carrier = play.players[INDEX[play.carrier]];
  const qb = play.players[INDEX.QB];
  return routeDistance(carrier, qb) <= HANDOFF_REACH ? 'handoff' : 'pitch';
}

/** Where a handoff happens, and which leg of the carrier's arrow it's on. */
export function meshPoint(play) {
  const { x, y, leg } = closestOnRoute(play.players[INDEX[play.carrier]], play.players[INDEX.QB]);
  return { x, y: Math.min(y, MESH_Y), leg };
}

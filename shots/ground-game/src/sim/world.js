// The state of one play in progress.
import { HZ, INDEX, PLAYER_IDS, isOffense } from './contract.js';
import { alignDefense } from './align.js';
import { bodyFor } from './bodies.js';
import { REACTION, REACTION_SPREAD, createMind, takeSnapshot } from './defense.js';
import { distanceToLine } from './geometry.js';
import { HANDOFF_REACH, exchangeMode, meshPoint, routeDistance } from './exchange.js';
import { bell, playerStream } from './rng.js';

const FORM = 0.14; // how much a player's power varies from one play to the next
const SHOTGUN_Y = -3; // a quarterback deeper than this takes a longer snap
const LEADS_WITHIN = 2.5; // yards from the runner's arrow
const SNAP_SECONDS = { under: 0.2, shotgun: 0.5 };

export function createWorld(play, ratings, seed) {
  const spots = [...play.players, ...alignDefense(play.players)];
  const players = spots.map((spot, index) => createPlayer(spot, index, ratings, seed));
  const qb = play.players[INDEX.QB];
  const mode = exchangeMode(play);
  const holder = INDEX.C;
  return {
    seed,
    tick: 0,
    players,
    mode, // 'handoff' | 'pitch' | 'keep'
    runner: INDEX[play.carrier], // whoever is meant to run with it
    mesh: mode === 'handoff' ? meshPoint(play) : null,
    snapSeconds: qb.y < SHOTGUN_Y ? SNAP_SECONDS.shotgun : SNAP_SECONDS.under,
    holder, // player index, or -1 with the ball in the air
    flight: null, // { from, to, start, end } while it's in the air
    ball: { x: players[holder].x, y: players[holder].y, height: 0.3 },
    // Backs drawn to run close enough to the quarterback to look like they took a handoff.
    fakers: play.players.filter((p) => p.path.length > 0 && p.id !== play.carrier && p.id !== 'QB'
      && ['FB', 'HB', 'TE', 'X', 'Z'].includes(p.id) && routeDistance(p, qb) <= HANDOFF_REACH).map((p) => INDEX[p.id]),
    faked: new Set(), // those who have already done it
    leads: leadBlockers(play),
    history: [takeSnapshot(players, holder, 0)], // one per tick
    blocks: [],
    locks: new Map(),
    heading: null, // the runner's current choice
    still: 0, // ticks the runner has been stuck
    events: [{ tick: 0, type: 'snap', who: 'C', other: 'QB' }],
    result: null,
    fall: null, // how the runner goes down, once he's tackled
  };
}

function createPlayer(spot, index, ratings, seed) {
  const id = PLAYER_IDS[index];
  const body = bodyFor(id, ratings);
  const rand = playerStream(seed, index);
  const offense = isOffense(id);
  const player = {
    index, id, offense, role: body.role,
    mass: body.mass, speed: body.speed, accel: body.accel,
    power: body.power * (1 + FORM * bell(rand)),
    rand,
    x: spot.x, y: spot.y, vx: 0, vy: 0,
    start: { x: spot.x, y: spot.y },
    down: false, upAt: 0,
    block: null,
  };
  if (offense) return { ...player, path: spot.path, leg: 0, target: -1 };
  return {
    ...player,
    home: { x: spot.x, y: spot.y },
    mind: createMind(),
    reaction: REACTION[body.role] + REACTION_SPREAD * (2 * rand() - 1),
    tackleAt: 0,
  };
}

/** Players whose arrows take them through the hole the carrier is aiming for. */
function leadBlockers(play) {
  const carrier = play.players[INDEX[play.carrier]];
  const route = [{ x: carrier.x, y: carrier.y }, ...carrier.path];
  const last = route.at(-1);
  route.push({ x: last.x, y: last.y + 8 });
  return play.players
    .filter((p) => p.id !== play.carrier && p.id !== 'QB' && p.path.length > 0)
    .filter((p) => p.path.at(-1).y > 0 && distanceToLine(p.path.at(-1), route) < LEADS_WITHIN)
    .map((p) => INDEX[p.id]);
}

export const seconds =(w) => w.tick / HZ;

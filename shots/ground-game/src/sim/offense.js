// What each offensive player tries to do. Unlike the defense, they know the play.
import { INDEX } from './contract.js';
import { clamp, distance } from './geometry.js';
import { arriveAt, runAt } from './motion.js';
import { chooseHeading } from './runner.js';
import { seconds } from './world.js';

const REACHED = 0.9; // close enough to a point on an arrow to move on to the next
const REACHED_RUNNER = 1.2;
const TURN_EARLY = 0.22; // seconds: at speed, start the turn before the corner or he swings wide
const LANE_LENGTH = 8; // how far past his arrow the runner is assumed to keep going
const THINK_EVERY = 5; // ticks between the runner's decisions
const QB_WALK = 4.5; // yd/s, slow enough that the defense doesn't take it for a run
const QB_START = 0.2; // seconds it takes him to get going
const QB_OFFSET = 0.7; // how far from the runner's route the quarterback stands to hand off
const QB_DECOY = 2.5;
const RIDE = { speed: 2, until: 1.2 }; // a quarterback keeping it waits this long for a fake to develop
const WAIT_Y = -1; // a man waiting for a pitch stays behind the line
const PATIENCE = { pace: 0.75, latest: 1.4 }; // share of top speed he'll average to the hole; seconds
const TIRED = { from: 12, over: 15, loss: 0.12 }; // a runner slows a little on a long run

/** Where the play is headed: from the runner, along what's left of his arrow, then upfield. */
export function runningLane(w) {
  const runner = w.players[w.runner];
  const lane = [{ x: runner.x, y: runner.y }, ...runner.path.slice(runner.leg)];
  const last = lane.at(-1);
  lane.push({ x: last.x, y: last.y + LANE_LENGTH });
  return lane;
}

/** Ticks off the points on each arrow as players reach or pass them. */
export function followArrows(w) {
  for (const p of w.players) {
    if (!p.offense) continue;
    const isRunner = p.index === w.runner;
    const hasBall = w.holder === p.index;
    while (p.leg < p.path.length) {
      // Until he has the ball, a runner doesn't get ahead of the handoff.
      if (isRunner && !hasBall && w.mesh !== null && p.leg >= w.mesh.leg) break;
      const point = p.path[p.leg];
      const before = p.leg === 0 ? p.start : p.path[p.leg - 1];
      const near = distance(p, point) < Math.max(isRunner ? REACHED_RUNNER : REACHED, TURN_EARLY * Math.hypot(p.vx, p.vy));
      const passed = (p.x - point.x) * (point.x - before.x) + (p.y - point.y) * (point.y - before.y) > 0;
      const leftBehind = isRunner && hasBall && p.y > 0 && point.y < p.y - 0.5;
      if (!near && !passed && !leftBehind) break;
      p.leg++;
    }
  }
}

/** Where an offensive player wants to go, as a velocity. */
export function offenseIntent(w, p) {
  if (p.index === w.runner) return w.holder === p.index ? carry(w, p) : getOpen(w, p);
  if (p.index === INDEX.QB) return quarterback(w, p);
  if (p.target !== -1) return goBlock(w, p);
  if (p.leg < p.path.length) return runAt(p, p.path[p.leg].x, p.path[p.leg].y);
  const ahead = runningLane(w).at(-1);
  return runAt(p, ahead.x, ahead.y); // nobody to block: lead the way
}

/** The runner with the ball. */
function carry(w, p) {
  const tired = 1 - TIRED.loss * clamp((p.y - TIRED.from) / TIRED.over, 0, 1);
  let speed = p.speed * tired;
  if (p.index === INDEX.QB && waitingOnFake(w)) speed = RIDE.speed;
  if (w.heading === null || w.tick % THINK_EVERY === 0) {
    const next = p.leg < p.path.length ? p.path[p.leg] : { x: p.x, y: p.y + 1 };
    const d = distance(p, next) || 1;
    const follow = { x: (next.x - p.x) / d, y: (next.y - p.y) / d };
    w.heading = chooseHeading(p, w.players.filter((o) => o !== p), follow);
  }
  return { x: Math.cos(w.heading) * speed, y: Math.sin(w.heading) * speed };
}

/** How far a player's arrow has left to go before it crosses the line. */
function distanceToHole(p) {
  let total = 0;
  let from = p;
  for (const point of p.path.slice(p.leg)) {
    const part = point.y >= 0 && from.y < 0 ? -from.y / (point.y - from.y) : 1; // just the bit behind the line
    total += distance(from, point) * part;
    if (point.y >= 0) return total;
    from = point;
  }
  return total + Math.max(0, -from.y);
}

/** Is a back still on his way to fake a handoff with a quarterback who's keeping it? */
function waitingOnFake(w) {
  return w.mode === 'keep' && seconds(w) < RIDE.until && w.fakers.some((i) => !w.faked.has(i));
}

/** The runner before he has the ball: follow the arrow to the handoff, or out for a pitch. */
function getOpen(w, p) {
  if (w.mesh !== null) return runToMesh(w, p);
  // However he gets there, never so fast that he can't pull up behind the line.
  const most = Math.sqrt(2 * p.accel * Math.max(0, WAIT_Y - p.y));
  const want = p.leg < p.path.length ? runAt(p, p.path[p.leg].x, p.path[p.leg].y) : { x: 0, y: p.speed };
  want.y = Math.min(want.y, most);
  return want;
}

function runToMesh(w, p) {
  const legs = p.path.slice(p.leg, w.mesh.leg);
  let left = 0;
  let from = p;
  for (const point of [...legs, w.mesh]) {
    left += distance(from, point);
    from = point;
  }
  const wait = meetAt(w, p) - seconds(w);
  const speed = wait > 0.05 ? Math.min(p.speed, left / wait) : p.speed;
  const next = legs.length > 0 ? legs[0] : w.mesh;
  return left < REACHED ? arriveAt(p, next.x, next.y, speed) : runAt(p, next.x, next.y, speed);
}

/**
 * When the runner should take the handoff: not before the quarterback can be there, and
 * late enough that the men leading him reach the hole first. Timing his start, rather than
 * slowing down with the ball, lets him hit the hole at speed.
 */
function meetAt(w, p) {
  let clear = 0; // seconds until the last of them gets to the line
  for (const i of w.leads) {
    const lead = w.players[i];
    if (lead.block !== null || lead.y > WAIT_Y || lead.leg >= lead.path.length) continue;
    const slow = (lead.speed - Math.hypot(lead.vx, lead.vy)) / (2 * lead.accel); // time lost getting up to speed
    clear = Math.max(clear, distanceToHole(lead) / lead.speed + slow);
  }
  const burst = distanceToHole({ x: w.mesh.x, y: w.mesh.y, path: p.path, leg: w.mesh.leg }) / (PATIENCE.pace * p.speed);
  return Math.max(handoffReady(w), Math.min(PATIENCE.latest, seconds(w) + clear - burst));
}

/** Roughly when the quarterback can be at the mesh with the ball, in seconds. */
function handoffReady(w) {
  const qb = w.players[INDEX.QB];
  return w.snapSeconds + QB_START + Math.max(0, distance(qb.start, w.mesh) - QB_OFFSET) / QB_WALK;
}

/** A quarterback who isn't running it: deliver the ball, then carry out the fake. */
function quarterback(w, p) {
  if (w.holder === -1 && !w.events.some((e) => e.type === 'exchange')) return { x: 0, y: 0 }; // waiting for the snap
  if (w.holder === INDEX.QB) {
    if (w.mesh === null) return { x: 0, y: 0 };
    // Stand a step off the runner's route, even if it was drawn right through him: otherwise
    // they collide, the handoff never happens and the runner is stuck behind his own man.
    const gap = distance(p.start, w.mesh);
    const aside = gap > 0.05 ? { x: (p.start.x - w.mesh.x) / gap, y: (p.start.y - w.mesh.y) / gap } : { x: -1, y: 0 };
    return arriveAt(p, w.mesh.x + aside.x * QB_OFFSET, w.mesh.y + aside.y * QB_OFFSET, QB_WALK);
  }
  if (w.holder === INDEX.C) return { x: 0, y: 0 };
  if (p.leg < p.path.length) return runAt(p, p.path[p.leg].x, p.path[p.leg].y);
  const side = Math.sign(w.players[w.runner].x - p.start.x) || 1;
  return arriveAt(p, p.start.x - 3 * side, p.start.y - 3, QB_DECOY);
}

/** Run at the defender, coming in from the runner's side of him. */
function goBlock(w, p) {
  const d = w.players[p.target];
  const runner = w.players[w.runner];
  const lead = Math.min(0.5, distance(p, d) / (p.speed * 1.5));
  const x = d.x + d.vx * lead;
  const y = d.y + d.vy * lead;
  const away = Math.hypot(runner.x - x, runner.y - y) || 1;
  return runAt(p, x + (0.6 * (runner.x - x)) / away, y + (0.6 * (runner.y - y)) / away);
}

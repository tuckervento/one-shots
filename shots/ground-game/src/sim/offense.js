// What each offensive player tries to do. Unlike the defense, they know the play.
import { INDEX } from './contract.js';
import { accelerate, arriveAt, runAt } from './motion.js';
import { chooseHeading } from './runner.js';
import { seconds } from './world.js';

const REACHED = 0.9; // close enough to a point on an arrow to move on to the next
const REACHED_RUNNER = 1.2;
const LANE_LENGTH = 8; // how far past his arrow the runner is assumed to keep going
const THINK_EVERY = 5; // ticks between the runner's decisions
const QB_WALK = 3.5; // yd/s, slow enough that the defense doesn't take it for a run
const QB_OFFSET = 0.7; // how far from the runner's route the quarterback stands to hand off
const QB_DECOY = 2.5;
const RIDE = { speed: 2, until: 1.2 }; // a quarterback keeping it waits this long for a fake to develop
const WAIT_Y = -1; // a man waiting for a pitch stays behind the line
const TIRED = { from: 15, over: 20, loss: 0.08 }; // a runner slows a little on a long run

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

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
      const near = distance(p, point) < (isRunner ? REACHED_RUNNER : REACHED);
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

/** Is a back still on his way to fake a handoff with a quarterback who's keeping it? */
function waitingOnFake(w) {
  return w.mode === 'keep' && seconds(w) < RIDE.until && w.fakers.some((i) => !w.faked.has(i));
}

/** The runner before he has the ball: follow the arrow to the handoff, or out for a pitch. */
function getOpen(w, p) {
  if (w.mesh !== null) {
    if (p.leg < w.mesh.leg) return runAt(p, p.path[p.leg].x, p.path[p.leg].y);
    // Don't get there before the quarterback does.
    const wait = handoffReady(w) - seconds(w);
    const d = distance(p, w.mesh);
    const speed = wait > 0.05 ? Math.min(p.speed, d / wait) : p.speed;
    return d < REACHED ? arriveAt(p, w.mesh.x, w.mesh.y, speed) : runAt(p, w.mesh.x, w.mesh.y, speed);
  }
  if (p.leg >= p.path.length) return { x: 0, y: p.y < WAIT_Y - 2 ? p.speed : 0 };
  const want = runAt(p, p.path[p.leg].x, p.path[p.leg].y);
  if (p.y > WAIT_Y && want.y > 0) want.y = 0;
  return want;
}

/** Roughly when the quarterback can be at the mesh with the ball, in seconds. */
function handoffReady(w) {
  const qb = w.players[INDEX.QB];
  return w.snapSeconds + Math.max(0, distance(qb.start, w.mesh) - QB_OFFSET) / QB_WALK;
}

/** A quarterback who isn't running it: deliver the ball, then carry out the fake. */
function quarterback(w, p) {
  if (w.holder === -1 && !w.events.some((e) => e.type === 'exchange')) return { x: 0, y: 0 }; // waiting for the snap
  if (w.holder === INDEX.QB) {
    if (w.mesh === null) return { x: 0, y: 0 };
    const gap = distance(p.start, w.mesh) || 1;
    const stand = Math.min(gap, QB_OFFSET) / gap;
    return arriveAt(p, w.mesh.x + (p.start.x - w.mesh.x) * stand, w.mesh.y + (p.start.y - w.mesh.y) * stand, QB_WALK);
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

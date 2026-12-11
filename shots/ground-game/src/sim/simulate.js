// Plays out one run from snap to whistle and returns a recording of it. Deterministic: the
// same play, ratings and seed always give the same result.
import { GOAL_Y, HALF_WIDTH, HZ, INDEX, PLAYER_COUNT, STATE, validatePlay, validateRatings } from './contract.js';
import { placeBall, updateBall } from './ball.js';
import { assignBlocks, driveBlocks, engage, release, shedBlocks } from './blocking.js';
import { defenderIntent, recall, selfView, takeSnapshot } from './defense.js';
import { accelerate, separate } from './motion.js';
import { followArrows, offenseIntent, runningLane } from './offense.js';
import { tryTackles } from './tackle.js';
import { createWorld, seconds } from './world.js';

const DT = 1 / HZ;
const ASSIGN_EVERY = 6; // ticks
const TIME_LIMIT = 12; // seconds
const END_ZONE = 10; // yards deep
const STUCK = { speed: 0.5, seconds: 1 };
const AFTERMATH = 20; // ticks recorded past the whistle, so the 3D view can show the finish
const FALL_TICKS = 8; // how long the runner takes to hit the ground
const STILL = { x: 0, y: 0 };

/**
 * @param {{ play: object, ratings: object, seed: number, record?: boolean }} options
 *   `record: false` skips the frame-by-frame arrays (much cheaper); the result is identical
 * @returns a Recording (see contract.js)
 */
export function simulate({ play, ratings, seed, record = true }) {
  validatePlay(play);
  validateRatings(ratings);
  const w = createWorld(play, ratings, seed);
  const frames = record ? createFrames() : null;
  if (frames) addFrame(frames, w);

  while (w.result === null) {
    step(w);
    if (frames) addFrame(frames, w);
  }
  if (frames) {
    for (let i = 0; i < AFTERMATH; i++) {
      windDown(w);
      addFrame(frames, w);
    }
  }

  const bodies = w.players.map(({ id, role, mass }) => ({ id, role, mass }));
  const outcome = { seed, ticks: w.tick + 1, bodies, events: w.events, result: w.result };
  if (!frames) return outcome;
  return {
    ...outcome,
    pos: Float32Array.from(frames.pos),
    state: Uint8Array.from(frames.state),
    foe: Int8Array.from(frames.foe),
    holder: Int8Array.from(frames.holder),
    ball: Float32Array.from(frames.ball),
  };
}

function step(w) {
  w.tick++;
  updateBall(w);
  const pitchedTo = w.flight === null || w.flight.to === INDEX.QB ? -1 : w.flight.to; // the snap isn't a pitch
  w.history.push(takeSnapshot(w.players, w.holder, seconds(w), pitchedTo));
  for (const p of w.players) if (p.down && w.tick >= p.upAt) p.down = false;

  followArrows(w);
  const lane = runningLane(w);
  if (w.tick % ASSIGN_EVERY === 1) assignBlocks(w, lane);

  const wants = w.players.map((p) => {
    if (p.down) return STILL;
    return p.offense ? offenseIntent(w, p) : defenderIntent(selfView(p), recall(w.history, p));
  });
  for (const p of w.players) {
    if (p.down || p.block !== null) continue;
    accelerate(p, wants[p.index].x, wants[p.index].y, DT);
    p.x += p.vx * DT;
    p.y += p.vy * DT;
  }
  driveBlocks(w, wants, lane);
  engage(w);
  shedBlocks(w);
  separate(w.players);
  w.result = judge(w);
  placeBall(w);
  if (w.result !== null) w.events.push({ tick: w.tick, type: 'end', who: w.players[w.holder === -1 ? w.runner : w.holder].id });
}

/** Is the play over? Returns the result, or null to play on. */
function judge(w) {
  const t = seconds(w);
  const p = w.holder === -1 || w.holder === INDEX.C ? null : w.players[w.holder];
  if (p !== null) {
    if (p.y >= GOAL_Y) return finish(w, 'td', p.x, p.y);
    if (Math.abs(p.x) > HALF_WIDTH || p.y < -GOAL_Y - END_ZONE) return finish(w, 'oob', p.x, p.y);
    const tackle = tryTackles(w, p);
    if (tackle !== null) return bringDown(w, p, tackle);
    const stuck = w.holder === w.runner && Math.hypot(p.vx, p.vy) < STUCK.speed;
    w.still = stuck ? w.still + 1 : 0;
    if (w.still > STUCK.seconds * HZ) return finish(w, 'stopped', p.x, p.y);
  }
  if (t >= TIME_LIMIT) {
    const at = p ?? w.ball;
    return finish(w, 'time', at.x, at.y);
  }
  return null;
}

function bringDown(w, p, { tackler, fall }) {
  const y = p.y + fall;
  if (y >= GOAL_Y) return finish(w, 'td', p.x, GOAL_Y); // fell across the line
  if (tackler.block !== null) release(w, tackler.block);
  p.down = tackler.down = true;
  p.upAt = tackler.upAt = Infinity;
  w.fall = { fromX: p.x, fromY: p.y, toX: p.x + p.vx * 0.15, toY: y, tackler };
  w.events.push({ tick: w.tick, type: 'tackle', who: tackler.id, other: p.id });
  return finish(w, 'tackle', w.fall.toX, y, tackler.id);
}

/** Whole yards gained by a run that ended `y` yards downfield. Only a touchdown gets all 50. */
export function yardsGained(end, y) {
  if (end === 'td') return GOAL_Y;
  return Math.min(GOAL_Y - 1, Math.max(-GOAL_Y, Math.round(y))) + 0; // + 0 turns -0 into 0
}

function finish(w, end, x, y, tacklerId = null) {
  return { yards: yardsGained(end, y), end, tick: w.tick, x, y, tacklerId };
}

/** After the whistle: the tackle finishes, a scorer runs on, and everyone else pulls up. */
function windDown(w) {
  w.tick++;
  const since = w.tick - w.result.tick;
  const scored = w.result.end === 'td';
  for (const p of w.players) {
    if (p.down && p.upAt !== Infinity && w.tick >= p.upAt) p.down = false;
    if (p.down) continue;
    if (scored && p.index === w.holder) accelerate(p, 0, p.speed * 0.8, DT);
    else accelerate(p, 0, 0, DT);
    p.x += p.vx * DT;
    p.y += p.vy * DT;
  }
  if (w.fall !== null) {
    const { fromX, fromY, toX, toY, tackler } = w.fall;
    const runner = w.players[w.holder];
    const f = Math.min(1, since / FALL_TICKS);
    const eased = f * (2 - f);
    runner.x = fromX + (toX - fromX) * eased;
    runner.y = fromY + (toY - fromY) * eased;
    // The tackler goes down wrapped around him.
    const gap = Math.hypot(tackler.x - runner.x, tackler.y - runner.y);
    if (gap > 0.5) {
      tackler.x += ((runner.x - tackler.x) / gap) * (gap - 0.5) * 0.4;
      tackler.y += ((runner.y - tackler.y) / gap) * (gap - 0.5) * 0.4;
    }
  }
  separate(w.players);
  placeBall(w);
}

function createFrames() {
  return { pos: [], state: [], foe: [], holder: [], ball: [] };
}

function addFrame(frames, w) {
  for (let i = 0; i < PLAYER_COUNT; i++) {
    const p = w.players[i];
    const foe = opponentOf(p);
    frames.pos.push(p.x, p.y);
    frames.state.push(p.down ? STATE.DOWN : foe !== -1 ? STATE.ENGAGED : STATE.FREE);
    frames.foe.push(foe);
  }
  frames.holder.push(w.holder);
  frames.ball.push(w.ball.x, w.ball.y, w.ball.height);
}

function opponentOf(p) {
  if (p.block === null) return -1;
  return p.offense ? p.block.defender.index : p.block.blockers[0].index;
}

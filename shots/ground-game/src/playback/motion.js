// Per-tick motion data derived from a Recording, computed once in show(). DOM-free.
//
// Everything here is a pure function of the recording, so scrubbing in either direction (or
// jumping) can never leave a stale smoothed value behind: the renderer just interpolates
// between two precomputed ticks.
//
// Angles: a heading is 0 downfield (+y) and grows toward +x, so the direction is (sin h, cos h).
import { HZ, PLAYER_COUNT, OFFENSE_IDS, STATE } from '../sim/contract.js';

export const FACING_TAU = 0.15; // seconds: how quickly facing catches up with where a player is going
const FACING_MIN_SPEED = 1.0; // yards/s below which a player keeps the facing they had
const VELOCITY_WINDOW = 3; // ticks either side used to measure velocity (0.2 s total)
const FALL_SECONDS = 0.25;
const RISE_SECONDS = 0.7;
const LEAN_SECONDS = 0.2;
const DT = 1 / HZ;

export function headingOf(dx, dy) {
  return Math.atan2(dx, dy);
}

/** Signed shortest rotation from `from` to `to`, in (-pi, pi]. */
export function angleDiff(to, from) {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

export function wrapAngle(a) {
  return angleDiff(a, 0);
}

/** Frame-rate independent exponential approach: closes 1 - e^(-dt/tau) of the gap. */
export function expSmooth(current, target, dt, tau) {
  return target + (current - target) * Math.exp(-dt / tau);
}

export function smoothAngle(current, target, dt, tau) {
  return wrapAngle(current + angleDiff(target, current) * (1 - Math.exp(-dt / tau)));
}

/** The player each tick's camera and marker should follow: the holder, or the next one while the ball is in the air. */
export function computeFocus(holder) {
  const focus = new Int8Array(holder.length);
  let next = -1;
  for (let t = holder.length - 1; t >= 0; t--) {
    if (holder[t] >= 0) next = holder[t];
    focus[t] = next;
  }
  let last = -1; // ticks after the final holder (ball loose to the end) keep the last one
  for (let t = 0; t < holder.length; t++) {
    if (focus[t] === -1) focus[t] = last;
    else if (holder[t] >= 0) last = holder[t];
  }
  if (focus.some((f) => f < 0)) throw new Error('recording: the ball is never held, so there is no one to follow');
  return focus;
}

/** Velocity [vx, vy] in yards/s, measured across a short window around tick t. */
export function velocityAt(rec, i, t) {
  const a = Math.max(0, t - VELOCITY_WINDOW);
  const b = Math.min(rec.ticks - 1, t + VELOCITY_WINDOW);
  const seconds = (b - a) / HZ;
  if (seconds === 0) return [0, 0];
  return [
    (rec.pos[(b * PLAYER_COUNT + i) * 2] - rec.pos[(a * PLAYER_COUNT + i) * 2]) / seconds,
    (rec.pos[(b * PLAYER_COUNT + i) * 2 + 1] - rec.pos[(a * PLAYER_COUNT + i) * 2 + 1]) / seconds,
  ];
}

/** Smoothed facing heading per player per tick (Float32Array ticks * 22). */
export function computeFacing(rec) {
  const facing = new Float32Array(rec.ticks * PLAYER_COUNT);
  for (let i = 0; i < PLAYER_COUNT; i++) {
    let target = i < OFFENSE_IDS.length ? 0 : Math.PI; // before anything moves: offense looks downfield, defense at the offense
    let current = target;
    for (let t = 0; t < rec.ticks; t++) {
      const k = t * PLAYER_COUNT + i;
      const foe = rec.foe[k];
      if (rec.state[k] === STATE.ENGAGED && foe >= 0) {
        target = headingOf(
          rec.pos[(t * PLAYER_COUNT + foe) * 2] - rec.pos[k * 2],
          rec.pos[(t * PLAYER_COUNT + foe) * 2 + 1] - rec.pos[k * 2 + 1],
        );
      } else {
        const [vx, vy] = velocityAt(rec, i, t);
        if (Math.hypot(vx, vy) > FACING_MIN_SPEED) target = headingOf(vx, vy);
      }
      current = smoothAngle(current, target, DT, FACING_TAU);
      facing[k] = current;
    }
  }
  return facing;
}

function ramp(rec, rateUp, rateDown, wanted) {
  const out = new Float32Array(rec.ticks * PLAYER_COUNT);
  for (let i = 0; i < PLAYER_COUNT; i++) {
    let v = 0;
    for (let t = 0; t < rec.ticks; t++) {
      const k = t * PLAYER_COUNT + i;
      v = wanted(rec.state[k]) ? Math.min(1, v + rateUp * DT) : Math.max(0, v - rateDown * DT);
      out[k] = v;
    }
  }
  return out;
}

/** 0 on their feet, 1 flat on the turf: ramps down fast, back up slowly. */
export function computeDown(rec) {
  return ramp(rec, 1 / FALL_SECONDS, 1 / RISE_SECONDS, (s) => s === STATE.DOWN);
}

/** 0 upright, 1 leaning into a block with arms out. */
export function computeLean(rec) {
  return ramp(rec, 1 / LEAN_SECONDS, 1 / LEAN_SECONDS, (s) => s === STATE.ENGAGED);
}

/** Yards per second, measured over a 0.2 s window so a 30 Hz sim's steps don't make the legs flicker. */
export function computeSpeed(rec) {
  const speed = new Float32Array(rec.ticks * PLAYER_COUNT);
  for (let i = 0; i < PLAYER_COUNT; i++) {
    for (let t = 0; t < rec.ticks; t++) speed[t * PLAYER_COUNT + i] = Math.hypot(...velocityAt(rec, i, t));
  }
  return speed;
}

/** Cumulative yards each player has run: the stride phase is this, so feet never slide and scrubbing is exact. */
export function computeGait(rec) {
  const gait = new Float32Array(rec.ticks * PLAYER_COUNT);
  for (let i = 0; i < PLAYER_COUNT; i++) {
    for (let t = 1; t < rec.ticks; t++) {
      const k = t * PLAYER_COUNT + i;
      const p = k - PLAYER_COUNT;
      gait[k] = gait[p] + Math.hypot(rec.pos[k * 2] - rec.pos[p * 2], rec.pos[k * 2 + 1] - rec.pos[p * 2 + 1]);
    }
  }
  return gait;
}

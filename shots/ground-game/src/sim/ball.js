// The ball: snap, then handoff, pitch or keep. Also notices when a back sells a fake.
import { HZ, INDEX } from './contract.js';
import { distance } from './geometry.js';
import { seconds } from './world.js';

const CARRIED = 1.1; // height, yards
const GROUND = 0.3;
const SNAP_ARC = 0.3;
const PITCH_ARC = 0.6;
const PITCH_SPEED = 14; // yd/s
const PITCH_AT = 0.5; // seconds after the snap, or this long after a shotgun snap arrives:
const PITCH_AFTER_SHOTGUN = 0.25;
const PITCH_RANGE = 20;
const HANDOFF_WITHIN = 1.3;
const GIVE_UP_AND_PITCH = 1.6; // the handoff isn't happening
const GIVE_UP_AND_KEEP = 2.6;
const FAKE_WITHIN = 1.6;
const FAKE_BEHIND = -0.5; // a fake only happens in the backfield

/** Advances the ball by one tick. */
export function updateBall(w) {
  const qb = w.players[INDEX.QB];
  if (w.tick === 1) throwTo(w, INDEX.QB, w.snapSeconds, SNAP_ARC);

  if (w.flight !== null && w.tick >= w.flight.end) {
    w.holder = w.flight.to;
    w.flight = null;
  }
  if (w.holder === INDEX.QB) {
    noticeFakes(w, qb);
    if (w.runner !== INDEX.QB) deliver(w, qb);
  }
  placeBall(w);
}

/** The quarterback has it and someone else is meant to. */
function deliver(w, qb) {
  const runner = w.players[w.runner];
  const gap = distance(qb, runner);
  const t = seconds(w);
  if (w.mode === 'handoff' && gap < HANDOFF_WITHIN) {
    w.holder = w.runner;
    exchanged(w, runner);
    return;
  }
  const pitchAt = w.mode === 'pitch' ? Math.max(PITCH_AT, w.snapSeconds + PITCH_AFTER_SHOTGUN) : GIVE_UP_AND_PITCH;
  if (t >= pitchAt && gap < PITCH_RANGE) {
    exchanged(w, runner);
    throwTo(w, w.runner, gap / PITCH_SPEED, PITCH_ARC);
  } else if (t >= GIVE_UP_AND_KEEP) {
    w.runner = INDEX.QB;
  }
}

function exchanged(w, runner) {
  w.events.push({ tick: w.tick, type: 'exchange', who: 'QB', other: runner.id });
}

function throwTo(w, to, time, arc) {
  const ticks = Math.max(1, Math.round(time * HZ));
  w.flight = { from: { ...w.ball }, to, start: w.tick, end: w.tick + ticks, arc };
  w.holder = -1;
}

function noticeFakes(w, qb) {
  if (qb.y > FAKE_BEHIND) return;
  for (const i of w.fakers) {
    const back = w.players[i];
    if (i === w.runner || w.faked.has(i) || distance(back, qb) > FAKE_WITHIN) continue;
    w.faked.add(i);
    w.events.push({ tick: w.tick, type: 'fake', who: 'QB', other: back.id });
  }
}

/** Puts the ball in the holder's hands, or along its flight. */
export function placeBall(w) {
  if (w.flight === null) {
    const p = w.players[w.holder];
    w.ball = { x: p.x, y: p.y, height: p.down || w.tick === 0 ? GROUND : CARRIED };
    return;
  }
  const { from, to, start, end, arc } = w.flight;
  const f = (w.tick - start) / (end - start);
  const p = w.players[to];
  w.ball = {
    x: from.x + f * (p.x - from.x),
    y: from.y + f * (p.y - from.y),
    height: from.height + f * (CARRIED - from.height) + arc * Math.sin(Math.PI * f),
  };
}

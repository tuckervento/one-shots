// How the defense reacts after the snap. The whole point of the lab is that it doesn't
// cheat: every decision goes through `defenderIntent(defender, snapshot)`, and a snapshot
// holds only what eyes could see a moment ago. There is no way to reach the drawn arrows
// or the chosen carrier from here.
import { HZ, INDEX, OFFENSE_IDS } from './contract.js';
import { clamp, distance } from './geometry.js';
import { arriveAt, runAt } from './motion.js';

const { C, QB, FB, HB, TE, X, Z } = INDEX;
const BACKS = [FB, HB];
const LINE = [INDEX.C, INDEX.LG, INDEX.RG, INDEX.LT, INDEX.RT];
const COULD_TAKE_A_HANDOFF = [TE, X, Z, FB, HB];
const OFFENSE_COUNT = OFFENSE_IDS.length;

/** Seconds behind reality a defender sees the play, by role, until he spots the runner. */
export const REACTION = { DL: 0.2, LB: 0.35, S: 0.45, CB: 0.6 };
export const REACTION_SPREAD = 0.1; // each defender's own, plus or minus, every play
const CHASE_LAG = 0.1; // once he's locked on

// Reading: before he knows who has it.
const FULL_FLOW = 4; // summed sideways yd/s of backs and pullers that counts as everyone going
const PULLING = { speed: 2.5, depth: -1.2 }; // a lineman moving sideways behind the line
const DOWNHILL = 3; // a back coming this fast (yd/s) is a threat to the line
const LB_SLIDE = 2;
const SAFETY_SLIDE = 3;
const DL_CHARGE_Y = -0.8;
const LB_FILL_Y = 1;
const SAFETY_FILL_Y = 6;
const SAFETY_READ_SPEED = 3; // the last line doesn't commit until it's sure
const DEEP = 6; // a safety lined up shallower than this plays like a linebacker
const COVER_WITHIN = 3; // a corner with no receiver this close across the field isn't covering anyone
const FORCE_Y = 3;

// Fakes: a back running by the quarterback looks just like a handoff.
const MESH = 1.6; // yards
const MESH_SPEED = 2.5;
const FOOLED = 0.6; // chance
const FOOLED_FOR = [0.3, 0.9]; // seconds
const EXPOSED_Y = 0.5; // the real runner is past the line...
const EXPOSED_NEAR = 3; // ...or right in front of you

// A quarterback moving like this is running, not handing off.
const QB_RUNS = { downhill: 3, sideways: 5, y: -0.5, alone: 2 };
// ...and so is one on the move with nobody behind the line coming to take it.
const STILL_BACK_Y = -1.2;
const CLOSING = 1; // yd/s

// Chasing.
const MAX_LEAD = 2.5; // seconds ahead to aim
const LEAD_STEP = 0.05;
const TURN_FORCE = 1.3; // stopping and turning take less time than speeding up
const TACKLE_REACH = 0.8; // he doesn't need to get all the way there
const CONTAIN = 1; // yards outside the runner the force players aim
const CONTAIN_UNTIL_Y = 2;
const SCRAPE_Y = 0.5; // while the runner is deep, second-level players stay on their side of the line
const SCRAPE_UNTIL_Y = -1.5;
const CUSHION = 3.5;
const CUSHION_UNTIL = 4.5;
const BACKPEDAL = 0.2; // share of the runner's upfield speed a deep safety gives up

/** What one defender carries in his head from tick to tick. */
export function createMind() {
  return { runner: -1, alert: false, decoy: -1, decoyUntil: 0, judged: 0 };
}

/**
 * Everything visible at one instant: where the offense is, how it's moving, and who has the
 * ball, or who it's been pitched to (-1 if nobody). A pitch is in plain sight.
 */
export function takeSnapshot(players, holder, time, thrownTo = -1) {
  const offense = [];
  for (let i = 0; i < OFFENSE_COUNT; i++) {
    const { x, y, vx, vy } = players[i];
    offense.push({ x, y, vx, vy });
  }
  return { offense, holder, time, thrownTo };
}

/**
 * What a defender knows about himself. A copy of chosen fields and not the player, because
 * from the player you can follow `block` to the man blocking him, and from there to his arrow.
 */
export function selfView({ id, role, x, y, vx, vy, speed, accel, home, reaction, mind, rand }) {
  return { id, role, x, y, vx, vy, speed, accel, home, reaction, mind, rand };
}

/** The snapshot a defender is acting on: his own reaction time out of date, aged so he knows it. */
export function recall(history, defender) {
  const lag = defender.mind.alert ? CHASE_LAG : defender.reaction;
  const now = history.length - 1;
  const then = Math.max(0, now - Math.round(lag * HZ));
  return { ...history[then], age: (now - then) / HZ };
}

/**
 * Where a defender wants to go, as a velocity.
 * @param defender his own body, position, starting spot (`home`) and memory (`mind`)
 * @param {{ offense: {x,y,vx,vy}[], holder: number, time: number, age: number }} seen from `recall`
 */
export function defenderIntent(defender, seen) {
  watchForHandoffs(defender, seen);
  const { mind } = defender;
  mind.runner = believedRunner(defender, seen);
  if (mind.runner === -1) return read(defender, seen);
  mind.alert = true;
  return chase(defender, seen.offense[mind.runner], seen.age);
}

/** A back brushing past the quarterback may have the ball. Each defender guesses once per back. */
function watchForHandoffs(defender, seen) {
  if (seen.holder !== QB) return;
  const qb = seen.offense[QB];
  if (qb.y > QB_RUNS.y) return;
  const { mind } = defender;
  for (const i of COULD_TAKE_A_HANDOFF) {
    const back = seen.offense[i];
    if (mind.judged & (1 << i) || distance(back, qb) > MESH || Math.hypot(back.vx, back.vy) < MESH_SPEED) continue;
    mind.judged |= 1 << i;
    const fooled = defender.rand() < FOOLED;
    const until = seen.time + FOOLED_FOR[0] + defender.rand() * (FOOLED_FOR[1] - FOOLED_FOR[0]);
    if (fooled) {
      mind.decoy = i;
      mind.decoyUntil = until;
    }
  }
}

/** Index of whoever this defender thinks is running with the ball, or -1 if he can't tell yet. */
function believedRunner(defender, seen) {
  const { mind } = defender;
  const holder = seen.holder === -1 ? seen.thrownTo : seen.holder; // a pitch is as good as caught
  if (mind.decoy !== -1) {
    const real = holder === -1 || holder === C ? null : seen.offense[holder];
    const exposed = real !== null && (real.y > EXPOSED_Y || distance(defender, real) < EXPOSED_NEAR);
    if (seen.time < mind.decoyUntil && !exposed) return mind.decoy;
    const fooled = mind.decoy !== holder;
    mind.decoy = -1;
    mind.runner = -1;
    if (fooled) {
      // He's been chasing the wrong man, so he has to find the ball again from scratch.
      mind.alert = false;
      return -1;
    }
  }
  if (holder === -1) return mind.runner; // the snap's in the air: carry on
  if (holder === C) return -1;
  if (holder === QB) return keepingIt(seen.offense) ? QB : -1;
  return holder;
}

/** Does the quarterback look like he's running with it, rather than handing it off? */
function keepingIt(offense) {
  const qb = offense[QB];
  if (qb.vy > QB_RUNS.downhill || Math.abs(qb.vx) > QB_RUNS.sideways || qb.y > QB_RUNS.y) return true;
  if (Math.hypot(qb.vx, qb.vy) < QB_RUNS.alone) return false;
  return !COULD_TAKE_A_HANDOFF.some((i) => offense[i].y < STILL_BACK_Y && closingSpeed(offense[i], qb) > CLOSING);
}

/** How fast two players are getting nearer to each other. */
function closingSpeed(a, b) {
  const d = distance(a, b);
  return d < 1e-6 ? 0 : ((b.x - a.x) * (a.vx - b.vx) + (b.y - a.y) * (a.vy - b.vy)) / d;
}

/** Nobody's clearly running yet: flow with the backs and pullers, and step up to meet a threat. */
function read(defender, seen) {
  const { home, role } = defender;
  const flow = flowOf(seen.offense);
  const threat = downhillThreat(seen.offense);
  if (role === 'DL') return arriveAt(defender, home.x + 0.4 * flow, DL_CHARGE_Y);
  if (role === 'CB') return arriveAt(defender, home.x, isUncovered(defender, seen.offense) && threat ? FORCE_Y : home.y);
  const deep = isDeep(defender);
  if (deep) return arriveAt(defender, home.x + SAFETY_SLIDE * flow, threat ? Math.min(home.y, SAFETY_FILL_Y) : home.y, SAFETY_READ_SPEED);
  if (!threat) return arriveAt(defender, home.x + LB_SLIDE * flow, home.y);
  const crossing = threat.x + (threat.vx / threat.vy) * -Math.min(0, threat.y);
  return arriveAt(defender, clamp(crossing, home.x - LB_SLIDE, home.x + LB_SLIDE), LB_FILL_Y);
}

/** Is there nobody out wide for this corner to cover? */
function isUncovered(corner, offense) {
  return !offense.some((p) => Math.abs(p.x - corner.home.x) < COVER_WITHIN);
}

function isDeep(defender) {
  return defender.role === 'S' && defender.home.y >= DEEP;
}

/** -1 everything going left, +1 everything going right. */
function flowOf(offense) {
  let sideways = 0;
  for (const i of BACKS) sideways += offense[i].vx;
  for (const i of LINE) {
    const p = offense[i];
    if (p.y < PULLING.depth && Math.abs(p.vx) > PULLING.speed) sideways += p.vx;
  }
  return clamp(sideways / FULL_FLOW, -1, 1);
}

/** The back closest to the line who's running at it, or null. */
function downhillThreat(offense) {
  let threat = null;
  for (const i of BACKS) {
    const back = offense[i];
    if (back.vy > DOWNHILL && back.y < LB_FILL_Y && (threat === null || back.y > threat.y)) threat = back;
  }
  return threat;
}

/** Run to where the runner will be, not where he was. */
function chase(defender, runner, age) {
  const now = { x: runner.x + runner.vx * age, y: runner.y + runner.vy * age };
  const gap = distance(defender, now);
  const t = interceptTime(defender, now, runner.vx, runner.vy);
  let x = now.x + runner.vx * t;
  let y = now.y + runner.vy * t;

  const side = Math.sign(defender.x - now.x);
  const force = defender.id.startsWith('DE') || defender.role === 'CB' || defender.id === 'SS';
  if (force && now.y < CONTAIN_UNTIL_Y && side === Math.sign(runner.vx) && gap > 1.5) x += side * CONTAIN;

  if (isDeep(defender) && gap > CUSHION_UNTIL && defender.y > now.y) {
    // Close the cushion, but give some ground to a runner at speed. Charging at him means
    // being run past with no time to turn around.
    const want = arriveAt(defender, x, Math.max(now.y + CUSHION, SAFETY_FILL_Y));
    want.y += BACKPEDAL * Math.max(0, runner.vy);
    const scale = Math.min(1, defender.speed / (Math.hypot(want.x, want.y) || 1));
    return { x: want.x * scale, y: want.y * scale };
  }
  if (defender.role !== 'DL' && now.y < SCRAPE_UNTIL_Y && gap > CUSHION) y = Math.max(y, SCRAPE_Y);
  return runAt(defender, x, y);
}

/**
 * Seconds until `defender` could meet a runner going in a straight line. He can't be
 * everywhere at once: he's carried along by his own momentum and needs time to build speed.
 */
function interceptTime(defender, runner, vx, vy) {
  for (let t = LEAD_STEP; t < MAX_LEAD; t += LEAD_STEP) {
    const x = runner.x + vx * t - defender.x;
    const y = runner.y + vy * t - defender.y;
    const swerve = 0.5 * TURN_FORCE * defender.accel * t * t; // how far he can get from where momentum takes him
    if (Math.hypot(x, y) <= defender.speed * t + TACKLE_REACH
      && Math.hypot(x - defender.vx * t, y - defender.vy * t) <= swerve + TACKLE_REACH) return t;
  }
  return MAX_LEAD;
}


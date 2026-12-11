// How the defense reacts after the snap. The whole point of the lab is that it doesn't
// cheat: every decision goes through `defenderIntent(defender, snapshot)`, and a snapshot
// holds only what eyes could see a moment ago. There is no way to reach the drawn arrows
// or the chosen carrier from here.
import { HZ, INDEX, OFFENSE_IDS } from './contract.js';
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
const FULL_FLOW = 7; // summed sideways yd/s of backs and pullers that counts as everyone going
const PULLING = { speed: 2.5, depth: -1.2 }; // a lineman moving sideways behind the line
const DOWNHILL = 3; // a back coming this fast (yd/s) is a threat to the line
const LB_SLIDE = 2;
const SAFETY_SLIDE = 3;
const DL_CHARGE_Y = -0.8;
const LB_FILL_Y = 1;
const SAFETY_FILL_Y = 6;
const DEEP = 6; // a safety lined up shallower than this plays like a linebacker

// Fakes: a back running by the quarterback looks just like a handoff.
const MESH = 1.6; // yards
const MESH_SPEED = 2.5;
const FOOLED = 0.6; // chance
const FOOLED_FOR = [0.3, 0.9]; // seconds
const EXPOSED_Y = 0.5; // the real runner is past the line...
const EXPOSED_NEAR = 3; // ...or right in front of you

// A quarterback moving like this is running, not handing off.
const QB_RUNS = { downhill: 3, sideways: 4, y: -0.5 };

// Chasing.
const MAX_LEAD = 2.5; // seconds ahead to aim
const CONTAIN = 1; // yards outside the runner the force players aim
const CONTAIN_UNTIL_Y = 2;
const SCRAPE_Y = 0.5; // while the runner is deep, second-level players stay on their side of the line
const SCRAPE_UNTIL_Y = -1.5;
const CUSHION = 3.5;
const CUSHION_UNTIL = 4.5;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** What one defender carries in his head from tick to tick. */
export function createMind() {
  return { runner: -1, alert: false, decoy: -1, decoyUntil: 0, judged: 0 };
}

/** Everything visible at one instant: where the offense is, how it's moving, who has the ball. */
export function takeSnapshot(players, holder, time) {
  const offense = [];
  for (let i = 0; i < OFFENSE_COUNT; i++) {
    const { x, y, vx, vy } = players[i];
    offense.push({ x, y, vx, vy });
  }
  return { offense, holder, time };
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
  const { holder } = seen;
  if (mind.decoy !== -1) {
    const real = holder === -1 || holder === C ? null : seen.offense[holder];
    const exposed = real !== null && (real.y > EXPOSED_Y || distance(defender, real) < EXPOSED_NEAR);
    if (seen.time < mind.decoyUntil && !exposed) return mind.decoy;
    mind.decoy = -1;
    mind.runner = -1;
  }
  if (holder === -1) return mind.runner; // in the air: carry on
  if (holder === C) return -1;
  if (holder === QB) {
    const qb = seen.offense[QB];
    const running = qb.vy > QB_RUNS.downhill || Math.abs(qb.vx) > QB_RUNS.sideways || qb.y > QB_RUNS.y;
    return running ? QB : -1;
  }
  return holder;
}

/** Nobody's clearly running yet: flow with the backs and pullers, and step up to meet a threat. */
function read(defender, seen) {
  const { home, role } = defender;
  const flow = flowOf(seen.offense);
  if (role === 'DL') return arriveAt(defender, home.x + 0.4 * flow, DL_CHARGE_Y);
  if (role === 'CB') return arriveAt(defender, home.x, home.y);
  const threat = downhillThreat(seen.offense);
  const deep = isDeep(defender);
  if (deep) return arriveAt(defender, home.x + SAFETY_SLIDE * flow, threat ? Math.min(home.y, SAFETY_FILL_Y) : home.y);
  if (!threat) return arriveAt(defender, home.x + LB_SLIDE * flow, home.y);
  const crossing = threat.x + (threat.vx / threat.vy) * -Math.min(0, threat.y);
  return arriveAt(defender, clamp(crossing, home.x - LB_SLIDE, home.x + LB_SLIDE), LB_FILL_Y);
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
    return arriveAt(defender, x, Math.max(y, now.y + CUSHION, CUSHION));
  }
  if (defender.role !== 'DL' && now.y < SCRAPE_UNTIL_Y && gap > CUSHION) y = Math.max(y, SCRAPE_Y);
  return runAt(defender, x, y);
}

/** Seconds until `defender` at full speed could meet a runner going in a straight line. */
function interceptTime(defender, runner, vx, vy) {
  const rx = runner.x - defender.x;
  const ry = runner.y - defender.y;
  const a = vx * vx + vy * vy - defender.speed * defender.speed;
  const b = 2 * (rx * vx + ry * vy);
  const c = rx * rx + ry * ry;
  if (Math.abs(a) < 1e-6) return b < -1e-6 ? Math.min(MAX_LEAD, -c / b) : MAX_LEAD;
  const root = b * b - 4 * a * c;
  if (root < 0) return MAX_LEAD;
  const t1 = (-b - Math.sqrt(root)) / (2 * a);
  const t2 = (-b + Math.sqrt(root)) / (2 * a);
  const soonest = Math.min(t1 > 0 ? t1 : Infinity, t2 > 0 ? t2 : Infinity);
  return Math.min(MAX_LEAD, soonest);
}

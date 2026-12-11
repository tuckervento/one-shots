// Blocking: who picks up whom, whether they get hold of him, who wins the push, and when
// the defender gets free.
//
// A block is one defender and one or two blockers: { defender, blockers, noise, spent,
// limit, since, carry }. Everyone in it points at it through `player.block`.
import { HZ, INDEX } from './contract.js';
import { clamp, closestOnLine, distance } from './geometry.js';

const DT = 1 / HZ;

// Getting hold of a defender.
const ENGAGE_REACH = 1;
const FROM_BEHIND = -0.2; // cosine: no grabbing a man from the side away from the runner
const LATCH = { base: 0.92, perSpeedGap: 0.15, min: 0.4, max: 0.97 };
const RETRY = 1; // seconds before the same two can lock up again

// Winning the block.
const BLOCKER_ADVANTAGE = 1.06;
const SECOND_BLOCKER = 0.65;
const EDGE_NOISE = 0.3;
const PUSH = { speed: 1.5, slope: 2.5 };
const FIGHT = 0.7; // yd/s a blocked defender can drag the block toward the play
const CARRY = { seconds: 0.35, max: 2.5 }; // momentum from the collision
const ARMS = 0.8; // how far apart they hold each other
const SEAL = { turn: 1.5, reach: 5, on: 0.3 }; // radians/s, and yards from the lane

// Getting off it.
const SHED = { rate: 0.25, slope: 5, doubled: 0.6, runnerNear: 3, runnerPast: 3 };
const RUNNER_NEAR = 3;
const RUNNER_PAST = 0.5;

// Choosing a target.
const PATH_VISION = { line: 2.4, beyond: 5.5 }; // on his arrow, a blocker only picks up what's close (linebackers come fast)...
const PATH_CONE = Math.cos((78 * Math.PI) / 180); // ...and in front of him
const BACKFIELD_Y = -3; // a back this deep with no arrow leads through the hole, taking whoever shows up in it
const LINEMAN_BONUS = 3;
const LINEMAN_REACH = 2.6;
const LANE_WEIGHT = 0.5;
const LEVERAGE = 0.6;
const STICK = 0.8; // prefer the man he's already going for
const BEATEN = 1.5; // a defender this far behind the runner isn't worth blocking
const DOUBLE_REACH = 2.2;

/** Is `blocker` close to `defender` and roughly between him and the runner? */
export function canEngage(blocker, defender, carrier) {
  const bx = blocker.x - defender.x;
  const by = blocker.y - defender.y;
  const reach = Math.hypot(bx, by);
  if (reach > ENGAGE_REACH) return false;
  const cx = carrier.x - defender.x;
  const cy = carrier.y - defender.y;
  const toCarrier = Math.hypot(cx, cy);
  if (reach < 1e-6 || toCarrier < 1e-6) return true;
  return (bx * cx + by * cy) / (reach * toCarrier) > FROM_BEHIND;
}

/** Chance of getting hold of a defender moving `speedGap` yd/s faster than the blocker. */
export function latchChance(speedGap) {
  return clamp(LATCH.base - LATCH.perSpeedGap * Math.max(0, speedGap), LATCH.min, LATCH.max);
}

/** Who's winning: above 0 the blockers, below 0 the defender. */
export function blockEdge(blockerPowers, defenderPower, noise) {
  const [best, second = 0] = [...blockerPowers].sort((a, b) => b - a);
  const push = BLOCKER_ADVANTAGE * (best + SECOND_BLOCKER * second);
  return (push - defenderPower) / (push + defenderPower) + noise;
}

/** How fast (per second) a block is coming apart. */
export function shedRate(edge, { doubled, near, past }) {
  return SHED.rate * Math.exp(-SHED.slope * edge)
    * (doubled ? SHED.doubled : 1) * (near ? SHED.runnerNear : 1) * (past ? SHED.runnerPast : 1);
}

const lockKey = (blocker, defender) => blocker.index * 100 + defender.index;
const locked = (w, blocker, defender) => (w.locks.get(lockKey(blocker, defender)) ?? -1) > w.tick;
function lock(w, blocker, defender) {
  w.locks.set(lockKey(blocker, defender), w.tick + RETRY * HZ);
}

/** Offensive players available to block: not the runner, not a quarterback with the ball to deliver. */
function blockers(w) {
  return w.players.filter((p) => p.offense && p.index !== w.runner && p.index !== INDEX.QB && p.block === null);
}

const standing = (w) => w.players.filter((p) => !p.offense && !p.down);

/** Gives every free blocker a defender to go get (`target`, a player index, or -1). */
export function assignBlocks(w, lane) {
  const runner = w.players[w.runner];
  const free = blockers(w);
  const pairs = [];
  for (const b of free) {
    const before = b.target;
    b.target = -1;
    const heading = headingToPath(b);
    for (const d of standing(w)) {
      if (d.block !== null || locked(w, b, d)) continue;
      const dx = d.x - b.x;
      const dy = d.y - b.y;
      const gap = Math.hypot(dx, dy);
      const spot = closestOnLine(d, lane);
      const off = distance(d, spot);
      let cost = gap + LANE_WEIGHT * off;
      // Already between him and the lane: he can seal. On the wrong side of him: he can't.
      if (off > SEAL.on) cost -= (LEVERAGE * (dx * (d.x - spot.x) + dy * (d.y - spot.y))) / ((gap || 1) * off);
      if (heading !== null) {
        if (gap > (d.role === 'DL' ? PATH_VISION.line : PATH_VISION.beyond) || (dx * heading.x + dy * heading.y) / (gap || 1) < PATH_CONE) continue;
      } else {
        if (b.start.y < BACKFIELD_Y && gap > PATH_VISION.beyond) continue;
        if (d.y < runner.y - BEATEN) continue;
        if (d.role === 'DL' && gap < LINEMAN_REACH) cost -= LINEMAN_BONUS;
      }
      if (before === d.index) cost -= STICK;
      pairs.push({ b, d, cost });
    }
  }
  pairs.sort((p, q) => p.cost - q.cost || p.b.index - q.b.index || p.d.index - q.d.index);
  const taken = new Set();
  for (const { b, d } of pairs) {
    if (b.target !== -1 || taken.has(d)) continue;
    b.target = d.index;
    taken.add(d);
  }
  // Anyone left over helps on the nearest lineman being blocked by one man.
  for (const b of free) {
    if (b.target !== -1 || headingToPath(b) !== null) continue;
    let best = DOUBLE_REACH;
    for (const d of standing(w)) {
      if (d.role !== 'DL' || d.block === null || d.block.blockers.length > 1 || locked(w, b, d)) continue;
      const gap = Math.hypot(d.x - b.x, d.y - b.y);
      if (gap < best) {
        best = gap;
        b.target = d.index;
      }
    }
  }
}

/** Unit vector toward the next point of a blocker's arrow, or null if he has none left. */
function headingToPath(b) {
  if (b.leg >= b.path.length) return null;
  const point = b.path[b.leg];
  const dx = point.x - b.x;
  const dy = point.y - b.y;
  const d = Math.hypot(dx, dy);
  return d < 1e-6 ? { x: 0, y: 1 } : { x: dx / d, y: dy / d };
}

/** Starts a block wherever a free blocker has reached a defender. */
export function engage(w) {
  const runner = w.players[w.runner];
  for (const b of blockers(w)) {
    for (const d of standing(w)) {
      if (!canEngage(b, d, runner) || locked(w, b, d)) continue;
      if (d.block !== null && (d.block.blockers.length > 1 || b.target !== d.index)) continue;
      // Leave a man to the teammate who's coming for him, and carry on to your own.
      if (b.target !== -1 && b.target !== d.index && w.players.some((o) => o.target === d.index && o.block === null)) continue;
      const speedGap = Math.hypot(d.vx, d.vy) - Math.hypot(b.vx, b.vy);
      if (b.rand() >= latchChance(speedGap)) {
        lock(w, b, d);
        continue;
      }
      if (d.block === null) {
        const mass = b.mass + d.mass;
        const carry = { x: (b.mass * b.vx + d.mass * d.vx) / mass, y: (b.mass * b.vy + d.mass * d.vy) / mass };
        const speed = Math.hypot(carry.x, carry.y);
        const scale = speed > CARRY.max ? CARRY.max / speed : 1;
        d.block = {
          defender: d,
          blockers: [],
          noise: (d.rand() * 2 - 1) * EDGE_NOISE,
          spent: 0,
          limit: -Math.log(1 - d.rand()), // Exp(1)
          since: w.tick,
          carry: { x: carry.x * scale, y: carry.y * scale },
        };
        w.blocks.push(d.block);
      }
      d.block.blockers.push(b);
      b.block = d.block;
      w.events.push({ tick: w.tick, type: 'engage', who: b.id, other: d.id });
      break;
    }
  }
}

const edgeOf = (block) => blockEdge(block.blockers.map((b) => b.power), block.defender.power, block.noise);

/**
 * One tick of a blocker working his body between the defender and the running lane.
 * @param facing unit vector from the blocker to the defender
 * @returns the new facing
 */
export function sealDirection(facing, defender, lane, edge) {
  const spot = closestOnLine(defender, lane);
  const ax = defender.x - spot.x;
  const ay = defender.y - spot.y;
  const gap = Math.hypot(ax, ay);
  if (gap > SEAL.reach || gap < SEAL.on) return facing;
  const angle = Math.atan2(facing.x * ay - facing.y * ax, facing.x * ax + facing.y * ay);
  const most = SEAL.turn * DT * clamp(0.5 + 2 * edge, 0, 1); // a blocker who's losing can't turn anyone
  const turn = clamp(angle, -most, most);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return { x: facing.x * cos - facing.y * sin, y: facing.x * sin + facing.y * cos };
}

/** Moves everyone who's in a block. `wants` is each defender's desired velocity, by index. */
export function driveBlocks(w, wants, lane) {
  for (const block of w.blocks) {
    const { defender: d, blockers: [first] } = block;
    let nx = d.x - first.x;
    let ny = d.y - first.y;
    const gap = Math.hypot(nx, ny);
    if (gap < 1e-6) { nx = 0; ny = 1; } else { nx /= gap; ny /= gap; }
    ({ x: nx, y: ny } = sealDirection({ x: nx, y: ny }, d, lane, edgeOf(block)));

    const push = PUSH.speed * Math.tanh(PUSH.slope * edgeOf(block));
    const carry = Math.max(0, 1 - ((w.tick - block.since) * DT) / CARRY.seconds);
    const want = wants[d.index];
    const sideways = clamp(-want.x * ny + want.y * nx, -1, 1) * FIGHT; // along the perpendicular (-ny, nx)
    d.vx = nx * push + block.carry.x * carry - ny * sideways;
    d.vy = ny * push + block.carry.y * carry + nx * sideways;
    d.x += d.vx * DT;
    d.y += d.vy * DT;

    block.blockers.forEach((b, i) => {
      const beside = i === 0 ? 0 : 0.5; // a second blocker fits in on the hip nearer to him
      const hip = beside * Math.sign((b.x - first.x) * -ny + (b.y - first.y) * nx || 1);
      const gx = d.x - nx * ARMS - ny * hip - b.x;
      const gy = d.y - ny * ARMS + nx * hip - b.y;
      const far = Math.hypot(gx, gy);
      const speed = Math.min(far * 8, 4);
      b.vx = far < 1e-6 ? 0 : (gx / far) * speed;
      b.vy = far < 1e-6 ? 0 : (gy / far) * speed;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
    });
  }
}

/** Wears every block down, and ends the ones the defender has beaten. */
export function shedBlocks(w) {
  const runner = w.players[w.runner];
  for (const block of [...w.blocks]) {
    const { defender: d, blockers: [first] } = block;
    const rx = runner.x - d.x;
    const ry = runner.y - d.y;
    const arms = Math.hypot(d.x - first.x, d.y - first.y) || 1;
    const beyond = (rx * (d.x - first.x) + ry * (d.y - first.y)) / arms; // how far past him, away from the block
    block.spent += DT * shedRate(edgeOf(block), {
      doubled: block.blockers.length > 1,
      near: Math.hypot(rx, ry) < RUNNER_NEAR,
      past: beyond > RUNNER_PAST,
    });
    if (block.spent <= block.limit) continue;
    w.events.push({ tick: w.tick, type: 'shed', who: d.id, other: first.id });
    release(w, block);
  }
}

/** Ends a block. The same players can't lock up again straight away. */
export function release(w, block) {
  const { defender } = block;
  for (const b of block.blockers) {
    lock(w, b, defender);
    b.block = null;
  }
  defender.block = null;
  w.blocks.splice(w.blocks.indexOf(block), 1);
}

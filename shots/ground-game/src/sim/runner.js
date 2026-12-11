// The ball carrier's eyes: several times a second he scores every direction and picks one.
import { HALF_WIDTH } from './contract.js';

const STEPS = 30; // 12 degrees apart
const LOOKAHEAD = [0.2, 0.4, 0.65]; // seconds
const MIN_SPEED = 4; // judge openings at this speed at least, or he'd dither when slow
const DANGER = 1.2;
const TURN = 0.35; // per radian
const FOLLOW_BEHIND_LINE = 1.5; // trust the play until the line of scrimmage...
const FOLLOW_PAST_LINE = 0.6; // ...then trust his eyes
const UPFIELD_BEHIND_LINE = 0.4; // gaining ground matters less than getting to the hole
const SIDELINE = 1.5; // cost of a direction that runs out of bounds

// How scary each kind of body in the way is, and from how far.
const FREE_DEFENDER = { weight: 1, radius: 1.7 };
const BLOCKED_DEFENDER = { weight: 0.6, radius: 1.15 };
const TEAMMATE = { weight: 0.35, radius: 0.75 };

/**
 * @param runner the carrier: position, velocity, top speed
 * @param others everyone else on the field
 * @param {{x: number, y: number}} follow unit vector along his arrow
 * @returns {number} heading in radians, 0 = right, PI/2 = upfield
 */
export function chooseHeading(runner, others, follow) {
  const speed = Math.max(MIN_SPEED, Math.hypot(runner.vx, runner.vy));
  const moving = Math.hypot(runner.vx, runner.vy) > 0.5;
  const current = moving ? Math.atan2(runner.vy, runner.vx) : Math.atan2(follow.y, follow.x);
  const followWeight = runner.y < 0 ? FOLLOW_BEHIND_LINE : FOLLOW_PAST_LINE;
  const upfield = runner.y < 0 ? UPFIELD_BEHIND_LINE : 1;
  const reach = runner.speed * LOOKAHEAD.at(-1) + 6;
  const near = others.filter((o) => !o.down && Math.abs(o.x - runner.x) < reach && Math.abs(o.y - runner.y) < reach);

  let best = Math.PI / 2;
  let bestScore = -Infinity;
  for (let k = 0; k < STEPS; k++) {
    const theta = Math.PI / 2 + (k * 2 * Math.PI) / STEPS;
    const hx = Math.cos(theta);
    const hy = Math.sin(theta);
    const turn = Math.abs(Math.atan2(Math.sin(theta - current), Math.cos(theta - current)));
    let danger = 0;
    for (const t of LOOKAHEAD) {
      const x = runner.x + hx * speed * t;
      const y = runner.y + hy * speed * t;
      for (const o of near) {
        const kind = o.offense ? TEAMMATE : o.block !== null ? BLOCKED_DEFENDER : FREE_DEFENDER;
        const dx = o.x + o.vx * t - x;
        const dy = o.y + o.vy * t - y;
        danger += kind.weight * Math.exp(-(dx * dx + dy * dy) / (kind.radius * kind.radius));
      }
    }
    const out = Math.abs(runner.x + hx * speed * LOOKAHEAD.at(-1)) > HALF_WIDTH ? SIDELINE : 0;
    const score = upfield * hy - (DANGER * danger) / LOOKAHEAD.length - TURN * turn
      + followWeight * (hx * follow.x + hy * follow.y) - out;
    if (score > bestScore) {
      bestScore = score;
      best = theta;
    }
  }
  return best;
}

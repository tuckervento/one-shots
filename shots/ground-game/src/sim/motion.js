// How players move: limited acceleration, and bodies that push apart instead of overlapping.

const CUT = 1.6; // stopping and turning can use this much more force than speeding up
const BODY = 0.8; // centers closer than this are overlapping
const OPPONENT_PUSH = 0.6; // share of an overlap resolved per tick
const TEAMMATE_PUSH = 0.25; // gentle, or the runner jams behind his own line

/** Moves `p`'s velocity toward (wantX, wantY) as far as their legs allow in `dt` seconds. */
export function accelerate(p, wantX, wantY, dt) {
  const dx = wantX - p.vx;
  const dy = wantY - p.vy;
  const change = Math.hypot(dx, dy);
  if (change < 1e-9) return;
  const speed = Math.hypot(p.vx, p.vy);
  // 1 = speeding straight up, -1 = braking.
  const along = speed < 1e-9 ? 1 : (dx * p.vx + dy * p.vy) / (change * speed);
  const force = p.accel * ((1 + CUT) / 2 - (along * (CUT - 1)) / 2);
  const f = Math.min(1, (force * dt) / change);
  p.vx += dx * f;
  p.vy += dy * f;
}

/** Desired velocity to run at `target` (no slowing down for it). */
export function runAt(p, x, y, speed = p.speed) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.hypot(dx, dy);
  return d < 1e-6 ? { x: 0, y: 0 } : { x: (dx / d) * speed, y: (dy / d) * speed };
}

/** Desired velocity to get to `target` and stop there. */
export function arriveAt(p, x, y, speed = p.speed) {
  const d = Math.hypot(x - p.x, y - p.y);
  return runAt(p, x, y, Math.min(speed, Math.sqrt(2 * p.accel * d)));
}

/** Pushes overlapping players apart. Blockers and the man they're blocking hold each other. */
export function separate(players) {
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    if (a.down) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      if (b.down) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx > BODY || dx < -BODY || dy > BODY || dy < -BODY) continue;
      const d = Math.hypot(dx, dy);
      if (d >= BODY || (a.block !== null && a.block === b.block)) continue;
      const share = a.offense === b.offense ? TEAMMATE_PUSH : OPPONENT_PUSH;
      const push = (BODY - d) * share;
      const ux = d > 1e-6 ? dx / d : 1;
      const uy = d > 1e-6 ? dy / d : 0;
      const aShare = b.mass / (a.mass + b.mass); // the lighter player gives more ground
      a.x -= ux * push * aShare;
      a.y -= uy * push * aShare;
      b.x += ux * push * (1 - aShare);
      b.y += uy * push * (1 - aShare);
    }
  }
}

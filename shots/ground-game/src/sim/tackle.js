// Tackling: who's close enough to try, whether it works, and where the runner ends up.
import { HZ } from './contract.js';

// These are touchy (pulling REACH in to 1.0 doubled dive yardage in the prototype). They're
// held in place by the calibration tests and should never depend on a slider.
const REACH = 1.25;
const BLOCKED_REACH = 0.9;
const COOLDOWN = 0.5; // seconds between one defender's attempts
const HELP_RANGE = 1.8;
const CHANCE = { base: 0.8, perHelper: 0.12, behind: -0.1, min: 0.2, max: 0.97, blocked: 0.25 };
const BEHIND = -0.5; // cosine
const FALL = { base: 0.45, perSpeed: 0.16, perHelper: -0.18, max: 2.2 };
const MISSED = { downFor: 0.8, slows: 0.55 };
const ARM_TACKLE_SLOWS = 0.75; // a blocked man gets a hand on him but stays in his block

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function tackleChance({ tacklerPower, carrierPower, helpers, behind, blocked }) {
  const strength = (tacklerPower - carrierPower) / (tacklerPower + carrierPower);
  const clean = clamp(CHANCE.base + strength + CHANCE.perHelper * helpers + (behind ? CHANCE.behind : 0), CHANCE.min, CHANCE.max);
  return blocked ? clean * CHANCE.blocked : clean;
}

/** Yards gained going down. */
export function fallForward({ vy, carrierMass, tacklerMass, helpers }) {
  return clamp(FALL.base + (FALL.perSpeed * vy * carrierMass) / tacklerMass + FALL.perHelper * helpers, 0, FALL.max);
}

/**
 * Every defender in reach has a go at the ball carrier.
 * @returns {{ tackler: object, fall: number } | null} the tackle that brought him down, if any
 */
export function tryTackles(w, carrier) {
  const speed = Math.hypot(carrier.vx, carrier.vy);
  for (const d of w.players) {
    if (d.offense || d.down || w.tick < d.tackleAt) continue;
    const dx = d.x - carrier.x;
    const dy = d.y - carrier.y;
    const gap = Math.hypot(dx, dy);
    const blocked = d.block !== null;
    if (gap > (blocked ? BLOCKED_REACH : REACH)) continue;

    d.tackleAt = w.tick + COOLDOWN * HZ;
    const helpers = w.players.filter((o) => o !== d && !o.offense && !o.down && o.block === null
      && Math.hypot(o.x - carrier.x, o.y - carrier.y) < HELP_RANGE).length;
    const behind = speed > 2 && gap > 1e-6 && (dx * carrier.vx + dy * carrier.vy) / (gap * speed) < BEHIND;
    const chance = tackleChance({ tacklerPower: d.power, carrierPower: carrier.power, helpers, behind, blocked });
    if (d.rand() < chance) {
      return { tackler: d, fall: fallForward({ vy: carrier.vy, carrierMass: carrier.mass, tacklerMass: d.mass, helpers }) };
    }
    const slows = blocked ? ARM_TACKLE_SLOWS : MISSED.slows;
    carrier.vx *= slows;
    carrier.vy *= slows;
    if (!blocked) {
      d.down = true;
      d.upAt = w.tick + MISSED.downFor * HZ;
      d.vx = 0;
      d.vy = 0;
    }
    w.events.push({ tick: w.tick, type: 'broken', who: carrier.id, other: d.id });
  }
  return null;
}

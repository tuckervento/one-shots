// What size and strength ratings do to a player's body. Strength only helps. Size is a
// trade-off: more mass and power, but a little slower. The speed cost is small on purpose:
// the prototype found +-8% far too strong (see the design doc, "Known traps").
import { DEFAULT_RATING, ratingFor } from './contract.js';

const ROLE_OF = {
  C: 'OL', LG: 'OL', RG: 'OL', LT: 'OL', RT: 'OL', TE: 'TE', X: 'WR', Z: 'WR', QB: 'QB', FB: 'FB', HB: 'HB',
  DE1: 'DL', DT1: 'DL', DT2: 'DL', DE2: 'DL', SAM: 'LB', MIKE: 'LB', WILL: 'LB', SS: 'S', FS: 'S', CB1: 'CB', CB2: 'CB',
};

// At average (50/50) ratings: pounds, yards/s, yards/s^2.
const BASE = {
  OL: { lb: 310, speed: 6.4, accel: 5.5 },
  DL: { lb: 295, speed: 6.8, accel: 6 },
  TE: { lb: 250, speed: 7.8, accel: 6.5 },
  FB: { lb: 240, speed: 7.8, accel: 6.5 },
  QB: { lb: 218, speed: 7.6, accel: 6.5 },
  HB: { lb: 212, speed: 8.8, accel: 8 },
  WR: { lb: 198, speed: 9, accel: 8 },
  LB: { lb: 240, speed: 8.2, accel: 7.5 },
  S: { lb: 205, speed: 8.9, accel: 8 },
  CB: { lb: 192, speed: 9.1, accel: 8 },
};

const MASS_PER_SIZE = 0.2;
const SPEED_PER_SIZE = -0.055;
const ACCEL_PER_SIZE = -0.08;
const POWER_PER_STRENGTH = 0.2;
const POWER_MASS = 250; // the mass that gives power 1 at average strength

/**
 * One player's physical attributes under `ratings`, before per-play noise.
 * @returns {{ id: string, role: string, mass: number, speed: number, accel: number, power: number }}
 */
export function bodyFor(id, ratings) {
  const { size, strength } = ratingFor(id, ratings);
  const s = (size - DEFAULT_RATING) / DEFAULT_RATING; // -1 to 1
  const k = (strength - DEFAULT_RATING) / DEFAULT_RATING;
  const role = ROLE_OF[id];
  const base = BASE[role];
  const mass = base.lb * (1 + MASS_PER_SIZE * s);
  return {
    id,
    role,
    mass,
    speed: base.speed * (1 + SPEED_PER_SIZE * s),
    accel: base.accel * (1 + ACCEL_PER_SIZE * s),
    power: (mass / POWER_MASS) * (1 + POWER_PER_STRENGTH * k),
  };
}

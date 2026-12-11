// Ready-to-run plays. A preset only draws arrows for the players whose job matters; the
// rest block on their own.
import { OFFENSE_IDS, validatePlay } from './contract.js';

export const I_FORM = {
  C: [0, -0.6], LG: [-1.4, -0.9], RG: [1.4, -0.9], LT: [-2.8, -1], RT: [2.8, -1], TE: [4.2, -0.9],
  X: [-16, -0.9], Z: [13, -1.5], QB: [0, -1.7], FB: [0, -4.5], HB: [0, -7],
};

// Both slots out wide, quarterback in the shotgun.
export const SPREAD = {
  C: [0, -0.6], LG: [-1.4, -0.9], RG: [1.4, -0.9], LT: [-2.8, -1], RT: [2.8, -1], TE: [9.5, -1.5],
  X: [-18, -0.9], Z: [18, -0.9], QB: [0, -5], FB: [-9.5, -1.5], HB: [1.6, -5.4],
};

// Everyone in tight: X becomes a second tight end and Z a wing.
export const HEAVY = {
  C: [0, -0.6], LG: [-1.4, -0.9], RG: [1.4, -0.9], LT: [-2.8, -1], RT: [2.8, -1], TE: [4.2, -0.9],
  X: [-4.2, -0.9], Z: [5.4, -1.9], QB: [0, -1.7], FB: [0.8, -4.2], HB: [0, -7],
};

/**
 * @param {Record<string, [number, number]>} formation start position per offensive id
 * @param {string} carrier
 * @param {Record<string, [number, number][]>} paths arrows, for the players that have one
 */
export function makePlay(formation, carrier, paths = {}) {
  const play = {
    carrier,
    players: OFFENSE_IDS.map((id) => ({
      id,
      x: formation[id][0],
      y: formation[id][1],
      path: (paths[id] ?? []).map(([x, y]) => ({ x, y })), // no arrow drawn = auto
    })),
  };
  validatePlay(play);
  return play;
}

/** Offered in this order; the first is what the page opens on. */
export const PRESETS = [
  {
    key: 'power',
    name: 'Power',
    blurb: 'The left guard pulls around to lead the way off the right side.',
    play: makePlay(I_FORM, 'HB', {
      HB: [[0.8, -5], [3.2, -1], [3.6, 3], [4, 8]],
      FB: [[4, -1.8], [5.4, 0.5]],
      LG: [[-0.6, -2.2], [3, -2], [4, 0.5], [4, 4]],
    }),
  },
  {
    key: 'dive',
    name: 'Dive',
    blurb: 'Straight up the middle behind the fullback. Nothing fancy.',
    play: makePlay(I_FORM, 'HB', {
      HB: [[0.6, -2], [0.8, 2], [0.8, 8]],
      FB: [[0.8, -1], [0.8, 3]],
    }),
  },
];

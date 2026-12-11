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
      HB: [[0.8, -5], [3, -1], [3.4, 3], [3.6, 8]],
      LG: [[-0.4, -1.8], [2.4, -1.6], [3.3, 0.6], [3.3, 4]],
    }),
  },
  {
    key: 'dive',
    name: 'Dive',
    blurb: 'Straight up the middle behind the fullback, nothing fancy.',
    play: makePlay(I_FORM, 'HB', {
      HB: [[0.3, -2], [0.4, 1]],
      FB: [[0.4, -1], [0.2, 3]],
    }),
  },
  {
    key: 'sweep',
    name: 'Sweep',
    blurb: 'Both guards race to the right sideline and the runner follows them around the corner.',
    play: makePlay(I_FORM, 'HB', {
      HB: [[2.2, -4.4], [6, -3.6], [8.8, -1], [10, 4], [10.4, 9]],
      FB: [[3.5, -3], [6.8, -1.8], [8.2, 0.8]],
      RG: [[2.6, -2.4], [7, -2.2], [9, 0.5], [9.6, 4]],
      LG: [[-0.6, -2.6], [5, -2.6], [8, -0.8], [9, 3]],
    }),
  },
  {
    key: 'toss',
    name: 'Toss',
    blurb: 'A quick pitch out wide to beat everyone to the corner.',
    play: makePlay(I_FORM, 'HB', {
      HB: [[4, -6.6], [7, -4.8], [8.4, -1], [8.8, 3], [9, 9]],
      FB: [[4, -3.4], [6.4, -1.4], [7, 1]],
      RT: [[4.4, -2.2], [8, -1], [9.8, 2]],
      RG: [[2.4, -2.4], [7, -2.2], [9, 1], [9.4, 4]],
      Z: [[9.5, 0.5], [7.5, 4]],
    }),
  },
  {
    key: 'counter',
    name: 'Counter',
    blurb: 'Everyone starts right, then the runner cuts back left behind a pulling guard.',
    play: makePlay(I_FORM, 'HB', {
      HB: [[1, -6], [0, -4.4], [-2.4, -1.5], [-3.8, 1.5], [-4.2, 8]],
      FB: [[3, -2.4], [4.6, 0]],
      RG: [[0.8, -2.2], [-3, -2.2], [-4.4, 0], [-4.6, 3]],
      LG: [[-0.8, 0.4], [-0.6, 1.2]],
    }),
  },
  {
    key: 'keeper',
    name: 'Fake Keeper',
    blurb: 'The quarterback fakes a handoff to the right, keeps it, and runs left.',
    play: makePlay(I_FORM, 'QB', {
      QB: [[-0.6, -3], [-3, -5], [-7, -4], [-9.5, 0], [-10, 6]],
      HB: [[0.2, -4], [0.9, -2], [2, 1.5]],
      FB: [[1.4, -1.5], [2.4, 1]],
    }),
  },
  {
    key: 'spread',
    name: 'Spread Run',
    blurb: 'Receivers everywhere pull the defense wide, then the run goes up the middle.',
    play: makePlay(SPREAD, 'HB', {
      HB: [[0.6, -4.6], [-0.6, -3], [-1, 0.5]],
    }),
  },
  {
    key: 'heavy',
    name: 'Heavy Blast',
    blurb: 'Everybody in tight, and the whole team pushes one pile forward.',
    play: makePlay(HEAVY, 'HB', {
      HB: [[0.9, -4], [2.1, -1], [2.3, 3], [2.3, 8]],
      FB: [[2.1, -1.2], [2.3, 2.5]],
    }),
  },
];

// A hand-choreographed Recording (see src/sim/contract.js) so the 3D playback can be built
// and tested without the sim. Not realistic football: it exercises every state, event and
// ball phase the playback has to draw.
import { HZ, INDEX, PLAYER_COUNT, PLAYER_IDS, STATE, defaultRatings } from '../../src/sim/contract.js';
import { alignDefense } from '../../src/sim/align.js';
import { bodyFor } from '../../src/sim/bodies.js';
import { PRESETS } from '../../src/sim/presets.js';

const SECONDS = 5;
const EXCHANGE_AT = 0.9; // seconds
const PITCH_FLIGHT = 0.25;
const BROKEN_AT = 2.6;
const TACKLE_AT = 4.2;
const BLOCKS = [['LT', 'DE1'], ['C', 'DT1'], ['RG', 'DT2'], ['RT', 'DE2'], ['LG', 'MIKE'], ['FB', 'SAM']];
const ENGAGE_AT = 0.7;
const SHED_AT = 3; // MIKE gets loose

export function makeFakeRecording() {
  const play = PRESETS[0].play;
  const start = [...play.players, ...alignDefense(play.players)];
  const ticks = SECONDS * HZ;
  const tackleTick = Math.round(TACKLE_AT * HZ);
  const pos = new Float32Array(ticks * PLAYER_COUNT * 2);
  const state = new Uint8Array(ticks * PLAYER_COUNT);
  const foe = new Int8Array(ticks * PLAYER_COUNT).fill(-1);
  const holder = new Int8Array(ticks);
  const ball = new Float32Array(ticks * 3);
  const HB = INDEX.HB;

  const carrierAt = (t) => {
    // Out of the backfield, off the right side, then upfield to the 11.
    const keys = [[0, 0, -7], [0.9, 0.9, -4], [1.6, 3.6, 0], [2.6, 4.4, 5], [4.2, 7, 11], [SECONDS, 7, 11]];
    const i = Math.max(1, keys.findIndex(([at]) => at >= t));
    const [t0, x0, y0] = keys[i - 1];
    const [t1, x1, y1] = keys[i];
    const f = (t - t0) / (t1 - t0);
    return [x0 + f * (x1 - x0), y0 + f * (y1 - y0)];
  };

  for (let tick = 0; tick < ticks; tick++) {
    const t = tick / HZ;
    const [cx, cy] = carrierAt(t);
    const set = (i, x, y) => { pos[(tick * PLAYER_COUNT + i) * 2] = x; pos[(tick * PLAYER_COUNT + i) * 2 + 1] = y; };
    for (let i = 0; i < PLAYER_COUNT; i++) {
      const { x, y } = start[i];
      if (i === HB) set(i, cx, cy);
      else if (i < 11) set(i, x, y + Math.min(t * 1.6, 4)); // everyone else drifts upfield
      else {
        // Defenders close on the carrier, each a little later than the last.
        const f = Math.min(0.92, Math.max(0, (t - 0.5 - (i - 11) * 0.12) / 4.5));
        set(i, x + f * (cx - x), y + f * (cy - y));
      }
    }
    for (const [blockerId, defenderId] of BLOCKS) {
      const until = defenderId === 'MIKE' ? SHED_AT : SECONDS + 1;
      if (t < ENGAGE_AT || t >= until) continue;
      const b = INDEX[blockerId];
      const d = INDEX[defenderId];
      const bx = pos[(tick * PLAYER_COUNT + b) * 2];
      const by = pos[(tick * PLAYER_COUNT + b) * 2 + 1];
      set(d, bx + 0.1, by + 0.9);
      state[tick * PLAYER_COUNT + b] = state[tick * PLAYER_COUNT + d] = STATE.ENGAGED;
      foe[tick * PLAYER_COUNT + b] = d;
      foe[tick * PLAYER_COUNT + d] = b;
    }
    if (t >= BROKEN_AT && t < BROKEN_AT + 0.8) state[tick * PLAYER_COUNT + INDEX.WILL] = STATE.DOWN;
    if (tick >= tackleTick) state[tick * PLAYER_COUNT + HB] = state[tick * PLAYER_COUNT + INDEX.FS] = STATE.DOWN;

    // Ball: in the QB's hands, a short flight, then the carrier's.
    const inFlight = t >= EXCHANGE_AT && t < EXCHANGE_AT + PITCH_FLIGHT;
    holder[tick] = t < EXCHANGE_AT ? INDEX.QB : inFlight ? -1 : HB;
    const at = (i) => [pos[(tick * PLAYER_COUNT + i) * 2], pos[(tick * PLAYER_COUNT + i) * 2 + 1]];
    let [bx, by] = at(holder[tick] === -1 ? INDEX.QB : holder[tick]);
    let height = tick >= tackleTick ? 0.3 : 1.1;
    if (inFlight) {
      const f = (t - EXCHANGE_AT) / PITCH_FLIGHT;
      bx += f * (cx - bx);
      by += f * (cy - by);
      height = 1.1 + 0.6 * Math.sin(Math.PI * f);
    }
    ball.set([bx, by, height], tick * 3);
  }

  const at = (seconds) => Math.round(seconds * HZ);
  const events = [
    { tick: 0, type: 'snap', who: 'C', other: 'QB' },
    ...BLOCKS.map(([b, d]) => ({ tick: at(ENGAGE_AT), type: 'engage', who: b, other: d })),
    { tick: at(EXCHANGE_AT), type: 'exchange', who: 'QB', other: 'HB' },
    { tick: at(BROKEN_AT), type: 'broken', who: 'HB', other: 'WILL' },
    { tick: at(SHED_AT), type: 'shed', who: 'MIKE', other: 'LG' },
    { tick: tackleTick, type: 'tackle', who: 'FS', other: 'HB' },
    { tick: ticks - 1, type: 'end', who: 'HB' },
  ];
  const ratings = defaultRatings();
  return {
    seed: 1,
    ticks,
    pos,
    state,
    foe,
    holder,
    ball,
    bodies: PLAYER_IDS.map((id) => {
      const { role, mass } = bodyFor(id, ratings);
      return { id, role, mass };
    }),
    events,
    result: { yards: 11, end: 'tackle', tick: tackleTick, x: 7, y: 11, tacklerId: 'FS' },
  };
}

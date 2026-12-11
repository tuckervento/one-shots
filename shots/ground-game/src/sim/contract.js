// The data contracts shared by the sim, the 2D board and the 3D playback: ids, field
// constants and validators. Validators throw with a message naming what's wrong.
//
// Units: yards and seconds. x is right, y is downfield, line of scrimmage at y = 0.
//
// Play    = { players: [{ id, x, y, path: [{x,y}] }], carrier }
//           players in OFFENSE_IDS order. path: absolute yards, excludes the start, [] = auto.
// Ratings = { offense: {size,strength}, defense: {size,strength},
//             overrides: { [id]: { size?, strength? } } }   each 0-100
// Recording: see validateRecording.

export const OFFENSE_IDS = ['C', 'LG', 'RG', 'LT', 'RT', 'TE', 'X', 'Z', 'QB', 'FB', 'HB'];
export const DEFENSE_IDS = ['DE1', 'DT1', 'DT2', 'DE2', 'SAM', 'MIKE', 'WILL', 'SS', 'FS', 'CB1', 'CB2'];
/** All 22, offense first. A player's position here is their index in every Recording array. */
export const PLAYER_IDS = [...OFFENSE_IDS, ...DEFENSE_IDS];
export const INDEX = Object.fromEntries(PLAYER_IDS.map((id, i) => [id, i]));
export const PLAYER_COUNT = PLAYER_IDS.length;

export const HZ = 30; // simulation ticks per second
export const HALF_WIDTH = 26.67; // field center to sideline
export const GOAL_Y = 50; // the ball is snapped at midfield
export const MAX_X = 25.5; // players line up within this of the center
export const MAX_OFFENSE_Y = -0.5; // the offense stays behind the line...
export const MIN_OFFENSE_Y = -15; // ...but not absurdly far behind it
export const MAX_PATH_POINTS = 12;

/** Per-player, per-tick states in Recording.state. */
export const STATE = { FREE: 0, ENGAGED: 1, DOWN: 2 };
export const RESULT_ENDS = ['tackle', 'oob', 'td', 'stopped', 'time'];
export const EVENT_TYPES = ['snap', 'exchange', 'fake', 'engage', 'shed', 'broken', 'tackle', 'end'];

export const DEFAULT_RATING = 50;
const RATING_FIELDS = ['size', 'strength'];

export function isOffense(id) {
  return INDEX[id] < OFFENSE_IDS.length;
}

export function defaultRatings() {
  return {
    offense: { size: DEFAULT_RATING, strength: DEFAULT_RATING },
    defense: { size: DEFAULT_RATING, strength: DEFAULT_RATING },
    overrides: {},
  };
}

/** The { size, strength } in effect for one player: the team's, replaced by any override. */
export function ratingFor(id, ratings) {
  if (!(id in INDEX)) throw new Error(`ratingFor: unknown player "${id}"`);
  const team = isOffense(id) ? ratings.offense : ratings.defense;
  const override = ratings.overrides[id] ?? {}; // no override is the normal case, not an error
  return { size: override.size ?? team.size, strength: override.strength ?? team.strength };
}

export function validateRatings(ratings) {
  const check = (label, values, required) => {
    for (const field of RATING_FIELDS) {
      const value = values[field];
      if (value === undefined && !required) continue;
      if (!(Number.isFinite(value) && value >= 0 && value <= 100)) {
        throw new Error(`ratings for ${label}: ${field} must be a number from 0 to 100, got ${JSON.stringify(value)}`);
      }
    }
  };
  check('offense', ratings.offense, true);
  check('defense', ratings.defense, true);
  for (const [id, values] of Object.entries(ratings.overrides)) {
    if (!(id in INDEX)) throw new Error(`ratings override for unknown player "${id}"`);
    check(id, values, false);
  }
}

export function validatePlay(play) {
  const { players, carrier } = play;
  if (!Array.isArray(players) || players.length !== OFFENSE_IDS.length) {
    throw new Error(`play must have exactly 11 players, got ${Array.isArray(players) ? players.length : typeof players}`);
  }
  players.forEach((player, i) => {
    if (player.id !== OFFENSE_IDS[i]) {
      throw new Error(`play players must be in OFFENSE_IDS order: expected ${OFFENSE_IDS[i]} at ${i}, got ${player.id}`);
    }
    const { id, x, y, path } = player;
    if (!(Number.isFinite(x) && Math.abs(x) <= MAX_X)) throw new Error(`${id}: x must be within ${MAX_X} yards of center, got ${x}`);
    if (!(Number.isFinite(y) && y <= MAX_OFFENSE_Y && y >= MIN_OFFENSE_Y)) {
      throw new Error(`${id}: y must be from ${MIN_OFFENSE_Y} to ${MAX_OFFENSE_Y}, got ${y}`);
    }
    if (!Array.isArray(path)) throw new Error(`${id}: path must be an array, got ${typeof path}`);
    if (path.length > MAX_PATH_POINTS) throw new Error(`${id}: path has ${path.length} points, at most ${MAX_PATH_POINTS} allowed`);
    for (const point of path) {
      if (!(Number.isFinite(point.x) && Number.isFinite(point.y))) {
        throw new Error(`${id}: path point must have finite x and y, got ${point.x}, ${point.y}`);
      }
    }
  });
  if (!OFFENSE_IDS.includes(carrier) || carrier === 'C') {
    throw new Error(`carrier must be an offensive player other than C, got "${carrier}"`);
  }
}

/**
 * Recording = {
 *   seed, ticks,
 *   pos:    Float32Array(ticks * 22 * 2)   x, y at (tick * 22 + i) * 2
 *   state:  Uint8Array(ticks * 22)         STATE values
 *   foe:    Int8Array(ticks * 22)          engaged opponent's index, else -1
 *   holder: Int8Array(ticks)               index of the player with the ball, -1 = in flight
 *   ball:   Float32Array(ticks * 3)        x, y, height
 *   bodies: [{ id, role, mass }]           all 22, in PLAYER_IDS order
 *   events: [{ tick, type, who, other? }]  who/other are player ids; EVENT_TYPES; tick order
 *   result: { yards, end, tick, x, y, tacklerId }   RESULT_ENDS; tacklerId null unless tackled
 * }
 */
export function validateRecording(rec) {
  const { ticks } = rec;
  if (!(Number.isInteger(ticks) && ticks > 0)) throw new Error(`recording: ticks must be a positive integer, got ${ticks}`);
  const arrays = [
    ['pos', Float32Array, ticks * PLAYER_COUNT * 2],
    ['state', Uint8Array, ticks * PLAYER_COUNT],
    ['foe', Int8Array, ticks * PLAYER_COUNT],
    ['holder', Int8Array, ticks],
    ['ball', Float32Array, ticks * 3],
  ];
  for (const [name, Type, length] of arrays) {
    const array = rec[name];
    if (!(array instanceof Type)) throw new Error(`recording: ${name} must be a ${Type.name}`);
    if (array.length !== length) throw new Error(`recording: ${name} must have ${length} values for ${ticks} ticks, got ${array.length}`);
    const bad = array.findIndex((value) => !Number.isFinite(value));
    if (bad !== -1) throw new Error(`recording: ${name}[${bad}] is ${array[bad]}`);
  }
  rec.holder.forEach((h, t) => {
    if (h < -1 || h >= PLAYER_COUNT) throw new Error(`recording: holder[${t}] is ${h}, expected -1 to ${PLAYER_COUNT - 1}`);
  });
  rec.foe.forEach((f, i) => {
    if (f < -1 || f >= PLAYER_COUNT) throw new Error(`recording: foe[${i}] is ${f}, expected -1 to ${PLAYER_COUNT - 1}`);
  });
  if (rec.bodies.length !== PLAYER_COUNT) throw new Error(`recording: expected ${PLAYER_COUNT} bodies, got ${rec.bodies.length}`);
  rec.bodies.forEach((body, i) => {
    if (body.id !== PLAYER_IDS[i]) throw new Error(`recording: bodies[${i}] must be ${PLAYER_IDS[i]}, got ${body.id}`);
    if (!(body.mass > 0)) throw new Error(`recording: ${body.id} has mass ${body.mass}`);
  });
  let lastTick = 0;
  for (const event of rec.events) {
    if (!EVENT_TYPES.includes(event.type)) throw new Error(`recording: unknown event type "${event.type}"`);
    if (!(event.tick >= lastTick && event.tick < ticks)) throw new Error(`recording: ${event.type} event at tick ${event.tick} is out of order or past the end (${ticks} ticks)`);
    if (!(event.who in INDEX)) throw new Error(`recording: ${event.type} event names unknown player "${event.who}"`);
    lastTick = event.tick;
  }
  const { result } = rec;
  if (!RESULT_ENDS.includes(result.end)) throw new Error(`recording: unknown result end "${result.end}"`);
  if (!Number.isFinite(result.yards)) throw new Error(`recording: result yards is ${result.yards}`);
}

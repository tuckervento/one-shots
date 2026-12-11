// The playback clock. DOM-free. The timeline starts with HOLD seconds on the formation, then
// plays the recording's ticks at 30 Hz. `time` is on that whole timeline.
import { HZ } from '../sim/contract.js';

export const HOLD = 1.0; // seconds on the formation before the snap

/** Which two ticks `time` falls between, and how far along: { i, j, f }. */
export function sampleTicks(time, ticks) {
  const x = Math.min(Math.max((time - HOLD) * HZ, 0), ticks - 1);
  const i = Math.floor(x);
  return { i, j: Math.min(i + 1, ticks - 1), f: x - i };
}

/** True once the play has reached the tick where the result is known. */
export function bannerVisible(time, ticks, result) {
  const tick = Math.min(result.tick, ticks - 1);
  return time - HOLD >= tick / HZ - 1e-9;
}

export function createClock(ticks) {
  const duration = HOLD + (ticks - 1) / HZ;
  const clock = {
    duration,
    time: 0,
    speed: 1,
    playing: true,
    get finished() {
      return !clock.playing && clock.time >= duration;
    },
    update(dt) {
      if (!clock.playing) return;
      clock.time += dt * clock.speed;
      if (clock.time >= duration) {
        clock.time = duration;
        clock.playing = false;
      }
    },
    seek(time) {
      clock.time = Math.min(Math.max(time, 0), duration);
    },
    pause() {
      clock.playing = false;
    },
    play() {
      if (clock.time >= duration) clock.time = 0;
      clock.playing = true;
    },
    togglePause() {
      if (clock.playing) clock.pause();
      else clock.play();
    },
    replay() {
      clock.time = 0;
      clock.playing = true;
    },
    setSpeed(speed) {
      if (!(Number.isFinite(speed) && speed > 0)) throw new Error(`playback speed must be a positive number, got ${speed}`);
      clock.speed = speed;
    },
  };
  return clock;
}

// Pure helpers for the frame loop (no three.js, no DOM): a fixed-timestep
// stepper, frame-time statistics and bench-argument validation.

/**
 * Runs `stepFn` in fixed `dt` increments. Each `advance(elapsed)` runs at most
 * `maxSteps` steps; time beyond that is dropped (the simulation slows down
 * instead of spiraling), but the sub-step remainder is kept for smoothness.
 * Steps after the first run only while this advance has taken under `catchUpMs`,
 * so slow steps slow the simulation down rather than making slow frames slower.
 * @returns {{ advance(elapsedSeconds: number): number }} advance returns the steps run
 */
export function createFixedStepper(stepFn, dt, maxSteps, { catchUpMs = Infinity, now = () => performance.now() } = {}) {
  if (typeof stepFn !== 'function') throw new Error('createFixedStepper: stepFn must be a function');
  if (!(Number.isFinite(dt) && dt > 0)) throw new Error(`createFixedStepper: dt must be a positive number, got ${dt}`);
  if (!Number.isInteger(maxSteps) || maxSteps < 1) throw new Error(`createFixedStepper: maxSteps must be a positive integer, got ${maxSteps}`);
  if (!(catchUpMs > 0)) throw new Error(`createFixedStepper: catchUpMs must be a positive number, got ${catchUpMs}`);
  let accumulator = 0;
  return {
    advance(elapsedSeconds) {
      if (!(Number.isFinite(elapsedSeconds) && elapsedSeconds >= 0)) {
        throw new Error(`advance: elapsedSeconds must be a finite number >= 0, got ${elapsedSeconds}`);
      }
      accumulator += elapsedSeconds;
      let steps = 0;
      const start = now();
      while (accumulator >= dt && steps < maxSteps && (steps === 0 || now() - start < catchUpMs)) {
        stepFn();
        accumulator -= dt;
        steps++;
      }
      if (accumulator >= dt) accumulator %= dt; // drop the backlog beyond maxSteps
      return steps;
    },
  };
}

/**
 * Summary of frame durations (milliseconds): count, mean, 95th percentile
 * (nearest-rank) and maximum.
 * @param {number[]} frameMs
 */
export function frameStats(frameMs) {
  if (!Array.isArray(frameMs) || frameMs.length === 0) throw new Error('frameStats: expected a non-empty array of frame times');
  for (const ms of frameMs) {
    if (!(Number.isFinite(ms) && ms >= 0)) throw new Error(`frameStats: frame times must be finite numbers >= 0, got ${ms}`);
  }
  const sorted = [...frameMs].sort((a, b) => a - b);
  const frames = sorted.length;
  const avg = sorted.reduce((sum, ms) => sum + ms, 0) / frames;
  const p95 = sorted[Math.ceil(0.95 * frames) - 1];
  return { frames, avg, p95, max: sorted[frames - 1] };
}

/**
 * Rolling window over the last `windowSeconds` of frames. `push(frameSeconds)`
 * records a frame; `summary()` returns { fpsAvg, fpsMin, frames } where fpsAvg
 * is frames / time and fpsMin is the slowest frame in the window as fps.
 */
export function createFrameWindow(windowSeconds) {
  if (!(Number.isFinite(windowSeconds) && windowSeconds > 0)) throw new Error(`createFrameWindow: windowSeconds must be positive, got ${windowSeconds}`);
  const frames = [];
  let total = 0;
  return {
    push(frameSeconds) {
      if (!(Number.isFinite(frameSeconds) && frameSeconds > 0)) throw new Error(`push: frameSeconds must be a positive number, got ${frameSeconds}`);
      frames.push(frameSeconds);
      total += frameSeconds;
      // Always keep the newest frame, even if it alone exceeds the window.
      while (frames.length > 1 && total - frames[0] >= windowSeconds) total -= frames.shift();
    },
    summary() {
      if (frames.length === 0) return { fpsAvg: 0, fpsMin: 0, frames: 0 };
      return { fpsAvg: frames.length / total, fpsMin: 1 / Math.max(...frames), frames: frames.length };
    },
  };
}

/**
 * Validates a `?bench=<n>` value: a positive integer no larger than `blockCount`.
 * @param {string|null} raw the raw query-string value
 */
export function parseBenchCount(raw, blockCount) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) {
    throw new Error(`?bench expects a positive integer, got ${JSON.stringify(raw)}`);
  }
  const n = Number(raw);
  if (n > blockCount) throw new Error(`?bench=${n} exceeds the ${blockCount} blocks in the scene`);
  return n;
}

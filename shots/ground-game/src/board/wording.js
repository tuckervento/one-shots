// Result wording. Yards can be fractional and rounding can produce -0: every number the
// visitor reads goes through here.
const MINUS = '−';

/** Rounds half away from zero, and turns -0 into 0. */
function round(n, digits = 0) {
  if (!Number.isFinite(n)) throw new Error(`wording: expected a finite number, got ${n}`);
  const f = 10 ** digits;
  const r = Math.sign(n) * Math.round(Math.abs(n) * f) / f;
  return r === 0 ? 0 : r;
}

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `${MINUS}${-n}` : '0');

/** "+7 yards", "−3 yards", "No gain". */
export function yardsText(yards) {
  const r = round(yards);
  if (r === 0) return 'No gain';
  return `${signed(r)} ${Math.abs(r) === 1 ? 'yard' : 'yards'}`;
}

/** "+7", "−3", "0". */
export function yardsShort(yards) {
  return signed(round(yards));
}

/** One decimal with a sign: "+4.5", "−1.3", "0.0". */
export function signedTenth(n) {
  const r = round(n, 1);
  return r === 0 ? '0.0' : `${r > 0 ? '+' : MINUS}${Math.abs(r).toFixed(1)}`;
}

/** Change in average since the last batch, or null when there was none. */
export function avgChangeText(avg, previousAvg) {
  if (previousAvg === null || previousAvg === undefined) return null;
  return signedTenth(avg - previousAvg);
}

export function pctText(pct) {
  return `${round(pct)}%`;
}

/** Plain average to one decimal ("5.4"), keeping a real minus sign. */
export function avgText(avg) {
  const r = round(avg, 1);
  return r < 0 ? `${MINUS}${(-r).toFixed(1)}` : r.toFixed(1);
}

export function resultSentence(result) {
  switch (result.end) {
    case 'td': return 'Touchdown!';
    case 'tackle': return result.tacklerId ? `Tackled by ${result.tacklerId}` : 'Tackled';
    case 'oob': return 'Pushed out of bounds';
    case 'stopped': return 'Stopped in a pile';
    case 'time': return 'Time ran out';
    default: throw new Error(`resultSentence: unknown end "${result.end}"`);
  }
}

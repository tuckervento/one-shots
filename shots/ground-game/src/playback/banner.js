// The wording of the result banner. DOM-free.
const MINUS = '−'; // a real minus sign, not a hyphen

function yardsText(yards) {
  const rounded = Math.round(yards) + 0; // + 0 turns -0 into 0
  if (rounded === 0) return 'No gain';
  const unit = Math.abs(rounded) === 1 ? 'yard' : 'yards';
  return `${rounded > 0 ? '+' : MINUS}${Math.abs(rounded)} ${unit}`;
}

/** @returns {{ headline: string, detail: string, tone: 'good'|'neutral'|'bad' }} */
export function bannerFor(result) {
  const rounded = Math.round(result.yards) + 0;
  const tone = rounded >= 4 ? 'good' : rounded < 0 ? 'bad' : 'neutral';
  switch (result.end) {
    case 'td':
      return { headline: 'Touchdown!', detail: yardsText(result.yards), tone: 'good' };
    case 'oob':
      return { headline: yardsText(result.yards), detail: 'Out of bounds', tone };
    case 'tackle':
      return { headline: yardsText(result.yards), detail: result.tacklerId ? `Tackled by ${result.tacklerId}` : 'Tackled', tone };
    case 'stopped':
      return { headline: yardsText(result.yards), detail: 'Stopped in the backfield', tone };
    case 'time':
      return { headline: yardsText(result.yards), detail: 'Out of time', tone };
    default:
      throw new Error(`bannerFor: unknown result end "${result.end}"`);
  }
}

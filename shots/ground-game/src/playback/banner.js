// The wording of the result banner. DOM-free.
const CHIP_LABELS = {
  snap: 'Snap',
  exchange: 'Exchange',
  fake: 'Fake!',
  broken: 'Broken tackle!',
  shed: 'Defender sheds the block',
  tackle: 'Tackle',
};
const CHIP_TICKS = 30; // one second at 30 Hz

/**
 * The call-out to show at `tick`: the latest labelled event in the last second, or null.
 * It depends only on the tick, so scrubbing either way shows the right one.
 * @returns {{ label: string, age: number } | null} age in seconds
 */
export function eventChip(events, tick) {
  let found = null;
  for (const event of events) {
    if (event.tick > tick) break;
    if (CHIP_LABELS[event.type] && tick - event.tick < CHIP_TICKS) found = event;
  }
  return found && { label: CHIP_LABELS[found.type], age: (tick - found.tick) / 30 };
}

const MINUS ='−'; // a real minus sign, not a hyphen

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

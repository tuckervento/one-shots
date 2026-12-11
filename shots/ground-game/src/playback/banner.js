// The wording of the result banner. DOM-free. Yards and endings use the panel's wording, so
// the two can't disagree about a play.
import { resultSentence, round, yardsText } from '../board/wording.js';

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

/** @returns {{ headline: string, detail: string, tone: 'good'|'neutral'|'bad' }} */
export function bannerFor(result) {
  if (result.end === 'td') return { headline: 'Touchdown!', detail: yardsText(result.yards), tone: 'good' };
  const yards = round(result.yards);
  const tone = yards >= 4 ? 'good' : yards < 0 ? 'bad' : 'neutral';
  return { headline: yardsText(result.yards), detail: resultSentence(result), tone };
}

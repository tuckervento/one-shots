// Prints how every preset plays at default ratings, then what each slider does to it.
//   node scripts/calibrate.mjs [runs] [preset keys...]
// The bands these numbers should land in are tested in test/calibration.test.js.
import { defaultRatings } from '../src/sim/contract.js';
import { runBatch } from '../src/sim/batch.js';
import { I_FORM, PRESETS, makePlay } from '../src/sim/presets.js';

const n = Number(process.argv[2] ?? 100);
if (!(Number.isInteger(n) && n > 0)) throw new Error(`runs must be a positive whole number, got "${process.argv[2]}"`);
const only = process.argv.slice(3);
const unknown = only.filter((key) => !PRESETS.some((p) => p.key === key));
if (unknown.length > 0) throw new Error(`unknown preset: ${unknown.join(', ')}`);
const presets = PRESETS.filter((p) => only.length === 0 || only.includes(p.key));

const cell = (value, width = 7, digits = 1) => value.toFixed(digits).padStart(width);
const percent = (yards, test) => (yards.filter(test).length / yards.length) * 100;

const started = performance.now();
let plays = 0;
function batch(play, ratings) {
  plays += n;
  return runBatch({ play, ratings, n });
}

console.log(`Default ratings, ${n} runs each`);
console.log('preset        avg  +-se  stuff%   10+%    TD%  TD/10+   long   median');
const averages = [];
const row = (name, play) => {
  const b = batch(play, defaultRatings());
  const touchdowns = percent(b.yards, (y) => y >= 50);
  const sorted = [...b.yards].sort((x, y) => x - y);
  console.log(name.padEnd(10) + cell(b.avg) + cell(b.se, 6) + cell(b.stuffedPct, 8, 0) + cell(b.explosivePct, 7, 0)
    + cell(touchdowns, 7, 0) + cell(b.explosivePct ? touchdowns / b.explosivePct : 0, 8, 2)
    + cell(sorted.at(-1), 7, 0) + cell(sorted[Math.floor(n / 2)], 9, 0));
  return b.avg;
};
for (const { key, play } of presets) averages.push(row(key, play));
console.log(`mean of presets: ${(averages.reduce((a, b) => a + b, 0) / averages.length).toFixed(2)}`);
if (only.length === 0) row('(no paths)', makePlay(I_FORM, 'HB'));

for (const field of ['strength', 'size']) {
  console.log(`\nAverage yards by ${field} slider`);
  console.log('preset     offense 0     50    100   defense 0     50    100');
  for (const { key, play } of presets) {
    let line = key.padEnd(10);
    for (const team of ['offense', 'defense']) {
      line += '    ';
      for (const value of [0, 50, 100]) {
        const ratings = defaultRatings();
        ratings[team][field] = value;
        line += cell(batch(play, ratings).avg);
      }
    }
    console.log(line);
  }
}
console.log(`\n${((performance.now() - started) / plays).toFixed(2)} ms per play`);

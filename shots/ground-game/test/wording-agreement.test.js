// The 3D banner and the side panel both report a play's yards: they must never disagree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bannerFor } from '../src/playback/banner.js';
import { yardsText } from '../src/board/wording.js';

test('the banner and the panel show the same yards for every result, including halves', () => {
  for (let yards = -12; yards <= 50; yards += 0.25) {
    const { headline } = bannerFor({ yards, end: 'tackle', tacklerId: 'FS' });
    assert.equal(headline, yardsText(yards), `at ${yards} yards`);
  }
});

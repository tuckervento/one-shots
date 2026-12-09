import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build, loadShots, renderCards } from '../scripts/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures', 'shots');

const VALID_META = {
  title: 'T',
  pitch: 'P',
  date: '2026-01-01',
  thumbnail: 'thumb.png',
};

// Make a throwaway shots dir containing one shot. Pass `meta` to override
// shot.json fields (undefined deletes a field); `files` lists files to create.
function tempShots(t, { slug = 'demo', meta = {}, files = ['thumb.png'] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'one-shots-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, slug);
  fs.mkdirSync(dir);
  const merged = { ...VALID_META, ...meta };
  for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
  fs.writeFileSync(path.join(dir, 'shot.json'), JSON.stringify(merged));
  for (const f of files) fs.writeFileSync(path.join(dir, f), 'x');
  return root;
}

test('loadShots reads a valid static shot', () => {
  const alphaOnly = loadShots(fixtures).find((s) => s.slug === 'alpha');
  assert.deepEqual(alphaOnly, {
    slug: 'alpha',
    dir: path.join(fixtures, 'alpha'),
    title: 'Alpha',
    pitch: 'A plain static one-shot used as a test fixture.',
    date: '2026-11-01',
    thumbnail: 'thumb.png',
    built: false,
  });
});

test('loadShots rejects a shot.json missing a required field', (t) => {
  const root = tempShots(t, { meta: { pitch: undefined } });
  assert.throws(() => loadShots(root), /demo.*"pitch"/);
});

test('loadShots rejects dates that are not real YYYY-MM-DD dates', (t) => {
  for (const date of ['12/09/2026', '2026-02-30']) {
    const root = tempShots(t, { meta: { date } });
    assert.throws(() => loadShots(root), new RegExp(`demo.*"date".*${date}`), date);
  }
});

test('loadShots rejects a thumbnail file that does not exist', (t) => {
  const root = tempShots(t, { meta: { thumbnail: 'nope.png' }, files: [] });
  assert.throws(() => loadShots(root), /demo.*"thumbnail".*nope\.png.*not found/);
});

test('loadShots rejects a thumbnail path that escapes the shot folder', (t) => {
  const root = tempShots(t, { meta: { thumbnail: '../escape.png' } });
  fs.writeFileSync(path.join(root, 'escape.png'), 'x'); // exists, but outside demo/
  assert.throws(() => loadShots(root), /demo.*"thumbnail".*inside the shot folder/);
});

test('loadShots rejects folder names that are not usable slugs', (t) => {
  for (const slug of ['My Shot', 'assets', 'shared']) {
    const root = tempShots(t, { slug });
    assert.throws(() => loadShots(root), new RegExp(`"${slug}".*slug`), slug);
  }
});

test('loadShots names the shot when shot.json is missing or not valid JSON', (t) => {
  const missing = tempShots(t);
  fs.rmSync(path.join(missing, 'demo', 'shot.json'));
  assert.throws(() => loadShots(missing), /demo.*shot\.json not found/);

  const broken = tempShots(t);
  fs.writeFileSync(path.join(broken, 'demo', 'shot.json'), '{ "title": ');
  assert.throws(() => loadShots(broken), /demo.*not valid JSON/);
});

test('loadShots marks shots with a package.json as built and sorts newest first', () => {
  const shots = loadShots(fixtures);
  assert.deepEqual(
    shots.map((s) => [s.slug, s.date, s.built]),
    [
      ['beta', '2026-12-01', true],
      ['alpha', '2026-11-01', false],
    ],
  );
});

test('renderCards HTML-escapes shot metadata', () => {
  const beta = loadShots(fixtures).find((s) => s.slug === 'beta');
  const html = renderCards([beta]);
  assert.match(html, /Beta &lt;built&gt;/);
  assert.match(html, /step &amp; a pitch that needs &quot;escaping&quot;\./);
  assert.doesNotMatch(html, /<built>/);
});

test('renderCards links each card to its shot and thumbnail, preserving order', () => {
  const html = renderCards(loadShots(fixtures));
  const hrefs = [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
  const srcs = [...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, ['./beta/', './alpha/']);
  assert.deepEqual(srcs, ['./beta/thumb.png', './alpha/thumb.png']);
  assert.match(html, /<time datetime="2026-12-01">Dec 1, 2026<\/time>/);
});

test('renderCards shows a coming-soon line when there are no shots', () => {
  const html = renderCards([]);
  assert.match(html, /First one-shot coming soon/);
  assert.doesNotMatch(html, /<ul/);
});

test('build assembles static and built shots plus the index into outDir', (t) => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-shots-out-'));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outDir, 'stale.html'), 'left over from a previous build');

  build({ shotsDir: fixtures, outDir });

  const exists = (p) => fs.existsSync(path.join(outDir, p));
  const index = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  assert.match(index, /<a href="\.\/beta\/">/);
  assert.match(index, /<a href="\.\/alpha\/">/);
  assert.doesNotMatch(index, /<!-- SHOTS -->/);
  assert.ok(exists('assets/index.css'), 'index stylesheet copied');
  assert.ok(!exists('stale.html'), 'previous output cleared');
  // static shot: copied as-is, minus metadata
  assert.ok(exists('alpha/index.html') && exists('alpha/thumb.png'));
  assert.ok(!exists('alpha/shot.json'));
  // built shot: dist/ contents, plus thumbnail from the source folder
  assert.match(fs.readFileSync(path.join(outDir, 'beta/index.html'), 'utf8'), /Built fixture shot/);
  assert.ok(exists('beta/thumb.png'), 'built shot thumbnail copied from source');
  assert.ok(!exists('beta/package.json') && !exists('beta/src'), 'only dist/ is published');
});

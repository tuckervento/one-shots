// Builds the one-shots site: validates each shots/<slug>/shot.json, builds or
// copies each shot into <outDir>/<slug>/, and renders the index card grid.
// Node built-ins only — no dependencies to keep alive.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_PLACEHOLDER = '<!-- SHOTS -->';

const REQUIRED_FIELDS = ['title', 'pitch', 'date', 'thumbnail'];
const SLUG_PATTERN = /^[a-z0-9-]+$/;
// Top-level names the site itself uses in the output dir (assets/: index styles;
// shared/: reusable code for shots — see CLAUDE.md).
const RESERVED_SLUGS = new Set(['assets', 'shared']);

function fail(slug, problem) {
  throw new Error(`shot "${slug}" (shots/${slug}/shot.json): ${problem}`);
}

function validate(slug, dir, meta) {
  if (!SLUG_PATTERN.test(slug)) {
    fail(slug, `folder name is not a valid slug (use lowercase letters, digits and hyphens only)`);
  }
  if (RESERVED_SLUGS.has(slug)) {
    fail(slug, `slug is reserved for the index's own files; rename the folder`);
  }
  for (const field of REQUIRED_FIELDS) {
    if (typeof meta[field] !== 'string' || meta[field].trim() === '') {
      fail(slug, `missing required field "${field}" (expected a non-empty string)`);
    }
  }
  if (!isRealDate(meta.date)) {
    fail(slug, `"date" must be a real date in YYYY-MM-DD form, got "${meta.date}"`);
  }
  const thumbPath = path.resolve(dir, meta.thumbnail);
  if (!thumbPath.startsWith(path.resolve(dir) + path.sep)) {
    fail(slug, `"thumbnail" must be a path inside the shot folder, got "${meta.thumbnail}"`);
  }
  if (!fs.existsSync(thumbPath)) {
    fail(slug, `"thumbnail" file shots/${slug}/${meta.thumbnail} not found`);
  }
}

// Rejects both wrong formats and impossible dates like 2026-02-30
// (which Date would otherwise silently roll over to March 2).
function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function readMeta(slug, dir) {
  const metaPath = path.join(dir, 'shot.json');
  if (!fs.existsSync(metaPath)) {
    fail(slug, `shot.json not found — every folder in shots/ needs one`);
  }
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch (err) {
    fail(slug, `not valid JSON: ${err.message}`);
  }
}

/**
 * Read every shots/<slug>/shot.json under `shotsDir`.
 * Returns shot records sorted newest first.
 */
export function loadShots(shotsDir) {
  const slugs = fs
    .readdirSync(shotsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

  const shots = slugs.map((slug) => {
    const dir = path.join(shotsDir, slug);
    const meta = readMeta(slug, dir);
    validate(slug, dir, meta);
    return {
      slug,
      dir,
      title: meta.title,
      pitch: meta.pitch,
      date: meta.date,
      thumbnail: meta.thumbnail,
      built: fs.existsSync(path.join(dir, 'package.json')),
    };
  });

  // Newest first; same-day shots fall back to slug order so output is stable.
  return shots.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-01" -> "Dec 1, 2026". Done by hand so output doesn't depend on the
// build machine's locale/ICU data.
function formatDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

// Relative URL from the index to a file inside a shot, encoded per segment.
function shotUrl(slug, file = '') {
  return `./${[slug, ...file.split('/').filter(Boolean)].map(encodeURIComponent).join('/')}${file ? '' : '/'}`;
}

/**
 * Render the index card grid for `shots` (already sorted). All metadata is
 * HTML-escaped. Zero shots renders an empty-state line instead of a grid.
 */
export function renderCards(shots) {
  if (shots.length === 0) {
    return '<p class="empty">First one-shot coming soon.</p>';
  }
  const cards = shots.map(
    (shot) => `    <li class="card">
      <a href="${escapeHtml(shotUrl(shot.slug))}">
        <img src="${escapeHtml(shotUrl(shot.slug, shot.thumbnail))}" alt="" loading="lazy" decoding="async">
        <div class="card-body">
          <h2>${escapeHtml(shot.title)}</h2>
          <p>${escapeHtml(shot.pitch)}</p>
          <time datetime="${escapeHtml(shot.date)}">${escapeHtml(formatDate(shot.date))}</time>
        </div>
      </a>
    </li>`,
  );
  return `<ul class="grid">\n${cards.join('\n')}\n  </ul>`;
}

// True when `child` is `parent` or somewhere inside it.
function isWithin(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function runNpm(shot, args) {
  try {
    execFileSync('npm', args, { cwd: shot.dir, stdio: 'inherit' });
  } catch (err) {
    fail(shot.slug, `\`npm ${args.join(' ')}\` failed (${err.message})`);
  }
}

function emitShot(shot, dest) {
  if (!shot.built) {
    fs.cpSync(shot.dir, dest, {
      recursive: true,
      filter: (src) => {
        const rel = path.relative(shot.dir, src);
        return rel !== 'shot.json' && !rel.split(path.sep).includes('node_modules');
      },
    });
    return;
  }

  console.log(`\n▸ building shot "${shot.slug}"`);
  runNpm(shot, ['ci', '--no-audit', '--no-fund']);
  runNpm(shot, ['run', 'build']);
  const distDir = path.join(shot.dir, 'dist');
  if (!fs.existsSync(distDir)) {
    fail(shot.slug, `\`npm run build\` finished but produced no dist/ folder (shots/${shot.slug}/dist)`);
  }
  fs.cpSync(distDir, dest, { recursive: true });
  // The thumbnail was validated in the source folder; make sure it ships.
  const thumbDest = path.join(dest, shot.thumbnail);
  if (!fs.existsSync(thumbDest)) {
    fs.mkdirSync(path.dirname(thumbDest), { recursive: true });
    fs.copyFileSync(path.join(shot.dir, shot.thumbnail), thumbDest);
  }
}

/**
 * Build the whole site into `outDir`: clears it, copies the index assets,
 * emits every shot to <outDir>/<slug>/, and writes index.html.
 */
export function build({
  shotsDir = path.join(REPO_ROOT, 'shots'),
  outDir = path.join(REPO_ROOT, '_site'),
  templatePath = path.join(REPO_ROOT, 'index.template.html'),
  assetsDir = path.join(REPO_ROOT, 'assets'),
} = {}) {
  // outDir gets wiped below; refuse anything that would take source with it.
  for (const precious of [shotsDir, REPO_ROOT, assetsDir]) {
    if (isWithin(outDir, precious)) {
      throw new Error(`refusing to build into ${outDir}: it contains ${precious}, which would be deleted`);
    }
  }

  const template = fs.readFileSync(templatePath, 'utf8');
  if (template.split(SHOTS_PLACEHOLDER).length !== 2) {
    throw new Error(`${templatePath} must contain exactly one ${SHOTS_PLACEHOLDER} placeholder`);
  }

  const shots = loadShots(shotsDir); // validate everything before touching outDir

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.cpSync(assetsDir, path.join(outDir, 'assets'), { recursive: true });
  for (const shot of shots) {
    emitShot(shot, path.join(outDir, shot.slug));
  }
  fs.writeFileSync(path.join(outDir, 'index.html'), template.replace(SHOTS_PLACEHOLDER, renderCards(shots)));
  return shots;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const shots = build();
  console.log(`\n✓ built ${shots.length} shot(s) into _site/`);
}

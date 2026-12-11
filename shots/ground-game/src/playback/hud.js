// The playback overlay: top bar, camera switch, result banner, event chip and the transport
// dock. Plain DOM; it owns no state beyond what it last drew (so per-frame updates only touch
// the DOM when something changed).
import { CAMERAS } from './camera.js';

const CAMERA_LABELS = { behind: 'Behind', sideline: 'Sideline', overhead: 'Overhead' };
const SPEEDS = [
  { value: 0.25, label: '¼×' },
  { value: 0.5, label: '½×' },
  { value: 1, label: '1×' },
];
const ICON_PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" fill="currentColor"/></svg>';
const ICON_REPLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3a5 5 0 1 1-4.6 3.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M1.6 2.6 4 6.6 8 4.4z" fill="currentColor"/></svg>';

function el(tag, className, attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function button(className, text, attrs = {}) {
  const node = el('button', className, { type: 'button', ...attrs });
  if (text) node.textContent = text;
  return node;
}

/**
 * @param {HTMLElement} root
 * @param {{ onBack, onRunAgain, onReplay, onTogglePause, onSpeed(v:number), onCamera(mode:string),
 *           onScrubStart(), onScrub(fraction:number), onScrubEnd() }} on
 */
export function createHud(root, on) {
  const hud = el('div', 'pb-hud');

  const back = button('pb-btn pb-back', '← Back to board');
  const cams = el('div', 'pb-seg pb-cams', { role: 'group', 'aria-label': 'Camera' });
  const camButtons = CAMERAS.map((mode) => {
    const b = button('pb-seg-btn', CAMERA_LABELS[mode], { 'data-camera': mode, 'aria-pressed': 'false' });
    b.addEventListener('click', () => on.onCamera(mode));
    cams.append(b);
    return b;
  });
  const top = el('div', 'pb-top');
  top.append(back, cams);

  const banner = el('div', 'pb-banner', { role: 'status', 'aria-live': 'polite' });
  const headline = el('div', 'pb-headline');
  const detail = el('div', 'pb-detail');
  banner.append(headline, detail);

  const chip = el('div', 'pb-chip', { 'aria-hidden': 'true' });

  const scrubWrap = el('div', 'pb-scrub');
  const scrub = el('input', 'pb-range', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Scrub through the play' });
  const marks = el('div', 'pb-marks', { 'aria-hidden': 'true' });
  scrubWrap.append(marks, scrub);

  const play = button('pb-btn pb-icon pb-play', '', { 'aria-label': 'Pause' });
  play.innerHTML = ICON_PAUSE;
  const replay = button('pb-btn pb-replay');
  replay.innerHTML = `${ICON_REPLAY}<span>Replay</span>`;
  const speeds = el('div', 'pb-seg pb-speeds', { role: 'group', 'aria-label': 'Speed' });
  const speedButtons = SPEEDS.map(({ value, label }) => {
    const b = button('pb-seg-btn', label, { 'data-speed': String(value), 'aria-pressed': 'false' });
    b.addEventListener('click', () => on.onSpeed(value));
    speeds.append(b);
    return b;
  });
  const clock = el('span', 'pb-time');
  const again = button('pb-btn pb-primary pb-again', 'Run again');
  const row = el('div', 'pb-row');
  row.append(play, replay, speeds, clock, again);
  const dock = el('div', 'pb-dock');
  dock.append(scrubWrap, row);

  hud.append(top, banner, chip, dock);
  root.append(hud);

  back.addEventListener('click', () => on.onBack());
  again.addEventListener('click', () => on.onRunAgain());
  play.addEventListener('click', () => on.onTogglePause());
  replay.addEventListener('click', () => on.onReplay());
  let scrubbing = false;
  const begin = () => {
    if (scrubbing) return;
    scrubbing = true;
    on.onScrubStart();
  };
  const end = () => {
    if (!scrubbing) return;
    scrubbing = false;
    on.onScrubEnd();
  };
  scrub.addEventListener('pointerdown', begin);
  scrub.addEventListener('input', () => {
    begin(); // keyboard scrubbing arrives as input events with no pointer
    on.onScrub(Number(scrub.value) / 1000);
  });
  scrub.addEventListener('change', end);
  scrub.addEventListener('pointerup', end);
  scrub.addEventListener('pointercancel', end);
  scrub.addEventListener('blur', end);

  const last = {};
  const changed = (key, value) => {
    if (last[key] === value) return false;
    last[key] = value;
    return true;
  };

  return {
    /** Tick marks on the scrub bar: [{ fraction, label, kind }]. */
    setMarks(list) {
      marks.replaceChildren(
        ...list.map(({ fraction, label, kind }) => {
          const mark = el('span', `pb-mark pb-mark-${kind}`, { title: label });
          mark.style.left = `${fraction * 100}%`;
          return mark;
        }),
      );
    },
    /** Redraws what changed. `banner` and `chip` may be null. */
    update(s) {
      if (changed('playing', s.playing)) {
        play.innerHTML = s.playing ? ICON_PAUSE : ICON_PLAY;
        play.setAttribute('aria-label', s.playing ? 'Pause' : 'Play');
      }
      if (changed('camera', s.camera)) camButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.camera === s.camera)));
      if (changed('speed', s.speed)) speedButtons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === s.speed)));
      if (!scrubbing) {
        const value = Math.round(s.fraction * 1000);
        if (changed('scrub', value)) {
          scrub.value = String(value);
          scrub.style.setProperty('--fill', `${value / 10}%`);
        }
      } else {
        scrub.style.setProperty('--fill', `${Number(scrub.value) / 10}%`);
      }
      if (changed('clock', s.clock)) clock.textContent = s.clock;
      const bannerKey = s.banner ? `${s.banner.headline}|${s.banner.detail}|${s.banner.tone}` : '';
      if (changed('banner', bannerKey)) {
        if (s.banner) {
          headline.textContent = s.banner.headline;
          detail.textContent = s.banner.detail;
          banner.dataset.tone = s.banner.tone;
        }
        banner.classList.toggle('pb-show', Boolean(s.banner));
      }
      const chipKey = s.chip ? s.chip.label : '';
      if (changed('chip', chipKey)) {
        if (s.chip) chip.textContent = s.chip.label;
        chip.classList.toggle('pb-show', Boolean(s.chip));
      }
      if (changed('finished', s.finished)) again.classList.toggle('pb-pulse', s.finished);
    },
    destroy() {
      hud.remove();
    },
  };
}

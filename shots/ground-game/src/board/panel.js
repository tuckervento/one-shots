// The side panel: presets, Snap, results, team sliders and the selected player. Plain DOM
// built once; render(state) only updates what changed so sliders keep focus while dragged.
import './board.css';
import { PRESETS } from '../sim/presets.js';
import { exchangeMode } from '../sim/exchange.js';
import { formationWarnings } from '../sim/legality.js';
import { isOffense, ratingFor, INDEX } from '../sim/contract.js';
import { fullName } from './names.js';
import { binYards } from './histogram.js';
import { yardsText, signedTenth, avgChangeText, pctText, resultSentence, yardsShort } from './wording.js';

const NS = 'http://www.w3.org/2000/svg';

function h(tag, className, parent, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

function s(tag, attrs, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.append(node);
  return node;
}

let uid = 0;

/** A labelled 0-100 range input. `set` updates the thumb without firing onInput. */
function slider(parent, label, onInput, tone) {
  const id = `gg-slider-${++uid}`;
  const row = h('div', `slider-row ${tone ?? ''}`, parent);
  const top = h('div', 'slider-top', row);
  const lab = h('label', 'slider-label', top, label);
  lab.htmlFor = id;
  const out = h('output', 'slider-value', top);
  out.htmlFor = id;
  const input = h('input', 'slider-input', row);
  Object.assign(input, { type: 'range', min: 0, max: 100, step: 1, id });
  input.addEventListener('input', () => onInput(Number(input.value)));
  return {
    row,
    label: lab,
    set(value) {
      if (Number(input.value) !== value) input.value = value;
      out.textContent = String(Math.round(value));
    },
  };
}

const HIST = { w: 300, h: 112, left: 6, right: 6, top: 14, base: 92 };

export function createPanel(el, { onPreset, onRatings, onCarrier, onClearPath, onSnap, onBatch }) {
  let state = null;
  let lastBatch = null;
  let lastPrevious = null;
  let lastSelected = undefined;

  const root = h('div', 'panel-root', el);

  // ---- preset picker ----
  const presetSection = h('section', 'p-section p-presets', root);
  h('h2', 'p-title', presetSection, 'Pick a play');
  const presetGrid = h('div', 'preset-grid', presetSection);
  presetGrid.setAttribute('role', 'group');
  presetGrid.setAttribute('aria-label', 'Plays');
  const presetButtons = PRESETS.map((preset) => {
    const b = h('button', 'preset-button', presetGrid, preset.name);
    b.type = 'button';
    b.addEventListener('click', () => onPreset(preset.key));
    return b;
  });
  const blurb = h('p', 'preset-blurb', presetSection);

  // ---- actions ----
  const actions = h('div', 'p-actions', root);
  const snap = h('button', 'btn-snap', actions);
  snap.type = 'button';
  h('span', 'btn-snap-icon', snap).setAttribute('aria-hidden', 'true');
  h('span', '', snap, 'Snap');
  snap.addEventListener('click', () => onSnap());
  const batchButton = h('button', 'btn-batch', actions, 'Run it 100×');
  batchButton.type = 'button';
  batchButton.addEventListener('click', () => onBatch());

  // ---- exchange badge and warnings ----
  const notes = h('div', 'p-notes', root);
  const exchangeBadge = h('p', 'exchange', notes);
  const exchangeTag = h('span', 'exchange-tag', exchangeBadge);
  const exchangeText = h('span', 'exchange-text', exchangeBadge);
  const warnings = h('ul', 'warnings', notes);

  // ---- results ----
  const results = h('section', 'p-section p-results', root);
  const last = h('div', 'last-result', results);
  const lastLabel = h('span', 'p-kicker', last, 'Last snap');
  const lastYards = h('strong', 'last-yards', last);
  const lastSentence = h('span', 'last-sentence', last);

  const batchBox = h('div', 'batch', results);
  const batchHead = h('div', 'batch-head', batchBox);
  const avgBlock = h('div', 'avg-block', batchHead);
  h('span', 'p-kicker', avgBlock, '100 runs, average');
  const avgLine = h('div', 'avg-line', avgBlock);
  const avgValue = h('strong', 'avg-value', avgLine);
  const avgSe = h('span', 'avg-se', avgLine);
  const delta = h('span', 'delta', batchHead);
  const tiles = h('div', 'tiles', batchBox);
  const tileEls = {};
  for (const [key, label] of [['stuffed', 'Stuffed'], ['explosive', '10+ yards'], ['longest', 'Longest']]) {
    const tile = h('div', 'tile', tiles);
    tileEls[key] = h('strong', 'tile-value', tile);
    h('span', 'tile-label', tile, label).title = key === 'stuffed' ? 'Runs that gained 0 yards or less' : '';
  }
  const histBox = h('figure', 'hist', batchBox);
  const readout = h('p', 'hist-readout', histBox);
  const histSvg = s('svg', { class: 'hist-svg', viewBox: `0 0 ${HIST.w} ${HIST.h}`, role: 'img' }, histBox);
  const legend = h('div', 'hist-legend', histBox);
  for (const [cls, text] of [['loss', 'Loss'], ['gain', 'Gain'], ['big', '10+ yards'], ['prev', 'Previous 100']]) {
    const item = h('span', 'legend-item', legend);
    h('i', `swatch ${cls}`, item);
    item.append(text);
  }
  const histTable = h('table', 'sr-only', histBox);
  const emptyBatch = h('p', 'empty-note', results, 'Run it 100× to see how the play does over many snaps.');

  // ---- team sliders ----
  const team = h('section', 'p-section p-team', root);
  h('h2', 'p-title', team, 'Teams');
  h('p', 'team-help', team, 'Strength always helps. Size trades speed for power: bigger players win up the middle but are slower getting outside.');
  const teamSliders = {};
  for (const side of ['offense', 'defense']) {
    const group = h('div', `team-group ${side}`, team);
    const head = h('h3', 'team-name', group);
    h('i', 'swatch ' + side, head);
    head.append(side === 'offense' ? 'Offense' : 'Defense');
    for (const field of ['size', 'strength']) {
      teamSliders[`${side}.${field}`] = slider(group, field === 'size' ? 'Size' : 'Strength', (v) => {
        onRatings({ ...state.ratings, [side]: { ...state.ratings[side], [field]: v } });
      }, side);
    }
  }

  // ---- selected player ----
  const sel = h('section', 'p-section p-selected', root);
  const selHead = h('div', 'sel-head', sel);
  const selName = h('h2', 'p-title', selHead);
  const selSide = h('span', 'sel-side', selHead);
  const selEmpty = h('p', 'empty-note', sel, 'Click a player on the board to change their size and strength, or to give them the ball.');
  const selBody = h('div', 'sel-body', sel);
  const selSliders = {};
  for (const field of ['size', 'strength']) {
    selSliders[field] = slider(selBody, field === 'size' ? 'Size' : 'Strength', (v) => {
      const id = state.selectedId;
      const current = state.ratings.overrides[id] ?? {};
      onRatings({ ...state.ratings, overrides: { ...state.ratings.overrides, [id]: { ...current, [field]: v } } });
    });
  }
  const selOverride = h('p', 'sel-override', selBody);
  const resetButton = h('button', 'btn-small', selBody, 'Reset to team ratings');
  resetButton.type = 'button';
  resetButton.addEventListener('click', () => {
    const { [state.selectedId]: _removed, ...rest } = state.ratings.overrides;
    onRatings({ ...state.ratings, overrides: rest });
  });
  const offenseOnly = h('div', 'sel-offense', selBody);
  const carrierButton = h('button', 'btn-small carrier-toggle', offenseOnly);
  carrierButton.type = 'button';
  carrierButton.addEventListener('click', () => onCarrier(state.selectedId));
  const clearButton = h('button', 'btn-small', offenseOnly, 'Clear arrow');
  clearButton.type = 'button';
  clearButton.addEventListener('click', () => onClearPath(state.selectedId));
  const carrierNote = h('p', 'sel-note', offenseOnly);

  // ---- histogram ----
  function barPath(x, y, w, hgt, r) {
    const rr = Math.min(r, w / 2, hgt);
    return `M${x} ${y + hgt}V${y + rr}Q${x} ${y} ${x + rr} ${y}H${x + w - rr}Q${x + w} ${y} ${x + w} ${y + rr}V${y + hgt}Z`;
  }

  function drawHistogram(batch, previous) {
    histSvg.replaceChildren();
    const bins = binYards(batch.yards);
    const prevBins = previous ? binYards(previous.yards) : null;
    const max = Math.max(8, ...bins.map((b) => b.count), ...(prevBins ?? []).map((b) => b.count));
    const slot = (HIST.w - HIST.left - HIST.right) / bins.length;
    const scale = (HIST.base - HIST.top) / max;
    const xOf = (i) => HIST.left + i * slot;
    s('title', {}, histSvg).textContent = `Histogram of ${batch.yards.length} runs, in 2-yard groups.`;

    // Gridline at the top of the scale, and the baseline.
    s('line', { class: 'hist-grid', x1: HIST.left, x2: HIST.w - HIST.right, y1: HIST.base - max * scale, y2: HIST.base - max * scale }, histSvg);
    const zeroIndex = bins.findIndex((b) => b.lo === 0);
    s('line', { class: 'hist-zero', x1: xOf(zeroIndex), x2: xOf(zeroIndex), y1: HIST.top - 6, y2: HIST.base + 3 }, histSvg);

    if (prevBins) {
      const d = prevBins.map((b, i) => `${i === 0 ? 'M' : 'L'}${xOf(i)} ${HIST.base - b.count * scale}H${xOf(i) + slot}`).join('');
      s('path', { class: 'hist-prev', d }, histSvg);
    }
    bins.forEach((b, i) => {
      const kind = b.lo >= 10 ? 'big' : b.lo >= 0 ? 'gain' : 'loss';
      const hgt = b.count * scale;
      if (b.count > 0) s('path', { class: `bar ${kind}`, d: barPath(xOf(i) + 1, HIST.base - hgt, slot - 2, hgt, 3) }, histSvg);
      const hit = s('rect', { class: 'bar-hit', x: xOf(i), y: HIST.top - 6, width: slot, height: HIST.base - HIST.top + 6, tabindex: '-1' }, histSvg);
      const text = `${b.label} yards: ${b.count} ${b.count === 1 ? 'run' : 'runs'}`;
      hit.addEventListener('pointerenter', () => { readout.textContent = text; });
      hit.addEventListener('pointerdown', () => { readout.textContent = text; });
    });
    // Count above the tallest bar.
    const tallest = bins.reduce((best, b, i) => (b.count > bins[best].count ? i : best), 0);
    if (bins[tallest].count > 0) {
      const t = s('text', { class: 'hist-count', x: xOf(tallest) + slot / 2, y: HIST.base - bins[tallest].count * scale - 3, 'text-anchor': 'middle' }, histSvg);
      t.textContent = String(bins[tallest].count);
    }
    s('line', { class: 'hist-base', x1: HIST.left, x2: HIST.w - HIST.right, y1: HIST.base, y2: HIST.base }, histSvg);
    // Axis labels at bin edges.
    for (const edge of [-4, 0, 10, 20]) {
      const i = bins.findIndex((b) => b.lo === edge);
      const t = s('text', { class: 'hist-tick', x: xOf(i), y: HIST.base + 14, 'text-anchor': 'middle' }, histSvg);
      t.textContent = edge === 20 ? '20+' : yardsShort(edge);
    }

    histTable.replaceChildren();
    h('caption', '', histTable, 'Runs by yards gained');
    for (const b of bins) {
      const tr = h('tr', '', histTable);
      h('th', '', tr, `${b.label} yards`);
      h('td', '', tr, String(b.count));
    }
    readout.textContent = 'Yards gained, in 2-yard bars. Hover or tap a bar for the count.';
  }

  // ---- render ----
  function render(next) {
    state = next;
    const { play, ratings, selectedId, presetKey, lastResult, batch, previousBatch } = next;

    PRESETS.forEach((preset, i) => presetButtons[i].setAttribute('aria-pressed', String(preset.key === presetKey)));
    const preset = PRESETS.find((p) => p.key === presetKey);
    if (presetKey !== null && !preset) throw new Error(`panel: unknown presetKey "${presetKey}"`);
    blurb.textContent = preset ? preset.blurb : 'Your own play. Pick a play above to start over.';

    const mode = exchangeMode(play);
    exchangeBadge.dataset.mode = mode;
    const who = fullName(play.carrier);
    exchangeTag.textContent = { handoff: 'Handoff', pitch: 'Pitch', keep: 'QB keeps it' }[mode];
    exchangeText.textContent = {
      handoff: `Quarterback hands it to the ${who.toLowerCase()}`,
      pitch: `Quarterback pitches it out to the ${who.toLowerCase()}`,
      keep: 'Quarterback runs it himself',
    }[mode];

    const warn = formationWarnings(play.players);
    warnings.replaceChildren(...warn.map((w) => h('li', 'warning', null, w)));
    warnings.hidden = warn.length === 0;

    // Last result
    if (lastResult) {
      last.hidden = false;
      lastYards.textContent = yardsText(lastResult.yards);
      lastYards.dataset.tone = Math.round(lastResult.yards) < 0 ? 'loss' : Math.round(lastResult.yards) >= 10 ? 'big' : 'gain';
      lastSentence.textContent = resultSentence(lastResult, fullName);
    } else {
      last.hidden = true;
    }

    // Batch
    batchBox.hidden = !batch;
    emptyBatch.hidden = Boolean(batch);
    if (batch) {
      avgValue.textContent = signedTenth(batch.avg);
      avgSe.textContent = `± ${batch.se.toFixed(1)} yd`;
      const change = previousBatch ? avgChangeText(batch.avg, previousBatch.avg) : null;
      delta.hidden = change === null;
      if (change !== null) {
        const dir = change.startsWith('+') ? 'up' : change === '0.0' ? 'flat' : 'down';
        delta.dataset.dir = dir;
        delta.textContent = `${{ up: '▲', down: '▼', flat: '●' }[dir]} ${change} vs last 100`;
      }
      tileEls.stuffed.textContent = pctText(batch.stuffedPct);
      tileEls.explosive.textContent = pctText(batch.explosivePct);
      tileEls.longest.textContent = yardsShort(Math.max(...batch.yards));
      if (batch !== lastBatch || previousBatch !== lastPrevious) {
        lastBatch = batch;
        lastPrevious = previousBatch;
        drawHistogram(batch, previousBatch);
      }
    }

    // Team sliders
    for (const side of ['offense', 'defense']) {
      for (const field of ['size', 'strength']) teamSliders[`${side}.${field}`].set(ratings[side][field]);
    }

    // Selected player
    const hasSel = selectedId !== null;
    selEmpty.hidden = hasSel;
    selBody.hidden = !hasSel;
    selSide.hidden = !hasSel;
    selName.textContent = hasSel ? fullName(selectedId) : 'Selected player';
    if (hasSel) {
      if (!(selectedId in INDEX)) throw new Error(`panel: unknown selectedId "${selectedId}"`);
      const offense = isOffense(selectedId);
      selSide.textContent = offense ? 'Offense' : 'Defense';
      selSide.dataset.side = offense ? 'offense' : 'defense';
      for (const field of ['size', 'strength']) selSliders[field].row.classList.toggle('defense', !offense);
      const effective = ratingFor(selectedId, ratings);
      selSliders.size.set(effective.size);
      selSliders.strength.set(effective.strength);
      const override = ratings.overrides[selectedId];
      const custom = Boolean(override) && (override.size !== undefined || override.strength !== undefined);
      selOverride.textContent = custom ? 'Custom ratings for this player.' : 'Using the team ratings.';
      resetButton.disabled = !custom;
      offenseOnly.hidden = !offense;
      if (offense) {
        const isCarrier = selectedId === play.carrier;
        const isCenter = selectedId === 'C';
        carrierButton.textContent = isCarrier ? 'Carries the ball' : 'Give them the ball';
        carrierButton.setAttribute('aria-pressed', String(isCarrier));
        carrierButton.disabled = isCarrier || isCenter;
        carrierNote.textContent = isCenter ? 'The center snaps the ball, so he can’t carry it.' : isCarrier ? 'Pick another player to hand the ball to someone else.' : '';
        carrierNote.hidden = carrierNote.textContent === '';
        clearButton.disabled = play.players[INDEX[selectedId]].path.length === 0;
      }
    }
    if (selectedId !== lastSelected) {
      lastSelected = selectedId;
      if (hasSel) scrollSelectedIntoView();
    }
  }

  // Only when the panel is its own scroller (desktop); on a phone the page scrolls and
  // jumping away from the board would be worse than having the card below.
  function scrollSelectedIntoView() {
    if (el.scrollHeight <= el.clientHeight + 1) return;
    const box = el.getBoundingClientRect();
    const card = sel.getBoundingClientRect();
    if (card.top < box.top || card.bottom > box.bottom) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollTo({ top: el.scrollTop + (card.bottom - box.bottom) + 12, behavior: smooth ? 'smooth' : 'auto' });
    }
  }

  return {
    render,
    destroy() {
      root.remove();
    },
  };
}

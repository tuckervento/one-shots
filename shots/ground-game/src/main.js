// Entry point: owns the state and wires the board, panel, sim and 3D playback together.
import './style.css';
import { defaultRatings } from './sim/contract.js';
import { PRESETS } from './sim/presets.js';
import { simulate } from './sim/simulate.js';
import { runBatch } from './sim/batch.js';
import { createBoard } from './board/board.js';
import { createPanel } from './board/panel.js';
import { clearPath, setCarrier } from './board/logic.js';

const BATCH_RUNS = 100;

const lab = document.querySelector('.lab');
const topbar = document.querySelector('.topbar');
const playbackEl = document.getElementById('playback');

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

let state = {
  play: PRESETS[0].play,
  ratings: defaultRatings(),
  selectedId: null,
  presetKey: PRESETS[0].key, // null once the play has been edited
  lastResult: null, // a Recording's result
  batch: null, // what runBatch returns
  previousBatch: null,
};

function update(changes) {
  state = { ...state, ...changes };
  board.render(state);
  panel.render(state);
}

const editPlay = (play) => update({ play, presetKey: null });

// --- 3D playback -------------------------------------------------------------
// three.js is most of the download, so it loads after the board is up.
let playbackLoad = null;
let returnFocus = null; // what had focus on the board when the play started
let snapping = false;

function loadPlayback() {
  playbackLoad ??= import('./playback/playback.js')
    .then(({ createPlayback }) => createPlayback(playbackEl, { onBack: backToBoard, onRunAgain: snap }))
    .catch((err) => {
      playbackLoad = null; // a dropped connection can be retried with another Snap
      throw err;
    });
  return playbackLoad;
}

function showPlayback() {
  if (!playbackEl.hidden) return;
  returnFocus = document.activeElement;
  playbackEl.hidden = false;
  lab.inert = topbar.inert = true; // nothing behind the 3D view should take focus
}

function hidePlayback() {
  playbackEl.hidden = true;
  lab.inert = topbar.inert = false;
  if (returnFocus) returnFocus.focus({ preventScroll: true });
}

/** Runs the current play with fresh luck and shows it. */
async function snap() {
  if (snapping) return;
  snapping = true;
  clearError();
  try {
    const recording = simulate({ play: state.play, ratings: state.ratings, seed: randomSeed() });
    playbackEl.setAttribute('aria-busy', 'true');
    showPlayback();
    const playback = await loadPlayback();
    playback.show(recording);
    update({ lastResult: recording.result });
  } catch (err) {
    hidePlayback();
    showError('Couldn’t run the play', err);
  } finally {
    playbackEl.removeAttribute('aria-busy');
    snapping = false;
  }
}

async function backToBoard() {
  hidePlayback();
  (await loadPlayback()).stop();
}

// --- errors --------------------------------------------------------------------
function clearError() {
  document.querySelector('.fatal')?.remove();
}

function showError(what, err) {
  console.error(`${what}:`, err);
  clearError();
  const message = document.createElement('p');
  message.className = 'fatal';
  message.setAttribute('role', 'alert');
  message.textContent = `${what}: ${err.message}`;
  document.body.append(message);
}

// --- board and panel -----------------------------------------------------------
const board = createBoard(document.getElementById('board'), {
  onPlayChange: editPlay,
  onSelect: (selectedId) => update({ selectedId }),
});

const panel = createPanel(document.getElementById('panel'), {
  onPreset(key) {
    const preset = PRESETS.find((p) => p.key === key);
    update({ play: preset.play, presetKey: key });
  },
  onRatings: (ratings) => update({ ratings }),
  onCarrier: (id) => editPlay(setCarrier(state.play, id)),
  onClearPath: (id) => editPlay(clearPath(state.play, id)),
  onSnap: snap,
  onBatch() {
    clearError();
    try {
      const batch = runBatch({ play: state.play, ratings: state.ratings, n: BATCH_RUNS });
      update({ batch, previousBatch: state.batch });
    } catch (err) {
      showError('Couldn’t run the plays', err);
    }
  },
});

update({});

// Fetch the 3D view while the visitor looks at the board. A failure here is only a missed
// head start: Snap tries again, and reports it.
setTimeout(() => loadPlayback().catch((err) => console.warn('3D view did not preload:', err)), 600);

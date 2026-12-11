// HUD (PLAN 3.4): score counter, "New city" (N) and "Free camera" (C), and the desktop-only notice.
// The markup lives in index.html (#hud, #score, #new-city, #touch-notice) and
// outlives worlds: New city rebuilds the world, never the HUD.
//
//   createHud({ onNewCity, onToggleCamera, doc?, win? }) -> { setScore(n), setFreeCamera(on), dispose() }
//   setScore only touches the DOM when the value changed.
export function createHud({ onNewCity, onToggleCamera, doc = document, win = window }) {
  const need = (id) => {
    const element = doc.getElementById(id);
    if (!element) throw new Error(`hud: index.html is missing #${id}`);
    return element;
  };
  const scoreEl = need('score');
  const button = need('new-city');
  const cameraButton = need('free-camera');
  const hint = need('hint');
  const notice = need('touch-notice');

  const onClick = () => {
    button.blur(); // so Space/Enter afterwards doesn't rebuild the city again
    onNewCity();
  };
  button.addEventListener('click', onClick);

  const onCameraClick = () => {
    cameraButton.blur(); // so Space fires instead of pressing it again
    onToggleCamera();
  };
  cameraButton.addEventListener('click', onCameraClick);

  const onKey = (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'n') onNewCity();
    else if (key === 'c') onToggleCamera();
  };
  win.addEventListener('keydown', onKey);

  notice.hidden = !win.matchMedia('(pointer: coarse)').matches;

  let shown = null;
  function setScore(n) {
    if (n === shown) return;
    shown = n;
    scoreEl.textContent = String(n);
  }
  setScore(0);

  const aimHint = hint.textContent;
  const aimLabel = cameraButton.textContent;
  function setFreeCamera(on) {
    cameraButton.textContent = on ? 'Back to cannon (C)' : aimLabel;
    hint.textContent = on ? 'Drag: orbit · Right-drag: slide\nScroll: zoom · Space: fire' : aimHint;
  }

  return {
    setScore,
    setFreeCamera,
    dispose() {
      button.removeEventListener('click', onClick);
      cameraButton.removeEventListener('click', onCameraClick);
      win.removeEventListener('keydown', onKey);
    },
  };
}

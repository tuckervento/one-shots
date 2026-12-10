// HUD (PLAN 3.4): score counter, "New city" button, and the desktop-only notice.
// The markup lives in index.html (#hud, #score, #new-city, #touch-notice) and
// outlives worlds: New city rebuilds the world, never the HUD.
// The controls hint is the launcher panel's own line ("Click to fire - Scroll: power - [ ]: size").
//
//   createHud({ onNewCity, doc?, win? }) -> { setScore(n), dispose() }
//   setScore only touches the DOM when the value changed.
export function createHud({ onNewCity, doc = document, win = window }) {
  const need = (id) => {
    const element = doc.getElementById(id);
    if (!element) throw new Error(`hud: index.html is missing #${id}`);
    return element;
  };
  const scoreEl = need('score');
  const button = need('new-city');
  const notice = need('touch-notice');

  const onClick = () => {
    button.blur(); // so Space/Enter afterwards doesn't rebuild the city again
    onNewCity();
  };
  button.addEventListener('click', onClick);

  notice.hidden = !win.matchMedia('(pointer: coarse)').matches;

  let shown = null;
  function setScore(n) {
    if (n === shown) return;
    shown = n;
    scoreEl.textContent = String(n);
  }
  setScore(0);

  return {
    setScore,
    dispose() {
      button.removeEventListener('click', onClick);
    },
  };
}

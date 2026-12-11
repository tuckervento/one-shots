// The 2D play board: a top-down SVG field, drawn in yards (x right, y downfield, flipped
// for the screen). The offense is draggable, arrows are drawn freehand, and the defense
// lines up from alignDefense on every render. State lives in main.js; this module only
// reports edits through callbacks and draws whatever render(state) gives it.
import './board.css';
import { alignDefense } from '../sim/align.js';
import { bodyFor } from '../sim/bodies.js';
import { DEFENSE_IDS, OFFENSE_IDS, HALF_WIDTH, MAX_X } from '../sim/contract.js';
import { FIELD_LIMITS, movePlayer, setPath, simplifyPath } from './logic.js';
import { shortLabel, fullName } from './names.js';

const NS = 'http://www.w3.org/2000/svg';
const MIN_VIEW_WIDTH = 38.5; // wide enough for receivers split to 18 yards either side
const VIEW_CENTER_Y = 0.5; // the view is centred between about -13 and +14 yards
const EDGE = 1; // yards of margin that keep a player's whole disc on screen
const HASH_X = 3.08;
const NUDGE = 0.5;
const MIN_DRAW_LENGTH = 0.8; // a shorter drag than this is a click, not an arrow
const MIN_SAMPLE_GAP = 0.25;
const TOOLS = [
  { key: 'move', name: 'Move', shortcut: 'M', hint: 'Drag a player to move them. Their arrow comes along.' },
  { key: 'draw', name: 'Draw arrow', shortcut: 'D', hint: 'Drag out of an offensive player to draw their route.' },
];

function svg(name, attrs = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.append(node);
  return node;
}

function html(name, className, parent, text) {
  const node = document.createElement(name);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

// Disc radius in yards from weight, so a size slider is visible on the board. Linemen stand
// 1.4 yards apart: at average size their discs must stay under 0.7 or they hide each other.
let radiusBoost = 1;
const radiusFor = (mass) => 0.6 * Math.sqrt(mass / 250) * radiusBoost;

export function createBoard(el, { onPlayChange, onSelect }) {
  let state = null;
  let tool = 'move';
  let drag = null; // { kind: 'move'|'draw', id, pointerId, ... }
  let pixelsPerYard = 10;
  let hitRadius = 2;
  let limits = FIELD_LIMITS; // the part of the field on screen: a player dragged past it couldn't be dragged back
  let pendingMove = null;
  let frame = 0;

  // ---- DOM ----
  const root = html('div', 'board-root', el);
  const field = svg('svg', { class: 'board-svg', role: 'application', 'aria-label': 'Play board. Offense at the bottom, driving up the field.' }, root);
  const defs = svg('defs', {}, field);
  for (const kind of ['carrier', 'route']) {
    const marker = svg('marker', { id: `bd-arrow-${kind}`, class: `arrowhead ${kind}`, viewBox: '0 0 10 10', refX: '7', refY: '5', markerWidth: '4', markerHeight: '4', orient: 'auto' }, defs);
    svg('path', { d: 'M0 0L10 5L0 10z' }, marker);
  }

  const fieldLayer = svg('g', { class: 'field-layer' }, field);
  const numbers = [];
  for (let band = -50; band < 50; band += 5) {
    if (((band + 50) / 5) % 2 === 0) svg('rect', { class: 'stripe', x: -HALF_WIDTH, y: -(band + 5), width: HALF_WIDTH * 2, height: 5 }, fieldLayer);
  }
  for (let yd = -50; yd <= 50; yd++) {
    if (yd % 5 === 0 && yd !== 0) svg('line', { class: 'yard-line', x1: -HALF_WIDTH, x2: HALF_WIDTH, y1: -yd, y2: -yd }, fieldLayer);
    else if (yd % 5 !== 0) {
      svg('line', { class: 'hash', x1: -HASH_X - 0.3, x2: -HASH_X + 0.3, y1: -yd, y2: -yd }, fieldLayer);
      svg('line', { class: 'hash', x1: HASH_X - 0.3, x2: HASH_X + 0.3, y1: -yd, y2: -yd }, fieldLayer);
    }
    if (yd % 10 === 0 && yd !== 0) {
      for (const side of [-1, 1]) {
        const t = svg('text', { class: 'yard-number', y: -yd + 0.55, 'text-anchor': 'middle' }, fieldLayer);
        t.textContent = String(50 - Math.abs(yd));
        numbers.push({ node: t, side });
      }
    }
  }
  svg('line', { class: 'scrimmage', x1: -HALF_WIDTH, x2: HALF_WIDTH, y1: 0, y2: 0 }, fieldLayer);
  const losLabel = svg('text', { class: 'los-label', y: -0.45 }, fieldLayer);
  losLabel.textContent = 'LINE OF SCRIMMAGE';

  const pathLayer = svg('g', { class: 'path-layer' }, field);
  const pathNodes = {};
  for (const id of OFFENSE_IDS) pathNodes[id] = svg('polyline', { class: 'route', 'marker-end': 'url(#bd-arrow-route)' }, pathLayer);
  const preview = svg('polyline', { class: 'route preview', 'marker-end': 'url(#bd-arrow-route)' }, pathLayer);
  preview.style.display = 'none';

  const playerLayer = svg('g', { class: 'player-layer' }, field);
  const nodes = {};
  for (const id of [...DEFENSE_IDS, ...OFFENSE_IDS]) {
    const offense = OFFENSE_IDS.includes(id);
    const g = svg('g', { class: `player ${offense ? 'offense' : 'defense'}`, tabindex: '0', role: 'button', 'data-id': id }, playerLayer);
    const hit = svg('circle', { class: 'hit', r: hitRadius }, g);
    const focusRing = svg('circle', { class: 'focus-ring' }, g);
    const selectRing = svg('circle', { class: 'select-ring' }, g);
    const carrierRing = svg('circle', { class: 'carrier-ring' }, g);
    const body = svg(id === 'C' ? 'rect' : 'circle', { class: 'body' }, g);
    const label = svg('text', { class: 'label', y: 0.3 }, g);
    label.textContent = shortLabel(id);
    let ball = null;
    if (offense) {
      ball = svg('g', { class: 'ball' }, g);
      svg('ellipse', { rx: 0.62, ry: 0.38, transform: 'rotate(-35)' }, ball);
      svg('path', { d: 'M-0.25 0.2L0.25 -0.2', transform: 'rotate(0)' }, ball);
    }
    nodes[id] = { g, hit, focusRing, selectRing, carrierRing, body, label, ball, id, offense, r: 0, lastKey: '' };
  }

  // Toolbar and hint are plain HTML over the SVG.
  const toolbar = html('div', 'board-tools', root);
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Tool');
  const toolButtons = {};
  for (const t of TOOLS) {
    const b = html('button', 'tool-button', toolbar);
    b.type = 'button';
    b.dataset.tool = t.key;
    html('span', 'tool-name', b, t.name);
    html('kbd', '', b, t.shortcut);
    b.addEventListener('click', () => setTool(t.key));
    toolButtons[t.key] = b;
  }
  const hint = html('p', 'board-hint', root);
  hint.setAttribute('aria-live', 'polite');

  function setTool(key) {
    tool = key;
    root.dataset.tool = key;
    for (const t of TOOLS) toolButtons[t.key].setAttribute('aria-pressed', String(t.key === key));
    hint.textContent = TOOLS.find((t) => t.key === key).hint;
  }
  setTool('move');

  // ---- layout ----
  function layout() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    // Wide enough for everyone, even after the window shrinks around a player out wide.
    const widest = state ? Math.max(...state.play.players.map((p) => Math.abs(p.x))) : 0;
    const width = Math.min(HALF_WIDTH * 2, Math.max(MIN_VIEW_WIDTH, 27 * aspect, 2 * (widest + EDGE)));
    const height = width / aspect;
    limits = {
      x: Math.min(FIELD_LIMITS.x, width / 2 - EDGE),
      y: Math.max(FIELD_LIMITS.y, VIEW_CENTER_Y - height / 2 + EDGE),
    };
    field.setAttribute('viewBox', `${-width / 2} ${-(VIEW_CENTER_Y + height / 2)} ${width} ${height}`);
    pixelsPerYard = w / width;
    hitRadius = Math.max(1.9, 24 / pixelsPerYard);
    for (const n of Object.values(nodes)) n.hit.setAttribute('r', hitRadius);
    for (const { node, side } of numbers) node.setAttribute('x', side * (width / 2 - 2.4));
    // Small screens get a little bigger discs so the labels stay readable.
    radiusBoost = Math.min(1.05, Math.max(1, 17 / pixelsPerYard));
    for (const n of Object.values(nodes)) n.r = 0;
    if (state) render(state);
    const fontSize = Math.max(0.75, 9.5 / pixelsPerYard);
    root.style.setProperty('--label-size', `${fontSize}px`);
    losLabel.setAttribute('x', -width / 2 + 0.6);
  }
  const resizeObserver = new ResizeObserver(layout);
  resizeObserver.observe(el);
  layout();

  // ---- drawing the state ----
  const place = (node, x, y) => {
    node.g.style.transform = `translate(${x}px, ${-y}px)`;
  };

  function sizeNode(node, mass) {
    const r = radiusFor(mass);
    if (Math.abs(r - node.r) < 1e-4) return;
    node.r = r;
    if (node.body.tagName === 'rect') {
      const s = r * 1.75;
      node.body.setAttribute('x', -s / 2);
      node.body.setAttribute('y', -s / 2);
      node.body.setAttribute('width', s);
      node.body.setAttribute('height', s);
      node.body.setAttribute('rx', 0.12);
    } else node.body.setAttribute('r', r);
    node.focusRing.setAttribute('r', r + 0.55);
    node.selectRing.setAttribute('r', r + 0.5);
    node.carrierRing.setAttribute('r', r + 0.22);
    if (node.ball) node.ball.setAttribute('transform', `translate(${r * 1.0}, ${-r * 1.0}) scale(0.85)`);
  }

  function setPoints(polyline, start, path) {
    const pts = [start, ...path].map((p) => `${p.x},${-p.y}`).join(' ');
    polyline.setAttribute('points', pts);
  }

  function render(next) {
    state = next;
    const { play, ratings, selectedId } = next;
    const defense = alignDefense(play.players.map(({ id, x, y }) => ({ id, x, y })));
    for (const p of play.players) {
      const node = nodes[p.id];
      place(node, p.x, p.y);
      sizeNode(node, bodyFor(p.id, ratings).mass);
      node.g.classList.toggle('is-carrier', p.id === play.carrier);
      node.g.classList.toggle('is-selected', p.id === selectedId);
      const route = pathNodes[p.id];
      if (p.path.length > 0 && !(drag && drag.kind === 'draw' && drag.id === p.id)) {
        setPoints(route, p, p.path);
        route.style.display = '';
        const isCarrier = p.id === play.carrier;
        route.classList.toggle('carrier', isCarrier);
        route.setAttribute('marker-end', `url(#bd-arrow-${isCarrier ? 'carrier' : 'route'})`);
        route.classList.toggle('selected', p.id === selectedId);
      } else route.style.display = 'none';
      const key = `${p.id === play.carrier}|${fullName(p.id)}`;
      if (node.lastKey !== key) {
        node.lastKey = key;
        node.g.setAttribute('aria-label', `${fullName(p.id)}, offense${p.id === play.carrier ? ', carries the ball' : ''}`);
      }
    }
    for (const d of defense) {
      const node = nodes[d.id];
      place(node, d.x, d.y);
      sizeNode(node, bodyFor(d.id, ratings).mass);
      node.g.classList.toggle('is-selected', d.id === selectedId);
      if (!node.lastKey) {
        node.lastKey = '1';
        node.g.setAttribute('aria-label', `${fullName(d.id)}, defense`);
      }
    }
  }

  // ---- pointer handling ----
  function toYards(e) {
    const ctm = field.getScreenCTM();
    if (!ctm) throw new Error('board: the SVG has no screen matrix (is it hidden?)');
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: -pt.y };
  }

  function nearestPlayer(at) {
    if (!state) return null;
    const { play } = state;
    const defense = alignDefense(play.players.map(({ id, x, y }) => ({ id, x, y })));
    let best = null;
    let bestDist = hitRadius;
    for (const p of [...play.players, ...defense]) {
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      // Offense wins ties inside the radius: it's the side you can edit.
      const adjusted = OFFENSE_IDS.includes(p.id) ? d * 0.9 : d;
      if (adjusted < bestDist) { best = p; bestDist = adjusted; }
    }
    return best;
  }

  const playerById = (id) => state.play.players.find((p) => p.id === id);

  function onPointerDown(e) {
    if (!state || e.button > 0) return;
    const at = toYards(e);
    const hit = nearestPlayer(at);
    if (!hit) {
      onSelect(null);
      return;
    }
    const offense = OFFENSE_IDS.includes(hit.id);
    if (hit.id !== state.selectedId) onSelect(hit.id);
    if (!offense) return;
    field.setPointerCapture(e.pointerId);
    if (tool === 'move') {
      drag = { kind: 'move', id: hit.id, pointerId: e.pointerId, dx: hit.x - at.x, dy: hit.y - at.y };
      root.classList.add('is-dragging');
    } else {
      drag = { kind: 'draw', id: hit.id, pointerId: e.pointerId, points: [{ x: hit.x, y: hit.y }], length: 0 };
      preview.style.display = '';
      preview.setAttribute('points', `${hit.x},${-hit.y}`);
      if (hit.id === state.play.carrier) preview.classList.add('carrier');
      else preview.classList.remove('carrier');
    }
    e.preventDefault();
  }

  function flushMove() {
    frame = 0;
    if (!pendingMove || !drag || drag.kind !== 'move') return;
    const { x, y } = pendingMove;
    pendingMove = null;
    onPlayChange(movePlayer(state.play, drag.id, x, y, limits));
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const at = toYards(e);
    if (drag.kind === 'move') {
      pendingMove = { x: at.x + drag.dx, y: at.y + drag.dy };
      if (!frame) frame = requestAnimationFrame(flushMove);
    } else {
      const last = drag.points[drag.points.length - 1];
      const x = Math.max(-MAX_X, Math.min(MAX_X, at.x));
      const y = Math.max(-15, Math.min(49, at.y));
      const gap = Math.hypot(x - last.x, y - last.y);
      if (gap < MIN_SAMPLE_GAP) return;
      drag.length += gap;
      drag.points.push({ x, y });
      preview.setAttribute('points', drag.points.map((p) => `${p.x},${-p.y}`).join(' '));
    }
  }

  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const finished = drag;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (finished.kind === 'move' && pendingMove && !cancelled) {
      const { x, y } = pendingMove;
      onPlayChange(movePlayer(state.play, finished.id, x, y, limits));
    }
    pendingMove = null;
    drag = null;
    root.classList.remove('is-dragging');
    preview.style.display = 'none';
    if (finished.kind === 'draw' && !cancelled && finished.length >= MIN_DRAW_LENGTH) {
      const start = finished.points[0];
      const path = simplifyPath(finished.points.slice(1), start);
      onPlayChange(setPath(state.play, finished.id, path));
    } else if (state) render(state);
    if (field.hasPointerCapture(e.pointerId)) field.releasePointerCapture(e.pointerId);
  }

  const onPointerUp = (e) => endDrag(e, false);
  const onPointerCancel = (e) => endDrag(e, true);

  field.addEventListener('pointerdown', onPointerDown);
  field.addEventListener('pointermove', onPointerMove);
  field.addEventListener('pointerup', onPointerUp);
  field.addEventListener('pointercancel', onPointerCancel);

  // ---- keyboard ----
  function onKeyDown(e) {
    const g = e.target.closest?.('.player');
    if (!g || !state) return;
    const id = g.dataset.id;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(id);
      return;
    }
    const step = e.shiftKey ? 2 : NUDGE;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!delta) return;
    e.preventDefault();
    if (!OFFENSE_IDS.includes(id)) return; // defenders can't be moved
    const p = playerById(id);
    if (id !== state.selectedId) onSelect(id);
    onPlayChange(movePlayer(state.play, id, p.x + delta[0], p.y + delta[1], limits));
  }
  field.addEventListener('keydown', onKeyDown);

  function onToolKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const t = TOOLS.find((x) => x.shortcut.toLowerCase() === e.key.toLowerCase());
    if (t) setTool(t.key);
  }
  window.addEventListener('keydown', onToolKey);

  // Smooth defense (and preset) movement, unless the visitor asked for less motion.
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const applyMotion = () => root.classList.toggle('reduced-motion', motionQuery.matches);
  motionQuery.addEventListener('change', applyMotion);
  applyMotion();

  return {
    render,
    destroy() {
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onToolKey);
      motionQuery.removeEventListener('change', applyMotion);
      if (frame) cancelAnimationFrame(frame);
      root.remove();
    },
  };
}

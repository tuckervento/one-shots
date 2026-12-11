// 3D playback of a Recording. The sim is not imported: a Recording goes in, a picture comes out.
//
//   createPlayback(el, { onBack(), onRunAgain() }) -> { show(recording), stop(), destroy() }
import * as THREE from 'three';
import './playback.css';
import { HZ, INDEX, PLAYER_COUNT, validateRecording } from '../sim/contract.js';
import { bannerFor, eventChip } from './banner.js';
import { CAMERAS, createRig } from './camera.js';
import { FOG_COLOR, createField } from './field.js';
import { createHud } from './hud.js';
import {
  angleDiff, computeDown, computeFacing, computeFocus, computeGait, computeLean, computeSpeed, velocityAt,
} from './motion.js';
import { createPlayers } from './players.js';
import { HOLD, bannerVisible, createClock, sampleTicks } from './timeline.js';

const MAX_PIXEL_RATIO = 2;
const MAX_FRAME = 0.1; // seconds: a stalled tab must not leap the play forward
const EXCHANGE_MARKS = new Set(['snap', 'exchange', 'broken', 'shed', 'tackle']);

function cssVar(el, name) {
  const value = getComputedStyle(el).getPropertyValue(name).trim();
  if (!value) throw new Error(`playback needs the CSS variable ${name} (src/style.css)`);
  return value;
}

const lerp = (a, b, f) => a + (b - a) * f;

function buildFallback(root, message, onBack) {
  const box = document.createElement('div');
  box.className = 'pb-fallback';
  const title = document.createElement('h2');
  title.textContent = '3D view unavailable';
  const text = document.createElement('p');
  text.textContent = message;
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'pb-btn pb-primary';
  back.textContent = 'Back to board';
  back.addEventListener('click', () => onBack());
  box.append(title, text, back);
  root.append(box);
  return box;
}

export function createPlayback(el, { onBack, onRunAgain }) {
  if (typeof onBack !== 'function' || typeof onRunAgain !== 'function') {
    throw new Error('createPlayback needs { onBack, onRunAgain } callbacks');
  }
  const root = document.createElement('div');
  root.className = 'pb-root';
  el.append(root);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (error) {
    // No WebGL: say so, with a working way out. show() still validates, so bad data still fails loudly.
    console.warn('playback: WebGL is unavailable', error);
    const fallback = buildFallback(root, 'This browser could not start WebGL, so the play cannot be shown in 3D. Your play is safe: go back to the board.', onBack);
    return {
      show(recording) {
        validateRecording(recording);
      },
      stop() {},
      destroy() {
        fallback.remove();
        root.remove();
      },
    };
  }

  const offense = cssVar(el, '--offense');
  const defense = cssVar(el, '--defense');
  const accent = cssVar(el, '--accent');
  const fontFamily = cssVar(el, '--display');

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  root.append(renderer.domElement);

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(FOG_COLOR, 110, 400);
  const field = createField({
    offense, defense, fontFamily, maxTextureSize: Math.min(4096, renderer.capabilities.maxTextureSize), anisotropy: maxAnisotropy,
  });
  const players = createPlayers({ offense, defense, accent, fontFamily, maxAnisotropy });
  scene.add(field.group, players.group);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 900);
  const rig = createRig();

  // --- state -----------------------------------------------------------------
  let rec = null; // the recording on show
  let motion = null; // its precomputed arrays
  let clock = null;
  let cameraMode = CAMERAS[0];
  let speed = 1;
  let shown = false;
  let destroyed = false;
  let lost = false;
  let frameId = 0;
  let lastNow = 0;
  let lastTime = 0;
  let snapCamera = true;
  let resumeAfterScrub = false;
  let lastAspect = 0;
  let fallback = null;

  function resize() {
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w === 0 || h === 0) return; // hidden: sized again when shown
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    lastAspect = camera.aspect;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(root);

  // --- the HUD ----------------------------------------------------------------
  const hud = createHud(root, {
    onBack: () => onBack(),
    onRunAgain: () => onRunAgain(),
    onReplay: replay,
    onTogglePause: togglePause,
    onSpeed(value) {
      speed = value;
      clock?.setSpeed(value);
    },
    onCamera(mode) {
      cameraMode = mode;
    },
    onScrubStart() {
      resumeAfterScrub = clock.playing;
      clock.pause();
    },
    onScrub(fraction) {
      clock.seek(fraction * clock.duration);
      snapCamera = true;
    },
    onScrubEnd() {
      if (resumeAfterScrub && clock.time < clock.duration) clock.play();
      resumeAfterScrub = false;
    },
  });

  function replay() {
    clock.replay();
    snapCamera = true;
  }

  function togglePause() {
    clock.togglePause();
    if (clock.playing && clock.time === 0) snapCamera = true;
  }

  // --- drawing one instant -------------------------------------------------------
  const px = new Float32Array(PLAYER_COUNT);
  const py = new Float32Array(PLAYER_COUNT);
  const heading = new Float32Array(PLAYER_COUNT);
  const down = new Float32Array(PLAYER_COUNT);

  function draw(time, dt) {
    const { ticks, pos, holder, ball, events } = rec;
    const { i, j, f } = sampleTicks(clock.time, ticks);
    const nearest = f < 0.5 ? i : j;
    const m = motion;

    for (let p = 0; p < PLAYER_COUNT; p++) {
      const a = i * PLAYER_COUNT + p;
      const b = j * PLAYER_COUNT + p;
      px[p] = lerp(pos[a * 2], pos[b * 2], f);
      py[p] = lerp(pos[a * 2 + 1], pos[b * 2 + 1], f);
      heading[p] = m.facing[a] + angleDiff(m.facing[b], m.facing[a]) * f;
      down[p] = lerp(m.down[a], m.down[b], f);
      players.pose(p, {
        x: px[p],
        y: py[p],
        heading: heading[p],
        speed: lerp(m.speed[a], m.speed[b], f),
        gait: lerp(m.gait[a], m.gait[b], f),
        down: down[p],
        lean: lerp(m.lean[a], m.lean[b], f),
        fall: p === holder[nearest] ? -1 : 1,
        time,
      });
    }

    // The ball: in the holder's arms, or flying free.
    const carrier = m.focus[nearest];
    const held = holder[nearest];
    if (held >= 0) {
      const h = heading[held];
      const fx = Math.sin(h);
      const fy = Math.cos(h);
      const isQb = held === INDEX.QB;
      const ahead = (isQb ? 0.42 : 0.3) * (1 - down[held]) + 0.55 * down[held];
      const aside = (isQb ? 0 : 0.27) * (1 - down[held]);
      const height = lerp(isQb ? 1.3 : 1.22, 0.2, down[held]);
      players.setBall(
        px[held] + fx * ahead + fy * aside,
        height,
        -(py[held] + fy * ahead - fx * aside),
        -h,
        isQb ? 0.15 : 0.45,
        isQb ? 0 : 0.35,
      );
    } else {
      const a = i * 3;
      const b = j * 3;
      const bx = lerp(ball[a], ball[b], f);
      const by = lerp(ball[a + 1], ball[b + 1], f);
      const bh = Math.max(0.17, lerp(ball[a + 2], ball[b + 2], f));
      const dx = ball[b] - ball[a];
      const dy = ball[b + 1] - ball[a + 1];
      const dh = ball[b + 2] - ball[a + 2];
      const flat = Math.hypot(dx, dy);
      const flying = flat > 1e-4;
      players.setBall(bx, bh, -by, flying ? -Math.atan2(dx, dy) : 0, flying ? Math.atan2(dh, flat) : 0, flying ? time * 18 : 0);
    }

    // Marker on the runner: whoever finishes the play with the ball, so it is clear from the formation on.
    const runner = m.focus[ticks - 1];
    players.setMarker(px[runner], py[runner], 2.35 - 1.6 * down[runner], time, true);

    // Camera.
    const [vx, vy] = velocityAt(rec, carrier, nearest);
    const view = rig.update(cameraMode, { x: px[carrier], y: py[carrier], vx, vy }, dt, snapCamera, clock.time < HOLD);
    snapCamera = false;
    camera.position.set(view.pos[0], view.pos[1], view.pos[2]);
    camera.lookAt(view.look[0], view.look[1], view.look[2]);
    const fov = lastAspect < 1 ? Math.min(95, view.fov * 1.45) : view.fov;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    field.follow(px[carrier], -py[carrier]);
    field.update(time);

    // HUD.
    const playSeconds = Math.max(0, clock.time - HOLD);
    const total = (ticks - 1) / HZ;
    hud.update({
      playing: clock.playing,
      camera: cameraMode,
      speed: clock.speed,
      fraction: clock.time / clock.duration,
      clock: `${playSeconds.toFixed(1)} / ${total.toFixed(1)}s`,
      banner: bannerVisible(clock.time, ticks, rec.result) ? bannerFor(rec.result) : null,
      chip: clock.time < HOLD ? null : eventChip(events, nearest),
      finished: clock.finished,
    });
  }

  function frame(now) {
    frameId = requestAnimationFrame(frame);
    const dt = Math.min(MAX_FRAME, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    clock.update(dt);
    // A jump in the timeline that wasn't the clock running (a scrub) snaps the camera too.
    if (Math.abs(clock.time - lastTime) > Math.max(0.3, dt * clock.speed * 4)) snapCamera = true;
    lastTime = clock.time;
    draw(now / 1000, dt);
    renderer.render(scene, camera);
  }

  // --- keys ------------------------------------------------------------------------
  function onKey(event) {
    if (!shown || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onBack();
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      replay();
    } else if (event.key === ' ' || event.code === 'Space') {
      if (event.target instanceof HTMLButtonElement) return; // the button's own click handles it
      event.preventDefault();
      togglePause();
    } else if (event.key === 'c' || event.key === 'C') {
      cameraMode = CAMERAS[(CAMERAS.indexOf(cameraMode) + 1) % CAMERAS.length];
    }
  }

  function onContextLost(event) {
    event.preventDefault();
    lost = true;
    cancelAnimationFrame(frameId);
    fallback = buildFallback(root, 'The graphics context was lost, so the play cannot be drawn. Go back to the board and snap again.', onBack);
  }
  // Browsers usually hand the context back after a moment, and three.js rebuilds what was in it.
  function onContextRestored() {
    lost = false;
    fallback?.remove();
    fallback = null;
    if (shown) startFrames();
  }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

  function startFrames() {
    cancelAnimationFrame(frameId);
    lastNow = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  // --- public API -----------------------------------------------------------------------
  function marksFor(recording) {
    const total = HOLD + (recording.ticks - 1) / HZ;
    const marks = [];
    const seen = new Set();
    for (const event of recording.events) {
      if (!EXCHANGE_MARKS.has(event.type)) continue;
      const key = `${event.type}@${event.tick}`;
      if (seen.has(key)) continue;
      seen.add(key);
      marks.push({ fraction: (HOLD + event.tick / HZ) / total, label: `${event.type} (${event.who})`, kind: event.type });
    }
    marks.push({ fraction: HOLD / total, label: 'snap', kind: 'snap' });
    return marks;
  }

  function show(recording) {
    if (destroyed) throw new Error('playback: show() after destroy()');
    validateRecording(recording); // throws, naming what is wrong, before anything is touched
    rec = recording;
    motion = {
      facing: computeFacing(rec),
      down: computeDown(rec),
      lean: computeLean(rec),
      gait: computeGait(rec),
      speed: computeSpeed(rec),
      focus: computeFocus(rec.holder),
    };
    players.setBodies(rec.bodies);
    clock = createClock(rec.ticks);
    clock.setSpeed(speed);
    hud.setMarks(marksFor(rec));
    snapCamera = true;
    lastTime = 0;
    shown = true;
    document.addEventListener('keydown', onKey);
    resize();
    if (!lost) startFrames(); // otherwise it starts when the context comes back
  }

  function stop() {
    shown = false;
    cancelAnimationFrame(frameId);
    document.removeEventListener('keydown', onKey);
    clock?.pause();
  }

  function destroy() {
    if (destroyed) return;
    stop();
    destroyed = true;
    observer.disconnect();
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
    hud.destroy();
    field.dispose();
    players.dispose();
    scene.traverse((object) => {
      object.geometry?.dispose?.();
    });
    renderer.dispose();
    renderer.forceContextLoss();
    fallback?.remove();
    root.remove();
  }

  return { show, stop, destroy };
}

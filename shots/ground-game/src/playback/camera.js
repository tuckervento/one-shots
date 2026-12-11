// Camera rig: where the camera sits and what it looks at, for each of the three views.
// DOM-free and three-free: it takes the followed player's field position and returns world
// coordinates ([x, height, z], with z = -y) for the caller to apply.
import { expSmooth, headingOf, smoothAngle } from './motion.js';

export const CAMERAS = ['behind', 'sideline', 'overhead'];

const BEHIND_DISTANCE = 8; // yards behind the carrier
const BEHIND_HEIGHT = 3.8; // above every player's head (about 2.3 yd at the tallest), so the lens never meets one
const LOOK_AHEAD = 6;
const FORMATION_DISTANCE = 14;
const FORMATION_HEIGHT = 7;
const FORMATION_LOOK_AHEAD = 9;
const LOOK_HEIGHT = 1.1;
const MAX_TURN = 1.0; // radians off downfield: the camera never swings round to look back
const TURN_SPEED = 2.0; // yards/s below which the carrier's heading is ignored
const HEADING_TAU = 0.7;
const SIDELINE_X = 30;
const SIDELINE_HEIGHT = 8.5;
const OVERHEAD_HEIGHT = 46;
const SWITCH_SECONDS = 1.2; // how long a camera switch glides
const SWITCH_TAU = 0.5; // extra easing at the start of a switch
const STADIUM_X = 31; // the boards are at 32
const STADIUM_Z_MIN = -62; // the end boards are at +-64
const STADIUM_Z_MAX = 62;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export function createRig() {
  let heading = 0;
  let fx = 0;
  let fy = 0;
  let pos = [0, 0, 0];
  let look = [0, 0, 0];
  let fov = 55;
  let lastMode = null;
  let transition = 0;

  /**
   * @param {string} mode one of CAMERAS
   * @param {{x:number,y:number,vx:number,vy:number}} focus the followed player, in field yards
   * @param {number} dt real seconds since the last frame
   * @param {boolean} snap jump straight to the target (first frame, after a scrub)
   * @returns {{ pos: number[], look: number[], fov: number }}
   */
  function update(mode, focus, dt, snap, formation = false) {
    if (!CAMERAS.includes(mode)) throw new Error(`unknown camera "${mode}", expected one of ${CAMERAS.join(', ')}`);
    // After a switch, everything eases slowly for a moment so the camera glides to the new view.
    if (mode !== lastMode) transition = lastMode === null ? 0 : SWITCH_SECONDS;
    lastMode = mode;
    transition = Math.max(0, transition - dt);
    const glide = (transition / SWITCH_SECONDS) * SWITCH_TAU;
    const ease = (current, target, seconds) => (snap ? target : expSmooth(current, target, dt, seconds + glide));

    const speed = Math.hypot(focus.vx, focus.vy);
    if (snap) heading = 0;
    if (speed > TURN_SPEED) {
      heading = snap ? clamp(headingOf(focus.vx, focus.vy), -MAX_TURN, MAX_TURN)
        : smoothAngle(heading, clamp(headingOf(focus.vx, focus.vy), -MAX_TURN, MAX_TURN), dt, HEADING_TAU);
    }
    fx = ease(fx, focus.x, 0.35);
    fy = ease(fy, focus.y, 0.35);

    let idealPos;
    let idealLook;
    let idealFov;
    let posTau;
    if (mode === 'behind') {
      const sx = Math.sin(heading);
      const cy = Math.cos(heading);
      // Before the snap: stand well back and high, so the whole formation is in frame.
      const distance = formation ? FORMATION_DISTANCE : BEHIND_DISTANCE;
      const height = formation ? FORMATION_HEIGHT : BEHIND_HEIGHT;
      const ahead = formation ? FORMATION_LOOK_AHEAD : LOOK_AHEAD;
      idealPos = [
        clamp(focus.x - sx * distance, -STADIUM_X, STADIUM_X),
        height,
        clamp(-(focus.y - cy * distance), STADIUM_Z_MIN, STADIUM_Z_MAX),
      ];
      idealLook = [focus.x + sx * ahead, formation ? 0.8 : LOOK_HEIGHT, -(focus.y + cy * ahead)];
      idealFov = formation ? 55 : 60;
      posTau = formation ? 0.1 : 0.35;
    } else if (mode === 'sideline') {
      idealPos = [SIDELINE_X, SIDELINE_HEIGHT, -fy];
      idealLook = [fx, 1, -fy];
      idealFov = 38;
      posTau = 0.1; // fy is already smoothed
    } else {
      idealPos = [fx * 0.4, OVERHEAD_HEIGHT, -fy + 20];
      idealLook = [fx * 0.9, 0, -fy - 2];
      idealFov = 45;
      posTau = 0.1;
    }
    pos = pos.map((v, i) => ease(v, idealPos[i], posTau));
    look = look.map((v, i) => ease(v, idealLook[i], mode === 'behind' ? 0.2 : 0.1));
    fov = ease(fov, idealFov, 0.35);
    return { pos: [...pos], look: [...look], fov };
  }

  return { update };
}

// The field and the stadium around it. Scene coordinates: (x, y) on the field -> (x, 0, -y),
// 1 unit = 1 yard. Everything here is static except the crowd's bobbing (one uniform).
import * as THREE from 'three';
import { HALF_WIDTH, GOAL_Y } from '../sim/contract.js';

const END_ZONE = 10;
const FIELD_END = GOAL_Y + END_ZONE; // 60
const TURF_HALF_W = 35; // turf texture extent, beyond the sidelines
const TURF_HALF_L = 70; // and beyond the end lines
const BOARD_X = 32; // advertising boards
const BOARD_Y = 64;
const STAND_GAP = 2.5; // between the boards and the first row

const SKY_TOP = new THREE.Color('#0b1430');
const SKY_MID = new THREE.Color('#3d5686');
const SKY_HORIZON = new THREE.Color('#f0a867');

export const FOG_COLOR = '#2a3856';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function mulberry(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The painted turf: mowing stripes, every line, the numbers, the end zones, a midfield logo. */
function paintTurf({ offense, defense, fontFamily, maxSize }) {
  const S = Math.max(8, Math.min(20, Math.floor(maxSize / (TURF_HALF_L * 2))));
  const c = canvas(TURF_HALF_W * 2 * S, TURF_HALF_L * 2 * S);
  const g = c.getContext('2d');
  const px = (x) => (x + TURF_HALF_W) * S;
  const py = (y) => (TURF_HALF_L - y) * S;
  const rect = (x0, y0, x1, y1) => g.fillRect(px(x0), py(y1), (x1 - x0) * S, (y1 - y0) * S);

  g.fillStyle = '#245a31';
  g.fillRect(0, 0, c.width, c.height);

  // Mowing stripes between the goal lines.
  for (let y = -GOAL_Y; y < GOAL_Y; y += 5) {
    g.fillStyle = ((y + GOAL_Y) / 5) % 2 === 0 ? '#3b8a4a' : '#337d42';
    rect(-HALF_WIDTH, y, HALF_WIDTH, y + 5);
  }

  // End zones: team colors over the turf.
  const tint = (color, y0, y1) => {
    g.fillStyle = '#2b6a3a';
    rect(-HALF_WIDTH, y0, HALF_WIDTH, y1);
    g.globalAlpha = 0.72;
    g.fillStyle = color;
    rect(-HALF_WIDTH, y0, HALF_WIDTH, y1);
    g.globalAlpha = 1;
  };
  tint(offense, GOAL_Y, FIELD_END);
  tint(defense, -FIELD_END, -GOAL_Y);

  // Grain, so the turf isn't flat.
  const random = mulberry(7);
  for (let n = 0; n < 9000; n++) {
    g.fillStyle = random() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    const w = (0.4 + random() * 1.6) * S;
    g.fillRect(random() * c.width, random() * c.height, w * 0.15, w);
  }

  // Lines.
  g.fillStyle = 'rgba(244,241,230,0.95)';
  const line = 0.24;
  for (let y = -GOAL_Y; y <= GOAL_Y; y += 5) rect(-HALF_WIDTH, y - line / 2, HALF_WIDTH, y + line / 2);
  rect(-HALF_WIDTH, -FIELD_END - line / 2, HALF_WIDTH, -FIELD_END + line / 2);
  rect(-HALF_WIDTH, FIELD_END - line / 2, HALF_WIDTH, FIELD_END + line / 2);
  rect(-HALF_WIDTH - 0.15, -FIELD_END, -HALF_WIDTH + 0.15, FIELD_END);
  rect(HALF_WIDTH - 0.15, -FIELD_END, HALF_WIDTH + 0.15, FIELD_END);
  // Hash marks every yard: the inner pair and the ticks along each sideline.
  for (let y = -GOAL_Y + 1; y < GOAL_Y; y++) {
    if (y % 5 === 0) continue;
    for (const side of [-1, 1]) {
      rect(side * 3.08 - 0.33, y - 0.07, side * 3.08 + 0.33, y + 0.07);
      const edge = side * HALF_WIDTH;
      rect(Math.min(edge, edge - side * 0.8), y - 0.07, Math.max(edge, edge - side * 0.8), y + 0.07);
    }
  }
  // Yard numbers.
  g.fillStyle = 'rgba(244,241,230,0.92)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(2.9 * S)}px ${fontFamily}`;
  for (let k = 1; k <= 5; k++) {
    for (const sign of k === 5 ? [1] : [-1, 1]) {
      const y = sign * (GOAL_Y - k * 10);
      const label = String(k * 10);
      for (const side of [-1, 1]) {
        g.save();
        g.translate(px(side * 12.2), py(y));
        g.rotate(-side * (Math.PI / 2)); // tops toward the middle, so they read upright from the nearest sideline
        g.fillText(label, 0, 0);
        g.restore();
      }
    }
  }

  // End zone lettering.
  g.font = `700 ${Math.round(5.2 * S)}px ${fontFamily}`;
  g.fillStyle = 'rgba(255,255,255,0.88)';
  g.fillText('GROUND GAME', px(0), py(GOAL_Y + END_ZONE / 2));
  g.fillStyle = 'rgba(255,255,255,0.88)';
  g.fillText('ONE-SHOTS', px(0), py(-GOAL_Y - END_ZONE / 2));

  // Midfield logo.
  g.fillStyle = 'rgba(10,28,18,0.55)';
  g.beginPath();
  g.arc(px(0), py(0), 5.2 * S, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 0.35 * S;
  g.strokeStyle = offense;
  g.stroke();
  g.fillStyle = 'rgba(244,241,230,0.92)';
  g.save();
  g.translate(px(0), py(0));
  g.rotate(-0.55);
  g.beginPath();
  g.ellipse(0, 0, 3.1 * S, 1.75 * S, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#6b3a1b';
  g.lineWidth = 0.28 * S;
  g.beginPath();
  g.moveTo(-1.2 * S, 0);
  g.lineTo(1.2 * S, 0);
  g.stroke();
  for (let l = -3; l <= 3; l++) {
    g.beginPath();
    g.moveTo(l * 0.32 * S, -0.5 * S);
    g.lineTo(l * 0.32 * S, 0.5 * S);
    g.stroke();
  }
  g.restore();

  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function paintBoards({ offense, defense, fontFamily }) {
  const c = canvas(1536, 96);
  const g = c.getContext('2d');
  const panels = [
    ['GROUND GAME', '#101a14', offense],
    ['ONE-SHOTS', '#16263a', defense],
    ['RUN IT BACK', '#101a14', '#f4f1e6'],
  ];
  const w = c.width / panels.length;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 54px ${fontFamily}`;
  panels.forEach(([text, bg, fg], n) => {
    g.fillStyle = bg;
    g.fillRect(n * w, 0, w, c.height);
    g.fillStyle = fg;
    g.fillText(text, n * w + w / 2, c.height / 2 + 3);
    g.fillRect(n * w, 0, 3, c.height);
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

function glowTexture() {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,244,220,1)');
  gradient.addColorStop(0.25, 'rgba(255,226,170,0.55)');
  gradient.addColorStop(1, 'rgba(255,220,160,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function skyDome() {
  const geometry = new THREE.SphereGeometry(500, 32, 16);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const h = Math.max(0, position.getY(i) / 500);
    if (h < 0.18) color.lerpColors(SKY_HORIZON, SKY_MID, h / 0.18);
    else color.lerpColors(SKY_MID, SKY_TOP, Math.min(1, (h - 0.18) / 0.6));
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -1;
  return mesh;
}

/** A stepped grandstand as one extruded profile. Built facing +x, running along z. */
function standGeometry(length, rows, rowDepth, rowHeight) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  for (let r = 0; r < rows; r++) {
    shape.lineTo(r * rowDepth, (r + 1) * rowHeight);
    shape.lineTo((r + 1) * rowDepth, (r + 1) * rowHeight);
  }
  shape.lineTo(rows * rowDepth, 0);
  shape.lineTo(0, 0);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  geometry.translate(0, 0, -length / 2);
  return geometry;
}

const CROWD_COLORS = ['#f5b53d', '#6fb7ee', '#f4f1e6', '#2b3547', '#a23b32', '#46644f', '#c9c2b0', '#3a4a6b', '#e8d9a0', '#7a8aa6'];

/**
 * @returns {{ group: THREE.Group, update(time: number), dispose(), light: THREE.DirectionalLight }}
 */
export function createField({ offense, defense, fontFamily, maxTextureSize, anisotropy }) {
  const group = new THREE.Group();
  const disposables = [];
  const own = (resource) => {
    disposables.push(resource);
    return resource;
  };

  group.add(own(skyDome()));

  // Ground beyond the turf.
  const ground = new THREE.Mesh(
    own(new THREE.PlaneGeometry(900, 900)),
    own(new THREE.MeshStandardMaterial({ color: '#16221b', roughness: 1 })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  group.add(ground);

  // The turf.
  const turfTexture = own(paintTurf({ offense, defense, fontFamily, maxSize: maxTextureSize }));
  turfTexture.anisotropy = anisotropy;
  const turf = new THREE.Mesh(
    own(new THREE.PlaneGeometry(TURF_HALF_W * 2, TURF_HALF_L * 2)),
    own(new THREE.MeshStandardMaterial({ map: turfTexture, roughness: 0.95 })),
  );
  turf.rotation.x = -Math.PI / 2;
  turf.receiveShadow = true;
  group.add(turf);

  // The line of scrimmage: a crisp bar and a soft glow.
  const glow = new THREE.Mesh(
    own(new THREE.PlaneGeometry(HALF_WIDTH * 2, 1.4)),
    own(new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.16, depthWrite: false })),
  );
  const bar = new THREE.Mesh(
    own(new THREE.PlaneGeometry(HALF_WIDTH * 2, 0.26)),
    own(new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.9, depthWrite: false })),
  );
  for (const [mesh, y] of [[glow, 0.015], [bar, 0.025]]) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    group.add(mesh);
  }

  // Goalposts and pylons.
  const gold = own(new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.4, metalness: 0.2 }));
  const padding = own(new THREE.MeshStandardMaterial({ color: '#1b1f2a', roughness: 0.8 }));
  const cylinder = own(new THREE.CylinderGeometry(1, 1, 1, 10));
  const post = (end) => {
    const p = new THREE.Group();
    const piece = (material, r, h, x, y) => {
      const m = new THREE.Mesh(cylinder, material);
      m.scale.set(r, h, r);
      m.position.set(x, y, 0);
      m.castShadow = true;
      p.add(m);
      return m;
    };
    piece(padding, 0.2, 1.4, 0, 0.7);
    piece(gold, 0.09, 3.3, 0, 1.7 + 0.3);
    const bar2 = piece(gold, 0.08, 6.17, 0, 3.4);
    bar2.rotation.z = Math.PI / 2;
    for (const x of [-3.08, 3.08]) piece(gold, 0.07, 11, x, 3.4 + 5.5);
    p.position.set(0, 0, -end * FIELD_END);
    return p;
  };
  group.add(post(1), post(-1));
  const pylonMaterial = own(new THREE.MeshStandardMaterial({ color: '#ff6a1f', roughness: 0.6, emissive: '#5a1d00' }));
  const pylonGeometry = own(new THREE.BoxGeometry(0.4, 0.5, 0.4));
  for (const x of [-HALF_WIDTH, HALF_WIDTH]) {
    for (const y of [-FIELD_END, -GOAL_Y, GOAL_Y, FIELD_END]) {
      const pylon = new THREE.Mesh(pylonGeometry, pylonMaterial);
      pylon.position.set(x, 0.25, -y);
      group.add(pylon);
    }
  }

  // Advertising boards around the field.
  const boardTexture = own(paintBoards({ offense, defense, fontFamily }));
  boardTexture.anisotropy = anisotropy;
  const board = (length, along) => {
    const texture = boardTexture.clone();
    texture.needsUpdate = true;
    texture.repeat.set(length / 36, 1);
    own(texture);
    const mesh = new THREE.Mesh(
      own(new THREE.BoxGeometry(along === 'z' ? 0.3 : length, 1.3, along === 'z' ? length : 0.3)),
      own(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: 0.22 })),
    );
    mesh.position.y = 0.65;
    mesh.castShadow = true;
    return mesh;
  };
  for (const side of [-1, 1]) {
    const long = board(BOARD_Y * 2, 'z');
    long.position.x = side * BOARD_X;
    group.add(long);
    const end = board(BOARD_X * 2, 'x');
    end.position.z = side * BOARD_Y;
    group.add(end);
  }

  // Grandstands.
  const rows = 22;
  const rowDepth = 0.95;
  const rowHeight = 0.62;
  const concrete = own(new THREE.MeshStandardMaterial({ color: '#343c4c', roughness: 0.95 }));
  const stands = [
    { length: BOARD_Y * 2 + 12, offset: BOARD_X + STAND_GAP, rotation: 0 },
    { length: BOARD_Y * 2 + 12, offset: BOARD_X + STAND_GAP, rotation: Math.PI },
    { length: BOARD_X * 2 + 4, offset: BOARD_Y + STAND_GAP, rotation: Math.PI / 2 },
    { length: BOARD_X * 2 + 4, offset: BOARD_Y + STAND_GAP, rotation: -Math.PI / 2 },
  ];
  const random = mulberry(11);
  const spacing = 0.62;
  const crowdTotal = stands.reduce((n, s) => n + Math.floor(s.length / spacing) * rows, 0);
  const personGeometry = own(new THREE.BoxGeometry(0.42, 0.9, 0.38));
  personGeometry.translate(0, 0.45, 0);
  const personMaterial = own(new THREE.MeshLambertMaterial({ color: '#ffffff' }));
  const crowdUniforms = { uTime: { value: 0 } };
  personMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = crowdUniforms.uTime;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float seed = instanceMatrix[3][0] * 12.9898 + instanceMatrix[3][2] * 78.233;
       float bob = max(0.0, sin(uTime * (2.0 + fract(seed) * 2.5) + seed));
       transformed.y += bob * 0.14;`,
    );
  };
  const crowd = new THREE.InstancedMesh(personGeometry, personMaterial, crowdTotal);
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  let n = 0;
  for (const stand of stands) {
    const standMesh = new THREE.Mesh(own(standGeometry(stand.length, rows, rowDepth, rowHeight)), concrete);
    standMesh.rotation.y = stand.rotation;
    standMesh.position.set(
      stand.rotation === 0 ? stand.offset : stand.rotation === Math.PI ? -stand.offset : 0,
      0,
      stand.rotation === Math.PI / 2 ? -stand.offset : stand.rotation === -Math.PI / 2 ? stand.offset : 0,
    );
    // The profile's local +x is "outward" and it runs along z; rotating about y by r sends +x to (cos r, 0, -sin r).
    standMesh.receiveShadow = true;
    group.add(standMesh);
    const ca = Math.cos(stand.rotation);
    const sa = Math.sin(stand.rotation);
    const count = Math.floor(stand.length / spacing);
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < count; k++) {
        const along = (k - count / 2) * spacing + (random() - 0.5) * 0.12;
        const out = (r + 0.5) * rowDepth;
        // local (out, along) -> world, rotated about y by stand.rotation
        const lx = out;
        const lz = along;
        const wx = standMesh.position.x + lx * ca + lz * sa;
        const wz = standMesh.position.z - lx * sa + lz * ca;
        const present = random() < 0.82;
        matrix.makeScale(present ? 1 : 0, present ? 0.85 + random() * 0.3 : 0, present ? 1 : 0);
        matrix.setPosition(wx, (r + 1) * rowHeight, wz);
        crowd.setMatrixAt(n, matrix);
        tint.set(CROWD_COLORS[Math.floor(random() * CROWD_COLORS.length)]).multiplyScalar(0.26 + random() * 0.3);
        crowd.setColorAt(n, tint);
        n++;
      }
    }
  }
  crowd.instanceMatrix.needsUpdate = true;
  crowd.frustumCulled = false;
  group.add(crowd);

  // Floodlight towers with a glow.
  const towerMaterial = own(new THREE.MeshStandardMaterial({ color: '#2a303d', roughness: 0.8 }));
  const lampMaterial = own(new THREE.MeshBasicMaterial({ color: '#fff4d6' }));
  const glowMaterial = own(new THREE.SpriteMaterial({ map: own(glowTexture()), color: '#ffe6b3', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const towerGeometry = own(new THREE.BoxGeometry(0.8, 36, 0.8));
  const lampGeometry = own(new THREE.BoxGeometry(7, 3.6, 0.5));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 50;
      const z = sz * 84;
      const tower = new THREE.Mesh(towerGeometry, towerMaterial);
      tower.position.set(x, 18, z);
      group.add(tower);
      const lamp = new THREE.Mesh(lampGeometry, lampMaterial);
      lamp.position.set(x, 37, z);
      lamp.lookAt(0, 20, 0);
      group.add(lamp);
      const sprite = new THREE.Sprite(glowMaterial);
      sprite.scale.set(46, 46, 1);
      sprite.position.set(x - sx * 2, 37, z - sz * 2);
      group.add(sprite);
    }
  }

  // Lighting: a low warm key with shadows (follows the play), cool sky fill.
  const light = new THREE.DirectionalLight('#ffe3bd', 2.6);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  const cam = light.shadow.camera;
  cam.left = -26;
  cam.right = 26;
  cam.top = 26;
  cam.bottom = -26;
  cam.near = 10;
  cam.far = 160;
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.04;
  group.add(light, light.target);
  group.add(new THREE.HemisphereLight('#9db6df', '#2a3a2e', 0.95));
  const fill = new THREE.DirectionalLight('#7fa0d8', 0.5);
  fill.position.set(30, 30, -40);
  group.add(fill);

  const SUN = new THREE.Vector3(-34, 58, 38);
  const texel = 52 / 2048;
  return {
    group,
    light,
    /** Keeps the shadow window on the action, snapped to shadow texels so the shadows don't shimmer. */
    follow(x, z) {
      const sx = Math.round(x / texel) * texel;
      const sz = Math.round(z / texel) * texel;
      light.target.position.set(sx, 0, sz);
      light.position.set(sx + SUN.x, SUN.y, sz + SUN.z);
    },
    update(time) {
      crowdUniforms.uTime.value = time;
    },
    dispose() {
      for (const resource of disposables) resource.dispose();
      crowd.dispose();
      light.shadow.map?.dispose();
    },
  };
}

export const SKY_FOG = FOG_COLOR;
export { TURF_HALF_L };

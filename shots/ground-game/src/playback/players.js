// The 22 blocky players, the ball and the carrier marker. Geometries and materials are shared;
// each player is a small rig (root > body > parts) posed every frame from precomputed motion.
//
// Rig axes: a player faces local -z, so root.rotation.y = -heading. For a limb that hangs from
// a pivot, rotation.x > 0 swings it forward. For the body, rotation.x < 0 tips it forward.
import * as THREE from 'three';
import { OFFENSE_IDS, PLAYER_COUNT, PLAYER_IDS } from '../sim/contract.js';

const JERSEY_NUMBERS = {
  C: 55, LG: 66, RG: 64, LT: 72, RT: 77, TE: 85, X: 81, Z: 84, QB: 12, FB: 33, HB: 22,
  DE1: 94, DT1: 97, DT2: 99, DE2: 91, SAM: 54, MIKE: 52, WILL: 50, SS: 27, FS: 21, CB1: 24, CB2: 29,
};

const AVERAGE_MASS = 210;
const STRIDE = 2.5; // yards per full leg cycle
const MAX_SWING = 1.0; // radians
const DIM = {
  legHeight: 0.95, legWidth: 0.25, legDepth: 0.27, hipX: 0.16,
  hipsY: 0.98, hipsHeight: 0.2,
  torsoY: 1.34, torsoHeight: 0.78, torsoWidth: 0.62, torsoDepth: 0.4,
  shoulderY: 1.64, shoulderHeight: 0.24, shoulderWidth: 0.82, shoulderDepth: 0.5,
  armLength: 0.7, armWidth: 0.17, armX: 0.37,
  headY: 1.93,
};
const CELLS = 4; // number atlas columns

function numberAtlas({ fontFamily, maxAnisotropy }) {
  const cell = 128;
  const rows = Math.ceil(PLAYER_COUNT / CELLS);
  const canvas = document.createElement('canvas');
  canvas.width = CELLS * cell;
  canvas.height = rows * cell;
  const g = canvas.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 104px ${fontFamily}`;
  PLAYER_IDS.forEach((id, i) => {
    const x = (i % CELLS) * cell + cell / 2;
    const y = Math.floor(i / CELLS) * cell + cell / 2 + 4;
    const isOffense = i < OFFENSE_IDS.length;
    g.lineWidth = 9;
    g.strokeStyle = isOffense ? 'rgba(60,34,4,0.9)' : 'rgba(10,28,52,0.9)';
    g.strokeText(String(JERSEY_NUMBERS[id]), x, y);
    g.fillStyle = isOffense ? '#fff7e0' : '#ffffff';
    g.fillText(String(JERSEY_NUMBERS[id]), x, y);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return { texture, rows };
}

export function createPlayers({ offense, defense, accent, fontFamily, maxAnisotropy }) {
  const disposables = [];
  const own = (resource) => {
    disposables.push(resource);
    return resource;
  };
  const group = new THREE.Group();

  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const sphere = own(new THREE.SphereGeometry(1, 18, 12));
  const jersey = [offense, defense].map((c) => own(new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })));
  const pants = [own(new THREE.MeshStandardMaterial({ color: '#efe6cd', roughness: 0.75 })), own(new THREE.MeshStandardMaterial({ color: '#c3ccd8', roughness: 0.75 }))];
  const helmet = [
    own(new THREE.MeshStandardMaterial({ color: new THREE.Color(offense).multiplyScalar(0.72), roughness: 0.25, metalness: 0.15 })),
    own(new THREE.MeshStandardMaterial({ color: new THREE.Color(defense).multiplyScalar(0.55), roughness: 0.25, metalness: 0.15 })),
  ];
  const dark = own(new THREE.MeshStandardMaterial({ color: '#1a1d24', roughness: 0.6 }));
  const glove = own(new THREE.MeshStandardMaterial({ color: '#e9e6dc', roughness: 0.7 }));

  const atlas = numberAtlas({ fontFamily, maxAnisotropy });
  own(atlas.texture);
  const numberMaterial = own(new THREE.MeshBasicMaterial({ map: atlas.texture, transparent: true, alphaTest: 0.4, side: THREE.FrontSide }));

  const rigs = PLAYER_IDS.map((id, i) => {
    const team = i < OFFENSE_IDS.length ? 0 : 1;
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const part = (geometry, material, shadow = true) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = shadow;
      return mesh;
    };
    const torso = part(box, jersey[team]);
    const shoulders = part(box, jersey[team]);
    const hips = part(box, pants[team]);
    const head = part(sphere, helmet[team]);
    const mask = part(box, dark);
    body.add(torso, shoulders, hips, head, mask);

    const limb = (mesh, extras = []) => {
      const pivot = new THREE.Group();
      pivot.add(mesh, ...extras);
      body.add(pivot);
      return pivot;
    };
    const legs = [0, 1].map(() => {
      const leg = part(box, pants[team]);
      const shoe = part(box, dark);
      return { pivot: limb(leg, [shoe]), leg, shoe };
    });
    const arms = [0, 1].map(() => {
      const arm = part(box, jersey[team]);
      const hand = part(box, glove);
      return { pivot: limb(arm, [hand]), arm, hand };
    });

    // Number plates, back and chest, sharing the atlas.
    const col = i % CELLS;
    const row = Math.floor(i / CELLS);
    const plate = (flip) => {
      const geometry = own(new THREE.PlaneGeometry(1, 1));
      const uv = geometry.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, (col + uv.getX(k)) / CELLS, 1 - (row + 1 - uv.getY(k)) / atlas.rows);
      }
      const mesh = new THREE.Mesh(geometry, numberMaterial);
      if (flip) mesh.rotation.y = Math.PI;
      body.add(mesh);
      return mesh;
    };
    const plates = [plate(false), plate(true)];
    plates[0].position.z = 1; // placed in setBodies: back of the torso is +z
    group.add(root);
    return { id, root, body, torso, shoulders, hips, head, mask, legs, arms, plates, sx: 1 };
  });

  /** Sizes every player's body from its mass: wider and a little taller as it grows. */
  function setBodies(bodies) {
    bodies.forEach((b, i) => {
      const rig = rigs[i];
      const sx = Math.pow(b.mass / AVERAGE_MASS, 0.55);
      const sh = Math.pow(b.mass / AVERAGE_MASS, 0.1);
      rig.sx = sx;
      rig.root.scale.setScalar(sh);
      rig.torso.scale.set(DIM.torsoWidth * sx, DIM.torsoHeight, DIM.torsoDepth * sx);
      rig.torso.position.set(0, DIM.torsoY, 0);
      rig.shoulders.scale.set(DIM.shoulderWidth * sx, DIM.shoulderHeight, DIM.shoulderDepth * sx);
      rig.shoulders.position.set(0, DIM.shoulderY, 0);
      rig.hips.scale.set(DIM.torsoWidth * 0.94 * sx, DIM.hipsHeight, DIM.torsoDepth * 0.92 * sx);
      rig.hips.position.set(0, DIM.hipsY, 0);
      rig.head.scale.set(0.2 * Math.sqrt(sx), 0.19, 0.22 * Math.sqrt(sx));
      rig.head.position.set(0, DIM.headY, 0);
      rig.mask.scale.set(0.17 * Math.sqrt(sx), 0.1, 0.05);
      rig.mask.position.set(0, DIM.headY - 0.05, -0.2 * Math.sqrt(sx));
      rig.legs.forEach(({ pivot, leg, shoe }, side) => {
        pivot.position.set((side === 0 ? -1 : 1) * DIM.hipX * sx, DIM.legHeight, 0);
        leg.scale.set(DIM.legWidth * sx, DIM.legHeight, DIM.legDepth * sx);
        leg.position.set(0, -DIM.legHeight / 2, 0);
        shoe.scale.set(DIM.legWidth * sx * 1.05, 0.1, DIM.legDepth * sx * 1.5);
        shoe.position.set(0, -DIM.legHeight + 0.05, -0.06);
      });
      rig.arms.forEach(({ pivot, arm, hand }, side) => {
        pivot.position.set((side === 0 ? -1 : 1) * (DIM.armX * sx + 0.06), DIM.shoulderY, 0);
        arm.scale.set(DIM.armWidth * sx, DIM.armLength, DIM.armWidth * sx);
        arm.position.set(0, -DIM.armLength / 2, 0);
        hand.scale.set(0.15, 0.15, 0.15);
        hand.position.set(0, -DIM.armLength - 0.02, 0);
      });
      const w = 0.46 * sx;
      rig.plates.forEach((plate, k) => {
        plate.scale.set(w, w, 1);
        // Clear of the shoulder pads, which stick out past the torso and would cover the top half.
        plate.position.set(0, DIM.torsoY + 0.08, (k === 0 ? 1 : -1) * (DIM.shoulderDepth * sx * 0.5 + 0.012));
        plate.rotation.y = k === 0 ? 0 : Math.PI;
      });
    });
  }

  /**
   * Poses one player.
   * @param {number} i player index
   * @param {{x:number,y:number,heading:number,speed:number,gait:number,down:number,lean:number,fall:number,time:number}} p
   *   fall: -1 falls face first, +1 onto the back
   */
  function pose(i, p) {
    const rig = rigs[i];
    rig.root.position.set(p.x, 0, -p.y);
    rig.root.rotation.y = -p.heading;
    const upright = 1 - p.down;
    const run = Math.min(1, p.speed / 8);
    const phase = (p.gait / STRIDE) * Math.PI * 2;
    const swing = Math.sin(phase) * run * MAX_SWING * upright;
    const shove = Math.sin(p.time * 13 + i * 1.7);

    // Body: lean into a block or a run, or fall.
    const tip = (p.lean * (0.42 + 0.03 * shove) + run * 0.16) * upright;
    rig.body.rotation.x = -tip + p.down * (p.fall > 0 ? Math.PI / 2 : -Math.PI / 2);
    rig.body.position.y = 0.22 * p.down;
    rig.body.position.z = 0;
    // Bounce while running.
    rig.body.position.y += Math.abs(Math.sin(phase)) * 0.07 * run * upright;

    const stance = p.lean * upright;
    rig.legs[0].pivot.rotation.x = swing * 1 + stance * 0.55 + p.down * 0.5;
    rig.legs[1].pivot.rotation.x = -swing - stance * 0.35 + p.down * 0.2;
    rig.legs[0].pivot.rotation.z = -0.05 - stance * 0.12 - p.down * 0.2;
    rig.legs[1].pivot.rotation.z = 0.05 + stance * 0.12 + p.down * 0.2;
    // Arms: swing against the legs, or reach out to block, or flop.
    const reach = 1.35 + 0.08 * shove;
    rig.arms[0].pivot.rotation.x = (-swing * 0.9) * (1 - p.lean) + p.lean * upright * reach - p.down * 0.4;
    rig.arms[1].pivot.rotation.x = (swing * 0.9) * (1 - p.lean) + p.lean * upright * reach - p.down * 0.9;
    rig.arms[0].pivot.rotation.z = 0.08 + p.lean * 0.22 + p.down * 0.6;
    rig.arms[1].pivot.rotation.z = -0.08 - p.lean * 0.22 - p.down * 0.6;
  }

  // The ball: an ellipsoid with laces.
  const ballGroup = new THREE.Group();
  const ballBody = new THREE.Mesh(sphere, own(new THREE.MeshStandardMaterial({ color: '#8a4a22', roughness: 0.55 })));
  ballBody.scale.set(0.17, 0.17, 0.3);
  ballBody.castShadow = true;
  const laceMaterial = own(new THREE.MeshBasicMaterial({ color: '#f4f1e6' }));
  ballGroup.add(ballBody);
  for (let l = -2; l <= 2; l++) {
    const lace = new THREE.Mesh(box, laceMaterial);
    lace.scale.set(0.1, 0.012, 0.014);
    lace.position.set(0, 0.168, l * 0.045);
    ballGroup.add(lace);
  }
  group.add(ballGroup);

  // Carrier marker: a pulsing ring on the turf and a bobbing chevron overhead.
  const markerMaterial = own(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false, fog: false }));
  const ring = new THREE.Mesh(own(new THREE.RingGeometry(0.8, 1.05, 48)), markerMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  const accentRing = new THREE.Mesh(own(new THREE.RingGeometry(1.1, 1.22, 48)), own(new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8, depthWrite: false })));
  accentRing.rotation.x = -Math.PI / 2;
  accentRing.position.y = 0.045;
  const chevron = new THREE.Mesh(
    own(new THREE.ConeGeometry(0.22, 0.42, 4)),
    own(new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false })),
  );
  chevron.rotation.x = Math.PI; // point down
  chevron.rotation.y = Math.PI / 4;
  const marker = new THREE.Group();
  marker.add(ring, accentRing, chevron);
  group.add(marker);

  function setMarker(x, y, height, time, visible) {
    marker.visible = visible;
    if (!visible) return;
    marker.position.set(x, 0, -y);
    const pulse = 1 + 0.08 * Math.sin(time * 5);
    ring.scale.setScalar(pulse);
    accentRing.scale.setScalar(1 + 0.14 * Math.sin(time * 5 + 1));
    chevron.position.y = height + 0.4 + 0.08 * Math.sin(time * 4);
    chevron.rotation.y = time * 1.5;
  }

  function setBall(x, y, z, yaw, pitch, spin) {
    ballGroup.position.set(x, y, z);
    ballGroup.rotation.set(pitch, yaw, spin, 'YXZ');
  }

  return {
    group,
    setBodies,
    pose,
    setMarker,
    setBall,
    dispose() {
      for (const resource of disposables) resource.dispose();
    },
  };
}

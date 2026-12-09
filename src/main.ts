import './style.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { fetchBoard, submitScore, type Entry } from './leaderboard';
import { createTrack, TURN_BONUS, type CornerKind, type Dir } from './track';

// ---------- tuning ----------
const LANE_W = 2.6;
const LANES = [-LANE_W, 0, LANE_W];
const START_SPEED = 18;
const EASE_SECS = 30; // speed ramps with an ease-out curve: ~80% of the way to MAX_SPEED by ~45s
const MAX_SPEED = 62;
const LEVEL_SECS = 10; // a new level every 10s of skating
const MAX_LEVEL_RAMP = 7; // obstacle density/reaction time stop tightening here; speed keeps climbing to MAX_SPEED
const GRAVITY = -28;
const JUMP_V = 10;
const DUCK_TIME = 0.75;
const GIFT_POINTS = 25;
const SPAWN_AHEAD = 150;
const SWING_SECS = 0.35; // camera swing at a turn

// ---------- renderer / scene ----------
const isTouch = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
document.getElementById('app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const FOG = new THREE.Color('#3d5490');
scene.fog = new THREE.Fog(FOG, 30, SPAWN_AHEAD);

scene.background = (() => {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#050d22');
  grad.addColorStop(0.45, '#1d2f63');
  grad.addColorStop(0.75, '#34498a');
  grad.addColorStop(1, '#3d5490');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 400);

scene.add(new THREE.HemisphereLight('#9fbef0', '#2a3a66', 0.75));
const moonLight = new THREE.DirectionalLight('#dfe9ff', 1.5);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(1024, 1024);
Object.assign(moonLight.shadow.camera, { left: -10, right: 10, top: 14, bottom: -14, near: 1, far: 60 });
moonLight.shadow.bias = -0.0005;
scene.add(moonLight, moonLight.target);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.55, 0.45, 0.97);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------- textures ----------
function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (repeat) t.repeat.set(...repeat);
  return t;
}

const iceTex = canvasTex(512, (g, s) => {
  g.fillStyle = '#8fc3ee';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.35})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    const x = Math.random() * s;
    const y = Math.random() * s;
    g.moveTo(x, y);
    g.quadraticCurveTo(x + (Math.random() - 0.5) * 120, y + 120, x + (Math.random() - 0.5) * 60, y + 260);
    g.stroke();
  }
  // faint lane dividers
  g.fillStyle = 'rgba(70,120,190,0.25)';
  for (const fx of [1 / 3, 2 / 3]) g.fillRect(fx * s - 2, 0, 4, s);
}, [1, 40]);

const snowTex = canvasTex(256, (g, s) => {
  g.fillStyle = '#c4d2ea';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(190,210,240,0.5)' : 'rgba(255,255,255,0.9)';
    g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
  }
}, [12, 40]);

const candyTex = canvasTex(128, (g, s) => {
  g.fillStyle = '#fff';
  g.fillRect(0, 0, s, s);
  g.fillStyle = '#d7263d';
  for (let i = -s; i < s * 2; i += 32) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 16, 0);
    g.lineTo(i + 16 + s, s);
    g.lineTo(i + s, s);
    g.fill();
  }
}, [1, 3]);

// ---------- static world ----------
const TRACK_LEN = 400;
const TILE = TRACK_LEN / 40; // texture tile length, used to snap ground without visible sliding
const ROAD_HALF = LANE_W * 1.65 + 0.4; // centre line of the side banks
renderer.localClippingEnabled = true;

// sky: swings with the camera at turns
const sky = new THREE.Group();
const moon = new THREE.Mesh(new THREE.SphereGeometry(7, 32, 16), new THREE.MeshBasicMaterial({ color: '#fff6d8', fog: false }));
moon.position.set(-60, 95, -260);
sky.add(moon);
sky.add(
  (() => {
    const n = 600;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI - Math.PI / 2;
      const r = 250;
      pos[i * 3] = Math.sin(a) * r;
      pos[i * 3 + 1] = 40 + Math.random() * 160;
      pos[i * 3 + 2] = -Math.cos(a) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 1.4, fog: false, sizeAttenuation: true }));
  })(),
);
scene.add(sky);

// ---------- recycled scenery: ice, banks, pines + fairy lights ----------
const TREE_COUNT = 70;
const TREE_SPAN = 210;
const BULB_COUNT = 120;
const BULB_GAP = 3.5;
const coneGeo = new THREE.ConeGeometry(1, 1.6, 8);
const trunkGeo = new THREE.CylinderGeometry(0.18, 0.24, 1, 6);
const bankGeo = new THREE.CylinderGeometry(0.7, 0.9, TRACK_LEN, 10, 1, false, 0, Math.PI);
const bulbGeo = new THREE.SphereGeometry(0.12, 8, 6);
const bulbColors = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#f72585'].map((c) => new THREE.Color(c).multiplyScalar(2.2));
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
const sv = new THREE.Vector3();

type Tree = { x: number; z: number; s: number };

/**
 * One frame's worth of world scenery (everything that runs along the track). A turn keeps the world axis-aligned:
 * the scenery of the finished segment is swung away and a fresh one takes over (ADR 0001). `clip` hides whatever
 * lies beyond the end of the segment (before the corner / after it).
 */
function makeScenery() {
  const group = new THREE.Group();
  const clip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e6); // far away: clips nothing until a corner is set
  const clipped = <T extends THREE.Material>(m: T) => {
    m.clippingPlanes = [clip];
    return m;
  };

  const ice = new THREE.Mesh(
    new THREE.PlaneGeometry(LANE_W * 3.3, TRACK_LEN),
    clipped(new THREE.MeshStandardMaterial({ map: iceTex, roughness: 0.12, metalness: 0.05, color: '#cfe6ff' })),
  );
  ice.rotation.x = -Math.PI / 2;
  ice.receiveShadow = true;

  const snowGround = new THREE.Mesh(
    new THREE.PlaneGeometry(120, TRACK_LEN),
    new THREE.MeshStandardMaterial({ map: snowTex, roughness: 0.95 }),
  );
  snowGround.rotation.x = -Math.PI / 2;
  snowGround.receiveShadow = true;

  const bankMat = clipped(new THREE.MeshStandardMaterial({ color: '#d6e2f5', roughness: 0.9 }));
  const banks = [-1, 1].map((side) => {
    const b = new THREE.Mesh(bankGeo, bankMat);
    b.rotation.x = Math.PI / 2;
    b.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    b.position.set(side * ROAD_HALF, 0, 0);
    b.scale.set(1, 1, 0.55);
    b.receiveShadow = true;
    return b;
  });

  const foliage = new THREE.InstancedMesh(coneGeo, clipped(new THREE.MeshStandardMaterial({ color: '#1f5f4a', roughness: 0.8 })), TREE_COUNT * 3);
  const snowcaps = new THREE.InstancedMesh(coneGeo, clipped(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 })), TREE_COUNT);
  const trunks = new THREE.InstancedMesh(trunkGeo, clipped(new THREE.MeshStandardMaterial({ color: '#5b3a24' })), TREE_COUNT);
  foliage.castShadow = snowcaps.castShadow = true;
  foliage.frustumCulled = snowcaps.frustumCulled = trunks.frustumCulled = false;

  const bulbs = new THREE.InstancedMesh(bulbGeo, clipped(new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })), BULB_COUNT);
  bulbs.frustumCulled = false;
  for (let i = 0; i < BULB_COUNT; i++) bulbs.setColorAt(i, bulbColors[i % bulbColors.length]);

  const cornerSet = new THREE.Group();
  group.add(ice, snowGround, ...banks, foliage, snowcaps, trunks, bulbs, cornerSet);

  const trees: Tree[] = [];
  const bulbZ: number[] = [];
  let zone: number | null = null; // z of the corner: keep trees and fairy lights off the side road

  function placeTree(i: number) {
    const t = trees[i];
    if (zone !== null && Math.abs(t.z - zone) < 7.5) t.z = zone + (t.z > zone ? 1 : -1) * (7.5 + Math.random() * 2);
    for (let k = 0; k < 3; k++) {
      const w = t.s * (1.5 - k * 0.38);
      v.set(t.x, t.s * (1.1 + k * 0.95), t.z);
      sv.set(w, t.s * 1.1, w);
      foliage.setMatrixAt(i * 3 + k, m4.compose(v, q, sv));
    }
    v.set(t.x, t.s * 3.55, t.z);
    sv.set(t.s * 0.42, t.s * 0.45, t.s * 0.42);
    snowcaps.setMatrixAt(i, m4.compose(v, q, sv));
    v.set(t.x, t.s * 0.5, t.z);
    sv.set(t.s, t.s, t.s);
    trunks.setMatrixAt(i, m4.compose(v, q, sv));
    foliage.instanceMatrix.needsUpdate = snowcaps.instanceMatrix.needsUpdate = trunks.instanceMatrix.needsUpdate = true;
  }
  function placeBulb(i: number) {
    const side = i % 2 ? 1 : -1;
    const z = bulbZ[i];
    v.set(side * ROAD_HALF, 0.55 + Math.sin(z * 0.9) * 0.12, z);
    const gap = zone !== null && Math.abs(z - zone) < ROAD_HALF + 0.3; // leave the side road open
    sv.setScalar(gap ? 0 : 1);
    bulbs.setMatrixAt(i, m4.compose(v, q, sv));
    bulbs.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    clip,

    /** (Re)seed everything around the skater at pz. `cornerZ`: a corner already known to be there. */
    reset(pz: number, cornerZ: number | null) {
      zone = cornerZ;
      cornerSet.clear();
      trees.length = 0;
      bulbZ.length = 0;
      for (let i = 0; i < TREE_COUNT; i++) {
        trees.push({ x: (i % 2 ? 1 : -1) * (6.5 + Math.random() * 18), z: pz - (i / TREE_COUNT) * TREE_SPAN + 20, s: 0.8 + Math.random() * 0.9 });
        placeTree(i);
      }
      for (let i = 0; i < BULB_COUNT; i++) {
        bulbZ.push(pz + 10 - Math.floor(i / 2) * BULB_GAP);
        placeBulb(i);
      }
      ice.position.set(0, 0, pz);
      snowGround.position.set(0, -0.02, pz);
    },

    /** Build the corner set piece: dead-end wall, arrows and the side road(s). */
    setCorner(z: number, kind: CornerKind) {
      zone = z;
      cornerSet.clear();
      const wallZ = z - ROAD_HALF - 0.45;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2 + 2, 2.4, 0.7), new THREE.MeshStandardMaterial({ map: candyTex, roughness: 0.5 }));
      wall.position.set(0, 1.2, wallZ);
      wall.castShadow = true;
      cornerSet.add(wall);
      const dirs: Dir[] = kind === 'L' ? [-1] : kind === 'R' ? [1] : [-1, 1];
      const arrowMat = new THREE.MeshBasicMaterial({ color: '#ffd166', toneMapped: false });
      const stubTex = iceTex.clone();
      stubTex.repeat.set(1, 6);
      stubTex.needsUpdate = true;
      const stubMat = new THREE.MeshStandardMaterial({ map: stubTex, roughness: 0.12, metalness: 0.05, color: '#cfe6ff' });
      for (const d of dirs) {
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.4, 3), arrowMat);
        arrow.rotation.z = -d * (Math.PI / 2);
        arrow.position.set(d * 2.6, 1.3, wallZ + 0.45);
        cornerSet.add(arrow);
        const stub = new THREE.Group();
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(LANE_W * 3.3, 60), stubMat);
        strip.rotation.x = -Math.PI / 2;
        strip.receiveShadow = true;
        stub.add(strip);
        stub.rotation.y = Math.PI / 2;
        stub.position.set(d * (ROAD_HALF + 30), 0.004, z);
        cornerSet.add(stub);
      }
      for (let i = 0; i < TREE_COUNT; i++) placeTree(i);
      for (let i = 0; i < BULB_COUNT; i++) placeBulb(i);
    },

    update(pz: number) {
      const snap = Math.round(pz / TILE) * TILE;
      ice.position.z = snap - TRACK_LEN / 2 + 30;
      snowGround.position.z = ice.position.z;
      for (const b of banks) b.position.z = ice.position.z;
      for (let i = 0; i < TREE_COUNT; i++) {
        if (trees[i].z > pz + 25) {
          trees[i].z -= TREE_SPAN;
          trees[i].x = (i % 2 ? 1 : -1) * (6.5 + Math.random() * 18);
          placeTree(i);
        }
      }
      const bulbSpan = (BULB_COUNT / 2) * BULB_GAP;
      for (let i = 0; i < BULB_COUNT; i++) {
        if (bulbZ[i] > pz + 12) {
          bulbZ[i] -= bulbSpan;
          placeBulb(i);
        }
      }
    },
  };
}
type Scenery = ReturnType<typeof makeScenery>;

// ---------- snowfall ----------
const FLAKES = isTouch ? 900 : 1800;
const flakePos = new Float32Array(FLAKES * 3);
const flakeGeo = new THREE.BufferGeometry();
flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakePos, 3));
const flakeTex = canvasTex(32, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, s, s);
});
const snow = new THREE.Points(
  flakeGeo,
  new THREE.PointsMaterial({ map: flakeTex, size: 0.13, transparent: true, depthWrite: false, color: '#ffffff' }),
);
scene.add(snow);
function resetFlake(i: number, pz: number, anywhere: boolean) {
  flakePos[i * 3] = (Math.random() - 0.5) * 40;
  flakePos[i * 3 + 1] = anywhere ? Math.random() * 18 : 18;
  flakePos[i * 3 + 2] = pz + 10 - Math.random() * 90;
}
for (let i = 0; i < FLAKES; i++) resetFlake(i, 0, true);

// ---------- skater ----------
const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });

function part(geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

const skater = new THREE.Group();
const body = new THREE.Group(); // everything above the hips, so ducking can squash it
skater.add(body);
const coat = mat('#d7263d');
const pants = mat('#22304f');
const skin = mat('#f1c7a5');
const white = mat('#ffffff');
const scarfMat = mat('#1b998b');
const blade = mat('#d9e2ec', { metalness: 1, roughness: 0.2 });

function leg(side: number) {
  const g = new THREE.Group();
  g.position.set(side * 0.18, 0.95, 0);
  g.add(part(new THREE.CapsuleGeometry(0.12, 0.55, 4, 8), pants, 0, -0.4, 0));
  g.add(part(new THREE.BoxGeometry(0.22, 0.18, 0.42), mat('#ffffff'), 0, -0.78, -0.05));
  g.add(part(new THREE.BoxGeometry(0.04, 0.05, 0.6), blade, 0, -0.9, -0.05));
  return g;
}
const legL = leg(-1);
const legR = leg(1);
skater.add(legL, legR);

body.add(part(new THREE.CapsuleGeometry(0.34, 0.5, 6, 12), coat, 0, 1.3, 0));
body.add(part(new THREE.SphereGeometry(0.25, 16, 12), skin, 0, 1.95, 0));
const hat = part(new THREE.ConeGeometry(0.24, 0.5, 12), coat, 0, 2.28, 0.04);
hat.rotation.x = 0.35;
body.add(hat);
body.add(part(new THREE.TorusGeometry(0.22, 0.06, 8, 16), white, 0, 2.08, 0).rotateX(Math.PI / 2));
body.add(part(new THREE.SphereGeometry(0.09, 10, 8), white, 0, 2.5, 0.16));
body.add(part(new THREE.TorusGeometry(0.2, 0.08, 8, 16), scarfMat, 0, 1.7, 0).rotateX(Math.PI / 2));
const scarfTail = part(new THREE.BoxGeometry(0.14, 0.05, 0.55), scarfMat, 0.12, 1.68, 0.35);
body.add(scarfTail);

function arm(side: number) {
  const g = new THREE.Group();
  g.position.set(side * 0.42, 1.55, 0);
  g.add(part(new THREE.CapsuleGeometry(0.1, 0.45, 4, 8), coat, 0, -0.3, 0));
  g.add(part(new THREE.SphereGeometry(0.1, 8, 6), scarfMat, 0, -0.62, 0));
  return g;
}
const armL = arm(-1);
const armR = arm(1);
body.add(armL, armR);
skater.rotation.y = Math.PI; // face away from camera (down -z)
scene.add(skater);

const shadowBlob = new THREE.Mesh(
  new THREE.CircleGeometry(0.6, 20),
  new THREE.MeshBasicMaterial({ color: '#0b1a33', transparent: true, opacity: 0.25, depthWrite: false }),
);
shadowBlob.rotation.x = -Math.PI / 2;
shadowBlob.position.y = 0.01;
scene.add(shadowBlob);

// ---------- obstacles & gifts ----------
type Kind = 'snowman' | 'log' | 'garland' | 'gift';
type Thing = { kind: Kind; mesh: THREE.Object3D; x: number; z: number; taken?: boolean };
let things: Thing[] = [];

const snowMat = mat('#f8fbff', { roughness: 0.85 });
const coal = mat('#111111');
const carrot = mat('#ff8c1a');
const evilRed = new THREE.MeshStandardMaterial({ color: '#ff1a1a', emissive: '#ff0000', emissiveIntensity: 1.4 });
const wood = mat('#7a4b2a', { roughness: 0.9 });
const candyMat = new THREE.MeshStandardMaterial({ map: candyTex, roughness: 0.35 });
const garlandMat = mat('#1f7a4d', { roughness: 0.9 });
const giftMats = ['#d7263d', '#1b998b', '#3a86ff', '#8338ec'].map((c) => mat(c, { roughness: 0.4 }));
const ribbon = new THREE.MeshStandardMaterial({ color: '#ffd166', emissive: '#ffb703', emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.4 });

const sph = (r: number) => new THREE.SphereGeometry(r, 18, 14);
const geo = {
  evilEye: sph(0.07), brow: new THREE.BoxGeometry(0.17, 0.04, 0.04), spike: new THREE.ConeGeometry(0.06, 0.7, 6),
  tooth: new THREE.ConeGeometry(0.03, 0.08, 4), mouth: new THREE.BoxGeometry(0.38, 0.07, 0.04),
  s1: sph(0.75), s2: sph(0.55), s3: sph(0.38), eye: sph(0.05), btn: sph(0.06),
  nose: new THREE.ConeGeometry(0.07, 0.35, 8), hatBrim: new THREE.CylinderGeometry(0.36, 0.36, 0.05, 16),
  hatTop: new THREE.CylinderGeometry(0.24, 0.24, 0.4, 16), log: new THREE.CylinderGeometry(0.38, 0.38, LANE_W * 0.85, 12),
  logSnow: new THREE.CylinderGeometry(0.4, 0.4, LANE_W * 0.85, 12, 1, false, 0, Math.PI),
  post: new THREE.CylinderGeometry(0.09, 0.09, 2.6, 10), hook: new THREE.TorusGeometry(0.22, 0.09, 8, 16, Math.PI),
  garland: new THREE.CylinderGeometry(0.2, 0.2, LANE_W * 0.95, 10), orn: sph(0.13),
  gift: new THREE.BoxGeometry(0.6, 0.6, 0.6), ribbonA: new THREE.BoxGeometry(0.64, 0.64, 0.14), ribbonB: new THREE.BoxGeometry(0.14, 0.64, 0.64),
};

function makeSnowman() {
  const g = new THREE.Group();
  g.add(part(geo.s1, snowMat, 0, 0.7, 0), part(geo.s2, snowMat, 0, 1.6, 0), part(geo.s3, snowMat, 0, 2.3, 0));
  // glowing red eyes, slanted angry brows, jagged teeth and spiky arms
  g.add(part(geo.evilEye, evilRed, -0.14, 2.4, 0.33), part(geo.evilEye, evilRed, 0.14, 2.4, 0.33));
  for (const side of [-1, 1]) {
    const brow = part(geo.brow, coal, side * 0.14, 2.52, 0.35);
    brow.rotation.z = side * -0.5;
    g.add(brow);
    const arm = part(geo.spike, wood, side * 0.75, 1.7, 0);
    arm.rotation.z = side * -1.9;
    g.add(arm);
  }
  for (let i = -2; i <= 2; i++) {
    const tooth = part(geo.tooth, snowMat, i * 0.07, 2.2 + (i % 2 ? 0.02 : 0), 0.35);
    tooth.rotation.x = Math.PI;
    g.add(tooth);
  }
  g.add(part(geo.mouth, coal, 0, 2.22, 0.34));
  for (const y of [1.45, 1.65, 1.85]) g.add(part(geo.btn, evilRed, 0, y, 0.52));
  const n = part(geo.nose, carrot, 0, 2.3, 0.5);
  n.rotation.x = Math.PI / 2;
  g.add(n, part(geo.hatBrim, coal, 0, 2.62, 0), part(geo.hatTop, coal, 0, 2.84, 0));
  const sc = part(new THREE.TorusGeometry(0.4, 0.08, 8, 16), coat, 0, 2.02, 0);
  sc.rotation.x = Math.PI / 2;
  g.add(sc);
  g.rotation.y = (Math.random() - 0.5) * 0.5;
  return g;
}

function makeLog() {
  const g = new THREE.Group();
  const l = part(geo.log, wood, 0, 0.38, 0);
  l.rotation.z = Math.PI / 2;
  const s = part(geo.logSnow, snowMat, 0, 0.42, 0);
  s.rotation.z = Math.PI / 2;
  s.rotation.x = -Math.PI / 2;
  g.add(l, s);
  return g;
}

function makeGarland() {
  const g = new THREE.Group();
  const half = (LANE_W * 0.95) / 2;
  for (const side of [-1, 1]) {
    g.add(part(geo.post, candyMat, side * half, 1.3, 0));
    const h = part(geo.hook, candyMat, side * half - side * 0.22, 2.6, 0);
    if (side > 0) h.rotation.y = Math.PI;
    g.add(h);
  }
  const bar = part(geo.garland, garlandMat, 0, 1.55, 0);
  bar.rotation.z = Math.PI / 2;
  g.add(bar);
  for (let i = 0; i < 5; i++) {
    const o = part(geo.orn, giftMats[i % giftMats.length], -half + 0.35 + i * ((half * 2 - 0.7) / 4), 1.3, 0.05);
    g.add(o);
  }
  return g;
}

function makeGift() {
  const g = new THREE.Group();
  const m = giftMats[Math.floor(Math.random() * giftMats.length)];
  g.add(part(geo.gift, m, 0, 0, 0), part(geo.ribbonA, ribbon, 0, 0, 0), part(geo.ribbonB, ribbon, 0, 0, 0));
  g.position.y = 0.75;
  return g;
}

function add(kind: Kind, lane: number, z: number) {
  const mesh = kind === 'snowman' ? makeSnowman() : kind === 'log' ? makeLog() : kind === 'garland' ? makeGarland() : makeGift();
  const x = LANES[lane];
  mesh.position.x = x;
  mesh.position.z = z;
  rigCur.things.add(mesh);
  things.push({ kind, mesh, x, z });
}

// ---------- track: segments, corners and the rotating frame (ADR 0001) ----------
type Rig = { root: THREE.Group; inner: THREE.Group; things: THREE.Group; scenery: Scenery; keep: THREE.Plane | null };
function makeRig(): Rig {
  const root = new THREE.Group(); // rotates about the corner point
  const inner = new THREE.Group(); // keeps its contents in world coordinates
  const things = new THREE.Group();
  const scenery = makeScenery();
  inner.add(scenery.group, things);
  root.add(inner);
  scene.add(root);
  return { root, inner, things, scenery, keep: null };
}
let rigCur = makeRig();
let rigOld = makeRig();
rigCur.scenery.reset(0, null);
rigOld.scenery.reset(0, null);
rigOld.root.visible = false;
const track = createTrack();
let swingT = 1; // 0..1 progress of the camera swing; 1 = idle
let swingAngle = 0; // +90° for a left turn, -90° for a right turn
let skyBase = 0;
const pivot = new THREE.Vector3();

const distanceAt = (t: number) => START_SPEED * t + (MAX_SPEED - START_SPEED) * (t - EASE_SECS * (1 - Math.exp(-t / EASE_SECS)));
const speedAt = (t: number) => START_SPEED + (MAX_SPEED - START_SPEED) * (1 - Math.exp(-t / EASE_SECS));

function setPivot(rig: Rig, p: THREE.Vector3) {
  rig.root.position.copy(p);
  rig.inner.position.copy(p).negate();
}

function planCorner() {
  const c = track.schedule(pz, elapsed, difficulty(), distanceAt, speedAt);
  rigCur.scenery.setCorner(c.z, c.kind);
  rigCur.keep = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(c.z - ROAD_HALF - 0.1)); // keep z >= end of the segment
}

function performTurn(d: Dir, cornerZ: number) {
  const prev = rigCur;
  rigCur = rigOld;
  rigOld = prev;
  things = []; // the old segment's obstacles go with it
  pivot.set(0, 0, cornerZ);
  setPivot(rigOld, pivot);
  setPivot(rigCur, pivot);
  rigCur.root.visible = true;
  rigCur.things.clear();
  rigCur.scenery.reset(pz, cornerZ);
  rigCur.keep = new THREE.Plane(new THREE.Vector3(0, 0, -1), cornerZ + ROAD_HALF + 0.1); // keep z <= start of the segment
  swingAngle = d < 0 ? Math.PI / 2 : -Math.PI / 2;
  swingT = 0;
  pz = cornerZ;
  nextRowZ = pz - speed * 0.9 - 25; // breathing room after the corner
  lastWasWall = false;
  planCorner();
  ui.toast.textContent = `Turn! +${TURN_BONUS}`;
  ui.toast.classList.remove('show');
  void ui.toast.offsetWidth;
  ui.toast.classList.add('show');
}

function applySwing() {
  const k = swingT >= 1 ? 1 : swingT * swingT * (3 - 2 * swingT);
  rigOld.root.rotation.y = -swingAngle * k;
  rigCur.root.rotation.y = swingT >= 1 ? 0 : swingAngle * (1 - k);
  sky.rotation.y = skyBase - (swingT >= 1 ? 0 : swingAngle * k);
  for (const rig of [rigCur, rigOld]) {
    rig.root.updateMatrixWorld(true);
    if (rig.keep) rig.scenery.clip.copy(rig.keep).applyMatrix4(rig.inner.matrixWorld);
  }
}

let nextRowZ = -45;
let lastWasWall = false;
function spawnRow(z: number) {
  const d = difficulty();
  // Wall rows (all 3 lanes blocked, one of them jumpable or duckable) appear from level 2 on.
  const wall = !lastWasWall && level() >= 2 && Math.random() < 0.35 * d;
  lastWasWall = wall; // never two walls back to back
  const count = wall ? 3 : Math.random() < 0.3 + 0.6 * d ? 2 : 1;
  const blocked = new Set<number>();
  while (blocked.size < count) blocked.add(Math.floor(Math.random() * 3));
  const escape = wall ? Math.floor(Math.random() * 3) : -1;
  for (const lane of blocked) {
    if (lane === escape) {
      add(Math.random() < 0.5 ? 'log' : 'garland', lane, z);
      continue;
    }
    const r = Math.random();
    // snowmen (dodge only) get more common as it gets harder
    add(r < 0.35 + 0.25 * d ? 'snowman' : r < 0.75 + 0.1 * d ? 'log' : 'garland', lane, z);
  }
  if (Math.random() < 0.65) {
    const free = [0, 1, 2].filter((l) => !blocked.has(l));
    const lane = free[Math.floor(Math.random() * free.length)];
    for (let i = 0; i < 4; i++) add('gift', lane, z + 4 + i * 2.6);
  }
}

// ---------- game state ----------
type State = 'menu' | 'playing' | 'crashing' | 'over';
let state: State = 'menu';
let speed = START_SPEED;
let lane = 1;
let px = 0;
let pz = 0;
let py = 0;
let vy = 0;
let duck = 0;
let gifts = 0;
let elapsed = 0;
let shownLevel = 1;
const level = () => 1 + Math.floor(elapsed / LEVEL_SECS);
const difficulty = () => Math.min(1, (level() - 1) / (MAX_LEVEL_RAMP - 1));
let crashT = 0;
let stride = 0;
let playerName = '';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  hud: $('hud'), level: $('level'), toast: $('toast'), turn: $('turn'), score: $('score'), gifts: $('gifts'), menu: $('menu'), over: $('over'),
  name: $<HTMLInputElement>('name'), start: $('start'), again: $('again'),
  finalScore: $('final-score'), rankMsg: $('rank-msg'), boardMenu: $('board-menu'), boardOver: $('board-over'),
};

const score = () => Math.floor(-pz) + gifts * GIFT_POINTS + track.turns * TURN_BONUS;

function renderBoard(el: HTMLElement, top: Entry[], me?: string) {
  if (!top.length) {
    el.innerHTML = '<li class="empty">No scores yet. Be the first!</li>';
    return;
  }
  el.replaceChildren(
    ...top.map((e, i) => {
      const li = document.createElement('li');
      if (me && e.name === me) li.className = 'me';
      const left = document.createElement('span');
      left.innerHTML = `<span class="n">${i + 1}.</span>`;
      left.append(e.name);
      const right = document.createElement('span');
      right.textContent = e.score.toLocaleString();
      li.append(left, right);
      return li;
    }),
  );
}

function resetWorld() {
  things = [];
  for (const rig of [rigCur, rigOld]) {
    rig.things.clear();
    rig.root.position.set(0, 0, 0);
    rig.inner.position.set(0, 0, 0);
    rig.root.rotation.y = 0;
    rig.keep = null;
    rig.scenery.clip.set(new THREE.Vector3(0, 0, 1), 1e6);
  }
  rigOld.root.visible = false;
  rigCur.root.visible = true;
  swingT = 1;
  swingAngle = 0;
  skyBase = 0;
  track.reset();
  speed = START_SPEED;
  lane = 1;
  px = pz = py = vy = duck = gifts = elapsed = crashT = 0;
  shownLevel = 1;
  ui.level.textContent = '1';
  nextRowZ = -45;
  lastWasWall = false;
  rigCur.scenery.reset(0, null);
  planCorner();
  skater.rotation.set(0, Math.PI, 0);
  body.scale.set(1, 1, 1);
}

function start() {
  const name = ui.name.value.trim().replace(/\s+/g, ' ').slice(0, 12);
  if (!name) {
    ui.name.focus();
    ui.name.placeholder = 'Enter a name first!';
    return;
  }
  playerName = name;
  try {
    localStorage.setItem('frostdash.name', name);
  } catch { /* ignore */ }
  ui.name.blur();
  resetWorld();
  state = 'playing';
  ui.menu.classList.add('hidden');
  ui.over.classList.add('hidden');
  ui.hud.classList.remove('hidden');
}

async function gameOver() {
  state = 'over';
  const final = score();
  ui.finalScore.textContent = final.toLocaleString();
  ui.rankMsg.textContent = 'Posting your score…';
  ui.hud.classList.add('hidden');
  ui.over.classList.remove('hidden');
  ui.boardOver.innerHTML = '';
  const top = await submitScore(playerName, final, Math.round(elapsed * 1000));
  const rank = top.findIndex((e) => e.name === playerName && e.score === final);
  ui.rankMsg.textContent = rank >= 0 ? `You're #${rank + 1} on the board! 🎄` : 'Not in the top 10, try again!';
  renderBoard(ui.boardOver, top, playerName);
}

ui.start.addEventListener('click', start);
ui.again.addEventListener('click', start);
ui.name.addEventListener('keydown', (e) => e.key === 'Enter' && start());
try {
  ui.name.value = localStorage.getItem('frostdash.name') ?? '';
} catch { /* ignore */ }
fetchBoard().then((top) => renderBoard(ui.boardMenu, top));

// ---------- input ----------
function act(a: 'left' | 'right' | 'jump' | 'duck') {
  if (state !== 'playing') return;
  if (a === 'left' || a === 'right') {
    const d: Dir = a === 'left' ? -1 : 1;
    // in the turn window an input towards an open side of the corner queues a turn; otherwise it switches lanes
    if (track.press(d, pz, speed) === 'lane') lane = Math.max(0, Math.min(2, lane + d));
  }
  if (a === 'jump' && py <= 0.001) {
    vy = JUMP_V;
    duck = 0;
  }
  if (a === 'duck') {
    duck = DUCK_TIME;
    if (py > 0) vy = Math.min(vy, -12); // slam down
  }
}

addEventListener('keydown', (e) => {
  if (state !== 'playing') {
    if ((e.key === ' ' || e.key === 'Enter') && state === 'over') start();
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'arrowleft' || k === 'a') act('left');
  else if (k === 'arrowright' || k === 'd') act('right');
  else if (k === 'arrowup' || k === 'w' || k === ' ') act('jump');
  else if (k === 'arrowdown' || k === 's') act('duck');
  else return;
  e.preventDefault();
});

let touchStart: { x: number; y: number } | null = null;
addEventListener('touchstart', (e) => {
  if (state !== 'playing') return;
  const t = e.touches[0];
  touchStart = { x: t.clientX, y: t.clientY };
}, { passive: true });
addEventListener('touchmove', (e) => {
  if (state !== 'playing' || !touchStart) return;
  e.preventDefault();
  const t = e.touches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 28) return;
  if (Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? 'left' : 'right');
  else act(dy < 0 ? 'jump' : 'duck');
  touchStart = null; // one action per swipe
}, { passive: false });
addEventListener('touchend', () => (touchStart = null));

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// ---------- loop ----------
const camTarget = new THREE.Vector3();
let camX = 0;
let last = performance.now();

function update(dt: number) {
  const t = performance.now() / 1000;
  if (state === 'playing') {
    elapsed += dt;
    speed = START_SPEED + (MAX_SPEED - START_SPEED) * (1 - Math.exp(-elapsed / EASE_SECS));
    pz -= speed * dt;
    px += (LANES[lane] - px) * Math.min(1, dt * 14);
    vy += GRAVITY * dt;
    py = Math.max(0, py + vy * dt);
    if (py === 0) vy = 0;
    duck = Math.max(0, duck - dt);

    const cornerZ = track.corner?.z ?? 0;
    const arrival = track.arrive(pz);
    if (arrival === 'crash') {
      pz = cornerZ - 3.5; // slam into the boards at the end of the segment
      state = 'crashing';
      crashT = 0;
    } else if (arrival !== null) performTurn(arrival, cornerZ);

    while (nextRowZ > pz - SPAN()) {
      const c = track.corner;
      if (c && nextRowZ < c.z + c.clearDist) break; // clear run-up to the corner
      spawnRow(nextRowZ);
      // reaction time between rows shrinks from ~1.2s to ~0.7s across the levels
      nextRowZ -= speed * (1.2 - 0.5 * difficulty()) + 4;
    }

    // collisions
    const ducking = duck > 0;
    for (const th of things) {
      if (th.taken) continue;
      const dz = Math.abs(th.z - pz);
      const dx = Math.abs(th.x - px);
      if (th.kind === 'gift') {
        if (dz < 0.9 && dx < 1.1) {
          th.taken = true;
          gifts++;
        }
        continue;
      }
      if (dz > 0.7 || dx > 1.15) continue;
      const hit = th.kind === 'snowman' || (th.kind === 'log' && py < 0.75) || (th.kind === 'garland' && !ducking);
      if (hit) {
        state = 'crashing';
        crashT = 0;
        break;
      }
    }
    const c = track.corner;
    const open = !!c && track.inWindow(pz, speed);
    ui.turn.classList.toggle('show', open);
    ui.turn.classList.toggle('done', open && track.queued !== 0);
    if (open && c) {
      const left = c.kind !== 'R';
      const right = c.kind !== 'L';
      ui.turn.textContent = track.queued ? 'GO ✓' : `${left ? '◀ ' : ''}TURN${right ? ' ▶' : ''}`;
    }
    ui.score.textContent = score().toLocaleString();
    ui.gifts.textContent = String(gifts);
    if (level() !== shownLevel) {
      shownLevel = level();
      ui.level.textContent = String(shownLevel);
      ui.toast.textContent = `Level ${shownLevel} · faster!`;
      ui.toast.classList.remove('show');
      void ui.toast.offsetWidth;
      ui.toast.classList.add('show');
    }
  } else if (state === 'crashing') {
    crashT += dt;
    ui.turn.classList.remove('show');
    skater.rotation.x = Math.min(1.4, crashT * 5);
    skater.position.y = Math.max(0, 0.6 - crashT * 2);
    if (crashT > 0.9) gameOver();
  } else if (state === 'menu') {
    // gentle attract-mode glide
    pz -= 6 * dt;
    px = Math.sin(t * 0.7) * LANE_W * 0.8;
  }

  // despawn things behind / animate gifts
  things = things.filter((th) => {
    if (th.z > pz + 14) {
      th.mesh.removeFromParent();
      return false;
    }
    if (th.kind === 'gift') {
      if (th.taken) {
        th.mesh.position.y += dt * 8;
        th.mesh.scale.multiplyScalar(1 - dt * 6);
        if (th.mesh.scale.x < 0.05) {
          th.mesh.removeFromParent();
          return false;
        }
      } else {
        th.mesh.rotation.y += dt * 2.5;
        th.mesh.position.y = 0.75 + Math.sin(t * 3 + th.z) * 0.15;
      }
    }
    return true;
  });

  // skater pose
  if (state !== 'crashing') {
    const moving = state === 'playing' || state === 'menu';
    stride += dt * (moving ? 4 + speed * 0.12 : 0);
    const s = Math.sin(stride);
    const airborne = py > 0.01;
    legL.rotation.x = airborne ? -0.5 : s * 0.45;
    legR.rotation.x = airborne ? 0.3 : -s * 0.45;
    legL.rotation.z = -0.12 + (airborne ? 0 : Math.max(0, s) * 0.25);
    legR.rotation.z = 0.12 - (airborne ? 0 : Math.max(0, -s) * 0.25);
    armL.rotation.x = -s * 0.6;
    armR.rotation.x = s * 0.6;
    armL.rotation.z = -0.4;
    armR.rotation.z = 0.4;
    body.rotation.z = s * 0.08;
    const lean = (LANES[lane] - px) * 0.12;
    skater.rotation.z = (state === 'playing' ? -lean : 0) + Math.sign(swingAngle) * 0.35 * Math.sin(Math.PI * Math.min(1, swingT));
    skater.rotation.x = airborne ? -0.15 : 0.12;
    const targetSquash = duck > 0 ? 0.55 : 1;
    body.scale.y += (targetSquash - body.scale.y) * Math.min(1, dt * 18);
    body.position.y = (1 - body.scale.y) * -0.6;
    skater.position.y = py;
    scarfTail.rotation.y = Math.sin(t * 9) * 0.3;
  }
  skater.position.x = px;
  skater.position.z = pz;
  shadowBlob.position.set(px, 0.01, pz);
  shadowBlob.scale.setScalar(1 - Math.min(0.6, py * 0.25));

  // world follows the player
  moonLight.position.set(px + 6, 14, pz + 8);
  moonLight.target.position.set(px, 0, pz - 4);
  rigCur.scenery.update(pz);
  sky.position.set(0, 0, pz);
  if (swingT < 1) {
    swingT = Math.min(1, swingT + dt / SWING_SECS);
    if (swingT >= 1) {
      skyBase -= swingAngle;
      rigOld.root.visible = false;
      rigOld.things.clear();
    }
  }
  applySwing();

  const fall = dt * 2.2;
  for (let i = 0; i < FLAKES; i++) {
    flakePos[i * 3 + 1] -= fall * (0.7 + (i % 5) * 0.15);
    flakePos[i * 3] += Math.sin(t + i) * dt * 0.3;
    if (flakePos[i * 3 + 1] < 0 || flakePos[i * 3 + 2] > pz + 10) resetFlake(i, pz, false);
  }
  flakeGeo.attributes.position.needsUpdate = true;

  // camera
  camX += (px * 0.7 - camX) * Math.min(1, dt * 6);
  const shake = state === 'crashing' ? Math.max(0, 0.3 - crashT) * (Math.random() - 0.5) : 0;
  const portrait = innerHeight > innerWidth;
  camera.position.set(camX + shake, (portrait ? 5.2 : 4.2) + py * 0.3, pz + (portrait ? 8.5 : 7.5));
  camTarget.set(camX * 0.9, 1.2, pz - 10);
  camera.lookAt(camTarget);
  camera.fov = (portrait ? 72 : 62) + (speed - START_SPEED) * 0.25;
  camera.updateProjectionMatrix();
}

const SPAN = () => SPAWN_AHEAD;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  composer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

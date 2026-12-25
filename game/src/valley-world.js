// Amber Vale 3D — the valley itself: seeded heightfield terrain, a bending
// river, the sea, roads, and ten named landmarks modelled from low-poly
// parts: timber-framed houses with smoking chimneys, blob-canopy trees,
// fences and gardens, a railed plank bridge, a striped lighthouse.
'use strict';

/* Deterministic seed so every visitor walks the same valley. */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261224);
const WORLD = { x: 175, z: 130 };           // half extents of the playable valley
const WATER_Y = 0.55;

const LANDMARKS = [
  { id: 'village',    name: 'Emberwick Village', x: -62, z: 18 },
  { id: 'mill',       name: 'Old Water Mill',    x: -18, z: -52 },
  { id: 'shrine',     name: 'Moss Shrine',       x: -118, z: -64 },
  { id: 'stones',     name: 'Standing Stones',   x: -96, z: 74 },
  { id: 'tower',      name: 'Watchtower',        x: 34, z: 72 },
  { id: 'lighthouse', name: 'Amber Lighthouse',  x: 128, z: -74 },
  { id: 'farm',       name: 'Barley Farm',       x: -34, z: 62 },
  { id: 'dock',       name: "Ferryman's Dock",   x: 66, z: 6 },
  { id: 'falls',      name: 'Greyfall Falls',    x: -142, z: -18 },
  { id: 'camp',       name: "Herbalist's Camp",  x: 8, z: -88 },
];
const landmark = (id) => LANDMARKS.find((l) => l.id === id);

/* The river bends down the middle of the valley, north to south. */
function riverCenterX(z) { return 26 + Math.sin(z * 0.021) * 22 + Math.sin(z * 0.007 + 1.3) * 12; }
function distToRiver(x, z) { return Math.abs(x - riverCenterX(z)); }

/* Roads stitch the landmarks together; terrain flattens and tans along them. */
const ROADS = [
  ['village', 'mill'], ['village', 'farm'], ['farm', 'stones'], ['village', 'dock'],
  ['dock', 'tower'], ['mill', 'camp'], ['camp', 'lighthouse'], ['dock', 'lighthouse'],
  ['village', 'shrine'], ['shrine', 'falls'], ['mill', 'dock'],
];
function distToSegment(px, pz, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
}
function distToRoad(x, z) {
  let d = 1e9;
  for (const [a, b] of ROADS) d = Math.min(d, distToSegment(x, z, landmark(a), landmark(b)));
  return d;
}

/* Heightfield: soft valley floor, rim mountains, river channel, sea shelf. */
function terrainHeight(x, z) {
  let h = 3.6
    + Math.sin(x * 0.045 + 1.7) * Math.cos(z * 0.05) * 0.9
    + Math.sin(x * 0.013 - z * 0.017) * 1.6
    + Math.sin((x + z) * 0.09) * 0.35;
  const rimX = Math.max(0, Math.abs(x) - 124) / 51;
  const rimZ = Math.max(0, Math.abs(z) - 94) / 36;
  const rim = Math.max(rimX, rimZ);
  const swell = 0.78 + 0.22 * Math.sin(x * 0.019 + 1.7) * Math.cos(z * 0.023 - 0.5)
              + 0.14 * Math.sin((x - z) * 0.011 + 3.1);   // passes and shoulders, no uniform wall
  h += (rim * rim * 13.5 + rim * 3.2) * swell;
  if (x < -128) h += (-128 - x) * 0.35;                    // falls cliff, west
  const sea = Math.max(0, x - 104) / 40;                   // sea shelf, east
  h = h * (1 - Math.min(1, sea)) + (-2.6) * Math.min(1, sea);
  const rd = distToRiver(x, z);                            // carve the river
  if (x < 118) h -= Math.max(0, 1 - rd / 11) * 4.6;
  for (const lm of LANDMARKS) {                            // level pads at landmarks
    const d = Math.hypot(x - lm.x, z - lm.z);
    if (lm.id === 'falls' || lm.id === 'dock') {           // cliff and shoreline keep their slope
      if (d < 17) { const t = 1 - d / 17; h = h * (1 - t * 0.82) + padHeight(lm) * t * 0.82; }
    } else if (d < 19) {
      // Fully level inside r=9 so tents and houses sit on flat ground,
      // smoothstepped out to the wild terrain by r=19 (no plateau cliff).
      let k = Math.max(0, Math.min(1, (19 - d) / 10));
      k = k * k * (3 - 2 * k);
      h = h * (1 - k) + padHeight(lm) * k;
    }
  }
  const road = distToRoad(x, z);
  if (road < 4.5 && rd > 9) h += (2.6 - h) * (1 - road / 4.5) * 0.45;
  return h;
}
function padHeight(lm) {
  return { village: 3.0, mill: 2.4, shrine: 5.5, stones: 4.6, tower: 7.5,
           lighthouse: 4.2, farm: 3.4, dock: 1.6, falls: 6.5, camp: 3.2 }[lm.id] || 3;
}
const groundY = (x, z) => Math.max(terrainHeight(x, z), WATER_Y - 0.4);

/* Terrain height range under a rotated rectangular footprint. Structures
   ground themselves on the HIGHEST point of their footprint (so no slope
   pokes through a wall) and skirt down to the lowest (so nothing floats). */
function footprintHeights(x, z, hx, hz, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let lo = 1e9, hi = -1e9;
  const nx = Math.max(2, Math.ceil(hx / 0.45)), nz = Math.max(2, Math.ceil(hz / 0.45));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const lx = -hx + 2 * hx * i / nx, lz = -hz + 2 * hz * j / nz;
    const h = terrainHeight(x + lx * c + lz * s, z - lx * s + lz * c);
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  return { lo, hi };
}
const groundedY = (x, z, hx, hz, yaw = 0) => footprintHeights(x, z, hx, hz, yaw).hi;
/* Earth/stone skirt filling from below the lowest footprint point up to
   topY — the visible foundation that meets a slope on every side. */
function buildGroundSkirt(b, x, z, hx, hz, yaw, topY, color) {
  const { lo } = footprintHeights(x, z, hx, hz, yaw);
  const bot = lo - 0.55;
  b.mat(MAT.STONE); b.box(x, (topY + bot) / 2, z, hx, (topY - bot) / 2, hz, color, yaw); b.mat(0);
}
/* Worn-earth patch that drapes over the terrain instead of a flat disc
   the slope can poke through. */
function buildGroundPatch(b, x, z, r, color, squashZ = 0.9) {
  b.mat(MAT.DIRT);
  const rings = [0.45, 0.75, 1], segs = 14;
  const pt = (rr, i) => {
    const a = i / segs * Math.PI * 2;
    const px = x + Math.cos(a) * r * rr, pz = z + Math.sin(a) * r * rr * squashZ;
    return [px, terrainHeight(px, pz) + 0.07, pz];
  };
  const centre = [x, terrainHeight(x, z) + 0.07, z];
  for (let i = 0; i < segs; i++)
    b.tri(centre, pt(rings[0], i + 1), pt(rings[0], i), color);
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < segs; i++)
      b.quad(pt(rings[k], i), pt(rings[k], i + 1), pt(rings[k + 1], i + 1), pt(rings[k + 1], i),
             shadeColorArr(color, 1 - k * 0.05));
  b.mat(0);
}

/* Terrain colours: meadow patches, dry grass, sand, rock, snow on the rim.
   Large soft noise patches instead of per-cell checker jitter. */
/* Patchwork fields: wheat, ploughed earth, flower meadow, pasture —
   big soft-edged colour blocks that read from any hilltop. */
const FIELDS = [
  { x: -34, z: 66, rx: 26, rz: 17, col: '#c9a54e', stripe: '#b8943e' },   // barley by the farm
  { x: -88, z: 34, rx: 24, rz: 15, col: '#8a6a4a', stripe: '#77573c' },   // ploughed
  { x: -6, z: 34, rx: 22, rz: 14, col: '#7fa653', stripe: '#6f9447' },    // pasture
  { x: 52, z: -34, rx: 20, rz: 26, col: '#c2a15c', stripe: '#ad8c48' },   // wheat east bank
  { x: -70, z: -38, rx: 25, rz: 16, col: '#93a95c', stripe: '#829852' },  // hay meadow
  { x: 8, z: 88, rx: 30, rz: 15, col: '#b5a05e', stripe: '#a18c4c' },     // south wheat
  { x: -122, z: 96, rx: 22, rz: 14, col: '#7d9a52', stripe: '#6d8a46' },
  { x: 66, z: 52, rx: 18, rz: 15, col: '#8fae5e', stripe: '#7d9c50' },
];
function fieldColor(x, z) {
  for (const f of FIELDS) {
    const d = ((x - f.x) / f.rx) ** 2 + ((z - f.z) / f.rz) ** 2;
    if (d < 1) {
      const stripe = Math.sin((x * 0.8 + z * 0.35) * 0.9) > 0 ? f.col : f.stripe;
      const edge = Math.max(0, Math.min(1, (1 - Math.sqrt(d)) * 6));
      return { col: hexColor(stripe), edge };
    }
  }
  return null;
}
function terrainColor(x, z, h, slope) {
  const patch = (Math.sin(x * 0.055 + 2.1) * Math.cos(z * 0.048 - 0.7)
               + Math.sin((x - z) * 0.021) * 0.7 + 1.7) / 3.4;
  const fine = 0.985 + Math.sin(x * 1.7 + z * 2.3) * 0.015;
  let c;
  if (h < WATER_Y + 0.35) c = mixColor(hexColor('#d6bd8d'), hexColor('#c2a678'), patch);
  else if (h > 16.8) c = mixColor(hexColor('#5f7280'), hexColor('#eef0e6'),
                                  Math.max(0, Math.min(0.58, (h - 18.2) / 4.2 + (patch - 0.5) * 0.7)));
  else if (slope > 0.8) c = mixColor(hexColor('#667885'), hexColor('#4e5f6b'), patch);
  else if (h > 11.5) c = mixColor(hexColor('#3e5e33'), hexColor('#55703f'), patch);
  else if (h > 8.5) c = mixColor(hexColor('#52763e'), hexColor('#6d7f57'), (h - 8.5) / 3);
  else c = mixColor(hexColor('#4c6e36'), hexColor('#6d9046'), patch);
  if (h > WATER_Y + 0.35 && h < 8.5) {
    const f = fieldColor(x, z);
    if (f && distToRoad(x, z) > 2.4 && distToRiver(x, z) > 9.5)
      c = mixColor(c, f.col, f.edge * 0.92);
    else if (patch > 0.8) c = mixColor(c, hexColor('#a79a63'), (patch - 0.8) * 1.5);
  }
  const road = distToRoad(x, z);
  if (road < 3.1 && h > WATER_Y + 0.3 && h < 12) {
    const edge = Math.max(0, Math.min(1, (road - 1.7) / 1.4));
    c = mixColor(mixColor(hexColor('#c2a26e'), hexColor('#ab8a58'), patch), c, edge * edge);
  }
  return shadeColorArr(c, fine);
}

function buildTerrainMesh() {
  const b = new MeshBuilder(); b.mat(MAT.GROUND);
  const step = 1.7;
  for (let x = -WORLD.x; x < WORLD.x; x += step) {
    for (let z = -WORLD.z; z < WORLD.z; z += step) {
      const corners = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]];
      const hs = corners.map(([cx, cz]) => terrainHeight(cx, cz));
      const slope = (Math.max(...hs) - Math.min(...hs)) / step;
      const cols = corners.map(([cx, cz], i) => terrainColor(cx, cz, hs[i], slope));
      const p = corners.map(([px, pz], i) => [px, hs[i], pz]);
      if (((x / step + z / step) | 0) % 2 === 0) {
        b.triC(p[0], p[2], p[1], cols[0], cols[2], cols[1]);
        b.triC(p[0], p[3], p[2], cols[0], cols[3], cols[2]);
      } else {
        b.triC(p[0], p[3], p[1], cols[0], cols[3], cols[1]);
        b.triC(p[1], p[3], p[2], cols[1], cols[3], cols[2]);
      }
    }
  }
  return b;
}

/* ---------- landmark builders (all append to one static builder) ---------- */
const PALETTE = {
  plaster: '#ecd9b4', plaster2: '#e3cda2', timber: '#6d4c33', roofRed: '#b05a3e',
  roofSlate: '#74808a', roofThatch: '#c9a862', stone: '#a39a8a', stoneDark: '#7e7565',
  wood: '#966f47', woodDark: '#6d4c2e', leaf: '#476f3a', leaf2: '#5b8143', pine: '#36593f',
  trunk: '#654630', cream: '#f4ead2', brick: '#b06647', amber: '#d98a3d',
};
const colliders = [];   // {x,z,r} circles the player and cart cannot enter
const CHIMNEYS = [];    // {x,y,z} chimney tops, for drifting smoke
function addCollider(x, z, r) { colliders.push({ x, z, r }); }
const C = (hex) => hexColor(hex);

/* A cottage: stone skirt, timber frame, framed windows with shutters and
   flower boxes, plank door with lantern, capped chimney, roof ridge. */
function buildHouse(b, x, z, yaw, w, d, wallH, wall, roof, variant = 0) {
  const y = groundedY(x, z, w / 2 + 0.3, d / 2 + 0.3, yaw) - 0.1;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const L = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  const boxAt = (lx, ly, lz, hx, hy, hz, col, glow = 0) => {
    const p = L(lx, ly, lz); b.box(p[0], p[1], p[2], hx, hy, hz, col, yaw, glow);
  };
  buildGroundPatch(b, x, z, Math.max(w, d) * 0.8, shadeColor('#4d6b38', 0.92), 0.85);
  buildGroundSkirt(b, x, z, w / 2 + 0.24, d / 2 + 0.24, yaw, y + 0.66, C(PALETTE.stone)); // foundation to slope
  b.mat(MAT.PLASTER); boxAt(0, wallH / 2 + 0.3, 0, w / 2, wallH / 2, d / 2, C(wall)); b.mat(0);
  const topY = wallH + 0.3;
  // timber frame: corner posts, wall plates, diagonal braces
  b.mat(MAT.WOOD);
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    boxAt(sx * (w / 2 - 0.02), topY / 2 + 0.2, sz * (d / 2 - 0.02), 0.13, topY / 2 - 0.1, 0.13, C(PALETTE.timber));
  for (const sz of [-1, 1]) {
    boxAt(0, topY - 0.14, sz * (d / 2 + 0.03), w / 2, 0.13, 0.07, C(PALETTE.timber));
    boxAt(0, 0.78, sz * (d / 2 + 0.03), w / 2, 0.11, 0.07, C(PALETTE.timber));
    for (const sx of [-1, 1])
      b.beam(L(sx * (w / 2 - 0.15), 0.85, sz * (d / 2 + 0.05)),
             L(sx * (w / 2 - 1.25), topY - 0.25, sz * (d / 2 + 0.05)), 0.085, C(PALETTE.timber));
  }
  b.mat(0);
  // roof with ridge beam and eave trim
  b.mat(roof === PALETTE.roofThatch ? MAT.THATCH : MAT.TILE);
  b.roof(x, y + topY, z, w / 2 + 0.62, wallH * 0.74, d / 2 + 0.62, C(roof), yaw);
  b.beam(L(-w / 2 - 0.5, topY + wallH * 0.74 + 0.04, 0), L(w / 2 + 0.5, topY + wallH * 0.74 + 0.04, 0),
         0.11, shadeColor(roof, 0.78));
  for (const sz of [-1, 1])
    b.beam(L(-w / 2 - 0.55, topY + 0.02, sz * (d / 2 + 0.6)), L(w / 2 + 0.55, topY + 0.02, sz * (d / 2 + 0.6)),
           0.09, shadeColor(roof, 0.82));
  if (variant % 3 === 1) {  // dormer window poking through the front slope
    b.mat(MAT.PLASTER);
    boxAt(-w / 5, topY + wallH * 0.34, d / 4 + 0.35, 0.5, 0.55, 0.5, C(wall));
    const dp = L(-w / 5, topY + wallH * 0.34 + 0.55, d / 4 + 0.35);
    b.mat(roof === PALETTE.roofThatch ? MAT.THATCH : MAT.TILE);
    b.roof(dp[0], dp[1], dp[2], 0.68, 0.5, 0.68, C(roof), yaw);
    b.mat(MAT.GLASS);
    boxAt(-w / 5, topY + wallH * 0.34, d / 4 + 0.88, 0.3, 0.36, 0.06, C('#ffd98a'), 1);
  }
  // gable bargeboards + king post on both ends
  b.mat(MAT.WOOD);
  for (const sx of [-1, 1]) {
    b.beam(L(sx * (w / 2 + 0.58), topY + 0.05, -d / 2 - 0.58), L(sx * (w / 2 + 0.58), topY + wallH * 0.74, 0), 0.09, C(PALETTE.timber));
    b.beam(L(sx * (w / 2 + 0.58), topY + 0.05, d / 2 + 0.58), L(sx * (w / 2 + 0.58), topY + wallH * 0.74, 0), 0.09, C(PALETTE.timber));
    b.box(...(() => { const q = L(sx * (w / 2 + 0.04), topY + wallH * 0.3, 0); return [q[0], q[1], q[2]]; })(),
          0.09, wallH * 0.3, 0.09, C(PALETTE.timber), yaw);
  }
  b.mat(0);
  // plank door, stone step, lantern, house number board
  b.mat(MAT.WOOD);
  boxAt(0, 1.36, d / 2 + 0.04, 0.68, 1.14, 0.07, C(PALETTE.cream));    // door frame
  boxAt(0, 2.56, d / 2 + 0.06, 0.72, 0.1, 0.1, C(PALETTE.timber));     // lintel
  boxAt(0, 1.32, d / 2 + 0.07, 0.55, 1.06, 0.09, C(PALETTE.timber));
  for (const px of [-0.34, 0, 0.34]) boxAt(px, 1.32, d / 2 + 0.13, 0.035, 1.0, 0.03, C(PALETTE.woodDark));
  b.mat(MAT.METAL); boxAt(0.38, 1.3, d / 2 + 0.18, 0.07, 0.07, 0.07, C('#3d342a'));
  b.mat(MAT.STONE); boxAt(0, 0.22, d / 2 + 0.55, 0.85, 0.14, 0.5, C(PALETTE.stone));
  b.mat(MAT.GLASS); boxAt(0.95, 2.15, d / 2 + 0.28, 0.16, 0.22, 0.16, C('#ffca7a'), 1.3);
  b.mat(MAT.METAL); b.beam(L(0.95, 2.55, d / 2 + 0.05), L(0.95, 2.42, d / 2 + 0.3), 0.045, C('#4a4038'));
  b.mat(0);
  // framed windows: frame, mullion cross, shutters, flower box
  const shutterCols = ['#5f7a52', '#7a5a44', '#546e7a', '#8c5a48'];
  const windowAt = (lx, ly, lz, faceYaw) => {
    const p = L(lx, ly, lz);
    b.mat(MAT.WOOD);
    b.box(p[0], p[1], p[2], 0.52, 0.62, 0.09, C(PALETTE.cream), faceYaw);
    const q = L(lx, ly, lz + 0.05);
    b.mat(MAT.GLASS);
    b.box(q[0], q[1], q[2], 0.42, 0.52, 0.07, C('#ffd98a'), faceYaw, 1);
    b.mat(MAT.WOOD);
    const mull = L(lx, ly, lz + 0.1);
    b.box(mull[0], mull[1], mull[2], 0.045, 0.52, 0.04, C(PALETTE.timber), faceYaw);
    b.box(mull[0], mull[1], mull[2], 0.42, 0.045, 0.04, C(PALETTE.timber), faceYaw);
    for (const sx of [-1, 1]) {
      const sp = L(lx + sx * 0.78, ly, lz + 0.02);
      b.box(sp[0], sp[1], sp[2], 0.24, 0.6, 0.06, C(shutterCols[variant % 4]), faceYaw);
    }
    const sill = L(lx, ly - 0.68, lz + 0.14);                          // stone sill
    b.mat(MAT.STONE); b.box(sill[0], sill[1], sill[2], 0.6, 0.07, 0.16, C(PALETTE.stone), faceYaw);
    b.mat(MAT.WOOD);
    const fb = L(lx, ly - 0.78, lz + 0.22);
    b.box(fb[0], fb[1], fb[2], 0.58, 0.16, 0.2, C(PALETTE.woodDark), faceYaw);
    for (let i = -2; i <= 2; i++) {
      const fp = L(lx + i * 0.22, ly - 0.56, lz + 0.24);
      b.mat(MAT.FOLIAGE);
      b.blob(fp[0], fp[1], fp[2], 0.14, C(['#c96f6a', '#e3b34e', '#b57fa8'][Math.abs(i + variant) % 3]), 0.8, 0, 1, i);
    }
    b.mat(0);
  };
  windowAt(-w / 4 - 0.45, wallH * 0.62, d / 2 + 0.05, yaw);
  windowAt(w / 4 + 0.45, wallH * 0.62, d / 2 + 0.05, yaw);
  windowAt(-w / 4, wallH * 0.62, -d / 2 - 0.05, yaw + Math.PI);
  windowAt(w / 4, wallH * 0.62, -d / 2 - 0.05, yaw + Math.PI);
  // stepping-stone path to the door + flower bed and bushes along the front
  b.mat(MAT.STONE);
  for (let i = 0; i < 4; i++) {
    const q = L((i % 2 ? 0.28 : -0.28), 0, d / 2 + 1.3 + i * 0.95);
    b.disc(q[0], groundY(q[0], q[2]) + 0.07, q[2], 0.52, shadeColor(PALETTE.stone, 0.95 + i * 0.03), 1, 0.8);
  }
  b.mat(0);
  for (const sx of [-1, 1]) {
    const q = L(sx * (w / 2 - 0.7), 0, d / 2 + 0.75);
    const gy = groundY(q[0], q[2]);
    b.mat(MAT.FOLIAGE);
    b.blob(q[0], gy + 0.5, q[2], 0.72, C(sx < 0 ? PALETTE.leaf2 : '#7d9a58'), 0.78, 0, 1, variant + sx);
    b.blob(q[0] + 0.45, gy + 0.38, q[2] + 0.25, 0.48, shadeColor(PALETTE.leaf, 1.08), 0.8, 0, 1, variant - sx);
    for (let i = 0; i < 5; i++)
      b.blob(q[0] + (i - 2) * 0.3, gy + 0.82 + (i % 2) * 0.16, q[2] + 0.42, 0.1,
             C(['#c96f6a', '#e3b34e', '#e9dcbc'][(i + variant) % 3]), 0.85, 0, 1, i);
    b.mat(0);
  }
  // chimney with cap and clay pot; remember it for smoke
  const chimX = w / 4;
  b.mat(MAT.STONE);
  boxAt(chimX, topY + wallH * 0.52, 0, 0.38, 0.95, 0.38, C(PALETTE.brick));
  boxAt(chimX, topY + wallH * 0.52 + 0.98, 0, 0.5, 0.12, 0.5, C(PALETTE.stoneDark));
  const pot = L(chimX, topY + wallH * 0.52 + 1.25, 0);
  b.cylinder(pot[0], pot[1] - 0.25, pot[2], 0.2, 0.5, C('#a85f43'), 7, 0.26);
  b.mat(0);
  CHIMNEYS.push({ x: pot[0], y: pot[1] + 0.3, z: pot[2] });
  // barrels and crates by the wall
  const bp = L(-w / 2 - 0.75, 0, d / 4);
  buildBarrel(b, bp[0], groundY(bp[0], bp[2]) - 0.04, bp[2]);
  const cp = L(w / 2 + 0.8, 0, -d / 5);
  buildCrate(b, cp[0], groundY(cp[0], cp[2]) - 0.04, cp[2], yaw + 0.4);
  addCollider(x, z, Math.max(w, d) * 0.62);
}
function buildBarrel(b, x, y, z) {
  b.mat(MAT.WOOD); b.cylinder(x, y, z, 0.42, 1.05, C(PALETTE.wood), 9, 0.42);
  b.mat(MAT.METAL);
  b.cylinder(x, y + 0.18, z, 0.46, 0.09, C('#4a4038'), 9, 0.46);
  b.cylinder(x, y + 0.78, z, 0.46, 0.09, C('#4a4038'), 9, 0.46);
  b.mat(MAT.WOOD); b.cylinder(x, y + 1.02, z, 0.4, 0.07, C(PALETTE.woodDark), 9, 0.4);
  b.mat(0);
}
function buildCrate(b, x, y, z, yaw = 0, s = 0.95) {
  b.mat(MAT.WOOD);
  b.box(x, y + s / 2, z, s / 2, s / 2, s / 2, C('#a97e50'), yaw);
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  for (const fz of [-1, 1]) {
    const p1 = [x + (-s / 2) * c + fz * (s / 2 + 0.03) * sn, y + 0.06, z - (-s / 2) * sn + fz * (s / 2 + 0.03) * c];
    const p2 = [x + (s / 2) * c + fz * (s / 2 + 0.03) * sn, y + s - 0.06, z - (s / 2) * sn + fz * (s / 2 + 0.03) * c];
    b.beam(p1, p2, 0.07, C(PALETTE.woodDark));
  }
  b.mat(0);
}
/* Split-rail fence run between two ground points, with a gap option. */
function buildFence(b, x1, z1, x2, z2) {
  b.mat(MAT.WOOD);
  const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / 2.2));
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const x = x1 + (x2 - x1) * i / n, z = z1 + (z2 - z1) * i / n;
    const y = groundY(x, z);
    b.box(x, y + 0.55, z, 0.09, 0.62, 0.09, C(PALETTE.timber), i * 0.7);
    if (prev) for (const hgt of [0.95, 0.55])
      b.beam([prev[0], prev[1] + hgt, prev[2]], [x, y + hgt, z], 0.055, C(PALETTE.wood));
    prev = [x, y, z];
  }
  b.mat(0);
}
/* Trees: pines in three tiers, round trees as clustered canopies with
   occasional autumn colour, all on tapered trunks with branch stubs. */
function buildTree(b, x, z, s, pine) {
  const y = groundY(x, z) - 0.2;
  buildGroundPatch(b, x, z, 1.5 * s, shadeColor('#4d6b38', 0.9), 0.9);
  b.mat(MAT.BARK); b.cylinder(x, y, z, 0.3 * s, 1.7 * s, C(PALETTE.trunk), 7, 0.17 * s);
  for (let i = 0; i < 4; i++) {                                        // root flares
    const a = i * 1.71 + x * 0.37 + z * 0.53;
    b.beam([x, y + 0.55 * s, z], [x + Math.cos(a) * 0.85 * s, y + 0.02, z + Math.sin(a) * 0.85 * s],
           0.11 * s, shadeColor(PALETTE.trunk, 0.9));
  }
  b.mat(0);
  const seed = rng() * 10;
  if (pine) {
    const tiers = [[1.85, 0.85, 2.3], [1.45, 1.95, 2.05], [1.02, 2.95, 1.8], [0.55, 3.85, 1.45]];
    b.mat(MAT.FOLIAGE);
    tiers.forEach(([r, hgt, hh], i) => {
      b.cone(x, y + hgt * s, z, r * s, hh * s, shadeColor(PALETTE.pine, 0.92 + i * 0.09), 9);
      if (i < 3)  // drooping skirt under each tier
        b.cone(x, y + (hgt - 0.28) * s, z, r * 1.06 * s, 0.55 * s, shadeColor(PALETTE.pine, 0.82 + i * 0.07), 9);
    });
  } else {
    const autumn = rng() > 0.87;
    const base = autumn ? (rng() > 0.5 ? '#b5763a' : '#a85f36') : (rng() > 0.5 ? PALETTE.leaf : PALETTE.leaf2);
    b.mat(MAT.BARK);
    for (const [dx, dz] of [[0.8, 0.2], [-0.7, 0.4], [0.1, -0.8], [-0.45, -0.55], [0.55, 0.75]]) {
      b.beam([x, y + 1.45 * s, z], [x + dx * s, y + 2.3 * s, z + dz * s], 0.11 * s, C(PALETTE.trunk));
      b.beam([x + dx * s, y + 2.3 * s, z + dz * s],
             [x + dx * 1.45 * s, y + 2.95 * s, z + dz * 1.45 * s], 0.06 * s, shadeColor(PALETTE.trunk, 0.94));
    }
    b.mat(MAT.FOLIAGE);
    b.blob(x, y + 3.15 * s, z, 1.75 * s, C(base), 0.88, 0, 1, seed);
    b.blob(x + 1.05 * s, y + 2.55 * s, z + 0.45 * s, 1.15 * s, shadeColor(base, 1.13), 0.85, 0, 1, seed + 2);
    b.blob(x - 1.0 * s, y + 2.7 * s, z - 0.4 * s, 1.05 * s, shadeColor(base, 0.94), 0.85, 0, 1, seed + 4);
    b.blob(x + 0.25 * s, y + 4.05 * s, z - 0.2 * s, 1.0 * s, shadeColor(base, 1.2), 0.82, 0, 1, seed + 6);
    b.blob(x - 0.55 * s, y + 3.6 * s, z + 0.75 * s, 0.78 * s, shadeColor(base, 1.08), 0.85, 0, 1, seed + 8);
    b.blob(x + 0.85 * s, y + 3.45 * s, z - 0.65 * s, 0.72 * s, shadeColor(base, 0.9), 0.85, 0, 1, seed + 10);
    // outer leaf clusters: darker underside, sunlit tips, autumn flecks
    for (let i = 0; i < 6; i++) {
      const a = seed + i * 1.047, rr = (1.25 + (i % 3) * 0.22) * s;
      const fleck = autumn && i % 2 ? '#c98a4a' : null;
      b.blob(x + Math.cos(a) * rr, y + (2.75 + (i % 3) * 0.42) * s, z + Math.sin(a) * rr,
             0.52 * s, fleck ? C(fleck) : shadeColor(base, 0.86 + (i % 3) * 0.14), 0.84, 0, 1, seed + i * 3);
    }
    if (rng() > 0.55)  // orchard fruit dots
      for (let i = 0; i < 7; i++) {
        const a = rng() * Math.PI * 2;
        b.blob(x + Math.cos(a) * 1.55 * s, y + (2.5 + rng() * 1.3) * s, z + Math.sin(a) * 1.55 * s,
               0.13 * s, C('#c25a3e'), 0.9, 0, 1, i);
      }
  }
  b.mat(0);
  addCollider(x, z, 0.55 * s);
}
function buildLampPost(b, x, z) {
  const y = groundY(x, z) - 0.3;
  b.mat(MAT.STONE); b.cylinder(x, y, z, 0.16, 0.5, C(PALETTE.stoneDark), 7, 0.12);
  b.mat(MAT.METAL);
  b.cylinder(x, y + 0.4, z, 0.075, 2.9, C('#4a4038'), 6);
  b.beam([x, y + 3.25, z], [x + 0.55, y + 3.45, z], 0.05, C('#4a4038'));
  b.mat(MAT.GLASS); b.box(x + 0.62, y + 3.1, z, 0.2, 0.27, 0.2, C('#ffd98f'), 0, 1.85);
  b.mat(MAT.METAL);
  for (const [fx, fz] of [[-0.23,-0.23],[0.23,-0.23],[-0.23,0.23],[0.23,0.23]])
    b.box(x + 0.62 + fx, y + 3.1, z + fz, 0.035, 0.34, 0.035, C('#3d342c'));
  b.box(x + 0.62, y + 3.42, z, 0.3, 0.05, 0.3, C('#3d342c'));
  b.box(x + 0.62, y + 2.78, z, 0.28, 0.05, 0.28, C('#3d342c'));
  b.cone(x + 0.62, y + 3.45, z, 0.44, 0.36, C('#4a4038'), 4);
  b.mat(0);
  buildGroundPatch(b, x + 0.62, z, 1.15, shadeColor('#6d7a45', 1.02), 0.9);
}

function buildVillage(b) {
  const v = landmark('village');
  const spots = [[-12,-8,0.4],[-4,-13,-0.2],[6,-11,0.15],[13,-4,-0.5],[11,7,2.8],
                 [2,13,3.0],[-9,10,2.6],[-15,2,1.2],[16,12,3.4]];
  const walls = [PALETTE.plaster, PALETTE.plaster2, '#f0e2c2'];
  const roofs = [PALETTE.roofRed, PALETTE.roofSlate, PALETTE.roofThatch];
  spots.forEach(([dx, dz, yaw], i) =>
    buildHouse(b, v.x + dx, v.z + dz, yaw, 5 + (i % 3), 4.4 + (i % 2), 3 + (i % 3) * 0.5,
               walls[i % 3], roofs[i % 3], i));
  // stepping-stone paths from the green to each door
  for (const [dx, dz] of spots) {
    for (let t = 0.18; t < 0.92; t += 0.16) {
      const x = v.x + dx * t + Math.sin(t * 9 + dx) * 0.5, z = v.z + dz * t;
      buildGroundPatch(b, x, z, 0.62, shadeColor('#a99a80', 0.98), 0.78);
    }
  }
  // cottage gardens: fenced plots with crop rows and a scarecrow-free calm
  for (const [gx, gz, gy] of [[-19, -13, 0.3], [19, 3, -0.4], [-3, 20, 0.1]]) {
    const x = v.x + gx, z = v.z + gz;
    buildFence(b, x - 4, z - 3, x + 4, z - 3);
    buildFence(b, x - 4, z + 3, x + 4, z + 3);
    buildFence(b, x - 4, z - 3, x - 4, z + 3);
    buildFence(b, x + 4, z - 3, x + 4, z + 0.6);
    for (let r = -2; r <= 2; r++) for (let i = -3; i <= 3; i++) {
      const cx = x + i * 1.05, cz = z + r * 1.15;
      b.mat(MAT.FOLIAGE);
      b.cone(cx, groundY(cx, cz) + 0.15, cz, 0.34, 0.62,
             C(r % 2 ? '#6b9a4c' : '#7fae56'), 6);
      b.mat(0);
      if ((i + r) % 3 === 0) b.blob(cx, groundY(cx, cz) + 0.72, cz, 0.13, C('#d98a3d'), 0.85, 0, 1, i);
    }
  }
  // well with crank, bucket and roof; maypole with ribbons on the green
  const wy = groundY(v.x, v.z);
  buildGroundPatch(b, v.x, v.z, 2.6, shadeColor('#9c8a68', 0.96), 0.9);
  b.mat(MAT.STONE);
  b.cylinder(v.x, wy - 0.4, v.z, 1.2, 1.35, C(PALETTE.stone), 10, 1.1);
  b.cylinder(v.x, wy + 0.8, v.z, 1.02, 0.18, C(PALETTE.stoneDark), 10, 1.02);
  b.mat(MAT.WATER); b.cylinder(v.x, wy + 0.62, v.z, 0.92, 0.12, C('#5d8b96'), 10, 0.92);
  b.mat(MAT.WOOD);
  for (const sx of [-1.25, 1.25]) b.box(v.x + sx, wy + 1.45, v.z, 0.13, 1.45, 0.13, C(PALETTE.timber));
  b.beam([v.x - 1.25, wy + 2.45, v.z], [v.x + 1.25, wy + 2.45, v.z], 0.11, C(PALETTE.woodDark));
  b.mat(MAT.METAL); b.beam([v.x, wy + 2.45, v.z], [v.x, wy + 1.55, v.z], 0.035, C('#4a4038'));
  b.mat(MAT.WOOD); b.cylinder(v.x, wy + 1.15, v.z, 0.3, 0.42, C(PALETTE.wood), 8, 0.24);
  b.mat(MAT.TILE); b.roof(v.x, wy + 2.85, v.z, 1.85, 0.85, 1.6, C(PALETTE.roofRed));
  b.mat(0);
  addCollider(v.x, v.z, 1.5);
  b.mat(MAT.WOOD); b.cylinder(v.x + 7, wy, v.z + 4, 0.15, 7.6, C(PALETTE.wood), 7, 0.1); b.mat(MAT.CLOTH);
  b.blob(v.x + 7, wy + 7.85, v.z + 4, 0.34, C('#c96f4a'), 0.85, 0, 1, 3);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    b.tri([v.x + 7, wy + 7.55, v.z + 4],
          [v.x + 7 + Math.cos(a) * 2.6, wy + 5.3, v.z + 4 + Math.sin(a) * 2.6],
          [v.x + 7 + Math.cos(a + 0.42) * 2.6, wy + 5.3, v.z + 4 + Math.sin(a + 0.42) * 2.6],
          C(i % 2 ? '#c96f4a' : '#e3c878'));
  }
  b.mat(0);
  // market stall: striped awning, crates of produce, sacks
  const mx = v.x - 7, mz = v.z + 6, my = groundY(mx, mz);
  for (const [dx, dz] of [[-2, -1.2], [2, -1.2], [-2, 1.2], [2, 1.2]]) {
    const py = groundY(mx + dx, mz + dz);
    b.mat(MAT.WOOD);
    b.box(mx + dx, (py + my + 2.5) / 2 - 0.2, mz + dz, 0.1, (my + 2.5 - py) / 2 + 0.2, 0.1, C(PALETTE.timber));
  }
  b.box(mx, my + 1.05, mz, 2.2, 0.14, 1.4, C(PALETTE.wood));
  b.mat(MAT.CLOTH);
  for (let i = 0; i < 6; i++)
    b.box(mx - 2.3 + i * 0.92, my + 2.85 - Math.abs(i - 2.5) * 0.07, mz, 0.48, 0.07, 1.85,
          C(i % 2 ? '#e9dcbc' : '#b5763a'), 0);
  b.mat(0);
  for (let i = 0; i < 5; i++) {
    const px = mx - 1.6 + i * 0.8;
    b.blob(px, my + 1.32, mz + (i % 2 ? 0.5 : -0.45), 0.34,
           C(['#c25a3e', '#d9a441', '#7fae56', '#b57fa8', '#e3c878'][i]), 0.75, 0, 1, i);
  }
  buildCrate(b, mx + 2.9, my, mz + 0.8, 0.4);
  buildBarrel(b, mx - 2.9, my, mz - 0.6);
  addCollider(mx, mz, 2.4);
  // laundry line between two poles
  const lx1 = v.x + 13, lz1 = v.z + 16, lx2 = v.x + 19, lz2 = v.z + 11;
  b.mat(MAT.WOOD);
  for (const [lx, lz] of [[lx1, lz1], [lx2, lz2]])
    b.cylinder(lx, groundY(lx, lz), lz, 0.08, 3.4, C(PALETTE.timber), 6);
  b.mat(0);
  const ly1 = groundY(lx1, lz1) + 3.35, ly2 = groundY(lx2, lz2) + 3.35;
  b.beam([lx1, ly1, lz1], [lx2, ly2, lz2], 0.025, C('#8a7f72'));
  for (let i = 1; i <= 4; i++) {
    const t = i / 5, x = lx1 + (lx2 - lx1) * t, z = lz1 + (lz2 - lz1) * t;
    const y = ly1 + (ly2 - ly1) * t - Math.sin(t * Math.PI) * 0.25;
    b.mat(MAT.CLOTH);
    b.box(x, y - 0.55, z, 0.55, 0.55, 0.05,
          C(['#e9dcbc', '#a8b8c4', '#d9a08a', '#b5c49a'][i - 1]), Math.atan2(lx2 - lx1, lz2 - lz1));
  }
  b.mat(0);
  buildLampPost(b, v.x - 6, v.z - 5); buildLampPost(b, v.x + 8, v.z - 7); buildLampPost(b, v.x + 1, v.z + 9);
  buildTree(b, v.x - 18, v.z + 9, 1.25, false);
  buildTree(b, v.x + 18, v.z - 12, 1.1, false);
  /* Outer ring of cottages so Emberwick reads as a town, not a hamlet. */
  const outer = [[-21,-4,1.35],[-17,-15,0.55],[-6,-20,-0.15],[7,-19,0.3],[18,-13,-0.65],
                 [21,3,-1.2],[16,17,2.95],[5,21,3.05],[-8,19,2.75],[-20,13,2.2]];
  outer.forEach(([dx, dz, yaw], i) =>
    buildHouse(b, v.x + dx, v.z + dz, yaw, 4.6 + (i % 3) * 0.7, 4.1 + (i % 2) * 0.6,
               2.8 + (i % 3) * 0.45, walls[(i + 1) % 3], roofs[(i + 2) % 3], i + 3));
  /* Bell tower on the green: stone shaft, arched belfry, spire, clock face. */
  const tx = v.x + 10.5, tz = v.z - 3.5, ty = groundedY(tx, tz, 2.2, 2.2) - 0.5;
  buildGroundSkirt(b, tx, tz, 2.15, 2.15, 0.2, ty + 0.7, C(PALETTE.stone));
  b.mat(MAT.STONE);
  b.box(tx, ty + 4.6, tz, 1.95, 4.6, 1.95, C(PALETTE.stone), 0.2);
  b.box(tx, ty + 9.35, tz, 2.25, 0.28, 2.25, C(PALETTE.stoneDark), 0.2);
  b.mat(MAT.WOOD);
  for (const [dx, dz] of [[-1.55,-1.55],[1.55,-1.55],[-1.55,1.55],[1.55,1.55]]) {
    const px = tx + dx * Math.cos(0.2) + dz * Math.sin(0.2);
    const pz = tz - dx * Math.sin(0.2) + dz * Math.cos(0.2);
    b.box(px, ty + 10.7, pz, 0.34, 1.15, 0.34, C(PALETTE.timber), 0.2);
  }
  b.mat(MAT.METAL);
  b.blob(tx, ty + 11.1, tz, 0.72, C('#c9a54e'), 0.95, 0.25, 1, 2);          // the bell
  b.mat(MAT.TILE); b.cone(tx, ty + 11.85, tz, 3.1, 3.4, C('#5d6e72'), 4);
  b.mat(MAT.WOOD); b.cylinder(tx, ty + 15.2, tz, 0.07, 1.3, C(PALETTE.timber), 6);
  b.mat(MAT.METAL); b.blob(tx, ty + 15.95, tz, 0.2, C('#c9a54e'), 0.9, 0.3, 1, 1);
  b.mat(0);
  const clockP = [tx + 2.0 * Math.sin(0.2 + Math.PI / 2) * 0 + 0.42, ty + 7.6, tz + 2.02];
  b.mat(MAT.PLASTER); b.cylinder(clockP[0], clockP[1] - 0.05, clockP[2], 0.95, 0.14, C(PALETTE.cream), 14, 0.95); b.mat(MAT.METAL);
  b.beam([clockP[0], clockP[1] + 0.12, clockP[2] + 0.1], [clockP[0], clockP[1] + 0.72, clockP[2] + 0.1], 0.05, C('#4a3421'));
  b.beam([clockP[0], clockP[1] + 0.12, clockP[2] + 0.1], [clockP[0] + 0.55, clockP[1] - 0.18, clockP[2] + 0.1], 0.05, C('#4a3421'));
  b.mat(MAT.WOOD); b.box(tx + 0.42, ty + 1.55, tz + 2.0, 0.62, 1.5, 0.16, C(PALETTE.timber), 0.2);
  b.mat(MAT.GLASS);
  for (const wy of [3.6, 5.6]) b.box(tx + 0.42, ty + wy, tz + 1.98, 0.42, 0.62, 0.14, C('#ffd98a'), 0.2, 1);
  b.mat(0);
  addCollider(tx, tz, 2.9);
  /* Bunting strings across the green + a second market stall. */
  const buntCols = ['#c96f4a', '#e3c878', '#7d9a58', '#b5763a', '#a8b8c4'];
  const bunt = (x1, z1, x2, z2) => {
    const y1 = groundY(x1, z1) + 5.2, y2 = groundY(x2, z2) + 5.2;
    b.mat(MAT.WOOD);
    b.cylinder(x1, groundY(x1, z1), z1, 0.09, 5.2, C(PALETTE.timber), 6);
    b.cylinder(x2, groundY(x2, z2), z2, 0.09, 5.2, C(PALETTE.timber), 6);
    b.mat(0);
    const n = 11;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const px = (t) => x1 + (x2 - x1) * t, pz = (t) => z1 + (z2 - z1) * t;
      const py = (t) => y1 + (y2 - y1) * t - Math.sin(t * Math.PI) * 0.85;
      b.beam([px(t0), py(t0), pz(t0)], [px(t1), py(t1), pz(t1)], 0.03, C('#8a7f72'));
      const tm = (t0 + t1) / 2;
      b.mat(MAT.CLOTH);
      b.tri([px(t0) + (px(tm) - px(t0)) * 0.25, py(tm) + 0.05, pz(t0) + (pz(tm) - pz(t0)) * 0.25],
            [px(t1) - (px(t1) - px(tm)) * 0.25, py(tm) + 0.05, pz(t1) - (pz(t1) - pz(tm)) * 0.25],
            [px(tm), py(tm) - 0.62, pz(tm)], C(buntCols[i % 5]));
    }
  };
  bunt(v.x - 9, v.z + 1, v.x + 8, v.z - 6);
  bunt(v.x - 2, v.z + 11, v.x + 12, v.z + 2);
  const sx2 = v.x + 4.5, sz2 = v.z + 8.5, sy2 = groundY(sx2, sz2);
  for (const [dx, dz] of [[-1.8,-1.1],[1.8,-1.1],[-1.8,1.1],[1.8,1.1]]) {
    const py = groundY(sx2 + dx, sz2 + dz);
    b.mat(MAT.WOOD);
    b.box(sx2 + dx, (py + sy2 + 2.4) / 2 - 0.2, sz2 + dz, 0.1, (sy2 + 2.4 - py) / 2 + 0.2, 0.1, C(PALETTE.timber));
  }
  b.box(sx2, sy2 + 1.0, sz2, 2.0, 0.14, 1.3, C(PALETTE.wood), 0.3);
  b.mat(MAT.CLOTH);
  for (let i = 0; i < 6; i++)
    b.box(sx2 - 2.05 + i * 0.82, sy2 + 2.72 - Math.abs(i - 2.5) * 0.07, sz2, 0.43, 0.07, 1.7,
          C(i % 2 ? '#e9dcbc' : '#7d9a58'), 0.3);
  b.mat(0);
  for (let i = 0; i < 5; i++)
    b.blob(sx2 - 1.4 + i * 0.7, sy2 + 1.28, sz2 + (i % 2 ? 0.45 : -0.4), 0.3,
           C(['#d9a441', '#c25a3e', '#e3c878', '#b57fa8', '#7fae56'][i]), 0.75, 0, 1, i + 4);
  addCollider(sx2, sz2, 2.2);
  /* Flower beds ringing the well and along the green. */
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2;
    const fx = v.x + Math.cos(a) * 3.6, fz = v.z + Math.sin(a) * 3.6;
    const fy = groundY(fx, fz);
    b.mat(MAT.FOLIAGE);
    b.blob(fx, fy + 0.32, fz, 0.42, C('#5d7f42'), 0.7, 0, 1, i);
    b.blob(fx, fy + 0.58, fz, 0.17, C(buntCols[i % 5]), 0.85, 0, 1, i + 7);
    b.mat(0);
  }
}
function buildMill(b) {
  const m = landmark('mill'), y = groundedY(m.x, m.z, 3.4, 3.4) - 0.55;
  buildGroundPatch(b, m.x, m.z, 5.2, shadeColor('#9c8a68', 0.95), 0.9);
  b.mat(MAT.STONE); b.cylinder(m.x, y, m.z, 3.3, 1.4, C(PALETTE.stone), 12, 3.15);            // stone base
  b.mat(MAT.PLASTER); b.cylinder(m.x, y + 1.4, m.z, 3.1, 6.1, C(PALETTE.plaster2), 12, 2.45);   // tapered tower
  b.mat(MAT.WOOD);
  for (const bandY of [3.2, 5.6])                                          // timber bands
    b.cylinder(m.x, y + bandY, m.z, 3.02 - bandY * 0.09, 0.28, C(PALETTE.timber), 12, 2.98 - bandY * 0.09);
  b.mat(MAT.TILE); b.cone(m.x, y + 7.5, m.z, 3.45, 2.9, C(PALETTE.roofSlate), 12);
  b.mat(0); b.blob(m.x, y + 10.55, m.z, 0.34, C('#c96f4a'), 0.9, 0, 1, 1);
  b.mat(MAT.WOOD); b.box(m.x, y + 1.45, m.z + 3.15, 0.62, 1.25, 0.16, C(PALETTE.timber));    // door
  b.mat(MAT.STONE); b.box(m.x, y + 0.35, m.z + 3.7, 0.95, 0.16, 0.55, C(PALETTE.stone));
  b.mat(0);
  for (const [wx, wy, wz, wyaw] of [[2.35, 4.9, 1.95, 0.7], [-2.5, 6.3, 1.35, -0.9], [0.4, 6.8, 2.62, 0.1]]) {
    b.mat(MAT.WOOD); b.box(m.x + wx, y + wy, m.z + wz, 0.5, 0.6, 0.12, C(PALETTE.cream), wyaw);
    b.mat(MAT.GLASS); b.box(m.x + wx * 1.03, y + wy, m.z + wz * 1.03, 0.4, 0.5, 0.1, C('#ffd98a'), wyaw, 1);
    b.mat(0);
  }
  // flour sacks, barrels, a hand cart of grain
  b.mat(MAT.CLOTH);
  for (let i = 0; i < 3; i++)
    b.blob(m.x - 3.9 + i * 0.85, y + 0.75, m.z + 2.6 - (i % 2) * 0.5, 0.52, C('#e3d3ae'), 1.05, 0, 1, i); b.mat(0);
  buildBarrel(b, m.x + 3.8, y + 0.2, m.z + 3.1);
  buildCrate(b, m.x - 4.3, y + 0.2, m.z - 0.5, 0.3);
  // sluice channel guiding water to the wheel
  b.mat(MAT.WOOD);
  b.box(m.x + 5.6, WATER_Y + 0.5, m.z + 1.5, 2.6, 0.18, 0.85, C(PALETTE.woodDark));
  for (const sz of [-0.85, 0.85])
    b.box(m.x + 5.6, WATER_Y + 0.85, m.z + 1.5 + sz, 2.6, 0.4, 0.12, C(PALETTE.wood));
  b.mat(0);
  addCollider(m.x, m.z, 3.7);
}
function buildLighthouse(b) {
  const l = landmark('lighthouse'), y = groundedY(l.x, l.z, 3.2, 3.2) - 0.55;
  for (let i = 0; i < 7; i++) {                                             // rock base
    const a = i / 7 * Math.PI * 2;
    b.mat(MAT.ROCK);
    b.blob(l.x + Math.cos(a) * 3.1, y + 0.5, l.z + Math.sin(a) * 3.1, 1.25,
           shadeColor(PALETTE.stone, 0.9 + (i % 3) * 0.08), 0.72, 0, 1, i);
  }
  b.mat(MAT.STONE); b.cylinder(l.x, y + 0.4, l.z, 3.0, 1.1, C(PALETTE.stoneDark), 12, 2.75);  // plinth
  b.mat(MAT.PLASTER);
  for (let i = 0; i < 4; i++)
    b.cylinder(l.x, y + 1.5 + i * 3.3, l.z, 2.55 - i * 0.32, 3.3,
               C(i % 2 ? PALETTE.cream : '#b3543e'), 14, 2.55 - (i + 1) * 0.32);
  b.mat(0);
  for (let i = 0; i < 3; i++) {                                             // stair windows
    const a = 0.8 + i * 1.9, r = 2.32 - i * 0.3;
    const wx = l.x + Math.cos(a) * r, wz = l.z + Math.sin(a) * r;
    b.mat(MAT.GLASS); b.box(wx, y + 3.6 + i * 3.3, wz, 0.34, 0.5, 0.34, C('#ffd98a'), -a, 1); b.mat(0);
  }
  b.mat(MAT.WOOD); b.box(l.x, y + 2.2, l.z + 2.62, 0.55, 1.15, 0.16, C(PALETTE.timber));     // door
  b.mat(MAT.STONE); b.box(l.x, y + 1.15, l.z + 3.15, 0.9, 0.18, 0.6, C(PALETTE.stone));
  const galY = y + 14.7;
  b.mat(MAT.METAL); b.cylinder(l.x, galY, l.z, 1.95, 0.42, C('#4a4038'), 14, 1.95);           // gallery deck
  for (let i = 0; i < 12; i++) {                                            // gallery railing
    const a = i / 12 * Math.PI * 2;
    b.box(l.x + Math.cos(a) * 1.82, galY + 0.75, l.z + Math.sin(a) * 1.82, 0.05, 0.42, 0.05, C('#4a4038'));
    const a2 = (i + 1) / 12 * Math.PI * 2;
    b.beam([l.x + Math.cos(a) * 1.82, galY + 1.18, l.z + Math.sin(a) * 1.82],
           [l.x + Math.cos(a2) * 1.82, galY + 1.18, l.z + Math.sin(a2) * 1.82], 0.04, C('#4a4038'));
  }
  b.mat(MAT.GLASS); b.cylinder(l.x, galY + 0.42, l.z, 1.18, 1.75, C('#ffe2a0'), 10, 1.18, 1.6); // lamp room
  b.mat(MAT.METAL);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    b.box(l.x + Math.cos(a) * 1.2, galY + 1.3, l.z + Math.sin(a) * 1.2, 0.07, 0.9, 0.07, C('#4a4038'));
  }
  b.cone(l.x, galY + 2.17, l.z, 1.75, 1.65, C('#4a4038'), 12);
  b.mat(0); b.blob(l.x, galY + 3.95, l.z, 0.26, C('#b3543e'), 0.9, 0, 1, 2);
  buildHouse(b, l.x - 7, l.z + 4.5, 0.5, 4.6, 4, 2.8, PALETTE.cream, PALETTE.roofSlate, 2);
  buildFence(b, l.x - 11, l.z + 9, l.x - 2, l.z + 9);
  buildBarrel(b, l.x + 3.6, y + 0.5, l.z + 2.8);
  addCollider(l.x, l.z, 3.1);
  return { x: l.x, y: galY + 1.3, z: l.z };
}
function buildTower(b) {
  const t = landmark('tower'), y = groundedY(t.x, t.z, 3.8, 3.8) - 0.55;
  buildGroundPatch(b, t.x, t.z, 5.4, shadeColor('#8a9a5e', 0.94), 0.9);
  b.mat(MAT.STONE);
  b.cylinder(t.x, y, t.z, 3.7, 1.6, C(PALETTE.stoneDark), 12, 3.45);
  b.cylinder(t.x, y + 1.6, t.z, 3.4, 9.4, C(PALETTE.stone), 12, 2.9);
  for (const bandY of [4.4, 7.8])
    b.cylinder(t.x, y + bandY, t.z, 3.32 - bandY * 0.055, 0.34, C(PALETTE.stoneDark), 12, 3.28 - bandY * 0.055);
  b.cylinder(t.x, y + 11, t.z, 3.75, 1.1, C(PALETTE.stoneDark), 12, 3.75);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    b.box(t.x + Math.cos(a) * 3.5, y + 12.55, t.z + Math.sin(a) * 3.5, 0.5, 0.6, 0.5, C(PALETTE.stone), a);
  }
  // wooden hoarding platform + banner + flag
  b.mat(MAT.WOOD);
  b.box(t.x, y + 8.6, t.z + 3.6, 1.7, 0.14, 0.9, C(PALETTE.wood));
  for (const sx of [-1.4, 1.4])
    b.beam([t.x + sx, y + 7.2, t.z + 3.0], [t.x + sx, y + 8.55, t.z + 4.0], 0.09, C(PALETTE.timber));
  b.mat(MAT.CLOTH);
  b.box(t.x - 1.5, y + 9.4, t.z + 3.28, 0.65, 1.5, 0.07, C('#8c3b2e'));
  b.box(t.x - 1.5, y + 9.85, t.z + 3.34, 0.4, 0.4, 0.05, C('#e3c878'), 0.78);
  b.mat(MAT.WOOD); b.cylinder(t.x, y + 12, t.z, 0.09, 4.8, C(PALETTE.timber), 6);
  b.mat(MAT.CLOTH);
  b.tri([t.x, y + 16.7, t.z], [t.x + 2.7, y + 16.05, t.z + 0.35], [t.x, y + 15.45, t.z], C('#b3543e'));
  b.tri([t.x, y + 16.7, t.z], [t.x, y + 15.45, t.z], [t.x + 2.7, y + 16.05, t.z - 0.35], shadeColor('#b3543e', 0.9));
  b.mat(MAT.WOOD); b.box(t.x, y + 1.6, t.z + 3.42, 0.62, 1.3, 0.18, C(PALETTE.timber));
  for (const [wx, wy, wz, wa] of [[0, 6.5, 3.18, 0], [2.6, 9.3, 1.8, 0.95], [-2.75, 5.2, 1.6, -1.05]]) {
    b.mat(MAT.STONE); b.box(t.x + wx, y + wy, t.z + wz, 0.5, 0.8, 0.14, C(PALETTE.stoneDark), wa);
    b.mat(MAT.GLASS); b.box(t.x + wx * 1.02, y + wy, t.z + wz * 1.02, 0.36, 0.62, 0.12, C('#ffd98a'), wa, 1);
  }
  b.mat(0);
  buildCrate(b, t.x + 4.6, y + 0.3, t.z + 2.2, 0.5);
  buildBarrel(b, t.x - 4.4, y + 0.3, t.z + 2.8);
  addCollider(t.x, t.z, 4.0);
}
function buildShrineAndStones(b) {
  const s = landmark('shrine'), y = groundY(s.x, s.z);
  buildGroundPatch(b, s.x, s.z, 6.4, shadeColor('#7d9159', 0.95), 0.9);
  b.mat(MAT.STONE);
  for (let i = 0; i < 3; i++)  // stone steps up to the shrine
    b.box(s.x, y + 0.12 + i * 0.16, s.z + 5.4 - i * 0.85, 2.1 - i * 0.35, 0.14, 0.5, C(PALETTE.stone));
  for (const [dx, dz] of [[-3,-3],[3,-3],[-3,3],[3,3]]) {
    const py = groundY(s.x + dx, s.z + dz);
    b.cylinder(s.x + dx, py, s.z + dz, 0.55, 0.5, C(PALETTE.stoneDark), 8, 0.48);
    b.cylinder(s.x + dx, py + 0.5, s.z + dz, 0.4, 3.2, C(PALETTE.stone), 8, 0.36);
    b.mat(MAT.FOLIAGE); b.blob(s.x + dx + 0.3, py + 2.9, s.z + dz, 0.5, C('#6b8a52'), 0.55, 0, 1, dx);  // moss cap
    b.mat(MAT.STONE);
    addCollider(s.x + dx, s.z + dz, 0.75);
  }
  b.mat(MAT.THATCH); b.roof(s.x, y + 3.85, s.z, 4.8, 1.8, 4.8, C(PALETTE.roofThatch));
  b.mat(MAT.FOLIAGE);
  b.blob(s.x - 2.2, y + 4.6, s.z + 1.4, 1.15, C('#7d9a58'), 0.45, 0, 1, 5);          // moss on roof
  b.blob(s.x + 2.6, y + 4.35, s.z - 1.8, 0.9, C('#6b8a52'), 0.45, 0, 1, 8);
  b.mat(MAT.STONE);
  b.box(s.x, y + 0.75, s.z, 1.6, 0.75, 0.95, C(PALETTE.stoneDark));                  // altar
  b.box(s.x, y + 1.55, s.z, 1.85, 0.16, 1.15, C(PALETTE.stone));
  b.mat(MAT.GLASS); b.box(s.x, y + 1.95, s.z, 0.34, 0.38, 0.34, C('#ffca7a'), 0.6, 1.5);               // offering lamp
  b.mat(0);
  for (const sx of [-1.15, 1.15]) {                                                  // stone lanterns
    const lx = s.x + sx * 2.6, lz = s.z + 4.6, ly = groundY(lx, lz);
    b.mat(MAT.STONE);
    b.cylinder(lx, ly, lz, 0.34, 0.4, C(PALETTE.stoneDark), 7, 0.3);
    b.cylinder(lx, ly + 0.4, lz, 0.16, 0.95, C(PALETTE.stone), 7);
    b.mat(MAT.GLASS); b.box(lx, ly + 1.6, lz, 0.42, 0.34, 0.42, C('#ffca7a'), 0.4, 1.35);
    b.mat(MAT.STONE); b.cone(lx, ly + 1.82, lz, 0.62, 0.45, C(PALETTE.stoneDark), 4);
    b.mat(0);
  }
  const st = landmark('stones');
  buildGroundPatch(b, st.x, st.z, 9.5, shadeColor('#7d9159', 0.93), 0.92);
  const stoneTops = [];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2, x = st.x + Math.cos(a) * 7, z = st.z + Math.sin(a) * 7;
    const gy = groundY(x, z), hh = 2.1 + (i % 3) * 0.55;
    b.mat(MAT.ROCK);
    b.box(x, gy + hh - 0.45, z, 0.95, hh, 0.62, shadeColor(PALETTE.stone, 0.92 + (i % 3) * 0.07), a + 0.4);
    b.mat(MAT.FOLIAGE); b.blob(x + 0.4, gy + hh * 2 - 0.6, z, 0.55, C('#7d9a58'), 0.4, 0, 1, i);        // mossy top
    b.mat(0);
    stoneTops.push([x, gy + hh * 2 - 0.45, z]);
    addCollider(x, z, 1.25);
  }
  b.mat(MAT.ROCK);
  for (const [i, j] of [[0, 1], [3, 4]])  // lintels resting across pairs
    b.beam(stoneTops[i], stoneTops[j], 0.42, shadeColor(PALETTE.stone, 1.02));
  b.mat(MAT.STONE); b.box(st.x, groundY(st.x, st.z) + 0.5, st.z, 1.9, 0.5, 1.15, C(PALETTE.stoneDark), 0.3);
  b.mat(MAT.METAL); b.blob(st.x, groundY(st.x, st.z) + 1.15, st.z, 0.4, C('#e8a33d'), 0.8, 0.5, 1, 2);
  b.mat(0);
}
function buildFarm(b) {
  const f = landmark('farm');
  buildHouse(b, f.x - 4, f.z - 3, 0.25, 6, 4.6, 3.2, PALETTE.plaster, PALETTE.roofRed, 1);
  const y = groundedY(f.x + 7, f.z + 3, 3.9, 3.0, -0.3) - 0.1;      // barn
  buildGroundSkirt(b, f.x + 7, f.z + 3, 3.85, 2.95, -0.3, y + 0.62, C(PALETTE.stone));
  b.mat(MAT.WOOD); b.box(f.x + 7, y + 2.35, f.z + 3, 3.6, 2.1, 2.7, C('#9c5540'), -0.3);
  for (let i = -3; i <= 3; i++) {                                   // barn plank seams
    const a = -0.3, lx = i * 1.0;
    b.box(f.x + 7 + lx * Math.cos(a) + 2.73 * Math.sin(a), y + 2.35,
          f.z + 3 - lx * Math.sin(a) + 2.73 * Math.cos(a), 0.05, 2.0, 0.05, C('#7e4433'), a);
  }
  b.mat(MAT.THATCH); b.roof(f.x + 7, y + 4.45, f.z + 3, 4.15, 2.3, 3.25, C(PALETTE.roofThatch), -0.3);
  b.mat(MAT.WOOD);
  const bd = [f.x + 7 + 2.78 * Math.sin(-0.3), f.z + 3 + 2.78 * Math.cos(-0.3)];
  b.box(bd[0], y + 1.95, bd[1], 1.25, 1.65, 0.14, C(PALETTE.woodDark), -0.3);   // big barn door
  b.beam([bd[0] - 1.1, y + 0.6, bd[1] + 0.12], [bd[0] + 1.1, y + 3.3, bd[1] - 0.12], 0.09, C(PALETTE.timber));
  b.beam([bd[0] - 1.1, y + 3.3, bd[1] + 0.12], [bd[0] + 1.1, y + 0.6, bd[1] - 0.12], 0.09, C(PALETTE.timber));
  addCollider(f.x + 7, f.z + 3, 4.2);
  const sy = groundedY(f.x + 13, f.z - 2, 1.8, 1.8) - 0.5;          // silo with bands + ladder
  b.mat(MAT.METAL); b.cylinder(f.x + 13, sy, f.z - 2, 1.7, 7.5, C('#c8bfae'), 12, 1.7);
  for (const by of [1.8, 3.6, 5.4]) b.cylinder(f.x + 13, sy + by, f.z - 2, 1.76, 0.16, C('#8a7f72'), 12, 1.76);
  b.mat(MAT.TILE); b.cone(f.x + 13, sy + 7.5, f.z - 2, 1.98, 1.75, C(PALETTE.roofSlate), 12);
  b.mat(MAT.WOOD);
  for (let i = 0; i < 6; i++)
    b.box(f.x + 13, sy + 0.8 + i * 1.1, f.z - 2 + 1.78, 0.42, 0.06, 0.06, C(PALETTE.timber));
  b.mat(0);
  addCollider(f.x + 13, f.z - 2, 2.1);
  // paddock fence, hay bales, trough, scarecrow
  buildFence(b, f.x - 15, f.z + 9, f.x + 9, f.z + 9);
  buildFence(b, f.x - 15, f.z + 20, f.x + 9, f.z + 20);
  buildFence(b, f.x - 15, f.z + 9, f.x - 15, f.z + 20);
  buildFence(b, f.x + 9, f.z + 9, f.x + 9, f.z + 15);
  for (let i = 0; i < 9; i++) {
    const x = f.x - 13 + rng() * 20, z = f.z + 11 + rng() * 8, gy = groundY(x, z);
    b.mat(MAT.THATCH);
    b.cylinder(x, gy - 0.06, z, 0.78, 1.05, C('#d3af62'), 10, 0.78);
    b.cylinder(x, gy + 0.42, z, 0.8, 0.1, C('#b8944e'), 10, 0.8);
    b.mat(0);
  }
  b.mat(MAT.WOOD); b.box(f.x - 8, groundY(f.x - 8, f.z + 13) + 0.45, f.z + 13, 1.5, 0.4, 0.55, C(PALETTE.woodDark));
  b.mat(MAT.WATER); b.box(f.x - 8, groundY(f.x - 8, f.z + 13) + 0.82, f.z + 13, 1.35, 0.08, 0.42, C('#5d8b96'));
  b.mat(0);
  const scx = f.x + 2, scz = f.z + 16, scy = groundY(scx, scz);
  b.mat(MAT.WOOD);
  b.cylinder(scx, scy, scz, 0.08, 2.6, C(PALETTE.timber), 6);
  b.beam([scx - 1.05, scy + 2.0, scz], [scx + 1.05, scy + 2.15, scz], 0.07, C(PALETTE.timber));
  b.mat(MAT.CLOTH); b.cone(scx, scy + 1.05, scz, 0.62, 1.25, C('#8a9a5e'), 7);
  b.mat(0); b.blob(scx, scy + 2.62, scz, 0.3, C('#e0b48f'), 0.9, 0, 1, 1);
  b.mat(MAT.THATCH);
  b.cylinder(scx, scy + 2.82, scz, 0.52, 0.08, C('#d3af62'), 9);
  b.cone(scx, scy + 2.88, scz, 0.34, 0.4, C('#d3af62'), 8);
  b.mat(0);
}

function buildDockAndBridge(b) {
  const d = landmark('dock');
  for (let i = 0; i < 8; i++) {                                     // pier: planks, posts, rope rail
    const x = d.x + 4 + i * 1.9, z = d.z + 3 + i * 0.35;
    b.mat(MAT.WOOD); b.box(x, WATER_Y + 0.58, z, 0.98, 0.15, 1.75, C(i % 2 ? PALETTE.wood : '#a97e50'), -0.18);
    if (i % 2 === 0) for (const sz of [-1.5, 1.5]) {
      b.mat(MAT.WOOD);
      b.cylinder(x, WATER_Y - 0.9, z + sz, 0.15, 2.1, C(PALETTE.woodDark), 7);
      b.blob(x, WATER_Y + 1.28, z + sz, 0.17, C(PALETTE.timber), 0.8, 0, 1, i);
      b.mat(0);
    }
  }
  b.beam([d.x + 4, WATER_Y + 1.5, d.z + 1.6], [d.x + 17.5, WATER_Y + 1.5, d.z + 4.1], 0.04, C('#a98f68'));
  buildHouse(b, d.x - 4, d.z - 5, 0.9, 4.8, 4, 2.9, PALETTE.plaster2, PALETTE.roofThatch, 0);
  buildLampPost(b, d.x + 2, d.z + 6);
  buildCrate(b, d.x + 1, groundY(d.x + 1, d.z + 1), d.z + 1, 0.3);
  buildCrate(b, d.x + 1.1, groundY(d.x + 1, d.z + 1) + 0.95, d.z + 0.9, 0.75, 0.8);
  buildBarrel(b, d.x - 0.6, groundY(d.x - 0.6, d.z + 2.4), d.z + 2.4);
  buildBarrel(b, d.x + 2.6, groundY(d.x + 2.6, d.z - 1.5), d.z - 1.5);
  // stacked lobster pots + coiled rope
  b.mat(MAT.THATCH);
  for (let i = 0; i < 3; i++)
    b.cylinder(d.x - 2.5, groundY(d.x - 2.5, d.z + 4) + i * 0.55, d.z + 4, 0.85 - i * 0.1, 0.5,
               C('#8a7a56'), 8, 0.62 - i * 0.08);
  b.cylinder(d.x + 5.5, WATER_Y + 0.72, d.z + 4.6, 0.55, 0.16, C('#a98f68'), 10, 0.55);
  b.mat(0);
  // arched plank bridge where the village road crosses the river
  const bz = 10, bx = riverCenterX(bz);
  // Asymmetric arch: the west bank (ground ~3.4) sits higher than the
  // east (~3.0), so the deck tilts gently down eastward and both ends
  // land level with their banks instead of burying into the slopes.
  const deckY = (i) => WATER_Y + 3.65 - Math.pow(Math.abs(i) / 7, 2) * 1.15 - i * 0.05;
  // Stone abutments sit BELOW the deck ends (deck top at the ends is
  // level with each bank) so nothing pokes through the
  // walking surface, with a
  // stepped second course and plank approach ramps down to each bank.
  for (const sx of [-1, 1]) {
    b.mat(MAT.STONE);
    const abutTop = sx < 0 ? 3.18 : 2.42;                            // just under each deck end
    b.box(bx + sx * 13.6, abutTop - 1.6, bz, 2.3, 1.6, 2.75, C(PALETTE.stone), sx * 0.04);
    b.box(bx + sx * 15.6, abutTop - 1.85, bz, 1.7, 1.35, 2.5, shadeColor(PALETTE.stone, 0.92), -sx * 0.05);
    b.mat(0);
    const endY = deckY(7 * sx) + 0.17;                               // deck-end top
    const bankX = bx + sx * 19.5;
    const bankY = Math.max(groundY(bankX, bz - 2), groundY(bankX, bz + 2), groundY(bankX, bz)) + 0.06;
    const rampTopY = Math.max(endY, bankY);
    b.mat(MAT.WOOD);
    for (let i = 0; i < 5; i++) {                                    // stepped plank ramp
      const t0 = i / 5, t1 = (i + 1) / 5;
      const x0 = bx + sx * (12.6 + 6.9 * t0), x1 = bx + sx * (12.6 + 6.9 * t1);
      const y0 = endY + (rampTopY - endY) * t0, y1 = endY + (rampTopY - endY) * t1;
      b.quad([x0, y0, bz - 2.6], [x0, y0, bz + 2.6], [x1, y1, bz + 2.6], [x1, y1, bz - 2.6],
             C(i % 2 ? PALETTE.wood : '#a97e50'));
      for (const sz of [-2.6, 2.6])                                  // ramp side skirts to ground
        b.quad([x0, y0, bz + sz], [x1, y1, bz + sz],
               [x1, groundY(x1, bz + sz) - 0.3, bz + sz], [x0, groundY(x0, bz + sz) - 0.3, bz + sz],
               shadeColor(PALETTE.woodDark, 0.9));
    }
    b.mat(0);
  }
  let prevRail = null;
  for (let i = -7; i <= 7; i++) {
    const x = bx + i * 1.8, y = deckY(i);
    b.mat(MAT.WOOD); b.box(x, y, bz, 0.94, 0.17, 2.6, C(i % 2 ? PALETTE.wood : '#a97e50'));
    for (const sz of [-2.52, 2.52])                                  // edge curb the wheels clear
      b.box(x, y + 0.24, bz + sz, 0.94, 0.09, 0.14, C(PALETTE.woodDark));
    if (prevRail) for (const sz of [-2.15, 2.15])                     // stringers under the deck
      b.beam([prevRail[0], prevRail[1] - 0.34, bz + sz], [x, y - 0.34, bz + sz], 0.16, C(PALETTE.timber));
    for (const sz of [-2.52, 2.52]) {
      b.box(x, y + 0.75, bz + sz, 0.11, 0.55, 0.11, C(PALETTE.timber));
      b.blob(x, y + 1.38, bz + sz, 0.13, C(PALETTE.woodDark), 0.85, 0, 1, i);
    }
    if (prevRail) for (const sz of [-2.52, 2.52]) {
      b.beam([prevRail[0], prevRail[1] + 1.22, bz + sz], [x, y + 1.22, bz + sz], 0.075, C(PALETTE.woodDark));
      b.beam([prevRail[0], prevRail[1] + 0.66, bz + sz], [x, y + 0.66, bz + sz], 0.055, C(PALETTE.wood));
    }
    prevRail = [x, y];
  }
  for (const sx of [-8.5, 0, 8.5]) {                                 // trestle piers + braces
    const topY = deckY(Math.round(sx / 1.8)) - 0.42;                 // meets the stringers
    b.mat(MAT.WOOD);
    b.beam([bx + sx, topY, bz - 2.5], [bx + sx, topY, bz + 2.5], 0.17, C(PALETTE.timber)); // crossbeam
    for (const sz of [-2.15, 2.15]) {
      b.cylinder(bx + sx, WATER_Y - 1.7, bz + sz, 0.25, topY - WATER_Y + 1.7, C(PALETTE.woodDark), 7);
      b.beam([bx + sx, WATER_Y - 0.5, bz + sz],
             [bx + sx + (sx < 0 ? 2.4 : sx > 0 ? -2.4 : 2.4), deckY(Math.round((sx + (sx < 0 ? 2.4 : -2.4)) / 1.8)) - 0.45, bz + sz],
             0.09, C(PALETTE.timber));
    }
  }
  b.mat(0);
  buildLampPost(b, bx - 14.5, bz - 4.5); buildLampPost(b, bx + 14.5, bz + 4.5);
  return { x: bx, z: bz };
}
/* A canvas tent that cannot clip the slope: it stands on an earth
   platform skirted down to the lowest footprint point, its floor at the
   highest, with low side walls, a pitched fly, end poles planted in the
   actual terrain and guy ropes to pegs. */
function buildTent(b, x, z, yaw, col) {
  const hx = 2.35, hz = 2.0;
  const baseY = groundedY(x, z, hx + 0.25, hz + 0.25, yaw) + 0.04;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const L = (lx, ly, lz) => [x + lx * c + lz * s, baseY + ly, z - lx * s + lz * c];
  const boxAt = (lx, ly, lz, bx, by, bz, color) => {
    const q = L(lx, ly, lz); b.box(q[0], q[1], q[2], bx, by, bz, color, yaw);
  };
  buildGroundSkirt(b, x, z, hx + 0.28, hz + 0.28, yaw, baseY + 0.02, shadeColor('#8a7a56', 0.95));
  b.mat(MAT.CANVAS);
  boxAt(0, 0.07, 0, hx + 0.1, 0.07, hz + 0.1, shadeColor(col, 0.72));            // groundsheet
  for (const sz of [-1, 1])                                                      // low side walls
    boxAt(0, 0.38, sz * (hz - 0.06), hx - 0.05, 0.32, 0.07, shadeColor(col, 0.88));
  boxAt(-hx + 0.06, 0.95, 0, 0.07, 0.9, hz - 0.35, shadeColor(col, 0.8));        // back wall
  // pitched fly in sewn canvas panels: alternating panel tones, a darker
  // shadow slope, end gables — no single flat slab of colour
  const flyHx = hx + 0.18, flyHz = hz + 0.18, eaveY = 0.62, ridgeY = 2.34, panels = 4;
  for (let i = 0; i < panels; i++) {
    const lx0 = -flyHx + 2 * flyHx * i / panels, lx1 = -flyHx + 2 * flyHx * (i + 1) / panels;
    b.quad(L(lx0, eaveY, -flyHz), L(lx1, eaveY, -flyHz), L(lx1, ridgeY, 0), L(lx0, ridgeY, 0),
           shadeColor(col, i % 2 ? 0.88 : 0.97));
    b.quad(L(lx1, eaveY, flyHz), L(lx0, eaveY, flyHz), L(lx0, ridgeY, 0), L(lx1, ridgeY, 0),
           shadeColor(col, i % 2 ? 1.0 : 1.09));
  }
  b.tri(L(-flyHx, eaveY, flyHz), L(-flyHx, eaveY, -flyHz), L(-flyHx, ridgeY, 0), shadeColor(col, 0.78));
  b.tri(L(flyHx, eaveY, -flyHz), L(flyHx, eaveY, flyHz), L(flyHx, ridgeY, 0), shadeColor(col, 0.85));
  b.mat(MAT.CLOTH);                                                              // trim: eaves + ridge cap
  for (const sz of [-1, 1])
    b.beam(L(-flyHx, eaveY + 0.02, sz * flyHz), L(flyHx, eaveY + 0.02, sz * flyHz), 0.055, shadeColor(col, 0.62));
  b.beam(L(-flyHx, ridgeY + 0.03, 0), L(flyHx, ridgeY + 0.03, 0), 0.085, shadeColor(col, 0.7));
  b.mat(MAT.WOOD);
  b.beam(L(-hx - 0.35, 2.38, 0), L(hx + 0.35, 2.38, 0), 0.055, C(PALETTE.timber)); // ridge pole
  for (const sx of [-1, 1]) {                                                    // end poles into terrain
    const q = L(sx * (hx + 0.28), 0, 0);
    const gy = groundY(q[0], q[2]);
    b.beam([q[0], gy - 0.25, q[2]], L(sx * (hx + 0.28), 2.42, 0), 0.06, C(PALETTE.timber));
  }
  b.mat(0);
  // front mouth: dark opening, rolled flap, two door ties
  boxAt(hx - 0.02, 0.82, 0, 0.09, 0.8, 0.66, C('#40382e'));
  b.mat(MAT.CANVAS);
  const flap = L(hx + 0.12, 1.5, -0.78);
  b.tri(L(hx + 0.05, 1.72, -0.68), L(hx + 0.05, 0.25, -1.5), flap, shadeColor(col, 0.94));
  b.tri(L(hx + 0.05, 1.72, 0.68), flap, L(hx + 0.05, 0.25, 1.5), shadeColor(col, 0.9));
  // guy ropes from fly corners to pegs planted in the slope
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const peg = L(sx * (hx + 1.15), 0, sz * (hz + 0.95));
    const gy = groundY(peg[0], peg[2]);
    b.mat(0); b.beam(L(sx * hx, 0.78, sz * hz), [peg[0], gy + 0.22, peg[2]], 0.028, C('#a98f68'));
    b.mat(MAT.WOOD); b.box(peg[0], gy + 0.1, peg[2], 0.07, 0.22, 0.07, C(PALETTE.woodDark), yaw);
  }
  b.mat(0);
  addCollider(x, z, 2.3);
}
/* One flame tongue: a tapered lathe with a colour ramp from base to tip
   and a sideways lean, so fire reads as fire and not a traffic cone. */
function buildFlame(b, x, y, z, r, h, lean, colBase, colTip, glow) {
  const prof = [[1, 0], [0.88, 0.2], [0.66, 0.45], [0.42, 0.7], [0.2, 0.88], [0.03, 1]];
  const segs = 9, base = C(colBase), tip = C(colTip);
  const pt = (ri, si) => {
    const [rr, t] = prof[ri];
    const a = si / segs * Math.PI * 2;
    const wob = 1 + Math.sin(si * 2.7 + ri * 1.9) * 0.13;
    return [x + Math.cos(a) * r * rr * wob + lean * t * t, y + h * t,
            z + Math.sin(a) * r * rr * wob];
  };
  b.mat(0);
  for (let ri = 0; ri < prof.length - 1; ri++) {
    const c0 = mixColor(base, tip, prof[ri][1]), c1 = mixColor(base, tip, prof[ri + 1][1]);
    for (let si = 0; si < segs; si++) {
      const tone = 0.9 + ((si * 31 + ri * 17) % 5) * 0.045;
      b.triC(pt(ri, si), pt(ri, si + 1), pt(ri + 1, si + 1),
             shadeColorArr(c0, tone), shadeColorArr(c0, tone), shadeColorArr(c1, tone), glow);
      b.triC(pt(ri, si), pt(ri + 1, si + 1), pt(ri + 1, si),
             shadeColorArr(c0, tone), shadeColorArr(c1, tone), shadeColorArr(c1, tone), glow);
    }
  }
}
function buildCampAndFalls(b) {
  const c = landmark('camp');
  buildGroundPatch(b, c.x, c.z, 7.6, shadeColor('#8a9a5e', 0.95), 0.9);
  for (const [dx, dz, col, yaw] of [[-3.4, 0, '#d9c49a', 0.6], [3.8, 2, '#cbb27e', -0.8], [0, -5.4, '#b5c49a', 2.4]])
    buildTent(b, c.x + dx, c.z + dz, yaw, col);
  const cy = groundY(c.x + 0.5, c.z + 3.6);
  buildGroundPatch(b, c.x + 0.5, c.z + 3.6, 1.7, shadeColor('#7a6a4e', 0.95), 0.92);
  for (let i = 0; i < 8; i++) {                                     // campfire stone ring + logs
    const a = i / 8 * Math.PI * 2;
    const sx = c.x + 0.5 + Math.cos(a) * 0.95, sz = c.z + 3.6 + Math.sin(a) * 0.95;
    b.mat(MAT.ROCK);
    b.blob(sx, groundY(sx, sz) + 0.16, sz,
           0.3, shadeColor(PALETTE.stone, 0.9 + (i % 3) * 0.08), 0.75, 0, 1, i);
    b.mat(0);
  }
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    b.mat(MAT.BARK);
    b.beam([c.x + 0.5 - Math.cos(a) * 0.55, cy + 0.16, c.z + 3.6 - Math.sin(a) * 0.55],
           [c.x + 0.5 + Math.cos(a) * 0.55, cy + 0.36, c.z + 3.6 + Math.sin(a) * 0.55], 0.11, C(PALETTE.woodDark));
    b.mat(0);
  }
  // layered flames: tapered lathe tongues, deep orange shell to pale core,
  // leaning with the breeze; ember bed and rising sparks
  const fx0 = c.x + 0.5, fz0 = c.z + 3.6;
  b.disc(fx0, cy + 0.14, fz0, 0.62, C('#7a2e12'), 1, 0.92);
  buildFlame(b, fx0, cy + 0.18, fz0, 0.47, 1.3, 0.16, '#c24e14', '#e8821e', 1.05);
  buildFlame(b, fx0 - 0.3, cy + 0.16, fz0 + 0.18, 0.2, 0.72, -0.22, '#c9541e', '#f0a03a', 1.1);
  buildFlame(b, fx0 + 0.32, cy + 0.16, fz0 - 0.14, 0.18, 0.64, 0.3, '#c9541e', '#f0a03a', 1.1);
  buildFlame(b, fx0 + 0.04, cy + 0.2, fz0 + 0.03, 0.32, 1.04, 0.14, '#e8821e', '#f5b83e', 1.3);
  buildFlame(b, fx0 + 0.02, cy + 0.24, fz0, 0.18, 0.74, 0.1, '#f5b83e', '#fbe08a', 1.55);
  for (let i = 0; i < 9; i++) {                                     // glowing embers in the logs
    const a = i * 2.4;
    b.blob(fx0 + Math.sin(a) * 0.38, cy + 0.3 + (i % 3) * 0.05, fz0 + Math.cos(a) * 0.38,
           0.085, C(i % 2 ? '#ff9a3c' : '#e86a1e'), 0.7, 1.6, 1, i);
  }
  for (let i = 0; i < 6; i++)                                       // sparks drifting up
    b.blob(fx0 + 0.14 + Math.sin(i * 3.1) * 0.22, cy + 1.45 + i * 0.24, fz0 + Math.cos(i * 2.3) * 0.2,
           0.045, C('#ffc46a'), 0.9, 1.9, 0.92, i);
  for (const [dx, dz, yaw] of [[-1.8, 4.6, 0.4], [2.8, 4.4, -0.5]]) {  // log benches on stump legs
    const x = c.x + dx, z = c.z + dz;
    const ends = [-1, 1].map((sgn) => {
      const ex = x + sgn * Math.cos(yaw) * 1.2, ez = z - sgn * Math.sin(yaw) * 1.2;
      return [ex, groundY(ex, ez), ez];
    });
    const seatY = Math.max(ends[0][1], ends[1][1]) + 0.48;
    b.mat(MAT.BARK);
    b.beam([ends[0][0], seatY, ends[0][2]], [ends[1][0], seatY, ends[1][2]], 0.3, C(PALETTE.trunk));
    for (const [ex, ey, ez] of ends)
      b.cylinder(ex, ey - 0.2, ez, 0.3, seatY - ey + 0.05, C(PALETTE.woodDark), 8);
    b.mat(0);
  }
  // herb drying rack with hanging bundles
  const rx = c.x - 5.6, rz = c.z + 3.4, ry = groundedY(rx, rz, 1.6, 0.3);
  for (const sx of [-1.5, 1.5]) {
    const py = groundY(rx + sx, rz);
    b.mat(MAT.WOOD);
    b.box(rx + sx, (py + ry + 2.1) / 2 - 0.15, rz, 0.09, (ry + 2.1 - py) / 2 + 0.15, 0.09, C(PALETTE.timber));
  }
  b.beam([rx - 1.7, ry + 2.05, rz], [rx + 1.7, ry + 2.05, rz], 0.06, C(PALETTE.timber));
  for (let i = 0; i < 5; i++) {
    const hx = rx - 1.25 + i * 0.62;
    b.mat(MAT.FOLIAGE); b.cone(hx, ry + 1.15, rz, 0.3, 0.85, C(i % 2 ? '#7d9a58' : '#9db38a'), 6);
    b.mat(0); b.blob(hx, ry + 1.12, rz, 0.17, C('#c9a8c8'), 0.85, 0, 1, i);
  }
  buildCrate(b, c.x + 5.2, groundY(c.x + 5.2, c.z - 2.4) - 0.05, c.z - 2.4, 0.5, 0.85);
  buildBarrel(b, c.x - 5.4, groundY(c.x - 5.4, c.z - 2.8) - 0.05, c.z - 2.8);
  const f = landmark('falls');
  for (let i = 0; i < 6; i++) {                                     // stratified cliff rocks
    const x = f.x - 4 - i * 2.3, z = f.z + (i % 2) * 3.4 - 1.7;
    b.mat(MAT.ROCK);
    b.blob(x, groundY(f.x, f.z) + 3.2 + i * 2.3, z, 3.1 - i * 0.18,
           shadeColor(PALETTE.stone, 0.88 + (i % 3) * 0.09), 1.12, 0, 1, i * 2);
    b.mat(MAT.FOLIAGE); b.blob(x + 1.4, groundY(f.x, f.z) + 5.4 + i * 2.3, z - 1.2, 1.15, C('#7d9a58'), 0.5, 0, 1, i);
    b.mat(0);
  }
  b.mat(MAT.ROCK);
  for (let i = 0; i < 5; i++)                                       // boulders in the plunge pool
    b.blob(f.x + 2.5 + rng() * 5, WATER_Y + 0.35, f.z - 4 + rng() * 8, 0.8 + rng() * 0.7,
           shadeColor(PALETTE.stone, 0.92), 0.7, 0, 1, i * 3);
    b.mat(0);
}
function scatterNature(b) {
  let placed = 0, guard = 0;
  while (placed < 440 && guard++ < 12000) {
    const x = (rng() * 2 - 1) * (WORLD.x - 8), z = (rng() * 2 - 1) * (WORLD.z - 8);
    const h = terrainHeight(x, z);
    if (h < WATER_Y + 0.5 || h > 11.5) continue;
    if (distToRoad(x, z) < 10 || distToRiver(x, z) < 9) continue;
    if (LANDMARKS.some((l) => Math.hypot(x - l.x, z - l.z) < (l.id === 'village' ? 31 : 21))) continue;
    if (Math.hypot(x - riverCenterX(10), z - 10) < 37) continue;   // keep the bridge vista clear
    const forestBias = Math.sin(x * 0.03 + 2) + Math.cos(z * 0.035);
    if (forestBias < -0.55 && rng() > 0.25) continue;
    buildTree(b, x, z, 0.8 + rng() * 0.7, h > 8 || rng() > 0.62);
    placed++;
  }
  for (let i = 0; i < 230; i++) {                                   // rocks + bushes
    const x = (rng() * 2 - 1) * (WORLD.x - 6), z = (rng() * 2 - 1) * (WORLD.z - 6);
    const h = terrainHeight(x, z);
    if (h < WATER_Y + 0.3 || h > 12 || distToRoad(x, z) < 4) continue;
    if (rng() > 0.48) {
      b.mat(MAT.ROCK);
      b.blob(x, h + 0.32, z, 0.65 + rng() * 0.95, shadeColor(PALETTE.stone, 0.9 + rng() * 0.16), 0.72, 0, 1, i);
      b.mat(0);
    } else {
      b.mat(MAT.FOLIAGE);
      b.blob(x, h + 0.55, z, 0.85 + rng() * 0.4, C(rng() > 0.5 ? PALETTE.leaf2 : '#7d9a58'), 0.78, 0, 1, i);
      b.mat(0);
      if (rng() > 0.6) b.blob(x + 0.5, h + 0.95, z + 0.2, 0.16, C('#c96f6a'), 0.85, 0, 1, i + 9);
    }
  }
  /* Ground detail: grass tufts and wildflowers, denser near roads and
     landmarks where the camera actually looks. */
  let tufts = 0; guard = 0;
  while (tufts < 6800 && guard++ < 46000) {
    const near = LANDMARKS[(rng() * LANDMARKS.length) | 0];
    const x = rng() > 0.45 ? near.x + (rng() * 2 - 1) * 34 : (rng() * 2 - 1) * (WORLD.x - 10);
    const z = rng() > 0.45 ? near.z + (rng() * 2 - 1) * 30 : (rng() * 2 - 1) * (WORLD.z - 10);
    const h = terrainHeight(x, z);
    if (h < WATER_Y + 0.45 || h > 13 || distToRoad(x, z) < 2.6 || distToRiver(x, z) < 8.4) continue;
    const s = 0.32 + rng() * 0.3;
    const gcols = ['#6d8f4e', '#7d9a58', '#5f8145', '#87a05e', '#74955a'];
    b.mat(MAT.FOLIAGE);
    for (let bl = 0; bl < 7; bl++)
      b.blade(x + (rng() - 0.5) * 0.55, h + 0.02, z + (rng() - 0.5) * 0.55,
              s * (0.7 + rng() * 0.55), 0.1 + rng() * 0.22, rng() * Math.PI * 2,
              C(gcols[(rng() * gcols.length) | 0]));
    if (rng() > 0.82)  // clover / moss patch at the tuft base
      b.disc(x, h + 0.045, z, 0.55 + rng() * 0.4, C(rng() > 0.5 ? '#5c7a42' : '#6d8f4e'), 0.85, 0.85);
    if (rng() > 0.72) {
      b.blade(x + 0.22, h + 0.02, z + 0.14, s * 1.15, 0.08, rng() * 6.28, C('#87a05e'));
      b.mat(0);
      b.blob(x + 0.24, h + s * 1.2, z + 0.16, 0.1,
             C(['#e9dcbc', '#e3b34e', '#c98aa8', '#d98a6a'][(rng() * 4) | 0]), 0.8, 0, 1, tufts);
    }
    tufts++;
  }
  // reeds along the river banks and shoreline
  for (let z = -WORLD.z + 4; z < WORLD.z - 4; z += 2.6) {
    for (const side of [-1, 1]) {
      if (rng() > 0.62) continue;
      const x = riverCenterX(z) + side * (8.1 + rng() * 1.4);
      if (x > 112) continue;
      const h = terrainHeight(x, z);
      if (h > WATER_Y + 1.1) continue;
      b.mat(MAT.FOLIAGE);
      for (let i = 0; i < 3; i++)
        b.blade(x + (rng() - 0.5) * 0.8, Math.max(h, WATER_Y - 0.2), z + (rng() - 0.5) * 0.8,
               1.15 + rng() * 0.6, 0.14, rng() * 6.28, C(i ? '#7d9a58' : '#a79a63'));
      b.mat(0);
    }
  }
  for (const [a, bb] of ROADS) {                                    // signposts
    const A = landmark(a), B = landmark(bb);
    const x = A.x + (B.x - A.x) * 0.16, z = A.z + (B.z - A.z) * 0.16;
    if (distToRiver(x, z) < 10) continue;
    const y = groundY(x, z);
    b.mat(MAT.WOOD);
    b.cylinder(x, y, z, 0.1, 2.4, C(PALETTE.timber), 6, 0.08);
    b.blob(x, y + 2.55, z, 0.17, C(PALETTE.woodDark), 0.85, 0, 1, 1);
    b.box(x, y + 2.05, z, 0.95, 0.24, 0.08, C(PALETTE.wood), Math.atan2(B.x - A.x, B.z - A.z));
    b.box(x, y + 1.62, z, 0.8, 0.22, 0.08, C('#a97e50'), Math.atan2(A.x - B.x, A.z - B.z));
    b.mat(0);
  }
  // pine forest climbing the rim slopes — breaks the green wall into
  // wooded shoulders wherever the camera looks across the valley
  let rimTrees = 0; guard = 0;
  while (rimTrees < 320 && guard++ < 14000) {
    const x = (rng() * 2 - 1) * (WORLD.x - 6), z = (rng() * 2 - 1) * (WORLD.z - 6);
    const h = terrainHeight(x, z);
    if (h < 7.2 || h > 15.5 || x > 100) continue;
    if (distToRoad(x, z) < 6 || distToRiver(x, z) < 9) continue;
    if (LANDMARKS.some((l) => Math.hypot(x - l.x, z - l.z) < 17)) continue;
    if (Math.abs(terrainHeight(x + 2.2, z) - h) > 2.4 ||
        Math.abs(terrainHeight(x, z + 2.2) - h) > 2.4) continue;
    buildTree(b, x, z, 0.8 + rng() * 0.6, true);
    rimTrees++;
  }
}

/* Sky dome: inward sphere, gradient + sun halo painted in the shader. */
function buildSkyDome() {
  const b = new MeshBuilder();
  const R = 720, rings = 10, segs = 24;
  const pt = (ri, si) => {
    const phi = (ri / rings) * Math.PI * 0.62;         // below horizon a little
    const th = (si / segs) * Math.PI * 2;
    return [Math.sin(phi) * Math.cos(th) * R, Math.cos(phi) * R - 30,
            Math.sin(phi) * Math.sin(th) * R];
  };
  for (let ri = 0; ri < rings; ri++) for (let si = 0; si < segs; si++)
    b.quad(pt(ri, si), pt(ri + 1, si), pt(ri + 1, si + 1), pt(ri, si + 1), [1, 1, 1]);
  return b;
}
/* Distant snow peaks beyond the rim — layered blue-grey silhouettes. */
function buildDistantPeaks(b) {
  const peaks = [
    [-330, -210, 150, 128], [-250, -300, 175, 150], [-90, -340, 150, 118],
    [90, -330, 165, 132], [250, -280, 145, 108], [-360, -40, 140, 118],
    [-340, 150, 155, 105], [-180, 300, 160, 112], [30, 340, 150, 100],
    [220, 290, 140, 92], [340, 120, 130, 84], [360, -130, 135, 96],
  ];
  peaks.forEach(([x0, z0, r0, h0], i) => { let r = r0;
    const x = x0 * 1.6, z = z0 * 1.6, h = h0 * 0.8; r = r * 0.8;
    const rock = shadeColor('#38536a', 0.94 + (i % 3) * 0.07);
    b.mat(MAT.ROCK);
    b.cone(x, -14, z, r, h, rock, 7);
    b.cone(x + r * 0.34, -14, z + r * 0.2, r * 0.55, h * 0.62, shadeColor('#55748c', 0.96), 6);
    b.mat(MAT.SNOW);
    b.cone(x, -14 + h * 0.79, z, r * 0.23, h * 0.21, C('#f4f1e8'), 7);   // snow cap
    b.cone(x + r * 0.34, -14 + h * 0.52, z + r * 0.2, r * 0.1, h * 0.1, C('#e6eae4'), 6);
    b.mat(0);
  });
}
/* Hedgerows around the patchwork fields. */
function buildHedgerows(b) {
  for (const f of FIELDS) {
    const n = Math.floor((f.rx + f.rz) * 1.15);
    for (let i = 0; i < n; i++) {
      if (rng() > 0.82) continue;
      const a = i / n * Math.PI * 2;
      const x = f.x + Math.cos(a) * f.rx, z = f.z + Math.sin(a) * f.rz;
      const h = terrainHeight(x, z);
      if (h < WATER_Y + 0.5 || h > 9 || distToRoad(x, z) < 3.4 || distToRiver(x, z) < 10) continue;
      b.mat(MAT.FOLIAGE); b.blob(x, h + 0.42, z, 0.78 + rng() * 0.36, C(rng() > 0.5 ? '#4e7038' : '#5d7f42'), 0.72, 0, 1, i); b.mat(0);
    }
  }
}
function buildStaticValley() {
  const b = buildTerrainMesh();
  buildDistantPeaks(b); buildHedgerows(b);
  buildVillage(b); buildMill(b); buildTower(b); buildShrineAndStones(b);
  buildFarm(b); buildCampAndFalls(b); scatterNature(b);
  const bridge = buildDockAndBridge(b);
  const lamp = buildLighthouse(b);
  return { builder: b, bridge, lamp };
}

/* ---------- dynamic low-poly figures ---------- */
/* A villager with natural proportions (~5.3 heads tall): tapered round
   limbs with joints, waist/shoulders, a face with nose/eyes/ears, layered
   hair, a crowned hat, coat or dress, satchel and scarf. */
function buildPersonFigure(b, x, y, z, yaw, coat, hat, walkPhase, moving, opts = {}) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const L = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  const E = (lx, ly, lz, rx, ry, rz, color, pitch = 0, seed = 0) => {
    const p = L(lx, ly, lz); b.ellipsoid(p[0], p[1], p[2], rx, ry, rz, color, yaw, pitch, seed);
  };
  const skin = C(opts.skin || '#e0b48f');
  const trousers = C(opts.trousers || '#5a4a3a');
  const hairC = C(opts.hair || '#5d4230');
  b.mat(0);
  b.disc(x, y + 0.06, z, 0.72, C('#33402a'), 0.34, 0.88);                    // blob shadow
  const bob = moving ? Math.abs(Math.sin(walkPhase)) * 0.07 : Math.sin(walkPhase * 0.4) * 0.012;
  const hipY = 1.04 + bob;
  for (const side of [-1, 1]) {                                              // legs + boots
    const ph = walkPhase + (side > 0 ? Math.PI : 0);
    const stride = moving ? Math.sin(ph) * 0.4 : (side > 0 ? 0.05 : -0.03);
    const lift = moving ? Math.max(0, Math.cos(ph)) * 0.2 : 0;
    const hip = L(side * 0.14, hipY - 0.04, 0);
    // seated on the cart bench: thighs forward, shins down to the footboard
    const knee = opts.seated ? L(side * 0.17, hipY - 0.07, 0.52)
                             : L(side * 0.15, 0.56 + lift * 0.55, stride * 0.5 + 0.04 + lift * 0.35);
    const ankle = opts.seated ? L(side * 0.17, hipY - 0.5, 0.56)
                              : L(side * 0.15, 0.15 + lift, stride);
    b.mat(MAT.CLOTH);
    b.limb(hip, knee, 0.135, 0.1, trousers);                                 // thigh
    b.limb(knee, ankle, 0.095, 0.07, trousers);                              // shin
    const toe = opts.seated ? L(side * 0.17, hipY - 0.54, 0.82)
                            : L(side * 0.15, 0.08 + lift, stride + 0.22);
    b.mat(MAT.LEATHER);
    b.limb(ankle, toe, 0.085, 0.07, C('#4a3421'));                           // boot foot
    E(side * 0.15, (opts.seated ? hipY - 0.42 : 0.2 + lift), opts.seated ? 0.55 : stride - 0.01,
      0.085, 0.13, 0.09, C('#4a3421'));                                      // boot shaft
    b.mat(0);
  }
  // pelvis, waist, chest, shoulders — a torso with a waistline
  b.mat(MAT.CLOTH);
  E(0, hipY + 0.02, 0, 0.27, 0.2, 0.2, shadeColor(coat, 0.96));
  E(0, hipY + 0.26, 0, 0.235, 0.23, 0.185, C(coat));
  E(0, hipY + 0.56, 0, 0.31, 0.3, 0.215, shadeColor(coat, 1.04));
  E(0, hipY + 0.79, 0, 0.38, 0.15, 0.2, shadeColor(coat, 1.0));
  E(0, hipY + 0.54, 0.2, 0.14, 0.22, 0.09, C('#e9dfca'));                    // shirt front
  if (opts.dress) {                                                          // skirt with drape
    b.lathe(x, y + hipY, z, [[0.47, -0.8], [0.42, -0.52], [0.33, -0.18], [0.26, 0.14]],
            shadeColor(coat, 0.94), yaw, 0.8, 14);
    b.lathe(x, y + hipY, z, [[0.475, -0.8], [0.465, -0.7]], shadeColor(coat, 0.78), yaw, 0.8, 14);
  } else {                                                                   // coat flare to mid-thigh
    b.lathe(x, y + hipY, z, [[0.36, -0.38], [0.33, -0.2], [0.29, -0.02], [0.27, 0.16]],
            shadeColor(coat, 0.94), yaw, 0.8, 14);
  }
  b.mat(MAT.LEATHER);
  b.lathe(x, y + hipY, z, [[0.265, 0.1], [0.27, 0.21]], C('#4a3421'), yaw, 0.78, 14, false); // belt
  const buckle = L(0, hipY + 0.155, 0.22);
  b.mat(MAT.METAL); b.box(buckle[0], buckle[1], buckle[2], 0.055, 0.045, 0.025, C('#d9a441'), yaw);
  if (opts.apron) { b.mat(MAT.CLOTH); E(0, hipY + 0.18, 0.19, 0.2, 0.36, 0.07, C('#f0e6cf')); }
  for (let i = 0; i < 3; i++) {                                              // coat buttons
    const btn = L(-0.15, hipY + 0.68 - i * 0.22, 0.2);
    b.mat(MAT.METAL); b.blob(btn[0], btn[1], btn[2], 0.032, C('#d9a441'), 0.8, 0, 1, i);
  }
  // scarf ring + tail, neck
  b.mat(MAT.CLOTH);
  b.lathe(x, y + hipY, z, [[0.21, 0.8], [0.19, 0.9], [0.16, 0.94]], C(opts.scarf || '#c96f4a'), yaw, 0.85, 12, false);
  const scarfTail = L(0.1, hipY + 0.66, 0.24);
  b.box(scarfTail[0], scarfTail[1], scarfTail[2], 0.055, 0.15, 0.025, shadeColor(opts.scarf || '#c96f4a', 0.92), yaw);
  b.mat(0);
  b.limb(L(0, hipY + 0.84, 0), L(0, hipY + 1.04, 0.01), 0.095, 0.085, skin); // neck
  // satchel: smaller, hugs the back; strap over the shoulder
  b.mat(MAT.LEATHER);
  E(0, hipY + 0.46, -0.3, 0.21, 0.27, 0.13, C('#8a6844'));
  E(0, hipY + 0.66, -0.31, 0.22, 0.11, 0.14, C(PALETTE.woodDark));           // flap
  b.beam(L(-0.24, hipY + 0.84, 0.14), L(0.2, hipY + 0.2, 0.22), 0.035, C('#6d4c2e'));
  b.mat(0);
  for (const side of [-1, 1]) {                                              // arms: shoulder-elbow-wrist-hand
    const ph = walkPhase + (side > 0 ? 0 : Math.PI);
    const swing = moving ? Math.sin(ph) * 0.34 : Math.sin(walkPhase * 0.4 + side) * 0.03;
    const shoulder = L(side * 0.35, hipY + 0.76, 0);
    const elbow = opts.seated ? L(side * 0.44, hipY + 0.4, 0.3)
                              : L(side * 0.45, hipY + 0.4, swing * 0.5 + 0.05);
    const wrist = opts.seated ? L(side * 0.3, hipY + 0.37, 0.72)
                              : L(side * 0.43, hipY + 0.08, swing + 0.09);
    b.mat(MAT.CLOTH);
    E(side * 0.36, hipY + 0.78, 0, 0.13, 0.125, 0.13, shadeColor(coat, 0.98)); // shoulder cap
    b.limb(shoulder, elbow, 0.105, 0.085, shadeColor(coat, 0.96));           // upper arm
    b.limb(elbow, wrist, 0.08, 0.062, shadeColor(coat, 1.02));               // forearm
    const cuff = L(side * (opts.seated ? 0.32 : 0.435), hipY + (opts.seated ? 0.38 : 0.13),
                   opts.seated ? 0.66 : swing + 0.08);
    b.limb(cuff, wrist, 0.078, 0.07, shadeColor(coat, 0.8));                 // cuff
    b.mat(0);
    const hand = opts.seated ? L(side * 0.29, hipY + 0.36, 0.8)
                             : L(side * 0.43, hipY - 0.03, swing + 0.1);
    b.ellipsoid(hand[0], hand[1], hand[2], 0.055, 0.09, 0.04, skin, yaw, opts.seated ? 0.9 : 0.15, side);
  }
  // head: skull, jaw, nose, eyes, ears
  const headY = hipY + 1.24;
  b.mat(0);
  E(0, headY, 0, 0.225, 0.265, 0.23, skin, 0, 2);
  E(0, headY - 0.15, 0.04, 0.155, 0.14, 0.16, skin);                         // jaw / chin
  b.limb(L(0, headY - 0.02, 0.2), L(0, headY - 0.08, 0.3), 0.045, 0.033,
         shadeColor('#e0b48f', 0.94));                                       // nose
  for (const side of [-1, 1]) {
    E(side * 0.085, headY + 0.05, 0.205, 0.03, 0.038, 0.025, C('#33261a'));  // eye
    E(side * 0.22, headY - 0.01, 0, 0.035, 0.06, 0.045, skin);               // ear
    b.beam(L(side * 0.045, headY + 0.13, 0.21), L(side * 0.13, headY + 0.145, 0.19),
           0.016, hairC);                                                    // brow
  }
  // hair: cap swept back so the face stays clear, side locks, back fall
  b.mat(MAT.HAIR);
  E(0, headY + 0.13, -0.09, 0.235, 0.24, 0.23, hairC, 0.1, 4);
  for (const side of [-1, 1])
    b.limb(L(side * 0.2, headY + 0.14, -0.08),
           L(side * 0.225, headY - (opts.dress ? 0.4 : 0.1), -0.1),
           0.065, 0.04, hairC);                                             // side lock
  if (opts.dress) E(0, headY - 0.3, -0.17, 0.19, 0.34, 0.1, hairC, 0.12);    // back fall
  if (opts.bun) E(0, headY + 0.24, -0.22, 0.11, 0.1, 0.1, hairC);
  if (opts.beard) {
    E(0, headY - 0.24, 0.12, 0.165, 0.24, 0.11, hairC, 0.22);                // beard
    E(0, headY - 0.11, 0.2, 0.11, 0.045, 0.05, hairC);                       // moustache
  }
  // hat: curved brim, tapered crown, band — sits on the hair, not a disc
  b.mat(MAT.CLOTH);
  b.lathe(x, y + headY + 0.13, z, [[0.365, 0], [0.35, 0.03], [0.26, 0.07]], C(hat), yaw, 0.92, 14);
  b.lathe(x, y + headY + 0.13, z, [[0.255, 0.05], [0.235, 0.22], [0.195, 0.33]], C(hat), yaw, 0.92, 14);
  b.mat(MAT.LEATHER);
  b.lathe(x, y + headY + 0.13, z, [[0.268, 0.05], [0.26, 0.14]], shadeColor(hat, 0.68), yaw, 0.92, 14, false);
  b.mat(0);
}
/* Horse and cart: a horse with an arched neck, wedge head, jointed legs
   (front knees, hind hocks) and harness; slatted cart with bench, cargo,
   lantern and true spoked wheels. */
function buildHorseCart(b, x, y, z, yaw, wheelSpin, moving = false) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  const E = (lx, ly, lz, rx, ry, rz, color, pitch = 0, seed = 0) => {
    const p = P(lx, ly, lz); b.ellipsoid(p[0], p[1], p[2], rx, ry, rz, color, yaw, pitch, seed);
  };
  b.mat(0);
  b.disc(x, y + 0.07, z + 0.6, 2.9, C('#33402a'), 0.3, 1.25);                // blob shadow
  const coatH = '#7a5638', darkH = '#38271a';
  const trot = moving ? wheelSpin * 2.2 : 0;
  const bobH = moving ? Math.abs(Math.sin(trot)) * 0.06 : 0;
  const headBob = moving ? Math.sin(trot * 2) * 0.04 : 0;
  // body: barrel, chest, rump, withers — one smooth mass
  b.mat(MAT.LEATHER);
  E(0, 1.68 + bobH, 3.12, 0.5, 0.56, 1.02, C(coatH), 0, 3);
  E(0, 1.66 + bobH, 3.92, 0.44, 0.52, 0.5, shadeColor(coatH, 1.04), 0, 5);   // chest
  E(0, 1.72 + bobH, 2.34, 0.47, 0.54, 0.52, shadeColor(coatH, 0.97), 0, 7);  // rump
  E(0, 2.08 + bobH, 4.02, 0.33, 0.34, 0.44, shadeColor(coatH, 1.02), -0.4);  // withers
  E(0, 1.42 + bobH, 3.1, 0.46, 0.42, 0.85, shadeColor(coatH, 0.94));         // belly
  // saddle blanket with side flaps + pad
  b.mat(MAT.CLOTH);
  let p = P(0, 2.24 + bobH, 3.25); b.box(p[0], p[1], p[2], 0.52, 0.07, 0.68, C('#8c3b2e'), yaw);
  for (const side of [-1, 1]) {
    p = P(side * 0.5, 2.04 + bobH, 3.25); b.box(p[0], p[1], p[2], 0.045, 0.22, 0.6, C('#7e3527'), yaw);
  }
  b.mat(MAT.LEATHER);
  p = P(0, 2.34 + bobH, 3.25); b.box(p[0], p[1], p[2], 0.4, 0.09, 0.48, C(PALETTE.woodDark), yaw);
  // arched neck in three tapered segments, crest mane along the top edge
  b.limb(P(0, 1.9 + bobH, 4.1), P(0, 2.32 + bobH, 4.52), 0.37, 0.31, shadeColor(coatH, 1.03));
  b.limb(P(0, 2.32 + bobH, 4.52), P(0, 2.68 + bobH + headBob, 4.86), 0.31, 0.245, shadeColor(coatH, 1.05));
  b.mat(MAT.HAIR);
  for (let i = 0; i < 6; i++) {                                              // mane along crest
    const t = i / 5;
    E(0.05, 2.28 + t * 0.78 + bobH, 4.02 + t * 0.72, 0.07, 0.3, 0.2, C(darkH), -0.72, i);
  }
  E(0, 3.14 + bobH + headBob, 4.94, 0.13, 0.16, 0.16, C(darkH), -0.4);       // forelock
  // wedge head: skull, jaw, muzzle, nostrils, blaze, ears, eyes
  b.mat(MAT.LEATHER);
  E(0, 2.88 + bobH + headBob, 5.2, 0.23, 0.3, 0.52, shadeColor(coatH, 1.07), 0.55, 2);
  E(0, 2.68 + bobH + headBob, 5.24, 0.19, 0.18, 0.34, shadeColor(coatH, 0.98), 0.4);  // jaw
  E(0, 2.6 + bobH + headBob, 5.64, 0.165, 0.19, 0.3, shadeColor(coatH, 0.9), 0.55);   // muzzle
  b.mat(MAT.CLOTH);
  E(0, 2.88 + bobH + headBob, 5.62, 0.065, 0.2, 0.07, C('#e9dfca'), 0.55);   // blaze
  b.mat(MAT.LEATHER);
  for (const side of [-1, 1]) {
    E(side * 0.09, 2.52 + bobH + headBob, 5.86, 0.045, 0.04, 0.05, C('#2e2018')); // nostril
    b.limb(P(side * 0.13, 3.1 + bobH + headBob, 4.94),
           P(side * 0.17, 3.4 + bobH + headBob, 4.87), 0.07, 0.018,
           shadeColor(coatH, 0.95));                                         // ear
    E(side * 0.205, 3.0 + bobH + headBob, 5.36, 0.04, 0.05, 0.055, C('#241a12')); // eye
    p = P(side * 0.27, 2.96 + bobH + headBob, 5.26);
    b.box(p[0], p[1], p[2], 0.03, 0.11, 0.14, C(PALETTE.woodDark), yaw);     // blinker
  }
  // bridle: noseband + cheek straps
  b.beam(P(-0.19, 2.66 + bobH + headBob, 5.68), P(0.19, 2.66 + bobH + headBob, 5.68), 0.032, C(darkH));
  for (const side of [-1, 1])
    b.beam(P(side * 0.2, 3.08 + bobH + headBob, 5.1), P(side * 0.18, 2.66 + bobH + headBob, 5.66), 0.028, C(darkH));
  // legs with real joints; diagonal trot pairs, quiet standing offsets
  const frontLeg = (lx, phase, rest) => {
    const swing = moving ? Math.sin(trot + phase) * 0.38 : rest;
    const lift = moving ? Math.max(0, Math.cos(trot + phase)) * 0.24 : 0;
    const shoulder = P(lx, 1.58 + bobH, 3.95);
    const knee = P(lx, 0.84 + lift * 0.7, 3.97 + swing * 0.5 + lift * 0.3);
    const fetlock = P(lx, 0.26 + lift, 3.95 + swing);
    b.mat(MAT.LEATHER);
    b.limb(shoulder, knee, 0.175, 0.11, shadeColor(coatH, 0.98));            // forearm
    b.limb(knee, fetlock, 0.095, 0.072, shadeColor(coatH, 0.9));             // cannon
    b.limb(fetlock, P(lx, 0.12 + lift, 4.0 + swing), 0.075, 0.07, shadeColor(coatH, 0.82)); // pastern
    E(lx, 0.09 + lift, 4.04 + swing, 0.095, 0.085, 0.13, C('#3d342a'));      // hoof
  };
  const hindLeg = (lx, phase, rest) => {
    const swing = moving ? Math.sin(trot + phase) * 0.38 : rest;
    const lift = moving ? Math.max(0, Math.cos(trot + phase)) * 0.24 : 0;
    E(lx, 1.38 + bobH, 2.4, 0.2, 0.44, 0.36, shadeColor(coatH, 0.99), -0.35); // thigh
    const stifle = P(lx, 1.04 + bobH, 2.56 + swing * 0.3);
    const hock = P(lx, 0.8 + lift * 0.6, 2.24 + swing * 0.45 - lift * 0.25);
    const fetlock = P(lx, 0.26 + lift, 2.3 + swing);
    b.mat(MAT.LEATHER);
    b.limb(stifle, hock, 0.13, 0.09, shadeColor(coatH, 0.95));               // gaskin
    b.limb(hock, fetlock, 0.085, 0.07, shadeColor(coatH, 0.9));              // cannon
    b.limb(fetlock, P(lx, 0.12 + lift, 2.35 + swing), 0.072, 0.068, shadeColor(coatH, 0.82));
    E(lx, 0.09 + lift, 2.4 + swing, 0.095, 0.085, 0.13, C('#3d342a'));       // hoof
  };
  frontLeg(-0.3, 0, 0.07); frontLeg(0.3, Math.PI, -0.05);
  hindLeg(-0.34, Math.PI, -0.04); hindLeg(0.34, 0, 0.06);
  // tail: dock + two curved, tapering segments, swishing
  const swish = Math.sin(wheelSpin * 1.4) * 0.2;
  b.mat(MAT.HAIR);
  E(0, 2.06 + bobH, 1.8, 0.14, 0.2, 0.18, shadeColor(coatH, 0.95), 0.5);
  b.limb(P(0, 2.0 + bobH, 1.74), P(swish * 0.45, 1.42, 1.54), 0.125, 0.1, C(darkH));
  b.limb(P(swish * 0.45, 1.42, 1.54), P(swish, 0.8, 1.5), 0.1, 0.055, C(darkH));
  // harness: girth strap around the barrel, breast collar, traces, reins
  b.mat(MAT.LEATHER);
  for (let i = 0; i < 12; i++) {
    const a1 = i / 12 * Math.PI * 2, a2 = (i + 1) / 12 * Math.PI * 2;
    b.beam(P(Math.cos(a1) * 0.53, 1.68 + bobH + Math.sin(a1) * 0.59, 3.55),
           P(Math.cos(a2) * 0.53, 1.68 + bobH + Math.sin(a2) * 0.59, 3.55), 0.04, C(darkH));
  }
  b.beam(P(-0.42, 1.78 + bobH, 4.32), P(0.42, 1.78 + bobH, 4.32), 0.07, C(PALETTE.woodDark)); // breast collar
  for (const side of [-1, 1]) {
    b.beam(P(side * 0.42, 1.78 + bobH, 4.3), P(side * 0.3, 2.2 + bobH, 4.05), 0.05, C(darkH));
    b.beam(P(side * 0.5, 1.6, 3.6), P(side * 0.95, 1.25, 1.55), 0.055, C(darkH));   // traces
    b.beam(P(side * 0.19, 2.72 + bobH + headBob, 5.6), P(side * 0.55, 2.15, 1.15), 0.026, C(darkH)); // reins
    p = P(side * 0.62, 1.18, 1.5); b.mat(MAT.WOOD); b.box(p[0], p[1], p[2], 0.07, 0.07, 1.45, C(PALETTE.timber), yaw); // shafts
    b.mat(MAT.LEATHER);
  }
  // cart: plank bed, slatted sides, bench, footboard
  b.mat(MAT.WOOD);
  for (let i = -2; i <= 2; i++) {
    p = P(i * 0.42, 1.18, 0); b.box(p[0], p[1], p[2], 0.2, 0.09, 1.55, C(i % 2 ? PALETTE.wood : '#a97e50'), yaw);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      p = P(side * 1.08, 1.62, -1.3 + i * 0.65);
      b.box(p[0], p[1], p[2], 0.07, 0.48, 0.11, C(PALETTE.woodDark), yaw);
    }
    b.beam(P(side * 1.08, 2.08, -1.5), P(side * 1.08, 2.08, 1.5), 0.07, C(PALETTE.woodDark));
    b.beam(P(side * 1.08, 1.62, -1.5), P(side * 1.08, 1.62, 1.5), 0.055, C(PALETTE.wood));
  }
  p = P(0, 1.68, -1.48); b.box(p[0], p[1], p[2], 1.08, 0.45, 0.09, C(PALETTE.woodDark), yaw); // tailgate
  p = P(0, 1.78, 1.18); b.box(p[0], p[1], p[2], 0.95, 0.12, 0.42, C(PALETTE.wood), yaw);      // bench
  p = P(0, 2.18, 0.86); b.box(p[0], p[1], p[2], 0.95, 0.42, 0.1, C(PALETTE.woodDark), yaw);   // backrest
  p = P(0, 1.28, 1.72); b.box(p[0], p[1], p[2], 0.9, 0.08, 0.34, C(PALETTE.woodDark), yaw);    // footboard
  // cargo: braced crate, grain sacks, banded barrel, rolled rug
  p = P(-0.48, 1.72, -0.75); buildCrate(b, p[0], p[1] - 0.48, p[2], yaw + 0.15, 0.95);
  b.mat(MAT.CLOTH);
  p = P(0.45, 1.68, -0.6); b.blob(p[0], p[1], p[2], 0.52, C('#c9b183'), 1.02, 0, 1, 2);
  p = P(0.5, 1.62, 0.28); b.blob(p[0], p[1], p[2], 0.46, C('#b9a06e'), 1.0, 0, 1, 6);
  p = P(-0.5, 1.66, 0.3); buildBarrel(b, p[0], p[1] - 0.52, p[2]);
  b.mat(MAT.CLOTH);
  b.beam(P(-0.85, 2.2, -1.35), P(-0.85, 2.2, 0.6), 0.17, C('#8c5a48'));       // rolled rug
  b.mat(MAT.WOOD);
  // true spoked wheels in the vertical plane, turning with travel
  for (const side of [-1, 1]) {
    const hub = P(side * 1.24, 0.95, -0.25);
    const rimPts = [];
    for (let i = 0; i < 14; i++) {
      const a = wheelSpin + i / 14 * Math.PI * 2;
      rimPts.push(P(side * 1.24, 0.95 + Math.sin(a) * 0.86, -0.25 + Math.cos(a) * 0.86));
    }
    for (let i = 0; i < 14; i++)
      b.beam(rimPts[i], rimPts[(i + 1) % 14], 0.085, C('#5d4230'));
    b.mat(MAT.METAL);                                                // iron tyre
    for (let i = 0; i < 14; i++) {
      const a1 = wheelSpin + i / 14 * Math.PI * 2, a2 = wheelSpin + (i + 1) / 14 * Math.PI * 2;
      b.beam(P(side * 1.24, 0.95 + Math.sin(a1) * 0.9, -0.25 + Math.cos(a1) * 0.9),
             P(side * 1.24, 0.95 + Math.sin(a2) * 0.9, -0.25 + Math.cos(a2) * 0.9), 0.04, C('#4a4038'));
    }
    b.mat(MAT.WOOD);
    for (let i = 0; i < 7; i++)
      b.beam(hub, rimPts[i * 2], 0.05, C(PALETTE.wood));
    b.blob(hub[0], hub[1], hub[2], 0.19, C(PALETTE.woodDark), 0.9, 0, 1, side);
  }
  b.beam(P(-1.24, 0.95, -0.25), P(1.24, 0.95, -0.25), 0.09, C(PALETTE.timber)); // axle
  // hanging lantern on a bracket
  b.mat(MAT.METAL); b.beam(P(1.05, 2.35, 1.45), P(1.3, 2.5, 1.7), 0.045, C('#4a4038'));
  p = P(1.32, 2.18, 1.72);
  b.mat(MAT.GLASS); b.box(p[0], p[1], p[2], 0.17, 0.24, 0.17, C('#ffca7a'), yaw, 1.9);
  b.mat(MAT.METAL); b.cone(p[0], p[1] + 0.24, p[2], 0.26, 0.2, C('#4a4038'), 4);
  b.mat(0);
}
function buildSailboat(b, x, y, z, yaw, bob) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly + bob, z - lx * s + lz * c];
  b.mat(0);
  b.disc(x, y + 0.06, z, 2.4, C('#2e4a52'), 0.35, 1.5);
  b.mat(MAT.WOOD);
  // tapered hull from cross-sections
  const sections = [[-2.7, 0.62, 0.55], [-1.4, 0.98, 0.28], [0.6, 1.05, 0.22], [2.2, 0.8, 0.42], [3.3, 0.16, 0.95]];
  for (let i = 0; i < sections.length - 1; i++) {
    const [z1, w1, y1] = sections[i], [z2, w2, y2] = sections[i + 1];
    for (const side of [-1, 1])
      b.quad(P(side * w1, y1 + 0.75, z1), P(side * w2, y2 + 0.75, z2),
             P(side * w2 * 0.45, y2, z2), P(side * w1 * 0.45, y1, z1),
             shadeColor('#7c4f34', side > 0 ? 1.0 : 0.88));
    b.quad(P(-w1, y1 + 0.75, z1), P(w1, y1 + 0.75, z1), P(w2, y2 + 0.75, z2), P(-w2, y2 + 0.75, z2),
           C(PALETTE.wood));
  }
  b.beam(P(0, 1.15, -2.7), P(0, 1.75, 3.35), 0.07, C(PALETTE.woodDark));       // gunwale spine hint
  let p = P(0, 1.05, -1.6); b.box(p[0], p[1], p[2], 0.72, 0.1, 0.4, C(PALETTE.wood), yaw); // thwarts
  p = P(0, 1.02, 0.9); b.box(p[0], p[1], p[2], 0.78, 0.1, 0.4, C(PALETTE.wood), yaw);
  p = P(0.4, 1.25, -0.4); buildBarrel(b, p[0], p[1] - 0.5, p[2]);
  p = P(-0.42, 1.2, -0.5); b.mat(MAT.CLOTH); b.blob(p[0], p[1], p[2], 0.42, C('#c9b183'), 0.95, 0, 1, 3);
  b.mat(MAT.WOOD);
  b.beam(P(0, 0.9, 0.2), P(0, 6.1, 0.2), 0.09, C(PALETTE.timber));            // mast
  b.beam(P(0, 1.55, 0.2), P(0, 1.95, -2.5), 0.06, C(PALETTE.timber));         // boom
  const top = P(0, 5.95, 0.2), foot = P(0, 1.75, 0.2), clew = P(0.12, 2.05, -2.45);
  b.mat(MAT.CLOTH);
  b.tri(top, foot, clew, C('#f4ead2'));
  b.tri(top, clew, P(0.06, 3.8, -1.35), shadeColor('#f4ead2', 0.96));         // sail belly
  const jib = P(0, 1.7, 3.1);
  b.tri(top, jib, foot, shadeColor('#f4ead2', 0.92));
  b.tri([top[0], top[1], top[2]], P(0.85, 5.72, 0.2), P(0, 5.5, 0.2), C('#b3543e')); // pennant
  p = P(0, 1.85, -2.85); b.mat(MAT.GLASS); b.box(p[0], p[1], p[2], 0.15, 0.2, 0.15, C('#ffca7a'), yaw, 1.3); // stern lantern
  b.mat(0);
}

// Amber Vale 3D — the valley itself: seeded heightfield terrain, a bending
// river, the sea, roads, and ten named landmarks built from low-poly parts.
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
  const rimX = Math.max(0, Math.abs(x) - 118) / 57;
  const rimZ = Math.max(0, Math.abs(z) - 88) / 42;
  const rim = Math.max(rimX, rimZ);
  h += rim * rim * 46 + rim * 6;
  if (x < -128) h += (-128 - x) * 0.35;                    // falls cliff, west
  const sea = Math.max(0, x - 104) / 40;                   // sea shelf, east
  h = h * (1 - Math.min(1, sea)) + (-2.6) * Math.min(1, sea);
  const rd = distToRiver(x, z);                            // carve the river
  if (x < 118) h -= Math.max(0, 1 - rd / 11) * 4.6;
  for (const lm of LANDMARKS) {                            // level pads at landmarks
    const d = Math.hypot(x - lm.x, z - lm.z);
    if (d < 17) { const t = 1 - d / 17; h = h * (1 - t * 0.82) + padHeight(lm) * t * 0.82; }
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

/* Terrain colours: meadow greens, dry grass, sand, rock, snow on the rim. */
function terrainColor(x, z, h, slope) {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  const jitter = 0.94 + (n - Math.floor(n)) * 0.12;
  let c;
  if (h < WATER_Y + 0.35) c = hexColor('#c9b183');                       // sand
  else if (h > 26) c = hexColor('#e8e4da');                              // snow
  else if (h > 15 || slope > 0.85) c = hexColor('#8a7f72');              // rock
  else if (h > 9) c = mixColor(hexColor('#7d8f57'), hexColor('#8a7f72'), (h - 9) / 7);
  else c = mixColor(hexColor('#59803f'), hexColor('#7c9a52'), (Math.sin(x * 0.08) * Math.cos(z * 0.07) + 1) / 2);
  const road = distToRoad(x, z);
  if (road < 2.7 && h > WATER_Y + 0.3 && h < 12)
    c = mixColor(hexColor('#a9885c'), c, Math.max(0, road - 1.7) / 1.0);
  const field = Math.hypot(x + 34, z - 62);
  if (field < 20 && h > 1.5 && h < 8 && Math.sin(x * 0.55) > 0.2)
    c = mixColor(c, hexColor('#b39454'), 0.32);                          // barley stripes
  return shadeColorArr(c, jitter);
}

function buildTerrainMesh() {
  const b = new MeshBuilder();
  const step = 3.4;
  for (let x = -WORLD.x; x < WORLD.x; x += step) {
    for (let z = -WORLD.z; z < WORLD.z; z += step) {
      const corners = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]];
      const hs = corners.map(([cx, cz]) => terrainHeight(cx, cz));
      const cx = x + step / 2, cz = z + step / 2, ch = terrainHeight(cx, cz);
      const slope = Math.max(...hs) - Math.min(...hs);
      const col = terrainColor(cx, cz, ch, slope / step);
      const p = corners.map(([px, pz], i) => [px, hs[i], pz]);
      // alternate diagonal so the low-poly facets read as hand-placed
      if (((x / step + z / step) | 0) % 2 === 0) { b.tri(p[0], p[2], p[1], col); b.tri(p[0], p[3], p[2], col); }
      else { b.tri(p[0], p[3], p[1], col); b.tri(p[1], p[3], p[2], col); }
    }
  }
  return b;
}

/* ---------- landmark builders (all append to one static builder) ---------- */
const PALETTE = {
  plaster: '#e6d7b8', plaster2: '#dfc9a3', timber: '#6d4c33', roofRed: '#9c4a32',
  roofSlate: '#5d6468', roofThatch: '#b08d4f', stone: '#9a9184', stoneDark: '#7c7466',
  wood: '#8a6844', woodDark: '#65482c', leaf: '#4e7a3d', leaf2: '#5f8a45', pine: '#3d6644',
  trunk: '#5d4230', cream: '#f0e6cf', brick: '#a85f43', amber: '#d98a3d',
};
const colliders = [];   // {x,z,r} circles the player and cart cannot enter
function addCollider(x, z, r) { colliders.push({ x, z, r }); }

function buildHouse(b, x, z, yaw, w, d, wallH, wall, roof) {
  const y = groundY(x, z) - 0.15;
  b.box(x, y + wallH / 2, z, w / 2, wallH / 2, d / 2, hexColor(wall), yaw);
  b.roof(x, y + wallH, z, w / 2 + 0.55, wallH * 0.72, d / 2 + 0.55, hexColor(roof), yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const local = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  // door + glowing windows on the front face
  const door = local(0, 1.05, d / 2 + 0.06);
  b.box(door[0], door[1], door[2], 0.5, 1.05, 0.08, hexColor(PALETTE.timber), yaw);
  for (const wx of [-w / 4 - 0.4, w / 4 + 0.4]) {
    const win = local(wx, wallH * 0.58, d / 2 + 0.06);
    b.box(win[0], win[1], win[2], 0.42, 0.5, 0.07, hexColor('#ffd98a'), yaw, 1);
  }
  const chim = local(w / 4, wallH + wallH * 0.55, 0);
  b.box(chim[0], chim[1], chim[2], 0.35, 0.8, 0.35, hexColor(PALETTE.brick), yaw);
  addCollider(x, z, Math.max(w, d) * 0.62);
}
function buildTree(b, x, z, s, pine) {
  const y = groundY(x, z) - 0.2;
  b.cylinder(x, y, z, 0.22 * s, 1.5 * s, hexColor(PALETTE.trunk), 6);
  if (pine) {
    b.cone(x, y + 1.1 * s, z, 1.5 * s, 2.6 * s, hexColor(PALETTE.pine), 7);
    b.cone(x, y + 2.5 * s, z, 1.05 * s, 2.1 * s, shadeColor(PALETTE.pine, 1.12), 7);
  } else {
    const leaf = rng() > 0.5 ? PALETTE.leaf : PALETTE.leaf2;
    b.cone(x, y + 1.3 * s, z, 1.7 * s, 2.4 * s, hexColor(leaf), 8);
    b.cone(x + 0.7 * s, y + 2.0 * s, z + 0.3 * s, 1.1 * s, 1.8 * s, shadeColor(leaf, 1.14), 7);
  }
  addCollider(x, z, 0.55 * s);
}
function buildLampPost(b, x, z) {
  const y = groundY(x, z);
  b.cylinder(x, y, z, 0.09, 3.1, hexColor('#4a4038'), 6);
  b.box(x, y + 3.3, z, 0.3, 0.38, 0.3, hexColor('#ffca7a'), 0, 1.4);
  b.cone(x, y + 3.68, z, 0.5, 0.4, hexColor('#4a4038'), 4);
}
function buildVillage(b) {
  const v = landmark('village');
  const spots = [[-12,-8,0.4],[-4,-13,-0.2],[6,-11,0.15],[13,-4,-0.5],[11,7,2.8],
                 [2,13,3.0],[-9,10,2.6],[-15,2,1.2],[16,12,3.4]];
  const walls = [PALETTE.plaster, PALETTE.plaster2, '#e9dcc0'];
  const roofs = [PALETTE.roofRed, PALETTE.roofSlate, PALETTE.roofThatch];
  spots.forEach(([dx, dz, yaw], i) =>
    buildHouse(b, v.x + dx, v.z + dz, yaw, 5 + (i % 3), 4.4 + (i % 2), 3 + (i % 3) * 0.5,
               walls[i % 3], roofs[i % 3]));
  // well + maypole on the green
  const wy = groundY(v.x, v.z);
  b.cylinder(v.x, wy, v.z, 1.15, 0.9, hexColor(PALETTE.stone), 9);
  b.cylinder(v.x, wy + 0.55, v.z, 0.95, 0.15, hexColor('#4d7d8a'), 9);
  b.box(v.x - 1.2, wy + 1.3, v.z, 0.12, 1.3, 0.12, hexColor(PALETTE.timber));
  b.box(v.x + 1.2, wy + 1.3, v.z, 0.12, 1.3, 0.12, hexColor(PALETTE.timber));
  b.roof(v.x, wy + 2.6, v.z, 1.7, 0.8, 1.5, hexColor(PALETTE.roofRed));
  addCollider(v.x, v.z, 1.5);
  b.cylinder(v.x + 7, wy, v.z + 4, 0.14, 7.5, hexColor(PALETTE.wood), 7);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    b.tri([v.x + 7, wy + 7.4, v.z + 4],
          [v.x + 7 + Math.cos(a) * 2.4, wy + 5.4, v.z + 4 + Math.sin(a) * 2.4],
          [v.x + 7 + Math.cos(a + 0.5) * 2.4, wy + 5.4, v.z + 4 + Math.sin(a + 0.5) * 2.4],
          hexColor(i % 2 ? '#c96f4a' : '#e3c878'));
  }
  buildLampPost(b, v.x - 6, v.z - 5); buildLampPost(b, v.x + 8, v.z - 7); buildLampPost(b, v.x + 1, v.z + 9);
}
function buildMill(b) {
  const m = landmark('mill'), y = groundY(m.x, m.z) - 0.2;
  b.cylinder(m.x, y, m.z, 3.1, 7.5, hexColor(PALETTE.plaster2), 10, 2.5);
  b.cone(m.x, y + 7.5, m.z, 3.3, 2.8, hexColor(PALETTE.roofSlate), 10);
  b.box(m.x, y + 1.2, m.z + 3.0, 0.6, 1.2, 0.15, hexColor(PALETTE.timber));
  b.box(m.x + 2.2, y + 4.6, m.z + 2.0, 0.45, 0.55, 0.12, hexColor('#ffd98a'), 0.7, 1);
  addCollider(m.x, m.z, 3.6);
}
function buildLighthouse(b) {
  const l = landmark('lighthouse'), y = groundY(l.x, l.z) - 0.3;
  for (let i = 0; i < 4; i++)
    b.cylinder(l.x, y + i * 3.4, l.z, 2.5 - i * 0.32, 3.4,
               hexColor(i % 2 ? PALETTE.cream : '#b3543e'), 11, 2.5 - (i + 1) * 0.32);
  b.cylinder(l.x, y + 13.6, l.z, 1.7, 0.5, hexColor('#4a4038'), 11);
  b.cylinder(l.x, y + 14.1, l.z, 1.15, 1.7, hexColor('#ffe2a0'), 8, 1.15, 1.6);
  b.cone(l.x, y + 15.8, l.z, 1.7, 1.6, hexColor('#4a4038'), 9);
  buildHouse(b, l.x - 6, l.z + 4, 0.5, 4.6, 4, 2.8, PALETTE.cream, PALETTE.roofSlate);
  addCollider(l.x, l.z, 3.0);
  return { x: l.x, y: y + 15.0, z: l.z };
}
function buildTower(b) {
  const t = landmark('tower'), y = groundY(t.x, t.z) - 0.2;
  b.cylinder(t.x, y, t.z, 3.4, 11, hexColor(PALETTE.stone), 10, 2.9);
  b.cylinder(t.x, y + 11, t.z, 3.7, 1.1, hexColor(PALETTE.stoneDark), 10);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    b.box(t.x + Math.cos(a) * 3.45, y + 12.5, t.z + Math.sin(a) * 3.45, 0.45, 0.55, 0.45, hexColor(PALETTE.stone), a);
  }
  b.cylinder(t.x, y + 12, t.z, 0.09, 4.6, hexColor(PALETTE.timber), 6);
  b.tri([t.x, y + 16.5, t.z], [t.x + 2.6, y + 15.9, t.z], [t.x, y + 15.3, t.z], hexColor('#b3543e'));
  b.box(t.x, y + 6.5, t.z + 3.05, 0.5, 0.8, 0.14, hexColor('#ffd98a'), 0, 1);
  addCollider(t.x, t.z, 3.9);
}
function buildShrineAndStones(b) {
  const s = landmark('shrine'), y = groundY(s.x, s.z);
  for (const [dx, dz] of [[-3,-3],[3,-3],[-3,3],[3,3]]) {
    b.cylinder(s.x + dx, groundY(s.x + dx, s.z + dz), s.z + dz, 0.42, 3.6, hexColor(PALETTE.stone), 7);
    addCollider(s.x + dx, s.z + dz, 0.7);
  }
  b.roof(s.x, y + 3.7, s.z, 4.6, 1.7, 4.6, hexColor(PALETTE.roofThatch));
  b.box(s.x, y + 0.7, s.z, 1.5, 0.7, 0.9, hexColor(PALETTE.stoneDark));
  b.box(s.x, y + 1.75, s.z, 0.32, 0.35, 0.32, hexColor('#ffca7a'), 0.6, 1.5);
  const st = landmark('stones');
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2, x = st.x + Math.cos(a) * 7, z = st.z + Math.sin(a) * 7;
    b.box(x, groundY(x, z) + 1.9, z, 0.9, 2.1 + (i % 3) * 0.5, 0.6, hexColor(PALETTE.stone), a + 0.4);
    addCollider(x, z, 1.2);
  }
  b.box(st.x, groundY(st.x, st.z) + 0.5, st.z, 1.8, 0.5, 1.1, hexColor(PALETTE.stoneDark), 0.3);
}
function buildFarm(b) {
  const f = landmark('farm');
  buildHouse(b, f.x - 4, f.z - 3, 0.25, 6, 4.6, 3.2, PALETTE.plaster, PALETTE.roofRed);
  const y = groundY(f.x + 7, f.z + 3) - 0.15;                       // barn
  b.box(f.x + 7, y + 2.1, f.z + 3, 3.6, 2.1, 2.7, hexColor('#9c5540'), -0.3);
  b.roof(f.x + 7, y + 4.2, f.z + 3, 4.1, 2.2, 3.2, hexColor(PALETTE.roofThatch), -0.3);
  addCollider(f.x + 7, f.z + 3, 4.2);
  b.cylinder(f.x + 13, groundY(f.x + 13, f.z - 2), f.z - 2, 1.7, 7.5, hexColor('#c8bfae'), 10);
  b.cone(f.x + 13, groundY(f.x + 13, f.z - 2) + 7.5, f.z - 2, 1.95, 1.7, hexColor(PALETTE.roofSlate), 10);
  addCollider(f.x + 13, f.z - 2, 2.1);
  for (let i = 0; i < 9; i++) {                                     // hay bales
    const x = f.x - 14 + rng() * 30, z = f.z + 8 + rng() * 14;
    b.cylinder(x, groundY(x, z) + 0.75, z, 0.8, 1.1, hexColor('#d3af62'), 8);
  }
}
function buildDockAndBridge(b) {
  const d = landmark('dock');
  for (let i = 0; i < 7; i++) {                                     // pier planks
    const x = d.x + 4 + i * 1.9, z = d.z + 3 + i * 0.35;
    b.box(x, WATER_Y + 0.55, z, 1.0, 0.14, 1.7, hexColor(PALETTE.wood), -0.18);
    if (i % 2 === 0) { b.cylinder(x, WATER_Y - 0.8, z - 1.4, 0.14, 1.9, hexColor(PALETTE.woodDark), 6);
                       b.cylinder(x, WATER_Y - 0.8, z + 1.4, 0.14, 1.9, hexColor(PALETTE.woodDark), 6); }
  }
  buildHouse(b, d.x - 4, d.z - 5, 0.9, 4.8, 4, 2.9, PALETTE.plaster2, PALETTE.roofThatch);
  buildLampPost(b, d.x + 2, d.z + 6);
  // plank bridge where the village road crosses the river
  const bz = 10, bx = riverCenterX(bz);
  for (let i = -6; i <= 6; i++) {
    const x = bx + i * 1.75, arc = 1.5 - Math.abs(i) * 0.13;
    b.box(x, WATER_Y + arc, bz, 0.92, 0.16, 2.5, hexColor(i % 2 ? PALETTE.wood : PALETTE.woodDark));
    b.box(x, WATER_Y + arc + 0.85, bz - 2.35, 0.09, 0.5, 0.09, hexColor(PALETTE.timber));
    b.box(x, WATER_Y + arc + 0.85, bz + 2.35, 0.09, 0.5, 0.09, hexColor(PALETTE.timber));
  }
  for (const sx of [-8, 0, 8]) {
    b.cylinder(bx + sx, WATER_Y - 1.4, bz - 2.1, 0.22, 3.2, hexColor(PALETTE.woodDark), 6);
    b.cylinder(bx + sx, WATER_Y - 1.4, bz + 2.1, 0.22, 3.2, hexColor(PALETTE.woodDark), 6);
  }
  buildLampPost(b, bx - 12, bz - 4); buildLampPost(b, bx + 12, bz + 4);
  return { x: bx, z: bz };
}
function buildCampAndFalls(b) {
  const c = landmark('camp');
  for (const [dx, dz, col] of [[-3, 0, '#c9b183'], [3.5, 2, '#b9a06e'], [0, -5, '#a8b08a']]) {
    const x = c.x + dx, z = c.z + dz, y = groundY(x, z);
    b.roof(x, y, z, 2.2, 2.0, 1.9, hexColor(col), rng() * 3);
    addCollider(x, z, 2.0);
  }
  const cy = groundY(c.x, c.z);
  b.cylinder(c.x + 0.5, cy, c.z + 3.5, 0.7, 0.4, hexColor(PALETTE.stoneDark), 7);
  b.cone(c.x + 0.5, cy + 0.35, c.z + 3.5, 0.55, 1.1, hexColor('#e08a3c'), 6, 1.6);
  const f = landmark('falls');
  for (let i = 0; i < 5; i++)
    b.box(f.x - 4 - i * 2.2, groundY(f.x, f.z) + 3 + i * 2.4, f.z + (i % 2) * 3 - 1.5,
          2.6, 3.4, 3.2, hexColor(PALETTE.stone), i * 0.5);
}
function scatterNature(b) {
  let placed = 0, guard = 0;
  while (placed < 340 && guard++ < 6000) {
    const x = (rng() * 2 - 1) * (WORLD.x - 8), z = (rng() * 2 - 1) * (WORLD.z - 8);
    const h = terrainHeight(x, z);
    if (h < WATER_Y + 0.5 || h > 17) continue;
    if (distToRoad(x, z) < 5 || distToRiver(x, z) < 9) continue;
    if (LANDMARKS.some((l) => Math.hypot(x - l.x, z - l.z) < 15)) continue;
    const forestBias = Math.sin(x * 0.03 + 2) + Math.cos(z * 0.035);
    if (forestBias < -0.55 && rng() > 0.25) continue;
    buildTree(b, x, z, 0.85 + rng() * 0.9, h > 8 || rng() > 0.62);
    placed++;
  }
  for (let i = 0; i < 130; i++) {                                   // rocks + bushes
    const x = (rng() * 2 - 1) * (WORLD.x - 6), z = (rng() * 2 - 1) * (WORLD.z - 6);
    const h = terrainHeight(x, z);
    if (h < WATER_Y + 0.3 || distToRoad(x, z) < 4) continue;
    if (rng() > 0.5) b.cone(x, h - 0.15, z, 0.7 + rng(), 0.8 + rng(), hexColor(PALETTE.stone), 6);
    else b.cone(x, h - 0.1, z, 0.85, 1.0, hexColor(PALETTE.leaf2), 7);
  }
  for (const [a, bb] of ROADS) {                                    // signposts
    const A = landmark(a), B = landmark(bb);
    const x = A.x + (B.x - A.x) * 0.16, z = A.z + (B.z - A.z) * 0.16;
    if (distToRiver(x, z) < 10) continue;
    const y = groundY(x, z);
    b.cylinder(x, y, z, 0.09, 2.2, hexColor(PALETTE.timber), 6);
    b.box(x, y + 1.95, z, 0.85, 0.22, 0.07, hexColor(PALETTE.wood), Math.atan2(B.x - A.x, B.z - A.z));
  }
}
function buildStaticValley() {
  const b = buildTerrainMesh();
  buildVillage(b); buildMill(b); buildTower(b); buildShrineAndStones(b);
  buildFarm(b); buildCampAndFalls(b); scatterNature(b);
  const bridge = buildDockAndBridge(b);
  const lamp = buildLighthouse(b);
  return { builder: b, bridge, lamp };
}

/* ---------- dynamic low-poly figures ---------- */
function buildPersonFigure(b, x, y, z, yaw, coat, hat, walkPhase, moving) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const swing = moving ? Math.sin(walkPhase) * 0.5 : 0;
  const leg = (side, ph) => {
    const lx = side * 0.17, lz = Math.sin(ph) * 0.34;
    b.box(x + lx * c + lz * s, y + 0.42, z - lx * s + lz * c, 0.14, 0.42, 0.16, hexColor('#5a4a3a'), yaw);
  };
  leg(-1, walkPhase); leg(1, walkPhase + Math.PI);
  b.box(x, y + 1.18, z, 0.34, 0.42, 0.24, hexColor(coat), yaw);                 // coat
  b.box(x - s * 0.3, y + 1.28, z - c * 0.3, 0.26, 0.34, 0.16, hexColor('#8a6844'), yaw); // pack
  for (const side of [-1, 1]) {                                                 // arms
    const lx = side * 0.46, lz = Math.sin(walkPhase + (side > 0 ? 0 : Math.PI)) * (moving ? 0.3 : 0.05);
    b.box(x + lx * c + lz * s, y + 1.12, z - lx * s + lz * c, 0.11, 0.4, 0.13, shadeColor(coat, 0.9), yaw);
  }
  b.box(x, y + 1.86, z, 0.27, 0.28, 0.26, hexColor('#e0b48f'), yaw);            // head
  b.cylinder(x, y + 2.08, z, 0.44, 0.09, hexColor(hat), 9);                     // hat brim
  b.cone(x, y + 2.14, z, 0.3, 0.42, hexColor(hat), 8);
  void swing;
}
function buildHorseCart(b, x, y, z, yaw, wheelSpin) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  // horse
  let p = P(0, 1.35, 3.1); b.box(p[0], p[1], p[2], 0.42, 0.5, 1.05, hexColor('#7a5638'), yaw);
  p = P(0, 1.95, 4.25); b.box(p[0], p[1], p[2], 0.26, 0.34, 0.62, hexColor('#86603e'), yaw);
  p = P(0, 1.8, 3.85); b.box(p[0], p[1], p[2], 0.16, 0.5, 0.5, hexColor('#4e3826'), yaw); // mane
  for (const [lx, lz] of [[-0.28, 3.75], [0.28, 3.75], [-0.28, 2.45], [0.28, 2.45]]) {
    p = P(lx, 0.55, lz + Math.sin(wheelSpin * 2 + lx * 9) * 0.18);
    b.box(p[0], p[1], p[2], 0.13, 0.55, 0.15, hexColor('#6d4c30'), yaw);
  }
  p = P(0, 1.5, 1.95); b.box(p[0], p[1], p[2], 0.12, 0.55, 0.2, hexColor('#4e3826'), yaw); // tail
  // shafts + cart bed with crates and sacks
  for (const side of [-1, 1]) { p = P(side * 0.55, 1.0, 1.5); b.box(p[0], p[1], p[2], 0.07, 0.07, 1.3, hexColor(PALETTE.timber), yaw); }
  p = P(0, 1.05, 0); b.box(p[0], p[1], p[2], 1.05, 0.16, 1.5, hexColor(PALETTE.wood), yaw);
  for (const side of [-1, 1]) { p = P(side * 1.0, 1.45, 0); b.box(p[0], p[1], p[2], 0.09, 0.42, 1.5, hexColor(PALETTE.woodDark), yaw); }
  p = P(-0.45, 1.55, -0.7); b.box(p[0], p[1], p[2], 0.45, 0.42, 0.45, hexColor('#a97e50'), yaw + 0.2);
  p = P(0.42, 1.5, -0.55); b.cone(p[0], p[1] - 0.4, p[2], 0.48, 0.85, hexColor('#c9b183'), 7);
  p = P(0.1, 1.55, 0.75); b.cylinder(p[0], p[1] - 0.42, p[2], 0.34, 0.8, hexColor('#8a6844'), 8);
  // big spoked wheels
  for (const side of [-1, 1]) {
    p = P(side * 1.18, 0.85, -0.25);
    b.cylinder(p[0], p[1] - 0.85, p[2], 0.85, 0.12, hexColor('#5d4230'), 12);
    for (let i = 0; i < 4; i++) {
      const a = wheelSpin + i * Math.PI / 4;
      b.box(p[0], p[1] + Math.sin(a) * 0.0, p[2], 0.07, 0.8, 0.07, hexColor(PALETTE.wood), yaw);
    }
  }
  // driver lantern
  p = P(1.05, 1.95, 1.35); b.box(p[0], p[1], p[2], 0.16, 0.22, 0.16, hexColor('#ffca7a'), yaw, 1.5);
}
function buildSailboat(b, x, y, z, yaw, bob) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly + bob, z - lx * s + lz * c];
  let p = P(0, 0.45, 0); b.box(p[0], p[1], p[2], 0.95, 0.45, 2.6, hexColor('#7c4f34'), yaw);
  p = P(0, 0.95, 0); b.box(p[0], p[1], p[2], 1.05, 0.12, 2.75, hexColor(PALETTE.wood), yaw);
  p = P(0, 0.7, 3.0); b.cone(p[0], p[1] - 0.3, p[2], 0.8, 1.4, hexColor('#7c4f34'), 4);
  p = P(0, 3.4, 0.2); b.cylinder(p[0], p[1] - 2.5, p[2], 0.09, 5.2, hexColor(PALETTE.timber), 6);
  const top = P(0, 5.9, 0.2), foot = P(0, 1.3, 0.2), clew = P(0.15, 1.5, -2.3);
  b.tri(top, foot, clew, hexColor('#f0e6cf'));
  const jib = P(0, 1.4, 2.9);
  b.tri(top, jib, foot, shadeColor('#f0e6cf', 0.92));
}

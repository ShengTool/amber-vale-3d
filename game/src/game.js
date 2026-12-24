// Amber Vale 3D — play: third-person courier, five errands, a horse cart,
// wandering neighbours, amber shards, a courier's map and a day/night cycle.
'use strict';

const canvas = document.getElementById('gl');
const renderer = new ValleyRenderer(canvas);
const gl = renderer.gl;
const valley = buildStaticValley();
const staticMesh = valley.builder.build(gl);

/* ---------- people, errands, shards ---------- */
const NPCS = [
  { name: 'Marta the baker', x: -58, z: 12, coat: '#a34d0f', hat: '#e3c878', home: 'village',
    lines: ['Morning, courier. The mill parcel is by the door — mind the bridge planks, they sing when wet.',
            'Emberwick smells of woodsmoke and plum jam. That is how you know you are home.'] },
  { name: 'Old Fenwick', x: -15, z: -46, coat: '#5d6468', hat: '#4a4038', home: 'mill',
    lines: ['Wheel turns, river pays. Forty years I have listened to that creak.',
            'Flour for the village, news for me. Fair trade, courier.'] },
  { name: 'Wren the herbalist', x: 6, z: -84, coat: '#5f7a45', hat: '#7d8f57', home: 'camp',
    lines: ['Moonherb only opens its silver leaves where the ground stays damp. Three sprigs, if you please.',
            'The valley provides, courier. We just have to walk gently.'] },
  { name: 'Keeper Sella', x: 122, z: -68, coat: '#8c3b2e', hat: '#f0e6cf', home: 'lighthouse',
    lines: ['The lamp drinks oil and gives back safe harbours. A fair bargain.',
            'On clear nights you can see the far shore blink back at us.'] },
  { name: 'Ferryman Bram', x: 62, z: 12, coat: '#3f5a63', hat: '#65482c', home: 'dock',
    lines: ['River is high but honest today. The cart bridge will hold you fine.',
            'I ferry letters, goats, and once a very determined wedding cake.'] },
];
NPCS.forEach((n, i) => { n.yaw = i * 1.3; n.phase = i * 2.1; n.tx = n.x; n.tz = n.z; n.wait = i * 2; });

const ERRANDS = [
  { title: 'A parcel for the mill', target: 'mill', coins: 12,
    body: "Take Marta's parcel to Old Fenwick at the Old Water Mill.",
    done: 'Fenwick weighs the parcel, grins, and pays you in coin and a warm roll.' },
  { title: 'Moonherb for Wren', target: 'camp', coins: 15, gather: 3,
    body: 'Gather 3 moonherb sprigs from the damp ground, then find Wren at her camp.',
    done: 'Wren braids the silver leaves into her satchel. "The valley provides."' },
  { title: 'A letter over the bridge', target: 'dock', coins: 14,
    body: "Carry Wren's letter east, over the plank bridge, to Ferryman Bram at the dock.",
    done: 'Bram tucks the letter into his oilskin pouch. "Downriver by morning."' },
  { title: 'Oil for the lighthouse', target: 'lighthouse', coins: 20,
    body: 'Haul a cask of lamp oil along the coast road to Keeper Sella at the Amber Lighthouse.',
    done: 'Sella trims the wick. Tonight the beam will sweep the whole bay.' },
  { title: 'Home before supper', target: 'village', coins: 25,
    body: 'The last road home: return to Marta in Emberwick Village before supper.',
    done: 'Marta sets an extra plate. The valley is quiet, the errands done. You win — keep wandering!' },
];
const HERBS = [{ x: -6, z: -70 }, { x: 18, z: -64 }, { x: -28, z: -84 }, { x: 30, z: -92 }, { x: -44, z: -58 }];
const SHARDS = [
  [-118, -58], [-96, 68], [34, 66], [128, -64], [-142, -10], [66, 16],
  [-34, 54], [8, -80], [-62, 30], [96, -30], [-80, -30], [52, 44],
].map(([x, z]) => ({ x, z, taken: false }));

/* ---------- state ---------- */
const player = { x: -56, z: 24, yaw: -0.7, phase: 0, moving: false, riding: false, speedNow: 0 };
const cart = { x: -50, z: 28, yaw: 0.9, spin: 0 };
const camera = { yaw: 2.55, pitch: 0.42, dist: 26 };
const state = {
  errand: 0, coins: 0, herbs: 0, shards: 0, night: 0, nightTarget: 0,
  route: null, dialogue: null, mapOpen: false, place: '', placeTimer: 0, time: 0,
};
const keys = {};
let drag = null, dragMoved = 0;

function objectivePoint() {
  const e = ERRANDS[state.errand];
  if (!e) return null;
  if (e.gather && state.herbs < e.gather) {
    const h = HERBS.find((h) => !h.taken);
    if (h) return { x: h.x, z: h.z, label: 'moonherb' };
  }
  const lm = landmark(e.target);
  return { x: lm.x, z: lm.z, label: lm.name };
}

/* ---------- input ---------- */
addEventListener('keydown', (ev) => {
  keys[ev.code] = true;
  if (ev.code === 'KeyM') toggleMap();
  if (ev.code === 'KeyN') toggleDayNight();
  if (ev.code === 'KeyE') interact();
});
addEventListener('keyup', (ev) => { keys[ev.code] = false; });
canvas.addEventListener('mousedown', (ev) => { drag = { x: ev.clientX, y: ev.clientY }; dragMoved = 0; });
addEventListener('mousemove', (ev) => {
  if (!drag) return;
  const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  dragMoved += Math.abs(dx) + Math.abs(dy);
  camera.yaw -= dx * 0.005;
  camera.pitch = Math.max(0.08, Math.min(1.25, camera.pitch + dy * 0.004));
  drag = { x: ev.clientX, y: ev.clientY };
});
addEventListener('mouseup', (ev) => {
  if (drag && dragMoved < 5 && ev.target === canvas) setRouteFromClick(ev);
  drag = null;
});
canvas.addEventListener('wheel', (ev) => {
  camera.dist = Math.max(10, Math.min(52, camera.dist + Math.sign(ev.deltaY) * 3));
}, { passive: true });
document.getElementById('daynight').addEventListener('click', toggleDayNight);
document.getElementById('map-overlay').addEventListener('click', toggleMap);
document.getElementById('dialogue').addEventListener('click', advanceDialogue);

function toggleMap() {
  state.mapOpen = !state.mapOpen;
  document.getElementById('map-overlay').classList.toggle('hidden', !state.mapOpen);
  if (state.mapOpen) drawBigMap();
}
function toggleDayNight() {
  state.nightTarget = state.nightTarget > 0.5 ? 0 : 1;
  document.getElementById('daynight').textContent = state.nightTarget ? '☾ Night' : '☀ Day';
}
function setRouteFromClick(ev) {
  // unproject the click onto the ground plane through the camera
  const rect = canvas.getBoundingClientRect();
  const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = 1 - ((ev.clientY - rect.top) / rect.height) * 2;
  const eye = cameraEye();
  const fwd = norm3([player.x - eye[0], groundY(player.x, player.z) + 2 - eye[1], player.z - eye[2]]);
  const right = norm3(cross3(fwd, [0, 1, 0]));
  const up = cross3(right, fwd);
  const tanF = Math.tan(0.62 / 2), aspect = rect.width / rect.height;
  const dir = norm3([
    fwd[0] + right[0] * ndcX * tanF * aspect + up[0] * ndcY * tanF,
    fwd[1] + right[1] * ndcX * tanF * aspect + up[1] * ndcY * tanF,
    fwd[2] + right[2] * ndcX * tanF * aspect + up[2] * ndcY * tanF]);
  if (dir[1] > -0.03) return;
  const t = (groundY(player.x, player.z) - eye[1]) / dir[1];
  const x = eye[0] + dir[0] * t, z = eye[2] + dir[2] * t;
  if (Math.abs(x) < WORLD.x && Math.abs(z) < WORLD.z) state.route = { x, z };
}
const norm3 = (v) => { const l = Math.hypot(...v) || 1; return v.map((n) => n / l); };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/* ---------- interaction & dialogue ---------- */
function nearestNpc(maxD) {
  let best = null, bd = maxD;
  for (const n of NPCS) {
    const d = Math.hypot(n.x - player.x, n.z - player.z);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}
function interact() {
  if (state.dialogue) { advanceDialogue(); return; }
  const npc = nearestNpc(6);
  if (npc && !player.riding) {
    npc.yaw = Math.atan2(player.x - npc.x, player.z - npc.z);
    const e = ERRANDS[state.errand];
    const atTarget = e && npc.home === e.target && (!e.gather || state.herbs >= e.gather);
    state.dialogue = { name: npc.name, lines: atTarget ? [e.done] : npc.lines, i: 0, completes: !!atTarget };
    showDialogue();
    return;
  }
  const cartD = Math.hypot(cart.x - player.x, cart.z - player.z);
  if (cartD < 7) {
    player.riding = !player.riding;
    if (player.riding) { player.x = cart.x; player.z = cart.z; player.yaw = cart.yaw; }
    else { player.x = cart.x + Math.cos(cart.yaw) * 2.4; player.z = cart.z - Math.sin(cart.yaw) * 2.4; }
  }
}
function showDialogue() {
  const d = state.dialogue;
  document.getElementById('dialogue').classList.remove('hidden');
  document.getElementById('dialogue-name').textContent = d.name;
  document.getElementById('dialogue-text').textContent = d.lines[d.i];
}
function advanceDialogue() {
  const d = state.dialogue;
  if (!d) return;
  d.i++;
  if (d.i < d.lines.length) { showDialogue(); return; }
  document.getElementById('dialogue').classList.add('hidden');
  state.dialogue = null;
  if (d.completes) {
    state.coins += ERRANDS[state.errand].coins;
    state.errand++;
    state.route = null;
    refreshQuestCard();
  }
}
function refreshQuestCard() {
  const e = ERRANDS[state.errand];
  document.getElementById('coins').textContent = '◉ ' + state.coins;
  document.getElementById('shards').textContent = `amber shards ${state.shards} / 12`;
  if (!e) {
    document.getElementById('quest-step').textContent = 'All errands done';
    document.getElementById('quest-title').textContent = 'Courier of Amber Vale';
    document.getElementById('quest-body').textContent = 'Every errand delivered. The valley is yours to wander — find the remaining amber shards.';
    document.getElementById('quest-dist').textContent = '✦ free roam';
    return;
  }
  document.getElementById('quest-step').textContent = `Errand ${state.errand + 1} of 5`;
  document.getElementById('quest-title').textContent = e.title;
  document.getElementById('quest-body').textContent =
    e.gather ? `${e.body} (${state.herbs}/${e.gather} gathered)` : e.body;
}

/* ---------- movement & collision ---------- */
function blockedAt(x, z, riding) {
  if (Math.abs(x) > WORLD.x - 4 || Math.abs(z) > WORLD.z - 4) return true;
  const h = terrainHeight(x, z);
  const onBridge = Math.abs(z - valley.bridge.z) < 3.2 && Math.abs(x - valley.bridge.x) < 13;
  if (h < WATER_Y - 0.15 && !onBridge) return true;               // river & sea
  if (h > 19) return true;                                        // too steep to climb
  for (const c of colliders) {
    if (Math.hypot(x - c.x, z - c.z) < c.r * (riding ? 1.15 : 0.8)) return true;
  }
  return false;
}
function updatePlayer(dt) {
  let mx = 0, mz = 0;
  if (keys.KeyW || keys.ArrowUp) mz += 1;
  if (keys.KeyS || keys.ArrowDown) mz -= 1;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  player.moving = (mx !== 0 || mz !== 0) && !state.dialogue && !state.mapOpen;
  if (!player.moving) { player.speedNow = 0; return; }
  const run = keys.ShiftLeft || keys.ShiftRight;
  const speed = player.riding ? (run ? 21 : 14) : (run ? 13.5 : 8);
  player.speedNow = speed;
  // movement relative to camera facing
  const sin = Math.sin(camera.yaw), cos = Math.cos(camera.yaw);
  let dx = (-sin * mz + cos * mx), dz = (-cos * mz - sin * mx);
  const l = Math.hypot(dx, dz); dx /= l; dz /= l;
  const targetYaw = Math.atan2(dx, dz);
  let dy = targetYaw - player.yaw;
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  player.yaw += dy * Math.min(1, dt * (player.riding ? 2.2 : 10));
  const stepX = Math.sin(player.yaw) * speed * dt;
  const stepZ = Math.cos(player.yaw) * speed * dt;
  if (!blockedAt(player.x + stepX, player.z, player.riding)) player.x += stepX;
  if (!blockedAt(player.x, player.z + stepZ, player.riding)) player.z += stepZ;
  player.phase += dt * speed * (player.riding ? 0.55 : 1.35);
  if (player.riding) {
    cart.x = player.x; cart.z = player.z; cart.yaw = player.yaw;
    cart.spin += dt * speed * 0.9;
  }
  if (state.route && Math.hypot(state.route.x - player.x, state.route.z - player.z) < 3) state.route = null;
}
function updateNpcs(dt) {
  for (const n of NPCS) {
    n.wait -= dt;
    const d = Math.hypot(n.tx - n.x, n.tz - n.z);
    if (d < 0.6) {
      if (n.wait <= 0) {
        const home = landmark(n.home);
        n.tx = home.x + (Math.random() * 2 - 1) * 9;
        n.tz = home.z + (Math.random() * 2 - 1) * 9;
        n.wait = 2 + Math.random() * 4;
      }
      n.moving = false;
    } else if (!state.dialogue) {
      n.yaw = Math.atan2(n.tx - n.x, n.tz - n.z);
      n.x += Math.sin(n.yaw) * dt * 1.7; n.z += Math.cos(n.yaw) * dt * 1.7;
      n.phase += dt * 5.2; n.moving = true;
    }
  }
}
function updatePickupsAndPlace(dt) {
  for (const s of SHARDS) {
    if (!s.taken && Math.hypot(s.x - player.x, s.z - player.z) < 2.6) {
      s.taken = true; state.shards++; refreshQuestCard();
    }
  }
  const e = ERRANDS[state.errand];
  if (e && e.gather && state.herbs < e.gather) {
    for (const h of HERBS) {
      if (!h.taken && Math.hypot(h.x - player.x, h.z - player.z) < 2.8) {
        h.taken = true; state.herbs++; refreshQuestCard();
      }
    }
  }
  let place = '';
  for (const lm of LANDMARKS)
    if (Math.hypot(lm.x - player.x, lm.z - player.z) < 17) place = lm.name;
  const banner = document.getElementById('place-banner');
  if (place && place !== state.place) {
    state.place = place; state.placeTimer = 3.2;
    banner.textContent = place;
  }
  state.placeTimer -= dt;
  banner.style.opacity = state.placeTimer > 0 ? '1' : '0';
  // context prompt
  const prompt = document.getElementById('prompt');
  const npc = nearestNpc(6);
  const cartD = Math.hypot(cart.x - player.x, cart.z - player.z);
  let text = '';
  if (!state.dialogue && npc && !player.riding) text = `E — talk to ${npc.name}`;
  else if (!state.dialogue && cartD < 7) text = player.riding ? 'E — hop off the cart' : 'E — ride the horse cart';
  prompt.textContent = text;
  prompt.style.opacity = text ? '1' : '0';
  // quest distance line
  const obj = objectivePoint();
  if (obj) {
    const d = Math.round(Math.hypot(obj.x - player.x, obj.z - player.z));
    const ang = Math.atan2(obj.x - player.x, -(obj.z - player.z));
    const dirs = ['north','north-east','east','south-east','south','south-west','west','north-west'];
    const dir = dirs[Math.round(((ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
    document.getElementById('quest-dist').textContent = `◆ ${obj.label} · ${d} m · ${dir}`;
  }
}

/* ---------- maps (parchment, drawn in 2D over the 3D world) ---------- */
function drawMapInto(ctx, w, h, detailed) {
  const sx = (x) => (x + WORLD.x) / (WORLD.x * 2) * w;
  const sz = (z) => (z + WORLD.z) / (WORLD.z * 2) * h;
  ctx.fillStyle = '#e9dcbc'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#a9bd7e';                                        // meadow wash
  ctx.beginPath(); ctx.ellipse(w * 0.42, h * 0.52, w * 0.42, h * 0.46, 0.2, 0, 7); ctx.fill();
  ctx.fillStyle = '#7fa3a8';                                        // sea
  ctx.beginPath(); ctx.moveTo(sx(104), 0);
  for (let z = -WORLD.z; z <= WORLD.z; z += 16) ctx.lineTo(sx(112 + Math.sin(z * 0.05) * 7), sz(z));
  ctx.lineTo(w, h); ctx.lineTo(w, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#7fa3a8'; ctx.lineWidth = detailed ? 9 : 5; ctx.lineCap = 'round';
  ctx.beginPath();                                                  // river
  for (let z = -WORLD.z; z <= WORLD.z; z += 8) {
    const px = sx(riverCenterX(z)), py = sz(z);
    z === -WORLD.z ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.strokeStyle = '#b99a6b'; ctx.lineWidth = detailed ? 3.5 : 2; // roads
  for (const [a, b] of ROADS) {
    const A = landmark(a), B = landmark(b);
    ctx.beginPath(); ctx.moveTo(sx(A.x), sz(A.z)); ctx.lineTo(sx(B.x), sz(B.z)); ctx.stroke();
  }
  ctx.fillStyle = '#8a7f72';                                        // rim hills
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2;
    const x = Math.cos(a) * (WORLD.x - 14), z = Math.sin(a) * (WORLD.z - 12);
    ctx.beginPath(); ctx.moveTo(sx(x) - 7, sz(z) + 5); ctx.lineTo(sx(x), sz(z) - 8); ctx.lineTo(sx(x) + 7, sz(z) + 5); ctx.fill();
  }
  const obj = objectivePoint();
  const routeTo = state.route || obj;
  if (routeTo) {                                                    // dashed route, bending via bridge
    ctx.strokeStyle = '#a34d0f'; ctx.lineWidth = detailed ? 3.5 : 2.4;
    ctx.setLineDash([7, 6]); ctx.beginPath();
    ctx.moveTo(sx(player.x), sz(player.z));
    const crosses = (player.x - riverCenterX(player.z)) * (routeTo.x - riverCenterX(routeTo.z)) < 0;
    if (crosses) ctx.lineTo(sx(valley.bridge.x), sz(valley.bridge.z));
    ctx.lineTo(sx(routeTo.x), sz(routeTo.z)); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const lm of LANDMARKS) {
    ctx.fillStyle = '#6d4c33';
    ctx.beginPath(); ctx.arc(sx(lm.x), sz(lm.z), detailed ? 4.5 : 3, 0, 7); ctx.fill();
    if (detailed) {
      ctx.fillStyle = '#4a3421'; ctx.font = '600 15px Georgia, serif'; ctx.textAlign = 'center';
      ctx.fillText(lm.name, sx(lm.x), sz(lm.z) - 10);
    }
  }
  if (detailed) {
    ctx.fillStyle = '#d98a3d'; ctx.font = '15px Georgia, serif';
    for (const s of SHARDS) if (!s.taken) ctx.fillText('✦', sx(s.x), sz(s.z) + 5);
    ctx.fillStyle = '#4a3421'; ctx.font = 'italic 15px Georgia, serif'; ctx.textAlign = 'right';
    ctx.fillText('N ↑', w - 14, 24);
  }
  if (obj) {
    ctx.fillStyle = '#a34d0f'; ctx.font = `${detailed ? 22 : 15}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('◆', sx(obj.x), sz(obj.z) + 7);
  }
  ctx.save();                                                       // player arrow
  ctx.translate(sx(player.x), sz(player.z));
  ctx.rotate(Math.atan2(Math.sin(player.yaw), -Math.cos(player.yaw)) + Math.PI);
  ctx.fillStyle = '#8c3b2e';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(-5.5, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawBigMap() {
  const c = document.getElementById('bigmap');
  drawMapInto(c.getContext('2d'), c.width, c.height, true);
}
let minimapTick = 0;
function drawMinimap() {
  const c = document.getElementById('minimap');
  drawMapInto(c.getContext('2d'), c.width, c.height, false);
}

/* ---------- sky, water, beam, figures: the dynamic mesh ---------- */
function lerp(a, b, t) { return a + (b - a) * t; }
function lerpColor(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

function buildDynamicMesh() {
  const b = new MeshBuilder();
  const t = state.time;
  // water: river ribbon + sea sheet, gently breathing colour
  const waterCol = mixColor(hexColor('#4d7d8a'), hexColor('#6fa0a8'), (Math.sin(t * 0.7) + 1) / 2);
  for (let z = -WORLD.z; z < WORLD.z; z += 7) {
    const x1 = riverCenterX(z), x2 = riverCenterX(z + 7);
    if (x1 > 112) continue;
    b.quad([x1 - 7.5, WATER_Y, z], [x1 + 7.5, WATER_Y, z], [x2 + 7.5, WATER_Y, z + 7], [x2 - 7.5, WATER_Y, z + 7],
           waterCol, 0, 0.88);
  }
  b.quad([104, WATER_Y, -WORLD.z], [WORLD.x + 60, WATER_Y, -WORLD.z],
         [WORLD.x + 60, WATER_Y, WORLD.z], [104, WATER_Y, WORLD.z], waterCol, 0, 0.9);
  // waterfall sheet at Greyfall
  const f = landmark('falls');
  b.quad([f.x - 6, groundY(f.x, f.z) + 9.5, f.z - 3], [f.x - 6, groundY(f.x, f.z) + 9.5, f.z + 3],
         [f.x - 1, WATER_Y + 0.4, f.z + 3.4], [f.x - 1, WATER_Y + 0.4, f.z - 3.4],
         hexColor('#bcd6da'), 0, 0.75);
  // mill waterwheel, turning
  const m = landmark('mill'), my = groundY(m.x, m.z);
  const wheelX = m.x + 3.6, wheelY = my + 2.6, wheelZ = m.z + 1.5, spin = t * 0.55;
  for (let i = 0; i < 8; i++) {
    const a = spin + i * Math.PI / 4;
    b.box(wheelX, wheelY + Math.sin(a) * 2.1, wheelZ + Math.cos(a) * 2.1, 0.16, 0.5, 0.5, hexColor(PALETTE.woodDark));
    b.box(wheelX, wheelY + Math.sin(a) * 1.05, wheelZ + Math.cos(a) * 1.05, 0.1, 1.05, 0.12, hexColor(PALETTE.timber));
  }
  // sailboat bobbing at the dock
  buildSailboat(b, 82, WATER_Y, 14, 0.5 + Math.sin(t * 0.3) * 0.05, Math.sin(t * 0.9) * 0.14);
  // amber shards: floating, spinning, glowing
  for (const s of SHARDS) {
    if (s.taken) continue;
    const y = groundY(s.x, s.z) + 1.7 + Math.sin(t * 2 + s.x) * 0.25;
    const a = t * 1.6 + s.x;
    b.cone(s.x, y - 0.55, s.z, 0.42, 1.15, hexColor('#e8a33d'), 5, 1.1);
    b.cone(s.x, y + 0.6, s.z, 0.3, -0.6, hexColor('#c97e24'), 5, 0.9);
    void a;
  }
  // moonherb sprigs while gathering
  const e = ERRANDS[state.errand];
  if (e && e.gather) for (const h of HERBS) {
    if (h.taken) continue;
    const y = groundY(h.x, h.z);
    b.cone(h.x, y, h.z, 0.75, 1.15, hexColor('#9db38a'), 6, 0.55);
    b.box(h.x, y + 1.35 + Math.sin(t * 2.4 + h.x) * 0.1, h.z, 0.16, 0.2, 0.16, hexColor('#e8e4da'), 0.6, 1.2);
  }
  // objective marker: bobbing diamond + soft pillar of light
  const obj = objectivePoint();
  if (obj) {
    const oy = groundY(obj.x, obj.z);
    const bobY = oy + 6.4 + Math.sin(t * 2.2) * 0.5;
    b.cone(obj.x, bobY - 0.9, obj.z, 0.65, 1.5, hexColor('#e8a33d'), 4, 1.3);
    b.cone(obj.x, bobY + 0.6, obj.z, 0.5, -0.9, hexColor('#c97e24'), 4, 1.1);
    b.cylinder(obj.x, oy, obj.z, 0.55, 6.2, hexColor('#f5c877'), 8, 0.55, 0.5);
  }
  // route flag where the player clicked
  if (state.route) {
    const ry = groundY(state.route.x, state.route.z);
    b.cylinder(state.route.x, ry, state.route.z, 0.07, 2.6, hexColor(PALETTE.timber), 6);
    b.tri([state.route.x, ry + 2.6, state.route.z], [state.route.x + 1.3, ry + 2.3, state.route.z],
          [state.route.x, ry + 2.0, state.route.z], hexColor('#a34d0f'));
  }
  // people
  for (const n of NPCS)
    buildPersonFigure(b, n.x, groundY(n.x, n.z), n.z, n.yaw, n.coat, n.hat, n.phase, n.moving);
  buildHorseCart(b, cart.x, groundY(cart.x, cart.z) + 0.1, cart.z, cart.yaw, cart.spin);
  if (player.riding) {
    const seatY = groundY(cart.x, cart.z) + 1.55;
    buildPersonFigure(b, cart.x - Math.sin(cart.yaw) * 0.4, seatY, cart.z - Math.cos(cart.yaw) * 0.4,
                      player.yaw, '#a34d0f', '#e3c878', 0, false);
  } else {
    buildPersonFigure(b, player.x, groundY(player.x, player.z), player.z,
                      player.yaw, '#a34d0f', '#e3c878', player.phase, player.moving);
  }
  // lighthouse beam at night: two long translucent wedges sweeping the bay
  if (state.night > 0.25) {
    const lamp = valley.lamp, a = t * 0.35;
    for (const dir of [0, Math.PI]) {
      const dx = Math.sin(a + dir), dz = Math.cos(a + dir);
      const tip = [lamp.x + dx * 95, lamp.y - 7, lamp.z + dz * 95];
      const side = [Math.cos(a + dir) * 4.5, 0, -Math.sin(a + dir) * 4.5];
      b.tri([lamp.x, lamp.y, lamp.z],
            [tip[0] + side[0], tip[1], tip[2] + side[2]],
            [tip[0] - side[0], tip[1], tip[2] - side[2]],
            hexColor('#ffe2a0'), 0.4, 0.16 * state.night);
    }
  }
  // stars + moon disc at night
  if (state.night > 0.1) {
    const starRng = mulberry32(777);
    for (let i = 0; i < 220; i++) {
      const a = starRng() * Math.PI * 2, el = 0.25 + starRng() * 1.2, r = 420;
      const x = player.x + Math.cos(a) * Math.cos(el) * r;
      const y = Math.sin(el) * r * 0.55 + 30;
      const z = player.z + Math.sin(a) * Math.cos(el) * r;
      const s = 1.1 + starRng() * 1.3;
      b.quad([x - s, y, z], [x + s, y, z], [x + s, y + s * 1.6, z], [x - s, y + s * 1.6, z],
             hexColor('#f5efdc'), 1.2, state.night * 0.9);
    }
    const mx = player.x - 210, my2 = 150, mz = player.z - 260;
    b.cylinder(mx, my2, mz, 17, 1, hexColor('#f0e6cf'), 18, 17, 1.0);
  } else {
    // sun disc by day
    const sx2 = player.x + 260, sy2 = 190, sz2 = player.z - 180;
    b.cylinder(sx2, sy2, sz2, 20, 1, hexColor('#ffdf9e'), 18, 20, 1.1);
  }
  // drifting clouds: soft flat puffs
  for (let i = 0; i < 9; i++) {
    const cx = ((i * 67 + t * 1.6) % 460) - 230 + player.x * 0.4;
    const cz = -140 + (i * 41) % 280, cy = 62 + (i % 3) * 9;
    const cloud = mixColor(hexColor('#ffffff'), hexColor('#3a4050'), state.night * 0.85);
    b.cone(cx, cy, cz, 13 + (i % 4) * 3.5, 3.2, cloud, 8, 0);
    b.cone(cx + 9, cy - 0.6, cz + 3, 9, 2.6, cloud, 8, 0);
  }
  return b;
}

/* ---------- camera & frame ---------- */
function cameraEye() {
  const ty = groundY(player.x, player.z) + 2.4;
  const cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch);
  return [
    player.x + Math.sin(camera.yaw) * cp * camera.dist,
    ty + sp * camera.dist,
    player.z + Math.cos(camera.yaw) * cp * camera.dist,
  ];
}
const DAY = {
  sky: hexColor('#bcd3d9'), fog: hexColor('#c3d5d2'), sun: [0.55, 0.85, 0.35],
  sunCol: [0.8, 0.74, 0.6], skyCol: [0.33, 0.39, 0.41], groundCol: [0.22, 0.24, 0.18],
};
const NIGHT = {
  sky: hexColor('#1d2433'), fog: hexColor('#232b3a'), sun: [-0.5, 0.75, -0.45],
  sunCol: [0.22, 0.28, 0.42], skyCol: [0.13, 0.16, 0.24], groundCol: [0.07, 0.08, 0.1],
};
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  state.time += dt;
  state.night += (state.nightTarget - state.night) * Math.min(1, dt * 1.6);
  updatePlayer(dt); updateNpcs(dt); updatePickupsAndPlace(dt);
  if (++minimapTick % 6 === 0) drawMinimap();
  if (state.mapOpen && minimapTick % 20 === 0) drawBigMap();

  const aspect = renderer.resize();
  const n = state.night;
  const sky = lerpColor(DAY.sky, NIGHT.sky, n);
  renderer.begin(sky);
  renderer.setLight(
    [lerp(DAY.sun[0], NIGHT.sun[0], n), lerp(DAY.sun[1], NIGHT.sun[1], n), lerp(DAY.sun[2], NIGHT.sun[2], n)],
    lerpColor(DAY.sunCol, NIGHT.sunCol, n), lerpColor(DAY.skyCol, NIGHT.skyCol, n),
    lerpColor(DAY.groundCol, NIGHT.groundCol, n), lerpColor(DAY.fog, NIGHT.fog, n),
    95, 330, n);
  const eye = cameraEye();
  const target = [player.x, groundY(player.x, player.z) + 2.4, player.z];
  const vp = mat4Multiply(mat4Perspective(0.62, aspect, 0.5, 900), mat4LookAt(eye, target, [0, 1, 0]));
  renderer.draw(staticMesh, vp, mat4Identity());
  const dyn = buildDynamicMesh().build(gl);
  renderer.draw(dyn, vp, mat4Identity(), true);
  requestAnimationFrame(frame);
}

/* ---------- screenshot staging (?shot=cover|map|night|quest) ---------- */
function stageShot(name) {
  document.getElementById('help').style.display = 'none';
  if (name === 'cover') {
    player.x = -40; player.z = 42; player.yaw = -2.35;
    cart.x = -44; cart.z = 38; cart.yaw = -2.2;
    camera.yaw = 0.72; camera.pitch = 0.36; camera.dist = 38;
    state.route = { x: valley.bridge.x, z: valley.bridge.z };
  } else if (name === 'map') {
    player.x = -40; player.z = 42; player.yaw = -2.35;
    state.route = { x: landmark('mill').x, z: landmark('mill').z };
    toggleMap();
  } else if (name === 'night') {
    state.night = state.nightTarget = 1;
    document.getElementById('daynight').textContent = '☾ Night';
    player.x = valley.bridge.x - 4; player.z = valley.bridge.z; player.yaw = Math.PI / 2;
    player.riding = true;
    cart.x = player.x; cart.z = player.z; cart.yaw = player.yaw;
    camera.yaw = -0.95; camera.pitch = 0.32; camera.dist = 27;
    state.errand = 3; refreshQuestCard();
  } else if (name === 'quest') {
    state.errand = 1; state.herbs = 2;
    HERBS[0].taken = HERBS[1].taken = true;
    const wren = NPCS[2];
    player.x = wren.x + 3.4; player.z = wren.z + 4.2;
    player.yaw = Math.atan2(wren.x - player.x, wren.z - player.z);
    wren.yaw = Math.atan2(player.x - wren.x, player.z - wren.z);
    camera.yaw = player.yaw + Math.PI + 0.55; camera.pitch = 0.3; camera.dist = 17;
    state.dialogue = { name: wren.name, lines: ['Two sprigs already — the damp hollows are generous today. One more, courier, and the tincture is yours.'], i: 0, completes: false };
    showDialogue(); refreshQuestCard();
  }
  drawMinimap();
}
refreshQuestCard();
drawMinimap();
const shot = new URLSearchParams(location.search).get('shot');
if (shot) stageShot(shot);
requestAnimationFrame(frame);

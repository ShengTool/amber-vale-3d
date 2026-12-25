// Amber Vale 3D — play: third-person courier, five errands, a horse cart,
// wandering neighbours, amber shards, a courier's map and a day/night cycle.
'use strict';

const canvas = document.getElementById('gl');
const renderer = new ValleyRenderer(canvas);
const gl = renderer.gl;
const valley = buildStaticValley();
const staticMesh = valley.builder.build(gl);
const skyMesh = buildSkyDome().build(gl);

/* Walking surface: the arched bridge deck where the road crosses the river. */
function surfaceY(x, z) {
  const bx = riverCenterX(10);
  if (Math.abs(z - 10) < 3.1 && Math.abs(x - bx) < 13.5) {
    const i = (x - bx) / 1.8;
    return WATER_Y + 3.82 - Math.pow(Math.abs(i) / 7, 2) * 1.15 - i * 0.05;
  }
  return groundY(x, z);
}

/* ---------- people, errands, shards ---------- */
const NPCS = [
  { name: 'Marta the baker', x: -58, z: 12, coat: '#a34d0f', hat: '#e3c878', home: 'village',
    style: { dress: true, apron: true, bun: true, hair: '#7a5a44', scarf: '#e3c878' },
    lines: ['Morning, courier. The mill parcel is by the door — mind the bridge planks, they sing when wet.',
            'Emberwick smells of woodsmoke and plum jam. That is how you know you are home.'] },
  { name: 'Old Fenwick', x: -15, z: -46, coat: '#5d6468', hat: '#4a4038', home: 'mill',
    style: { beard: true, hair: '#b8b0a2', trousers: '#4a4238', scarf: '#8c3b2e' },
    lines: ['Wheel turns, river pays. Forty years I have listened to that creak.',
            'Flour for the village, news for me. Fair trade, courier.'] },
  { name: 'Wren the herbalist', x: 6, z: -84, coat: '#5f7a45', hat: '#7d8f57', home: 'camp',
    style: { dress: true, hair: '#4e3826', scarf: '#d9a441' },
    lines: ['Moonherb only opens its silver leaves where the ground stays damp. Three sprigs, if you please.',
            'The valley provides, courier. We just have to walk gently.'] },
  { name: 'Keeper Sella', x: 122, z: -68, coat: '#8c3b2e', hat: '#f0e6cf', home: 'lighthouse',
    style: { dress: true, bun: true, hair: '#33261a', scarf: '#f0e6cf' },
    lines: ['The lamp drinks oil and gives back safe harbours. A fair bargain.',
            'On clear nights you can see the far shore blink back at us.'] },
  { name: 'Ferryman Bram', x: 62, z: 12, coat: '#3f5a63', hat: '#65482c', home: 'dock',
    style: { beard: true, hair: '#5d4230', trousers: '#3f4a4a', scarf: '#c96f4a' },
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
  const unit = w / (WORLD.x * 2);
  ctx.fillStyle = '#e9dcbc'; ctx.fillRect(0, 0, w, h);
  // parchment mottling
  const mrng = mulberry32(99);
  ctx.fillStyle = 'rgba(180,150,100,0.10)';
  for (let i = 0; i < 60; i++) {
    ctx.beginPath();
    ctx.ellipse(mrng() * w, mrng() * h, 20 + mrng() * 60, 12 + mrng() * 34, mrng() * 3, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = '#b3c184';                                        // meadow wash
  ctx.beginPath(); ctx.ellipse(w * 0.42, h * 0.52, w * 0.43, h * 0.47, 0.2, 0, 7); ctx.fill();
  ctx.fillStyle = '#a4b978';
  ctx.beginPath(); ctx.ellipse(w * 0.3, h * 0.4, w * 0.3, h * 0.34, -0.3, 0, 7); ctx.fill();
  if (detailed) for (const f of FIELDS) {                           // patchwork fields
    ctx.fillStyle = f.col + 'cc';
    ctx.beginPath(); ctx.ellipse(sx(f.x), sz(f.z), f.rx * unit, f.rz * unit * (h / w) * (WORLD.x / WORLD.z) * 0.74, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(90,110,60,0.55)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  ctx.fillStyle = '#7fa3a8';                                        // sea
  ctx.beginPath(); ctx.moveTo(sx(104), 0);
  for (let z = -WORLD.z; z <= WORLD.z; z += 16) ctx.lineTo(sx(112 + Math.sin(z * 0.05) * 7), sz(z));
  ctx.lineTo(w, h); ctx.lineTo(w, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(240,246,240,0.65)'; ctx.lineWidth = detailed ? 2 : 1.2;
  for (let i = 0; i < (detailed ? 14 : 5); i++) {                   // wave marks
    const wx = sx(126 + (i * 37) % 42), wy = (i * 53) % h;
    ctx.beginPath(); ctx.arc(wx, wy, detailed ? 7 : 4, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  }
  ctx.strokeStyle = '#6d949c'; ctx.lineCap = 'round';
  ctx.lineWidth = detailed ? 11 : 6;                                // river casing
  ctx.beginPath();
  for (let z = -WORLD.z; z <= WORLD.z; z += 8) {
    const px = sx(riverCenterX(z)), py = sz(z);
    z === -WORLD.z ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.strokeStyle = '#93b8bd'; ctx.lineWidth = detailed ? 6.5 : 3.6;
  ctx.stroke();
  if (detailed) {                                                   // forest clusters
    const frng = mulberry32(4242);
    for (let i = 0; i < 130; i++) {
      const x = (frng() * 2 - 1) * (WORLD.x - 16), z = (frng() * 2 - 1) * (WORLD.z - 14);
      if (x > 100 || distToRiver(x, z) < 12 || distToRoad(x, z) < 8) continue;
      if (LANDMARKS.some((l) => Math.hypot(x - l.x, z - l.z) < 17)) continue;
      const px = sx(x), py = sz(z), r = 4.5 + frng() * 3.5;
      ctx.fillStyle = frng() > 0.82 ? '#a9763f' : '#5d7f42';
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(70,95,50,0.8)';
      ctx.beginPath(); ctx.arc(px - r * 0.3, py + r * 0.25, r * 0.62, 0, 7); ctx.fill();
    }
  }
  ctx.strokeStyle = '#a98a5c'; ctx.lineWidth = detailed ? 5 : 3;    // roads with casing
  for (const [a, b] of ROADS) {
    const A = landmark(a), B = landmark(b);
    ctx.beginPath(); ctx.moveTo(sx(A.x), sz(A.z)); ctx.lineTo(sx(B.x), sz(B.z)); ctx.stroke();
  }
  ctx.strokeStyle = '#c9b183'; ctx.lineWidth = detailed ? 2.6 : 1.6;
  for (const [a, b] of ROADS) {
    const A = landmark(a), B = landmark(b);
    ctx.beginPath(); ctx.moveTo(sx(A.x), sz(A.z)); ctx.lineTo(sx(B.x), sz(B.z)); ctx.stroke();
  }
  for (let i = 0; i < 30; i++) {                                    // rim hills with snow tips
    const a = i / 30 * Math.PI * 2;
    const x = Math.cos(a) * (WORLD.x - 13), z = Math.sin(a) * (WORLD.z - 11);
    if (x > 98) continue;
    const px = sx(x), py = sz(z), s2 = detailed ? 11 : 7;
    ctx.fillStyle = '#8a8478';
    ctx.beginPath(); ctx.moveTo(px - s2, py + s2 * 0.7); ctx.lineTo(px, py - s2); ctx.lineTo(px + s2, py + s2 * 0.7); ctx.fill();
    ctx.fillStyle = '#f0ece0';
    ctx.beginPath(); ctx.moveTo(px - s2 * 0.34, py - s2 * 0.42); ctx.lineTo(px, py - s2); ctx.lineTo(px + s2 * 0.34, py - s2 * 0.42); ctx.fill();
  }
  const obj = objectivePoint();
  const routeTo = state.route || obj;
  if (routeTo) {                                                    // dashed route via bridge
    ctx.strokeStyle = '#a34d0f'; ctx.lineWidth = detailed ? 4 : 2.6;
    ctx.setLineDash([8, 6]); ctx.beginPath();
    ctx.moveTo(sx(player.x), sz(player.z));
    const crosses = (player.x - riverCenterX(player.z)) * (routeTo.x - riverCenterX(routeTo.z)) < 0;
    if (crosses) ctx.lineTo(sx(valley.bridge.x), sz(valley.bridge.z));
    ctx.lineTo(sx(routeTo.x), sz(routeTo.z)); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const lm of LANDMARKS) {
    ctx.fillStyle = '#f7efdb';
    ctx.beginPath(); ctx.arc(sx(lm.x), sz(lm.z), detailed ? 6.5 : 4.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#6d4c33';
    ctx.beginPath(); ctx.arc(sx(lm.x), sz(lm.z), detailed ? 4.2 : 2.8, 0, 7); ctx.fill();
    if (detailed) {
      ctx.font = '600 16px Georgia, serif'; ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(233,220,188,0.9)'; ctx.lineWidth = 3.5;
      ctx.strokeText(lm.name, sx(lm.x), sz(lm.z) - 11);
      ctx.fillStyle = '#4a3421';
      ctx.fillText(lm.name, sx(lm.x), sz(lm.z) - 11);
    }
  }
  if (detailed) {
    ctx.fillStyle = '#c97e24'; ctx.font = '16px Georgia, serif'; ctx.textAlign = 'center';
    for (const s of SHARDS) if (!s.taken) ctx.fillText('✦', sx(s.x), sz(s.z) + 5);
    // compass rose
    const cx = w - 44, cy = 46;
    ctx.strokeStyle = '#8a6f4d'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, 24, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 17, 0, 7); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, len = i % 2 ? 13 : 22;
      ctx.fillStyle = i === 0 ? '#a34d0f' : '#6d4c33';
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
      ctx.lineTo(cx + Math.sin(a + 0.32) * 5, cy - Math.cos(a + 0.32) * 5);
      ctx.lineTo(cx + Math.sin(a - 0.32) * 5, cy - Math.cos(a - 0.32) * 5);
      ctx.fill();
    }
    ctx.fillStyle = '#4a3421'; ctx.font = 'bold 15px Georgia, serif';
    ctx.fillText('N', cx, cy - 30);
    ctx.font = 'italic 14px Georgia, serif'; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(74,52,33,0.75)';
    ctx.fillText('the Amber Sea', sx(128), sz(58));
  }
  if (obj) {
    ctx.fillStyle = '#a34d0f'; ctx.font = `${detailed ? 24 : 16}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('◆', sx(obj.x), sz(obj.z) + 8);
  }
  ctx.save();                                                       // player arrow
  ctx.translate(sx(player.x), sz(player.z));
  ctx.rotate(Math.atan2(Math.sin(player.yaw), -Math.cos(player.yaw)) + Math.PI);
  ctx.fillStyle = '#8c3b2e';
  ctx.strokeStyle = '#f7efdb'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(-6, 7); ctx.closePath();
  ctx.fill(); ctx.stroke();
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
  const waterCol = mixColor(mixColor(hexColor('#1f5a6b'), hexColor('#3d8a96'), (Math.sin(t * 0.7) + 1) / 2),
                            hexColor('#17333f'), state.night * 0.55);
  b.mat(MAT.WATER);
  for (let z = -WORLD.z; z < WORLD.z; z += 7) {
    const x1 = riverCenterX(z), x2 = riverCenterX(z + 7);
    if (x1 > 112) continue;
    b.quad([x1 - 7.5, WATER_Y, z], [x1 + 7.5, WATER_Y, z], [x2 + 7.5, WATER_Y, z + 7], [x2 - 7.5, WATER_Y, z + 7],
           waterCol, 0, 0.88);
  }
  for (let z = -WORLD.z; z < WORLD.z; z += 7) {          // sky sheen down the channel
    const x1 = riverCenterX(z), x2 = riverCenterX(z + 7);
    if (x1 > 112) continue;
    const sheen = 0.16 + 0.1 * Math.sin(t * 0.9 + z * 0.22);
    b.quad([x1 - 3.4, WATER_Y + 0.03, z], [x1 + 3.4, WATER_Y + 0.03, z],
           [x2 + 3.4, WATER_Y + 0.03, z + 7], [x2 - 3.4, WATER_Y + 0.03, z + 7],
           mixColor(hexColor('#cfe0da'), hexColor('#e0a878'), state.night * 0.55),
           state.night * 0.15, sheen * (1 - state.night * 0.1));
  }
  b.quad([104, WATER_Y, -WORLD.z], [WORLD.x + 60, WATER_Y, -WORLD.z],
         [WORLD.x + 60, WATER_Y, WORLD.z], [104, WATER_Y, WORLD.z], waterCol, 0, 0.9);
  b.mat(0);
  // foam lace along both river banks and the shoreline, breathing with time
  for (let z = -WORLD.z; z < WORLD.z - 6; z += 6) {
    const x1 = riverCenterX(z), x2 = riverCenterX(z + 6);
    if (x1 > 112) continue;
    const foamA = 0.34 + Math.sin(t * 1.3 + z * 0.35) * 0.16;
    for (const side of [-1, 1])
      b.quad([x1 + side * 6.7, WATER_Y + 0.05, z], [x1 + side * 7.6, WATER_Y + 0.05, z],
             [x2 + side * 7.6, WATER_Y + 0.05, z + 6], [x2 + side * 6.7, WATER_Y + 0.05, z + 6],
             hexColor('#eef3ec'), 0, foamA);
  }
  for (let z = -WORLD.z; z < WORLD.z - 8; z += 8) {
    const sx1 = 110 + Math.sin(z * 0.05) * 6, sx2 = 110 + Math.sin((z + 8) * 0.05) * 6;
    b.quad([sx1, WATER_Y + 0.05, z], [sx1 + 2.4, WATER_Y + 0.05, z],
           [sx2 + 2.4, WATER_Y + 0.05, z + 8], [sx2, WATER_Y + 0.05, z + 8],
           hexColor('#eef3ec'), 0, 0.3 + Math.sin(t * 1.1 + z * 0.3) * 0.14);
  }
  // sun sparkle flecks drifting on river and sea
  const sparkRng = mulberry32(4242);
  for (let i = 0; i < 90; i++) {
    const onSea = sparkRng() > 0.55;
    const z = (sparkRng() * 2 - 1) * (WORLD.z - 8);
    const x = onSea ? 112 + sparkRng() * 55 : riverCenterX(z) + (sparkRng() * 2 - 1) * 5.6;
    const tw = Math.sin(t * 2.6 + i * 2.39);
    if (tw < 0.45) continue;
    const sz2 = 0.5 + tw * 0.55;
    b.quad([x - sz2, WATER_Y + 0.07, z], [x + sz2, WATER_Y + 0.07, z],
           [x + sz2 * 0.6, WATER_Y + 0.07, z + 0.32], [x - sz2 * 0.6, WATER_Y + 0.07, z + 0.32],
           hexColor('#fdf3d8'), 0.5, (tw - 0.45) * 0.85 * (1 - state.night * 0.25));
  }
  // waterfall sheet at Greyfall
  const f = landmark('falls');
  const fallsTop = groundY(f.x, f.z) + 10.5;
  for (let i = 0; i < 4; i++) {                          // layered falling sheets
    b.mat(MAT.WATER);
    const off = (i - 1.5) * 1.7, wob = Math.sin(t * 2.4 + i * 1.9) * 0.22;
    b.quad([f.x - 6.5, fallsTop, f.z + off - 0.85], [f.x - 6.5, fallsTop, f.z + off + 0.85],
           [f.x - 0.6 + wob, WATER_Y + 0.35, f.z + off * 1.25 + 0.95],
           [f.x - 0.6 + wob, WATER_Y + 0.35, f.z + off * 1.25 - 0.95],
           hexColor(i % 2 ? '#cfe4e6' : '#aecfd6'), 0, 0.62);
  }
  b.mat(0);
  for (let i = 0; i < 7; i++) {                          // drifting mist at the plunge pool
    const life = (t * 0.22 + i / 7) % 1;
    b.blob(f.x + 1.5 + life * 5, WATER_Y + 0.8 + life * 2.6,
           f.z + Math.sin(i * 2.7 + t * 0.5) * 2.6, 1.1 + life * 2.2,
           hexColor('#e8efec'), 0.62, 0, 0.3 * (1 - life) * (1 - state.night * 0.5), i);
  }
  b.disc(f.x + 2.5, WATER_Y + 0.1, f.z, 4.6, hexColor('#eef3ec'), 0.4, 0.8);
  // mill waterwheel, turning
  const m = landmark('mill'), my = groundY(m.x, m.z);
  const wheelX = m.x + 3.6, wheelY = my + 2.6, wheelZ = m.z + 1.5, spin = t * 0.55;
  b.mat(MAT.WOOD);
  for (const ringX of [wheelX - 0.42, wheelX + 0.42]) {
    let prevPt = null;
    for (let i = 0; i <= 14; i++) {
      const a = spin + i / 14 * Math.PI * 2;
      const pt = [ringX, wheelY + Math.sin(a) * 2.25, wheelZ + Math.cos(a) * 2.25];
      if (prevPt) b.beam(prevPt, pt, 0.11, hexColor(PALETTE.woodDark));
      prevPt = pt;
    }
  }
  for (let i = 0; i < 10; i++) {
    const a = spin + i * Math.PI / 5;
    const py = wheelY + Math.sin(a) * 2.25, pz = wheelZ + Math.cos(a) * 2.25;
    b.box(wheelX, py, pz, 0.48, 0.34, 0.34, hexColor(i % 2 ? PALETTE.wood : '#a97e50'));   // paddles
    b.beam([wheelX, wheelY, wheelZ], [wheelX, py, pz], 0.075, hexColor(PALETTE.timber));  // spokes
  }
  b.beam([wheelX - 1.1, wheelY, wheelZ], [wheelX + 0.7, wheelY, wheelZ], 0.17, hexColor(PALETTE.timber)); // axle
  b.blob(wheelX, wheelY, wheelZ, 0.34, hexColor(PALETTE.woodDark), 0.9, 0, 1, 1);
  b.mat(0);
  for (let i = 0; i < 6; i++) {  // foam where paddles churn the sluice
    const fx = wheelX + Math.sin(t * 2.2 + i * 2.4) * 0.7;
    b.disc(fx, WATER_Y + 0.09, wheelZ + 1.9 + Math.cos(t * 1.7 + i) * 0.8, 0.55, hexColor('#e8f0ee'), 0.55);
  }
  // sailboat bobbing at the dock
  buildSailboat(b, 82, WATER_Y, 14, 0.5 + Math.sin(t * 0.3) * 0.05, Math.sin(t * 0.9) * 0.14);
  // amber shards: floating, spinning, glowing
  for (const s of SHARDS) {
    if (s.taken) continue;
    const y = groundY(s.x, s.z) + 1.7 + Math.sin(t * 2 + s.x) * 0.25;
    const a = t * 1.6 + s.x;
    b.mat(MAT.METAL);
    b.cone(s.x, y - 0.42, s.z, 0.3, 0.88, hexColor('#e8a33d'), 5, 1.1);
    b.cone(s.x, y + 0.46, s.z, 0.22, -0.46, hexColor('#c97e24'), 5, 0.9);
    b.mat(0);
    void a;
  }
  // moonherb sprigs while gathering
  const e = ERRANDS[state.errand];
  if (e && e.gather) for (const h of HERBS) {
    if (h.taken) continue;
    const y = groundY(h.x, h.z);
    b.mat(MAT.FOLIAGE); b.cone(h.x, y, h.z, 0.75, 1.15, hexColor('#9db38a'), 6, 0.55);
    b.mat(MAT.GLASS); b.box(h.x, y + 1.35 + Math.sin(t * 2.4 + h.x) * 0.1, h.z, 0.16, 0.2, 0.16, hexColor('#e8e4da'), 0.6, 1.2);
    b.mat(0);
  }
  // objective marker: bobbing diamond + soft pillar of light
  const obj = objectivePoint();
  if (obj) {
    const oy = groundY(obj.x, obj.z);
    const bobY = oy + 6.4 + Math.sin(t * 2.2) * 0.5;
    b.mat(MAT.METAL);
    b.cone(obj.x, bobY - 0.9, obj.z, 0.65, 1.5, hexColor('#e8a33d'), 4, 1.3);
    b.cone(obj.x, bobY + 0.6, obj.z, 0.5, -0.9, hexColor('#c97e24'), 4, 1.1);
    b.mat(0); b.cylinder(obj.x, oy, obj.z, 0.55, 6.2, hexColor('#f5c877'), 8, 0.55, 0.5);
  }
  // route flag where the player clicked
  if (state.route) {
    const ry = groundY(state.route.x, state.route.z);
    b.mat(MAT.WOOD); b.cylinder(state.route.x, ry, state.route.z, 0.07, 2.6, hexColor(PALETTE.timber), 6);
    b.mat(MAT.CLOTH);
    b.tri([state.route.x, ry + 2.6, state.route.z], [state.route.x + 1.3, ry + 2.3, state.route.z],
          [state.route.x, ry + 2.0, state.route.z], hexColor('#a34d0f'));
    b.mat(0);
  }
  // people
  for (const n of NPCS)
    buildPersonFigure(b, n.x, surfaceY(n.x, n.z), n.z, n.yaw, n.coat, n.hat, n.phase, n.moving, n.style || {});
  buildHorseCart(b, cart.x, surfaceY(cart.x, cart.z) + 0.1, cart.z, cart.yaw, cart.spin, player.riding && player.moving);
  if (player.riding) {
    // hips rest on the bench (bench top = surface + 2.0); seated pose
    // puts thighs forward and boots on the footboard, hands to the reins
    const seatY = surfaceY(cart.x, cart.z) + 1.02;
    buildPersonFigure(b, cart.x + Math.sin(cart.yaw) * 1.05, seatY, cart.z + Math.cos(cart.yaw) * 1.05,
                      player.yaw, '#b85a24', '#e8cf8a', 0, false,
                      { scarf: '#546e7a', hair: '#4e3826', seated: true });
  } else {
    buildPersonFigure(b, player.x, surfaceY(player.x, player.z), player.z,
                      player.yaw, '#b85a24', '#e8cf8a', player.phase, player.moving, { scarf: '#546e7a', hair: '#4e3826' });
  }
  if (state.night > 0.2) {  // warm lamp glow pools
    for (const [lx, lz] of [[valley.bridge.x - 14.5, valley.bridge.z - 4.5],
                            [valley.bridge.x + 14.5, valley.bridge.z + 4.5],
                            [cart.x + Math.sin(cart.yaw) * 1.7, cart.z + Math.cos(cart.yaw) * 1.7]]) {
      b.blob(lx, groundY(lx, lz) + 3.1, lz, 1.5, hexColor('#ffca7a'), 0.8, 0.6, 0.06 * state.night, 3);
      b.disc(lx, groundY(lx, lz) + 0.12, lz, 3.4, hexColor('#e8b96a'), 0.2 * state.night);
    }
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
    const mx = player.x - 420, my2 = 560, mz = player.z - 390;
    b.blob(mx, my2, mz, 13, hexColor('#e8e2d0'), 0.96, 0.55, 1, 3);
  }
  // drifting clouds: clustered soft puffs with warm-lit tops
  for (let i = 0; i < 12; i++) {
    const ca = i * 2.4 + t * 0.004, cr = 340 + (i % 4) * 45;
    const cx = player.x + Math.cos(ca) * cr;
    const cz = player.z + Math.sin(ca) * cr, cy = 150 + (i % 3) * 30;
    const cloud = mixColor(hexColor('#fdf3dc'), hexColor('#3a4050'), state.night * 0.85);
    const shade = mixColor(hexColor('#e3d9c4'), hexColor('#2e3442'), state.night * 0.85);
    const s2 = 1.25 + (i % 4) * 0.3;
    b.blob(cx, cy, cz, 15 * s2, cloud, 0.18, 0.5, 0.96, i * 2);
    b.blob(cx + 12 * s2, cy - 1.6, cz + 3, 9.6 * s2, shade, 0.2, 0.42, 0.96, i * 3);
    b.blob(cx - 11 * s2, cy - 1.2, cz - 2, 8.8 * s2, cloud, 0.2, 0.5, 0.96, i * 5);
    b.blob(cx + 3 * s2, cy + 3.8, cz - 1, 8.2 * s2, cloud, 0.24, 0.55, 0.96, i * 7);
    b.blob(cx - 4 * s2, cy + 2.6, cz + 2, 6.4 * s2, shade, 0.22, 0.45, 0.96, i * 11);
  }
  // chimney smoke: soft puffs rising and drifting east
  for (const ch of CHIMNEYS) {
    if (Math.hypot(ch.x - player.x, ch.z - player.z) > 150) continue;
    for (let i = 0; i < 3; i++) {
      const life = (t * 0.16 + i / 3 + (ch.x * 0.37 % 1)) % 1;
      const px = ch.x + life * 5.5 + Math.sin(t * 0.9 + i * 2 + ch.z) * 0.5;
      const py = ch.y + life * 7.5;
      const pz = ch.z + life * 1.6;
      const smokeCol = mixColor(hexColor('#e8e2d4'), hexColor('#565e6e'), state.night * 0.8);
      b.blob(px, py, pz, 0.3 + life * 0.7, smokeCol, 0.78, 0, 0.07 * (1 - life), i + ch.x);
    }
  }
  if (state.night > 0.35) {                              // fireflies over the meadows
    const ff = mulberry32(31337);
    for (let i = 0; i < 46; i++) {
      const bx = player.x + (ff() * 2 - 1) * 42, bz = player.z + (ff() * 2 - 1) * 42;
      const by = groundY(bx, bz) + 0.9 + ff() * 1.8 + Math.sin(t * 1.7 + i * 2.3) * 0.35;
      const tw = Math.sin(t * 2.8 + i * 3.7);
      if (tw < 0.25) continue;
      b.blob(bx + Math.sin(t * 0.9 + i) * 0.8, by, bz, 0.09, hexColor('#ffe9a0'), 0.9, 1.6,
             state.night * tw * 0.95, i);
    }
  }
  // swallows circling the valley, wings flapping
  if (state.night < 0.6) for (let i = 0; i < 7; i++) {
    const a = t * 0.14 + i * 0.9;
    const bx = player.x * 0.5 + Math.cos(a) * (46 + i * 7);
    const bz = player.z * 0.5 + Math.sin(a) * (38 + i * 6);
    const by = 34 + Math.sin(t * 0.8 + i * 1.7) * 3.5 + i;
    const flap = Math.sin(t * 9 + i * 2.1) * 0.55;
    const heading = a + Math.PI / 2;
    const fx = Math.cos(heading), fz = Math.sin(heading);
    const rx = -fz, rz = fx;
    const bird = hexColor('#3d3630');
    b.tri([bx + fx * 0.85, by, bz + fz * 0.85],
          [bx + rx * 1.5, by + flap, bz + rz * 1.5],
          [bx - fx * 0.55, by, bz - fz * 0.55], bird, 0, 0.92);
    b.tri([bx + fx * 0.85, by, bz + fz * 0.85],
          [bx - fx * 0.55, by, bz - fz * 0.55],
          [bx - rx * 1.5, by + flap, bz - rz * 1.5], bird, 0, 0.92);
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
const DAY = {   // golden hour: amber horizon, clear blue zenith, warm haze
  sky: hexColor('#8fb8c9'), fog: hexColor('#d9e0c2'), sun: [-0.72, 0.5, 0.34],
  sunCol: [1.22, 0.92, 0.58], skyCol: [0.5, 0.58, 0.64], groundCol: [0.34, 0.34, 0.2],
  horizon: hexColor('#f3cd96'), zenith: hexColor('#1f5f9e'),
};
const NIGHT = {   // blue-hour twilight: dark blue-green land, amber dusk band
  sky: hexColor('#232e47'), fog: hexColor('#333f55'), sun: [-0.5, 0.75, -0.45],
  sunCol: [0.36, 0.44, 0.64], skyCol: [0.22, 0.28, 0.42], groundCol: [0.11, 0.13, 0.16],
  horizon: hexColor('#96644c'), zenith: hexColor('#16263f'),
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
    110 - 42 * n, 1250 - 460 * n, n);
  const eye = cameraEye();
  const target = [player.x, groundY(player.x, player.z) + 2.4, player.z];
  const vp = mat4Multiply(mat4Perspective(0.62, aspect, 0.5, 900), mat4LookAt(eye, target, [0, 1, 0]));
  const dyn = buildDynamicMesh().build(gl);
  const sunDir = [lerp(DAY.sun[0], NIGHT.sun[0], n), lerp(DAY.sun[1], NIGHT.sun[1], n), lerp(DAY.sun[2], NIGHT.sun[2], n)];
  renderer.renderShadowMap([staticMesh, dyn],
    [player.x, groundY(player.x, player.z), player.z], sunDir, 78);
  renderer.setShadowStrength(0.7 * (1 - n * 0.55));
  renderer.setTime(state.time);
  renderer.resize();
  renderer.setSky(eye, lerpColor(DAY.horizon, NIGHT.horizon, n),
                  lerpColor(DAY.zenith, NIGHT.zenith, n));
  renderer.draw(skyMesh, vp, mat4Translate(eye[0], 0, eye[2]), false, true);
  renderer.draw(staticMesh, vp, mat4Identity());
  renderer.draw(dyn, vp, mat4Identity(), true);
  renderer.dispose(dyn);
  if (!window.__shotFrozen) requestAnimationFrame(frame);
}

/* ---------- screenshot staging (?shot=cover|map|night|quest) ---------- */
function stageShot(name) {
  document.getElementById('help').style.display = 'none';
  document.getElementById('prompt').style.display = 'none';
  const q = new URLSearchParams(location.search);
  if (name === 'cover') {
    // On the farm road south of Emberwick, looking north-west across the
    // town to the mill, the falls and the snow peaks; cart in the foreground.
    player.x = valley.bridge.x - 15.5; player.z = valley.bridge.z + 2.6; player.yaw = 1.95;
    cart.x = valley.bridge.x - 18.6; cart.z = valley.bridge.z - 0.6; cart.yaw = 1.7;
    camera.yaw = 2.3; camera.pitch = 0.105; camera.dist = 28.5;
    state.route = { x: landmark('mill').x, z: landmark('mill').z };
  } else if (name === 'map') {
    player.x = valley.bridge.x - 17; player.z = valley.bridge.z + 3.4; player.yaw = 1.85;
    cart.x = valley.bridge.x - 20.5; cart.z = valley.bridge.z + 0.5; cart.yaw = 1.62;
    camera.yaw = 2.42; camera.pitch = 0.2; camera.dist = 34;
    state.route = { x: landmark('lighthouse').x, z: landmark('lighthouse').z };
    toggleMap();
  } else if (name === 'night') {
    // Twilight crossing: cart mid-bridge, lamps lit, lighthouse beam sweeping.
    state.night = state.nightTarget = 0.88;
    document.getElementById('daynight').textContent = '☾ Night';
    player.x = valley.bridge.x - 2; player.z = valley.bridge.z; player.yaw = Math.PI / 2;
    player.riding = true;
    cart.x = player.x; cart.z = player.z; cart.yaw = player.yaw;
    camera.yaw = -2.44; camera.pitch = 0.18; camera.dist = 24;
    state.errand = 3; refreshQuestCard();
  } else if (name === 'quest') {
    state.errand = 1; state.herbs = 2;
    HERBS[0].taken = HERBS[1].taken = true;
    const wren = NPCS[2];
    wren.x = landmark('camp').x + 1.5; wren.z = landmark('camp').z + 6.5; wren.tx = wren.x; wren.tz = wren.z;
    player.x = wren.x + 3.4; player.z = wren.z + 3.8;
    player.yaw = Math.atan2(wren.x - player.x, wren.z - player.z);
    wren.yaw = Math.atan2(player.x - wren.x, player.z - wren.z);
    camera.yaw = player.yaw + Math.PI + 0.62; camera.pitch = 0.22; camera.dist = 14.5;
    state.dialogue = { name: wren.name, lines: ['Two sprigs already — the damp hollows are generous today. One more, courier, and the tincture is yours.'], i: 0, completes: false };
    showDialogue(); refreshQuestCard();
    state.place = "Herbalist's Camp"; state.placeTimer = 3;
    document.getElementById('place-banner').textContent = "Herbalist's Camp";
  } else if (name === 'free') {   // iteration helper: ?shot=free&x=&z=&yaw=&pitch=&dist=&pyaw=&night=&ride=1
    player.x = parseFloat(q.get('x') || -44); player.z = parseFloat(q.get('z') || 52);
    player.yaw = parseFloat(q.get('pyaw') || -2.25);
    cart.x = player.x - 3.5; cart.z = player.z - 4.5; cart.yaw = player.yaw;
    if (q.get('ride')) { player.riding = true; cart.x = player.x; cart.z = player.z; cart.yaw = player.yaw; }
    camera.yaw = parseFloat(q.get('yaw') || 0.95);
    camera.pitch = parseFloat(q.get('pitch') || 0.24);
    camera.dist = parseFloat(q.get('dist') || 30);
    const nn = parseFloat(q.get('night') || 0);
    state.night = state.nightTarget = nn;
    if (nn > 0.5) document.getElementById('daynight').textContent = '☾ Night';
  }
  drawMinimap();
}
refreshQuestCard();
drawMinimap();
const shot = new URLSearchParams(location.search).get('shot');
if (shot) { stageShot(shot); state.time = 14.2; window.__shotFrozen = true; }
if (shot) frame(performance.now()); else requestAnimationFrame(frame);

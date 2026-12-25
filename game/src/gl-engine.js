// Amber Vale 3D — a small hand-written WebGL1 engine: flat-shaded low-poly
// meshes, one directional sun, fog, and a glow channel for lamps and windows.
// No libraries, no network: everything the valley needs is built in code.
'use strict';

/* ---------- tiny mat4 helpers (column-major, like WebGL expects) ---------- */
function mat4Identity() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
function mat4Multiply(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function mat4Perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
  return [f / aspect,0,0,0, 0,f,0,0, 0,0,(far + near) * nf,-1, 0,0,2 * far * near * nf,0];
}
function mat4LookAt(eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
}
function mat4Translate(x, y, z) { const m = mat4Identity(); m[12] = x; m[13] = y; m[14] = z; return m; }
function mat4RotateY(a) { const c = Math.cos(a), s = Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; }
function mat4RotateX(a) { const c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; }
function mat4RotateZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; }
function mat4Scale(x, y, z) { return [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1]; }

/* ---------- mesh builder: push flat-shaded triangles with colour + glow ---------- */
function hexColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function shadeColor(hex, f) { const c = hexColor(hex); return [c[0] * f, c[1] * f, c[2] * f]; }
function mixColor(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

/* Procedural material ids — the fragment shader paints grain, seams and
   speckle per material, so flat low-poly faces read as wood, stone, tile… */
const MAT = { PLAIN: 0, WOOD: 1, STONE: 2, TILE: 3, THATCH: 4, PLASTER: 5,
              DIRT: 6, GROUND: 7, FOLIAGE: 8, WATER: 9, CLOTH: 10, LEATHER: 11,
              METAL: 12, ROCK: 13, SAND: 14, SNOW: 15, BARK: 16, GLASS: 17, HAIR: 18, CANVAS: 19 };

class MeshBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.glow = []; this.alpha = [];
                  this.matArr = []; this.curMat = 0; }
  mat(m) { this.curMat = m; return this; }
  tri(a, b, c, color, glow = 0, alpha = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]); this.glow.push(glow); this.alpha.push(alpha);
      this.matArr.push(this.curMat);
    }
  }
  quad(a, b, c, d, color, glow = 0, alpha = 1) { this.tri(a, b, c, color, glow, alpha); this.tri(a, c, d, color, glow, alpha); }
  // Triangle with a colour per vertex — smooth terrain/path blending.
  triC(a, b, c, ca, cb, cc, glow = 0) {
    const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2];
    const vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2];
    let nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    const l = Math.hypot(nx,ny,nz)||1; nx/=l; ny/=l; nz/=l;
    [[a,ca],[b,cb],[c,cc]].forEach(([p,col])=>{
      this.pos.push(p[0],p[1],p[2]); this.nor.push(nx,ny,nz);
      this.col.push(col[0],col[1],col[2]); this.glow.push(glow); this.alpha.push(1);
      this.matArr.push(this.curMat);
    });
  }
  // One grass blade: a bent tapered triangle, drawn both windings.
  blade(x, y, z, h, lean, yaw, color) {
    const dx = Math.sin(yaw), dz = Math.cos(yaw), px = dz*0.09, pz = -dx*0.09;
    const a=[x-px,y,z-pz], b=[x+px,y,z+pz], tip=[x+dx*lean, y+h, z+dz*lean];
    this.tri(a,b,tip,color); this.tri(b,a,tip,shadeColorArr(color,0.9));
  }
  // Axis-aligned box centred at (x,y,z) with half extents, optional yaw.
  box(x, y, z, hx, hy, hz, color, yaw = 0, glow = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (dx, dy, dz) => [x + dx * c + dz * s, y + dy, z - dx * s + dz * c];
    const v = [
      P(-hx,-hy,-hz), P(hx,-hy,-hz), P(hx,hy,-hz), P(-hx,hy,-hz),
      P(-hx,-hy,hz), P(hx,-hy,hz), P(hx,hy,hz), P(-hx,hy,hz)];
    const f = [[0,1,2,3],[5,4,7,6],[4,0,3,7],[1,5,6,2],[3,2,6,7],[4,5,1,0]];
    const tone = [0.82, 0.9, 0.86, 0.95, 1.05, 0.6];
    f.forEach((face, i) => {
      const col = [color[0] * tone[i], color[1] * tone[i], color[2] * tone[i]];
      this.quad(v[face[0]], v[face[1]], v[face[2]], v[face[3]], col, glow);
    });
  }
  // Gabled roof prism: ridge along local x, sitting on y, half extents hx/hz, height h.
  roof(x, y, z, hx, h, hz, color, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (dx, dy, dz) => [x + dx * c + dz * s, y + dy, z - dx * s + dz * c];
    const a = P(-hx,0,-hz), b = P(hx,0,-hz), d = P(hx,0,hz), e = P(-hx,0,hz);
    const r1 = P(-hx,h,0), r2 = P(hx,h,0);
    this.quad(a, b, r2, r1, shadeColorArr(color, 0.92));
    this.quad(d, e, r1, r2, shadeColorArr(color, 1.04));
    this.tri(e, a, r1, shadeColorArr(color, 0.8));
    this.tri(b, d, r2, shadeColorArr(color, 0.86));
  }
  cone(x, y, z, r, h, color, sides = 7, glow = 0) {
    const apex = [x, y + h, z];
    for (let i = 0; i < sides; i++) {
      const a1 = (i / sides) * Math.PI * 2, a2 = ((i + 1) / sides) * Math.PI * 2;
      const tone = 0.88 + 0.16 * ((i * 37) % 5) / 4;
      this.tri([x + Math.cos(a1) * r, y, z + Math.sin(a1) * r],
               [x + Math.cos(a2) * r, y, z + Math.sin(a2) * r], apex,
               shadeColorArr(color, tone), glow);
    }
  }
  cylinder(x, y, z, r, h, color, sides = 9, rTop = null, glow = 0) {
    const rt = rTop === null ? r : rTop;
    for (let i = 0; i < sides; i++) {
      const a1 = (i / sides) * Math.PI * 2, a2 = ((i + 1) / sides) * Math.PI * 2;
      const tone = 0.86 + 0.2 * ((i * 53) % 5) / 4;
      this.quad([x + Math.cos(a1) * r, y, z + Math.sin(a1) * r],
                [x + Math.cos(a2) * r, y, z + Math.sin(a2) * r],
                [x + Math.cos(a2) * rt, y + h, z + Math.sin(a2) * rt],
                [x + Math.cos(a1) * rt, y + h, z + Math.sin(a1) * rt],
                shadeColorArr(color, tone), glow);
    }
    // top cap
    for (let i = 0; i < sides; i++) {
      const a1 = (i / sides) * Math.PI * 2, a2 = ((i + 1) / sides) * Math.PI * 2;
      this.tri([x, y + h, z], [x + Math.cos(a1) * rt, y + h, z + Math.sin(a1) * rt],
               [x + Math.cos(a2) * rt, y + h, z + Math.sin(a2) * rt], shadeColorArr(color, 1.05), glow);
    }
  }
  // Square beam between two points — limbs, rails, spokes, branches, braces.
  beam(a, b, w, color, glow = 0, alpha = 1) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
    const ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [ref[1] * d[2] - ref[2] * d[1], ref[2] * d[0] - ref[0] * d[2], ref[0] * d[1] - ref[1] * d[0]];
    const ul = Math.hypot(...u) || 1; u = u.map((n) => n / ul);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const corner = (p, su, sv) => [p[0] + (u[0] * su + v[0] * sv) * w,
                                   p[1] + (u[1] * su + v[1] * sv) * w,
                                   p[2] + (u[2] * su + v[2] * sv) * w];
    const A = [corner(a,1,1), corner(a,-1,1), corner(a,-1,-1), corner(a,1,-1)];
    const B = [corner(b,1,1), corner(b,-1,1), corner(b,-1,-1), corner(b,1,-1)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(A[i], A[j], B[j], B[i], shadeColorArr(color, 0.88 + i * 0.06), glow, alpha);
    }
    this.quad(B[0], B[1], B[2], B[3], shadeColorArr(color, 1.02), glow, alpha);
  }
  // Squashed low-poly sphere — tree canopies, heads, sacks, clouds, rocks.
  blob(x, y, z, r, color, squash = 0.82, glow = 0, alpha = 1, seed = 0) {
    const rings = 5, segs = 8;
    const pt = (ri, si) => {
      const phi = (ri / rings) * Math.PI;
      const th = (si / segs) * Math.PI * 2 + seed;
      const wob = 1 + Math.sin(seed * 7 + ri * 3.1 + si * 1.7) * 0.07;
      return [x + Math.sin(phi) * Math.cos(th) * r * wob,
              y + Math.cos(phi) * r * squash,
              z + Math.sin(phi) * Math.sin(th) * r * wob];
    };
    for (let ri = 0; ri < rings; ri++) for (let si = 0; si < segs; si++) {
      const tone = 0.82 + (ri / rings) * 0.3 + ((si * 29 + ri * 13) % 5) * 0.03;
      const col = shadeColorArr(color, tone);
      if (ri === 0) this.tri(pt(0, si), pt(1, si + 1), pt(1, si), col, glow, alpha);
      else if (ri === rings - 1) this.tri(pt(ri, si), pt(ri + 1, si), pt(ri, si + 1), col, glow, alpha);
      else this.quad(pt(ri, si), pt(ri, si + 1), pt(ri + 1, si + 1), pt(ri + 1, si), col, glow, alpha);
    }
  }
  // Ellipsoid with yaw + pitch — heads, torsos, horse bodies, muzzles.
  // pitch > 0 tips the top of the ellipsoid toward local +z (forward).
  ellipsoid(x, y, z, rx, ry, rz, color, yaw = 0, pitch = 0, seed = 0) {
    const rings = 7, segs = 10;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const pt = (ri, si) => {
      const phi = (ri / rings) * Math.PI;
      const th = (si / segs) * Math.PI * 2 + seed * 0.7;
      let lx = Math.sin(phi) * Math.cos(th) * rx;
      let ly = Math.cos(phi) * ry;
      let lz = Math.sin(phi) * Math.sin(th) * rz;
      const py = ly * cp - lz * sp, pz = ly * sp + lz * cp; ly = py; lz = pz;
      return [x + lx * cy + lz * sy, y + ly, z - lx * sy + lz * cy];
    };
    for (let ri = 0; ri < rings; ri++) for (let si = 0; si < segs; si++) {
      const tone = 0.84 + (ri / rings) * 0.26 + ((si * 29 + ri * 13) % 5) * 0.02;
      const col = shadeColorArr(color, tone);
      if (ri === 0) this.tri(pt(0, si), pt(1, si + 1), pt(1, si), col);
      else if (ri === rings - 1) this.tri(pt(ri, si), pt(ri + 1, si), pt(ri, si + 1), col);
      else this.quad(pt(ri, si), pt(ri, si + 1), pt(ri + 1, si + 1), pt(ri + 1, si), col);
    }
  }
  // Tapered round limb between two points — arms, legs, necks, tails.
  limb(a, b, r1, r2, color, sides = 8) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
    const ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [ref[1] * d[2] - ref[2] * d[1], ref[2] * d[0] - ref[0] * d[2], ref[0] * d[1] - ref[1] * d[0]];
    const ul = Math.hypot(...u) || 1; u = u.map((n) => n / ul);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const ring = (p, r, i) => {
      const t = i / sides * Math.PI * 2, co = Math.cos(t) * r, si = Math.sin(t) * r;
      return [p[0] + u[0] * co + v[0] * si, p[1] + u[1] * co + v[1] * si, p[2] + u[2] * co + v[2] * si];
    };
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(ring(a, r1, i), ring(a, r1, j), ring(b, r2, j), ring(b, r2, i),
                shadeColorArr(color, 0.86 + (i % 4) * 0.07));
      this.tri(b, ring(b, r2, j), ring(b, r2, i), shadeColorArr(color, 1.0));
    }
  }
  // Elliptical lathe around Y — skirts, coat flares, hat brims.
  // profile: [[radius, dy], ...] bottom to top; scaleZ squashes depth.
  lathe(x, y, z, profile, color, yaw = 0, scaleZ = 0.82, sides = 12, cap = true) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const pt = (pi, si) => {
      const [r, dy] = profile[pi];
      const t = si / sides * Math.PI * 2;
      const lx = Math.cos(t) * r, lz = Math.sin(t) * r * scaleZ;
      return [x + lx * cy + lz * sy, y + dy, z - lx * sy + lz * cy];
    };
    for (let pi = 0; pi < profile.length - 1; pi++) for (let si = 0; si < sides; si++) {
      const sj = (si + 1) % sides;
      this.quad(pt(pi, si), pt(pi, sj), pt(pi + 1, sj), pt(pi + 1, si),
                shadeColorArr(color, 0.9 + (si % 5) * 0.02 + pi * 0.015));
    }
    const top = profile[profile.length - 1];
    if (cap) for (let si = 0; si < sides; si++)
      this.tri([x, y + top[1], z], pt(profile.length - 1, si), pt(profile.length - 1, (si + 1) % sides),
               shadeColorArr(color, 1.04));
  }
  // Flat ground disc — soft blob shadows and worn-earth patches.
  disc(x, y, z, r, color, alpha = 1, squashZ = 1) {
    const segs = 12;
    for (let i = 0; i < segs; i++) {
      const a1 = i / segs * Math.PI * 2, a2 = (i + 1) / segs * Math.PI * 2;
      this.tri([x, y, z],
               [x + Math.cos(a2) * r, y, z + Math.sin(a2) * r * squashZ],
               [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r * squashZ], color, 0, alpha);
    }
  }
  build(gl) {
    const make = (arr) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      return buf;
    };
    return { pos: make(this.pos), nor: make(this.nor), col: make(this.col),
             glow: make(this.glow), alpha: make(this.alpha), mat: make(this.matArr),
             count: this.pos.length / 3 };
  }
}
function shadeColorArr(c, f) { return [Math.min(1, c[0] * f), Math.min(1, c[1] * f), Math.min(1, c[2] * f)]; }

/* ---------- renderer ---------- */
class ValleyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    const vs = `
      attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol;
      attribute float aGlow; attribute float aAlpha; attribute float aMat;
      uniform mat4 uMVP; uniform mat4 uModel;
      varying vec3 vCol; varying vec3 vNor; varying float vGlow; varying float vAlpha; varying float vDepth; varying vec3 vWorld; varying vec2 vClip; varying vec3 vLocal; varying float vMat;
      void main() {
        vec4 wp = uModel * vec4(aPos, 1.0);
        gl_Position = uMVP * wp;
        vNor = mat3(uModel) * aNor; vCol = aCol; vGlow = aGlow; vAlpha = aAlpha;
        vDepth = gl_Position.w; vWorld = wp.xyz; vClip = gl_Position.xy / gl_Position.w; vLocal = aPos; vMat = aMat;
      }`;
    const fs = `
      precision mediump float;
      varying vec3 vCol; varying vec3 vNor; varying float vGlow; varying float vAlpha; varying float vDepth; varying vec3 vWorld; varying vec2 vClip; varying vec3 vLocal; varying float vMat;
      uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uGroundCol;
      uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar; uniform float uNight;
      uniform mat4 uLightVP; uniform sampler2D uShadowMap; uniform float uShadowStrength;
      uniform float uSky; uniform vec3 uCamPos; uniform vec3 uHorizonCol; uniform vec3 uZenithCol; uniform float uTime;

      /* ---- procedural materials: value noise painted in object space ---- */
      float hash21(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
                   mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.13) * 0.28 + vnoise(p * 4.41) * 0.17; }
      // Paints grain/seams/speckle for the material; also yields specular params.
      vec3 applyMaterial(vec3 base, float mat, vec3 p, vec3 n, float fade,
                         out float specPow, out float specAmt) {
        specPow = 24.0; specAmt = 0.0;
        vec3 an = abs(n);
        vec2 uv = an.y >= an.x && an.y >= an.z ? p.xz : (an.x >= an.z ? p.zy : p.xy);
        float m = mat + 0.5;
        vec3 col = base;
        if (m < 1.0) {                                   // plain: whisper of grain
          col *= 0.97 + fbm(uv * 2.6) * 0.06 * fade;
        } else if (m < 2.0) {                            // wood: planks + grain streaks
          float plank = floor(uv.x / 0.58);
          float seam = smoothstep(0.0, 0.045, abs(fract(uv.x / 0.58) - 0.5) * 0.58);
          float grain = vnoise(vec2(uv.x * 26.0, uv.y * 1.6)) * 0.6
                      + vnoise(vec2(uv.x * 7.0 + plank * 3.1, uv.y * 0.8)) * 0.4;
          col *= mix(1.0, (0.82 + grain * 0.3) * (0.72 + seam * 0.28)
                     * (0.92 + hash21(vec2(plank, 7.0)) * 0.16), fade);
          specPow = 30.0; specAmt = 0.05;
        } else if (m < 3.0) {                            // stone / brick courses
          float rowH = 0.44, colW = 0.92;
          float row = floor(uv.y / rowH);
          float off = mod(row, 2.0) * 0.5;
          vec2 cell = vec2(floor(uv.x / colW + off), row);
          vec2 f = vec2(fract(uv.x / colW + off), fract(uv.y / rowH));
          float mortar = smoothstep(0.0, 0.07, min(min(f.x, 1.0 - f.x) * colW, min(f.y, 1.0 - f.y) * rowH));
          float tint = 0.86 + hash21(cell) * 0.26;
          float rough = fbm(uv * 5.0) * 0.16;
          col *= mix(1.0, tint * (0.62 + mortar * 0.38) * (0.94 + rough), fade);
        } else if (m < 4.0) {                            // roof tiles: rows + scallops
          float rowH = 0.4, colW = 0.36;
          float row = floor(uv.y / rowH);
          float off = mod(row, 2.0) * 0.5;
          vec2 cell = vec2(floor(uv.x / colW + off), row);
          float fy = fract(uv.y / rowH);
          float fx = fract(uv.x / colW + off);
          float lip = smoothstep(0.0, 0.16, fy) * (1.0 - smoothstep(0.82, 1.0, fy) * 0.55);
          float curve = 0.86 + sin(fx * 3.14159) * 0.2;
          col *= mix(1.0, (0.6 + lip * 0.48) * curve * (0.9 + hash21(cell) * 0.2), fade);
          specPow = 36.0; specAmt = 0.07;
        } else if (m < 5.0) {                            // thatch / straw: combed streaks
          float streak = vnoise(vec2(uv.x * 34.0, uv.y * 2.2)) * 0.65
                       + vnoise(vec2(uv.x * 11.0, uv.y * 1.1)) * 0.35;
          float band = 0.92 + sin(uv.y * 7.0 + streak * 2.0) * 0.08;
          col *= mix(1.0, (0.78 + streak * 0.42) * band, fade);
        } else if (m < 6.0) {                            // plaster: limewash mottle
          float mot = fbm(uv * 1.5);
          float stain = smoothstep(0.62, 0.85, fbm(uv * 0.55 + 9.0)) * 0.12;
          col *= mix(1.0, 0.93 + mot * 0.13 - stain, fade);
          col = mix(col, col * vec3(1.03, 0.98, 0.9), stain * fade);
        } else if (m < 7.0) {                            // dirt path: grit + pebbles
          float grit = hash21(floor(uv * 14.0));
          float peb = smoothstep(0.86, 0.97, vnoise(uv * 6.0));
          col *= mix(1.0, 0.86 + fbm(uv * 2.4) * 0.26 + grit * 0.1 + peb * 0.22, fade);
        } else if (m < 8.0) {                            // ground: meadow detail
          vec2 g = p.xz;
          float patch = fbm(g * 0.16);
          float tuft = vnoise(g * 3.4) * 0.6 + vnoise(g * 9.0) * 0.4;
          float dry = smoothstep(0.6, 0.85, fbm(g * 0.07 + 4.0));
          col *= mix(1.0, 0.9 + patch * 0.18 + (tuft - 0.5) * 0.13, fade);
          col = mix(col, col * vec3(1.14, 1.05, 0.72), dry * 0.2 * fade);
          // crop rows where the vertex colour is golden field
          float golden = smoothstep(0.42, 0.58, base.r) * smoothstep(0.36, 0.48, base.r - base.b);
          float rows = 0.9 + sin((g.x * 0.8 + g.y * 0.35) * 5.2) * 0.1;
          col *= mix(1.0, rows, golden * fade);
          float speck = step(0.986, hash21(floor(g * 9.0)));
          col = mix(col, vec3(0.85, 0.86, 0.62), speck * 0.13 * fade * (1.0 - golden));
          // wooded rim: dark canopy clumps climb the high ground
          float forest = smoothstep(7.5, 12.0, p.y);
          float canopy = fbm(g * 0.5);
          col = mix(col, col * vec3(0.5, 0.7, 0.48) * (0.72 + canopy * 0.75),
                    forest * 0.8 * fade);
        } else if (m < 9.0) {                            // foliage: leaf-cluster depth
          float clump = fbm(uv * 2.0 + p.y * 0.7);
          float leaf = vnoise(uv * 11.0) * 0.6 + vnoise(uv * 23.0) * 0.4;
          col *= mix(1.0, 0.7 + clump * 0.5 + (leaf - 0.5) * 0.26, fade);
          col = mix(col, col * vec3(1.1, 1.06, 0.8), smoothstep(0.55, 0.9, clump) * 0.4 * fade);
          specPow = 18.0; specAmt = 0.04;
        } else if (m < 10.0) {                           // water: moving ripple light
          vec2 w = p.xz;
          float rip = vnoise(w * 0.9 + vec2(uTime * 0.35, uTime * 0.22)) * 0.6
                    + vnoise(w * 2.6 - vec2(uTime * 0.5, 0.0)) * 0.4;
          col = mix(col * 0.95, col * 1.3 + vec3(0.05, 0.08, 0.08), rip * fade);
          specPow = 68.0; specAmt = 0.85;
        } else if (m < 11.0) {                           // cloth: weave + soft folds
          float weave = sin(uv.x * 110.0) * sin(uv.y * 110.0) * 0.035;
          col *= mix(1.0, 0.94 + fbm(uv * 3.0) * 0.11 + weave, fade);
        } else if (m < 12.0) {                           // leather: mottle + creases
          float mot = fbm(uv * 4.5);
          float crease = smoothstep(0.48, 0.5, abs(vnoise(uv * 2.2) - 0.5)) * 0.08;
          col *= mix(1.0, 0.92 + mot * 0.16 - crease, fade);
          specPow = 42.0; specAmt = 0.14;
        } else if (m < 13.0) {                           // metal: brushed + glint
          float brush = vnoise(vec2(uv.x * 60.0, uv.y * 3.0));
          col *= mix(1.0, 0.9 + brush * 0.18, fade);
          specPow = 70.0; specAmt = 0.5;
        } else if (m < 14.0) {                           // rock: strata + cracks
          float strata = sin(p.y * 2.6 + fbm(uv * 1.2) * 5.0) * 0.07;
          float crack = smoothstep(0.47, 0.5, abs(fbm(uv * 1.8 + 3.0) - 0.5));
          col *= mix(1.0, (0.84 + fbm(uv * 3.2) * 0.3 + strata) * (0.82 + crack * 0.18), fade);
        } else if (m < 15.0) {                           // sand: ripple + sparkle
          float rip = sin((uv.x + uv.y) * 9.0 + fbm(uv * 1.4) * 4.0) * 0.05;
          col *= mix(1.0, 0.94 + rip + hash21(floor(uv * 26.0)) * 0.09, fade);
          specPow = 60.0; specAmt = 0.08;
        } else if (m < 16.0) {                           // snow: blue shadow + glints
          col *= mix(1.0, 0.96 + fbm(uv * 2.0) * 0.07, fade);
          float glint = step(0.992, hash21(floor(uv * 30.0)));
          col += vec3(0.25) * glint * fade;
          specPow = 80.0; specAmt = 0.22;
        } else if (m < 17.0) {                           // bark: vertical fissures
          float fiss = vnoise(vec2(uv.x * 16.0, uv.y * 1.4));
          float deep = smoothstep(0.35, 0.15, fiss) * 0.3;
          col *= mix(1.0, 0.8 + fiss * 0.38 - deep, fade);
        } else if (m < 18.0) {                           // glass: calm sheen
          col *= mix(1.0, 0.96 + uv.y * 0.05, fade);
          specPow = 110.0; specAmt = 0.65;
        } else if (m < 19.0) {                           // hair / fur streaks
          float streak = vnoise(vec2(uv.x * 30.0, uv.y * 2.0));
          col *= mix(1.0, 0.84 + streak * 0.3, fade);
          specPow = 40.0; specAmt = 0.1;
        } else {                                         // tent canvas: sewn panels + folds
          float weave = sin(uv.x * 130.0) * sin(uv.y * 130.0) * 0.03;
          float px = fract(uv.x / 0.85);
          float seamX = smoothstep(0.0, 0.04, min(px, 1.0 - px) * 0.85);
          float py = fract(uv.y / 1.15);
          float seamY = smoothstep(0.0, 0.035, min(py, 1.0 - py) * 1.15);
          float fold = sin(uv.x * 6.5 + fbm(uv * 1.5) * 4.5) * 0.5 + 0.5;
          float grime = smoothstep(0.55, 0.9, fbm(uv * 0.8 + 5.0)) * 0.1;
          col *= mix(1.0, (0.84 + seamX * 0.16) * (0.92 + seamY * 0.08)
                     * (0.9 + fold * 0.13) * (0.94 + fbm(uv * 3.0) * 0.1) - grime + weave, fade);
        }
        return col;
      }
      void main() {
        if (uSky > 0.5) {
          vec3 dir = normalize(vLocal);
          float t = pow(clamp(dir.y * 2.6, 0.0, 1.0), 0.52);
          vec3 col = mix(uHorizonCol, uZenithCol, t);
          float sunAmt = pow(clamp(dot(dir, normalize(uSunDir)), 0.0, 1.0), 42.0);
          col += uSunCol * sunAmt * (1.0 - uNight * 0.92) * 0.5;
          float haze = pow(1.0 - clamp(dir.y, 0.0, 1.0), 6.0);
          col = mix(col, uFogCol, haze * 0.16);
          float slum = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(slum), col, 1.65);
          gl_FragColor = vec4(col, 1.0);
          return;
        }
        vec3 n = normalize(vNor);
        float diff = pow(clamp(dot(n, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0), 1.6);  // wrap light: soft shadow sides
        vec3 hemi = mix(uGroundCol, uSkyCol, n.y * 0.5 + 0.5);
        float shadow = 1.0;
        if (uShadowStrength > 0.01) {
          vec4 lp = uLightVP * vec4(vWorld, 1.0);
          vec3 sc = lp.xyz / lp.w * 0.5 + 0.5;
          if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) {
            float bias = 0.0016 + 0.0022 * (1.0 - clamp(dot(n, normalize(uSunDir)), 0.0, 1.0));
            float lit = 0.0; vec2 texel = vec2(1.0 / 2048.0);
            vec2 taps[12];
            taps[0]=vec2(-0.94,-0.4); taps[1]=vec2(0.94,0.4); taps[2]=vec2(-0.4,0.94); taps[3]=vec2(0.4,-0.94);
            taps[4]=vec2(-0.7,-0.7); taps[5]=vec2(0.7,0.7); taps[6]=vec2(-0.7,0.7); taps[7]=vec2(0.7,-0.7);
            taps[8]=vec2(0.0,-1.15); taps[9]=vec2(0.0,1.15); taps[10]=vec2(-1.15,0.0); taps[11]=vec2(1.15,0.0);
            for (int i = 0; i < 12; i++)
              lit += step(sc.z - bias, texture2D(uShadowMap, sc.xy + taps[i] * texel * 1.7).r);
            shadow = mix(1.0, lit / 12.0, uShadowStrength * (1.0 - smoothstep(55.0, 105.0, vDepth)));
          }
        }
        float fade = clamp(1.25 - vDepth / 230.0, 0.45, 1.0);  // detail eases with distance
        float specPow; float specAmt;
        vec3 albedo = applyMaterial(vCol, vMat, vLocal, n, fade, specPow, specAmt);
        vec3 viewDir = normalize(uCamPos - vWorld);
        vec3 litN = n;
        if (vMat > 8.5 && vMat < 9.5)                          // water ripple normals
          litN = normalize(n + vec3(sin(vWorld.x * 2.3 + uTime * 1.7) * 0.16
                                  + sin(vWorld.z * 3.7 - uTime * 1.1) * 0.07, 0.0,
                                    cos(vWorld.z * 2.0 - uTime * 1.4) * 0.16
                                  + cos(vWorld.x * 3.1 + uTime * 0.9) * 0.07));
        vec3 col = albedo * (hemi + uSunCol * diff * shadow);
        vec3 halfV = normalize(viewDir + normalize(uSunDir));
        float spec = pow(clamp(dot(litN, halfV), 0.0, 1.0), specPow) * specAmt;
        col += uSunCol * spec * shadow * (1.0 - uNight * 0.45);
        if (vMat > 8.5 && vMat < 9.5) {                        // sky reflected on water
          float fres = pow(1.0 - clamp(dot(viewDir, litN), 0.0, 1.0), 2.2);
          col += mix(uZenithCol, uHorizonCol, 0.62) * fres * (0.3 + uNight * 0.3);
        }
        if (vMat > 7.5 && vMat < 8.5) {                        // sun through leaves
          float back = pow(clamp(dot(viewDir, -normalize(uSunDir)), 0.0, 1.0), 3.0);
          col += albedo * uSunCol * back * 0.35 * shadow;
        }
        col *= mix(vec3(1.0), vec3(0.78, 0.9, 1.16), uNight * 0.62);   // twilight blue
        col += vec3(1.0, 0.72, 0.38) * vGlow * (0.16 + uNight * 0.85);
        col *= 1.14 * (1.0 - uNight * 0.16);
        col = col / (1.0 + col * 0.16) * 1.1;                  // soft filmic shoulder
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(lum), col, 1.07);                       // rich but earthy
        col *= 1.0 - 0.16 * smoothstep(0.55, 1.25, length(vClip));  // soft vignette
        float fog = smoothstep(uFogNear, uFogFar, vDepth) * (1.0 - clamp(vGlow - 0.35, 0.0, 1.0) * 0.8);
        fog *= 1.0 - smoothstep(280.0, 620.0, vDepth) * 0.5;   // peaks keep their blue-grey
        col = mix(col, uFogCol, fog);
        gl_FragColor = vec4(col, vAlpha);
      }`;
    const compile = (type, src) => {
      const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    this.prog = gl.createProgram();
    gl.attachShader(this.prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(this.prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(this.prog); gl.useProgram(this.prog);
    this.loc = {};
    for (const name of ['aPos','aNor','aCol','aGlow','aAlpha','aMat'])
      this.loc[name] = gl.getAttribLocation(this.prog, name);
    for (const name of ['uMVP','uModel','uSunDir','uSunCol','uSkyCol','uGroundCol','uFogCol','uFogNear','uFogFar','uNight','uLightVP','uShadowMap','uShadowStrength','uSky','uCamPos','uHorizonCol','uZenithCol','uTime'])
      this.loc[name] = gl.getUniformLocation(this.prog, name);
    gl.enable(gl.DEPTH_TEST);
    this.initShadowMap();
  }
  // 2048px depth-texture shadow map from the sun; silently off if unsupported.
  initShadowMap() {
    const gl = this.gl;
    this.shadowOK = false;
    if (!gl.getExtension('WEBGL_depth_texture')) return;
    const size = 2048;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_SHORT, null);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    this.shadowOK = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const vs = 'attribute vec3 aPos; uniform mat4 uMVP; void main(){ gl_Position = uMVP * vec4(aPos,1.0); }';
    const fs = 'precision mediump float; void main(){ gl_FragColor = vec4(1.0); }';
    const compile = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
    this.depthProg = gl.createProgram();
    gl.attachShader(this.depthProg, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(this.depthProg, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(this.depthProg);
    this.depthLoc = { aPos: gl.getAttribLocation(this.depthProg, 'aPos'),
                      uMVP: gl.getUniformLocation(this.depthProg, 'uMVP') };
    this.shadowSize = size;
  }
  // Render casters into the shadow map; returns light view-projection.
  renderShadowMap(meshes, center, sunDir, radius) {
    const gl = this.gl;
    if (!this.shadowOK) return null;
    const eye = [center[0] + sunDir[0] * 160, center[1] + sunDir[1] * 160, center[2] + sunDir[2] * 160];
    const view = mat4LookAt(eye, center, [0, 1, 0]);
    const r = radius, nf = 1 / (40 - 320);
    const ortho = [1/r,0,0,0, 0,1/r,0,0, 0,0,2*nf,0, 0,0,(320+40)*nf,1];
    const lightVP = mat4Multiply(ortho, view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.depthProg);
    gl.uniformMatrix4fv(this.depthLoc.uMVP, false, lightVP);
    gl.enableVertexAttribArray(this.depthLoc.aPos);
    for (const mesh of meshes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pos);
      gl.vertexAttribPointer(this.depthLoc.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(this.loc.uShadowMap, 0);
    gl.uniformMatrix4fv(this.loc.uLightVP, false, lightVP);
    return lightVP;
  }
  setSky(camPos, horizon, zenith) {
    const gl = this.gl;
    gl.uniform3fv(this.loc.uCamPos, camPos);
    gl.uniform3fv(this.loc.uHorizonCol, horizon);
    gl.uniform3fv(this.loc.uZenithCol, zenith);
  }
  setShadowStrength(v) { this.gl.uniform1f(this.loc.uShadowStrength, this.shadowOK ? v : 0); }
  dispose(mesh) { const gl = this.gl; for (const k of ['pos','nor','col','glow','alpha','mat']) gl.deleteBuffer(mesh[k]); }
  setTime(t) { this.gl.uniform1f(this.loc.uTime, t); }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(this.canvas.clientWidth * dpr), h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.gl.viewport(0, 0, w, h);
    return w / h;
  }
  begin(sky) {
    const gl = this.gl;
    gl.clearColor(sky[0], sky[1], sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  setLight(sunDir, sunCol, skyCol, groundCol, fogCol, fogNear, fogFar, night) {
    const gl = this.gl;
    gl.uniform3fv(this.loc.uSunDir, sunDir); gl.uniform3fv(this.loc.uSunCol, sunCol);
    gl.uniform3fv(this.loc.uSkyCol, skyCol); gl.uniform3fv(this.loc.uGroundCol, groundCol);
    gl.uniform3fv(this.loc.uFogCol, fogCol);
    gl.uniform1f(this.loc.uFogNear, fogNear); gl.uniform1f(this.loc.uFogFar, fogFar);
    gl.uniform1f(this.loc.uNight, night);
  }
  draw(mesh, vp, model, transparent = false, sky = false) {
    const gl = this.gl;
    if (transparent) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    if (sky) gl.depthMask(false);
    gl.uniform1f(this.loc.uSky, sky ? 1 : 0);
    gl.uniformMatrix4fv(this.loc.uMVP, false, vp);
    gl.uniformMatrix4fv(this.loc.uModel, false, model);
    const bind = (loc, buf, size) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind(this.loc.aPos, mesh.pos, 3); bind(this.loc.aNor, mesh.nor, 3);
    bind(this.loc.aCol, mesh.col, 3); bind(this.loc.aGlow, mesh.glow, 1); bind(this.loc.aAlpha, mesh.alpha, 1);
    bind(this.loc.aMat, mesh.mat, 1);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (transparent) { gl.disable(gl.BLEND); gl.depthMask(true); }
    if (sky) gl.depthMask(true);
  }
}

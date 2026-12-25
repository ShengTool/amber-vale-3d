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

class MeshBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.glow = []; this.alpha = []; }
  tri(a, b, c, color, glow = 0, alpha = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]); this.glow.push(glow); this.alpha.push(alpha);
    }
  }
  quad(a, b, c, d, color, glow = 0, alpha = 1) { this.tri(a, b, c, color, glow, alpha); this.tri(a, c, d, color, glow, alpha); }
  // Triangle with a colour per vertex — smooth terrain/path blending.
  triC(a, b, c, ca, cb, cc) {
    const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2];
    const vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2];
    let nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    const l = Math.hypot(nx,ny,nz)||1; nx/=l; ny/=l; nz/=l;
    [[a,ca],[b,cb],[c,cc]].forEach(([p,col])=>{
      this.pos.push(p[0],p[1],p[2]); this.nor.push(nx,ny,nz);
      this.col.push(col[0],col[1],col[2]); this.glow.push(0); this.alpha.push(1);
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
             glow: make(this.glow), alpha: make(this.alpha), count: this.pos.length / 3 };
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
      attribute float aGlow; attribute float aAlpha;
      uniform mat4 uMVP; uniform mat4 uModel;
      varying vec3 vCol; varying vec3 vNor; varying float vGlow; varying float vAlpha; varying float vDepth; varying vec3 vWorld; varying vec2 vClip; varying vec3 vLocal;
      void main() {
        vec4 wp = uModel * vec4(aPos, 1.0);
        gl_Position = uMVP * wp;
        vNor = mat3(uModel) * aNor; vCol = aCol; vGlow = aGlow; vAlpha = aAlpha;
        vDepth = gl_Position.w; vWorld = wp.xyz; vClip = gl_Position.xy / gl_Position.w; vLocal = aPos * 0.001;
      }`;
    const fs = `
      precision mediump float;
      varying vec3 vCol; varying vec3 vNor; varying float vGlow; varying float vAlpha; varying float vDepth; varying vec3 vWorld; varying vec2 vClip; varying vec3 vLocal;
      uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uGroundCol;
      uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar; uniform float uNight;
      uniform mat4 uLightVP; uniform sampler2D uShadowMap; uniform float uShadowStrength;
      uniform float uSky; uniform vec3 uCamPos; uniform vec3 uHorizonCol; uniform vec3 uZenithCol;
      void main() {
        if (uSky > 0.5) {
          vec3 dir = normalize(vLocal);
          float t = pow(clamp(dir.y * 2.3, 0.0, 1.0), 0.62);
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
            for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
              lit += step(sc.z - bias, texture2D(uShadowMap, sc.xy + vec2(float(i), float(j)) * texel).r);
            shadow = mix(1.0, lit / 9.0, uShadowStrength * (1.0 - smoothstep(55.0, 105.0, vDepth)));
          }
        }
        vec3 col = vCol * (hemi + uSunCol * diff * shadow);
        col += vec3(1.0, 0.72, 0.38) * vGlow * (0.16 + uNight * 0.75);
        col = pow(col * 1.12, vec3(0.94));   // gentle warm lift, no blown highlights
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(lum), col, 1.04);                       // rich but earthy
        col *= 1.0 - 0.16 * smoothstep(0.55, 1.25, length(vClip));  // soft vignette
        float fog = smoothstep(uFogNear, uFogFar, vDepth) * (1.0 - clamp(vGlow - 0.35, 0.0, 1.0) * 0.8);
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
    for (const name of ['aPos','aNor','aCol','aGlow','aAlpha'])
      this.loc[name] = gl.getAttribLocation(this.prog, name);
    for (const name of ['uMVP','uModel','uSunDir','uSunCol','uSkyCol','uGroundCol','uFogCol','uFogNear','uFogFar','uNight','uLightVP','uShadowMap','uShadowStrength','uSky','uCamPos','uHorizonCol','uZenithCol'])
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
  dispose(mesh) { const gl = this.gl; for (const k of ['pos','nor','col','glow','alpha']) gl.deleteBuffer(mesh[k]); }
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
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (transparent) { gl.disable(gl.BLEND); gl.depthMask(true); }
    if (sky) gl.depthMask(true);
  }
}

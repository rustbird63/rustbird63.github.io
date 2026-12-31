/* A small 3D renderer that needs no graphics chip. The game uses it only where WebGL will not start.
   It fills triangles into a plain 2D canvas with a depth buffer: soft shading, fog, sprites, no shadows or detailed textures. */
(() => {
'use strict';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, NEAR = .12, FAR = 1720, TS = 256;
const speckle = list => { // a repeating pattern of light and dark, around 1
  const n = new Float32Array(TS * TS), h = (x, y) => { const s = Math.sin((x & 255) * 127.1 + (y & 255) * 311.7) * 43758.5453; return s - Math.floor(s); };
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { let v = 0; for (const [k, a] of list) { const m = TS / k, X = x / k, Y = y / k, i = Math.floor(X), j = Math.floor(Y), F = X - i, G = Y - j, f = F * F * (3 - 2 * F), g = G * G * (3 - 2 * G), q = (a, b) => h((a % m) * k + k, (b % m) * k + 3); v += a * ((q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - g) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * g); } n[y * TS + x] = .7 + v * .6; }
  return n;
}, wide = speckle([[8, .35], [16, .35], [64, .3]]), fine = speckle([[1, .3], [2, .3], [8, .4]]);
let N = 4096, SX = new Float32Array(N), SY = new Float32Array(N), SW = new Float32Array(N), VX = new Float32Array(N), VY = new Float32Array(N), VZ = new Float32Array(N), CR = new Float32Array(N), CG = new Float32Array(N), CB = new Float32Array(N), WX = new Float32Array(N), WZ = new Float32Array(N);
const room = n => { if (n <= N) return; N = n * 2; SX = new Float32Array(N); SY = new Float32Array(N); SW = new Float32Array(N); VX = new Float32Array(N); VY = new Float32Array(N); VZ = new Float32Array(N); CR = new Float32Array(N); CG = new Float32Array(N); CB = new Float32Array(N); WX = new Float32Array(N); WZ = new Float32Array(N); };
const ROUGH = { dirt: 1, concrete: 1, plaster: 1, grass: 1, rock: 1, brick: 1, hay: 1, shingle: 1 };
const geos = new WeakMap(), maps = new WeakMap();
function prep(g) {
  let c = geos.get(g); const p = g.attributes.position; if (c && c.p === p) return c;
  if (!g.attributes.normal) g.computeVertexNormals(); if (!g.boundingSphere) g.computeBoundingSphere();
  const b = g.boundingSphere; c = { p, pos: p.array, nor: g.attributes.normal.array, col: g.attributes.color ? g.attributes.color.array : null, ix: g.index ? g.index.array : null, n: p.count, x: b.center.x, y: b.center.y, z: b.center.z, r: b.radius };
  geos.set(g, c); return c;
}
function shrink(t) { // a small copy of a smoke or cloud picture
  let m = maps.get(t); if (m) return m; const pic = t.image, { width: w, height: h } = pic, up = !pic.data; // name tags are canvases, top row first; the rest are numbers, bottom row first
  if (up) { const d = pic.getContext('2d').getImageData(0, 0, w, h).data, q = w * h, a = new Float32Array(q), c = new Float32Array(q * 3); for (let i = 0; i < q; i++) { a[i] = d[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) c[i * 3 + k] = d[i * 4 + k] / 255; } m = { W: w, H: h, a, c }; maps.set(t, m); return m; }
  const data = pic.data, W = 64, H = Math.max(1, Math.round(64 * h / w)), a = new Float32Array(W * H), l = new Float32Array(W * H), k = Math.floor(w / W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, q = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const o = ((h - 1 - y * k - j) * w + x * k + i) * 4; s += data[o + 3]; q += data[o]; } a[y * W + x] = s / k / k / 255; l[y * W + x] = q / k / k / 255; }
  m = { W, H, a, l }; maps.set(t, m); return m;
}
class FlatRenderer {
  constructor() {
    this.domElement = document.createElement('canvas'); this.ctx = this.domElement.getContext('2d', { alpha: false, willReadFrequently: true }); if (!this.ctx) throw new Error('no 2D canvas');
    this.shadowMap = {}; this.capabilities = { getMaxAnisotropy: () => 1 }; this.info = { render: { calls: 0, triangles: 0, ms: 0 } }; this.flat = true;
    this.goal = 120000; this.cw = this.ch = 1; this.time = 0; this.frames = 0; this.inst = new THREE.Matrix4(); this.L = {}; this.setSize(4, 3);
  }
  setPixelRatio() {} getPixelRatio() { return 0; } dispose() {}
  setSize(w, h) { this.cw = w; this.ch = h; this.fit(); }
  fit() {
    const q = Math.min(1, Math.sqrt(this.goal / (this.cw * this.ch))), W = Math.max(4, Math.round(this.cw * q)), H = Math.max(4, Math.round(this.ch * q)); if (W === this.W && H === this.H) return;
    this.W = this.domElement.width = W; this.H = this.domElement.height = H; this.img = this.ctx.createImageData(W, H); this.px = new Uint32Array(this.img.data.buffer); this.zb = new Float32Array(W * H);
  }
  render(scene, cam) {
    if (this.goal !== this.was) { this.was = this.goal; this.fit(); } // resizing wipes the picture, so do it just before drawing
    const t0 = performance.now(), { W, H } = this, I = this.info.render; I.calls = I.triangles = 0; this.zb.fill(0);
    scene.updateMatrixWorld(); if (!cam.parent) cam.updateMatrixWorld();
    const pe = cam.projectionMatrix.elements; this.fx = pe[0] * W / 2; this.fy = pe[5] * H / 2; this.tx = 1 / pe[0]; this.ty = 1 / pe[5]; this.kx = Math.sqrt(1 + this.tx * this.tx); this.ky = Math.sqrt(1 + this.ty * this.ty); this.v = cam.matrixWorldInverse.elements;
    const solid = [], clear = [], sprites = []; let sky = null; const L = this.L, F = scene.fog; L.fr = F.color.r; L.fg = F.color.g; L.fb = F.color.b; L.f0 = F.near; L.f1 = F.far;
    const v = this.v, walk = o => {
      if (!o.visible) return;
      if (o.isHemisphereLight) { L.h = o; } else if (o.isDirectionalLight) { const a = o.matrixWorld.elements, b = o.target.matrixWorld.elements, x = a[12] - b[12], y = a[13] - b[13], z = a[14] - b[14], l = Math.hypot(x, y, z) || 1; L.x = x / l; L.y = y / l; L.z = z / l; L.s = o; }
      else if (o.isSprite) { const e = o.matrixWorld.elements, z = -(v[2] * e[12] + v[6] * e[13] + v[10] * e[14] + v[14]); if (z > 1 && z < 2400) sprites.push({ o, z }); }
      else if (o.isMesh) { const m = o.material; if (m.isShaderMaterial) sky = m; else if (m.visible && !(m.transparent && m.map)) {
        const c = prep(o.geometry), list = m.transparent ? clear : solid;
        if (o.isInstancedMesh) { const a = o.instanceMatrix.array, tint = o.instanceColor && o.instanceColor.array; for (let i = 0; i < o.count; i++) { const z = this.see(c, a, i * 16); if (z > -1e8) list.push({ o, c, a, k: i * 16, m, z, tint, i: i * 3 }); } }
        else { const z = this.see(c, o.matrixWorld.elements, 0, m.fog === false); if (z > -1e8) list.push({ o, c, a: o.matrixWorld.elements, k: 0, m, z }); }
      } }
      const ch = o.children; for (let i = 0; i < ch.length; i++) walk(ch[i]);
    }; walk(scene);
    const h = L.h, s = L.s; L.ur = h.color.r * h.intensity; L.ug = h.color.g * h.intensity; L.ub = h.color.b * h.intensity; L.dr = h.groundColor.r * h.intensity; L.dg = h.groundColor.g * h.intensity; L.db = h.groundColor.b * h.intensity; L.sr = s.color.r * s.intensity; L.sg = s.color.g * s.intensity; L.sb = s.color.b * s.intensity;
    solid.sort((a, b) => a.z - b.z); for (const d of solid) this.mesh(d); this.sky(sky, cam);
    clear.sort((a, b) => b.z - a.z); for (const d of clear) this.mesh(d); sprites.sort((a, b) => b.z - a.z); for (const d of sprites) this.sprite(d);
    this.ctx.putImageData(this.img, 0, 0);
    I.ms = performance.now() - t0; this.time += I.ms; if (++this.frames >= 24) { const ms = this.time / 24; this.frames = this.time = 0; const g = ms > 24 ? this.goal * .85 : ms < 13 ? this.goal * 1.15 : this.goal; this.goal = clamp(g, 75000, 360000); }
  }
  see(c, a, k, far) { // distance if it could be on screen, or -1e9
    const v = this.v, X = a[k] * c.x + a[k + 4] * c.y + a[k + 8] * c.z + a[k + 12], Y = a[k + 1] * c.x + a[k + 5] * c.y + a[k + 9] * c.z + a[k + 13], Z = a[k + 2] * c.x + a[k + 6] * c.y + a[k + 10] * c.z + a[k + 14];
    const z = -(v[2] * X + v[6] * Y + v[10] * Z + v[14]), r = c.r * Math.sqrt(Math.max(a[k] * a[k] + a[k + 1] * a[k + 1] + a[k + 2] * a[k + 2], a[k + 4] * a[k + 4] + a[k + 5] * a[k + 5] + a[k + 6] * a[k + 6], a[k + 8] * a[k + 8] + a[k + 9] * a[k + 9] + a[k + 10] * a[k + 10]));
    if (z + r < NEAR || !far && z - r > FAR) return -1e9; if (z > r && r * this.fy < z * .7) return -1e9;
    const x = Math.abs(v[0] * X + v[4] * Y + v[8] * Z + v[12]), y = Math.abs(v[1] * X + v[5] * Y + v[9] * Z + v[13]); if (x > z * this.tx + r * this.kx || y > z * this.ty + r * this.ky) return -1e9; return z;
  }
  mesh(d) {
    const { c, a, k, m } = d, { pos, nor, col, ix, n } = c, v = this.v, L = this.L, { W, H, fx, fy } = this, hx = W / 2, hy = H / 2; room(n); this.info.render.calls++;
    const a0 = a[k], a1 = a[k + 1], a2 = a[k + 2], b0 = a[k + 4], b1 = a[k + 5], b2 = a[k + 6], c0 = a[k + 8], c1 = a[k + 9], c2 = a[k + 10], tx = a[k + 12], ty = a[k + 13], tz = a[k + 14];
    let n0 = b1 * c2 - b2 * c1, n1 = b2 * c0 - b0 * c2, n2 = b0 * c1 - b1 * c0, n3 = c1 * a2 - c2 * a1, n4 = c2 * a0 - c0 * a2, n5 = c0 * a1 - c1 * a0, n6 = a1 * b2 - a2 * b1, n7 = a2 * b0 - a0 * b2, n8 = a0 * b1 - a1 * b0;
    const det = a0 * n0 + a1 * n1 + a2 * n2, flip = det < 0 ? -1 : 1, two = m.side === 2, back = m.side === 1;
    const lit = !m.isMeshBasicMaterial, mc = m.color, ei = m.emissiveIntensity === undefined ? 1 : m.emissiveIntensity, em = m.emissive, er = em ? em.r * ei * 255 : 0, eg = em ? em.g * ei * 255 : 0, eb = em ? em.b * ei * 255 : 0, gain = 255 * (m.map ? .8 : 1);
    let r0 = mc.r * gain, g0 = mc.g * gain, q0 = mc.b * gain; if (d.tint) { r0 *= d.tint[d.i]; g0 *= d.tint[d.i + 1]; q0 *= d.tint[d.i + 2]; }
    const useCol = m.vertexColors && col, fog = m.fog !== false, land = m.vertexColors && c.r > 400 || ROUGH[m.userData.kind] && c.r * a0 > 3, face = m.userData.kind === 'facade';
    for (let i = 0, j = 0; i < n; i++, j += 3) {
      const x = pos[j], y = pos[j + 1], z = pos[j + 2], X = a0 * x + b0 * y + c0 * z + tx, Y = a1 * x + b1 * y + c1 * z + ty, Z = a2 * x + b2 * y + c2 * z + tz, vx = v[0] * X + v[4] * Y + v[8] * Z + v[12], vy = v[1] * X + v[5] * Y + v[9] * Z + v[13], vz = -(v[2] * X + v[6] * Y + v[10] * Z + v[14]);
      VX[i] = vx; VY[i] = vy; VZ[i] = vz; if (vz > NEAR) { const w = 1 / vz; SW[i] = w; SX[i] = hx + vx * fx * w; SY[i] = hy - vy * fy * w; } if (land) { WX[i] = X + Y * .7; WZ[i] = Z + Y * .7; } else if (face) { WX[i] = X + Z; WZ[i] = Y; }
      let r = r0, g = g0, b = q0; if (useCol) { r *= col[j]; g *= col[j + 1]; b *= col[j + 2]; }
      if (lit) {
        const p = nor[j], q = nor[j + 1], s = nor[j + 2]; let nx = n0 * p + n3 * q + n6 * s, ny = n1 * p + n4 * q + n7 * s, nz = n2 * p + n5 * q + n8 * s; const l = flip / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); nx *= l; ny *= l; nz *= l;
        let sun = nx * L.x + ny * L.y + nz * L.z; if (two && sun < 0) sun = -sun; if (sun < 0) sun = 0; const h = ny * .5 + .5, e = 1 - h;
        r = r * (L.dr * e + L.ur * h + L.sr * sun) + er; g = g * (L.dg * e + L.ug * h + L.sg * sun) + eg; b = b * (L.db * e + L.ub * h + L.sb * sun) + eb;
      }
      if (fog && vz > L.f0) { let f = (vz - L.f0) / (L.f1 - L.f0); if (f > 1) f = 1; f = f * f * (3 - 2 * f); r += (L.fr * 255 - r) * f; g += (L.fg * 255 - g) * f; b += (L.fb * 255 - b) * f; }
      CR[i] = r < 1 ? 1 : r > 254 ? 254 : r; CG[i] = g < 1 ? 1 : g > 254 ? 254 : g; CB[i] = b < 1 ? 1 : b > 254 ? 254 : b;
    }
    room(n + 8); const M = ix ? ix.length : n, alpha = m.transparent ? m.opacity : 1, mode = alpha < 1 ? 3 : face ? 4 : land ? 2 : 0, side = (back ? -1 : 1) * flip; if (alpha <= .01) return;
    for (let t = 0; t < M; t += 3) {
      const A = ix ? ix[t] : t, B = ix ? ix[t + 1] : t + 1, C = ix ? ix[t + 2] : t + 2, ia = VZ[A] > NEAR, ib = VZ[B] > NEAR, ic = VZ[C] > NEAR;
      if (ia && ib && ic) this.tri(A, B, C, mode, side, two, alpha);
      else if (ia || ib || ic) { // cut it at the lens
        const P = [A, B, C], out = []; let e = n;
        for (let q = 0; q < 3; q++) { const i = P[q], j = P[(q + 1) % 3], I = VZ[i] > NEAR, J = VZ[j] > NEAR; if (I) out.push(i); if (I !== J) { const f = (NEAR - VZ[i]) / (VZ[j] - VZ[i]), w = 1 / NEAR; SW[e] = w; SX[e] = hx + (VX[i] + (VX[j] - VX[i]) * f) * fx * w; SY[e] = hy - (VY[i] + (VY[j] - VY[i]) * f) * fy * w; CR[e] = CR[i] + (CR[j] - CR[i]) * f; CG[e] = CG[i] + (CG[j] - CG[i]) * f; CB[e] = CB[i] + (CB[j] - CB[i]) * f; if (land || face) { WX[e] = WX[i] + (WX[j] - WX[i]) * f; WZ[e] = WZ[i] + (WZ[j] - WZ[i]) * f; } out.push(e++); } }
        for (let q = 2; q < out.length; q++) this.tri(out[0], out[q - 1], out[q], mode, side, two, alpha);
      }
    }
  }
  tri(A, B, C, mode, side, two, alpha) {
    const W = this.W, H = this.H, ax = SX[A], ay = SY[A], bx = SX[B], by = SY[B], cx = SX[C], cy = SY[C];
    const den = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (den > -.02 && den < .02 || !two && den * side > 0) return;
    let y0 = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy), y1 = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy); if (y1 < 0 || y0 > H) return;
    if (ax < 0 && bx < 0 && cx < 0 || ax > W && bx > W && cx > W) return; this.info.render.triangles++;
    y0 = Math.max(0, Math.ceil(y0 - .5)); y1 = Math.min(H - 1, Math.ceil(y1 - .5) - 1); if (y0 > y1) return;
    const k = 1 / den, e1 = (cy - ay) * k, e2 = (by - ay) * k, f1 = (bx - ax) * k, f2 = (cx - ax) * k, wa = SW[A], w1 = SW[B] - wa, w2 = SW[C] - wa, wx = w1 * e1 - w2 * e2, wy = w2 * f1 - w1 * f2;
    const ra = CR[A], ga = CG[A], ba = CB[A], r1 = CR[B] - ra, r2 = CR[C] - ra, g1 = CG[B] - ga, g2 = CG[C] - ga, b1 = CB[B] - ba, b2 = CB[C] - ba, zb = this.zb, px = this.px;
    const plain = mode === 3 || !mode && Math.abs(r1) + Math.abs(r2) + Math.abs(g1) + Math.abs(g2) + Math.abs(b1) + Math.abs(b2) < 9;
    let rx = 0, ry = 0, gx = 0, gy = 0, qx = 0, qy = 0, ua = 0, ux = 0, uy = 0, va = 0, vx = 0, vy = 0; const flat = 0xff000000 | (ba + (b1 + b2) / 3) << 16 | (ga + (g1 + g2) / 3) << 8 | (ra + (r1 + r2) / 3);
    if (!plain) { rx = r1 * e1 - r2 * e2; ry = r2 * f1 - r1 * f2; gx = g1 * e1 - g2 * e2; gy = g2 * f1 - g1 * f2; qx = b1 * e1 - b2 * e2; qy = b2 * f1 - b1 * f2; }
    if (mode === 2 || mode === 4) { ua = WX[A] * wa; va = WZ[A] * wa; const u1 = WX[B] * SW[B] - ua, u2 = WX[C] * SW[C] - ua, v1 = WZ[B] * SW[B] - va, v2 = WZ[C] * SW[C] - va; ux = u1 * e1 - u2 * e2; uy = u2 * f1 - u1 * f2; vx = v1 * e1 - v2 * e2; vy = v2 * f1 - v1 * f2; }
    const sab = by !== ay ? (bx - ax) / (by - ay) : 0, sbc = cy !== by ? (cx - bx) / (cy - by) : 0, sca = ay !== cy ? (ax - cx) / (ay - cy) : 0;
    for (let y = y0; y <= y1; y++) {
      const yc = y + .5; let l = 1e9, r = -1e9, x;
      if ((ay <= yc) !== (by <= yc)) { x = ax + (yc - ay) * sab; if (x < l) l = x; if (x > r) r = x; }
      if ((by <= yc) !== (cy <= yc)) { x = bx + (yc - by) * sbc; if (x < l) l = x; if (x > r) r = x; }
      if ((cy <= yc) !== (ay <= yc)) { x = cx + (yc - cy) * sca; if (x < l) l = x; if (x > r) r = x; }
      let i0 = Math.ceil(l - .5), i1 = Math.ceil(r - .5) - 1; if (i0 < 0) i0 = 0; if (i1 >= W) i1 = W - 1; if (i0 > i1) continue;
      const dx = i0 + .5 - ax, dy = yc - ay; let w = wa + dx * wx + dy * wy, i = y * W + i0; const e = y * W + i1;
      if (plain) {
        if (mode === 3) { const R = flat & 255, G = flat >> 8 & 255, Q = flat >> 16 & 255; for (; i <= e; i++, w += wx) if (w > zb[i]) { const o = px[i], a = o & 255, b = o >> 8 & 255, c = o >> 16 & 255; px[i] = 0xff000000 | (c + (Q - c) * alpha) << 16 | (b + (G - b) * alpha) << 8 | (a + (R - a) * alpha); } }
        else for (; i <= e; i++, w += wx) if (w > zb[i]) { zb[i] = w; px[i] = flat; }
        continue;
      }
      let R = ra + dx * rx + dy * ry, G = ga + dx * gx + dy * gy, Q = ba + dx * qx + dy * qy;
      if (mode === 2) {
        let u = ua + dx * ux + dy * uy, v = va + dx * vx + dy * vy;
        for (; i <= e; i++, w += wx, R += rx, G += gx, Q += qx, u += ux, v += vx) if (w > zb[i]) {
          zb[i] = w; let s = 1; if (w > .0035) { const z = 1 / w, X = u * z + 4096, Z = v * z + 40960; s = wide[((Z * 6 & 255) << 8) + (X * 6 & 255)]; if (w > .03) { const q = fine[((Z * 22 & 255) << 8) + (X * 22 & 255)], f = w > .1 ? 1 : (w - .03) * 14.2; s *= 1 + (q - 1) * f; } else if (w < .008) s = 1 + (s - 1) * (w - .0035) * 222; }
          const a = R * s, b = G * s, c = Q * s; px[i] = 0xff000000 | (c > 255 ? 255 : c) << 16 | (b > 255 ? 255 : b) << 8 | (a > 255 ? 255 : a);
        }
      } else if (mode === 4) { // rows of windows
        let u = ua + dx * ux + dy * uy, v = va + dx * vx + dy * vy;
        for (; i <= e; i++, w += wx, R += rx, G += gx, Q += qx, u += ux, v += vx) if (w > zb[i]) {
          zb[i] = w; let s = 1; if (w > .0025) { const z = 1 / w, X = (u * z + 65000) * .3077, Y = v * z * .3077, x = X - Math.floor(X), y = Y - Math.floor(Y); if (x > .24 && x < .76 && y > .22 && y < .8) s = x < .29 || x > .71 || y < .27 || y > .75 ? 1.15 : .42; if (w < .006) s = 1 + (s - 1) * (w - .0025) * 285; }
          const a = R * s, b = G * s, c = Q * s; px[i] = 0xff000000 | (c > 255 ? 255 : c) << 16 | (b > 255 ? 255 : b) << 8 | (a > 255 ? 255 : a);
        }
      } else for (; i <= e; i++, w += wx, R += rx, G += gx, Q += qx) if (w > zb[i]) { zb[i] = w; px[i] = 0xff000000 | (Q < 0 ? 0 : Q > 255 ? 255 : Q) << 16 | (G < 0 ? 0 : G > 255 ? 255 : G) << 8 | (R < 0 ? 0 : R > 255 ? 255 : R); }
    }
  }
  sky(m, cam) {
    const { W, H, zb, px } = this, e = cam.matrixWorld.elements, u = m.uniforms, a = u.a.value, b = u.b.value, g = u.g.value, d = u.d.value, n = 256, lr = new Float32Array(n), lg = new Float32Array(n), lb = new Float32Array(n), gl = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = Math.pow(clamp(i / (n - 1) * 1.4, 0, 1), .55), s = i / (n - 1); lr[i] = (b.r + (a.r - b.r) * t) * 255; lg[i] = (b.g + (a.g - b.g) * t) * 255; lb[i] = (b.b + (a.b - b.b) * t) * 255; gl[i] = (s ** 6 * .16 + s ** 60 * .3) * 255; }
    for (let y = 0; y < H; y++) {
      const Y = (1 - (y + .5) / H * 2) * this.ty; let i = y * W;
      for (let x = 0; x < W; x += 2, i += 2) {
        const two = x + 1 < W; if (zb[i] && (!two || zb[i + 1])) continue; const X = ((x + 1) / W * 2 - 1) * this.tx, l = 1 / Math.sqrt(X * X + Y * Y + 1), dx = (e[0] * X + e[4] * Y - e[8]) * l, dy = (e[1] * X + e[5] * Y - e[9]) * l, dz = (e[2] * X + e[6] * Y - e[10]) * l;
        const k = dy <= 0 ? 0 : dy * 255 | 0, s = dx * d.x + dy * d.y + dz * d.z, q = s > 0 ? gl[s * 255 | 0] : 0, R = lr[k] + g.r * q, G = lg[k] + g.g * q, B = lb[k] + g.b * q, c = 0xff000000 | (B > 255 ? 255 : B) << 16 | (G > 255 ? 255 : G) << 8 | (R > 255 ? 255 : R);
        if (!zb[i]) px[i] = c; if (two && !zb[i + 1]) px[i + 1] = c;
      }
    }
  }
  sprite({ o, z }) {
    const m = o.material, e = o.matrixWorld.elements, v = this.v, { W, H, zb, px } = this, w = 1 / z, X = W / 2 + (v[0] * e[12] + v[4] * e[13] + v[8] * e[14] + v[12]) * this.fx * w, Y = H / 2 - (v[1] * e[12] + v[5] * e[13] + v[9] * e[14] + v[13]) * this.fy * w;
    const rw = Math.hypot(e[0], e[1], e[2]) * this.fx * w / 2, rh = Math.hypot(e[4], e[5], e[6]) * this.fy * w / 2; if (rw < .5 || rh < .5 || X + rw < 0 || X - rw > W || Y + rh < 0 || Y - rh > H || m.opacity < .02) return; this.info.render.calls++;
    const T = shrink(m.map), L = this.L, add = m.blending === THREE.AdditiveBlending; let f = 0; if (m.fog !== false && z > L.f0) { f = Math.min(1, (z - L.f0) / (L.f1 - L.f0)); f = f * f * (3 - 2 * f); }
    const near = Math.min(1, (z - 1) / 5), op = m.opacity * near * (add ? 1 - f : 1), cr = m.color.r * 255, cg = m.color.g * 255, cb = m.color.b * 255, mir = o.scale.x < 0, st = rw * rh > 2500 && !T.c ? 2 : 1, over = m.depthTest === false;
    const x0 = Math.max(0, Math.floor(X - rw)), x1 = Math.min(W - 1, Math.ceil(X + rw)), y0 = Math.max(0, Math.floor(Y - rh)), y1 = Math.min(H - 1, Math.ceil(Y + rh)), kx = T.W / (rw * 2), ky = T.H / (rh * 2);
    for (let y = y0; y <= y1; y++) {
      const ty = (y + .5 - Y + rh) * ky | 0; if (ty < 0 || ty >= T.H) continue; const row = ty * T.W;
      for (let x = x0; x <= x1; x += st) {
        let tx = (x + .5 - X + rw) * kx | 0; if (tx < 0 || tx >= T.W) continue; if (mir) tx = T.W - 1 - tx; const a = T.a[row + tx] * op; if (a < .02) continue; let r = cr, g = cg, b = cb; if (T.c) { const k = (row + tx) * 3; r *= T.c[k]; g *= T.c[k + 1]; b *= T.c[k + 2]; } else { const l = T.l[row + tx]; r *= l; g *= l; b *= l; } if (!add) { r += (L.fr * 255 - r) * f; g += (L.fg * 255 - g) * f; b += (L.fb * 255 - b) * f; }
        for (let q = 0; q < st && x + q <= x1; q++) {
          const i = y * W + x + q; if (w < zb[i] && !over) continue; const c = px[i]; let R = c & 255, G = c >> 8 & 255, B = c >> 16 & 255; if (add) { R = Math.min(255, R + r * a); G = Math.min(255, G + g * a); B = Math.min(255, B + b * a); } else { R += (r - R) * a; G += (g - G) * a; B += (b - B) * a; } px[i] = 0xff000000 | B << 16 | G << 8 | R;
        }
      }
    }
  }
}
/* lighter shapes: the same sizes with far fewer sides */
FlatRenderer.lighten = () => {
  const few = (n, k, m) => n > 6 ? Math.max(m, Math.round(n * k)) : n, { CylinderGeometry: C, SphereGeometry: S, TorusGeometry: T, CircleGeometry: O } = THREE;
  THREE.CylinderGeometry = class extends C { constructor(a, b, h, n = 8, ...r) { super(a, b, h, few(n, .38, 6), ...r); } };
  THREE.SphereGeometry = class extends S { constructor(r, a = 8, b = 6, ...q) { super(r, few(a, .42, 6), Math.max(3, Math.round(b * .38)), ...q); } };
  THREE.TorusGeometry = class extends T { constructor(a, b, n = 8, m = 6, ...r) { super(a, b, 4, few(m, .4, 8), ...r); } };
  THREE.CircleGeometry = class extends O { constructor(r, n = 8, ...q) { super(r, few(n, .5, 12), ...q); } };
};
window.FlatRenderer = FlatRenderer;
})();

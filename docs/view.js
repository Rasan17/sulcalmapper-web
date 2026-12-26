"use strict";
/* Picture drawing: three slice views on 2D canvases, and coloured surfaces with WebGL. No outside libraries. */
const $ = s => document.querySelector(s);
const make = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };

/* ---------- slices ---------- */
const PLANES = {
  axial: { a: 2, h: 0, v: 1, name: "From below, horizontal slice", tags: [["Patient's RIGHT", "tl"], ["Patient's LEFT", "tr"], ["Front", "tc"]] },
  coronal: { a: 1, h: 0, v: 2, name: "Slice seen from the front", tags: [["Patient's RIGHT", "tl"], ["Patient's LEFT", "tr"], ["Top", "tc"]] },
  sagittal: { a: 0, h: 1, v: 2, name: "Slice seen from the side", tags: [["Front", "tl"], ["Back", "tr"], ["Top", "tc"]] }
};
const V = { shape: null, zoom: null, grey: null, label: null, colours: null, alpha: .9, mask: null, maskFill: 0, at: [0, 0, 0], tool: null, brush: 12, onmove: null, onstroke: null, step: null };
const slices = {};

class Slice {
  constructor(id, box) {
    this.p = PLANES[id]; this.id = id; this.z = 1; this.px = 0; this.py = 0; this.mouse = null;
    this.c = make("canvas"); this.c.setAttribute("aria-label", this.p.name); box.append(this.c);
    for (const [t, c] of this.p.tags) box.append(make("div", "tag " + c, t));
    const f = make("div", "foot"); this.r = make("input"); this.r.type = "range"; this.r.min = 0; this.r.setAttribute("aria-label", "Move through the slices: " + this.p.name);
    this.r.oninput = () => { V.at[this.p.a] = +this.r.value; moved(); };
    this.full = make("button", "", "Whole picture"); this.full.hidden = true; this.full.onclick = () => { this.z = 1; this.px = this.py = 0; this.draw(); };
    f.append(this.r, this.full, bigButton(box)); box.append(f);
    this.g = make("canvas"); this.o = make("canvas");
    const c = this.c;
    c.onpointerdown = e => {
      if (e.button) return; c.setPointerCapture(e.pointerId); this.down = true; const q = this.voxel(e); if (!q) return;
      if (V.tool) { V.onstroke("start"); this.last = q; stamp(q); this.others(); } else { V.at = this.clip(q); moved(); }
    };
    c.onpointermove = e => {
      const q = this.voxel(e); this.mouse = q;
      if (this.down && q) {
        if (V.tool) { const l = this.last || q, d = Math.hypot(...q.map((x, i) => (x - l[i]) * V.zoom[i])), n = Math.max(1, Math.ceil(d / Math.max(.8, V.brush / 6))); for (let i = 1; i <= n; i++) stamp(q.map((x, k) => l[k] + (x - l[k]) * i / n)); this.last = q; this.others(); }
        else { V.at = this.clip(q); moved(); }
      } else if (V.tool) this.draw();
    };
    c.onpointerup = c.onpointercancel = () => { if (this.down && V.tool) V.onstroke("end"); this.down = false; this.last = null; };
    c.onpointerleave = () => { this.mouse = null; if (V.tool) this.draw(); };
    this.acc = 0;
    c.addEventListener("wheel", e => {
      e.preventDefault(); if (!V.shape) return;
      if (e.ctrlKey || e.metaKey) {
        const b = c.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2, z = Math.min(8, Math.max(1, this.z * Math.exp(-e.deltaY * .01))), k = z / this.z;
        this.px = x - (x - this.px) * k; this.py = y - (y - this.py) * k; this.z = z; if (z === 1) this.px = this.py = 0; return this.draw();
      }
      this.acc += e.deltaMode ? e.deltaY * 20 : e.deltaY; const n = Math.trunc(this.acc / 20); if (!n) return; this.acc -= n * 20;
      const a = this.p.a; V.at[a] = Math.min(V.shape[a] - 1, Math.max(0, V.at[a] - Math.sign(n) * Math.min(6, Math.abs(n)))); moved();
    }, { passive: false });
  }
  others() { for (const s of Object.values(slices)) s.draw(); }
  clip(q) { return q.map((x, i) => Math.min(V.shape[i] - 1, Math.max(0, Math.round(x)))); }
  frame() {
    const { h, v } = this.p, W = this.c.clientWidth, H = this.c.clientHeight, w = V.shape[h] * V.zoom[h], t = V.shape[v] * V.zoom[v], k = Math.min(W / w, H / t) * this.z;
    return { k, x: W / 2 - w * k / 2 + this.px, y: H / 2 - t * k / 2 + this.py, w: w * k, t: t * k, W, H };
  }
  voxel(e) {
    if (!V.shape) return null; const b = this.c.getBoundingClientRect(), f = this.frame(), { a, h, v } = this.p, q = [0, 0, 0];
    q[a] = V.at[a]; q[h] = V.shape[h] - .5 - (e.clientX - b.left - f.x) / (V.zoom[h] * f.k); q[v] = V.shape[v] - .5 - (e.clientY - b.top - f.y) / (V.zoom[v] * f.k);
    return q;
  }
  draw() { if (!this.wait) { this.wait = true; requestAnimationFrame(() => { this.wait = false; this.paint(); }); } }
  paint() {
    const c = this.c, d = devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight; if (!V.shape || !W) return;
    if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
    const { a, h, v } = this.p, S = V.shape, w = S[h], t = S[v], st = [1, S[0], S[0] * S[1]], base = V.at[a] * st[a], f = this.frame(), x = c.getContext("2d");
    this.r.max = S[a] - 1; this.r.value = V.at[a]; this.full.hidden = this.z === 1;
    for (const q of [this.g, this.o]) if (q.width !== w || q.height !== t) { q.width = w; q.height = t; }
    const gx = this.g.getContext("2d"), G = gx.createImageData(w, t), ox = this.o.getContext("2d"), O = ox.createImageData(w, t), al = Math.round(255 * V.alpha), fill = Math.round(255 * V.maskFill);
    for (let r = 0, i = 0; r < t; r++) for (let q = 0, n = base + (t - 1 - r) * st[v] + (w - 1) * st[h]; q < w; q++, i += 4, n -= st[h]) {
      const g = V.grey[n]; G.data[i] = G.data[i + 1] = G.data[i + 2] = g; G.data[i + 3] = 255;
      const l = V.label && V.label[n], k = l && V.colours[l];
      if (k) { O.data[i] = k[0]; O.data[i + 1] = k[1]; O.data[i + 2] = k[2]; O.data[i + 3] = al; }
      else if (fill && V.mask && V.mask[n]) { O.data[i] = 255; O.data[i + 1] = 217; O.data[i + 2] = 51; O.data[i + 3] = fill; }
    }
    gx.putImageData(G, 0, 0); ox.putImageData(O, 0, 0);
    x.setTransform(d, 0, 0, d, 0, 0); x.fillStyle = "#000"; x.fillRect(0, 0, W, H); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(this.g, f.x, f.y, f.w, f.t); x.imageSmoothingEnabled = false; x.drawImage(this.o, f.x, f.y, f.w, f.t);
    const sx = V.zoom[h] * f.k, sy = V.zoom[v] * f.k;
    if (V.mask) {
      x.beginPath();
      for (let r = 0; r < t; r++) for (let q = 0, n = base + (t - 1 - r) * st[v] + (w - 1) * st[h]; q < w; q++, n -= st[h]) {
        const m = V.mask[n];
        if (m !== (q + 1 < w ? V.mask[n - st[h]] : 0)) { x.moveTo(f.x + (q + 1) * sx, f.y + r * sy); x.lineTo(f.x + (q + 1) * sx, f.y + (r + 1) * sy); }
        if (m !== (r + 1 < t ? V.mask[n - st[v]] : 0)) { x.moveTo(f.x + q * sx, f.y + (r + 1) * sy); x.lineTo(f.x + (q + 1) * sx, f.y + (r + 1) * sy); }
      }
      x.strokeStyle = V.maskFill ? "#ffd933" : "#fff"; x.lineWidth = 1.4; x.stroke();
    }
    if (V.tool && this.mouse) {
      const m = this.mouse; x.beginPath(); x.arc(f.x + (w - .5 - m[h]) * sx, f.y + (t - .5 - m[v]) * sy, V.brush / 2 * f.k, 0, 7); x.strokeStyle = V.tool === "erase" ? "#ff9a84" : "#fff"; x.lineWidth = 1.5; x.stroke();
    } else if (!V.tool) {
      const X = f.x + (w - .5 - V.at[h]) * sx, Y = f.y + (t - .5 - V.at[v]) * sy; x.strokeStyle = "rgba(124,192,255,.75)"; x.lineWidth = 1; x.beginPath();
      x.moveTo(X, 0); x.lineTo(X, Y - 9); x.moveTo(X, Y + 9); x.lineTo(X, H); x.moveTo(0, Y); x.lineTo(X - 9, Y); x.moveTo(X + 9, Y); x.lineTo(W, Y); x.stroke();
    }
  }
}
PLANES.axial.name = "Horizontal slice";
function moved() { for (const s of Object.values(slices)) s.draw(); if (V.onmove) V.onmove(); }
function stamp(q) {
  const r = V.brush / 2, S = V.shape, z = V.zoom, val = V.tool === "erase" ? 0 : 1, lo = q.map((x, i) => Math.max(0, Math.ceil(x - r / z[i]))), hi = q.map((x, i) => Math.min(S[i] - 1, Math.floor(x + r / z[i])));
  for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
    if (((i - q[0]) * z[0]) ** 2 + ((j - q[1]) * z[1]) ** 2 + ((k - q[2]) * z[2]) ** 2 > r * r) continue;
    const n = i + S[0] * (j + S[1] * k); if (V.mask[n] !== val) { V.mask[n] = val; V.step.push(n); }
  }
}

/* ---------- surfaces ---------- */
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const n = Math.hypot(...a) || 1; return a.map(x => x / n); };
const GL = {
  meshes: {}, solids: {}, ok: true,
  init() {
    const g = this.g = $("#gl").getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true }); if (!g) { this.ok = false; return; }
    const sh = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(x)); return x; };
    const p = this.p = g.createProgram();
    g.attachShader(p, sh(g.VERTEX_SHADER, `#version 300 es
      layout(location=0) in vec3 x; layout(location=1) in vec3 n; layout(location=2) in vec4 c; uniform mat3 R; uniform vec3 mid; uniform vec2 s; out vec3 N; out vec3 C;
      void main(){ vec3 q=R*(x-mid); N=R*n; C=c.rgb; gl_Position=vec4(q.xy*s,-q.z/400.,1.); }`));
    g.attachShader(p, sh(g.FRAGMENT_SHADER, `#version 300 es
      precision highp float; in vec3 N; in vec3 C; uniform float a; out vec4 o;
      void main(){ vec3 n=normalize(N); if(n.z<0.) n=-n; float d=.30+.62*max(dot(n,normalize(vec3(-.25,.35,1.))),0.)+.12*max(dot(n,normalize(vec3(.8,-.3,.4))),0.); float k=pow(max(dot(n,normalize(vec3(-.12,.18,1.))),0.),40.)*.10; o=vec4((C*d+k)*a,a); }`));
    g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p));
    this.u = Object.fromEntries(["R", "mid", "s", "a"].map(k => [k, g.getUniformLocation(p, k)])); g.enable(g.DEPTH_TEST); g.enable(g.SCISSOR_TEST); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    $("#gl").addEventListener("webglcontextlost", e => { e.preventDefault(); this.ok = false; }); $("#gl").addEventListener("webglcontextrestored", () => location.reload());
  },
  add(name, buf) {
    if (!this.ok) return; const g = this.g, n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), P = h.points, T = h.triangles; let o = 4 + n;
    const x = new Float32Array(buf, o, P * 3), nn = new Float32Array(buf, o += P * 12, P * 3), t = new Uint32Array(buf, o += P * 12, T * 3), lab = new Uint8Array(buf, o + T * 12, P), m = { count: T * 3, lab, low: h.low, high: h.high, vao: g.createVertexArray(), bufs: [] };
    g.bindVertexArray(m.vao); const put = (i, d, k, ty, norm) => { const b = g.createBuffer(); m.bufs.push(b); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, d, g.STATIC_DRAW); g.enableVertexAttribArray(i); g.vertexAttribPointer(i, k, ty, norm, 0, 0); return b; };
    put(0, x, 3, g.FLOAT, false); put(1, nn, 3, g.FLOAT, false); m.col = put(2, new Uint8Array(P * 4).fill(200), 4, g.UNSIGNED_BYTE, true); const e = g.createBuffer(); m.bufs.push(e); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, e); g.bufferData(g.ELEMENT_ARRAY_BUFFER, t, g.STATIC_DRAW); g.bindVertexArray(null); this.meshes[name] = m;
  },
  colour(name, f) { const m = this.meshes[name]; if (!m) return; const c = new Uint8Array(m.lab.length * 4); m.lab.forEach((l, i) => { const k = f(l); c[i * 4] = k[0]; c[i * 4 + 1] = k[1]; c[i * 4 + 2] = k[2]; c[i * 4 + 3] = 255; }); this.g.bindBuffer(this.g.ARRAY_BUFFER, m.col); this.g.bufferData(this.g.ARRAY_BUFFER, c, this.g.STATIC_DRAW); },
  clear() { for (const m of Object.values(this.meshes)) { m.bufs.forEach(b => this.g.deleteBuffer(b)); this.g.deleteVertexArray(m.vao); } this.meshes = {}; },
  draw() { if (!this.wait) { this.wait = true; requestAnimationFrame(() => { this.wait = false; this.paint(); }); } },
  paint() {
    if (!this.ok || !this.g) return; const g = this.g, c = g.canvas, d = devicePixelRatio || 1, W = Math.round(c.clientWidth * d), H = Math.round(c.clientHeight * d); if (!W) return; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    g.disable(g.SCISSOR_TEST); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.enable(g.SCISSOR_TEST); g.useProgram(this.p); const B = c.getBoundingClientRect();
    for (const s of Object.values(this.solids)) {
      const b = s.box.getBoundingClientRect(); if (!b.width) continue; const x = Math.round((b.left - B.left) * d), y = Math.round((B.bottom - b.bottom) * d), w = Math.round(b.width * d), h = Math.round(b.height * d);
      g.viewport(x, y, w, h); g.scissor(x, y, w, h); g.clearColor(.05, .06, .09, 1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); const M = s.show().filter(q => this.meshes[q[0]] && this.meshes[q[0]].count), F = s.frame().map(q => this.meshes[q]).filter(m => m && m.count); if (!M.length || !F.length) continue;
      const lo = [0, 1, 2].map(i => Math.min(...F.map(m => m.low[i]))), hi = [0, 1, 2].map(i => Math.max(...F.map(m => m.high[i]))), mid = lo.map((q, i) => (q + hi[i]) / 2), z = hi.map((q, i) => q - lo[i]);
      const need = v => Math.abs(v[0]) * z[0] + Math.abs(v[1]) * z[1] + Math.abs(v[2]) * z[2], k = Math.min(b.width / (need(s.r0) * 1.1), (b.height - 80) / (need(s.u0) * 1.05)) * s.z, D = cross(s.r, s.u);
      g.uniformMatrix3fv(this.u.R, false, [s.r[0], s.u[0], D[0], s.r[1], s.u[1], D[1], s.r[2], s.u[2], D[2]]); g.uniform3fv(this.u.mid, mid); g.uniform2f(this.u.s, 2 * k / b.width, 2 * k / b.height);
      for (const [q, a] of M.sort((p, q) => q[1] - p[1])) { g.uniform1f(this.u.a, a); if (a < 1) { g.enable(g.BLEND); g.depthMask(false); } g.bindVertexArray(this.meshes[q].vao); g.drawElements(g.TRIANGLES, this.meshes[q].count, g.UNSIGNED_INT, 0); g.disable(g.BLEND); g.depthMask(true); }
    }
    g.bindVertexArray(null);
  }
};
class Solid {
  /* looks from direction d with u upwards; drag turns it */
  constructor(id, box, d, u, title, tags, show, frame) {
    this.box = box; this.show = show; this.frame = frame; this.d = unit(d); this.u0 = unit(u.map((x, i) => x - this.d[i] * u.reduce((s, q, k) => s + q * this.d[k], 0))); this.r0 = cross(this.u0, this.d); this.title = title;
    this.t = make("div", "tag tc", title); this.tags = tags.map(([t, c]) => make("div", "tag " + c, t)); box.append(this.t, ...this.tags); const f = make("div", "foot"); this.back = make("button", "", "Turn back"); this.back.onclick = () => this.reset(); f.append(this.back, bigButton(box)); box.append(f); this.reset();
    box.onpointerdown = e => { if (e.target.closest("button")) return; box.setPointerCapture(e.pointerId); this.p = [e.clientX, e.clientY]; };
    box.onpointermove = e => { if (!this.p) return; const x = e.clientX - this.p[0], y = e.clientY - this.p[1]; if (!x && !y) return; this.p = [e.clientX, e.clientY]; this.turn(x * .008, y * .008); };
    box.onpointerup = box.onpointercancel = () => { this.p = null; };
    box.addEventListener("wheel", e => { e.preventDefault(); this.z = Math.min(6, Math.max(.5, this.z * Math.exp(-e.deltaY * .004))); this.back.hidden = false; GL.draw(); }, { passive: false });
  }
  reset() { this.r = this.r0; this.u = this.u0; this.z = 1; this.back.hidden = true; this.t.textContent = this.title; this.tags.forEach(t => t.hidden = false); GL.draw(); }
  turn(x, y) {
    const mix = (a, b, t) => a.map((q, i) => q * Math.cos(t) + b[i] * Math.sin(t)); let D = cross(this.r, this.u); this.r = unit(mix(this.r, D, x)); D = cross(this.r, this.u); this.u = unit(mix(this.u, D, y)); this.r = unit(cross(this.u, cross(this.r, this.u)));
    this.tags.forEach(t => t.hidden = true); this.t.textContent = this.title + ", turned"; this.back.hidden = false; GL.draw();
  }
}

/* ---------- arranging the panes ---------- */
function bigButton(box) {
  const b = make("button", "", "Enlarge"); b.onclick = () => { const s = $("#stage"), on = box.classList.toggle("big"); if (on) s.dataset.big = 1; else delete s.dataset.big; b.textContent = on ? "Show all" : "Enlarge"; refresh(); }; return b;
}
function refresh() { requestAnimationFrame(() => { for (const s of Object.values(slices)) s.draw(); GL.draw(); }); }
function arrange(kind, panes) {
  const s = $("#stage"); s.querySelectorAll(".pane").forEach(p => p.remove()); for (const k in slices) delete slices[k]; GL.solids = {}; delete s.dataset.big; s.dataset.layout = kind; $("#hello").hidden = kind !== "empty";
  for (const p of panes) { const box = make("div", "pane " + (PLANES[p.id] ? "slice" : "solid")); box.dataset.id = p.id; s.append(box); if (PLANES[p.id]) slices[p.id] = new Slice(p.id, box); else if (p.d) GL.solids[p.id] = new Solid(p.id, box, p.d, p.u, p.title, p.tags || [], p.show, p.frame); else box.append(make("div", "tag tc", p.title)); }
  refresh();
}
new ResizeObserver(refresh).observe($("#stage"));

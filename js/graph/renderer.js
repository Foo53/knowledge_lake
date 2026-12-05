// Galaxy レンダラー（Canvas2D、外部ライブラリなし）。
// 3 つの層を分ける：Space（背景の星・非対話）/ Graph（実データの星と関係線・HUD）/ ラベル（DOM、発光させない）。
// 発光は Canvas の中の加算合成スプライトだけで作り、周辺 UI（DOM）には一切フィルターをかけない。
//
// API: setGraph / setView / setAppearance / focusCamera / fitAll / zoomToCluster / resize / dispose
// イベント: onSelect(id) onHover(id) onCluster(genre) onQualityDrop() onLabelsChange()
import { rng } from './layout.js';

const TAU = Math.PI * 2;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;

// 色ごとのスプライト（ハローと核）を共有する
function makeHalo(hex) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rgb = hexToRgb(hex);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, rgba([255, 255, 255], 0.9));
  gr.addColorStop(0.1, rgba(rgb, 0.85));
  gr.addColorStop(0.22, rgba(rgb, 0.42));
  gr.addColorStop(0.4, rgba(rgb, 0.14));
  gr.addColorStop(0.65, rgba(rgb, 0.04));
  gr.addColorStop(1, rgba(rgb, 0));
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return c;
}
function makeCore(hex) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const rgb = hexToRgb(hex);
  const mix = rgb.map((v) => Math.round(v * 0.35 + 255 * 0.65));
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.45, rgba(mix, 1));
  gr.addColorStop(0.8, rgba(rgb, 0.55));
  gr.addColorStop(1, rgba(rgb, 0));
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  return c;
}
// 選択中心の光（白熱した核と細い光条）
function makeBurst() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const m = S / 2;
  let gr = g.createRadialGradient(m, m, 0, m, m, m);
  gr.addColorStop(0, 'rgba(240,253,255,1)');
  gr.addColorStop(0.05, 'rgba(200,248,255,0.95)');
  gr.addColorStop(0.12, 'rgba(40,217,245,0.55)');
  gr.addColorStop(0.3, 'rgba(22,207,241,0.16)');
  gr.addColorStop(0.6, 'rgba(22,207,241,0.04)');
  gr.addColorStop(1, 'rgba(22,207,241,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.13;
    const len = m * (i % 3 === 0 ? 0.95 : 0.55);
    const lg = g.createLinearGradient(m, m, m + Math.cos(a) * len, m + Math.sin(a) * len);
    lg.addColorStop(0, 'rgba(200,248,255,0.35)');
    lg.addColorStop(1, 'rgba(40,217,245,0)');
    g.strokeStyle = lg;
    g.lineWidth = i % 3 === 0 ? 1.4 : 0.8;
    g.beginPath();
    g.moveTo(m, m);
    g.lineTo(m + Math.cos(a) * len, m + Math.sin(a) * len);
    g.stroke();
  }
  return c;
}

export function createRenderer(host, handlers) {
  const h = Object.assign({ onSelect() {}, onHover() {}, onCluster() {}, onQualityDrop() {}, onBackground() {} }, handlers);
  host.classList.add('gx-host');
  const space = document.createElement('canvas');
  space.className = 'gx-space';
  space.setAttribute('aria-hidden', 'true');
  const cv = document.createElement('canvas');
  cv.className = 'gx-graph';
  cv.tabIndex = 0;
  cv.setAttribute('role', 'img');
  const labels = document.createElement('div');
  labels.className = 'gx-labels';
  host.append(space, cv, labels);
  const ctx = cv.getContext('2d');
  const sctx = space.getContext('2d');
  if (!ctx) throw new Error('Canvas を使えません');

  // ---- 状態 ----
  let W = 1, H = 1, dpr = 1;
  let nodes = []; // {id, genre, color, rgb, r, hub, gx,gy,gz, x,y,z, sx,sy,ss,depth,vis, label}
  let byId = new Map();
  let edges = []; // {a, b, kind, inferred, directed, genre}
  let clusters = [];
  const sprites = new Map();
  let burst = null;
  const view = {
    mode: '3d', selected: null, related: new Map(), second: new Set(), filtered: null, cluster: null,
    focus: null, labelsFor: new Map(), labelIds: null,
  };
  const look = { graphIntensity: 0.85, particles: true, quality: 'auto', reduced: false, dprCap: 1.5 };
  const cam = { tx: 0, ty: 0, tz: 0, yaw: -0.18, pitch: 0.16, dist: 1500, panX: 0, panY: 0 };
  let camAnim = null;
  let posAnim = null;
  let hover = null;
  let raf = 0;
  let disposed = false;
  let lastT = 0;
  const frameTimes = [];
  let lowSince = 0;

  function sprite(hex) {
    let s = sprites.get(hex);
    if (!s) {
      s = { halo: makeHalo(hex), core: makeCore(hex), rgb: hexToRgb(hex) };
      sprites.set(hex, s);
    }
    return s;
  }

  // ---- 投影 ----
  // 左のリストや下の詳細シートに隠れる分を除いた「見える領域」の中心に描く
  const inset = { l: 0, b: 0 };
  const VW = () => Math.max(160, W - inset.l);
  const VH = () => Math.max(160, H - inset.b);
  const CX = () => inset.l + VW() / 2;
  const CY = () => VH() / 2;
  function scaleBase() {
    return Math.min(VW() / 1.55, VH() / 1.05) / 800;
  }
  function project(x, y, z) {
    const px = x - cam.tx;
    const py = y - cam.ty;
    const pz = z - cam.tz;
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const x1 = px * cy - pz * sy;
    const z1 = px * sy + pz * cy;
    const y2 = py * cp - z1 * sp;
    const z2 = py * sp + z1 * cp;
    const f = scaleBase() * 1500;
    let depth = z2 + cam.dist;
    let s;
    if (view.mode === '2d') s = f / cam.dist;
    else {
      if (depth < 60) return null;
      s = f / depth;
    }
    return { x: CX() + cam.panX + x1 * s, y: CY() + cam.panY + y2 * s, s, depth };
  }

  // ---- データ ----
  function setGraph(g) {
    const old = new Map(nodes.map((n) => [n.id, n]));
    posAnim = null;
    nodes = g.nodes.map((n) => ({
      id: n.id, genre: n.genre, color: n.color, r: n.r, hub: n.hub, title: n.title, sub: n.sub,
      gx: n.x, gy: n.y, gz: n.z, x: n.x, y: n.y, z: n.z,
      sx: 0, sy: 0, ss: 0, depth: 0, vis: false,
    }));
    // 描き直しでは現在の座標を引き継ぐ（Focus 中に関係の種類を切り替えても飛ばない）
    nodes.forEach((n) => {
      const o = old.get(n.id);
      if (o) { n.x = o.x; n.y = o.y; n.z = o.z; }
    });
    byId = new Map(nodes.map((n, i) => [n.id, i]));
    edges = g.edges
      .map((e) => ({ a: byId.get(e.source), b: byId.get(e.target), kind: e.kind, inferred: e.inferred, directed: e.directed, id: e.id }))
      .filter((e) => e.a != null && e.b != null);
    edges.forEach((e) => (e.genre = nodes[e.a].genre));
    clusters = g.clusters;
    // 全体表示なら、新しい配置（本文の解析後など）へ星を移す。Focus 中は続く setView が配置を決める。
    if (!view.focus) {
      const moved = nodes.some((n) => n.x !== n.gx || n.y !== n.gy || n.z !== n.gz);
      if (moved && !look.reduced && old.size) posAnim = { t0: performance.now(), dur: 620, from: nodes.map((n) => [n.x, n.y, n.z]), to: nodes.map((n) => [n.gx, n.gy, n.gz]) };
      else nodes.forEach((n) => { n.x = n.gx; n.y = n.gy; n.z = n.gz; });
    }
    bounds = { x: 1, y: 1 };
    nodes.forEach((n) => {
      bounds.x = Math.max(bounds.x, Math.abs(n.gx) + 20);
      bounds.y = Math.max(bounds.y, Math.abs(n.gy) + 20);
    });
    paintSpace();
    request();
  }

  // view: { mode, selected, related: Map(id -> {explicit, kinds, dir}), second:Set, filtered:Set|null, cluster, focus:{positions,R1}|null }
  function setView(v, opts) {
    const o = Object.assign({ animate: true }, opts || {});
    const prevFocus = view.focus;
    const prevMode = view.mode;
    Object.assign(view, v);
    if (view.mode !== prevMode) {
      if (view.mode === '2d') {
        cam.yaw = 0;
        cam.pitch = 0;
      }
      paintSpace();
    }
    if (v.focus !== undefined && v.focus !== prevFocus) {
      const target = view.focus ? view.focus.positions : null;
      const from = nodes.map((n) => [n.x, n.y, n.z]);
      const to = nodes.map((n) => {
        if (target && target.has(n.id)) {
          const p = target.get(n.id);
          return [p.x, p.y, p.z];
        }
        return [n.gx, n.gy, n.gz];
      });
      if (o.animate && !look.reduced) posAnim = { t0: performance.now(), dur: 620, from, to };
      else {
        posAnim = null;
        nodes.forEach((n, i) => { n.x = to[i][0]; n.y = to[i][1]; n.z = to[i][2]; });
      }
    }
    request();
  }

  function setAppearance(a) {
    Object.assign(look, a);
    look.dprCap = look.quality === 'high' ? 2 : look.quality === 'low' ? 1 : 1.5;
    resize();
  }

  // ---- カメラ ----
  function animateCam(to, dur) {
    if (look.reduced) {
      Object.assign(cam, to);
      camAnim = null;
    } else camAnim = { t0: performance.now(), dur: dur || 550, from: Object.assign({}, cam), to };
    request();
  }
  let bounds = { x: 800, y: 600 };
  function fitDist() {
    const f = scaleBase() * 1500;
    return clamp(Math.max((bounds.x * f) / (VW() * 0.5), (bounds.y * f) / ((VH() - 90) * 0.5)), 600, 4000);
  }
  function fitAll() {
    animateCam({ tx: 0, ty: 0, tz: 0, panX: 0, panY: 12, dist: fitDist(), yaw: view.mode === '2d' ? 0 : -0.16, pitch: view.mode === '2d' ? 0 : 0.14 });
  }
  function focusCamera() {
    // Focus 配置は原点中心。正面寄りから少し傾けて奥行きを見せる。
    const R1 = view.focus ? view.focus.R1 : 300;
    animateCam({ tx: 0, ty: 0, tz: 0, panX: 0, panY: 0, dist: R1 * 3.55, yaw: view.mode === '2d' ? 0 : -0.1, pitch: view.mode === '2d' ? 0 : 0.12 });
  }
  function zoomToCluster(genre) {
    const c = clusters.find((x) => x.genre === genre);
    if (!c) return;
    animateCam({ tx: c.cx, ty: c.cy, tz: c.cz, panX: 0, panY: 0, dist: 520 + c.radius * 1.6 });
  }
  function zoomBy(k) {
    camAnim = null;
    cam.dist = clamp(cam.dist * k, 220, 4200);
    request();
  }
  function rotateBy(dy, dp) {
    if (view.mode === '2d') return;
    camAnim = null;
    cam.yaw += dy;
    cam.pitch = clamp(cam.pitch + dp, -1.35, 1.35);
    request();
  }
  function panBy(dx, dy) {
    camAnim = null;
    cam.panX += dx;
    cam.panY += dy;
    request();
  }

  // ---- 背景（Space 層）：固定 seed、静的、非対話 ----
  function paintSpace() {
    const m = 60;
    const w = W + m * 2;
    const hh = H + m * 2;
    space.width = Math.round(w * dpr);
    space.height = Math.round(hh * dpr);
    space.style.width = w + 'px';
    space.style.height = hh + 'px';
    space.style.left = -m + 'px';
    space.style.top = -m + 'px';
    const g = sctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = g.createRadialGradient(w * 0.5, hh * 0.5, 0, w * 0.5, hh * 0.5, Math.max(w, hh) * 0.75);
    bg.addColorStop(0, '#071722');
    bg.addColorStop(0.55, '#040E16');
    bg.addColorStop(1, '#02070C');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, hh);
    const r = rng('space-v2');
    // 淡い星雲（データとは無関係の装飾）
    const neb = [[0.3, 0.35, '#1a4f6b'], [0.72, 0.62, '#2b2a66'], [0.55, 0.2, '#13465a'], [0.2, 0.78, '#1d3557']];
    neb.forEach(([x, y, c]) => {
      const rr = Math.max(w, hh) * (0.25 + r() * 0.2);
      const gr = g.createRadialGradient(x * w, y * hh, 0, x * w, y * hh, rr);
      const rgb = hexToRgb(c);
      gr.addColorStop(0, rgba(rgb, 0.16));
      gr.addColorStop(1, rgba(rgb, 0));
      g.fillStyle = gr;
      g.fillRect(0, 0, w, hh);
    });
    const n = Math.round((w * hh) / 1700);
    for (let i = 0; i < n; i++) {
      const x = r() * w;
      const y = r() * hh;
      const big = r() < 0.06;
      const a = (big ? 0.28 : 0.1) + r() * 0.16;
      const tint = r();
      g.fillStyle = tint < 0.7 ? `rgba(200,230,240,${a})` : tint < 0.85 ? `rgba(130,200,255,${a})` : `rgba(190,160,255,${a})`;
      const s = big ? 1.3 : 0.5 + r() * 0.6;
      g.fillRect(x, y, s, s);
    }
  }

  function resize() {
    const rect = host.getBoundingClientRect();
    W = Math.max(1, rect.width);
    H = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, look.dprCap);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px';
    cv.style.height = H + 'px';
    paintSpace();
    request();
  }

  // ---- 描画 ----
  function request() {
    if (!raf && !disposed) raf = requestAnimationFrame(frame);
  }

  function stepAnims(now) {
    let busy = false;
    if (posAnim) {
      const t = clamp((now - posAnim.t0) / posAnim.dur, 0, 1);
      const k = ease(t);
      nodes.forEach((n, i) => {
        const f = posAnim.from[i];
        const to = posAnim.to[i];
        n.x = f[0] + (to[0] - f[0]) * k;
        n.y = f[1] + (to[1] - f[1]) * k;
        n.z = f[2] + (to[2] - f[2]) * k;
      });
      if (t >= 1) posAnim = null;
      else busy = true;
    }
    if (camAnim) {
      const t = clamp((now - camAnim.t0) / camAnim.dur, 0, 1);
      const k = ease(t);
      for (const key in camAnim.to) cam[key] = camAnim.from[key] + (camAnim.to[key] - camAnim.from[key]) * k;
      if (t >= 1) camAnim = null;
      else busy = true;
    }
    return busy;
  }

  function nodeAlpha(n, i) {
    let a = 1;
    if (view.filtered && !view.filtered.has(n.id)) a *= 0.13;
    if (view.focus) {
      const p = view.focus.positions.get(n.id);
      if (p && p.role === 'bg') a *= 0.5;
    } else if (view.selected) {
      if (n.id !== view.selected && !view.related.has(n.id)) a *= 0.3;
    } else if (view.cluster && n.genre !== view.cluster) a *= 0.32;
    return a;
  }

  function frame(now) {
    raf = 0;
    if (disposed) return;
    const busy = stepAnims(now);
    const t0 = performance.now();
    draw(now);
    const particlesOn = look.particles && !look.reduced && look.quality !== 'low' && view.selected && view.focus;
    // 自動画質：連続描画中に重ければ一度だけ知らせる
    if (busy || particlesOn) {
      frameTimes.push(now - (lastT || now));
      if (frameTimes.length > 90) frameTimes.shift();
      if (look.quality === 'auto' && frameTimes.length >= 90) {
        const sorted = frameTimes.slice().sort((a, b) => a - b);
        if (sorted[45] > 40) {
          if (!lowSince) lowSince = now;
          else if (now - lowSince > 2500) {
            lowSince = 0;
            frameTimes.length = 0;
            h.onQualityDrop();
          }
        } else lowSince = 0;
      }
    } else frameTimes.length = 0;
    lastT = now;
    space.style.transform = view.mode === '2d' ? `translate(${clamp(cam.panX * 0.04, -50, 50)}px,${clamp(cam.panY * 0.04, -50, 50)}px)` : `translate(${clamp(-cam.yaw * 40 + cam.panX * 0.04, -55, 55)}px,${clamp(cam.pitch * 30 + cam.panY * 0.04, -55, 55)}px)`;
    if ((busy || particlesOn) && !document.hidden) request();
    host.dataset.drawMs = (performance.now() - t0).toFixed(1);
  }

  function draw(now) {
    const g = ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const gi = clamp(look.graphIntensity, 0, 1.25);
    const k = gi / 0.85; // Balanced を 1 とする係数
    const low = look.quality === 'low';
    const s0 = scaleBase() * 1500 / 1500;

    // 投影
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const p = project(n.x, n.y, n.z);
      if (!p || p.x < -80 || p.x > W + 80 || p.y < -80 || p.y > H + 80) {
        n.vis = false;
        if (p) { n.sx = p.x; n.sy = p.y; n.ss = p.s; n.depth = p.depth; }
        continue;
      }
      n.vis = true;
      n.sx = p.x;
      n.sy = p.y;
      n.ss = p.s;
      n.depth = p.depth;
    }
    const fogOf = (n) => (view.mode === '2d' ? 0 : clamp((n.depth - cam.dist + 300) / 1900, 0, 1));

    // HUD（装飾）：関係線と混同しないよう細い点線・目盛り。中心の背後に描く。
    const center = view.selected != null ? nodes[byId.get(view.selected)] : null;
    if (view.focus && center && center.vis) drawFocusHud(g, center, gi);
    else if (!view.focus) drawOverviewHud(g, gi);

    // 関係線
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    if (view.focus && center) drawFocusEdges(g, center, k, now, low);
    else drawOverviewEdges(g, k, low);

    // 星：遠い順
    const order = [];
    for (let i = 0; i < nodes.length; i++) if (nodes[i].vis) order.push(i);
    order.sort((a, b) => nodes[b].depth - nodes[a].depth);
    for (const i of order) {
      const n = nodes[i];
      const sp = sprite(n.color);
      const fog = fogOf(n);
      const a = nodeAlpha(n, i) * (1 - 0.62 * fog);
      const isSel = n.id === view.selected;
      const rel = view.related.get(n.id);
      const fp = view.focus ? view.focus.positions.get(n.id) : null;
      let r = n.r;
      if (isSel) r = 8.5;
      else if (fp && fp.role === 'bg') r = Math.min(r, 2.2) * 0.85;
      else if (fp && fp.role === 'first') r = Math.max(r, n.hub ? 6 : 4.6);
      else if (fp && fp.role === 'second') r = Math.max(r, 3.2);
      const zoom = clamp(n.ss / s0, 0.5, 2.4);
      const rc = clamp(r * (isSel ? 1 : zoom), 0.8, isSel ? 11 : 9);
      // ハロー
      if (!(low && a < 0.5)) {
        const hr = rc * (isSel ? 6 : fp && fp.role === 'first' ? 5.2 : fp && fp.role === 'second' ? 4.4 : n.hub ? 4.6 : 3.8) * (0.75 + 0.25 * k);
        g.globalAlpha = clamp(a * (rel || isSel ? 1 : 0.8) * (0.25 + 0.75 * Math.min(k, 1.35)), 0, 1);
        g.drawImage(sp.halo, n.sx - hr, n.sy - hr, hr * 2, hr * 2);
      }
      // 核（発光を弱めても見えるように別に描く）
      g.globalAlpha = clamp(a * 1.1, 0, 1);
      const cr = rc * 1.15;
      g.drawImage(sp.core, n.sx - cr, n.sy - cr, cr * 2, cr * 2);
      if (hover === n.id && !isSel) {
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 0.9;
        g.strokeStyle = '#A5E9F3';
        g.lineWidth = 1;
        g.beginPath();
        g.arc(n.sx, n.sy, rc + 5, 0, TAU);
        g.stroke();
        g.globalCompositeOperation = 'lighter';
      }
    }
    // 選択中心の核
    if (center && center.vis) {
      const bs = (view.focus ? 175 : 90) * (0.55 + 0.45 * Math.min(k, 1.35));
      g.globalAlpha = clamp(0.35 + 0.65 * Math.min(k, 1.3), 0.3, 1);
      g.drawImage(burst || (burst = makeBurst()), center.sx - bs, center.sy - bs, bs * 2, bs * 2);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = 'rgba(165,233,243,0.85)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(center.sx, center.sy, 13, 0, TAU);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    placeLabels();
  }

  function drawOverviewEdges(g, k, low) {
    // 分類色ごと・明示/推定ごとにまとめて描く（推定は破線）
    const groups = new Map();
    const sel = view.selected;
    for (const e of edges) {
      const A = nodes[e.a];
      const B = nodes[e.b];
      if (!A.vis && !B.vis) continue;
      if (low && e.inferred && !sel) continue;
      const touches = sel && (A.id === sel || B.id === sel);
      const filteredOut = view.filtered && (!view.filtered.has(A.id) || !view.filtered.has(B.id));
      let alpha;
      if (sel) alpha = touches ? (e.inferred ? 0.45 : 0.8) : 0.035;
      else alpha = e.inferred ? 0.075 : 0.16;
      if (view.cluster && !sel && A.genre !== view.cluster && B.genre !== view.cluster) alpha *= 0.3;
      if (filteredOut) alpha *= 0.15;
      const key = `${touches ? 'T' : 'n'}|${e.inferred ? 'i' : 'x'}|${A.color}|${alpha.toFixed(3)}`;
      let grp = groups.get(key);
      if (!grp) groups.set(key, (grp = { color: A.color, inferred: e.inferred, alpha, touches, list: [] }));
      grp.list.push(A, B);
    }
    groups.forEach((grp) => {
      const rgb = sprite(grp.color).rgb;
      g.strokeStyle = rgba(rgb, clamp(grp.alpha * (0.55 + 0.45 * k), 0, 1));
      g.lineWidth = grp.touches ? 1.3 : 0.7;
      g.setLineDash(grp.inferred ? [3, 4] : []);
      g.beginPath();
      for (let i = 0; i < grp.list.length; i += 2) {
        g.moveTo(grp.list[i].sx, grp.list[i].sy);
        g.lineTo(grp.list[i + 1].sx, grp.list[i + 1].sy);
      }
      g.stroke();
    });
    g.setLineDash([]);
  }

  function drawFocusEdges(g, C, k, now, low) {
    const pos = view.focus.positions;
    // 2 ホップ（親 → 子）
    g.setLineDash([]);
    for (const e of edges) {
      const A = nodes[e.a];
      const B = nodes[e.b];
      const pa = pos.get(A.id);
      const pb = pos.get(B.id);
      if (!pa || !pb) continue;
      const isSecond = (pa.role === 'second' && pa.parent === B.id) || (pb.role === 'second' && pb.parent === A.id);
      const bothFirst = pa.role === 'first' && pb.role === 'first';
      if (!isSecond && !bothFirst) continue;
      if (!A.vis && !B.vis) continue;
      const rgb = sprite((pa.role === 'second' ? B : A).color).rgb;
      g.strokeStyle = rgba(rgb, (isSecond ? 0.55 : 0.16) * (0.55 + 0.45 * k));
      g.lineWidth = isSecond ? 1 : 0.7;
      g.setLineDash(e.inferred ? [3, 4] : []);
      g.beginPath();
      g.moveTo(A.sx, A.sy);
      g.lineTo(B.sx, B.sy);
      g.stroke();
    }
    g.setLineDash([]);
    // 中心から直接の関係：細い発光線（幅広の淡い線 + 細い明るい線）
    let animated = 0;
    const tSec = now / 1000;
    view.related.forEach((rel, id) => {
      const i = byId.get(id);
      if (i == null) return;
      const B = nodes[i];
      const p = pos.get(id);
      if (!p || p.role !== 'first') return;
      const rgb = sprite(B.color).rgb;
      const dashed = !rel.explicit;
      const grad = g.createLinearGradient(C.sx, C.sy, B.sx, B.sy);
      grad.addColorStop(0, `rgba(200,248,255,${0.75 * Math.min(k, 1.2)})`);
      grad.addColorStop(0.5, rgba(rgb, (rel.explicit ? 0.62 : 0.4) * Math.min(k, 1.2)));
      grad.addColorStop(1, rgba(rgb, (rel.explicit ? 0.85 : 0.5) * Math.min(k, 1.2)));
      g.strokeStyle = grad;
      if (!low) {
        g.globalAlpha = 0.22;
        g.lineWidth = 4;
        g.setLineDash(dashed ? [5, 6] : []);
        g.beginPath();
        g.moveTo(C.sx, C.sy);
        g.lineTo(B.sx, B.sy);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.lineWidth = rel.explicit ? 1.25 : 1;
      g.setLineDash(dashed ? [5, 6] : []);
      g.beginPath();
      g.moveTo(C.sx, C.sy);
      g.lineTo(B.sx, B.sy);
      g.stroke();
      g.setLineDash([]);
      // 粒子：向きのある明示関係だけ、最大 24 本
      if (rel.explicit && look.particles && !look.reduced && !low && animated < 24) {
        animated++;
        const outward = rel.dir !== 'in';
        const ph = ((tSec / 2.4 + (i % 7) / 7) % 1);
        const t = outward ? ph : 1 - ph;
        const x = C.sx + (B.sx - C.sx) * t;
        const y = C.sy + (B.sy - C.sy) * t;
        const ps = 7;
        g.globalAlpha = 0.9 * Math.sin(Math.PI * ph);
        g.drawImage(sprite(B.color).halo, x - ps, y - ps, ps * 2, ps * 2);
        g.globalAlpha = 1;
      }
    });
  }

  function ringPath(g, cx, cy, cz, rad, axis, steps) {
    g.beginPath();
    let started = false;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * TAU;
      let x, y, z;
      if (axis === 'z') { x = cx + Math.cos(a) * rad; y = cy + Math.sin(a) * rad; z = cz; }
      else if (axis === 'y') { x = cx + Math.cos(a) * rad; y = cy; z = cz + Math.sin(a) * rad; }
      else { x = cx; y = cy + Math.cos(a) * rad; z = cz + Math.sin(a) * rad; }
      const p = project(x, y, z);
      if (!p) { started = false; continue; }
      if (!started) { g.moveTo(p.x, p.y); started = true; } else g.lineTo(p.x, p.y);
    }
  }

  function drawFocusHud(g, C, gi) {
    const R1 = view.focus.R1;
    const s = C.ss;
    const a = 0.55 + 0.45 * Math.min(gi / 0.85, 1.3);
    g.save();
    g.globalCompositeOperation = 'lighter';
    // 球面の経緯線（3D）
    g.strokeStyle = `rgba(121,201,214,${0.05 * a})`;
    g.lineWidth = 0.8;
    const G = R1 * 1.18;
    for (let i = -2; i <= 2; i++) {
      const lat = (i / 3) * (Math.PI / 2);
      const y = Math.sin(lat) * G;
      ringPath(g, 0, y, 0, Math.cos(lat) * G, 'y', 72);
      g.stroke();
    }
    for (let m = 0; m < 6; m++) {
      const ang = (m / 6) * Math.PI;
      g.beginPath();
      let st = false;
      for (let i = 0; i <= 72; i++) {
        const t = (i / 72) * TAU;
        const x = Math.cos(t) * G * Math.cos(ang);
        const z = Math.cos(t) * G * Math.sin(ang);
        const y = Math.sin(t) * G;
        const p = project(x, y, z);
        if (!p) { st = false; continue; }
        if (!st) { g.moveTo(p.x, p.y); st = true; } else g.lineTo(p.x, p.y);
      }
      g.stroke();
    }
    // 軌道（点線）
    g.setLineDash([1, 7]);
    g.strokeStyle = `rgba(121,201,214,${0.22 * a})`;
    g.lineWidth = 1;
    ringPath(g, 0, 0, 0, R1, 'z', 120);
    g.stroke();
    // 足もとの台座（水平の楕円）
    g.setLineDash([]);
    g.strokeStyle = `rgba(40,217,245,${0.1 * a})`;
    g.lineWidth = 1.2;
    ringPath(g, 0, R1 * 1.05, 0, R1 * 0.75, 'y', 96);
    g.stroke();
    g.strokeStyle = `rgba(40,217,245,${0.06 * a})`;
    ringPath(g, 0, R1 * 1.05, 0, R1 * 0.5, 'y', 96);
    g.stroke();
    // 中心の精密リング（画面平面）
    const cx = C.sx;
    const cy = C.sy;
    const base = clamp(R1 * s * 1.15, 130, 560);
    g.strokeStyle = `rgba(121,201,214,${0.4 * a})`;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, base * 0.15, 0, TAU);
    g.stroke();
    // 分割リング
    g.lineWidth = 2.2;
    g.strokeStyle = `rgba(40,217,245,${0.34 * a})`;
    for (let i = 0; i < 12; i++) {
      const st = (i / 12) * TAU + 0.05;
      g.beginPath();
      g.arc(cx, cy, base * 0.21, st, st + (i % 3 === 0 ? 0.36 : 0.2));
      g.stroke();
    }
    // 目盛り
    g.lineWidth = 1;
    g.strokeStyle = `rgba(121,201,214,${0.26 * a})`;
    g.beginPath();
    for (let i = 0; i < 72; i++) {
      const t = (i / 72) * TAU;
      const r0 = base * 0.27;
      const r1 = r0 + (i % 6 === 0 ? 7 : 3);
      g.moveTo(cx + Math.cos(t) * r0, cy + Math.sin(t) * r0);
      g.lineTo(cx + Math.cos(t) * r1, cy + Math.sin(t) * r1);
    }
    g.stroke();
    g.strokeStyle = `rgba(121,201,214,${0.14 * a})`;
    g.setLineDash([2, 5]);
    g.beginPath();
    g.arc(cx, cy, base * 0.36, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = `rgba(40,217,245,${0.18 * a})`;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, cy, base * 0.44, -0.6, 0.35);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, base * 0.44, Math.PI - 0.6, Math.PI + 0.35);
    g.stroke();
    g.restore();
  }

  function drawOverviewHud(g, gi) {
    const a = 0.5 + 0.5 * Math.min(gi / 0.85, 1.3);
    g.save();
    g.globalCompositeOperation = 'lighter';
    if (look.quality !== 'low') {
      clusters.forEach((c) => {
        const p = project(c.cx, c.cy, c.cz);
        if (!p) return;
        const rad = c.radius * p.s * 1.25;
        const rgb = sprite(c.color).rgb;
        const dim = (view.cluster && view.cluster !== c.genre) || view.selected ? 0.4 : 1;
        const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
        gr.addColorStop(0, rgba(rgb, 0.13 * a * dim));
        gr.addColorStop(0.45, rgba(rgb, 0.05 * a * dim));
        gr.addColorStop(1, rgba(rgb, 0));
        g.fillStyle = gr;
        g.fillRect(p.x - rad, p.y - rad, rad * 2, rad * 2);
      });
    }
    g.setLineDash([1, 8]);
    g.strokeStyle = `rgba(121,201,214,${0.13 * a})`;
    g.lineWidth = 1;
    ringPath(g, 0, 0, 0, 1020, 'z', 160);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = `rgba(121,201,214,${0.05 * a})`;
    ringPath(g, 0, 0, 0, 1120, 'z', 160);
    g.stroke();
    g.restore();
  }

  // ---- ラベル（DOM、発光なし） ----
  const pool = [];
  const sizeCache = new Map();
  let reserved = [];
  function measure(el, key) {
    let s = sizeCache.get(key);
    if (!s) {
      el.hidden = false;
      el.style.transform = 'translate(-9999px,-9999px)';
      s = [el.offsetWidth, el.offsetHeight];
      if (s[0]) sizeCache.set(key, s);
    }
    return s;
  }
  function labelEl(i) {
    let el = pool[i];
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'gx-label';
      el.innerHTML = '<span class="gx-dot"></span><span class="gx-t"></span><span class="gx-s"></span>';
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (el.dataset.cluster) h.onCluster(el.dataset.cluster);
        else if (el.dataset.id) h.onSelect(el.dataset.id);
      });
      el.addEventListener('pointerenter', () => {
        if (el.dataset.id) setHover(el.dataset.id);
      });
      labels.appendChild(el);
      pool[i] = el;
    }
    return el;
  }

  function placeLabels() {
    const want = [];
    const pos = view.focus ? view.focus.positions : null;
    if (view.focus && view.selected != null) {
      const C = nodes[byId.get(view.selected)];
      if (C && C.vis) want.push({ id: C.id, x: C.sx, y: C.sy + 26, title: C.title, sub: C.sub, kind: 'center', color: C.color, prio: 100 });
      view.related.forEach((rel, id) => {
        const n = nodes[byId.get(id)];
        const p = pos.get(id);
        if (!n || !n.vis || !p || p.role !== 'first') return;
        const right = n.sx >= C.sx;
        want.push({ id, x: n.sx + (right ? 14 : -14), y: n.sy, title: n.title, sub: rel.label, kind: right ? 'right' : 'left', color: n.color, prio: (rel.explicit ? 60 : 40) + rel.weight });
      });
    } else {
      if (view.selected != null) {
        const C = nodes[byId.get(view.selected)];
        if (C && C.vis) want.push({ id: C.id, x: C.sx + 16, y: C.sy, title: C.title, sub: C.sub, kind: 'right sel', color: C.color, prio: 100 });
      }
      // 絞り込み中は、該当する星に名前を出す（重なるものは優先度の低い順に省く）
      if (view.labelIds) {
        view.labelIds.forEach((id, rank) => {
          if (id === view.selected) return;
          const n = nodes[byId.get(id)];
          if (n && n.vis) want.push({ id, x: n.sx + 10, y: n.sy, title: n.title, sub: '', kind: 'right item', color: n.color, prio: 45 - rank * 0.01, isNew: Boolean(view.newIds && view.newIds.has(id)) });
        });
      }
      clusters.forEach((c) => {
        const p = project(c.cx, c.cy, c.cz);
        if (!p) return;
        const dx = p.x - (CX() + cam.panX);
        const dy = p.y - (CY() + cam.panY);
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const off = Math.min(c.radius * p.s * 0.7, 120);
        const isCenter = d < 40;
        want.push({
          cluster: c.genre, x: p.x + (isCenter ? 0 : (dx / d) * off), y: p.y + (isCenter ? -off * 0.2 : (dy / d) * off),
          title: c.name, sub: view.newGenres && view.newGenres.get(c.genre) ? `${c.count} 件・新着 ${view.newGenres.get(c.genre)}` : `${c.count} 件`, kind: 'cluster', color: c.color, isNew: Boolean(view.newGenres && view.newGenres.has(c.genre)), prio: (view.labelIds && view.labelIds.length ? 20 : 50) + c.count / 10, anchorX: p.x, anchorY: p.y,
        });
      });
    }
    if (hover && hover !== view.selected && h.hoverLabel !== false) {
      const n = nodes[byId.get(hover)];
      if (n && n.vis && !want.some((w) => w.id === hover)) want.push({ id: n.id, x: n.sx + 14, y: n.sy, title: n.title, sub: n.sub, kind: 'right hover', color: n.color, prio: 200 });
    }
    want.sort((a, b) => b.prio - a.prio);
    const boxes = [];
    let used = 0;
    for (const w of want) {
      const el = labelEl(used);
      const tl = w.title.length > 26 ? w.title.slice(0, 25) + '…' : w.title;
      el.querySelector('.gx-t').textContent = tl;
      el.querySelector('.gx-s').textContent = w.sub || '';
      el.querySelector('.gx-dot').style.background = w.color;
      el.className = `gx-label ${w.kind}${w.isNew ? ' is-new' : ''}`;
      if (w.cluster) {
        el.dataset.cluster = w.cluster;
        delete el.dataset.id;
        el.title = `${w.title}（${w.sub}）にカメラを移動`;
      } else {
        el.dataset.id = w.id;
        delete el.dataset.cluster;
        el.title = w.title;
      }
      const [wpx, hpx] = measure(el, w.kind + '|' + tl + '|' + (w.sub || '') + (w.isNew ? '|new' : ''));
      const overlaps = (box) => boxes.concat(reserved).some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]));
      const y0 = w.kind === 'center' ? w.y : w.y - hpx / 2;
      const isLeft = w.kind.indexOf('left') === 0;
      const xOf = (left) => (left ? w.x - wpx : w.kind === 'center' || w.kind === 'cluster' ? w.x - wpx / 2 : w.x);
      let x0 = xOf(isLeft);
      let box = [x0, y0, x0 + wpx, y0 + hpx];
      // はみ出す・重なるときは反対側を試す
      if ((x0 < 4 || x0 + wpx > W - 4 || overlaps(box)) && (w.kind === 'left' || w.kind === 'right')) {
        const alt = isLeft ? w.x + 28 : w.x - 28 - wpx;
        const altBox = [alt, y0, alt + wpx, y0 + hpx];
        if (alt >= 4 && alt + wpx <= W - 4 && !overlaps(altBox)) {
          x0 = alt;
          box = altBox;
        }
      }
      x0 = clamp(x0, 4, Math.max(4, W - wpx - 4));
      box = [x0, y0, x0 + wpx, y0 + hpx];
      const hit = overlaps(box);
      if ((hit && w.prio < 100) || y0 < 2 || y0 + hpx > H - 2) {
        el.hidden = true;
        used++;
        continue;
      }
      boxes.push(box);
      el.hidden = false;
      el.style.transform = `translate(${Math.round(x0)}px,${Math.round(y0)}px)`;
      if (w.kind === 'cluster') {
        // 引き出し線
        ctx.strokeStyle = 'rgba(162,183,192,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(w.anchorX, w.anchorY);
        ctx.lineTo(clamp(w.anchorX, x0, x0 + wpx), w.anchorY < y0 ? y0 : y0 + hpx);
        ctx.stroke();
      }
      used++;
    }
    for (let i = used; i < pool.length; i++) pool[i].hidden = true;
  }

  // ---- 入力 ----
  function pick(x, y) {
    let best = null;
    let bd = Infinity;
    for (const n of nodes) {
      if (!n.vis) continue;
      const dx = n.sx - x;
      const dy = n.sy - y;
      const d = dx * dx + dy * dy;
      const isBg = view.focus && view.focus.positions.get(n.id) && view.focus.positions.get(n.id).role === 'bg';
      const rad = isBg ? 6 : 11;
      if (d < rad * rad && d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }
  function setHover(id) {
    if (hover === id) return;
    hover = id;
    cv.style.cursor = id ? 'pointer' : 'grab';
    h.onHover(id);
    request();
  }

  const pointers = new Map();
  let drag = null;
  let pinch = null;
  function onDown(e) {
    cv.focus({ preventScroll: true });
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cv.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: cam.dist };
      drag = null;
      return;
    }
    drag = { x: e.clientX, y: e.clientY, moved: 0, pan: e.button === 2 || e.shiftKey || view.mode === '2d' };
    camAnim = null;
  }
  function onMove(e) {
    const rect = cv.getBoundingClientRect();
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      cam.dist = clamp(pinch.dist * (pinch.d / Math.max(d, 1)), 220, 4200);
      request();
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.pan) panBy(dx, dy);
      else rotateBy(dx * 0.005, dy * 0.005);
      return;
    }
    const n = pick(e.clientX - rect.left, e.clientY - rect.top);
    setHover(n ? n.id : null);
  }
  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.moved < 5 && e.button !== 2) {
      const rect = cv.getBoundingClientRect();
      const n = pick(e.clientX - rect.left, e.clientY - rect.top);
      if (n) h.onSelect(n.id);
      else h.onBackground();
    }
  }
  function onWheel(e) {
    e.preventDefault();
    zoomBy(Math.exp(e.deltaY * 0.0012));
  }
  function onKey(e) {
    const step = 0.08;
    const map = {
      ArrowLeft: () => (view.mode === '2d' ? panBy(30, 0) : rotateBy(-step, 0)),
      ArrowRight: () => (view.mode === '2d' ? panBy(-30, 0) : rotateBy(step, 0)),
      ArrowUp: () => (view.mode === '2d' ? panBy(0, 30) : rotateBy(0, -step)),
      ArrowDown: () => (view.mode === '2d' ? panBy(0, -30) : rotateBy(0, step)),
      '+': () => zoomBy(0.85),
      '=': () => zoomBy(0.85),
      '-': () => zoomBy(1.18),
    };
    if (map[e.key]) {
      e.preventDefault();
      map[e.key]();
    }
  }
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('pointerleave', () => !drag && setHover(null));
  cv.addEventListener('wheel', onWheel, { passive: false });
  cv.addEventListener('keydown', onKey);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('contextlost', () => (host.dataset.lost = '1'));
  cv.addEventListener('contextrestored', () => {
    delete host.dataset.lost;
    sprites.clear();
    burst = null;
    paintSpace();
    request();
  });
  const ro = new ResizeObserver(() => resize());
  ro.observe(host);
  const onVis = () => !document.hidden && request();
  document.addEventListener('visibilitychange', onVis);
  resize();

  return {
    setGraph,
    setView,
    setAppearance,
    fitAll,
    focusCamera,
    zoomToCluster,
    zoomBy,
    request,
    get canvas() { return cv; },
    setReserved(rects) { reserved = rects; request(); },
    hover(id) { setHover(id || null); },
    setInset(l, b) {
      if (inset.l === l && inset.b === b) return;
      inset.l = l;
      inset.b = b;
      request();
    },
    screenPos(id) {
      const n = nodes[byId.get(id)];
      return n && n.vis ? { x: n.sx, y: n.sy, r: n.r } : null;
    },
    get camera() { return Object.assign({}, cam); },
    setCamera(c) { Object.assign(cam, c); request(); },
    animateCamera(c) { animateCam(Object.assign({}, c)); },
    stats() { return { nodes: nodes.length, visible: nodes.filter((n) => n.vis).length, edges: edges.length, drawMs: Number(host.dataset.drawMs || 0) }; },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      sprites.clear();
      host.innerHTML = '';
    },
  };
}

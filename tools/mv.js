// ひらく島の紹介MV（縦 1080×1920・30コマ/秒）を作る道具
//
// しくみ:
//   ゲームをヘッドレスの Chrome で開き、時計を自分で進めながら 1コマずつ撮る（速さに左右されず、毎回同じ絵になる）。
//   撮るときだけ index.html を読みかえて、描画の細かさ・昼夜・確認用の出入り口を足す（公開している index.html は変えない）。
//   字幕や写真の枠は、同じページの上に重ねて描く。曲は audio/bgm/island.m4a の一部、効果音は audio/se/*.wav を、撮った時刻に合わせて混ぜる。
//   動画にまとめるのは tools/mv-encode.swift（macOS の AVFoundation。ffmpeg は使わない）。
//
// 準備:
//   1. プロジェクトのフォルダで  python3 -m http.server 8765 --bind 127.0.0.1
//   2. Dropbox の外の作業用フォルダで  npm i puppeteer-core  （node_modules をこのフォルダに置かない）
//   3. Xcode（swiftc）と、macOS に入っている afconvert を使う
// 使い方（プロジェクトのフォルダで。<作業> は Dropbox の外のフォルダ）:
//   NODE_PATH=<作業>/node_modules node tools/mv.js frames <作業> [場面名…]   コマを撮る（<作業>/frames/<場面>/00001.jpg）
//   NODE_PATH=…                   node tools/mv.js audio  <作業>             音を混ぜる（<作業>/audio.m4a）
//   NODE_PATH=…                   node tools/mv.js encode <作業>             mv/hiraku-jima-mv.mp4（1080×1920）と mv/hiraku-jima-mv-web.mp4（720×1280）、mv/poster.jpg
//   NODE_PATH=…                   node tools/mv.js check  <作業>             できた mp4 を Chrome で開いて、長さ・大きさ・音と映像が入っていることを確かめる（<作業>/check_*.jpg にコマの一覧）
//   NODE_PATH=…                   node tools/mv.js sheet  <作業>             場面ごとのコマを間引いて並べた一覧（確認用。<作業>/sheet_*.jpg）
//   frames に --every 9 を付けると、9コマおきにだけ撮る（構図の下見）
// 音は出さない設定（--mute-audio）で動かす。Chrome は /Applications にあるものを使う。
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const URL = 'http://localhost:8765/';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FPS = 30, VW = 432, VH = 768, DPR = 2.5;          // 432×768 を 2.5倍で撮ると 1080×1920
const BAR = 27, LEAD = 12;                               // 曲の1小節は 0.9秒（27コマ）。頭に 0.4秒（12コマ）の入り
const MUSIC_START = 27.418;                              // 曲のこの秒から使う（動画の 0.4秒めが、曲の 27.818秒＝静かな出だし）

// ---------------------------------------------------------------- 撮るときだけ index.html に入れる変更
const PATCHES = [
  ['renderer.setPixelRatio(Math.min(devicePixelRatio, PR_MAX));', 'renderer.setPixelRatio(devicePixelRatio);'],
  ['const perf={on:true,', 'const perf={on:false,'],                     // 速さを見て細かさや影を下げる処理は、撮るときは止める
  ['dayT = ((now/1000+75)/240)%1;', 'dayT = (window.__mvDay!=null ? window.__mvDay : ((now/1000+75)/240))%1;'],
  ['function sfx(k){', 'function sfx(k){ (window.__sfx=window.__sfx||[]).push([performance.now(), k]);'],
  ['function tipOf(i){', 'function tipOf(i){ if (window.__mvNoTip) return 0;'],
  ['function dayEvent(dstr){', 'function dayEvent(dstr){ if (window.__mvEv) return DAY_EVENTS.find(e=>e.k===window.__mvEv)||DAY_EVENTS[0];'],
  ['window.__hiraku = {', 'window.__hiraku = { scene, world, buildMeshes, particles, refreshTile, flushInstances, pop, puff, burst, float, toast, overlay, closeOv, FUSIONS, showDiscovery, renderTabs, setHint, get chatS(){ return chat; }, '],
];
function patchedHtml() {
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const [a, b] of PATCHES) { const n = html.split(a).length - 1; if (n !== 1) throw new Error(`index.html の中に「${a}」が ${n} 個ある（1個のはず）。tools/mv.js の PATCHES を直すこと`); html = html.replace(a, () => b); }
  return html;
}

// ---------------------------------------------------------------- ページの時計を自分で進める
const CLOCK = (seed) => {
  let vt = 0; const base = new Date(2026, 3, 10, 9, 0, 0).getTime();   // 4月10日の朝9時から
  const RealDate = Date;
  performance.now = () => vt;
  class VDate extends RealDate { constructor(...a) { if (a.length === 0) super(base + vt); else super(...a); } static now() { return base + vt; } }
  window.Date = VDate;
  let tid = 1; const timers = new Map();
  window.setTimeout = (fn, ms, ...a) => { const id = tid++; timers.set(id, { t: vt + Math.max(0, ms || 0), fn, a, rep: 0 }); return id; };
  window.setInterval = (fn, ms, ...a) => { const id = tid++; timers.set(id, { t: vt + Math.max(1, ms || 0), fn, a, rep: Math.max(1, ms || 0) }); return id; };
  window.clearTimeout = window.clearInterval = id => { timers.delete(id); };
  let rid = 1, rafs = new Map();
  window.requestAnimationFrame = cb => { const id = rid++; rafs.set(id, cb); return id; };
  window.cancelAnimationFrame = id => { rafs.delete(id); };
  let s = seed >>> 0; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  try { delete Navigator.prototype.serviceWorker; } catch (e) {}
  try { localStorage.clear(); } catch (e) {}                              // 前に撮った時のセーブを読まない（いつも新しい島から）
  window.__clock = {
    now: () => vt,
    step(dt) {
      vt += dt;
      for (;;) { let nx = null; for (const [id, t] of timers) if (t.t <= vt && (!nx || t.t < nx[1].t)) nx = [id, t]; if (!nx) break; const [id, t] = nx; if (t.rep) t.t += t.rep; else timers.delete(id); try { t.fn(...t.a); } catch (e) { console.error(e); } }
      const cur = rafs; rafs = new Map(); for (const cb of cur.values()) { try { cb(vt); } catch (e) { console.error(e); } }
      // CSS の動き（transition / animation）も、この時計で進める
      for (const a of document.getAnimations()) { try { if (a.playState !== 'paused') a.pause(); a.__t = (a.__t || 0) + dt; const end = a.effect && a.effect.getComputedTiming().endTime; if (isFinite(end) && a.__t >= end) a.finish(); else a.currentTime = a.__t; } catch (e) {} }
    },
  };
};

// ---------------------------------------------------------------- ページに入れる部品（字幕・はんこ・写真の枠・カメラ）
const KIT = () => {
  const H = window.__hiraku, N = 32;
  const css = document.createElement('style');
  css.textContent = `
    body.mv-noui #top, body.mv-noui #side, body.mv-noui #bottom, body.mv-noui #toast, body.mv-noui #info, body.mv-noui #bubble, body.mv-noui .fl, body.mv-noui #ov, body.mv-noui #visit { display:none !important; }
    body.mv-nochat .cb { display:none !important; }
    #loading { display:none !important; }
    #mv { position:fixed; inset:0; z-index:9000; pointer-events:none; overflow:hidden; font-family:'Yusei Magic','Hiragino Maru Gothic ProN',sans-serif; color:#4a382a; }
    #mvDesk { position:fixed; inset:0; z-index:-1; background:#f8f0dc; }
    #mv .tape { position:absolute; left:50%; top:0; white-space:nowrap; padding:7px 20px 8px; background:#fffaf0; font-size:23px; line-height:1.3; letter-spacing:.02em; box-shadow:0 3px 0 rgba(74,56,42,.3);
      clip-path:polygon(0 0,100% 0,calc(100% - 5px) 25%,100% 50%,calc(100% - 5px) 75%,100% 100%,0 100%,5px 75%,0 50%,5px 25%); will-change:transform; }
    #mv .tape.y { background:#f6c443; }
    #mv .note { position:absolute; left:50%; top:0; white-space:nowrap; font-size:24px; color:#d2452d; }
    #mv .stamp { position:absolute; left:50%; top:0; width:112px; height:112px; margin:-56px 0 0 -56px; border-radius:50%; border:4px solid #e2573f; color:#e2573f; display:flex; align-items:center; justify-content:center; font-size:27px; line-height:1.1; text-align:center; background:rgba(255,250,240,.9); }
    #mv .stamp.big { font-size:60px; }
    #mv .stamp::after { content:''; position:absolute; inset:5px; border-radius:50%; border:1.5px solid #e2573f; }
    #mv .ring { position:absolute; left:0; top:0; width:44px; height:44px; margin:-22px 0 0 -22px; border-radius:50%; border:3px solid #4a382a; background:rgba(255,250,240,.35); }
    #mv .title { position:absolute; left:0; right:0; top:0; text-align:center; font-size:66px; letter-spacing:.06em; }
    #mv .sub { position:absolute; left:0; right:0; top:0; text-align:center; font-size:21px; letter-spacing:.08em; }
    #mv .small { position:absolute; left:0; right:0; top:0; text-align:center; font-size:12.5px; line-height:1.7; color:#8b7765; font-family:'Hiragino Maru Gothic ProN',sans-serif; }
    #mv .url { position:absolute; left:50%; top:0; white-space:nowrap; padding:8px 18px 9px; background:#fffaf0; border:2px solid #4a382a; border-radius:8px; box-shadow:0 4px 0 #4a382a; font-size:17px; font-family:'Hiragino Maru Gothic ProN',sans-serif; font-weight:600; }
    #mvFrame { position:fixed; inset:0; z-index:8000; pointer-events:none; transform-origin:50% 50%; box-sizing:border-box; border:0 solid #fffaf0; }
    #mvFrame .tp { position:absolute; width:86px; height:26px; background:rgba(246,196,67,.86); box-shadow:0 2px 0 rgba(74,56,42,.18); }
    #mvShade { position:fixed; inset:0; z-index:7990; pointer-events:none; background:rgba(74,56,42,.22); transform-origin:50% 50%; }
    #gl { transform-origin:50% 50%; }
    #top, #bottom, #side { will-change:transform; }
  `;
  document.head.appendChild(css);
  const desk = document.createElement('div'); desk.id = 'mvDesk';
  // 紙のざらつき（about.html と同じ作り方）
  desk.style.backgroundImage = `url("data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .29  0 0 0 0 .22  0 0 0 0 .16  0 0 0 .11 0"/></filter><rect width="300" height="300" filter="url(%23n)"/></svg>').replace(/%2523/g, '%23')}")`;
  document.body.appendChild(desk);
  const shade = document.createElement('div'); shade.id = 'mvShade'; shade.style.display = 'none'; document.body.appendChild(shade);
  const frame = document.createElement('div'); frame.id = 'mvFrame'; frame.style.display = 'none'; frame.innerHTML = '<div class="tp" style="left:-30px;top:-10px;transform:rotate(-38deg)"></div><div class="tp" style="right:-30px;top:-10px;transform:rotate(36deg)"></div>'; document.body.appendChild(frame);
  const root = document.createElement('div'); root.id = 'mv'; document.body.appendChild(root);
  document.body.style.background = '#f8f0dc';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const E = {
    out: t => 1 - Math.pow(1 - clamp(t, 0, 1), 3),
    io: t => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
    back: t => { t = clamp(t, 0, 1); const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    lin: t => clamp(t, 0, 1),
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  const items = [];
  // 重ねる物を足す。kind: tape / note / stamp / title / sub / small / url。at〜end のコマのあいだ出す
  function add(kind, text, o) { const el = document.createElement('div'); el.className = kind + (o.cls ? ' ' + o.cls : ''); el.innerHTML = text; el.style.opacity = 0; root.appendChild(el); const it = Object.assign({ kind, el, rot: 0, x: 0.5, y: 0.15, inF: 6, outF: 5 }, o); items.push(it); return it; }
  function draw(f) {
    for (const it of items) {
      const el = it.el; if (f < it.at || f >= it.end) { el.style.opacity = 0; continue; }
      const a = (f - it.at) / it.inF, z = (it.end - f) / it.outF; let op = Math.min(1, a * 1.6), sc = 1, rot = it.rot, dy = 0;
      if (it.kind === 'stamp') { sc = a < 1 ? lerp(1.9, 1, E.out(a)) : 1; if (a >= 1 && a < 1.7) sc = 1 + Math.sin((a - 1) / 0.7 * Math.PI) * 0.05; op = Math.min(1, a * 2.5); }   // 上から押す
      else if (it.kind === 'tape' || it.kind === 'url') { sc = lerp(1.12, 1, E.back(a)); rot = it.rot + lerp(4, 0, E.out(a)); }                                             // 貼る
      else { dy = lerp(8, 0, E.out(a)); }
      if (z < 1) { op = Math.min(op, z); dy -= (1 - z) * 10; }
      const centered = it.kind === 'tape' || it.kind === 'note' || it.kind === 'url';
      el.style.opacity = op;
      if (it.kind === 'stamp') el.style.transform = `translate(${(it.x - 0.5) * innerWidth}px, ${it.y * innerHeight + dy}px) rotate(${rot}deg) scale(${sc})`;
      else if (centered) el.style.transform = `translate(-50%, 0) translate(${(it.x - 0.5) * innerWidth}px, ${it.y * innerHeight + dy}px) rotate(${rot}deg) scale(${sc})`;
      else el.style.transform = `translate(0, ${it.y * innerHeight + dy}px) rotate(${rot}deg) scale(${sc})`;
    }
    for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i], a = (f - r.at) / 9; if (a < 0) { r.el.style.opacity = 0; continue; } if (a >= 1) { r.el.remove(); rings.splice(i, 1); continue; } r.el.style.opacity = 1 - a * a; r.el.style.transform = `translate(${r.x}px, ${r.y}px) scale(${0.55 + E.out(a) * 0.75})`; }
  }
  // 指で触れた所の輪
  const rings = [];
  function ring(f, x, y) { const el = document.createElement('div'); el.className = 'ring'; el.style.opacity = 0; root.appendChild(el); rings.push({ el, at: f, x, y }); }
  // 写真の枠: k=0 で画面いっぱい、k=1 で机の上の写真（少し傾けて、白いふちとテープ）
  function photo(k, o) { o = Object.assign({ sc: 0.74, rot: -2.6, dy: 0.02 }, o || {}); const gl = document.getElementById('gl'); const fr = document.getElementById('mvFrame');
    if (k <= 0) { gl.style.transform = ''; fr.style.display = 'none'; shade.style.display = 'none'; return; }
    const sc = lerp(1, o.sc, k), rot = o.rot * k, ty = o.dy * innerHeight * k; const tf = `translate(0, ${ty}px) rotate(${rot}deg) scale(${sc})`;
    gl.style.transform = tf; fr.style.display = ''; fr.style.transform = tf; const bw = 13 * k / sc; fr.style.borderWidth = bw + 'px'; fr.style.inset = (-bw) + 'px'; fr.style.opacity = Math.min(1, k * 3);
    fr.querySelectorAll('.tp').forEach(t => { t.style.opacity = clamp((k - 0.55) * 4, 0, 1); });
    shade.style.display = ''; shade.style.transform = `translate(${4 * k}px, ${ty + 7 * k}px) rotate(${rot}deg) scale(${sc * (1 + 26 * k / innerWidth / sc)}, ${sc * (1 + 26 * k / innerHeight / sc)})`; shade.style.opacity = Math.min(1, k * 2); }
  // 画面の部品（上の数字・右のボタン・下の道具）を外から滑りこませる。k=0 で外、k=1 で定位置
  function ui(k) { const t = document.getElementById('top'), b = document.getElementById('bottom'), s = document.getElementById('side'); if (k >= 1) { t.style.transform = b.style.transform = s.style.transform = ''; return; }
    t.style.transform = `translateY(${-(1 - k) * 130}px)`; b.style.transform = `translateY(${(1 - k) * 280}px)`; s.style.transform = `translateX(${(1 - k) * 80}px)`; }
  // カメラ: マスの座標（x,z）を見る
  function cam(x, z, dist, angDeg, pitch) { const c = H.cam; c.tx = x - (N - 1) / 2; c.tz = z - (N - 1) / 2; c.dist = dist; c.ang = angDeg * Math.PI / 180; if (pitch != null) c.pitch = pitch; H.updateCamera(); }
  // マス（や任意の点）が画面のどこにあるか
  function scr(x, z, y) { const v = new THREE.Vector3(x, y == null ? 0.5 : y, z); H.world.localToWorld(v); v.project(H.camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; }
  function rectOf(sel) { const el = typeof sel === 'string' ? document.querySelector(sel) : sel; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  // 字幕の書体（Yusei Magic。Google Fonts）を読みこむ。読めた書体の数を返す（0 なら字幕が出ないので、撮るのをやめる）
  async function fonts(text) { await new Promise(res => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Yusei+Magic&display=block'; l.onload = res; l.onerror = res; document.head.appendChild(l); });
    try { await document.fonts.load('30px "Yusei Magic"', text + 'ひらく島'); } catch (e) {} return [...document.fonts].filter(f => /Yusei/.test(f.family) && f.status === 'loaded').length; }
  // 街の設計図を作る（tools/screenshots.js の BUILD と同じ考え方。奥に高い建物、手前に低い物）。島は変えず、マスごとの予定を返す
  function cityPlan(world, opt) {
    opt = opt || {}; const T = H.tiles, c = 15; let r = opt.seed || 11; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; }; const pick = a => a[(rnd() * a.length) | 0];
    const plan = new Map(); const at = (x, z) => T[z * N + x];
    const put = (x, z, b, l) => { const t = at(x, z); if (!t || t.t === 'w') return; plan.set(z * N + x, { b, l: l || 1, p: null }); };
    const paint = (x, z, p) => { const t = at(x, z); if (!t || t.t === 'w' || (plan.get(z * N + x) || {}).b) return; plan.set(z * N + x, { b: null, l: 1, p }); };
    const W = {
      island: { main: 'brick', road: 'pave', back: ['apart', 'apart', 'mansion', 'mansion', 'tower', 'office', 'market', 'school'], side: ['house', 'house', 'house', 'apart', 'hut', 'lamp', 'house'], farm: ['farm', 'farm', 'farm', 'bigfarm', 'windmill', 'farm'], front: ['park', 'sakura', 'flower', 'bench', 'house', 'hut', 'lamp'], flow: ['pink', 'yellow', 'white'], ones: [[1, 1, 'fountain'], [-1, -1, 'statue'], [1, -1, 'sakura'], [-1, 1, 'park'], [6, 6, 'shrine'], [5, 6, 'sakura'], [-6, -6, 'ferris'], [2, 5, 'nagaya'], [6, 2, 'sakurapark'], [-2, 6, 'windfarm'], [3, 3, 'bench']] },
      magic: { main: 'rune', road: 'rune', back: ['mtower', 'mtower', 'mmush', 'mmush', 'mcrystal', 'mfairy'], side: ['mmush', 'mmush', 'mmush', 'mfairy', 'lamp', 'mcrystal'], farm: ['farm', 'mmush', 'mcrystal', 'windmill', 'farm'], front: ['mcrystal', 'mfairy', 'mmush', 'flower', 'sakura', 'bench'], flow: ['purple', 'pink', 'moss'], ones: [[-5, -5, 'mcastle'], [1, 1, 'mfairy'], [-1, -1, 'mdragon'], [1, -1, 'mcrystal'], [-1, 1, 'mcrystal'], [5, 5, 'mushvill'], [6, 2, 'crystalg'], [-6, 2, 'mgate']] },
      future: { main: 'neon', road: 'metal', back: ['fhome', 'fhome', 'tower', 'office', 'flab', 'fhome'], side: ['fhome', 'fpod', 'fhome', 'flab', 'ftree', 'lamp'], farm: ['ffarm', 'ffarm', 'ftree', 'flab', 'ffarm'], front: ['ftree', 'fpod', 'park', 'lamp', 'ffarm', 'fpod'], flow: ['blue', 'white'], ones: [[1, 1, 'fountain'], [-1, -1, 'ftree'], [6, 6, 'fport'], [-5, -6, 'fmega'], [5, 2, 'podtower'], [-2, 5, 'fcity']] },
      sky: { main: 'cloudpave', road: 'cloudpave', back: ['kwind', 'kcloud', 'kcloud', 'kwind', 'kcloud', 'krainbow'], side: ['kcloud', 'kcloud', 'kcloud', 'krainbow', 'lamp', 'kfarm'], farm: ['kfarm', 'kfarm', 'kwind', 'kfarm', 'kcloud'], front: ['krainbow', 'kcloud', 'kfarm', 'flower', 'bench', 'fountain'], flow: ['rainbow', 'white', 'yellow'], ones: [[-5, -5, 'kpalace'], [1, 1, 'fountain'], [6, 6, 'kdock'], [-1, -1, 'krainbow'], [5, 2, 'cloudvill'], [-2, 6, 'kfw'], [2, 5, 'kcorridor']] },
      wa: { main: 'shu', road: 'shira', back: ['wmachiya', 'wmachiya', 'wtea', 'wmachiya', 'wmachiya', 'sakura'], side: ['wmachiya', 'wmachiya', 'wtea', 'wtorii', 'wmachiya', 'sakura'], farm: ['wrice', 'wrice', 'wrice', 'wtea', 'wrice', 'wmachiya'], front: ['wtorii', 'sakura', 'wmachiya', 'bench', 'wtea', 'sakura'], flow: ['pink', 'white'], ones: [[-5, -5, 'wcastle'], [1, 1, 'wtorii'], [-1, -1, 'wpagoda'], [1, -1, 'sakura'], [-1, 1, 'sakura'], [6, 6, 'shrine'], [5, 6, 'wsando'], [5, 2, 'monzen'], [-2, 6, 'wterrace'], [-6, 2, 'wpagoda']] },
    }[world];
    const R = opt.R || 7; const lines = [-4, 0, 4].filter(q => Math.abs(q) <= R);
    for (let k = -R; k <= R + 1; k++) for (const q of lines) { paint(c + k, c + q, q === 0 ? W.main : W.road); paint(c + q, c + k, q === 0 ? W.main : W.road); }
    const used = new Set(); W.ones.forEach(([x, z, b]) => { if (Math.max(Math.abs(x), Math.abs(z)) > R) return; put(c + x, c + z, b); used.add(x + ',' + z); });
    for (let z = -R; z <= R + 1; z++) for (let x = -R; x <= R + 1; x++) {
      if (lines.includes(x) || lines.includes(z) || used.has(x + ',' + z)) continue; const t = at(c + x, c + z); if (!t || t.t === 'w') continue;
      const edge = Math.max(Math.abs(x), Math.abs(z)) >= R; if (edge && rnd() < 0.55) continue;   // ふちは森や岩を残す
      const q = rnd();
      if (q < 0.1) { paint(c + x, c + z, pick(W.flow)); continue; }
      if (q < 0.13 && x < 0 && z > 0) { paint(c + x, c + z, 'water'); continue; }
      const list = (x < 0 && z < 0) ? W.back : (x > 0 && z < 0) ? W.side : (x < 0 && z > 0) ? W.farm : W.front;
      put(c + x, c + z, pick(list), rnd() < 0.5 ? 1 : 1 + ((rnd() * 3) | 0));
    }
    return plan;
  }
  // 設計図の1マスを島に入れる（anim: 置いた時の はずみ と ほこり を付ける）
  function setTile(i, v, anim) { const t = H.tiles[i]; if (!t || t.t === 'w') return; const had = t.t; t.own = true; if (v) { t.t = 'g'; t.b = v.b; t.l = v.l || 1; t.p = v.p; t.r = 0; } H.refreshTile(i); if (anim) { if (v && v.b) H.pop(i); else if (had === 'f' || had === 'r') H.puff(i, had === 'f' ? 0x6aa84f : 0xb4bcc6); } }
  // 世界・季節・暮らしの数字をそろえて、街をいちどに建てる
  function city(world, opt) { opt = opt || {}; const S = H.S; const plan = cityPlan(world, opt); for (const t of H.tiles) if (t.t !== 'w') { t.own = true; t.b = null; t.p = null; }
    for (const [i, v] of plan) { const t = H.tiles[i]; t.t = 'g'; t.b = v.b; t.l = v.l; t.p = v.p; }
    world_(world, opt); return plan; }
  function world_(world, opt) { opt = opt || {}; const S = H.S; S.name = 'みなと'; S.world = world; S.worlds = ['island', 'magic', 'wa', 'future', 'sea', 'sky']; S.seasonLock = opt.season == null ? 0 : opt.season;
    S.coins = 48260; S.wood = 1240; S.stone = 860; S.stars = 12; S.streak = 4; S.tut = 9; S.bonusClaimed = true; S.found = ['nagaya', 'sakurapark', 'windfarm', 'plaza'];
    H.calcEco(); const e = H.eco(); S.pop = opt.pop == null ? e.popTarget : opt.pop; S.maxPop = S.pop; const th = [0, 6, 20, 60, 180, 500]; let era = 0; th.forEach((p, i) => { if (S.pop >= p) era = i; }); S.era = opt.era == null ? era : opt.era; H.applyTheme(); H.renderRes(); H.renderItems(); }
  // 遠くまで引けるカメラ（ゲームの決まりは 6〜44 まで。それより外は、ここで直接置く）
  function camFree(x, z, dist, angDeg, pitch) { cam(x, z, dist, angDeg, pitch); const c = H.cam; if (dist > 44 || dist < 6) { const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch); H.camera.position.set(c.tx + Math.sin(c.ang) * dist * cp, dist * sp, c.tz + Math.cos(c.ang) * dist * cp); H.camera.lookAt(c.tx, 0.4, c.tz); }
    if (H.scene.fog) { H.scene.fog.near = Math.max(H.scene.fog.near, dist * 1.1); H.scene.fog.far = Math.max(H.scene.fog.far, dist * 2.6); } }
  window.__mv = { add, draw, ring, photo, ui, cam, camFree, scr, rectOf, fonts, E, lerp, clamp, items, N, cityPlan, setTile, city, world: world_ };
};

// ---------------------------------------------------------------- 場面
// 動画は 1470コマ（49.0秒）。曲の1小節（27コマ）に合わせて切る。at は動画ぜんたいでの始まりのコマ。
// 各場面: len（コマ数）、seed（乱数の種）、text（使う文字。書体を読みこむため）、setup（ページの中で1回）、
//         warm（撮る前に進めておくコマ数）、pre（warm のあとに1回呼ぶ）、warm2（pre のあとに進めるコマ数）、taps（指で触るコマ → 場所）
// setup は window.__shot = { frame(f) } を置く。frame は毎コマ、時計を進める前に呼ばれる。
// 音を足したい所では window.__ev に [コマ, 音の名前, 大きさ] を入れる。gameSfx を付けた場面は、ゲームが自分で鳴らした音も記録して混ぜる。
const SHOTS = {};

// 1. はじまり: 机の上の写真（まだ何もない島）→ 写真の中へ → 家を2つ、畑を2つ建てる（本物の画面を、本物のタッチで動かす）
SHOTS.intro = { at: 0, len: 336, seed: 12345, gameSfx: true, text: 'ひらく島1日め。まだ、なにもない。家をひとつ、畑をひとつ。',
  setup: () => {
    const M = __mv; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = [[66, 'paper', 0.5]]; document.body.classList.add('mv-noui');
    M.add('title', 'ひらく島', { at: -9, end: 90, y: 0.032, inF: 1, outF: 10 });
    M.add('note', '1日め。まだ、なにもない。', { at: 12, end: 86, y: 0.925, rot: -2, inF: 10, outF: 8 });
    M.add('tape', '家をひとつ、畑をひとつ。', { at: 174, end: 331, y: 0.2, rot: -1.5 });
    const st = document.createElement('style'); st.textContent = '#toast{display:none !important}'; document.head.appendChild(st);   // 案内のトーストは字幕と重なるので出さない
    window.__shot = { frame(f) {
      const k = M.E.io((f - 66) / 54);                                   // 66コマめから、写真の中へ入っていく
      window.__mvDay = 0.42 + f * 0.00015;
      M.camFree(15.5, M.lerp(15.5, 15.75, k), M.lerp(34, 11.5, k) + Math.max(0, f - 300) * 0.035, 45 - 14 * (1 - M.E.io(f / 120)), 0.95);
      M.photo(1 - k, { sc: 0.71, dy: 0.047 });
      if (f === 110) document.body.classList.remove('mv-noui');
      M.ui(f < 110 ? 0 : M.E.out((f - 110) / 10));          // 画面の部品は、最初に触る前（131コマめ）に止まっているようにする
      M.draw(f);
    } };
  },
  // 指を離した時（触ってから3コマあと）に建つ。建つ瞬間が小節の頭（174・201・255・282コマめ）に来るよう、3コマ早く触る
  taps: { 131: ['el', '#tabs [data-k=home]'], 144: ['el', '#items [data-k=hut]'], 171: ['tile', 15, 14], 198: ['tile', 14, 15], 225: ['el', '#tabs [data-k=prod]'], 238: ['el', '#items [data-k=farm]'], 252: ['tile', 16, 15], 279: ['tile', 15, 16] } };

// 2. 育つ: 1日を54コマに縮めて、街が外へ広がっていく。日数は はんこ で押す
SHOTS.grow = { at: 336, len: 216, seed: 12345, text: '3日め10日め30日め100日め毎日、すこしずつ。',
  setup: () => {
    const M = __mv, H = __hiraku, N = 32, S = H.S, c = 15.5; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = []; document.body.classList.add('mv-noui', 'mv-nochat');
    [[15, 14, 'hut'], [14, 15, 'hut'], [16, 15, 'farm'], [15, 16, 'farm']].forEach(([x, z, b]) => M.setTile(z * N + x, { b, l: 1, p: null }));   // 前の場面のつづき
    H.flushInstances(); S.era = 5; S.tut = 9; S.seasonLock = 0;
    const plan = M.cityPlan('island', { seed: 11 }); let r = 7; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
    const dist = i => Math.hypot(i % N - c, ((i / N) | 0) - c);
    const late = b => ['tower', 'office', 'ferris'].includes(b) ? 9 : ['apart', 'mansion'].includes(b) ? 5.5 : ['school', 'market', 'statue'].includes(b) ? 3 : 0;   // 大きな建物は、あとの日に建つ
    const order = [...plan.keys()].filter(i => !H.tiles[i].b).map(i => [i, dist(i) + rnd() * 2.4 + late(plan.get(i).b)]).sort((a, b) => a[1] - b[1]).map(a => a[0]);   // まんなかから外へ
    const stage = [10, 36, 96, order.length], pops = [8, 28, 90, 240];
    ['3日め', '10日め', '30日め', '100日め'].forEach((d, i) => { M.add('stamp', d, { at: i * 54, end: i === 3 ? 213 : (i + 1) * 54, x: 0.79, y: 0.125, rot: [-9, 6, -5, 8][i], inF: 3, outF: i === 3 ? 4 : 1 }); window.__ev.push([i * 54 + 2, 'stamp', 0.75]); });
    M.add('tape', '毎日、すこしずつ。', { at: 58, end: 211, y: 0.235, rot: 1.2 });
    let done = 0;
    window.__shot = { frame(f) {
      const seg = Math.min(3, (f / 54) | 0), u = (f % 54) / 54;
      window.__mvDay = (u < 0.84 ? M.lerp(0.3, 0.7, u / 0.84) : M.lerp(0.7, 1.3, (u - 0.84) / 0.16)) % 1;   // 朝から夕方はゆっくり、夜はすばやく
      const tk = Math.floor(f / 4.5);
      if (f === Math.ceil(tk * 4.5)) {                                    // 0.15秒ごと（曲のいちばん細かい刻み）に建てる
        const j = tk % 12, prev = seg ? stage[seg - 1] : 0, want = Math.min(stage[seg], prev + Math.ceil((stage[seg] - prev) * Math.min(1, (j + 1) / 10)));
        const ownR = M.lerp(3.6, 10.5, M.E.io((f + 20) / 200)); let n = 0;
        for (let i = 0; i < N * N; i++) { const t = H.tiles[i]; if (!t.own && t.t !== 'w' && dist(i) < ownR) { t.own = true; H.refreshTile(i); } }
        while (done < want) { const i = order[done++]; const v = plan.get(i); M.setTile(i, v, true); if (v.b) n++; }
        H.flushInstances(); if (n && tk % 2 === 0) window.__ev.push([f, 'place', Math.min(0.6, 0.34 + n * 0.03)]);   // 音は 0.3秒おきに、小さく
      }
      S.pop = pops[seg];
      const e = M.E.io(f / 216);
      M.camFree(15.5, M.lerp(15.75, 15.6, e), M.lerp(12.8, 27, e), 45 + f * 0.2, M.lerp(0.95, 0.82, e));
      M.draw(f);
    } };
  } };

// 3. 住民: 道で2人が立ち話をする（ゲームの中の会話を、そのまま映す）
SHOTS.talk = { at: 552, len: 108, seed: 12345, text: '島の人は、よく立ち話をしている。', warm: 70, pre: true, warm2: 36,
  setup: () => {
    const M = __mv, H = __hiraku, N = 32; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = []; document.body.classList.add('mv-noui');
    M.city('island', { seed: 11, season: 0 }); window.__mvDay = 0.44;
    M.add('tape', '島の人は、よく立ち話をしている。', { at: 5, end: 104, y: 0.13, rot: 1.2 });
    const st = document.createElement('style'); st.textContent = '.cb{font-size:15px !important;max-width:230px !important;padding:7px 12px !important}.cb b{font-size:15px !important}'; document.head.appendChild(st);   // 吹き出しの字を、動画で読める大きさにする
    const cam = f => M.camFree(17.7, 14.8, M.lerp(5.0, 4.6, f / 108), 30 + f * 0.06, 0.6); cam(0);   // 2人を横から。顔が両方見える向き
    window.__shot = {
      pre() { const w = H.walkers, a = w[0], b = w[1]; H.chatEnd(); a.position.set(17.6, 0.5, 15); b.position.set(18.5, 0.5, 15.25); for (const g of [a, b]) { g.userData.i = 15 * N + 18; g.userData.from = g.userData.i; } H.chatStart(a, b); },
      frame(f) { cam(f); M.draw(f); } };
  } };

// 4. 発見: 神社のとなりに さくら を植えると「花見の名所」になる（本物のタッチで植える）。発見のカードは、建物が変わる所を見せるために1小節おくらせて出す
SHOTS.fusion = { at: 660, len: 108, seed: 12345, gameSfx: true, text: '神社のとなりに、さくらを植えたら花見の名所になった。',
  setup: () => {
    const M = __mv, H = __hiraku, N = 32, S = H.S; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = [];
    const put = (x, z, b) => M.setTile(z * N + x, { b, l: 1, p: null }), paint = (x, z, p) => M.setTile(z * N + x, { b: null, l: 1, p });
    for (let x = 10; x <= 21; x++) for (let z = 10; z <= 21; z++) { const i = z * N + x, t = H.tiles[i]; if (t.t !== 'w' && !t.own) { t.own = true; H.refreshTile(i); } }
    for (let x = 11; x <= 20; x++) paint(x, 16, 'road');
    put(15, 15, 'shrine'); put(13, 15, 'hut'); put(12, 15, 'hut'); put(18, 15, 'bench'); put(19, 15, 'flower'); put(13, 13, 'farm'); put(14, 13, 'farm'); put(15, 13, 'farm'); put(18, 13, 'hut'); put(12, 17, 'farm'); put(19, 17, 'hut'); paint(16, 15, null);
    H.flushInstances(); S.era = 1; S.tut = 9; S.pop = 7; S.maxPop = 7; S.coins = 482; S.wood = 164; S.stone = 42; S.stars = 8; S.seasonLock = 0; S.found = []; H.calcEco(); H.renderRes(); H.renderItems();
    document.querySelector('#tabs [data-k=deco]').click(); const it = document.querySelector('#items [data-k=sakura]'); it.click(); it.scrollIntoView({ inline: 'center', block: 'nearest' });
    const st = document.createElement('style'); st.textContent = '#toast{display:none !important}'; document.head.appendChild(st);
    M.add('tape', '神社のとなりに、さくらを植えたら', { at: 3, end: 27, x: 0.44, y: 0.2, rot: -1.5, outF: 2 });
    M.add('tape', '花見の名所になった。', { at: 28, end: 105, x: 0.44, y: 0.2, rot: 1.5, cls: 'y' });
    window.__mvDay = 0.42; const r = H.FUSIONS.find(r => r.id === 'hanamisha'), show = H.showDiscovery; let held = null;
    H.closeOv();
    window.__shot = { frame(f) { M.camFree(15.4, 15.35, 7.6 - f * 0.004, 18, 0.9);
      if (f === 27) { H.closeOv(); }                                    // すぐ出るカードを、いったん閉じる
      if (f === 58) H.showDiscovery(r);
      M.draw(f); } };
  },
  taps: { 24: ['tile', 16, 15] } };

// 5. 地形: 土を盛って山に、木を植えて、掘って川に（ゲームの「盛る」「木を植える」「掘る」をそのまま呼ぶ）
SHOTS.terrain = { at: 768, len: 108, seed: 12345, gameSfx: true, text: '山を盛って、川を掘る。',
  setup: () => {
    const M = __mv, H = __hiraku, N = 32, S = H.S; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = []; document.body.classList.add('mv-noui', 'mv-nochat');
    const put = (x, z, b) => M.setTile(z * N + x, { b, l: 1, p: null });
    const hc = [14, 13], hill = []; for (let lv = 1; lv <= 3; lv++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (3 - Math.abs(dx) - Math.abs(dz) >= lv) hill.push((hc[1] + dz) * N + hc[0] + dx);   // 山: まんなか3段、となり2段、そのまわり1段。下の段から順に盛る
    const river = [[20, 14], [19, 14], [18, 14], [18, 15], [17, 15], [17, 16], [16, 16], [16, 17], [16, 18], [15, 18]].map(([x, z]) => z * N + x);
    const flat = new Set([...hill, ...river]);
    for (let i = 0; i < N * N; i++) { const t = H.tiles[i]; if (t.t === 'w') continue; const was = t.own, ty = t.t; t.own = true; if (flat.has(i)) t.t = 'g'; if (!was || ty !== t.t) H.refreshTile(i); }
    put(12, 17, 'house'); put(13, 18, 'hut'); put(12, 19, 'farm'); put(14, 19, 'farm'); put(19, 17, 'house'); put(20, 16, 'hut'); put(19, 19, 'windmill'); put(18, 18, 'farm'); put(14, 16, 'sakura'); put(13, 16, 'bench');
    H.flushInstances(); S.era = 3; S.tut = 9; S.stone = 999; S.coins = 9999; S.seasonLock = 0; H.calcEco();
    const jobs = []; let tk = 0; for (let i = 0; i < 13; i += 2) { jobs.push([tk, 'raise', hill[i]]); if (i + 1 < 13) jobs.push([tk, 'raise', hill[i + 1]]); tk++; }
    for (let i = 13; i < hill.length; i++) jobs.push([tk++, 'raise', hill[i]]);
    jobs.push([tk, 'plant', hc[1] * N + hc[0]], [tk++, 'plant', hc[1] * N + hc[0] - 1], [tk, 'plant', (hc[1] - 1) * N + hc[0]]); tk++;
    river.forEach(i => jobs.push([tk++, 'dig', i]));
    M.add('tape', '山を盛って、川を掘る。', { at: 4, end: 104, y: 0.2, rot: -1.2 });
    window.__mvDay = 0.46;
    window.__shot = { frame(f) { const t = Math.floor(f / 4.5); if (f === Math.ceil(t * 4.5)) for (const j of jobs) if (j[0] === t) H.act(j[2], j[1], -99, -99);
      M.camFree(16.2, 15.4, 11 - f * 0.006, 26 + f * 0.15, 0.64); M.draw(f); } };
  } };

// 6. 季節: 同じ場所を、春・夏・秋・冬で1小節ずつ
SHOTS.seasons = { at: 876, len: 108, seed: 12345, text: '春夏秋冬', warm: 50,
  setup: () => {
    const M = __mv, H = __hiraku; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = []; document.body.classList.add('mv-noui', 'mv-nochat');
    M.city('island', { seed: 11, season: 0, R: 3 }); window.__mvDay = 0.45;
    ['春', '夏', '秋', '冬'].forEach((s, i) => { M.add('stamp', s, { cls: 'big', at: i * 27, end: (i + 1) * 27, x: 0.2, y: 0.14, rot: [-8, 6, -6, 7][i], inF: 3, outF: 1 }); window.__ev.push([i * 27 + 2, 'stamp', 0.6]); });
    const cam = f => M.camFree(15.5, 15.5, 19.5, 28 + f * 0.25, 0.78); cam(0);
    window.__shot = { frame(f) { if (f && f % 27 === 0) { H.S.seasonLock = f / 27; H.applyTheme(); for (let i = 0; i < 45; i++) __clock.step(1000 / 30); } cam(f); M.draw(f); } };
  } };

// 7. 世界: 4つの世界を2小節ずつ
const worldShot = (at, world, name, day, ang, season) => ({ at, len: 54, seed: 12345, text: name, warm: 60, arg: { world, name, day, ang, season },
  setup: a => {
    const M = __mv; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = []; document.body.classList.add('mv-noui', 'mv-nochat');
    M.city(a.world, { seed: 11, season: a.season }); window.__mvDay = a.day;
    M.add('tape', a.name, { cls: 'y', at: 2, end: 53, y: 0.2, rot: a.ang % 2 ? -1.5 : 1.5, outF: 1 });
    const cam = f => M.camFree(15.5, 15.5, 25 - f * 0.03, a.ang + f * 0.22, 0.8); cam(0);
    window.__shot = { frame(f) { cam(f); M.draw(f); } };
  } });
SHOTS.w_magic = worldShot(984, 'magic', '魔法の国', 0.42, 35, 0);
SHOTS.w_wa = worldShot(1038, 'wa', '和風の城下町', 0.45, 56, 0);
SHOTS.w_future = worldShot(1092, 'future', '未来都市', 0.03, 41, 1);
SHOTS.w_sky = worldShot(1146, 'sky', '空中都市', 0.4, 50, 1);

// 8. おわり: 夏の夜の花火 → 朝になり、机の上の写真にもどる → 題名と遊べる場所
SHOTS.finale = { at: 1200, len: 270, seed: 12345, text: 'ゴールは、ない。きょうも、すこしだけ。ひらく島毎日コツコツ育てる街つづく。', warm: 60,
  setup: () => {
    const M = __mv, H = __hiraku; window.__mvEv = 'calm'; window.__mvNoTip = 1; window.__ev = [[110, 'paper', 0.5]]; document.body.classList.add('mv-noui', 'mv-nochat');
    M.city('island', { seed: 11, season: 1 }); window.__mvDay = 0;
    M.add('tape', 'ゴールは、ない。', { at: 4, end: 52, y: 0.2, rot: -1.5 });
    M.add('tape', 'きょうも、すこしだけ。', { at: 56, end: 110, y: 0.2, rot: 1.2 });
    M.add('note', 'つづく。', { at: 141, end: 9999, x: 0.76, y: 0.592, rot: -5, inF: 8 });
    M.add('title', 'ひらく島', { at: 135, end: 9999, y: 0.628, inF: 8 });
    M.add('sub', '毎日コツコツ育てる街', { at: 162, end: 9999, y: 0.742, inF: 8 });
    M.add('url', 'kiyotake1229.github.io/hiraku-jima', { at: 189, end: 9999, y: 0.808, rot: -1 });
    M.add('small', 'ブラウザで遊べます<br>音楽: PeriTune「Sea Breeze」CC BY 4.0（一部を使用・音量を調整）', { at: 195, end: 9999, y: 0.9, inF: 10 });
    const fw = [[6, 12, 12], [20, 18, 14], [33, 14, 18], [47, 19, 19], [60, 11, 16], [74, 16, 11], [87, 20, 15], [96, 13, 13]];   // 花火: [コマ, x, z]
    const cam = f => M.camFree(15.5, 15.5, M.lerp(24, 31, M.E.io((f - 100) / 60)), 20 + f * 0.11, M.lerp(0.74, 0.92, M.E.io((f - 100) / 60))); cam(0);
    window.__shot = { frame(f) {
      window.__mvDay = f < 104 ? 0 : M.lerp(0, 0.46, M.E.io((f - 104) / 48));
      for (const w of fw) if (w[0] === f) { const n0 = H.particles.length; for (let k = 0; k < 3; k++) H.burst(w[1], 5.2 + (w[0] % 3) * 0.7, w[2]);          // ゲームの花火を3つ重ね、遠くからも見える大きさにする
        for (let i = n0; i < H.particles.length; i++) { const u = H.particles[i].userData; u.v.multiplyScalar(2.3); u.base = 0.3; u.decay = 0.75; } }
      M.photo(M.E.io((f - 108) / 30), { sc: 0.5, dy: -0.17, rot: 2.2 });
      cam(f); M.draw(f);
    } };
  } };

// ---------------------------------------------------------------- 撮る
const launch = () => puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--mute-audio', '--no-first-run', '--force-color-profile=srgb', '--hide-scrollbars'] });
async function openGame(browser, seed) {
  const page = await browser.newPage(); await page.setViewport({ width: VW, height: VH, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const html = patchedHtml(); await page.setRequestInterception(true);
  page.on('request', r => { const u = r.url(); if (u === URL || u.startsWith(URL + 'index.html')) r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html }); else r.continue(); });
  await page.evaluateOnNewDocument(CLOCK, seed || 12345);
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(URL + 'index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hiraku && window.__hiraku.S, { timeout: 30000 });
  const step = (n = 1) => page.evaluate((n, dt) => { for (let i = 0; i < n; i++) __clock.step(dt); }, n, 1000 / FPS);
  await step(15);                                              // 島の形をえらぶ画面が出る
  await page.evaluate(() => document.querySelector('[data-shape=round]').click()); await step(4);
  await page.evaluate(() => document.getElementById('bOk').click()); await step(4);
  await page.evaluate(KIT);
  return { page, errs, step };
}
async function renderShot(name, out, every) {
  const shot = SHOTS[name]; const dir = path.join(out, 'frames', name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const t0 = Date.now(); const browser = await launch();
  try {
    const { page, errs, step } = await openGame(browser, shot.seed);
    const fontOk = await page.evaluate(t => __mv.fonts(t), shot.text || ''); if (!fontOk) throw new Error('字幕の書体（Yusei Magic）を読みこめない。ネットワークを確かめること');
    await page.evaluate(shot.setup, shot.arg || null);
    if (shot.warm) await step(shot.warm);
    if (shot.pre) { await page.evaluate(() => window.__shot.pre()); if (shot.warm2) await step(shot.warm2); }
    const start = await page.evaluate(() => { window.__sfx = []; return __clock.now(); });
    let upAt = -1;
    for (let f = 0; f < shot.len; f++) {
      const tp = shot.taps && shot.taps[f];
      if (tp) { const p = await page.evaluate(tp => tp[0] === 'el' ? __mv.rectOf(tp[1]) : __mv.scr(tp[1], tp[2], 0.55), tp); if (!p) throw new Error(`${name} ${f}コマめ: 触る場所が見つからない ${tp}`); await page.evaluate((f, p) => __mv.ring(f, p.x, p.y), f, p); await page.touchscreen.touchStart(p.x, p.y); upAt = f + 3; }
      if (f === upAt) await page.touchscreen.touchEnd();
      await page.evaluate((f, dt) => { window.__shot.frame(f); __clock.step(dt); }, f, 1000 / FPS);
      if (every > 1 && f % every && f !== shot.len - 1) continue;
      await page.screenshot({ path: path.join(dir, String(f + 1).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 95, optimizeForSpeed: true });
    }
    const log = await page.evaluate(start => ({ sfx: (window.__sfx || []).map(s => [Math.round((s[0] - start) / (1000 / 30)), s[1]]), ev: window.__ev || [] }), start);
    if (every === 1) fs.writeFileSync(path.join(out, 'frames', name + '.json'), JSON.stringify({ name, at: shot.at, len: shot.len, sfx: shot.gameSfx ? log.sfx : [], ev: log.ev }));
    console.log('ok', name, shot.len + 'コマ', ((Date.now() - t0) / 1000).toFixed(0) + '秒', '書体', fontOk, '音', log.sfx.length + '+' + log.ev.length, errs.length ? 'ERR ' + JSON.stringify(errs.slice(0, 4)) : '');
  } finally { await browser.close(); }
}
const ORDER = Object.keys(SHOTS).sort((a, b) => SHOTS[a].at - SHOTS[b].at);
const TOTAL = ORDER.reduce((n, k) => n + SHOTS[k].len, 0);

// 画像を並べた一覧を作る（確認用）
async function sheetOf(files, outFile, cols, cellW, labels) {
  const browser = await launch(); const page = await browser.newPage(); const rows = Math.ceil(files.length / cols), cellH = Math.round(cellW * VH / VW) + 16;
  await page.setViewport({ width: cols * (cellW + 4) + 4, height: rows * (cellH + 4) + 4, deviceScaleFactor: 1 });
  await page.setContent(`<body style="margin:0;background:#333;font:11px sans-serif;color:#fff"><div style="display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:4px;padding:4px">${files.map((f, i) => `<div><img src="data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}" style="width:${cellW}px;display:block"><div style="height:16px;line-height:16px;overflow:hidden">${labels ? labels[i] : path.basename(f)}</div></div>`).join('')}</div>`, { waitUntil: 'load' });
  await page.screenshot({ path: outFile, type: 'jpeg', quality: 82 }); await browser.close();
}
async function sheets(out, names, cols, cellW) {
  for (const n of names) { const dir = path.join(out, 'frames', n); if (!fs.existsSync(dir)) continue; const all = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).sort(); const stepN = Math.max(1, Math.ceil(all.length / 24)); const pick = all.filter((f, i) => i % stepN === 0 || i === all.length - 1);
    await sheetOf(pick.map(f => path.join(dir, f)), path.join(out, `sheet_${n}.jpg`), cols || 8, cellW || 190, pick.map(f => n + ' ' + (+f.slice(0, 5) - 1))); console.log('sheet', n, pick.length); }
}

// ---------------------------------------------------------------- 音を混ぜる
function readWav(file) { const b = fs.readFileSync(file); let p = 12, fmt = null; while (p < b.length - 8) { const id = b.toString('ascii', p, p + 4), sz = b.readUInt32LE(p + 4); if (id === 'fmt ') fmt = { ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12) }; if (id === 'data') { const n = (sz / 2 / fmt.ch) | 0, ch = []; for (let c = 0; c < fmt.ch; c++) ch.push(new Float32Array(n)); for (let i = 0; i < n; i++) for (let c = 0; c < fmt.ch; c++) ch[c][i] = b.readInt16LE(p + 8 + (i * fmt.ch + c) * 2) / 32768; return { sr: fmt.sr, ch }; } p += 8 + sz + (sz & 1); } throw new Error('wav を読めない: ' + file); }
function writeWav(file, L, R, sr) { const n = L.length, b = Buffer.alloc(44 + n * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4); } fs.writeFileSync(file, b); }
function mixAudio(out) {
  const SR = 44100, n = Math.round(TOTAL / FPS * SR), L = new Float32Array(n), R = new Float32Array(n);
  // 曲: m4a を wav にもどして、使う所だけ切り出す。音量はゲーム用に下げてあるので、頭打ちの手前まで上げる
  const bgmWav = path.join(out, 'bgm.wav'); execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@44100', '-c', '2', path.join(ROOT, 'audio/bgm/island.m4a'), bgmWav]);
  const bgm = readWav(bgmWav), o = Math.round(MUSIC_START * SR); let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(bgm.ch[0][o + i]), Math.abs(bgm.ch[1][o + i]));
  const gain = Math.min(4.2, 0.78 / peak), fin = Math.round(0.07 * SR), fout = Math.round(54 / FPS * SR);   // おしまいの2小節（54コマ）で消えていく
  for (let i = 0; i < n; i++) { let g = gain; if (i < fin) g *= i / fin; if (i > n - fout) { const u = (n - i) / fout; g *= u * u * (3 - 2 * u); } L[i] = bgm.ch[0][o + i] * g; R[i] = bgm.ch[1][o + i] * g; }
  // 効果音: 場面ごとの記録（ゲームが鳴らした音と、MV で足した音）を、コマの時刻に置く
  const se = {}; const load = k => se[k] || (se[k] = readWav(path.join(ROOT, 'audio/se', k + '.wav')));
  let seed = 9; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const play = (k, t, vol, rate) => { const w = load(k), src = w.ch[0], stepS = w.sr / SR * (rate || 1), s0 = Math.round(t * SR); for (let i = 0; ; i++) { const p = i * stepS, a = p | 0; if (a + 1 >= src.length || s0 + i >= n) break; const v = (src[a] + (src[a + 1] - src[a]) * (p - a)) * vol; L[s0 + i] += v; R[s0 + i] += v; } };
  const KIND = {   // ゲームの鳴らし方（index.html の sfxRec）に合わせる。大きさは曲に埋もれないよう、ゲームより少し上げてある
    tick: t => play('tick' + (1 + ((rnd() * 3) | 0)), t, 0.5, 1), place: (t, v) => play('place' + (1 + ((rnd() * 3) | 0)), t, 0.5 * v, 0.97 + rnd() * 0.06), land: (t, v) => play('land' + (1 + ((rnd() * 2) | 0)), t, 0.3 * v, 0.97 + rnd() * 0.06),
    coin: t => play('coin2', t, 0.4, 1), chop: t => play('chop1', t, 0.45, 0.94), rock: t => { play('rock1', t, 0.32, 1); play('rock2', t + 0.03, 0.4, 0.9); },
    fanfare: t => { [1, 1.26, 1.5, 2].forEach((m, i) => play('chime1', t + i * 0.11, 0.3 + i * 0.04, m)); play('chime1', t + 0.5, 0.36, 2.52); },
    stamp: (t, v) => play('place2', t, 0.7 * v, 0.72), paper: (t, v) => play('land1', t, 0.6 * v, 0.9),
  };
  let cnt = 0; const last = {};
  for (const name of ORDER) { const f = path.join(out, 'frames', name + '.json'); if (!fs.existsSync(f)) throw new Error('まだ撮っていない場面: ' + name); const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    // 同じ音が続けて重ならないよう、間をあけて置く
    for (const [fr, k, v] of [...j.sfx.map(s => [s[0], s[1], 1]), ...j.ev].sort((a, b) => a[0] - b[0])) { if (!KIND[k] || fr < 0 || fr >= j.len) continue; const g = j.at + fr; if (last[k] != null && g - last[k] < (k === 'land' ? 8 : 4)) continue; last[k] = g; KIND[k](g / FPS, v == null ? 1 : v); cnt++; } }
  // 頭打ちをやわらかく止める
  let over = 0; for (let i = 0; i < n; i++) for (const c of [L, R]) { const a = Math.abs(c[i]); if (a > 0.8) { c[i] = Math.sign(c[i]) * (0.8 + 0.19 * Math.tanh((a - 0.8) / 0.19)); over++; } }
  let sq = 0; for (let i = 0; i < n; i++) sq += L[i] * L[i] + R[i] * R[i];
  const wav = path.join(out, 'audio.wav'), m4a = path.join(out, 'audio.m4a'); writeWav(wav, L, R, SR); execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '192000', '-q', '127', wav, m4a]);
  console.log('audio', (n / SR).toFixed(2) + '秒', '曲の倍率', gain.toFixed(2), '効果音', cnt + '個', '平均', (10 * Math.log10(sq / n / 2)).toFixed(1) + 'dBFS', '頭打ちを丸めた数', over);
}

// ---------------------------------------------------------------- 動画にまとめる
function encode(out) {
  const files = []; for (const name of ORDER) { const dir = path.join(out, 'frames', name), all = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).sort() : []; if (all.length !== SHOTS[name].len) throw new Error(`${name}: コマが ${all.length} 枚（${SHOTS[name].len} 枚のはず）。--every を付けずに撮り直すこと`); all.forEach(f => files.push(path.join(dir, f))); }
  const list = path.join(out, 'frames.txt'); fs.writeFileSync(list, files.join('\n') + '\n');
  const bin = path.join(out, 'mv-encode'); execFileSync('swiftc', ['-O', '-swift-version', '5', '-suppress-warnings', path.join(ROOT, 'tools/mv-encode.swift'), '-o', bin]);
  const dst = path.join(ROOT, 'mv'); fs.mkdirSync(dst, { recursive: true }); const audio = path.join(out, 'audio.m4a');
  console.log(String(execFileSync(bin, [list, audio, path.join(dst, 'hiraku-jima-mv.mp4'), '1080', '1920', String(FPS), '8000000'])).trim());
  console.log(String(execFileSync(bin, [list, audio, path.join(dst, 'hiraku-jima-mv-web.mp4'), '720', '1280', String(FPS), '2400000'])).trim());
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', '1280', files[POSTER], '--out', path.join(dst, 'poster.jpg')]);
  console.log('poster', POSTER + 1, 'コマめ');
}
// できた動画を Chrome で開き、再生できるか・映像と音が入っているかを確かめて、コマを並べた一覧を作る
async function check(out) {
  for (const [name, n, cols, cw] of [['hiraku-jima-mv-web.mp4', 40, 10, 150], ['hiraku-jima-mv.mp4', 8, 8, 190]]) {
    const file = path.join(ROOT, 'mv', name), sheet = path.join(out, 'check_' + name.replace('.mp4', '.jpg')), htmlFile = sheet + '.html';
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--mute-audio', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'] });
    const page = await browser.newPage(), CH = Math.round(cw * 16 / 9) + 14, rows = Math.ceil(n / cols), w = cols * (cw + 4) + 4, h = rows * (CH + 4) + 4; await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    fs.writeFileSync(htmlFile, `<body style="margin:0;background:#333"><video id="v" src="file://${encodeURI(file)}" preload="auto" style="position:fixed;left:-9999px"></video><canvas id="c" width="${w}" height="${h}"></canvas></body>`); await page.goto('file://' + encodeURI(htmlFile));
    const info = await page.evaluate(async (N, C, CW, CH) => { const v = document.getElementById('v'); await new Promise((ok, ng) => { if (v.readyState >= 1) return ok(); v.onloadedmetadata = ok; v.onerror = () => ng(new Error('再生できない')); });
      const ctx = document.getElementById('c').getContext('2d'); ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif';
      for (let i = 0; i < N; i++) { const t = 0.2 + (v.duration - 0.4) * i / (N - 1); v.currentTime = t; await new Promise(ok => { v.onseeked = ok; }); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const x = 4 + (i % C) * (CW + 4), y = 4 + Math.floor(i / C) * (CH + 4); ctx.drawImage(v, x, y, CW, CH - 14); ctx.fillText(t.toFixed(1) + '秒', x + 2, y + CH - 3); }
      v.currentTime = 20; v.muted = false; await v.play(); await new Promise(r => setTimeout(r, 1500)); v.pause();
      return { 秒: +v.duration.toFixed(2), 幅: v.videoWidth, 高さ: v.videoHeight, 音のバイト: v.webkitAudioDecodedByteCount, 映像のバイト: v.webkitVideoDecodedByteCount }; }, n, cols, cw, CH);
    await page.screenshot({ path: sheet, type: 'jpeg', quality: 82 }); await browser.close(); fs.rmSync(htmlFile);
    if (!(info.音のバイト > 0) || !(info.映像のバイト > 0)) throw new Error(name + ': 音か映像が入っていない ' + JSON.stringify(info));
    console.log('check', name, (fs.statSync(file).size / 1048576).toFixed(1) + 'MB', JSON.stringify(info), '→', sheet);
  }
}
const POSTER = 40;   // 表紙にするコマ（机の上の写真と題名）

module.exports = { SHOTS, ORDER, TOTAL, openGame, launch, KIT, FPS, BAR, LEAD, sheetOf };
if (require.main === module) (async () => {
  const [mode, out, ...rest] = process.argv.slice(2);
  if (!mode || !out) { console.log('使い方: node tools/mv.js <frames|audio|encode|check|sheet> <作業フォルダ> [場面名…] [--every N]'); process.exit(1); }
  const ei = rest.indexOf('--every'); const every = ei >= 0 ? +rest[ei + 1] : 1; const names = rest.filter((n, i) => SHOTS[n] && (ei < 0 || i !== ei + 1)); const pick = names.length ? names : ORDER;
  if (mode === 'frames') { for (const n of pick) await renderShot(n, out, every); }
  else if (mode === 'sheet') await sheets(out, pick);
  else if (mode === 'audio') mixAudio(out);
  else if (mode === 'encode') encode(out);
  else if (mode === 'check') await check(out);
  console.log('全体', TOTAL + 'コマ', (TOTAL / FPS).toFixed(1) + '秒');
})().catch(e => { console.error('FAIL', e); process.exit(1); });

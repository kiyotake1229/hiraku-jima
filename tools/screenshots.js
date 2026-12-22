// ひらく島のスクリーンショットを撮る道具（紹介ページ用・App Store 用・見た目の確認用）
//
// 準備:
//   1. プロジェクトのフォルダで  python3 -m http.server 8765 --bind 127.0.0.1
//   2. Dropbox の外の作業用フォルダで  npm i puppeteer-core  （node_modules をこのフォルダに置かない）
// 使い方（プロジェクトのフォルダで）:
//   NODE_PATH=<作業用フォルダ>/node_modules node tools/screenshots.js web   screenshots      紹介ページ用 screenshots/web/*.jpg（645×1398）
//   NODE_PATH=…                              node tools/screenshots.js store screenshots      App Store 用 67_ / 65_ / 55_ の PNG
//   NODE_PATH=…                              node tools/screenshots.js sheet <出力フォルダ>   建物を全部ならべた一覧（模型の確認用）
//   NODE_PATH=…                              node tools/screenshots.js ui    <出力フォルダ>   画面ごとの見た目（確認用）
//   3つめ以降に場面名（1_island など）を書くと、その場面だけ撮る
// 音は出さない設定（--mute-audio）で動かす。Chrome は /Applications にあるものを使う。
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const [mode, out, ...only] = process.argv.slice(2);
if (!mode || !out) { console.log('使い方: node tools/screenshots.js <web|store|sheet|ui> <出力フォルダ> [場面名…]'); process.exit(1); }
const URL = 'http://localhost:8765/';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = ms => new Promise(r => setTimeout(r, ms));
const launch = () => puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--mute-audio', '--no-first-run'] });

// ページの中で街を組み立てる（world: 世界、opt: 種・季節・カメラなど）
const BUILD = (world, opt) => {
  const H = window.__hiraku, S = H.S, N = 32, T = H.tiles, c = 15;
  if (H.perf) H.perf.on = false;   // 速さを見て細かさや影を下げる処理は、撮るときは止める
  let r = opt.seed || 11; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; }; const pick = a => a[(rnd() * a.length) | 0];
  const at = (x, z) => T[z * N + x];
  const put = (x, z, b, l) => { const t = at(x, z); if (!t || t.t === 'w') return; t.own = true; t.t = 'g'; t.b = b; t.l = l || 1; t.p = null; };
  const paint = (x, z, p) => { const t = at(x, z); if (!t || t.t === 'w' || t.b) return; t.own = true; t.t = 'g'; t.p = p; };
  for (const t of T) { if (t.t !== 'w') { t.own = true; t.b = null; t.p = null; } }
  // 奥（back）に高い建物、手前（front）に低いものを置く。ones は場所を決めて置くもの
  const W = {
    island: { main: 'brick', road: 'pave', back: ['apart', 'apart', 'mansion', 'mansion', 'tower', 'office', 'market', 'school'], side: ['house', 'house', 'house', 'apart', 'hut', 'lamp', 'house'], farm: ['farm', 'farm', 'farm', 'bigfarm', 'windmill', 'farm'], front: ['park', 'sakura', 'flower', 'bench', 'house', 'hut', 'lamp'], flow: ['pink', 'yellow', 'white'], ones: [[1, 1, 'fountain'], [-1, -1, 'statue'], [1, -1, 'sakura'], [-1, 1, 'park'], [6, 6, 'shrine'], [5, 6, 'sakura'], [-6, -6, 'ferris'], [2, 5, 'nagaya'], [6, 2, 'sakurapark'], [-2, 6, 'windfarm'], [3, 3, 'bench']] },
    magic: { main: 'rune', road: 'rune', back: ['mtower', 'mtower', 'mmush', 'mmush', 'mcrystal', 'mfairy'], side: ['mmush', 'mmush', 'mmush', 'mfairy', 'lamp', 'mcrystal'], farm: ['farm', 'mmush', 'mcrystal', 'windmill', 'farm'], front: ['mcrystal', 'mfairy', 'mmush', 'flower', 'sakura', 'bench'], flow: ['purple', 'pink', 'moss'], ones: [[-5, -5, 'mcastle'], [1, 1, 'mfairy'], [-1, -1, 'mdragon'], [1, -1, 'mcrystal'], [-1, 1, 'mcrystal'], [5, 5, 'mushvill'], [6, 2, 'crystalg'], [-6, 2, 'mgate']] },
    future: { main: 'neon', road: 'metal', back: ['fhome', 'fhome', 'tower', 'office', 'flab', 'fhome'], side: ['fhome', 'fpod', 'fhome', 'flab', 'ftree', 'lamp'], farm: ['ffarm', 'ffarm', 'ftree', 'flab', 'ffarm'], front: ['ftree', 'fpod', 'park', 'lamp', 'ffarm', 'fpod'], flow: ['blue', 'white'], ones: [[1, 1, 'fountain'], [-1, -1, 'ftree'], [6, 6, 'fport'], [-5, -6, 'fmega'], [5, 2, 'podtower'], [-2, 5, 'fcity']] },
    sky: { main: 'cloudpave', road: 'cloudpave', back: ['kwind', 'kcloud', 'kcloud', 'kwind', 'kcloud', 'krainbow'], side: ['kcloud', 'kcloud', 'kcloud', 'krainbow', 'lamp', 'kfarm'], farm: ['kfarm', 'kfarm', 'kwind', 'kfarm', 'kcloud'], front: ['krainbow', 'kcloud', 'kfarm', 'flower', 'bench', 'fountain'], flow: ['rainbow', 'white', 'yellow'], ones: [[-5, -5, 'kpalace'], [1, 1, 'fountain'], [6, 6, 'kdock'], [-1, -1, 'krainbow'], [5, 2, 'cloudvill'], [-2, 6, 'kfw'], [2, 5, 'kcorridor']] },
  }[world];
  const lines = [-4, 0, 4];
  for (let k = -7; k <= 8; k++) for (const q of lines) { paint(c + k, c + q, q === 0 ? W.main : W.road); paint(c + q, c + k, q === 0 ? W.main : W.road); }
  const used = new Set(); W.ones.forEach(([x, z, b]) => { put(c + x, c + z, b); used.add(x + ',' + z); });
  for (let z = -7; z <= 8; z++) for (let x = -7; x <= 8; x++) {
    if (lines.includes(x) || lines.includes(z) || used.has(x + ',' + z)) continue; const t = at(c + x, c + z); if (!t || t.t === 'w') continue;
    const edge = Math.max(Math.abs(x), Math.abs(z)) >= 7; if (edge && rnd() < 0.55) continue; // ふちは森や岩を残す
    const q = rnd();
    if (q < 0.1) { paint(c + x, c + z, pick(W.flow)); continue; }
    if (q < 0.13 && x < 0 && z > 0) { paint(c + x, c + z, 'water'); continue; }
    const list = (x < 0 && z < 0) ? W.back : (x > 0 && z < 0) ? W.side : (x < 0 && z > 0) ? W.farm : W.front;
    put(c + x, c + z, pick(list), rnd() < 0.5 ? 1 : 1 + ((rnd() * 3) | 0));
  }
  S.name = opt.name || 'みなと'; S.world = world; S.worlds = ['island', 'magic', 'wa', 'future', 'sea', 'sky']; S.seasonLock = opt.season == null ? null : opt.season;
  S.coins = 48260; S.wood = 1240; S.stone = 860; S.stars = 12; S.streak = 4; S.tut = 9; S.bonusClaimed = !!opt.claimed;
  S.found = opt.found || ['nagaya', 'sakurapark', 'windfarm', 'plaza']; S.life = Object.assign(S.life || {}, { days: 23, build: 148, clear: 96, paint: 210, buy: 180, up: 22, photo: 5, talk: 14, chat: 9, fusion: S.found.length });
  H.calcEco(); const e = H.eco(); S.pop = e.popTarget; S.maxPop = S.pop; const th = [0, 6, 20, 60, 150, 400]; let era = 0; th.forEach((p, i) => { if (S.pop >= p) era = i; }); S.era = era;
  H.applyTheme(); H.renderRes(); H.cam.tx = opt.tx == null ? 0.5 : opt.tx; H.cam.tz = opt.tz == null ? 0.5 : opt.tz; H.cam.dist = opt.dist || 17; H.cam.ang = Math.PI / 4; H.updateCamera();
  return { pop: S.pop, era: S.era };
};
const TIDY = () => { document.getElementById('ov').classList.remove('show'); document.getElementById('ovCard')._key = null; const t = document.getElementById('toast'); t.classList.remove('show'); t.style.display = 'none'; const i = document.getElementById('info'); if (i) i.style.display = 'none'; };

// 場面: 名前 → [世界, 時刻のずらし(秒。1日は240秒で、開いた直後が朝), 組み立ての設定, 撮る直前にページでやること]
const SCENES = {
  '1_island': ['island', 0, { season: 0, seed: 11 }, null],
  '2_future': ['future', 135, { seed: 23, dist: 16 }, null],
  '3_sky': ['sky', 0, { season: 1, seed: 5 }, null],
  '4_magic': ['magic', 0, { season: 0, seed: 31, dist: 16 }, null],
  '5_quests': ['island', 0, { season: 0, seed: 11 }, async () => { const H = window.__hiraku, S = H.S; S.streak = 4; S.bonusClaimed = false; S.quests.forEach((q, i) => { q.done = false; q.claimed = false; S.cnt[q.k] = i === 0 ? q.need : i === 1 ? Math.max(1, q.need - 1) : 0; }); S.quests[0].done = true; H.showQuests('today'); document.getElementById('ovCard').style.animation = 'none'; }],
  '6_zukan': ['island', 0, { season: 0, seed: 11, found: ['nagaya', 'danchi', 'wetfarm', 'garden', 'illumi', 'shoutengai', 'hanamisha', 'sakurapark', 'plaza', 'harbor', 'orchard', 'onsen', 'windfarm', 'ranch'] }, async () => { const H = window.__hiraku, S = H.S; S.goals = ['b20', 'kinds10', 'land120', 'pop100', 'paint50', 'lv3', 'fusion3', 'fusion10', 'talk5', 'chat3', 'special1']; H.showQuests('badges'); const c = document.getElementById('ovCard'); c.style.animation = 'none'; c.scrollTop = 150; }],
  '7_talk': ['island', 0, { season: 0, seed: 11, dist: 6.6, tx: 2.85, tz: -0.3 }, async () => { const H = window.__hiraku, N = 32; const w = H.walkers; if (w.length < 2) return; const a = w[0], b = w[1]; H.chatEnd(); a.position.set(17.6, 0.5, 15); b.position.set(18.5, 0.5, 15.25); a.userData.i = 15 * N + 18; a.userData.from = a.userData.i; b.userData.i = 15 * N + 18; b.userData.from = b.userData.i; H.chatStart(a, b); await new Promise(r => setTimeout(r, 600)); }],
};
const SIZES = { 67: [430, 932, 3], 65: [428, 926, 3], 55: [414, 736, 3], web: [430, 932, 1.5] };

// 新しい島を開いて、形をえらび、はじめの案内を閉じるところまで
async function open(browser, w, h, dpr, offSec) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: true, hasTouch: true });
  // 時刻をずらす（描画の時計に足す）。乱数も固定して、毎回同じ島にする
  await page.evaluateOnNewDocument(off => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = cb => raf(t => cb(t + off * 1000)); let s = 12345; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; }; }, offSec || 0);
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(URL + 'index.html?t=' + Date.now(), { waitUntil: 'load' }); await wait(2400);
  await page.click('[data-shape=round]'); await wait(500); await page.click('#bOk'); await wait(300);
  return { page, errs };
}

async function shoot(name, sizeKey) {
  const [world, off, opt, pre] = SCENES[name]; const [w, h, dpr] = SIZES[sizeKey];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const browser = await launch();
    try {
      const { page } = await open(browser, w, h, dpr, off);
      const info = await page.evaluate(BUILD, world, opt); await wait(2600); await page.evaluate(TIDY);
      if (pre) { await page.evaluate(pre); await wait(500); } else await wait(200);
      const file = sizeKey === 'web' ? `${out}/web/${name}.jpg` : `${out}/${sizeKey}_${name}.png`;
      await page.screenshot(sizeKey === 'web' ? { path: file, type: 'jpeg', quality: 84 } : { path: file, optimizeForSpeed: true });
      await browser.close(); console.log('ok', sizeKey, name, JSON.stringify(info)); return;
    } catch (e) { console.log('retry', sizeKey, name, String(e).slice(0, 90)); try { await browser.close(); } catch (_) {} }
  }
  console.log('FAILED', sizeKey, name);
}

// 建物を全部ならべた一覧と、世界ごとの住民の拡大
async function sheet() {
  const browser = await launch(); const page = await browser.newPage(); await page.setViewport({ width: 1200, height: 1560, deviceScaleFactor: 1 });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(URL + 'index.html?t=' + Date.now(), { waitUntil: 'load' }); await wait(2500);
  const n = await page.evaluate(() => { const H = window.__hiraku; const keys = Object.keys(H.B).filter(k => k !== '__big');
    document.body.innerHTML = '<div style="display:grid;grid-template-columns:repeat(11,1fr);gap:4px;padding:8px;background:#f8f0dc;font:11px sans-serif;color:#4a382a;position:fixed;inset:0;z-index:99;overflow:auto">' + keys.map(k => `<div style="text-align:center"><img src="${H.THUMB[k]}" style="width:96px;height:96px;background:#eadfc4;border-radius:8px"><div>${k}<br>${H.B[k].n}</div></div>`).join('') + '</div>'; return keys.length; });
  await wait(400); await page.screenshot({ path: out + '/sheet.png' }); await browser.close(); console.log('sheet', n, JSON.stringify(errs));
}

// 画面ごとの見た目
async function ui() {
  const browser = await launch(); const { page, errs } = await open(browser, 390, 844, 2, 0);
  const shot = async n => { await wait(450); await page.screenshot({ path: `${out}/${n}.png` }); };
  const close = () => page.evaluate(() => { document.getElementById('ov').classList.remove('show'); document.getElementById('ovCard')._key = null; });
  await shot('u01_start');
  await page.evaluate(BUILD, 'island', { seed: 11, dist: 15 }); await wait(1800); await page.evaluate(TIDY); await page.evaluate(() => { document.getElementById('toast').style.display = ''; }); await shot('u02_town');
  for (const k of ['home', 'prod', 'deco', 'paint']) { await page.click(`#tabs [data-k=${k}]`); await shot('u03_tab_' + k); }
  await page.click('#tabs [data-k=land]'); await wait(200);
  for (const t of ['today', 'goals', 'badges', 'stats']) { await page.evaluate(t => window.__hiraku.showQuests(t), t); await shot('u04_quests_' + t); await close(); }
  for (const [id, n] of [['bWorld', 'u05_world'], ['bIsle', 'u06_isle'], ['bPhoto', 'u07_photo'], ['bSet', 'u08_settings']]) { await page.click('#' + id); await wait(500); await shot(n); await close(); await wait(150); }
  await page.evaluate(() => window.__hiraku.showEditor()); await shot('u09_editor'); await close();
  await page.evaluate(() => { const H = window.__hiraku; const w = H.walkers; if (w.length >= 2) { const a = w[0], b = w[1]; b.position.copy(a.position); b.position.x += 0.9; H.cam.tx = a.position.x - 15.5; H.cam.tz = a.position.z - 15.5; H.cam.dist = 7; H.updateCamera(); H.chatEnd(); H.chatStart(a, b); } }); await shot('u10_chat');
  await page.evaluate(() => { const l = document.getElementById('loading'); l.classList.remove('hide'); l.style.transition = 'none'; }); await shot('u11_loading');
  await browser.close(); console.log('ui', JSON.stringify(errs));
}

(async () => {
  fs.mkdirSync(out + (mode === 'web' ? '/web' : ''), { recursive: true });
  if (mode === 'sheet') return sheet();
  if (mode === 'ui') return ui();
  const picked = only.filter(n => SCENES[n]); const names = picked.length ? picked : Object.keys(SCENES);
  for (const n of names) for (const s of (mode === 'web' ? ['web'] : [67, 65, 55])) { if (s !== 'web' && +n[0] > 5) continue; await shoot(n, s); }
})().catch(e => { console.error('FAIL', e); process.exit(1); });

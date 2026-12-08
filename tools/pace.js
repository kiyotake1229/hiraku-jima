// ひらく島を自動で遊ばせて、進み方（時代ごとの到達時間・待ち時間の内訳）を測る道具（docs #0023）
//
// 遊びの数字（値段・収入・幸福度など）を変えたら、これで前後をくらべる。
// 描画は止め、ゲームの時計だけを早回しする（ゲームの1時間が、1分ほどで終わる）。
//
// 準備:
//   1. プロジェクトのフォルダで  python3 -m http.server 8765 --bind 127.0.0.1
//   2. Dropbox の外の作業用フォルダで  npm i puppeteer-core  （node_modules をこのフォルダに置かない）
// 使い方（プロジェクトのフォルダで）:
//   NODE_PATH=<作業用フォルダ>/node_modules node tools/pace.js <受け取り> <上限の分> <claim|noclaim> <飾りの目安>
//     受け取り   : 0 = コインのしるしを受け取らない / 1 = 出たら受け取る
//     上限の分   : ゲームの中の時間。大都市になって10分たつか、この分数で止まる（例 300）
//     claim      : 目標・おねがい・ログインボーナスを受け取る（noclaim で受け取らない）
//     飾りの目安 : 幸福度がこの値を下回ったら飾りを置く（40 / 70 / 90）
//   例: NODE_PATH=… node tools/pace.js 1 300 claim 70
// 出力: 時代ごとの到達時間（分）、木材・石・コインを待った秒数、5分ごとの島のようす（JSON）
// 遊び方は「迷わず、いちばん効く建物を建てつづける」。人が遊ぶともっと遅い。前後をくらべるための物差しとして使う。
// 音は出さない設定（--mute-audio）で動かす。Chrome は /Applications にあるものを使う。
const puppeteer = require('puppeteer-core');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TAPS = +(process.argv[2] || 0), LIMIT_MIN = +(process.argv[3] || 240), CLAIM = process.argv[4] !== 'noclaim', DECO = +(process.argv[5] || 40);
const wait = ms => new Promise(r => setTimeout(r, ms));

function pageBot() {
  const H = window.__hiraku, N = 32, B = H.B;
  const st = window.__bot = { t: 0, log: [], waits: { coins: 0, wood: 0, stone: 0, land: 0, none: 0 }, eraAt: [0], taps: 0, tapCoins: 0, actions: 0 };
  let now = performance.now();
  const n4 = i => { const x = i % N, z = (i / N) | 0, o = []; if (x > 0) o.push(i - 1); if (x < N - 1) o.push(i + 1); if (z > 0) o.push(i - N); if (z < N - 1) o.push(i + N); return o; };
  const n8 = i => { const x = i % N, z = (i / N) | 0, o = []; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dz) continue; const nx = x + dx, nz = z + dz; if (nx >= 0 && nz >= 0 && nx < N && nz < N) o.push(nz * N + nx); } return o; };
  const T = H.tiles;
  const water = t => t.t === 'w' || t.p === 'water';
  const income = () => { const S = H.S, e = H.eco(); return S.pop * 0.15 * (0.5 + e.happy / 100) + e.coins; };
  const landCost = () => H.landCost();
  const can = c => { const S = H.S; return S.coins >= (c.c || 0) && S.wood >= (c.w || 0) && S.stone >= (c.s || 0); };
  const cnt = f => T.reduce((n, t) => n + (t.own && t.b && t.b !== '__big' && t.b !== 'bridge' && f(t) ? 1 : 0), 0);
  const allowed = cat => Object.keys(B).filter(k => { const b = B[k]; return b.cat === cat && b.era <= H.S.era && !b.world && b.season == null && !b.big && !b.cost.st && !b.custom; });
  const isRoadCol = i => (i % N) % 3 === 0;
  const slots = () => { const o = []; for (let i = 0; i < N * N; i++) { const t = T[i]; if (t.own && !t.b && (t.t === 'g' || t.t === 's') && !water(t) && !isRoadCol(i)) o.push(i); } return o; };
  const nearB = (i, k) => n8(i).some(j => T[j].b === k);
  const A = (i, k) => { const r = H.act(i, k, 100, 100); if (r) st.actions++; return r; };

  function claim() {
    for (const tab of ['goals', 'today']) { H.showQuests(tab); for (let n = 0; n < 40; n++) { const b = document.querySelector('#ovCard [data-claim]'); if (!b) break; b.click(); } }
    const ok = document.getElementById('bOk'); if (ok) ok.click();
  }
  function getWood() { // 伐採（木こり小屋の隣は残す）。無ければ森の土地を買う
    for (let i = 0; i < N * N; i++) { const t = T[i]; if (t.own && t.t === 'f' && !water(t) && !nearB(i, 'lumber')) return A(i, 'clear'); }
    return buy('f');
  }
  function getStone() {
    for (let i = 0; i < N * N; i++) { const t = T[i]; if (t.own && t.t === 'r' && !nearB(i, 'quarry')) return A(i, 'mine'); }
    return buy('r');
  }
  function buy(pref) { // 隣の土地を買う。pref の地形を優先
    const c = landCost(); if (H.S.coins < c) return false; let best = -1, bs = -1;
    for (let i = 0; i < N * N; i++) { const t = T[i]; if (t.own || t.t === 'w') continue; if (!n4(i).some(j => T[j].own)) continue; const s = (t.t === pref ? 10 : 0) + (t.t === 'g' ? 2 : 0) + Math.random(); if (s > bs) { bs = s; best = i; } }
    return best >= 0 ? A(best, 'buy') : false;
  }
  function freeSlot() { const s = slots(); if (s.length) return s[0]; return -1; }
  function makeSlot() { // 建てる場所を作る: 森を切る → 岩をくだく → 土地を買う
    for (let i = 0; i < N * N; i++) { const t = T[i]; if (t.own && !isRoadCol(i) && t.t === 'f' && !water(t) && !nearB(i, 'lumber')) return A(i, 'clear'); }
    for (let i = 0; i < N * N; i++) { const t = T[i]; if (t.own && !isRoadCol(i) && t.t === 'r' && !nearB(i, 'quarry')) return A(i, 'mine'); }
    if (!buy('g')) { st.waits.land++; return false; } return true;
  }
  function pickBest(cat, key) { // 90秒以内に買えるうちで、いちばん効果の大きいもの
    const S = H.S, budget = S.coins + income() * 90; const ks = allowed(cat).filter(k => B[k][key] > 0).sort((a, b) => B[b][key] - B[a][key]);
    return ks.find(k => (B[k].cost.c || 0) <= budget) || ks[ks.length - 1];
  }
  function tryBuild(k) { // 建てる。足りないものがあれば集める。戻り値: 'ok' | 'wait'
    const S = H.S, c = B[k].cost;
    if ((c.w || 0) > S.wood) { st.waits.wood++; const mk = T.findIndex(t => t.own && ['market', 'shoutengai', 'nightmkt', 'bigport'].includes(t.b)); if (mk >= 0 && S.stone >= 30 + (c.s || 0)) { if (H.act(mk, 'trade2', 100, 100)) st.trades = (st.trades || 0) + 1; } else getWood(); return 'wait'; }
    if ((c.s || 0) > S.stone) { st.waits.stone++; const mk = T.findIndex(t => t.own && ['market', 'shoutengai', 'nightmkt', 'bigport'].includes(t.b)); if (mk >= 0 && S.wood >= 30 + (c.w || 0)) { if (H.act(mk, 'trade', 100, 100)) st.trades = (st.trades || 0) + 1; } else getStone(); return 'wait'; }
    if ((c.c || 0) > S.coins) { st.waits.coins++; return 'wait'; }
    let i = freeSlot(); if (i < 0) { makeSlot(); return 'wait'; }
    return A(i, k) ? 'ok' : 'wait';
  }
  function second() {
    const S = H.S, e = H.eco();
    // 道（無料）: 3列ごとに道をひく
    let roads = 0; for (let i = 0; i < N * N && roads < 2; i++) { const t = T[i]; if (t.own && !t.b && isRoadCol(i) && t.t !== 'w' && !t.p) { if (A(i, 'p:road')) roads++; } }
    // タップ
    if (TAPS_) { let n = 0; for (let i = 0; i < N * N && n < 2; i++) { const t = T[i]; if (t.own && t.b && H.tipOf(i) > 0) { const c0 = S.coins; H.collectTips(i, 100, 100); st.taps++; st.tapCoins += S.coins - c0; n++; } } }
    // 木こり小屋・石切り場（資源の自動化）
    const wantLum = Math.min(4, 1 + S.era), wantQ = S.era >= 1 ? Math.min(4, S.era + 1) : 0;
    if (cnt(t => t.b === 'lumber') < wantLum && can(B.lumber.cost)) { const s = slots().map(i => [i, n8(i).filter(j => T[j].t === 'f' && !water(T[j])).length]).sort((a, b) => b[1] - a[1])[0]; if (s && s[1] >= 3 && A(s[0], 'lumber')) return; }
    if (cnt(t => t.b === 'quarry') < wantQ && can(B.quarry.cost)) { const s = slots().map(i => [i, n8(i).filter(j => T[j].t === 'r').length]).sort((a, b) => b[1] - a[1])[0]; if (s && s[1] >= 2 && A(s[0], 'quarry')) return; }
    // 幸福度が低いときは飾り
    if (e.hm < 1 || e.happy < DECO_) { tryBuild(pickBest('deco', 'happy')); return; }
    // 人口の頭打ちを解く: 住まいか食料
    const target = e.housing <= e.food ? pickBest('home', 'pop') : pickBest('prod', 'food');
    st.lastT = target; const r = tryBuild(target);
    if (r === 'ok') return;
    // 待っているあいだに、すぐ買える「かせぐ建物」を足す（住まい2軒につき1つまで）
    const homes = cnt(t => B[t.b].pop), earners = cnt(t => B[t.b].coins && !B[t.b].pop);
    if (earners < homes / 2) { const ks = allowed('prod').filter(k => B[k].coins > 0 && can(B[k].cost) && (B[k].cost.c || 0) / B[k].coins < 200 && (k !== 'port') && !(B[k].happy < 0 && e.happy < 62)).sort((a, b) => B[b].coins - B[a].coins); if (ks.length) { const i = freeSlot(); if (i >= 0) A(i, ks[0]); } }
  }
  let TAPS_ = 0, CLAIM_ = true, DECO_ = 40;
  window.__run = (secs, taps, claimOn, deco) => {
    TAPS_ = taps; CLAIM_ = claimOn; DECO_ = deco;
    for (let s = 0; s < secs; s++) {
      for (let f = 0; f < 10; f++) { now += 100; window.__ft += 100; const cb = window.__cb; window.__cb = null; if (cb) cb(now); }
      st.t++;
      try { second(); } catch (err) { st.err = String(err && err.stack || err); return st; }
      if (CLAIM_ && st.t % 30 === 0) claim();
      const S = H.S; while (st.eraAt.length <= S.era) st.eraAt.push(st.t);
      if (st.t % 300 === 0 || st.eraAt.length !== st._e) { st._e = st.eraAt.length; const e = H.eco();
        st.log.push({ min: +(st.t / 60).toFixed(1), era: S.era, pop: S.pop, tgt: e.popTarget, house: e.housing, food: e.food, happy: Math.round(e.happy), coins: Math.round(S.coins), inc: +income().toFixed(1), wood: Math.round(S.wood), stone: Math.round(S.stone), land: T.filter(t => t.own).length, landCost: landCost(), b: cnt(() => true), stars: S.stars, goals: S.goals.length, found: S.found.length, woodPerSec: +e.wood.toFixed(2), stonePerSec: +e.stone.toFixed(2), deco: cnt(t => B[t.b].cat === 'deco'), ev: H.dayEvent().k }); }
    }
    return st;
  };
}

(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--mute-audio', '--no-first-run'] });
  const page = await b.newPage(); await page.setViewport({ width: 420, height: 860 });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.evaluateOnNewDocument(() => {
    window.requestAnimationFrame = cb => { window.__cb = cb; return 0; };
    const D0 = Date.now(); window.__ft = 0; Date.now = () => D0 + window.__ft; // おすそわけの時計も早回しする
    for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) { if (!C) continue; for (const m of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear']) C.prototype[m] = function () {}; }
  });
  await page.goto('http://localhost:8765/index.html', { waitUntil: 'load' }); await wait(1500);
  await page.evaluate(pageBot);
  const t0 = Date.now(); let st;
  for (let m = 0; m < LIMIT_MIN; m += 5) {
    st = await page.evaluate((taps, claimOn, deco) => window.__run(300, taps, claimOn, deco), TAPS, CLAIM, DECO);
    if (st.err) { console.log('ERR', st.err); break; }
    if (st.eraAt.length >= 6 && st.t > st.eraAt[5] + 600) break;
  }
  console.log(`collect=${TAPS} claim=${CLAIM} deco<${DECO} trades=${st.trades || 0} real=${((Date.now() - t0) / 1000).toFixed(0)}s game=${(st.t / 60).toFixed(0)}min`);
  console.log('eraAt(min):', st.eraAt.map(s => (s / 60).toFixed(1)).join(' / '));
  console.log('waits(s):', JSON.stringify(st.waits), 'actions', st.actions, 'taps', st.taps, 'tapCoins', Math.round(st.tapCoins));
  for (const l of st.log) console.log(JSON.stringify(l));
  if (errs.length) console.log('pageerrors:', errs.slice(0, 5));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });

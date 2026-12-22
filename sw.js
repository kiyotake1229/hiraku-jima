// ひらく島 Service Worker: 本体と three.js をキャッシュしてオフラインで動かす
const CACHE = 'hiraku-v6';
const ASSETS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png',
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(ASSETS.map(a => c.add(a)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // 消すのは、このアプリの古い控え（hiraku-〜）だけ。同じ公開先（kiyotake1229.github.io）にあるほかのアプリの控えには触らない
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('hiraku-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // 曲（audio/bgm/）は手を出さない。プレーヤーは曲を少しずつ取りにくるので、丸ごとのキャッシュを返すと Safari で鳴らないことがある。
  // 圏外のときは読めず、アプリは WebAudio で作る BGM にもどる（効果音の wav は下の処理でキャッシュされる）
  // 紹介動画（mv/）も同じ理由で手を出さない
  const pathname = new URL(e.request.url).pathname;
  if (pathname.includes('/audio/bgm/') || pathname.includes('/mv/')) return;
  const isPage = e.request.mode === 'navigate' || e.request.url.endsWith('index.html');
  if (isPage) {
    // 本体はネット優先（更新を拾う）。つながらなければキャッシュ
    e.respondWith(fetch(e.request).then(res => { const cl = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cl)); return res; }).catch(() => caches.match(e.request, {ignoreSearch:true}).then(r => r || caches.match('./index.html'))));
    return;
  }
  e.respondWith(caches.match(e.request, {ignoreSearch:true}).then(r => r || fetch(e.request).then(res => {
    if (res && res.ok) { const cl = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cl)); }
    return res;
  })));
});

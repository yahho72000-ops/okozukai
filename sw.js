// オフラインでも動くように、アプリ本体を iPhone に保存しておく仕組み
// ネットにつながるときは毎回最新を取りに行き（更新がすぐ届く）、
// つながらない・遅いときだけ保存しておいた中身を使う。
// ファイルを増やしたら FILES に足して VERSION を上げる。

const VERSION = 'finvault-0.6.0';
const WAIT_MS = 4000; // これより遅ければ保存分で先に開く

const FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/app.css',
  './icons/finvault-180.png',
  './icons/finvault-192.png',
  './icons/finvault-512.png',
  './js/main.js',
  './js/version.js',
  './js/util.js',
  './js/db.js',
  './js/store.js',
  './js/model.js',
  './js/receipt.js',
  './js/paypay.js',
  './js/cardhist.js',
  './js/categorize.js',
  './js/charts.js',
  './js/ui.js',
  './js/screens/common.js',
  './js/screens/home.js',
  './js/screens/add.js',
  './js/screens/receipt.js',
  './js/screens/import.js',
  './js/screens/history.js',
  './js/screens/settings.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(networkFirst(e, req));
});

async function networkFirst(e, req) {
  const cache = await caches.open(VERSION);
  let saving = null;
  // ページ本体は URL から作り直す（Safari で navigate のまま設定を変えると失敗することがあるため）
  const fresh = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' });
  const net = fetch(fresh).then((res) => {
    if (res.ok) saving = cache.put(req, res.clone());
    return res;
  });
  e.waitUntil(net.then(() => saving, () => null));
  const late = new Promise((r) => setTimeout(r, WAIT_MS, null));
  try {
    const res = await Promise.race([net, late]);
    if (res) return res;
  } catch { /* オフライン */ }
  const hit = await cache.match(req, { ignoreSearch: true });
  return hit || net;
}

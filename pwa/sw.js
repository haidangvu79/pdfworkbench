// Service worker: cho app chạy offline sau lần mở đầu tiên.
// App là 1 file index.html (mọi JS/CSS nằm trong đó) nên chỉ cần lưu vài file.
// - Mở app: lấy bản mới từ mạng nếu có (để luôn cập nhật), mất mạng thì dùng bản đã lưu.
// - Android: nhận file PDF/ảnh "Chia sẻ" từ app khác (share_target) rồi chuyển cho trang.
const CACHE = 'pdf-workbench-__VERSION__';
const OCR_CACHE = 'pdf-workbench-ocr-v5'; // bộ OCR ít khi đổi: giữ qua các lần cập nhật app
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('pdf-workbench-') && k !== CACHE && k !== OCR_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

let sharedMem = null; // dự phòng nếu IndexedDB bị chặn
const SHARE_DB = 'pdf-workbench-share';
function shareDb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(SHARE_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('q');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function putShared(files) {
  try {
    const d = await shareDb();
    await new Promise((ok, no) => {
      const tx = d.transaction('q', 'readwrite');
      tx.objectStore('q').put(files, 'pending');
      tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error);
    });
    d.close();
  } catch { sharedMem = files; }
}
async function takeShared() {
  let out = sharedMem; sharedMem = null;
  try {
    const d = await shareDb();
    out = await new Promise((ok, no) => {
      const tx = d.transaction('q', 'readwrite'), st = tx.objectStore('q'), g = st.get('pending');
      g.onsuccess = () => { if (g.result) st.delete('pending'); };
      tx.oncomplete = () => ok(g.result || out || []);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
    d.close();
  } catch { /* dùng dự phòng trong bộ nhớ */ }
  return out || [];
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      const form = await req.formData();
      await putShared(form.getAll('files'));
      return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
    })());
    return;
  }
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate') { // trang chính: mạng trước, cache sau
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); }
      return res;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  // tài nguyên khác (icon, bộ OCR, dữ liệu ngôn ngữ…): dùng bản đã lưu, chưa có thì tải rồi lưu lại
  const bucket = url.pathname.includes('/ocr/') ? OCR_CACHE : CACHE;
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(bucket).then(c => c.put(req, copy)); }
    return res;
  })));
});

self.addEventListener('message', e => {
  if (e.data === 'get-shared') e.waitUntil(takeShared().then(files => e.source.postMessage({ type: 'shared', files })));
});

// Chỉ có trong bản PWA (npm run build:pwa): đăng ký service worker để chạy offline,
// nút "Cài app", gợi ý cài trên iPhone, nhận file được chia sẻ từ app khác (Android).
import { t, onLangChange } from './i18n.js';
import { getSetting, setSetting } from './store.js';

export function setupPwa({ onSharedFiles, toast }) {
  if (!__PWA__ || !/^https?:$/.test(location.protocol) || !('serviceWorker' in navigator)) return;

  navigator.serviceWorker.register('./sw.js').then(() => {
    if (new URLSearchParams(location.search).has('shared')) {
      navigator.serviceWorker.ready.then(reg => reg.active?.postMessage('get-shared'));
    }
  }).catch(e => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'shared' && e.data.files.length) onSharedFiles(e.data.files);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* ignore */ }
  });

  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return;

  // Android / máy tính Chrome, Edge: trình duyệt cho phép tự hiện nút cài
  const btn = document.getElementById('bInstall');
  let deferred = null;
  const label = () => { btn.textContent = '⤓ ' + t('install.btn'); };
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; label(); btn.hidden = false; });
  btn.onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; btn.hidden = true; };
  window.addEventListener('appinstalled', () => { btn.hidden = true; });
  onLangChange(label);

  // iPhone / iPad Safari: không có nút cài tự động -> nhắc 1 lần cách "Thêm vào MH chính"
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !getSetting('pwa.iosHintShown', false)) {
    setTimeout(() => { toast(t('install.ios'), 9000); setSetting('pwa.iosHintShown', true); }, 1500);
  }
}

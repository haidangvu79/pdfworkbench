// Màn hình "Giới thiệu" (phiên bản, quyền riêng tư, giấy phép) và "Báo lỗi / góp ý"
// (tạo sẵn thông tin kỹ thuật để gửi cho người làm app — KHÔNG kèm nội dung hay tên file).
import { store } from '../core/store.js';
import { t, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { openSheet } from './sheet.js';
import { toast } from './feedback.js';
import { viewerOpen } from './viewer.js';
import { REPORT_EMAIL } from '../config.js';

// ---------- ghi lại vài lỗi gần nhất (để đính kèm khi báo lỗi) ----------
const errors = [];
const keep = msg => { errors.push(`${new Date().toLocaleTimeString()} ${String(msg).slice(0, 300)}`); if (errors.length > 8) errors.shift(); };
addEventListener('error', e => keep(e.message + (e.filename ? ` @${e.filename.split('/').pop()}:${e.lineno}` : '')));
addEventListener('unhandledrejection', e => keep('promise: ' + (e.reason?.message || e.reason)));
const origErr = console.error.bind(console);
console.error = (...a) => { keep(a.map(x => x?.message || (typeof x === 'string' ? x : '')).join(' ')); origErr(...a); };

const version = () => `PDF Workbench ${__VERSION__}${__PWA__ ? ' (web)' : __INLINE_OCR__ ? ' (HTML + OCR)' : ' (HTML)'}`;

export function openAbout() {
  const sh = openSheet({ title: t('ab.title'), html: `
    <div class="about">
      <p class="ab-ver"><b>${esc(version())}</b></p>
      <p>${esc(t('ab.what'))}</p>
      <ul class="ab-list">
        <li>🔒 ${esc(t('ab.private'))}</li>
        <li>📴 ${esc(t('ab.offline'))}</li>
        <li>🆓 ${esc(t('ab.free'))}</li>
        <li>⚠️ ${esc(t('ab.beta'))}</li>
      </ul>
      <details class="ab-lic"><summary>${esc(t('ab.lic'))}</summary><pre class="ab-pre">…</pre></details>
      <div class="ab-row"><button class="btn" data-report>${esc(t('rp.title'))}</button></div>
    </div>` });
  sh.$('details').addEventListener('toggle', async () => {
    const pre = sh.$('.ab-pre'); if (pre.dataset.done) return;
    pre.dataset.done = '1'; pre.textContent = (await import('../licenses.txt?raw')).default;
  }, { once: true });
  sh.$('[data-report]').onclick = () => { sh.close(); openReport(); };
}

/** thông tin kỹ thuật cho báo lỗi: không có tên file, không có nội dung */
export function diagnostics() {
  const srcs = [...new Set(store.pages.map(p => p.src))].map(id => store.sources.get(id)).filter(Boolean);
  const flags = s => ['form', 'signed', 'encrypted'].filter(k => s[k]).join('+');
  const lines = [
    version(),
    `Browser: ${navigator.userAgent}`,
    `Screen: ${innerWidth}×${innerHeight} @${devicePixelRatio}x, touch: ${matchMedia('(pointer: coarse)').matches ? 'yes' : 'no'}, lang: ${getLang()} / ${navigator.language}`,
    `View: ${viewerOpen() ? 'viewer' : 'desk'}, pages: ${store.pages.length}, edited pages: ${store.pages.filter(p => p.ov?.length || p.rot || p.crop || p.fit).length}`,
    ...srcs.map((s, i) => `File ${i + 1}: ${s.kind}, ${s.count} p, ${s.bytes ? (s.bytes.length / 1e6).toFixed(1) + ' MB' : '-'}${flags(s) ? ', ' + flags(s) : ''}`),
    errors.length ? 'Recent errors:\n  ' + errors.join('\n  ') : 'Recent errors: none',
  ];
  return lines.join('\n');
}

export function openReport() {
  const sh = openSheet({ title: t('rp.title'), html: `
    <div class="report">
      <p class="hint">${esc(t('rp.intro'))}</p>
      <label class="f">${esc(t('rp.what'))}<textarea rows="5" data-what placeholder="${esc(t('rp.whatPh'))}"></textarea></label>
      <details><summary>${esc(t('rp.tech'))}</summary><pre class="ab-pre" data-tech></pre></details>
      <p class="hint">${esc(t('rp.privacy'))}</p>
      <div class="ab-row"><button class="btn primary" data-copy>${esc(t('rp.copy'))}</button><button class="btn" data-mail>${esc(t('rp.mail'))}</button></div>
    </div>` });
  const tech = diagnostics();
  sh.$('[data-tech]').textContent = tech;
  const text = () => `${sh.$('[data-what]').value.trim() || '-'}\n\n---\n${tech}`;
  sh.$('[data-copy]').onclick = async () => {
    try { await navigator.clipboard.writeText(text()); toast(t('rp.copied')); }
    catch { const ta = sh.$('[data-what]'); ta.value = text(); ta.select(); document.execCommand('copy'); toast(t('rp.copied')); }
  };
  sh.$('[data-mail]').onclick = () => {
    location.href = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent('PDF Workbench ' + __VERSION__)}&body=${encodeURIComponent(text())}`;
  };
  setTimeout(() => sh.$('[data-what]').focus(), 0);
}

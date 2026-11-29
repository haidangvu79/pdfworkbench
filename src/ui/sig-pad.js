// Bảng vẽ chữ ký bằng chuột / bút / ngón tay. Nét mảnh khi vẽ nhanh, dày khi chậm — giống bút thật.
import { openSheet } from './sheet.js';
import { addSignatureFromCanvas } from '../core/signature.js';
import { toast } from './feedback.js';
import { t } from '../core/i18n.js';

/** @param onDone  gọi sau khi đã tạo xong chữ ký (vd: để tự đặt lên trang) */
export function openSigPad(onDone) {
  const sh = openSheet({ title: t('pad.title'), html: `
    <canvas class="pad" width="1400" height="520"></canvas>
    <div class="sheet-foot"><span class="hint">${t('pad.hint')}</span><span class="grow"></span>
      <button data-clear>${t('pad.clear')}</button><button data-close>${t('pad.cancel')}</button><button class="primary" data-ok>${t('pad.ok')}</button></div>` });
  const c = sh.$('canvas.pad'), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#111';
  let last = null, width = 5, drawn = false;
  const pos = e => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height, t: e.timeStamp }; };
  c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); last = pos(e); });
  c.addEventListener('pointermove', e => {
    if (!last) return;
    const p = pos(e), dist = Math.hypot(p.x - last.x, p.y - last.y), v = dist / Math.max(1, p.t - last.t);
    const target = Math.max(2.2, Math.min(7, 7.5 - v * 1.6)) * (e.pressure && e.pointerType === 'pen' ? .6 + e.pressure : 1);
    width += (target - width) * .35;
    g.lineWidth = width; g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(p.x, p.y); g.stroke();
    last = p; drawn = true;
  });
  const end = () => { last = null; };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  sh.$('[data-clear]').onclick = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); drawn = false; };
  sh.$('[data-ok]').onclick = async () => {
    if (!drawn) { toast(t('pad.empty')); return; }
    try { await addSignatureFromCanvas(c, t('sig.drawnName')); sh.close(); onDone?.(); } catch (e) { toast(e.message, 5000); }
  };
}

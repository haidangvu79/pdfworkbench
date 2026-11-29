// Xem kết quả so sánh: 2 trang cạnh nhau (A cũ | B mới), chỗ khác được tô màu; danh sách thay đổi để nhảy tới.
import { openSheet } from './sheet.js';
import { pageToCanvas } from '../core/output.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';

const COLOR = { del: 'rgba(220,40,40,.35)', add: 'rgba(30,160,80,.35)', mod: 'rgba(240,170,0,.4)' };

export function openCompareView({ nameA, nameB, pagesA, pagesB, text, visual }) {
  const items = text
    ? text.changes.map((c, i) => ({ i, type: c.type, pa: (c.a[0] || nearest(c, 'a'))?.pi ?? 0, pb: (c.b[0] || nearest(c, 'b'))?.pi ?? 0, label: label(c) }))
    : visual.filter(v => v.ratio > 0).map(v => ({ i: v.i, type: 'mod', pa: v.i, pb: v.i, label: v.missing ? t('cmp.missing') : t('cmp.pixels', { pct: (v.ratio * 100).toFixed(2) }) }));
  const sum = text
    ? t('cmp.sumText', { n: text.changes.length, add: text.stats.add, del: text.stats.del, mod: text.stats.mod })
    : t('cmp.sumVisual', { n: items.length, total: Math.max(pagesA.length, pagesB.length) });
  const sh = openSheet({ title: t('cmp.title'), wide: true, html: `
    <div class="cmp">
      <div class="cmp-side">
        <p class="cmp-sum"><b>${esc(sum)}</b></p>
        <p class="hint cmp-legend">${text ? `<span class="lg del"></span>${t('cmp.l.del')} <span class="lg add"></span>${t('cmp.l.add')} <span class="lg mod"></span>${t('cmp.l.mod')}` : t('cmp.l.visual')}</p>
        <div class="cmp-list" data-list>${items.length ? items.map((it, k) => `<button class="cmp-item ${it.type}" data-k="${k}"><b>${t('auto.page', { n: it.pa + 1 })}</b><span>${it.label}</span></button>`).join('') : `<p class="hint">${t('cmp.same')}</p>`}</div>
      </div>
      <div class="cmp-main">
        <div class="cmp-nav"><button data-prev>‹</button><span data-pos></span><button data-next>›</button></div>
        <div class="cmp-pages">
          <figure><figcaption>A · ${esc(nameA)}</figcaption><div class="cmp-page" data-a></div></figure>
          <figure><figcaption>B · ${esc(nameB)}</figcaption><div class="cmp-page" data-b></div></figure>
        </div>
      </div>
    </div>` });

  let pa = items[0]?.pa ?? 0, pb = items[0]?.pb ?? 0, active = items.length ? 0 : -1;
  const max = Math.max(pagesA.length, pagesB.length);

  async function render() {
    sh.$('[data-pos]').textContent = `${pa + 1} / ${pagesA.length} · ${pb + 1} / ${pagesB.length}`;
    await paint(sh.$('[data-a]'), pagesA[pa], text ? marks('a', pa) : [], null);
    const vis = visual?.find(v => v.i === pb);
    await paint(sh.$('[data-b]'), pagesB[pb], text ? marks('b', pb) : [], vis?.overlay);
    sh.$$('.cmp-item').forEach(b => b.classList.toggle('on', +b.dataset.k === active));
  }
  // các vùng cần tô trên trang thứ i của bản A hoặc B
  function marks(side, i) {
    const out = [];
    text.changes.forEach((c, k) => { for (const tk of c[side]) if (tk.pi === i) out.push({ r: tk.rect, type: c.type, on: items[active]?.i === k }); });
    return out;
  }
  async function paint(box, p, rects, overlay) {
    box.innerHTML = '';
    if (!p) { box.innerHTML = `<p class="hint">${t('cmp.noPage')}</p>`; return; }
    const c = await pageToCanvas(p, 90), g = c.getContext('2d');
    for (const m of rects) {
      g.fillStyle = COLOR[m.type]; g.fillRect(m.r.x * c.width - 2, m.r.y * c.height - 2, m.r.w * c.width + 4, m.r.h * c.height + 4);
      if (m.on) { g.strokeStyle = '#111'; g.lineWidth = 2; g.strokeRect(m.r.x * c.width - 4, m.r.y * c.height - 4, m.r.w * c.width + 8, m.r.h * c.height + 8); }
    }
    if (overlay) { const img = new Image(); img.src = overlay; await img.decode(); g.drawImage(img, 0, 0, c.width, c.height); }
    box.appendChild(c);
  }
  sh.$('[data-list]').addEventListener('click', e => {
    const k = +e.target.closest('[data-k]')?.dataset.k; if (Number.isNaN(k)) return;
    active = k; pa = items[k].pa; pb = items[k].pb; render();
  });
  sh.$('[data-prev]').onclick = () => { pa = Math.max(0, pa - 1); pb = Math.max(0, pb - 1); active = -1; render(); };
  sh.$('[data-next]').onclick = () => { pa = Math.min(max - 1, pa + 1, pagesA.length - 1); pb = Math.min(pb + 1, pagesB.length - 1); active = -1; render(); };
  render();
}

// thay đổi chỉ có ở một bên: lấy vị trí từ bên kia để biết trang
function nearest(c, side) { return side === 'a' ? c.b[0] : c.a[0]; }
function label(c) {
  const a = c.a.map(x => x.w).join(' '), b = c.b.map(x => x.w).join(' '), cut = s => s.length > 60 ? s.slice(0, 57) + '…' : s;
  if (c.type === 'add') return `<ins>${esc(cut(b))}</ins>`;
  if (c.type === 'del') return `<del>${esc(cut(a))}</del>`;
  return `<del>${esc(cut(a))}</del> → <ins>${esc(cut(b))}</ins>`;
}

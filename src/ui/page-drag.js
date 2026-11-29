// Kéo thả để xếp lại trang — một cách cho cả chuột lẫn cảm ứng (không dùng kéo thả HTML5).
//   Chuột: nhấn rồi kéo quá 6 px là bắt đầu kéo.
//   Ngón tay / bút: nhấn giữ ~0,35 s rồi kéo (để vuốt thường vẫn là cuộn).
// Vị trí thả được tính theo hình học của lưới (hàng gần nhất, rồi khe gần nhất trong hàng), nên
// thả vào khe giữa các trang, lề, hay cuối hàng đều đúng; một vạch đỏ cho biết chỗ sẽ chèn.
// Gần mép trên/dưới thì bàn tự cuộn. Esc để huỷ.
const HOLD_MS = 350, SLOP_TOUCH = 10, SLOP_MOUSE = 6, EDGE = 70;

/**
 * @param grid   phần tử lưới
 * @param desk   vùng cuộn (position: relative)
 * @param hooks  { begin(id, pointerType) -> Set ids | null, drop(ids, targetId, after, ghostRect), end() }
 */
export function bindPageDrag(grid, desk, hooks) {
  let st = null; // { id, pid, type, x, y, x0, y0, timer, active, ghost, ids, target, after, raf }
  const bar = document.createElement('div'); bar.className = 'drop-bar'; bar.hidden = true; desk.appendChild(bar);

  const cancel = () => {
    if (!st) return;
    clearTimeout(st.timer); cancelAnimationFrame(st.raf);
    st.ghost?.remove(); bar.hidden = true;
    grid.querySelectorAll('.dragging').forEach(c => c.classList.remove('dragging'));
    document.body.classList.remove('page-dragging');
    const was = st.active; st = null;
    if (was) hooks.end?.();
  };

  grid.addEventListener('pointerdown', e => {
    if (e.button > 0 || e.ctrlKey || e.metaKey || e.shiftKey) return; // nhấn kèm phím = chọn nhiều, không kéo
    const card = e.target.closest('.pg'); if (!card || e.target.closest('button')) return;
    cancel();
    st = { id: card.dataset.id, pid: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, active: false };
    if (e.pointerType === 'mouse') e.preventDefault(); // không bôi đen chữ / kéo ảnh
    else st.timer = setTimeout(() => start(card), HOLD_MS);
  });

  function start(card) {
    const ids = hooks.begin(st.id, st.type);
    if (!ids) return cancel();
    st.active = true; st.ids = ids;
    if (st.type !== 'mouse') navigator.vibrate?.(15);
    document.body.classList.add('page-dragging');
    const r = card.getBoundingClientRect(), g = card.cloneNode(true);
    g.className = 'pg sel drag-ghost'; g.style.width = r.width + 'px';
    if (ids.size > 1) g.insertAdjacentHTML('beforeend', `<span class="drag-count">${ids.size}</span>`);
    document.body.appendChild(g);
    Object.assign(st, { ghost: g, gw: r.width, gh: r.height, dx: st.x0 - r.left, dy: st.y0 - r.top });
    grid.querySelectorAll('.pg').forEach(c => { if (ids.has(c.dataset.id)) c.classList.add('dragging'); });
    move(); autoscroll();
  }

  /** Khe chèn gần điểm (x, y) nhất, bỏ qua các trang đang kéo */
  function slot(x, y) {
    const cards = [...grid.querySelectorAll('.pg')].filter(c => !st.ids.has(c.dataset.id));
    if (!cards.length) return null;
    const rows = [];
    for (const c of cards) {
      const r = c.getBoundingClientRect(), row = rows.find(w => Math.abs(w.top - r.top) < r.height / 2);
      if (row) { row.items.push({ c, r }); row.bottom = Math.max(row.bottom, r.bottom); }
      else rows.push({ top: r.top, bottom: r.bottom, items: [{ c, r }] });
    }
    // hàng: hàng chứa y, nếu không thì hàng gần nhất theo chiều dọc
    const row = rows.reduce((best, w) => {
      const d = y < w.top ? w.top - y : y > w.bottom ? y - w.bottom : 0;
      return !best || d < best.d ? { w, d } : best;
    }, null).w;
    const next = row.items.find(it => x < it.r.left + it.r.width / 2);
    return next ? { target: next.c.dataset.id, after: false, r: next.r, edge: 'l' }
      : { target: row.items[row.items.length - 1].c.dataset.id, after: true, r: row.items[row.items.length - 1].r, edge: 'r' };
  }

  function move() {
    st.ghost.style.transform = `translate(${st.x - st.dx}px, ${st.y - st.dy}px) rotate(2deg) scale(.96)`;
    const s = slot(st.x, st.y);
    st.target = s?.target; st.after = s?.after;
    if (!s) { bar.hidden = true; return; }
    const d = desk.getBoundingClientRect(), gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
    const x = (s.edge === 'l' ? s.r.left - gap / 2 : s.r.right + gap / 2) - d.left + desk.scrollLeft;
    bar.style.cssText = `left:${x - 2}px;top:${s.r.top - d.top + desk.scrollTop}px;height:${s.r.height}px`;
    bar.hidden = false;
  }

  function autoscroll() {
    if (!st?.active) return;
    const r = desk.getBoundingClientRect();
    const v = st.y < r.top + EDGE ? -(r.top + EDGE - st.y) : st.y > r.bottom - EDGE ? st.y - (r.bottom - EDGE) : 0;
    if (v) { desk.scrollTop += Math.max(-24, Math.min(24, v / 3)); move(); }
    st.raf = requestAnimationFrame(autoscroll);
  }

  document.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.pid) return;
    st.x = e.clientX; st.y = e.clientY;
    if (!st.active) {
      const dist = Math.hypot(st.x - st.x0, st.y - st.y0);
      if (st.type === 'mouse') { if (dist > SLOP_MOUSE) start(grid.querySelector(`.pg[data-id="${st.id}"]`)); }
      else if (dist > SLOP_TOUCH) cancel(); // ngón tay di chuyển trước khi giữ đủ lâu = đang cuộn
      return;
    }
    move();
  });

  const finish = e => {
    if (!st || e.pointerId !== st.pid) return;
    if (!st.active) { cancel(); return; }
    const { ids, target, after, ghost } = st, ghostRect = ghost.getBoundingClientRect();
    grid.dataset.suppressClick = '1'; setTimeout(() => delete grid.dataset.suppressClick, 60); // chỉ chặn cú click ngay sau khi thả
    cancel();
    if (target) hooks.drop(ids, target, after, ghostRect);
  };
  document.addEventListener('pointerup', finish);
  document.addEventListener('pointercancel', e => { if (st && e.pointerId === st.pid) cancel(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && st?.active) { e.stopPropagation(); cancel(); } }, true);
  // Khi đang kéo bằng ngón tay: chặn trang cuộn theo (cần listener không passive)
  document.addEventListener('touchmove', e => { if (st?.active) e.preventDefault(); }, { passive: false });
  grid.addEventListener('contextmenu', e => { if (e.target.closest('.pg')) e.preventDefault(); });
  grid.addEventListener('dragstart', e => { if (e.target.closest('.pg')) e.preventDefault(); }); // tắt kéo ảnh mặc định
}

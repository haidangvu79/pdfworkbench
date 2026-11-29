// Kéo thả bằng ngón tay / bút: nhấn giữ ~0,35 s rồi kéo. Gần mép trên/dưới thì bàn tự cuộn.
// (Kéo thả HTML5 của trình duyệt chỉ chạy với chuột.)
const HOLD_MS = 350, SLOP = 10, EDGE = 60;

/**
 * @param grid   phần tử lưới
 * @param desk   vùng cuộn
 * @param hooks  { begin(id) -> Set ids | null, drop(ids, targetId, after) }
 */
export function bindTouchDrag(grid, desk, hooks) {
  let st = null; // { id, x, y, timer, active, ghost, ids, target, after, raf }

  const clearMarks = () => grid.querySelectorAll('.drop-l,.drop-r').forEach(c => c.classList.remove('drop-l', 'drop-r'));
  const cancel = () => {
    if (!st) return;
    clearTimeout(st.timer); cancelAnimationFrame(st.raf);
    st.ghost?.remove(); clearMarks();
    grid.querySelectorAll('.dragging').forEach(c => c.classList.remove('dragging'));
    document.body.classList.remove('touch-dragging');
    st = null;
  };

  grid.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || e.button > 0) return;
    const card = e.target.closest('.pg'); if (!card || e.target.closest('button')) return;
    cancel();
    st = { id: card.dataset.id, x: e.clientX, y: e.clientY, active: false, pid: e.pointerId };
    st.timer = setTimeout(() => start(card), HOLD_MS);
  });

  function start(card) {
    const ids = hooks.begin(st.id);
    if (!ids) return cancel();
    st.active = true; st.ids = ids;
    navigator.vibrate?.(15);
    document.body.classList.add('touch-dragging');
    const r = card.getBoundingClientRect();
    const g = card.cloneNode(true);
    g.className = 'pg sel drag-ghost';
    g.style.width = r.width + 'px';
    if (ids.size > 1) g.insertAdjacentHTML('beforeend', `<span class="drag-count">${ids.size}</span>`);
    document.body.appendChild(g); st.ghost = g; st.gw = r.width; st.gh = r.height;
    place(st.x, st.y);
    grid.querySelectorAll('.pg').forEach(c => { if (ids.has(c.dataset.id)) c.classList.add('dragging'); });
    autoscroll();
  }

  function place(x, y) { st.ghost.style.transform = `translate(${x - st.gw / 2}px, ${y - st.gh * .6}px) scale(.9)`; }

  function autoscroll() {
    if (!st?.active) return;
    const r = desk.getBoundingClientRect();
    if (st.y < r.top + EDGE) desk.scrollTop -= 12; else if (st.y > r.bottom - EDGE) desk.scrollTop += 12;
    st.raf = requestAnimationFrame(autoscroll);
  }

  document.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.pid) return;
    if (!st.active) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > SLOP) cancel(); return; } // đang cuộn, không phải kéo
    st.x = e.clientX; st.y = e.clientY; place(st.x, st.y);
    clearMarks(); st.target = null;
    const card = document.elementFromPoint(st.x, st.y)?.closest('.pg');
    if (card && grid.contains(card)) {
      const r = card.getBoundingClientRect(); st.after = st.x > r.left + r.width / 2; st.target = card.dataset.id;
      card.classList.add(st.after ? 'drop-r' : 'drop-l');
    }
  });

  const finish = e => {
    if (!st || e.pointerId !== st.pid) return;
    if (st.active) {
      const { ids, target, after } = st;
      grid.dataset.suppressClick = '1'; setTimeout(() => delete grid.dataset.suppressClick, 400);
      cancel(); hooks.drop(ids, target, after);
    } else cancel();
  };
  document.addEventListener('pointerup', finish);
  document.addEventListener('pointercancel', e => { if (st && e.pointerId === st.pid) cancel(); });

  // Khi đang kéo: chặn trang cuộn theo ngón tay (cần listener không passive)
  document.addEventListener('touchmove', e => { if (st?.active) e.preventDefault(); }, { passive: false });
  // Chặn menu "lưu ảnh" khi nhấn giữ
  grid.addEventListener('contextmenu', e => { if (e.target.closest('.pg')) e.preventDefault(); });
}

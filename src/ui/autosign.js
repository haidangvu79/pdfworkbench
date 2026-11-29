// Hộp thoại "Ký tự động": tìm ô ký, chọn lời ghi / nơi / ngày, áp dụng cho nhiều trang một lần.
import { store, commit, getSetting, setSetting } from '../core/store.js';
import { t, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { findSpots, planOverlays, fallbackSpot, looksFrench } from '../core/autosign.js';
import { makeHandwriting } from '../core/handwriting.js';
import { hasNativeText, ocrCache } from '../core/textlayer.js';
import { addSignatureFromFile } from '../core/signature.js';
import { openSheet } from './sheet.js';
import { openSigPad } from './sig-pad.js';
import { openSigEditor } from './page-editor.js';
import { saveAllPdf } from './save-all.js';
import { run, toast } from './feedback.js';

const MENTION = { fr: 'Lu et approuvé', en: 'Read and approved', vi: 'Đã đọc và đồng ý' };
const todayISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const fmtDate = iso => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const placeLine = (city, date, lang) => ({ fr: `Fait à ${city}, le ${date}`, en: `${city}, ${date}`, vi: `${city}, ngày ${date}` }[lang] || `${city}, ${date}`);

export async function openAutoSign() {
  if (!store.pages.length) return;
  const pages = store.pages;
  const spots = await run(t('auto.searching'), () => findSpots(pages));
  if (!spots) return;
  let noText = 0;
  for (const p of pages) if (store.sources.get(p.src).kind !== 'blank' && !ocrCache.has(p.src + ':' + p.idx) && !(await hasNativeText(p))) noText++;
  const list = spots.length ? spots : [fallbackSpot(pages)];
  // văn bản tiếng Pháp -> lời ghi & dòng nơi/ngày kiểu Pháp, dù giao diện đang ở ngôn ngữ khác
  const docLang = (await looksFrench(pages)) ? 'fr' : getLang();

  const sh = openSheet({ title: t('auto.title'), html: `
    <div class="auto">
      <div class="need-sig" data-need hidden>
        <p>${t('ed.noSig')}</p>
        <div class="row"><button class="primary" data-mk="photo">📷 ${t('sign.photo')}</button><button class="primary" data-mk="draw">✎ ${t('sign.draw')}</button></div>
        <input type="file" accept="image/*" hidden data-mkfile>
      </div>
      <div class="auto-sig" data-sigprev></div>
      <b>${spots.length ? t('auto.found', { n: spots.length }) : t('auto.notFound')}</b>
      ${noText ? `<p class="hint">${t('auto.noText', { n: noText })}</p>` : ''}
      <div class="spots">${list.map((s, i) => `<label class="chk"><input type="checkbox" data-spot="${i}" checked>
        <span><b>${t('auto.page', { n: store.pages.indexOf(s.p) + 1 })}</b> · ${s.fallback ? t('auto.fallback') : esc(s.label)}
        <em>${s.kind === 'faita' ? t('auto.k.faita') : t('auto.k.sign')}</em></span></label>`).join('')}</div>
      <label class="chk"><input type="checkbox" data-use="mention"> ${t('auto.mention')}</label>
      <input type="text" data-mention>
      <label class="chk"><input type="checkbox" data-use="place"> ${t('auto.place')}</label>
      <div class="row"><input type="text" data-city placeholder="${t('auto.cityPh')}"><input type="date" data-date></div>
      <p class="hint" data-preview></p>
      <div class="sheet-foot"><button data-close>${t('ed.cancel')}</button><span class="grow"></span>
        <button data-apply>${t('auto.apply')}</button><button class="primary" data-applysave>⤓ ${t('ed.okSave')}</button></div>
    </div>` });

  const $ = s => sh.$(s);
  $('[data-use="mention"]').checked = getSetting('auto.useMention', true);
  $('[data-use="place"]').checked = getSetting('auto.usePlace', true);
  $('[data-mention]').value = getSetting('auto.mention.' + docLang, MENTION[docLang] || MENTION.en);
  $('[data-city]').value = getSetting('auto.city', '');
  $('[data-date]').value = todayISO();

  const values = () => ({
    mention: $('[data-use="mention"]').checked ? $('[data-mention]').value.trim() : '',
    city: $('[data-city]').value.trim(), date: fmtDate($('[data-date]').value || todayISO()),
    usePlace: $('[data-use="place"]').checked,
  });
  const refresh = () => {
    const v = values(), sig = store.signatures.get(store.activeSig);
    $('[data-need]').hidden = !!sig;
    $('[data-sigprev]').innerHTML = sig ? `<img src="${sig.url}" alt="">` : '';
    $('[data-mention]').disabled = !$('[data-use="mention"]').checked;
    $('[data-city]').disabled = $('[data-date]').disabled = !v.usePlace;
    $('[data-preview]').textContent = [v.mention, v.usePlace ? placeLine(v.city || '…', v.date, docLang) : ''].filter(Boolean).join(' · ');
    $('[data-apply]').disabled = $('[data-applysave]').disabled = !sig;
  };
  sh.el.addEventListener('input', e => {
    if (e.target.matches('[data-use]')) setSetting('auto.use' + (e.target.dataset.use === 'mention' ? 'Mention' : 'Place'), e.target.checked);
    if (e.target.matches('[data-mention]')) setSetting('auto.mention.' + docLang, e.target.value);
    if (e.target.matches('[data-city]')) setSetting('auto.city', e.target.value);
    refresh();
  });
  const mk = $('[data-mkfile]');
  $('[data-mk="photo"]').onclick = () => mk.click();
  $('[data-mk="draw"]').onclick = () => openSigPad(refresh);
  mk.onchange = async () => { const f = mk.files[0]; mk.value = ''; if (f) await run(t('sign.busy'), () => addSignatureFromFile(f)); refresh(); };

  const apply = async save => {
    const v = values(), chosen = list.filter((_, i) => $(`[data-spot="${i}"]`).checked);
    if (!chosen.length) { toast(t('auto.pickOne')); return; }
    if (v.usePlace && !v.city) { toast(t('auto.needCity')); $('[data-city]').focus(); return; }
    const ids = { sigId: store.activeSig };
    await run(t('auto.applying'), async () => {
      if (v.mention) ids.mentionId = await makeHandwriting(v.mention);
      if (v.usePlace) {
        ids.placeDateId = await makeHandwriting(placeLine(v.city, v.date, docLang));
        ids.placeId = await makeHandwriting(v.city); ids.dateId = await makeHandwriting(v.date);
      }
      const plan = await planOverlays(chosen, ids);
      commit(s => { for (const p of s.pages) if (plan.has(p.id)) p.ov = [...(p.ov || []), ...plan.get(p.id)]; });
      sh.close();
      if (save) await saveAllPdf();
      else openSigEditor(chosen[0].p.id); // xem lại, chỉnh vị trí nếu cần
    });
  };
  $('[data-apply]').onclick = () => apply(false);
  $('[data-applysave]').onclick = () => apply(true);
  refresh();
}

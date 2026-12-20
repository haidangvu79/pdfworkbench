// Công thức xử lý hàng loạt: chọn các bước, lưu thành công thức, chạy cho nhiều file một lần.
import { t, getLang } from '../core/i18n.js';
import { getSetting, setSetting } from '../core/store.js';
import { runRecipe, EMPTY_RECIPE } from '../core/batch.js';
import { ocrAvailable } from '../core/ocr.js';
import { DEFAULT_CATS } from '../core/sensitive.js';
import { NUM_FORMATS } from '../core/decorate.js';
import { acceptAttr } from '../core/importers.js';

const defaultLangs = () => ({ vi: ['vie', 'eng'], fr: ['fra', 'eng'] }[getLang()] || ['eng']);

export default {
  id: 'batch', icon: '⚙',
  group: 'group.text',
  defaults: {},
  view: () => `
    <div class="row"><select data-saved></select><button data-del title="${t('batch.delete')}">🗑</button></div>
    <div class="steps">
      <label class="chk"><input type="checkbox" data-step="rotate"> ${t('batch.s.rotate')}
        <select data-p="rotate"><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></label>
      <label class="chk"><input type="checkbox" data-step="removeBlank"> ${t('batch.s.blank')}</label>
      <label class="chk"><input type="checkbox" data-step="ocr" ${ocrAvailable() ? '' : 'disabled'}> ${t('batch.s.ocr')}${ocrAvailable() ? '' : ` <em>(${t('batch.webOnly')})</em>`}</label>
      <label class="chk"><input type="checkbox" data-step="redact"> ${t('batch.s.redact')}</label>
      <label class="chk"><input type="checkbox" data-step="numbers"> ${t('batch.s.numbers')}
        <select data-p="numfmt">${NUM_FORMATS.map(f => `<option value="${f}">${f.replace('{n}', '3').replace('{total}', '12')}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" data-step="watermark"> ${t('batch.s.wm')}
        <input type="text" data-p="wmtext" placeholder="${t('pn.wmPh')}"></label>
    </div>
    <div class="row">
      <label class="f">${t('batch.output')}<select data-p="output"><option value="pdf">PDF</option><option value="png">PNG</option><option value="jpeg">JPG</option></select></label>
      <label class="f">${t('batch.name')}<input type="text" data-p="name" placeholder="{name}_ok"></label>
    </div>
    <p class="hint">${t('batch.nameHint')}</p>
    <div class="row"><input type="text" data-recname placeholder="${t('batch.recPh')}"><button data-save>${t('batch.save')}</button></div>
    <input type="file" multiple hidden data-files>
    <button class="primary" data-run>▶ ${t('batch.run')}</button>
    <p class="hint">${t('batch.hint')}</p>`,
  actions: {},
  mount(el, ctx) {
    const $ = q => el.querySelector(q);
    const recipes = () => getSetting('batch.recipes', {});

    const read = () => {
      const on = k => $(`[data-step="${k}"]`).checked, p = k => $(`[data-p="${k}"]`).value;
      return {
        ...EMPTY_RECIPE,
        rotate: on('rotate') ? +p('rotate') : 0,
        removeBlank: on('removeBlank'),
        ocr: on('ocr') ? (getSetting('find.langs', null) || defaultLangs()) : null,
        redact: on('redact') ? { cats: getSetting('red.cats', DEFAULT_CATS), terms: [] } : null,
        numbers: on('numbers') ? { pos: 'bottom-center', fmt: p('numfmt'), start: 1, size: 'medium' } : null,
        watermark: on('watermark') && p('wmtext').trim() ? { text: p('wmtext').trim(), opacity: .2, diagonal: true } : null,
        output: p('output'), dpi: 150, name: p('name').trim() || '{name}',
      };
    };
    const write = r => {
      const set = (k, v) => { $(`[data-step="${k}"]`).checked = !!v; };
      set('rotate', r.rotate); if (r.rotate) $('[data-p="rotate"]').value = String(r.rotate);
      set('removeBlank', r.removeBlank); set('ocr', r.ocr && ocrAvailable()); set('redact', r.redact);
      set('numbers', r.numbers); if (r.numbers) $('[data-p="numfmt"]').value = r.numbers.fmt;
      set('watermark', r.watermark); $('[data-p="wmtext"]').value = r.watermark?.text || '';
      $('[data-p="output"]').value = r.output || 'pdf'; $('[data-p="name"]').value = r.name === '{name}' ? '' : r.name || '';
    };
    const fillSaved = sel => {
      const names = Object.keys(recipes());
      $('[data-saved]').innerHTML = `<option value="">${t('batch.current')}</option>` + names.map(n => `<option>${ctx.esc(n)}</option>`).join('');
      $('[data-saved]').value = sel || '';
    };

    write(getSetting('batch.current', EMPTY_RECIPE));
    fillSaved();
    el.addEventListener('change', e => { if (!e.target.matches('[data-saved], [data-files]')) setSetting('batch.current', read()); });
    el.addEventListener('input', e => { if (e.target.matches('[data-p]')) setSetting('batch.current', read()); });
    $('[data-saved]').onchange = e => { const r = recipes()[e.target.value]; if (r) { write(r); setSetting('batch.current', r); } };
    $('[data-save]').onclick = () => {
      const n = $('[data-recname]').value.trim(); if (!n) { ctx.toast(t('batch.needName')); return; }
      setSetting('batch.recipes', { ...recipes(), [n]: read() }); $('[data-recname]').value = ''; fillSaved(n); ctx.toast(t('batch.saved', { name: n }));
    };
    $('[data-del]').onclick = () => {
      const n = $('[data-saved]').value; if (!n) return;
      const all = { ...recipes() }; delete all[n]; setSetting('batch.recipes', all); fillSaved();
    };

    const files = $('[data-files]');
    files.accept = acceptAttr();
    $('[data-run]').onclick = () => {
      const r = read();
      if (!r.rotate && !r.removeBlank && !r.ocr && !r.redact && !r.numbers && !r.watermark && r.output === 'pdf') { ctx.toast(t('batch.noSteps'), 5000); return; }
      files.click();
    };
    files.onchange = async () => {
      const list = [...files.files]; files.value = ''; if (!list.length) return;
      const r = read();
      await ctx.run(t('batch.running'), async progress => {
        const res = await runRecipe(list, r, (i, n, step) => progress(t('batch.progress', { i: i + 1, n, step: t('batch.st.' + step) })));
        if (res.outs.length) ctx.saveOutputs(res.outs, `${ctx.baseName()}_${t('batch.suffix')}.zip`);
        ctx.toast(t('batch.done', { n: res.outs.length, total: list.length }) + (res.errors.length ? ' · ' + res.errors.join(' · ') : ''), 8000);
      });
    };
  },
};

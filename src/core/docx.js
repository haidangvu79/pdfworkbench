// Tạo file Word (.docx) tối giản, không cần thư viện ngoài.
// Đầu vào: danh sách "trang" (giữ khổ giấy / hướng giấy của từng trang PDF):
//   { wPt, hPt, margins: { top, right, bottom, left } (pt), parts: [{ cols: 1|2, space (pt), blocks }] }  (hoặc blocks thay cho parts)
// blocks:
//   { type: 'p', runs: [{ text, bold, italic, size (pt), font, tab }], align: 'left'|'center'|'right',
//     indent (pt), tabs: [pt], before (pt), lineFactor, colBreak }
//   { type: 'img', data: Uint8Array, mime: 'image/png'|'image/jpeg', wPt, hPt, indent (pt), before (pt) }
import { zipStore } from './zip.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const TW = pt => Math.max(0, Math.round(pt * 20));   // pt -> twip
const EMU = pt => Math.max(1, Math.round(pt * 12700)); // pt -> EMU

// ký tự XML không cho phép (điều khiển, nửa cặp surrogate) -> bỏ
export const xmlText = s => String(s)
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function run(r) {
  const pr = [];
  if (r.font) pr.push(`<w:rFonts w:ascii="${xmlText(r.font)}" w:hAnsi="${xmlText(r.font)}" w:cs="${xmlText(r.font)}"/>`);
  if (r.bold) pr.push('<w:b/>');
  if (r.italic) pr.push('<w:i/>');
  if (r.size) { const hp = Math.max(2, Math.round(r.size * 2)); pr.push(`<w:sz w:val="${hp}"/><w:szCs w:val="${hp}"/>`); }
  const rPr = pr.length ? `<w:rPr>${pr.join('')}</w:rPr>` : '';
  return `<w:r>${rPr}${r.tab ? '<w:tab/>' : ''}${r.text ? `<w:t xml:space="preserve">${xmlText(r.text)}</w:t>` : ''}</w:r>`;
}

// type: kiểu bắt đầu của chính section này ('nextPage' = sang trang mới, 'continuous' = cùng trang)
function sectPr(pg, part, type) {
  const W = TW(pg.wPt), H = TW(pg.hPt), m = pg.margins;
  const cols = part.cols > 1 ? `<w:cols w:num="${part.cols}" w:space="${TW(part.space || 18)}"/>` : '';
  return `<w:sectPr><w:type w:val="${type}"/><w:pgSz w:w="${W}" w:h="${H}"${pg.wPt > pg.hPt ? ' w:orient="landscape"' : ''}/>`
    + `<w:pgMar w:top="${TW(m.top)}" w:right="${TW(m.right)}" w:bottom="${TW(m.bottom)}" w:left="${TW(m.left)}" w:header="0" w:footer="0" w:gutter="0"/>${cols}</w:sectPr>`;
}

function pPr(b, extra = '') {
  const parts = [];
  if (b.keepLines) parts.push('<w:keepLines/>');
  const before = TW(b.before || 0);
  const line = b.lineFactor ? ` w:line="${Math.round(240 * b.lineFactor)}" w:lineRule="auto"` : '';
  parts.push(`<w:spacing w:before="${before}" w:after="0"${line}/>`);
  if (b.tabs?.length) parts.push(`<w:tabs>${b.tabs.map(x => `<w:tab w:val="left" w:pos="${TW(x)}"/>`).join('')}</w:tabs>`);
  if (b.indent > 0) parts.push(`<w:ind w:left="${TW(b.indent)}"/>`);
  if (b.align && b.align !== 'left') parts.push(`<w:jc w:val="${b.align === 'center' ? 'center' : 'right'}"/>`);
  return `<w:pPr>${parts.join('')}${extra}</w:pPr>`;
}

/** pages -> Blob .docx */
export function buildDocx(pages, { title = '' } = {}) {
  const media = [], rels = [];
  let rid = 1, pid = 1;
  const body = [];
  // mỗi trang = 1 hoặc vài section (vd: tiêu đề toàn khổ + phần 2 cột); sectPr nằm ở đoạn cuối của section
  const secs = [];
  pages.forEach(pg => {
    const parts = pg.parts?.length ? pg.parts : [{ cols: 1, blocks: pg.blocks?.length ? pg.blocks : [{ type: 'p', runs: [] }] }];
    parts.forEach((part, i) => secs.push({ pg, part, type: i === 0 ? 'nextPage' : 'continuous' }));
  });
  secs.forEach((sec, si) => {
    const last = si === secs.length - 1, blocks = sec.part.blocks;
    blocks.forEach((b, bi) => {
      const extra = !last && bi === blocks.length - 1 ? sectPr(sec.pg, sec.part, sec.type) : '';
      const brk = b.colBreak ? '<w:r><w:br w:type="column"/></w:r>' : '';
      if (b.type === 'img') {
        const ext = b.mime === 'image/jpeg' ? 'jpeg' : 'png', id = 'rId' + (++rid), n = media.length + 1;
        media.push({ name: `word/media/image${n}.${ext}`, data: b.data });
        rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${n}.${ext}"/>`);
        const cx = EMU(b.wPt), cy = EMU(b.hPt), k = pid++;
        const pic = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${k}" name="Picture ${k}"/>`
          + `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>`
          + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>`
          + `<pic:nvPicPr><pic:cNvPr id="${k}" name="image${n}.${ext}"/><pic:cNvPicPr/></pic:nvPicPr>`
          + `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
          + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
          + `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
        body.push(`<w:p>${pPr({ ...b, lineFactor: 0 }, extra)}${brk}<w:r>${pic}</w:r></w:p>`);
      } else {
        body.push(`<w:p>${pPr(b, extra)}${brk}${(b.runs || []).map(run).join('')}</w:p>`);
      }
    });
  });
  const lastSec = secs[secs.length - 1] || { pg: { wPt: 595.28, hPt: 841.89, margins: { top: 56, right: 56, bottom: 56, left: 56 } }, part: { cols: 1 }, type: 'nextPage' };
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${body.join('')}${sectPr(lastSec.pg, lastSec.part, lastSec.type)}</w:body></w:document>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">`
    + `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault>`
    + `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + `<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>`
    + `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`
    + `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>`
    + `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>`
    + `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels.join('')}</Relationships>`;
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">`
    + `<dc:title>${xmlText(title)}</dc:title></cp:coreProperties>`;
  const enc = new TextEncoder();
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(types) },
    { name: '_rels/.rels', data: enc.encode(rootRels) },
    { name: 'docProps/core.xml', data: enc.encode(core) },
    { name: 'word/document.xml', data: enc.encode(doc) },
    { name: 'word/styles.xml', data: enc.encode(styles) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(docRels) },
    ...media,
  ]);
}

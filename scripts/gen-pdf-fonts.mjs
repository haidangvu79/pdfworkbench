// Sinh src/pdf-fonts.css: các font miễn phí (OFL 1.1) có cùng kích thước chữ với font thương mại hay gặp trong PDF,
// dùng khi sửa chữ mà font gốc không dùng được. Chỉ nhúng latin + tiếng Việt (giữ file app nhỏ).
//   node scripts/gen-pdf-fonts.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const FAMS = ['arimo', 'tinos', 'cousine', 'carlito', 'caladea', 'gelasio'];
const SUBSETS = ['latin', 'vietnamese'];
let css = '/* Sinh tự động bởi scripts/gen-pdf-fonts.mjs — không sửa tay.\n   Font cùng kích thước chữ (metric-compatible) để sửa chữ trong PDF: Arimo≈Arial/Helvetica, Tinos≈Times New Roman,\n   Cousine≈Courier New, Carlito≈Calibri, Caladea≈Cambria, Gelasio≈Georgia. Giấy phép OFL 1.1 (bản @fontsource). */\n';
for (const f of FAMS) for (const w of [400, 700]) for (const st of ['normal', 'italic']) {
  const file = `node_modules/@fontsource/${f}/${w}${st === 'italic' ? '-italic' : ''}.css`;
  const src = readFileSync(file, 'utf8');
  for (const block of src.split('/* ').slice(1)) {
    const name = block.slice(0, block.indexOf(' */'));
    if (!SUBSETS.some(s => name === `${f}-${s}-${w}-${st}`)) continue;
    const fam = block.match(/font-family: '([^']+)'/)[1], range = block.match(/unicode-range: ([^;]+);/)[1];
    css += `@font-face{font-family:'${fam}';font-style:${st};font-weight:${w};font-display:block;src:url('../node_modules/@fontsource/${f}/files/${name}.woff2') format('woff2');unicode-range:${range}}\n`;
  }
}
writeFileSync('src/pdf-fonts.css', css);
console.log('src/pdf-fonts.css', css.split('\n').length - 3, 'faces');

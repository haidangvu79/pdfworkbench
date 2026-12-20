import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync, copyFileSync, readdirSync, unlinkSync } from 'node:fs';

// 3 kiểu build, cùng một mã nguồn:
//   npm run build      -> dist/index.html     : 1 file duy nhất, mở bằng file:// (máy tính, máy air-gapped)
//   npm run build:ocr  -> dist-ocr/index.html : 1 file duy nhất tích hợp sẵn OCR offline (~16 MB, mở bằng file://)
//   npm run build:pwa  -> dist-pwa/           : web app cài được lên điện thoại, chạy offline
//                                               (đưa thư mục này lên GitHub Pages / Cloudflare Pages / Netlify)
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));

const nm = p => readFileSync(new URL('./node_modules/' + p, import.meta.url));

function pwa() {
  const version = `${pkg.version}-${Date.now().toString(36)}`;
  return {
    name: 'pwa-files',
    transformIndexHtml: html => html.replace('</head>', `
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'">
<link rel="manifest" href="manifest.webmanifest">
<meta name="theme-color" content="#c8322b">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="PDF">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="icon" type="image/png" sizes="32x32" href="favicon-32.png">
</head>`),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync('pwa/sw.js', 'utf8').replace('__VERSION__', version) });
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: readFileSync('pwa/manifest.webmanifest', 'utf8') });
      for (const f of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon-32.png'])
        this.emitFile({ type: 'asset', fileName: f, source: readFileSync('pwa/' + f) });
      // OCR: tải khi cần lần đầu, service worker lưu lại để dùng offline
      const ocr = {
        'ocr/tesseract.min.js': 'tesseract.js/dist/tesseract.min.js', // nạp khi cần (loadscript.js), không nằm trong index.html
        'ocr/fontkit.umd.min.js': '@pdf-lib/fontkit/dist/fontkit.umd.min.js',
        'ocr/worker.min.js': 'tesseract.js/dist/worker.min.js',
        'ocr/core/tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
        'ocr/core/tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
        'ocr/NotoSans-Regular.ttf': '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf',
      };
      for (const l of ['vie', 'fra', 'eng']) ocr[`ocr/lang/${l}.traineddata.gz`] = `@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`;
      for (const [fileName, p] of Object.entries(ocr)) this.emitFile({ type: 'asset', fileName, source: nm(p) });
    },
  };
}

// Nhúng toàn bộ bộ máy OCR + 3 ngôn ngữ (vie/fra/eng) + font Noto Sans vào 1 file HTML khi build --mode single-ocr
function inlineOcrPlugin(enabled) {
  const id = 'virtual:inline-ocr', resolved = '\0' + id;
  return {
    name: 'inline-ocr',
    resolveId: src => src === id ? resolved : null,
    load(src) {
      if (src !== resolved) return null;
      if (!enabled) return 'export const inlineOcr = null;';
      const str = p => JSON.stringify(nm(p).toString('utf8'));
      const b64 = p => JSON.stringify(nm(p).toString('base64'));
      return `export const inlineOcr = {
        tesseract: ${str('tesseract.js/dist/tesseract.min.js')},
        worker: ${str('tesseract.js/dist/worker.min.js')},
        core: ${str('tesseract.js-core/tesseract-core-lstm.wasm.js')},
        fontkit: ${str('@pdf-lib/fontkit/dist/fontkit.umd.min.js')},
        noto: ${b64('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf')},
        langs: {
          vie: ${b64('@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz')},
          fra: ${b64('@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz')},
          eng: ${b64('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')},
        },
      };`;
    },
  };
}

// Bản 1 file: sau khi build, chép <outDir>/index.html thành <outDir>/<prefix>-v<phiên bản>.html
function versionedCopy(outDir, prefix = 'pdf-workbench') {
  const re = new RegExp(`^${prefix}-v.*\\.html$`);
  return {
    name: 'versioned-copy',
    closeBundle() {
      for (const f of readdirSync(outDir)) if (re.test(f)) unlinkSync(`${outDir}/${f}`); // bỏ bản cũ
      copyFileSync(`${outDir}/index.html`, `${outDir}/${prefix}-v${pkg.version}.html`);
    },
  };
}

// Bản 1 file: nhúng icon tab trình duyệt dạng data: (không có file ngoài)
function favicon() {
  const b64 = readFileSync('pwa/favicon-32.png').toString('base64');
  return { name: 'inline-favicon', transformIndexHtml: html => html.replace('</head>', `<link rel="icon" type="image/png" href="data:image/png;base64,${b64}">\n</head>`) };
}

export default defineConfig(({ mode }) => {
  const isPwa = mode === 'pwa', isOcr = mode === 'single-ocr';
  const outDir = isPwa ? 'dist-pwa' : isOcr ? 'dist-ocr' : 'dist';
  return {
    base: './',
    publicDir: false,
    define: {
      __PWA__: JSON.stringify(isPwa),
      __INLINE_OCR__: JSON.stringify(isOcr),
      __VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [
      inlineOcrPlugin(isOcr),
      viteSingleFile(),
      ...(isPwa ? [pwa()] : [favicon(), versionedCopy(outDir, isOcr ? 'pdf-workbench-ocr' : 'pdf-workbench')]),
    ],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: isOcr ? 25000 : 5000,
      outDir,
    },
  };
});

# Kiến trúc

## Cấu trúc thư mục

```
pwa/                   # manifest, service worker, icon (chỉ dùng cho build:pwa)
src/
├── main.js            # khởi động: gắn bàn, thanh công cụ, bảng công cụ
├── style.css
├── core/              # logic, không đụng tới giao diện
│   ├── store.js       # trạng thái chung, undo/redo, cài đặt (localStorage)
│   ├── i18n.js        # ĐA NGÔN NGỮ: t('khoá'), nhớ lựa chọn (mặc định en); từ điển tách ở i18n-dict.js
│   ├── i18n-dict.js   # từ điển en / fr / vi thuần dữ liệu (được scripts/check-i18n.mjs kiểm tra khi lint)
│   ├── kinds.js       # LOẠI TRANG: pdf / xfa / image / blank — thumbnail, chèn vào PDF, vẽ ra canvas
│   ├── importers.js   # NHẬP FILE: mỗi định dạng đầu vào là một importer
│   ├── output.js      # buildPdf, pageToCanvas, tải file, gói zip
│   ├── overlays.js    # LỚP PHỦ trên trang (chữ ký, chữ thật, ghi chú…): vẽ vào PDF và canvas, xử lý trang xoay/crop
│   ├── redact.js      # che thông tin chỉ đúng vùng (lọc lệnh nội dung PDF + kiểm chứng bằng pdf.js)
│   ├── inplace.js     # sửa chữ tại chỗ: thay mã ký tự trực tiếp trong nội dung trang PDF
│   ├── ttfembed.js    # nhúng font TTF Type0 Identity-H + ToUnicode không cần fontkit (hỗ trợ tiếng Việt)
│   ├── fontmatch.js   # chọn font khớp nhất khi sửa chữ (nhúng trong PDF -> font máy -> font cùng độ rộng)
│   ├── release.js     # giải phóng bộ nhớ nguồn / thumbnail / OCR không còn dùng
│   ├── codes.js       # phát hiện vùng mã 2D-Doc / QR để giữ nét khi nén PDF
│   ├── docx.js        # tạo file Word .docx (OOXML) không cần thư viện ngoài
│   ├── pdf2word.js    # dựng đoạn văn, 2 cột, tab và ảnh từ PDF sang .docx
│   ├── loadscript.js  # nạp thư viện UMD khi cần (Tesseract, fontkit cho bản PWA)
│   ├── signature.js   # xử lý ảnh chữ ký: tách nền giấy, giữ nét bút, đổi màu mực, cắt sát
│   ├── imgproc.js     # xử lý ảnh dùng chung: làm phẳng nền, Otsu, độ sáng
│   ├── scan.js        # máy scan: tìm 4 góc tờ giấy, nắn phối cảnh (homography), bộ lọc
│   ├── textlayer.js   # chữ của từng trang (lớp chữ PDF hoặc OCR) + so khớp không dấu
│   ├── ocr.js         # OCR Tesseract.js (chỉ bản PWA, tải khi cần)
│   ├── ocrtext.js     # lớp chữ ẩn cho PDF xuất ra (font Noto Sans, có tiếng Việt)
│   ├── autosign.js    # ký tự động: tìm ô ký / "Fait à … le …", tính vị trí đặt
│   ├── handwriting.js # chữ viết tay giả lập (font Dancing Script) cho lời ghi, nơi, ngày
│   ├── history.js     # LỊCH SỬ PHIÊN: lưu/mở/xoá phiên trong IndexedDB, thư viện chữ ký đã nhớ
│   ├── textimg.js     # chữ / con dấu / nét vẽ -> ảnh nền trong suốt (dùng như lớp phủ)
│   ├── sensitive.js   # dò thông tin nhạy cảm (IBAN, NIR, thẻ, email, SĐT…)
│   ├── decorate.js    # số trang & watermark dạng lớp phủ
│   ├── pagecheck.js   # trang trắng, bookmark, dòng tiêu đề (tách thông minh)
│   ├── compare.js     # so sánh chữ (Myers) và hình (điểm ảnh)
│   ├── batch.js       # chạy công thức cho nhiều file
│   ├── xfa.js         # form Adobe XFA: dựng HTML (pdf.js), chụp thành ảnh, lưu giá trị
│   ├── scanthumb.js   # thumbnail nhanh cho trang scan (JPEG gốc + createImageBitmap)
│   ├── compress.js    # nén PDF: nén lại ảnh (giữ chữ) hoặc chuyển trang thành ảnh; thử dần tới dung lượng đích
│   ├── acroform.js    # form PDF thường: dựng ô nhập (pdf.js AnnotationLayer), lưu giá trị, làm phẳng khi xuất
│   ├── crop.js        # cắt lề (p.crop) và khổ trang (p.fit): áp dụng cho canvas và PDF; tự tìm vùng nội dung
│   ├── thumbs.js      # bộ đệm + hàng đợi vẽ thumbnail
│   ├── image.js       # chuẩn hoá ảnh, sửa xoay EXIF
│   ├── zip.js         # tạo .zip (không nén)
│   ├── pdfjs.js       # pdf.js chạy trong Web Worker (Blob URL); dự phòng: luồng chính. Mở tài liệu: openPdf()
│   ├── pwa.js         # chỉ bản PWA: đăng ký service worker, nút Cài app, nhận file chia sẻ
│   └── util.js
├── ui/
│   ├── desk.js        # lưới trang: chọn, kéo thả, thả file, xem lớn
│   ├── actions.js     # THAO TÁC TRANG: nút trên thanh công cụ + phím tắt
│   ├── toolbar.js
│   ├── panel.js       # bảng bên phải, dựng tự động từ tools/
│   ├── context.js     # "API" (ctx) mà các tool được dùng
│   ├── sheet.js       # hộp thoại dùng chung cho tool cần không gian lớn
│   ├── page-editor.js # trình sửa: mọi trang trong 1 màn hình cuộn; gõ chữ tại chỗ, tô bám chữ, chép/dán, đường gióng
│   ├── compare-view.js# xem kết quả so sánh cạnh nhau
│   ├── xfa-form.js    # cửa sổ điền form XFA, in
│   ├── acro-form.js   # cửa sổ điền form PDF thường
│   ├── preview.js     # xem lớn 1 trang: thu phóng, kéo, chuyển trang
│   ├── viewer.js      # trình xem PDF (pdf.js Viewer): cuộn liên tục, mục lục, tìm kiếm, in
│   ├── viewer-annot.js# tô sáng, ghi chú và gõ chữ ngay trong trình xem
│   ├── autofile.js    # tự lưu ra file trên máy (File System Access API)
│   ├── guide.js       # tour hướng dẫn, bảng Hướng dẫn và file mẫu (kèm guide-text.js)
│   ├── about.js       # Giới thiệu, giấy phép bên thứ ba, Báo lỗi / góp ý
│   ├── sig-pad.js     # bảng vẽ chữ ký tay
│   ├── scanner.js     # giao diện máy scan (chụp, chỉnh góc, bộ lọc, nhiều trang)
│   ├── autosign.js    # hộp thoại Ký tự động
│   ├── save-all.js    # nút Lưu PDF dùng chung
│   ├── history.js     # tự lưu, "Phiên gần đây", hộp thoại Lịch sử
│   ├── page-drag.js  # kéo thả xếp trang (chuột + cảm ứng), vạch chèn, tự cuộn
│   ├── mobile.js      # ngăn kéo công cụ + nút nổi trên điện thoại
│   └── save.js        # điện thoại: Chia sẻ / Lưu vào Tệp thay cho tải về
│   └── feedback.js    # toast, màn chờ, bắt lỗi
└── tools/             # CÔNG CỤ: mỗi tính năng là một file
    ├── index.js       # danh sách + thứ tự hiển thị
    ├── merge.js split.js compress.js crop.js sign.js annotate.js redact.js pagenum.js find.js
    ├── compare.js scan.js img2pdf.js pdf2img.js pdf2word.js batch.js
```

Luồng dữ liệu: **importer** đọc file và tạo ra một *nguồn*. Mỗi trang của nguồn trở thành một mục `{src, idx, rot}` trong `store.pages`. Khi xuất, mỗi trang gọi tới **kind** của nó để chèn vào PDF hoặc vẽ ra ảnh. **Tool** chỉ việc lấy danh sách trang rồi gọi `ctx.buildPdf` hoặc `ctx.pageToCanvas`.

## Lớp phủ (overlays)

Lớp phủ là mọi thứ được đặt lên trang: chữ ký, chữ, con dấu, nét vẽ, tô sáng, che trắng, che đen, số trang, watermark. Chúng được lưu trong `page.ov` và có hai dạng:

- `{ type: 'sig', sig, cx, cy, w, angle, opacity, deco? }`: một ảnh nằm trong `store.signatures`. Trường `kind` của ảnh cho biết nó là gì: không có `kind` là chữ ký thật; ngoài ra có `'text'`, `'stamp'`, `'ink'`.
- `{ type: 'rect', cx, cy, w, h, mode }`: một ô chữ nhật, với `mode` là `'highlight'` (tô sáng), `'white'` (che trắng) hoặc `'redact'` (che đen).

Toạ độ được chuẩn hoá về 0..1 theo trang **đang hiển thị**, tức là đã tính cả góc xoay. Cùng một dữ liệu được vẽ ra hai nơi: vào PDF bởi `drawOverlaysPdf`, và lên canvas (để xem trước, xuất ảnh, làm thumbnail) bởi `drawOverlaysCanvas`.

Trang có ô `redact` (hoặc ô che có `erase`) được lọc nội dung trực tiếp đúng vùng che (`core/redact.js`) rồi kiểm chứng lại bằng `pdf.js`; nếu dưới ô che có ảnh / scan hoặc kiểm chứng không đạt, trang đó tự động chuyển thành ảnh trong `flattenPages` của `output.js`.

## Thêm tính năng: các điểm mở rộng

| Muốn thêm… | Làm ở đâu |
|---|---|
| Một công cụ ở bảng bên phải (watermark, đánh số trang, OCR…) | Tạo file mới trong `src/tools/`, thêm vào `tools/index.js` |
| Một nút hoặc phím tắt thao tác trên trang | Thêm một mục vào mảng `actions` trong `ui/actions.js` |
| Một định dạng đầu vào mới (TXT, DOCX…) | Thêm một importer vào `core/importers.js` |
| Một loại trang mới (trang chữ, trang mẫu…) | Thêm một mục vào `kinds` trong `core/kinds.js` |
| Một loại lớp phủ mới (ô chữ, ô che, con dấu…) | Thêm nhánh `type` mới trong `core/overlays.js` (toạ độ chuẩn hoá theo trang hiển thị) |

### Ví dụ: tool đánh số trang

```js
// src/tools/page-numbers.js
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

// + thêm vào core/i18n-dict.js (đủ cả en, fr, vi): 'pagenum.title', 'pagenum.desc'
export default {
  id: 'pagenum',
  group: 'group.edit',
  defaults: { pos: 'center', start: '1' },
  view: () => `
    <label class="f">Vị trí<select data-opt="pos">
      <option value="center">Giữa</option><option value="right">Phải</option></select></label>
    <label class="f">Bắt đầu từ<input data-opt="start" type="number" min="1"></label>
    <button class="primary" data-action="go" data-needs="pages">Xuất PDF có số trang</button>`,
  actions: {
    async go(ctx, o) {
      await ctx.run('Đang đánh số…', async () => {
        const doc = await PDFDocument.load(await ctx.buildPdf(ctx.store.pages));
        const font = await doc.embedFont(StandardFonts.Helvetica);
        doc.getPages().forEach((p, i) => {
          const t = String(+o.start + i), w = font.widthOfTextAtSize(t, 10), { width } = p.getSize();
          p.drawText(t, { x: o.pos === 'right' ? width - 40 - w : (width - w) / 2, y: 20, size: 10, font, color: rgb(0, 0, 0) });
        });
        ctx.download(await doc.save(), ctx.baseName() + '-so-trang.pdf', 'application/pdf');
      });
    },
  },
};
```

Ví dụ để chữ cứng cho ngắn; khi làm thật nên đưa chữ vào `t()`. Ví dụ cũng chưa tính tới trang đã xoay: với trang có `/Rotate` 90 độ, số trang sẽ nằm sai cạnh. Khi làm thật cần xử lý thêm.

Quy ước trong `view()` (được `ui/panel.js` xử lý tự động):

- `data-opt="key"`: cài đặt riêng của tool. Giá trị tự lưu và tự điền lại lần sau, mặc định lấy từ `defaults`.
- `data-opt="@key"`: cài đặt dùng chung giữa các tool, ví dụ `@layout.size`.
- `data-show="key=value"`: phần tử chỉ hiện khi tuỳ chọn `key` đang bằng `value`.
- `data-action="name"`: bấm vào sẽ gọi `actions.name(ctx, opts)`.
- `data-needs="pages|selection"`: nút tự khoá khi chưa có trang, hoặc chưa chọn trang.
- `mount(el, ctx)` (tuỳ chọn): gắn hành vi riêng sau khi bảng được dựng (xem `tools/sign.js`).

Tool chỉ nên dùng `ctx` (`ui/context.js`), không import thẳng các module UI.

## Đa ngôn ngữ (i18n)

Chọn ở góc phải thanh trên cùng (English / Français / Tiếng Việt). Lựa chọn được lưu trong localStorage và dùng lại lần sau; mặc định là tiếng Anh. Trong khung xem trước bị sandbox (không có localStorage) app luôn mở bằng tiếng Anh.

- Mọi chữ hiển thị đi qua `t('khoá', {tham_số})` trong `core/i18n.js`; từ điển nằm ở `core/i18n-dict.js` (mọi khoá mới phải đủ **en, fr, vi**, được kiểm tra tự động khi chạy `npm run lint`). Khoá thiếu ở một ngôn ngữ sẽ tự lấy bản tiếng Anh (và báo `console.warn`).
- Tên và mô tả của tool là các khoá `<id>.title` và `<id>.desc`; `group` là khoá dịch (`group.export`, `group.edit`, `group.convert`).
- Thêm ngôn ngữ: thêm một khối vào `dict` trong `core/i18n-dict.js` và một dòng vào `LANGS` trong `core/i18n.js`.
- Chữ trong `index.html` dùng `data-i18n` / `data-i18n-title`.

## Ghi chú kỹ thuật các tính năng nâng cao

### Scan bằng camera

Mở bằng nút 📷 trên thanh công cụ, hoặc "Scan giấy tờ" ở màn hình trống.

- **Tìm mép giấy:** app tìm 4 góc tờ giấy bằng ngưỡng Otsu, chọn vùng sáng liền mạch lớn nhất, rồi lấy 4 điểm cực trị. Kéo các chấm tròn để chỉnh lại nếu cần.
- **Nắn và làm sạch:** app nắn phối cảnh bằng homography rồi làm phẳng nền giấy để khử bóng. Có 4 bộ lọc: Màu tăng cường, Xám, Đen trắng, Ảnh gốc.
- **Kết quả:** chụp được nhiều trang liên tiếp. Mỗi trang được nắn về khoảng 200 dpi và đặt kín khổ A4.
- Không dùng OpenCV và chạy được ở cả 2 bản build.

### Ký tự động

Nằm trong tool "Ký tên" → "Ký tự động cả văn bản".

- **Tìm ô ký:** app tìm các dòng "Signature…", "chữ ký", "ký tên"… và dòng "Fait à … le …" trong lớp chữ của PDF, hoặc trong kết quả OCR với bản scan.
- **Điền thay người dùng:**
  - Lời ghi tay ("Lu et approuvé"; tiếng Việt: "Đã đọc và đồng ý").
  - Nơi ký và ngày, viết vào đúng chỗ chấm sau "Fait à" và "le".
  - Chữ ký, đặt dưới ô ký.
- **Ngôn ngữ của lời ghi:** nếu văn bản là tiếng Pháp, app dùng lời ghi và dòng nơi/ngày kiểu Pháp, dù giao diện đang ở ngôn ngữ khác.
- **Chỉnh sau khi ký:** mọi chữ viết tay là lớp phủ giống chữ ký, nên vẫn kéo, đổi cỡ, xoá được trong hộp thoại ký.
- **Chưa có chữ ký:** hộp thoại cho tạo chữ ký ngay tại chỗ.

### Tìm kiếm và OCR

Nằm trong tool "Tìm kiếm & OCR".

- **Tìm kiếm:** tìm trong tất cả trang, không phân biệt dấu ("hop dong" vẫn ra "HỢP ĐỒNG"). Trang có kết quả được viền vàng; bấm vào một kết quả để xem lớn trang đó, chỗ khớp được tô vàng.
- **OCR:** dùng Tesseract.js với tiếng Việt, tiếng Pháp, tiếng Anh. **Chỉ có trong bản PWA.** Lần đầu app tải khoảng 3–6 MB, gồm bộ máy nhận dạng và dữ liệu cho các ngôn ngữ đã chọn; service worker lưu lại để lần sau chạy offline.
- **PDF xuất ra:** các trang đã OCR được thêm lớp chữ ẩn bằng font Noto Sans, nhờ đó tìm kiếm và copy chữ được.
- **Bản 1 file:** vẫn tìm kiếm được với PDF đã có sẵn chữ, nhưng không chạy được OCR. Lý do: Tesseract cần nạp các file wasm và dữ liệu ngôn ngữ riêng, mà bản `file://` không làm được việc đó.

## Lịch sử phiên

- **Tự lưu:** bàn làm việc được tự lưu vào IndexedDB của trình duyệt, khoảng 1,2 giây sau mỗi thay đổi, và lưu ngay khi ẩn hoặc đóng app. Phần lưu gồm file gốc, thứ tự trang, góc xoay, các lớp phủ (chữ ký, chữ viết tay) và kết quả OCR. Mỗi file gốc chỉ ghi vào kho một lần cho mỗi phiên.
- **Mở lại:** "Phiên gần đây" hiện ở màn hình trống. Nút 🕘 Lịch sử mở danh sách đầy đủ, có các thao tác mở, đổi tên, xoá, xoá toàn bộ.
- **Tuỳ chọn:**
  - Tắt tự lưu.
  - Thời gian giữ lịch sử: 7, 30 (mặc định), 90 ngày hoặc mãi mãi.
  - "Phiên riêng tư": phiên hiện tại không được lưu, và bản đã lưu của nó bị xoá.
- **Chữ ký trong phiên:** chữ ký đã đặt lên trang được lưu cùng phiên, vì nó là một phần của tài liệu. Nó không được đưa vào thư viện chữ ký.
- **Thư viện chữ ký:** chỉ được nhớ khi bật "Nhớ chữ ký của tôi trên máy này" trong tool Ký tên. Mặc định là tắt, và app có cảnh báo khi dùng máy chung.
- **Mở lại phiên thì lịch sử hoàn tác (Ctrl+Z) bắt đầu lại từ đầu.**
- **Không chạy được ở đâu:** khung xem trước bị sandbox, chế độ ẩn danh. Ở đó app vẫn chạy bình thường, chỉ không lưu.
- **iPhone:** nếu chỉ mở bằng Safari mà không cài vào màn hình chính, Safari có thể xoá dữ liệu sau khoảng 7 ngày không dùng.

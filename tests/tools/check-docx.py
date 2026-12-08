"""Đọc .docx bằng python-docx (+ mở thử bằng LibreOffice nếu có) -> JSON để test so sánh.
  python3 tests/tools/check-docx.py file.docx"""
import sys, json, subprocess, tempfile, os, shutil, docx
f = sys.argv[1]
d = docx.Document(f)
paras = [{'text': p.text, 'bold': any(r.bold for r in p.runs if r.text.strip()), 'align': str(p.alignment),
          'size': max([r.font.size.pt for r in p.runs if r.font.size] or [0])} for p in d.paragraphs]
res = {'paras': [p for p in paras if p['text'].strip()], 'images': len(d.inline_shapes),
       'sections': [[round(s.page_width.pt), round(s.page_height.pt)] for s in d.sections]}
if shutil.which('soffice'):
    with tempfile.TemporaryDirectory() as t:
        r = subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', t, f], capture_output=True, timeout=120)
        pdf = os.path.join(t, os.path.splitext(os.path.basename(f))[0] + '.pdf')
        if os.path.exists(pdf):
            out = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout
            res['lo_pages'] = int([l for l in out.splitlines() if l.startswith('Pages:')][0].split()[1])
            res['lo_text'] = subprocess.run(['pdftotext', pdf, '-'], capture_output=True, text=True).stdout
print(json.dumps(res, ensure_ascii=False))

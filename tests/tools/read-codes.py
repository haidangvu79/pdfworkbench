"""Đọc mã DataMatrix / QR trên từng trang PDF (render bằng pdftoppm, đọc bằng zxing-cpp).
  python3 tests/tools/read-codes.py file.pdf [dpi]  -> JSON: [[mã đọc được trên trang 1], ...]"""
import sys, json, subprocess, tempfile, glob, os, zxingcpp
from PIL import Image
pdf, dpi = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else '200'
with tempfile.TemporaryDirectory() as d:
    subprocess.run(['pdftoppm', '-r', dpi, '-gray', '-png', pdf, os.path.join(d, 'p')], check=True)
    res = []
    for f in sorted(glob.glob(os.path.join(d, 'p-*.png'))):
        codes = zxingcpp.read_barcodes(Image.open(f), formats=(zxingcpp.BarcodeFormat.DataMatrix, zxingcpp.BarcodeFormat.QRCode))
        res.append(sorted(f'{c.format.name}:{c.text}' for c in codes))
print(json.dumps(res))

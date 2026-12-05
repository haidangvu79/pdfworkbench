"""Tạo fixture tổng hợp giống giấy tờ có mã 2D-Doc (DataMatrix) + QR, để kiểm tra nén / filigrane
không làm hỏng mã. Không dùng dữ liệu thật.
  python3 tests/tools/make-2ddoc.py   -> tests/fixtures/doc-2ddoc.pdf
Trang 1: PDF "sinh từ phần mềm": chữ vector + DataMatrix là ảnh xám 8-bit (Flate), 2 cm
Trang 2: như trang 1 nhưng DataMatrix nhỏ hơn (1,5 cm) và QR 2 cm
Trang 3: bản scan: cả trang là 1 ảnh JPEG 200 dpi có DataMatrix 2 cm
"""
import io, random, string, zxingcpp, numpy as np
from PIL import Image, ImageDraw, ImageFont
from reportlab import rl_config
rl_config.useA85 = 0  # ảnh nhúng thẳng (Flate / DCT), như PDF sinh từ phần mềm thường gặp
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm
from reportlab.lib.utils import ImageReader

random.seed(7)
# độ dài gần với một 2D-Doc thật (en-tête + champs + signature base32)
PAYLOAD = 'DC04FR0000011E6A1E6A0401' + ''.join(random.choice(string.ascii_uppercase + string.digits) for _ in range(150))
QR = 'https://exemple.invalid/verif?id=' + ''.join(random.choice(string.ascii_letters + string.digits) for _ in range(60))

def code_img(text, fmt, px):
    b = zxingcpp.create_barcode(text, fmt)
    im = Image.fromarray(np.array(b.to_image(scale=1, add_quiet_zones=True))).convert('L')
    return im.resize((px, px), Image.NEAREST), b

def text_page(c, title):
    c.setFont('Helvetica-Bold', 16); c.drawString(2*cm, 27*cm, title)
    c.setFont('Helvetica', 10)
    for i in range(30):
        c.drawString(2*cm, (24 - i*.6)*cm, f'Ligne {i+1:02d} — revenu fictif {random.randint(1000, 99999)} € — référence 0000 0000 0000 0')

out = 'tests/fixtures/doc-2ddoc.pdf'
c = canvas.Canvas(out, pagesize=A4)
dm, b = code_img(PAYLOAD, zxingcpp.BarcodeFormat.DataMatrix, 600)
print('DataMatrix', b.symbol.shape if hasattr(b, 'symbol') else '', 'payload', len(PAYLOAD))
text_page(c, 'AVIS FICTIF — page 1 (DataMatrix 2 cm)')
c.drawImage(ImageReader(dm), 16.5*cm, 25.5*cm, 2*cm, 2*cm); c.showPage()
text_page(c, 'AVIS FICTIF — page 2 (DataMatrix 1,5 cm + QR 2 cm)')
c.drawImage(ImageReader(dm), 17*cm, 26*cm, 1.5*cm, 1.5*cm)
qr, _ = code_img(QR, zxingcpp.BarcodeFormat.QRCode, 600)
c.drawImage(ImageReader(qr), 16.5*cm, 2*cm, 2*cm, 2*cm); c.showPage()
# trang scan 200 dpi
W, H = int(8.27*200), int(11.69*200)
im = Image.new('L', (W, H), 250); d = ImageDraw.Draw(im)
f = ImageFont.load_default(size=28)
d.text((160, 200), 'AVIS FICTIF — page 3 (scan 200 dpi)', fill=20, font=f)
for i in range(30): d.text((160, 400 + i*48), f'Ligne {i+1:02d} — revenu fictif {random.randint(1000, 99999)} EUR', fill=30, font=f)
s = int(2/2.54*200); im.paste(code_img(PAYLOAD, zxingcpp.BarcodeFormat.DataMatrix, s)[0], (int(16.5/2.54*200), int(1.7/2.54*200)))
noise = np.clip(np.array(im, dtype=np.int16) + np.random.default_rng(1).normal(0, 6, (H, W)).astype(np.int16), 0, 255).astype(np.uint8)
buf = io.BytesIO(); Image.fromarray(noise).convert('RGB').save(buf, 'JPEG', quality=85)
c.drawImage(ImageReader(io.BytesIO(buf.getvalue())), 0, 0, A4[0], A4[1]); c.showPage()
c.save(); print('->', out)

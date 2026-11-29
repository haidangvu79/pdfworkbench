"""Sinh file thử cho test hiệu năng (không đưa vào git vì nặng).
   python3 tests/perf/make-fixtures.py  ->  tests/perf/.out/text204.pdf, scan40.pdf"""
import os, random
from pypdf import PdfReader, PdfWriter
from PIL import Image, ImageDraw, ImageFilter

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '.out'); os.makedirs(out, exist_ok=True)

r = PdfReader(os.path.join(here, '..', 'fixtures', 'stack.pdf')); w = PdfWriter()
for _ in range(34):
    for p in r.pages: w.add_page(p)
w.write(os.path.join(out, 'text204.pdf'))

random.seed(1)
base = Image.effect_noise((2480, 3508), 40).convert('RGB').filter(ImageFilter.GaussianBlur(1))
d = ImageDraw.Draw(base)
for y in range(200, 3300, 60): d.text((200, y), 'Ligne de texte scanne numero %d - lorem ipsum dolor sit amet' % y, fill=(20, 20, 20))
pages = [base.rotate(random.uniform(-1, 1), fillcolor='white') for _ in range(40)]
pages[0].save(os.path.join(out, 'scan40.pdf'), save_all=True, append_images=pages[1:], resolution=300, quality=85)
print('ok', out)

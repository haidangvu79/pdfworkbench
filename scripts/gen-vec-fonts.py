#!/usr/bin/env python3
"""Tạo font TTF (Arimo, Tinos, Cousine) đã cắt gọn: Latin + tiếng Pháp + tiếng Việt, bỏ hinting.
Dùng để ghi chữ thật có dấu tiếng Việt vào PDF (pdf-lib + fontkit chỉ nhúng ký tự dùng tới).
Chạy lại khi đổi phiên bản font:  python3 scripts/gen-vec-fonts.py"""
import os, sys
from fontTools import subset
from fontTools.ttLib import TTFont

UNI = ('U+0020-007E,U+00A0-00FF,U+0102-0103,U+0110-0111,U+0128-0129,U+0131,U+0152-0153,U+0168-0169,'
       'U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303,U+0309,U+0323,U+02C6,U+02DA,U+02DC,U+1EA0-1EF9,'
       'U+2013-2014,U+2018-201E,U+2020-2022,U+2026,U+2030,U+2039-203A,U+20AB,U+20AC,U+2122,U+2190-2193,U+2212')
NM = os.path.join(os.path.dirname(__file__), '..', 'node_modules', '@expo-google-fonts')
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'vecfonts')
os.makedirs(OUT, exist_ok=True)
for fam in ['arimo', 'tinos', 'cousine']:
    Fam = fam.capitalize()
    for w, it in [('400Regular', ''), ('700Bold', ''), ('400Regular', '_Italic'), ('700Bold', '_Italic')]:
        src = os.path.join(NM, fam, w + it, f'{Fam}_{w}{it}.ttf')
        if not os.path.exists(src): print('thiếu', src, file=sys.stderr); continue
        opts = subset.Options(); opts.hinting = False; opts.layout_features = []; opts.name_IDs = ['*']; opts.notdef_outline = True
        f = TTFont(src); s = subset.Subsetter(opts); s.populate(unicodes=subset.parse_unicodes(UNI)); s.subset(f)
        dst = os.path.join(OUT, f'{fam}-{"700" if "700" in w else "400"}{"i" if it else ""}.ttf')
        f.save(dst); print(dst, os.path.getsize(dst))

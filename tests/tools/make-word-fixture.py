"""Fixture cho PDF -> Word: tests/fixtures/article.pdf
Trang 1: tiêu đề căn giữa đậm, đoạn văn nhiều dòng (dấu tiếng Pháp/Việt), danh sách, 1 ảnh
Trang 2: 2 cột
Trang 3: khổ ngang, bảng đơn giản"""
import io
from reportlab import rl_config
rl_config.useA85 = 0
from reportlab.lib.pagesizes import A4, landscape
from reportlab.platypus import BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Image, NextPageTemplate, PageBreak, Table, TableStyle, FrameBreak
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image as PI, ImageDraw
import glob

def font(names):
    for n in names:
        f = glob.glob(f'/usr/share/fonts/**/{n}', recursive=True)
        if f: return f[0]
reg, bold = font(['DejaVuSans.ttf']), font(['DejaVuSans-Bold.ttf'])
pdfmetrics.registerFont(TTFont('DV', reg)); pdfmetrics.registerFont(TTFont('DV-Bold', bold))
from reportlab.pdfbase.pdfmetrics import registerFontFamily
registerFontFamily('DV', normal='DV', bold='DV-Bold', italic='DV', boldItalic='DV-Bold')

T = ParagraphStyle('t', fontName='DV-Bold', fontSize=20, alignment=TA_CENTER, spaceAfter=14, leading=24)
H = ParagraphStyle('h', fontName='DV-Bold', fontSize=14, spaceBefore=12, spaceAfter=6, leading=17)
B = ParagraphStyle('b', fontName='DV', fontSize=10.5, leading=14, alignment=TA_JUSTIFY, spaceAfter=8)
L = ParagraphStyle('l', parent=B, leftIndent=18, bulletIndent=6, spaceAfter=2)

txt_fr = ("Le présent document décrit les démarches à effectuer auprès de l’administration. Chaque pièce justificative "
          "doit être lisible, complète et transmise dans les délais. Les dossiers incomplets sont retournés à l’expéditeur, "
          "ce qui retarde l’instruction de plusieurs semaines. ")
txt_vi = ("Tài liệu này mô tả các bước cần làm với cơ quan hành chính. Mỗi giấy tờ phải rõ ràng, đầy đủ và gửi đúng hạn; "
          "hồ sơ thiếu sẽ bị trả lại và làm chậm việc xử lý nhiều tuần. ")

img = PI.new('RGB', (900, 500), (70, 130, 180)); d = ImageDraw.Draw(img)
for i in range(0, 900, 60): d.ellipse((i, 200 + (i % 120), i + 80, 280 + (i % 120)), fill=(240, 200, 60))
buf = io.BytesIO(); img.save(buf, 'JPEG', quality=90); buf.seek(0)

story = [Paragraph('Guide des démarches — Hướng dẫn thủ tục', T),
         Paragraph('1. Introduction', H), Paragraph(txt_fr * 2, B), Paragraph(txt_vi * 2, B),
         Paragraph('2. Pièces à fournir', H)]
for it in ['Pièce d’identité en cours de validité', 'Justificatif de domicile de moins de 3 mois', 'Trois derniers bulletins de salaire']:
    story.append(Paragraph(it, L, bulletText='•'))
story += [Spacer(1, 10), Image(buf, width=12*cm, height=12*cm*5/9), Spacer(1, 6), Paragraph('Fin de la première page.', B),
          NextPageTemplate('two'), PageBreak(),
          Paragraph('Colonne gauche : ' + txt_fr * 3, B), Paragraph('Suite gauche. ' + txt_vi * 2, B), FrameBreak(),
          Paragraph('Colonne droite : ' + txt_vi * 3, B), Paragraph('Suite droite. ' + txt_fr * 2, B),
          NextPageTemplate('land'), PageBreak(),
          Paragraph('Tableau récapitulatif', H)]
data = [['Pièce', 'Format', 'Taille max'], ['Identité', 'PDF', '2 Mo'], ['Domicile', 'PDF / JPG', '5 Mo'], ['Salaires', 'PDF', '10 Mo']]
tb = Table(data, colWidths=[6*cm, 5*cm, 4*cm]); tb.setStyle(TableStyle([('FONT', (0, 0), (-1, -1), 'DV', 10), ('FONT', (0, 0), (-1, 0), 'DV-Bold', 10), ('GRID', (0, 0), (-1, -1), .5, colors.grey)]))
story.append(tb)

W, Hh = A4
doc = BaseDocTemplate('tests/fixtures/article.pdf', pagesize=A4, title='Guide')
m = 2*cm
doc.addPageTemplates([
    PageTemplate('one', [Frame(m, m, W - 2*m, Hh - 2*m)]),
    PageTemplate('two', [Frame(m, m, (W - 2*m)/2 - .4*cm, Hh - 2*m, id='l'), Frame(W/2 + .4*cm, m, (W - 2*m)/2 - .4*cm, Hh - 2*m, id='r')]),
    PageTemplate('land', [Frame(m, m, Hh - 2*m, W - 2*m)], pagesize=landscape(A4)),
])
doc.build(story); print('ok')

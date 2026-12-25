"""Build RuneJournal.woff2: Noto Sans Runic subset (runic block only) + own
combining macron (U+0304) and dot (U+0307) with per-glyph mark anchors.

Macron: centered above the rune. Dot: in the upper half, at the emptiest spot
near the horizontal middle (computed by rasterizing each glyph).

Run:  .venv/Scripts/python tools/build_font.py
"""
import math, os
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.basePen import BasePen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'node_modules/@fontsource/noto-sans-runic/files/noto-sans-runic-runic-400-normal.woff2')
OUT = os.path.join(ROOT, 'src/fonts/RuneJournal.woff2')

font = TTFont(SRC)
opts = subset.Options(); opts.flavor = None; opts.layout_features = []; opts.name_IDs = ['*']
sub = subset.Subsetter(opts)
sub.populate(unicodes=[0x20] + list(range(0x16A0, 0x1700)))
sub.subset(font)
for t in ('GPOS', 'GSUB', 'GDEF'):
    if t in font: del font[t]

gs = font.getGlyphSet()
cmap = font.getBestCmap()
H = 714            # rune height in Noto Sans Runic
STEM = 92


class PolyPen(BasePen):
    """Flatten outlines into polygons (for rasterizing)."""
    def __init__(self, gs):
        super().__init__(gs); self.polys = []; self.cur = []
    def _moveTo(self, p): self.cur = [p]
    def _lineTo(self, p): self.cur.append(p)
    def _curveToOne(self, a, b, c):
        p0 = self.cur[-1]
        for i in range(1, 9):
            t = i / 8
            self.cur.append(tuple((1-t)**3*p0[k] + 3*(1-t)**2*t*a[k] + 3*(1-t)*t*t*b[k] + t**3*c[k] for k in (0, 1)))
    def _qCurveToOne(self, a, b):
        p0 = self.cur[-1]
        for i in range(1, 9):
            t = i / 8
            self.cur.append(tuple((1-t)**2*p0[k] + 2*(1-t)*t*a[k] + t*t*b[k] for k in (0, 1)))
    def _closePath(self): self.polys.append(self.cur); self.cur = []
    _endPath = _closePath


def dot_anchor(name, adv):
    S = 0.05
    w, h = int(adv * S) + 1, int(H * S) + 1
    img = Image.new('1', (w, h), 0); d = ImageDraw.Draw(img)
    pen = PolyPen(gs); gs[name].draw(pen)
    for poly in pen.polys:
        if len(poly) > 2: d.polygon([(x * S, (H - y) * S) for x, y in poly], fill=1)
    ink = [(x, y) for x in range(w) for y in range(h) if img.getpixel((x, y))]
    if not ink:
        return adv // 2, int(H * 0.7)
    xs = [p[0] for p in ink]; x0, x1 = min(xs), max(xs)
    cx = (x0 + x1) / 2
    best, bp = -1e9, None
    for y in range(int(h * 0.08), int(h * 0.5)):          # upper half (image y grows down)
        for x in range(x0, x1 + 1):
            clear = min(math.hypot(x - a, y - b) for a, b in ink)
            score = min(clear, 5) - 0.35 * abs(x - cx) - 0.1 * abs(y - h * 0.3)
            if score > best: best, bp = score, (x, y)
    x, y = bp
    return int(x / S), int(H - y / S)


def draw(fn):
    pen = TTGlyphPen(None); fn(pen); return pen.glyph()

def rect(pen, x0, y0, x1, y1):
    pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()

def circle(pen, cx, cy, r, n=20):
    pts = [(round(cx + r * math.cos(-2 * math.pi * i / n)), round(cy + r * math.sin(-2 * math.pi * i / n))) for i in range(n)]
    pen.moveTo(pts[0]); [pen.lineTo(p) for p in pts[1:]]; pen.closePath()

MAC_W, MAC_T, MAC_GAP, DOT_R = 300, 70, 90, 62
order = font.getGlyphOrder()
glyf, hmtx = font['glyf'], font['hmtx']
for name, fn in (('macroncomb', lambda p: rect(p, -MAC_W // 2, 0, MAC_W // 2, MAC_T)),
                 ('dotcomb', lambda p: circle(p, 0, 0, DOT_R))):
    glyf[name] = draw(fn); hmtx[name] = (0, -MAC_W // 2 if name == 'macroncomb' else -DOT_R)
    if name not in order: order.append(name)
font.setGlyphOrder(order)
font['maxp'].numGlyphs = len(order)
for t in font['cmap'].tables:
    if t.isUnicode():
        t.cmap[0x0304] = 'macroncomb'; t.cmap[0x0307] = 'dotcomb'

bases = sorted({cmap[u] for u in cmap if 0x16A0 <= u < 0x1700})
fea = ['markClass macroncomb <anchor 0 0> @TOP;', 'markClass dotcomb <anchor 0 0> @MID;', 'feature mark {']
for b in bases:
    adv = hmtx[b][0]
    pen = PolyPen(gs); gs[b].draw(pen)
    xs = [x for poly in pen.polys for x, _ in poly] or [adv / 2]
    tx = int((min(xs) + max(xs)) / 2)
    dx, dy = dot_anchor(b, adv)
    fea.append(f'  pos base {b} <anchor {tx} {H + MAC_GAP}> mark @TOP <anchor {dx} {dy}> mark @MID;')
fea += ['} mark;', 'table GDEF { GlyphClassDef [' + ' '.join(bases) + '], , [macroncomb dotcomb], ; } GDEF;']
addOpenTypeFeaturesFromString(font, '\n'.join(fea))

for rec in font['name'].names:
    if rec.nameID in (1, 4, 16): rec.string = 'RuneJournal'
    if rec.nameID == 6: rec.string = 'RuneJournal-Regular'
font['hhea'].ascent = max(font['hhea'].ascent, H + MAC_GAP + MAC_T + 40)
font.flavor = 'woff2'
font.save(OUT)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')

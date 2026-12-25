import uharfbuzz as hb
from PIL import Image, ImageDraw
from fontTools.ttLib import TTFont
import io
f=TTFont('src/fonts/RuneJournal.woff2'); f.flavor=None; b=io.BytesIO(); f.save(b)
face=hb.Face(b.getvalue()); font=hb.Font(face)
txt="".join(chr(int(h,16)) for h in "16A8 304 20 16C1 304 20 16A2 304 20 16A9 304 20 16A3 304 20 16AF 304 20 16AB 304 20 16D6 304 20 16CB 307 20 16BA 307 20 16A8 307 20 16BB 20 16DD 20 16CB 16B3".split())
buf=hb.Buffer(); buf.add_str(txt); buf.guess_segment_properties(); hb.shape(font,buf)
S=0.08; img=Image.new('L',(1500,130),255); d=ImageDraw.Draw(img)
x=20
for info,pos in zip(buf.glyph_infos,buf.glyph_positions):
    polys=[];cur=[]
    def mv(px,py,_):cur.clear();cur.append((px,py))
    def ln(px,py,_):cur.append((px,py))
    def q(a,b,c,dd,_):cur.append((c,dd))
    def cu(a,b,c,dd,e,g,_):cur.append((e,g))
    def cl(_):polys.append(list(cur))
    funcs=hb.DrawFuncs(); funcs.set_move_to_func(mv); funcs.set_line_to_func(ln); funcs.set_quadratic_to_func(q); funcs.set_cubic_to_func(cu); funcs.set_close_path_func(cl)
    font.draw_glyph(info.codepoint,funcs,None)
    ox=x+pos.x_offset; oy=pos.y_offset
    for p in polys:
        if len(p)>2: d.polygon([((ox+px)*S, 110-(oy+py)*S) for px,py in p],fill=0)
    x+=pos.x_advance
img.save('specimen.png')


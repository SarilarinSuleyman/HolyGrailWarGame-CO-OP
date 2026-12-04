# C8: pixel sprites for servants without a hand-made sheet, from their FGO battle sprite (or the game portrait). Needs Pillow.
#   python dev/combat/fgo_find.py                      # finds each servant's battle sprite on the FGO wiki → fgo_urls.json
#   (download each url into dev/combat/fgo_src/<id>.img — not committed)
#   PORTRAITS=public/assets/portraits python dev/combat/gen_sprites.py public/assets/sprites/gen [ids...]
# missing.json lists the servants without a hand-made sheet; sprite_overrides.json fixes head boxes / mist per servant.
# Natural proportions (the figure is scaled whole, 78 blocks from the top of the head to the feet), turned to face right.
# One sheet per servant: 7 cells of 384x256 in one row — 0 idle · 1-3 attack · 4 hit · 5 guard · 6 down. 2px blocks, hard alpha,
# a shared palette per servant, a dark outline, feet on y=240 (like the hand-made sheets).
import sys, os, json, math
from PIL import Image, ImageFilter, ImageEnhance, ImageDraw, ImageChops

D = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
ONLY = set(sys.argv[2:])
OV = json.load(open(os.path.join(D, 'sprite_overrides.json'), encoding='utf-8')) if os.path.exists(os.path.join(D, 'sprite_overrides.json')) else {}
PORTRAITS = os.path.join(D, '..', '..', '..', '..', '..', '..', '..', '..')  # unused
RIGHT = {'jeanne', 'astolfo', 'tamamo'}   # FGO sprites that already face right
BW, BH, FEET = 192, 128, 120          # cell in blocks; feet line in blocks (y=240 px)
R = 4                                  # work resolution: R px per block
FIG_H = 78                             # head top to feet, in blocks (the hand-made sprites are ~75)

def skin(p):
    r, g, b, a = p
    if a < 200 or r < 185: return False
    return 0.72 < g / r < 0.93 and 0.62 < b / r < 0.9 and g >= b - 6   # skin, not blonde hair (too little blue) nor silver (too grey)

def find_head(im, ov):
    """Head box (source px): an override, else a face-coloured blob just under the top of the figure on the body axis, else ~1/6.5 of the figure."""
    W, H = im.size; bb = im.getbbox()
    if 'head' in ov:
        x0, y0, x1, y1 = ov['head']; return (int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H))
    sc = 8; sm = im.resize((max(1, W // sc), max(1, H // sc)), Image.BILINEAR); px = sm.load(); w, h = sm.size
    op = lambda x, y: px[x, y][3] > 128
    y0 = int(h * 0.8); cols = [x for x in range(w) for y in range(y0, h) if op(x, y)]
    axis = sum(cols) / len(cols) if cols else w / 2
    fig = h; band = max(2, int(fig * 0.12))
    # the top of the figure near the axis (props far to the side do not count)
    top = next((y for y in range(h) if any(op(x, y) for x in range(max(0, int(axis - band)), min(w, int(axis + band))))), 0)
    hh = (h - top) / 6.2
    row = [x for y in range(top, min(h, int(top + hh))) for x in range(max(0, int(axis - band * 1.5)), min(w, int(axis + band * 1.5))) if op(x, y)]
    hx = sum(row) / len(row) if row else axis
    seen = set(); best = None
    for y in range(top, min(h, int(top + (h - top) * 0.45))):
        for x in range(max(0, int(hx - hh * 1.2)), min(w, int(hx + hh * 1.2))):
            if (x, y) in seen or not skin(px[x, y]): continue
            st = [(x, y)]; seen.add((x, y)); comp = []
            while st:
                cx, cy = st.pop(); comp.append((cx, cy))
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and skin(px[nx, ny]): seen.add((nx, ny)); st.append((nx, ny))
            if len(comp) < max(4, hh * hh * 0.08): continue
            xs = [c[0] for c in comp]; ys = [c[1] for c in comp]
            if max(xs) - min(xs) > hh * 1.3: continue
            if best is None or min(ys) < best[2]: best = (len(comp), min(xs), min(ys), max(xs), max(ys))   # the topmost face-sized blob
    if best:
        _, fx0, fy0, fx1, fy1 = best
        hd = (h - fy0) / 6.0                              # a head, from the face top to the feet being ~6 heads
        cx = (fx0 + min(fx1, fx0 + hd * 0.9)) / 2         # the face's own width (not the shoulders it may touch)
        return tuple(int(v * sc) for v in (cx - hd * 0.68, fy0 - hd * 0.5, cx + hd * 0.68, fy0 + hd * 0.78))
    return tuple(int(v * sc) for v in (hx - hh * 0.62, top, hx + hh * 0.62, top + hh * 1.05))

def chibi(src, ov):
    im = src.convert('RGBA'); W, H = im.size
    if ov.get('flip'): im = im.transpose(Image.FLIP_LEFT_RIGHT)
    if ov.get('alpha'): im.putalpha(im.split()[3].point(lambda v, t=ov['alpha']: 255 if v >= t else 0))   # drop a semi-transparent aura (mist)
    if 'crop' in ov: x0, y0, x1, y1 = ov['crop']; im = im.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H)))
    bb = im.getbbox(); im = im.crop(bb)
    if 'headSrc' in ov:   # a head box set by hand, in fractions of the source image as it is on the wiki (before the flip)
        x0, y0, x1, y1 = ov['headSrc']
        if ov.get('flip'): x0, x1 = 1 - x1, 1 - x0
        hb = (int(x0 * W) - bb[0], int(y0 * H) - bb[1], int(x1 * W) - bb[0], int(y1 * H) - bb[1])
    else: hb = find_head(im, ov.get('h', {}))
    hb = (max(0, hb[0]), max(0, hb[1]), min(im.size[0], hb[2]), min(im.size[1], hb[3]))
    hh = hb[3] - hb[1]; fig = im.size[1] - hb[1]; ax = (hb[0] + hb[2]) / 2; k = ov.get('reach', 0.42)
    cx0, cy0 = max(0, int(ax - fig * k)), max(0, int(hb[1] - hh * ov.get('above', 1.2)))
    im = im.crop((cx0, cy0, min(im.size[0], int(ax + fig * k)), im.size[1]))
    hb = (hb[0] - cx0, hb[1] - cy0, hb[2] - cx0, hb[3] - cy0)
    # natural proportions (no enlarged head): the figure from the top of its head to its feet is FIG_H blocks tall; props above the
    # head (raised weapons, flags) are kept but cut back by the crop above
    ax = (hb[0] + hb[2]) / 2
    s_ = FIG_H * R / max(1, im.size[1] - hb[1]) * ov.get('scale', 1)
    can = Image.new('RGBA', (BW * R, BH * R), (0, 0, 0, 0))
    fig = im.resize((max(1, int(im.size[0] * s_)), max(1, int(im.size[1] * s_))), Image.LANCZOS)
    fig = ImageEnhance.Contrast(fig.filter(ImageFilter.UnsharpMask(2, 120, 2))).enhance(1.1)
    can.paste(fig, (int(BW * R / 2 - ax * s_), int(FEET * R - im.size[1] * s_)), fig)
    return ImageEnhance.Color(can).enhance(1.18)

def from_portrait(src):
    """No battle sprite: the portrait's head and shoulders on a hooded cloak (a long dark robe drawn from the portrait's own colours)."""
    p = src.convert('RGBA'); W, H = p.size
    bust = p.crop((int(W * 0.12), 0, int(W * 0.88), int(H * 0.78)))
    bw = 26 * R; bust = bust.resize((bw, int(bust.size[1] * bw / bust.size[0])), Image.LANCZOS)
    m = Image.new('L', bust.size, 0); ImageDraw.Draw(m).ellipse((0, -bust.size[1] * 0.1, bust.size[0], bust.size[1] * 1.05), fill=255)
    bust.putalpha(ImageChops.multiply(bust.split()[3], m))
    cols = sorted(p.convert('RGB').resize((32, 32)).getcolors(1024), key=lambda c: sum(c[1]))[:40]
    dark = tuple(sum(c[1][k] * c[0] for c in cols) // sum(c[0] for c in cols) for k in range(3))
    can = Image.new('RGBA', (BW * R, BH * R), (0, 0, 0, 0)); d = ImageDraw.Draw(can); cx = BW * R // 2
    top = (FEET - FIG_H) * R; sh = top + int(bust.size[1] * 0.72)
    robe = [(cx - 10 * R, sh), (cx + 10 * R, sh), (cx + 17 * R, FEET * R - R), (cx + 6 * R, FEET * R), (cx - 6 * R, FEET * R), (cx - 17 * R, FEET * R - R)]
    d.polygon(robe, fill=dark + (255,))
    lite = tuple(min(255, v + 28) for v in dark); d.line([(cx - 2 * R, sh + 4 * R), (cx - 5 * R, FEET * R - 2 * R)], fill=lite + (255,), width=R)
    d.line([(cx + 4 * R, sh + 6 * R), (cx + 9 * R, FEET * R - 3 * R)], fill=lite + (255,), width=R)
    can.paste(bust, (cx - bw // 2, top), bust)
    return can

def frame(base, rot=0, dx=0, dy=0, sy=1.0, tint=None, dark=0, lying=False):
    """Transform the work-resolution figure about its feet; dx/dy in blocks."""
    im = base
    if sy != 1.0:
        w, h = im.size; s = im.resize((w, int(h * sy)), Image.LANCZOS); im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); im.paste(s, (0, int(FEET * R * (1 - sy))), s)   # squash toward the feet line
    if rot or lying:
        ang = 84 if lying else -rot
        im = im.rotate(ang, resample=Image.BICUBIC, center=(BW * R / 2, FEET * R), translate=(0, 0))
        if lying:   # lay it on the ground: shift so the lowest opaque row sits on the feet line
            bb = im.getbbox();
            if bb: im = ImageChops.offset(im, int(-(bb[0] + bb[2]) / 2 + BW * R / 2), FEET * R - bb[3])
    if dx or dy: im = ImageChops.offset(im, int(dx * R), int(dy * R))
    if tint:
        r, g, b, a = im.split(); t = Image.new('RGB', im.size, tint); rgb = Image.blend(Image.merge('RGB', (r, g, b)), t, 0.35); im = Image.merge('RGBA', (*rgb.split(), a))
    if dark:
        r, g, b, a = im.split(); rgb = ImageEnhance.Brightness(ImageEnhance.Color(Image.merge('RGB', (r, g, b))).enhance(0.6)).enhance(1 - dark); im = Image.merge('RGBA', (*rgb.split(), a))
    return im

def effect(im, kind):
    d = ImageDraw.Draw(im); c = BW * R // 2; bb = (c - 16 * R, (FEET - 78) * R, c + 16 * R, FEET * R)   # the chibi body, not its props
    if kind == 'slash':    # a white crescent in front of the figure
        x = bb[2] - 4 * R; y = bb[1] + (bb[3] - bb[1]) * 0.25; r = (bb[3] - bb[1]) * 0.45
        for w, c in ((6, (255, 236, 170, 255)), (3, (255, 255, 255, 255))):
            d.arc((x - r, y, x + r * 0.7, y + 2 * r), -70, 60, fill=c, width=w * R // 2)
    if kind == 'guard':    # a pale ward in front
        x = bb[2] + 1 * R; y0, y1 = bb[1] + (bb[3] - bb[1]) * 0.15, bb[3] - 2 * R
        for w, c in ((5, (120, 190, 255, 255)), (2, (225, 245, 255, 255))):
            d.arc((x - 10 * R, y0, x + 4 * R, y1), -65, 65, fill=c, width=w * R // 2)
    return im

def pixelize(frames):
    small = [f.resize((BW, BH), Image.LANCZOS) for f in frames]
    alphas = [s.split()[3].point(lambda v: 255 if v > 120 else 0) for s in small]
    # one palette for the whole sheet (from the idle frame + the effects)
    strip = Image.new('RGB', (BW * len(small), BH), (0, 0, 0))
    for i, (s, a) in enumerate(zip(small, alphas)): strip.paste(s.convert('RGB'), (i * BW, 0), a)
    pal = strip.quantize(colors=26, method=Image.MEDIANCUT, dither=Image.NONE)
    out = []
    for i, a in enumerate(alphas):
        q = pal.crop((i * BW, 0, (i + 1) * BW, BH)).convert('RGB')
        o = Image.new('RGBA', (BW, BH), (0, 0, 0, 0)); o.paste(q, mask=a)
        px = o.load(); edge = []
        for y in range(BH):
            for x in range(BW):
                if px[x, y][3]: continue
                if any(0 <= x + dx < BW and 0 <= y + dy < BH and px[x + dx, y + dy][3] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))): edge.append((x, y))
        for x, y in edge: px[x, y] = (34, 22, 44, 255)
        out.append(o.resize((BW * 2, BH * 2), Image.NEAREST))
    return out

def build(hid, src):
    ov = dict(OV.get(hid, {}))
    if 'flip' not in ov and not ov.get('portrait'): ov['flip'] = hid not in RIGHT   # FGO sprites face left; the game's sheets face right
    base = from_portrait(src) if ov.get('portrait') else chibi(src, ov)
    fr = [base,
          frame(base, rot=-7, dx=-3),
          effect(frame(base, rot=11, dx=7), 'slash'),
          frame(base, rot=5, dx=4),
          frame(base, rot=-10, dx=-4, tint=(255, 60, 60)),
          effect(frame(base, rot=-4, dx=-1, sy=0.94), 'guard'),
          frame(base, lying=True, dark=0.3)]
    cells = pixelize(fr)
    sheet = Image.new('RGBA', (384 * len(cells), 256), (0, 0, 0, 0))
    for i, c in enumerate(cells): sheet.paste(c, (i * 384, 0))
    sheet.save(os.path.join(OUT, hid + '.png'), optimize=True)
    return cells[0]

if __name__ == '__main__':
    miss = json.load(open(os.path.join(D, 'missing.json'), encoding='utf-8'))
    PORT = os.environ.get('PORTRAITS')
    done = []
    for h in miss:
        hid = h['id']
        if hid == 'lancelot': continue   # has a hand-made sheet (lancelot.png)
        if ONLY and hid not in ONLY: continue
        f = os.path.join(D, 'fgo_src', hid + '.img')
        if os.path.exists(f): src = Image.open(f)
        else: src = Image.open(os.path.join(PORT, hid + '.webp')); OV.setdefault(hid, {})['portrait'] = 1   # no FGO sprite: the game portrait
        try: build(hid, src); done.append(hid)
        except Exception as e: print(hid, 'ERR', e)
    print('built', len(done))

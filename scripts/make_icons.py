"""Generate deterministic 黑金品牌图标（store/icon-128.png 与 extension/icons/*）。"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
S = 4  # supersample
N = 128 * S

def lerp(a, b, t): return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

def gradient(w, h, c1, c2, diagonal=True):
    img = Image.new('RGB', (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = ((x / max(1, w - 1)) * 0.55 + (y / max(1, h - 1)) * 0.45) if diagonal else (y / max(1, h - 1))
            px[x, y] = lerp(c1, c2, t)
    return img

master = Image.new('RGBA', (N, N), (0, 0, 0, 0))

# Outer obsidian plate with a soft ambient shadow.
shadow = Image.new('RGBA', (N, N), (0, 0, 0, 0))
sd = ImageDraw.Draw(shadow)
sd.rounded_rectangle((26, 34, N - 26, N - 18), radius=104, fill=(0, 0, 0, 120))
shadow = shadow.filter(ImageFilter.GaussianBlur(18))
master.alpha_composite(shadow)

plate = Image.new('RGBA', (N, N), (0, 0, 0, 0))
plate_grad = gradient(N, N, (30, 38, 56), (8, 11, 18))
pmask = Image.new('L', (N, N), 0)
ImageDraw.Draw(pmask).rounded_rectangle((36, 28, N - 36, N - 40), radius=108, fill=255)
plate.paste(plate_grad, (0, 0), pmask)
pd = ImageDraw.Draw(plate)
pd.rounded_rectangle((36, 28, N - 36, N - 40), radius=108, outline=(232, 183, 100, 120), width=4)
master.alpha_composite(plate)

# Inner champagne-gold tile.
tile_box = (136, 128, N - 136, N - 140)
tile_grad = gradient(N, N, (250, 222, 162), (196, 132, 42))
tmask = Image.new('L', (N, N), 0)
ImageDraw.Draw(tmask).rounded_rectangle(tile_box, radius=84, fill=255)
tile = Image.new('RGBA', (N, N), (0, 0, 0, 0))
tile.paste(tile_grad, (0, 0), tmask)
td = ImageDraw.Draw(tile)
td.rounded_rectangle(tile_box, radius=84, outline=(255, 246, 222, 165), width=4)

# Subtle top-left highlight arc.
hi = Image.new('RGBA', (N, N), (0, 0, 0, 0))
hd = ImageDraw.Draw(hi)
hd.arc((tile_box[0] + 22, tile_box[1] + 22, tile_box[2] - 22, tile_box[3] - 22), 195, 292, fill=(255, 252, 240, 150), width=8)
hi = hi.filter(ImageFilter.GaussianBlur(3))
tile.alpha_composite(hi)
master.alpha_composite(tile)

# Serif “发” wordmark.
draw = ImageDraw.Draw(master)
font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Songti.ttc', 238, index=1)
ink = (27, 19, 7, 255)
bbox = draw.textbbox((0, 0), '发', font=font)
tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
# optical center slightly above geometric center
tx = N / 2 - tw / 2 - bbox[0]
ty = N / 2 - th / 2 - bbox[1] - 10
# soft dark shadow for depth
sh = Image.new('RGBA', (N, N), (0, 0, 0, 0))
ImageDraw.Draw(sh).text((tx + 4, ty + 8), '发', font=font, fill=(80, 44, 0, 110))
sh = sh.filter(ImageFilter.GaussianBlur(6))
master.alpha_composite(sh)
draw.text((tx, ty), '发', font=font, fill=ink)

master = master.resize((128, 128), Image.LANCZOS)
store = ROOT / 'store'
store.mkdir(exist_ok=True)
master.save(store / 'icon-128.png')
icons = ROOT / 'extension' / 'icons'
icons.mkdir(exist_ok=True)
for size in (16, 32, 48, 128):
    master.resize((size, size), Image.LANCZOS).save(icons / f'icon{size}.png')
print('wrote store/icon-128.png and extension/icons/icon{16,32,48,128}.png')

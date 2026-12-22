"""Compose 1280x800 Chrome Web Store screenshots from real v0.5 UI captures (/tmp/store_raw)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math

ROOT = Path(__file__).resolve().parents[1]
RAW = Path('/tmp/store_raw')
OUT = ROOT / 'store' / 'screenshots'
OUT.mkdir(parents=True, exist_ok=True)

SONG = '/System/Library/Fonts/Supplemental/Songti.ttc'
HEI = '/System/Library/Fonts/STHeiti Medium.ttc'
ARIAL = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
GOLD = (232, 183, 100)
IVORY = (245, 241, 232)
TEXT2 = (184, 191, 204)
MUTED = (126, 135, 153)

W, H = 1280, 800

def font(path, size, index=0):
    return ImageFont.truetype(path, size, index=index)

def tracked(draw, xy, text, fnt, fill, spacing=2.4):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += draw.textlength(ch, font=fnt) + spacing

def background():
    img = Image.new('RGB', (W, H), (7, 9, 15))
    # vertical + radial glows via numpy for smooth bands-free gradients
    import numpy as np
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    base = np.zeros((H, W, 3), np.float32)
    t = yy / H
    for i, (a, b) in enumerate(zip((8, 10, 16), (13, 17, 26))):
        base[..., i] = a + (b - a) * t
    def glow(cx, cy, rx, ry, color, strength):
        d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
        a = np.clip(1 - d, 0, 1) ** 2 * strength
        for i in range(3):
            base[..., i] += color[i] * a
    glow(1060, 90, 520, 380, (232, 183, 100), 0.18)
    glow(180, 760, 500, 360, (96, 120, 176), 0.10)
    glow(880, 700, 380, 280, (200, 140, 60), 0.05)
    # subtle vertical hairlines
    arr = np.clip(base, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr).convert('RGBA')
    lines = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lines)
    for x in (640, 660, 700, 1200):
        ld.line((x, 0, x, H), fill=(255, 255, 255, 7), width=1)
    for y in (0, H - 60):
        ld.line((0, y, W, y), fill=(255, 255, 255, 8), width=1)
    img.alpha_composite(lines)
    return img

def paste_panel(canvas, shot):
    # Raw capture is 960x1800 (@2x). Crop the top 800 CSS px (1600 device px) to match 480x800.
    shot = shot.convert('RGB').crop((0, 0, 960, 1600)).resize((456, 760), Image.LANCZOS)
    panel_w, panel_h = 484, 782
    px, py = 714, 9
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle((px + 4, py + 18, px + panel_w + 8, py + panel_h + 24), radius=32, fill=(0, 0, 0, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26))
    canvas.alpha_composite(shadow)
    panel = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    pd = ImageDraw.Draw(panel)
    pd.rounded_rectangle((px, py, px + panel_w, py + panel_h), radius=28, fill=(15, 20, 30, 255), outline=(232, 183, 100, 78), width=2)
    # Inner bezel highlight
    pd.rounded_rectangle((px + 3, py + 3, px + panel_w - 3, py + panel_h - 3), radius=25, outline=(255, 255, 255, 20), width=1)
    canvas.alpha_composite(panel)
    # Masked screenshot
    mask = Image.new('L', (456, 760), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 455, 759), radius=18, fill=255)
    canvas.paste(shot, (px + 14, py + 11), mask)
    # bezel outline over screenshot edge
    od = ImageDraw.Draw(canvas)
    od.rounded_rectangle((px + 14, py + 11, px + 14 + 455, py + 11 + 759), radius=18, outline=(255, 255, 255, 26), width=1)

def draw_text_block(canvas, eyebrow, title_lines, sub_lines, bullets, footer):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f_eye = font(ARIAL, 13)
    tracked(d, (88, 112), eyebrow, f_eye, GOLD, 2.6)
    d.rounded_rectangle((88, 146, 130, 149), radius=2, fill=GOLD)
    f_title = font(SONG, 58, index=1)
    y = 180
    for line in title_lines:
        d.text((86, y), line, font=f_title, fill=IVORY)
        y += 74
    y += 14
    f_sub = font(HEI, 19)
    for line in sub_lines:
        d.text((88, y), line, font=f_sub, fill=TEXT2)
        y += 33
    y += 30
    f_num = font(ARIAL, 14)
    f_bul = font(HEI, 18)
    for num, text in bullets:
        d.rounded_rectangle((88, y + 3, 118, y + 29), radius=7, fill=(232, 183, 100, 26), outline=(232, 183, 100, 110), width=1)
        nw = d.textlength(num, font=f_num)
        d.text((88 + (30 - nw) / 2, y + 8), num, font=f_num, fill=GOLD)
        d.text((132, y + 2), text, font=f_bul, fill=IVORY)
        y += 46
    f_foot = font(ARIAL, 11)
    tracked(d, (88, H - 62), footer, f_foot, MUTED, 2.2)
    # tiny gold dot ornament bottom-left
    d.ellipse((88, H - 28, 93, H - 23), fill=GOLD)
    canvas.alpha_composite(layer)

SLIDES = [
    ('01-pending-workbench.png', 'pending.png',
     'SOCIAL PUBLISH ASSISTANT · 0.6.0',
     ['把发布流程', '变成可控的', '人工交接'],
     ['本地优先的内容发布工作台：任务队列、人工交接、', '用户回执与证据留痕，都在一个 Chrome 侧栏里完成。'],
     [('01', '任务队列与四态流转，不自动发帖'),
      ('02', '任务包导入：JSON + 单张图片'),
      ('03', '适配健康只读检查，异常不绕过'),
      ('04', 'Orca / OpenCode / MCP：提案 + 受限单篇填入')],
     'CHROME SIDE PANEL · LOCAL-FIRST · ZERO NETWORK'),
    ('02-history-records.png', 'history.png',
     'RECORDS · EVIDENCE · AUDIT',
     ['每一次发布', '都有据可查'],
     ['人工回执、全文核对与平台页面状态分别记录；', '归档只进审计库、不删除回执，摘要导出不带正文。'],
     [('01', '记录筛选：平台 / 状态 / 关键词 / 日期'),
      ('02', '回执链接即时预检，不落库不改状态'),
      ('03', '冲突一键处理：草稿 / 已发布 / 归档'),
      ('04', '冲突审计包保留双方原始记录与日志')],
     'EVIDENCE FIRST · REDACTED BY DEFAULT'),
    ('03-health-bridge.png', 'settings_top.png',
     'ADAPTER HEALTH · LOCAL BRIDGE · 0.6.0',
     ['适配变化', '看得见，不硬闯'],
     ['只读检查小红书创作中心：页面类型、登录与风险提示、', '选择器命中与适配器版本，统一错误码贯穿界面与结果包。'],
     [('01', '适配器 xhs-dom-2 · 零写入健康检查'),
      ('02', '账号别名排序，引用中的账号不可删除'),
      ('03', '恢复前预检摘要，确认后才会写入'),
      ('04', '本地桥：提案 / 委托单篇填入，MCP 只读')],
     'READ-ONLY HEALTH CHECK · STRICT ERROR CODES'),
]

def main():
    bg = background()
    for out_name, raw_name, eyebrow, titles, subs, bullets, footer in SLIDES:
        canvas = bg.copy()
        paste_panel(canvas, Image.open(RAW / raw_name))
        draw_text_block(canvas, eyebrow, titles, subs, bullets, footer)
        path = OUT / out_name
        canvas.convert('RGB').save(path, optimize=True)
        print('wrote', path, canvas.size)

if __name__ == '__main__':
    main()

#!/usr/bin/env python3
# 딱도면 v1.0.2 — 확정 CAD 아이콘 3종(public/icons)을 Android 리소스로 변환한다.
#   · mipmap-*/ic_launcher.png          (레거시 아이콘)
#   · mipmap-*/ic_launcher_round.png    (둥근 아이콘, 원형 마스크)
#   · mipmap-*/ic_launcher_foreground.png (적응형 아이콘 전경 — 62% 세이프존 maskable 512 기준)
#   · drawable*/splash.png              (어두운 배경 + 아이콘 + 앱 이름)
# 사용: python3 scripts/make-android-icons.py   (Pillow 필요)
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'public', 'icons')
RES = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
FONT = os.path.join(ROOT, 'resource', 'fonts', 'NanumGothic-Regular.ttf')

BG = (11, 18, 32)          # #0B1220 — v1.0.1 앱 배경(네이비)과 같은 톤
ICON_BG = '#141C26'        # 적응형 아이콘 배경(62% 세이프존 아이콘 배경색과 통일 — v1.0.2)
INK = (232, 238, 246)
SUB = (124, 139, 161)

DENSITIES = {'mdpi': 1.0, 'hdpi': 1.5, 'xhdpi': 2.0, 'xxhdpi': 3.0, 'xxxhdpi': 4.0}

SPLASH = {
    'drawable': (480, 320),
    'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800),
    'drawable-port-xhdpi': (720, 1280), 'drawable-port-xxhdpi': (960, 1600),
    'drawable-port-xxxhdpi': (1280, 1920),
    'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480),
    'drawable-land-xhdpi': (1280, 720), 'drawable-land-xxhdpi': (1600, 960),
    'drawable-land-xxxhdpi': (1920, 1280),
}


def load(name):
    return Image.open(os.path.join(SRC, name)).convert('RGBA')


def round_mask(size):
    # 4배 슈퍼샘플링으로 가장자리 계단 제거
    big = size * 4
    mask = Image.new('L', (big, big), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big - 1, big - 1), fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def make_icons():
    icon = load('icon-512.png')
    # icon-maskable-512.png = 62% 세이프존 여백이 적용된 적응형 아이콘 소스(v1.0.2)
    maskable = load('icon-maskable-512.png')
    for dens, scale in DENSITIES.items():
        out = os.path.join(RES, f'mipmap-{dens}')
        os.makedirs(out, exist_ok=True)
        size = int(round(48 * scale))
        legacy = icon.resize((size, size), Image.LANCZOS)
        legacy.save(os.path.join(out, 'ic_launcher.png'), optimize=True)

        # 둥근 아이콘: 가장자리 CAD 배지가 원형 마스크에 잘리지 않게 86%로 살짝 줄여 배경 위에 얹는다
        rounded = Image.new('RGBA', (size, size), (16, 24, 35, 255))
        inner_size = int(round(size * 0.86))
        inner = icon.resize((inner_size, inner_size), Image.LANCZOS)
        off = (size - inner_size) // 2
        rounded.paste(inner, (off, off), inner)
        rounded.putalpha(round_mask(size))
        rounded.save(os.path.join(out, 'ic_launcher_round.png'), optimize=True)

        fg_size = int(round(108 * scale))
        # 적응형 전경: icon-maskable-512.png(62% 세이프존 여백 적용본)을 108dp 캔버스 전체에 그대로 깐다.
        fg = maskable.resize((fg_size, fg_size), Image.LANCZOS)
        fg.save(os.path.join(out, 'ic_launcher_foreground.png'), optimize=True)


def font(size):
    try:
        return ImageFont.truetype(FONT, size)
    except Exception:
        return ImageFont.load_default()


def make_splash():
    icon = load('icon-512.png')
    for folder, (w, h) in SPLASH.items():
        out = os.path.join(RES, folder)
        os.makedirs(out, exist_ok=True)
        img = Image.new('RGB', (w, h), BG)
        base = min(w, h)
        isz = int(base * 0.36)
        ico = icon.resize((isz, isz), Image.LANCZOS)
        # 둥근 모서리(레거시 아이콘과 동일한 느낌)
        round_ico = ico.copy()
        round_ico.putalpha(round_mask(isz))
        ix = (w - isz) // 2
        iy = int(h * 0.5 - isz * 0.62)
        img.paste(round_ico, (ix, iy), round_ico)

        draw = ImageDraw.Draw(img)
        title_size = max(18, int(base * 0.085))
        sub_size = max(10, int(base * 0.034))
        f_title = font(title_size)
        f_sub = font(sub_size)
        ty = iy + isz + int(base * 0.055)
        draw.text((w // 2, ty), '딱도면', font=f_title, fill=INK, anchor='ma')
        draw.text((w // 2, ty + int(title_size * 1.45)), 'DWG · DXF 도면 뷰어', font=f_sub, fill=SUB, anchor='ma')
        img.save(os.path.join(out, 'splash.png'), optimize=True)


def make_values():
    p = os.path.join(RES, 'values', 'ic_launcher_background.xml')
    with open(p, 'w', encoding='utf-8') as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
                f'    <color name="ic_launcher_background">{ICON_BG}</color>\n'
                f'    <color name="splash_background">#0B1220</color>\n'
                '</resources>\n')


if __name__ == '__main__':
    make_icons()
    make_splash()
    make_values()
    print('[make-android-icons] mipmap-* + adaptive foreground + splash + colors 완료')

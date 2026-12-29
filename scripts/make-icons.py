#!/usr/bin/env python3
"""딱도면 PWA 아이콘 생성 (외부 의존성 없이 Pillow만 사용).
- public/icons/icon-512.png
- public/icons/icon-192.png
- public/icons/icon-maskable-512.png
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "icons")
os.makedirs(OUT, exist_ok=True)

S = 4  # 슈퍼샘플 배율


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    W = size * S
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 배경
    bg = (11, 26, 43, 255) if not maskable else (11, 26, 43, 255)
    if maskable:
        d.rectangle([0, 0, W, W], fill=bg)
    else:
        r = int(W * 0.22)
        d.rounded_rectangle([0, 0, W - 1, W - 1], radius=r, fill=bg)

    # 도면 그리드
    grid = (29, 77, 106, 140)
    inset = W * (0.16 if maskable else 0.11)
    span = W - inset * 2
    step = span / 5
    for i in range(6):
        x = inset + i * step
        w = max(1, int(W * 0.006))
        d.line([(x, inset), (x, W - inset)], fill=grid, width=w)
        d.line([(inset, x), (W - inset, x)], fill=grid, width=w)

    # 테두리
    border = (56, 189, 248, 235)
    bw = max(2, int(W * 0.018))
    r2 = int(W * (0.13 if maskable else 0.05)) if not maskable else 0
    if maskable:
        m = W * 0.10
        d.rounded_rectangle([m, m, W - m, W - m], radius=int(W * 0.10), outline=border, width=bw)
    else:
        d.rounded_rectangle([bw, bw, W - 1 - bw, W - 1 - bw], radius=int(W * 0.2), outline=border, width=bw)

    # 배관 경로 (딱도면 로고 모티프)
    def P(x, y):
        # 0..1 좌표를 아이콘 안쪽(약 0.17~0.83)으로 매핑
        pad = W * (0.20 if maskable else 0.17)
        return (pad + x * (W - pad * 2), pad + y * (W - pad * 2))

    route = [P(0.0, 0.72), P(0.34, 0.72), P(0.34, 0.28), P(0.68, 0.28), P(0.68, 0.56), P(1.0, 0.56)]
    lw = int(W * 0.085)
    pipe = (125, 211, 252, 255)
    d.line(route, fill=pipe, width=lw, joint="curve")
    for x, y in route:
        rr = lw * 0.5
        d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=pipe)

    # 플랜지 포인트 (호박색)
    amber = (251, 191, 36, 255)
    for idx in (1, 2, 3, 4):
        x, y = route[idx]
        rr = int(W * 0.058)
        d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=amber)
        rr2 = int(W * 0.026)
        d.ellipse([x - rr2, y - rr2, x + rr2, y + rr2], fill=(15, 23, 42, 255))

    return img.resize((size, size), Image.LANCZOS)


icon512 = draw_icon(512)
icon512.save(os.path.join(OUT, "icon-512.png"), optimize=True)
draw_icon(192).save(os.path.join(OUT, "icon-192.png"), optimize=True)
draw_icon(512, maskable=True).save(os.path.join(OUT, "icon-maskable-512.png"), optimize=True)
print("icons written to", OUT)

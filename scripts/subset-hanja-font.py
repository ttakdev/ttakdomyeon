#!/usr/bin/env python3
"""딱도면 내장 한자(CJK) 대체 글꼴 생성 스크립트.

한글 글꼴 NanumGothic 에는 한자 글리프가 없어서 도면의 한자(對外秘, 機密, 圖面 ...)가
대체 문자 '?' 로 그려졌다. 그래서 재배포 가능한 OFL 글꼴 Noto Sans CJK KR Regular 에서
한국 도면에 쓰이는 한자(KS X 1001 한자 · CP949 로 인코딩되는 4,620자)와 부호를 추려
오프라인 PWA 에 함께 싣는 경량 대체 글꼴(resource/fonts/NotoSansCJKkr-Hanja-Regular.ttf,
약 1.5 MB)을 만든다.

사용법 (fontTools 필요):
    python3 scripts/subset-hanja-font.py /path/to/NotoSansCJKkr-Regular.ttf

원본 Noto Sans CJK KR 은 https://github.com/notofonts/noto-cjk (SIL OFL 1.1) 에서 받는다.
KS X 1001 밖의 한자(중국 간체·일본 전용 한자 등)는 이 글꼴에 없다 - 그런 문자는 지금처럼
대체 문자로 그려진다(한계는 README 참고).
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'resource', 'fonts', 'NotoSansCJKkr-Hanja-Regular.ttf')


def collect_codepoints():
    """CP949(euc-kr) 로 표현되는 U+3000..U+9FFF 의 모든 문자 (KS X 1001 부호·한글 호환 자모·한자)."""
    cps = []
    for cp in range(0x3000, 0xA000):
        try:
            chr(cp).encode('euc-kr')
        except UnicodeEncodeError:
            continue
        cps.append(cp)
    # 도면에서 자주 쓰는 기타 기호(이미 다른 글꼴에 있어도 무해)
    cps += [0x00B7, 0x00D7, 0x00F7, 0x2015, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x2103, 0x2116]
    return sorted(set(cps))


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    src = sys.argv[1]
    cps = collect_codepoints()
    opts = subset.Options()
    opts.layout_features = []
    opts.hinting = False
    opts.desubroutinize = True
    opts.notdef_outline = True
    opts.name_IDs = ['*']
    opts.drop_tables += ['DSIG', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'JSTF', 'MATH',
                         'hdmx', 'LTSH', 'VDMX', 'kern', 'gasp']
    font = subset.load_font(src, opts)
    sub = subset.Subsetter(options=opts)
    sub.populate(unicodes=cps)
    sub.subset(font)
    # 부분집합임을 이름표에 남긴다 (OFL 예약 글꼴 이름 'Source' 는 쓰지 않는다)
    name = font['name']
    for nid, value in [(1, 'Noto Sans CJK KR Hanja'), (4, 'Noto Sans CJK KR Hanja Regular'),
                       (6, 'NotoSansCJKkr-Hanja-Regular')]:
        name.setName(value, nid, 3, 1, 0x409)
        name.setName(value, nid, 1, 0, 0)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    subset.save_font(font, OUT, opts)
    t = TTFont(OUT)
    cmap = t.getBestCmap()
    missing = [c for c in '對外秘機密圖面大韓' if ord(c) not in cmap]
    print(f'[subset-hanja-font] {OUT} — {len(cmap)} 자, {os.path.getsize(OUT) / 1024 / 1024:.2f} MB'
          f', 확인 문자 누락 {missing}')


if __name__ == '__main__':
    main()

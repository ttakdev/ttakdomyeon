// 빌드/개발 전에 public/ 으로 복사해야 하는 정적 자산을 준비한다.
// - public/libredwg/ : @mlightcad/libredwg-web 의 Emscripten 글루 + WASM (GPL-3.0)
// - public/fonts/    : 한글(NanumGothic Regular) · 기호 보완(Liberation Sans) · 한자 대체(Noto Sans CJK KR
//                      한자 부분집합, KS X 1001) TTF + OFL 고지
// - public/samples/  : 내장 샘플 DXF (scripts/gen-sample-dxf.mjs 가 생성)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const pub = path.join(root, 'public')

function copy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
  const size = fs.statSync(dest).size
  console.log(`[prepare-assets] ${path.relative(root, dest)} (${(size / 1024).toFixed(0)} KB)`)
}

// 1) LibreDWG WASM
const libDir = path.join(root, 'node_modules', '@mlightcad', 'libredwg-web', 'wasm')
for (const f of ['libredwg-web.js', 'libredwg-web.wasm']) {
  const src = path.join(libDir, f)
  if (!fs.existsSync(src)) {
    console.error(`[prepare-assets] missing ${src}. 'npm install' 을 먼저 실행하세요.`)
    process.exit(1)
  }
  copy(src, path.join(pub, 'libredwg', f))
}

// 2) 폰트 + 라이선스
const fontsDir = path.join(pub, 'fonts')
fs.mkdirSync(fontsDir, { recursive: true })
for (const f of ['NanumGothic-Regular.ttf', 'LiberationSans-Regular.ttf', 'NotoSansCJKkr-Hanja-Regular.ttf']) {
  copy(path.join(root, 'resource', 'fonts', f), path.join(fontsDir, f))
}
// 예전 이름의 글꼴이 dist/ 에 남아 프리캐시 목록을 부풀리지 않게 치운다
for (const old of ['NanumGothic-Bold.ttf']) {
  fs.rmSync(path.join(fontsDir, old), { force: true })
  fs.rmSync(path.join(pub, 'licenses', 'OFL-NanumGothic-Bold.txt'), { force: true })
}
const ofl = fs.readFileSync(path.join(root, 'resource', 'licenses', 'OFL-1.1.txt'), 'utf8')
fs.mkdirSync(path.join(pub, 'licenses'), { recursive: true })
fs.writeFileSync(
  path.join(pub, 'licenses', 'OFL-NanumGothic.txt'),
  'NanumGothic (나눔고딕) — Copyright (c) 2011 NHN Corporation. All rights reserved. Font designed by Sandoll Communications Inc.\n' +
    'Licensed under the SIL Open Font License, Version 1.1.\n\n' +
    ofl
)
fs.writeFileSync(
  path.join(pub, 'licenses', 'OFL-NotoSansCJK.txt'),
  'Noto Sans CJK KR (NotoSansCJKkr-Hanja-Regular.ttf — 한자 부분집합: KS X 1001 한자·부호) —\n' +
    '© 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name \'Source\'.\n' +
    '이 부분집합은 scripts/subset-hanja-font.py 로 만들어졌으며 SIL Open Font License, Version 1.1 을 따릅니다.\n\n' +
    fs.readFileSync(path.join(root, 'resource', 'licenses', 'OFL-NotoSansCJK.txt'), 'utf8')
)
fs.writeFileSync(
  path.join(pub, 'licenses', 'OFL-LiberationSans.txt'),
  'Liberation Sans — Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine.\n' +
    'Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation.\n' +
    'Licensed under the SIL Open Font License, Version 1.1.\n\n' +
    ofl
)
console.log('[prepare-assets] OFL 고지 복사 완료')

// 3) 샘플 DXF 생성
execFileSync(process.execPath, [path.join(__dirname, 'gen-sample-dxf.mjs')], { stdio: 'inherit' })

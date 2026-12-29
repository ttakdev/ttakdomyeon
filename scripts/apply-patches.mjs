// node_modules/dxf-viewer(MPL-2.0)에 대한 지역 패치를 적용한다.
//
// 패치 내용은 patches/dxf-viewer-1.0.51/ 에 수정된 원본 파일 그대로 보관하고(사람이 검토 가능),
// 이 스크립트가 npm install 후·빌드 전에 node_modules 로 복사한다. 여러 번 실행해도 안전하다.
// - XCLIP(SPATIAL_FILTER) 파싱·클리핑, MINSERT, 텍스트 높이 0 폴백, GetStats, 미사용 블록 배치 정리
// - 사람이 읽는 unified diff: patches/dxf-viewer-1.0.51.diff
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkgDir = path.join(root, 'node_modules', 'dxf-viewer')
const patchRoot = path.join(root, 'patches', 'dxf-viewer-1.0.51')
const EXPECTED = '1.0.51'

if (!fs.existsSync(pkgDir)) {
  console.error('[apply-patches] node_modules/dxf-viewer 가 없습니다. 먼저 npm install 을 실행하세요.')
  process.exit(1)
}
const version = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version
if (version !== EXPECTED) {
  console.warn(`[apply-patches] dxf-viewer ${version} 감지 — 패치는 ${EXPECTED} 기준입니다. 패치를 건너뜁니다.`)
  process.exit(0)
}

function walk(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p))
    else out.push(p)
  }
  return out
}

let applied = 0
let unchanged = 0
for (const src of walk(path.join(patchRoot, 'src'))) {
  const rel = path.relative(patchRoot, src)
  const dst = path.join(pkgDir, rel)
  const patched = fs.readFileSync(src)
  const current = fs.existsSync(dst) ? fs.readFileSync(dst) : null
  if (current && current.equals(patched)) {
    unchanged++
    continue
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.writeFileSync(dst, patched)
  applied++
  console.log(`[apply-patches] patched ${rel}`)
}
console.log(`[apply-patches] dxf-viewer@${version}: ${applied} applied, ${unchanged} already up to date`)

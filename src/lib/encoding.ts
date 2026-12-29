/**
 * DXF 파일 인코딩 자동 판별.
 * - BOM이 있으면 그대로 사용
 * - UTF-8로 엄격하게 디코딩되는지 먼저 시도 (R2007+ DXF는 UTF-8)
 * - 실패하면 $DWGCODEPAGE 헤더(ANSI_949 → euc-kr 등)를 보고 고른다
 * - 그것도 없으면 한국 현장 기본값 euc-kr (CP949 상위 호환)
 */

export interface EncodingInfo {
  /** TextDecoder 라벨 */
  encoding: string
  /** 사람이 읽는 짧은 표기 */
  label: string
  /** 판별 근거 */
  reason: 'bom' | 'utf-8' | 'codepage' | 'fallback'
}

const CODEPAGE_MAP: Record<string, { encoding: string; label: string }> = {
  ANSI_949: { encoding: 'euc-kr', label: 'EUC-KR/CP949' },
  ANSI_936: { encoding: 'gbk', label: 'GBK' },
  ANSI_932: { encoding: 'shift_jis', label: 'Shift-JIS' },
  ANSI_950: { encoding: 'big5', label: 'Big5' },
  ANSI_1252: { encoding: 'windows-1252', label: 'Windows-1252' },
  ANSI_1250: { encoding: 'windows-1250', label: 'Windows-1250' },
  ANSI_1251: { encoding: 'windows-1251', label: 'Windows-1251' },
  ANSI_874: { encoding: 'windows-874', label: 'Windows-874' },
  ANSI_1253: { encoding: 'windows-1253', label: 'Windows-1253' },
  ANSI_1254: { encoding: 'windows-1254', label: 'Windows-1254' },
  ANSI_1255: { encoding: 'windows-1255', label: 'Windows-1255' },
  ANSI_1256: { encoding: 'windows-1256', label: 'Windows-1256' },
  ANSI_1257: { encoding: 'windows-1257', label: 'Windows-1257' },
  ANSI_1258: { encoding: 'windows-1258', label: 'Windows-1258' },
}

function tryDecode(bytes: Uint8Array, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

export function detectDxfEncoding(bytes: Uint8Array): EncodingInfo {
  // 1) BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: 'utf-8', label: 'UTF-8 (BOM)', reason: 'bom' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: 'utf-16le', label: 'UTF-16 LE', reason: 'bom' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: 'utf-16be', label: 'UTF-16 BE', reason: 'bom' }
  }

  // 2) 엄격한 UTF-8 시도
  if (tryDecode(bytes, 'utf-8') !== null) {
    return { encoding: 'utf-8', label: 'UTF-8', reason: 'utf-8' }
  }

  // 3) $DWGCODEPAGE 헤더 확인 (ASCII 영역만 보면 되므로 latin1로 읽는다)
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 64 * 1024)))
  const m = head.match(/\$DWGCODEPAGE\s*[\r\n]+\s*3\s*[\r\n]+\s*([A-Za-z0-9_]+)/)
  if (m) {
    const hit = CODEPAGE_MAP[m[1].toUpperCase()]
    if (hit) return { encoding: hit.encoding, label: hit.label, reason: 'codepage' }
  }

  // 4) 한국 현장 기본값
  return { encoding: 'euc-kr', label: 'EUC-KR/CP949', reason: 'fallback' }
}

/** DWG 파일 시그니처(첫 6바이트 "AC10xx") 확인 */
export function looksLikeDwg(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 6) return false
  const v = new Uint8Array(bytes, 0, 6)
  return v[0] === 0x41 && v[1] === 0x43 && v[2] === 0x31 && v[3] === 0x30 // "AC10"
}

/** DXF 파일이 ASCII DXF인지 가볍게 확인 ("0\nSECTION" 또는 "0\r\nSECTION") */
export function looksLikeAsciiDxf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 256))
  return /SECTION/.test(head)
}

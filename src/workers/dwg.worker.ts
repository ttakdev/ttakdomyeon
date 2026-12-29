/**
 * DWG → DXF 변환 전용 Web Worker (GNU LibreDWG WebAssembly)
 * 실제 DWG 바이트는 네트워크로 나가지 않는다. 워커 안에서만 WASM으로 변환한다.
 */
interface DwgRequest {
  id: number
  buffer: ArrayBuffer
  baseUrl: string
}

type GlueModule = {
  FS: {
    writeFile: (path: string, data: Uint8Array) => void
    readFile: (path: string) => Uint8Array
    unlink: (path: string) => void
    analyzePath: (path: string, force?: boolean) => { exists: boolean }
    stat: (path: string) => { size: number }
  }
  dwg_write_dxf: (inName: string, outName: string) => number
}

let libPromise: Promise<GlueModule> | null = null

function getLib(baseUrl: string): Promise<GlueModule> {
  if (!libPromise) {
    libPromise = (async () => {
      const glueUrl = new URL('libredwg/libredwg-web.js', baseUrl).href
      const wasmDir = new URL('libredwg/', baseUrl).href
      // public/libredwg/ 에 복사된 Emscripten 글루를 런타임에 불러온다 (번들에 포함하지 않음)
      const mod: { default?: unknown; createModule?: unknown } = await import(/* @vite-ignore */ glueUrl)
      const createModule = (mod.default ?? mod.createModule) as (args: {
        locateFile: (file: string) => string
      }) => Promise<GlueModule>
      return await createModule({ locateFile: (file: string) => wasmDir + file })
    })()
  }
  return libPromise
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<DwgRequest>) => void) | null
  postMessage: (msg: unknown, transfer?: Transferable[]) => void
}

ctx.onmessage = async (ev: MessageEvent<DwgRequest>) => {
  const { id, buffer, baseUrl } = ev.data
  const inName = `in_${id}.dwg`
  const outName = `out_${id}.dxf`
  try {
    const lib = await getLib(baseUrl)
    lib.FS.writeFile(inName, new Uint8Array(buffer))
    try {
      const code = lib.dwg_write_dxf(inName, outName)
      const exists = lib.FS.analyzePath(outName, false).exists
      const size = exists ? lib.FS.stat(outName).size : 0
      if (!exists || size < 32) {
        ctx.postMessage({
          id,
          ok: false,
          code,
          error: `LibreDWG가 DXF를 만들지 못했어요 (error code ${code}).`,
        })
        return
      }
      const out = lib.FS.readFile(outName)
      const copy = out.slice().buffer
      ctx.postMessage({ id, ok: true, dxf: copy, errorCode: code }, [copy])
    } finally {
      try {
        if (lib.FS.analyzePath(inName, false).exists) lib.FS.unlink(inName)
      } catch {
        /* 정리 실패는 무시 */
      }
      try {
        if (lib.FS.analyzePath(outName, false).exists) lib.FS.unlink(outName)
      } catch {
        /* 정리 실패는 무시 */
      }
    }
  } catch (err) {
    ctx.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

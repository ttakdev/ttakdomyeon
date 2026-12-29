import { useEffect, useRef, useState, type RefObject } from 'react'
import { DxfViewer } from 'dxf-viewer'
import * as THREE from 'three'
import type { Theme } from '../types'

export interface DxfViewerHandle {
  viewerRef: RefObject<DxfViewer | null>
  viewerReady: boolean
  messagesRef: RefObject<string[]>
}

/**
 * 렌더러의 픽셀 비율을 상한(cap) 안으로 맞춘다.
 * dxf-viewer는 생성 시 window.devicePixelRatio 를 그대로 쓰므로(모바일 DPR 3),
 * 수만 엔티티·135레이어 도면에서 WebGL 부하가 9배가 된다. 도면 크기에 맞춰 1.25~2 사이로 제한한다.
 */
export function setViewerPixelRatio(viewer: DxfViewer, cap: number): void {
  try {
    const renderer = viewer.GetRenderer()
    if (!renderer) return
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const ratio = Math.max(0.75, Math.min(dpr, cap))
    if (Math.abs(renderer.getPixelRatio() - ratio) < 1e-6) return
    renderer.setPixelRatio(ratio)
    const canvas = viewer.GetCanvas()
    const host = canvas.parentElement
    if (host && host.clientWidth > 0 && host.clientHeight > 0) {
      viewer.SetSize(Math.floor(host.clientWidth), Math.floor(host.clientHeight))
    } else {
      viewer.Render()
    }
  } catch {
    /* 렌더러 손실 등은 무시 */
  }
}

/**
 * DxfViewer 인스턴스를 컨테이너에 한 번만 만들고,
 * 테마(검정/흰색 배경)가 바뀌면 배경색을 즉시 바꾼다.
 */
export function useDxfViewer(containerRef: RefObject<HTMLDivElement | null>, theme: Theme): DxfViewerHandle {
  const viewerRef = useRef<DxfViewer | null>(null)
  const messagesRef = useRef<string[]>([])
  const [viewerReady, setViewerReady] = useState(false)
  const themeRef = useRef(theme)
  themeRef.current = theme

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const viewer = new DxfViewer(el, {
      autoResize: true,
      clearColor: new THREE.Color(themeRef.current === 'dark' ? '#000000' : '#ffffff'),
      antialias: true,
      colorCorrection: true,
      blackWhiteInversion: true,
      /* parsedDxf(거대한 JS 객체)를 워커→메인 스레드로 복사하지 않는다. 스냅·문자 인덱스는
       * 필요할 때 원본 DXF 바이트에서 src/lib/dxfScan.ts 로 지연 생성한다.
       */
      retainParsedDxf: false,
      preserveDrawingBuffer: false,
    })
    /* 모바일 DPR 3 원본 캔버스 크기를 2배 상한으로 낮춰 시작한다 */
    setViewerPixelRatio(viewer, 2)
    const onMessage = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string; level?: string }>).detail
      if (detail && detail.message && (detail.level === 'warn' || detail.level === 'error')) {
        messagesRef.current.push(detail.message)
      }
    }
    viewer.Subscribe('message', onMessage)
    viewerRef.current = viewer
    setViewerReady(true)

    return () => {
      try {
        viewer.Unsubscribe('message', onMessage)
        viewer.Destroy()
      } catch {
        /* 정리 중 오류는 무시 */
      }
      viewerRef.current = null
      setViewerReady(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !viewerReady) return
    try {
      viewer.SetClearColor(theme === 'dark' ? '#000000' : '#ffffff')
    } catch {
      /* 렌더러 손실 등은 무시 */
    }
  }, [theme, viewerReady])

  return { viewerRef, viewerReady, messagesRef }
}

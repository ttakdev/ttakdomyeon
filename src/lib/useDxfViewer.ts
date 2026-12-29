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
      retainParsedDxf: true,
      preserveDrawingBuffer: false,
    })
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

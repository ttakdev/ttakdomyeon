import { useEffect, type ReactNode } from 'react'
import { IconClose } from './Icons'

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
  testId?: string
  size?: 'normal' | 'small'
  layer?: number
  hideClose?: boolean
}

export function Modal({ title, onClose, children, testId, size = 'normal', layer, hideClose }: ModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="modal-backdrop"
      style={layer !== undefined ? { zIndex: layer } : undefined}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`modal-card${size === 'small' ? ' is-small' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          {!hideClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
              <IconClose width={18} height={18} />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

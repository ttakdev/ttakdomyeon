import { APP_NAME, APP_VERSION, FIELD_TIP_HANDLE, FIELD_TIP_NAME, FIELD_TIP_URL, GITHUB_REPO_URL, PRIVACY_URL } from '../config'
import type { DrawingMeta } from '../types'
import type { VaultStats } from '../lib/storage'
import { formatBytes } from '../lib/storage'
import { Modal } from './Modal'
import { PromoInfoCard } from './Promo'
import { IconExternal, IconLock, IconTrash } from './Icons'

interface InfoModalProps {
  open: boolean
  onClose: () => void
  meta: DrawingMeta | null
  onTtakOpen: () => void
  autoSave: boolean
  vaultStats: VaultStats
  onToggleAutoSave: (on: boolean) => void
  onClearVault: () => void
  /** v1.0.1: Android 앱 정보 시트 — 보관함(IndexedDB) 섹션 숨김 · 기기 내 실행 문구 · 개인정보처리방침 링크 */
  native?: boolean
}

const LICENSES: { name: string; license: string; note: string }[] = [
  { name: 'GNU LibreDWG · @mlightcad/libredwg-web 0.10.2', license: 'GPL-3.0', note: 'DWG 해석 (WebAssembly)' },
  { name: 'dxf-viewer 1.0.51', license: 'MPL-2.0', note: 'DXF 파싱 · WebGL 렌더링' },
  { name: 'three.js 0.188.0', license: 'MIT', note: '3D/WebGL 엔진' },
  { name: 'React 19', license: 'MIT', note: '사용자 화면' },
  { name: 'Nanum Gothic (Naver) · Liberation Sans', license: 'SIL OFL 1.1', note: '한글·기호 글꼴' },
]

export function InfoModal({ open, onClose, meta, onTtakOpen, autoSave, vaultStats, onToggleAutoSave, onClearVault, native }: InfoModalProps) {
  if (!open) return null
  return (
    <Modal title={`${APP_NAME} 정보`} onClose={onClose} testId="info-modal">
      <div className="info-body">
        <div className="info-privacy" data-testid="info-privacy">
          <span className="info-privacy-icon">
            <IconLock width={20} height={20} />
          </span>
          <div>
            <b>도면은 외부 서버로 전송되지 않고 기기 안에서만 열립니다.</b>
            <p>
              {native
                ? 'DWG 변환(LibreDWG WASM)과 DXF 렌더링(WebGL)이 모두 기기 안에서 실행돼요. 로그인·계정·도면 업로드가 없고, 광고·분석 도구도 넣지 않았습니다.'
                : 'DWG 변환(LibreDWG WASM)과 DXF 렌더링(WebGL)이 모두 브라우저 안에서 실행돼요. 로그인·계정·도면 업로드가 없고, 광고·분석 도구도 넣지 않았습니다.'}
            </p>
          </div>
        </div>

        <div className="info-grid">
          <div>
            <span>버전</span>
            <b>
              {APP_NAME} v{APP_VERSION}
            </b>
          </div>
          <div>
            <span>라이선스</span>
            <b>GPL-3.0</b>
          </div>
          <div>
            <span>작동 방식</span>
            <b>100% 기기 내 처리</b>
          </div>
        </div>

        {meta && (
          <div className="info-drawing" data-testid="info-drawing">
            <div className="info-section-title">지금 연 도면</div>
            <dl>
              <div>
                <dt>파일</dt>
                <dd>
                  {meta.fileName} <small>({meta.kind.toUpperCase()})</small>
                </dd>
              </div>
              <div>
                <dt>엔티티 / 문자</dt>
                <dd>
                  {meta.entityCount}개 / {meta.textCount}개
                </dd>
              </div>
              <div>
                <dt>인코딩 / 버전</dt>
                <dd>
                  {meta.encoding} / {meta.acadver ?? '알 수 없음'}
                </dd>
              </div>
              {meta.dwgToDxfMs !== undefined && (
                <div>
                  <dt>DWG → DXF 변환</dt>
                  <dd>{meta.dwgToDxfMs} ms</dd>
                </div>
              )}
            </dl>
          </div>
        )}

        {!native && (
          <>
        <div className="info-section-title">이 기기 보관함 (IndexedDB · 서버 전송 0)</div>
        <div className="info-vault" data-testid="info-vault">
          <div className="vault-setting-row">
            <div>
              <b>이 기기 자동 저장</b>
              <span>
                연 도면을 이 브라우저에만 저장해요 · 최대 {vaultStats.maxCount}개 · 총 {formatBytes(vaultStats.maxTotalBytes)} · 파일당{' '}
                {formatBytes(vaultStats.maxFileBytes)}
              </span>
            </div>
            <label className="vault-switch">
              <input
                type="checkbox"
                checked={autoSave}
                onChange={(e) => onToggleAutoSave(e.target.checked)}
                aria-label="이 기기 자동 저장"
                data-testid="autosave-toggle"
              />
              <span className="switch" aria-hidden>
                <span className="switch-knob" />
              </span>
            </label>
          </div>
          <div className="vault-stats-line" data-testid="info-vault-stats">
            저장 중 <b>{vaultStats.count}개 · {formatBytes(vaultStats.totalBytes)}</b>{' '}
            <span>
              / 최대 {vaultStats.maxCount}개 · {formatBytes(vaultStats.maxTotalBytes)}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-danger-ghost btn-block"
            onClick={onClearVault}
            disabled={vaultStats.count === 0}
            data-testid="info-vault-clear"
          >
            <IconTrash width={15} height={15} />
            저장된 파일 모두 지우기
          </button>
          <p className="vault-warn">서버로 전송되지 않으며 브라우저 사이트 데이터를 지우면 함께 삭제됩니다.</p>
          <p className="vault-warn" data-testid="vault-large-note">
            대형 도면 안내: 30MB 이상~100MB급 DWG는 브라우저 WASM 변환 특성상 DXF 텍스트가 2~4배로 커져 모바일 브라우저
            메모리가 부족할 수 있어요. 실제 현장 대형 DWG는 기기 실측이 필요합니다.
          </p>
        </div>
          </>
        )}

        <div className="info-section-title">함께 쓰면 좋은 앱</div>
        <PromoInfoCard onOpen={onTtakOpen} />
        <a
          className="btn btn-ghost btn-block info-fieldtip-link"
          href={FIELD_TIP_URL}
          target="_blank"
          rel="noreferrer noopener"
          data-testid="info-fieldtip-link"
        >
          <IconExternal width={15} height={15} />
          {FIELD_TIP_NAME} 유튜브 · {FIELD_TIP_HANDLE}
        </a>
        {native && (
          <a
            className="btn btn-ghost btn-block info-fieldtip-link"
            href={PRIVACY_URL}
            target="_blank"
            rel="noreferrer noopener"
            data-testid="info-privacy-link"
          >
            <IconLock width={15} height={15} />
            개인정보처리방침
          </a>
        )}

        <div className="info-section-title">오픈소스 라이선스 고지</div>
        <ul className="license-list" data-testid="license-list">
          <li>
            <b>{APP_NAME}</b>
            <span>GPL-3.0 · 이 앱의 전체 소스 코드도 같은 라이선스로 공개됩니다</span>
          </li>
          {LICENSES.map((l) => (
            <li key={l.name}>
              <b>{l.name}</b>
              <span>
                {l.license} · {l.note}
              </span>
            </li>
          ))}
        </ul>
        <p className="license-note">
          GNU LibreDWG는 자유 소프트웨어입니다. 이 앱은 GPL-3.0 조건에 따라 소스 코드와 함께 배포되며, 라이선스 전문은 저장소의
          LICENSE · THIRD-PARTY-NOTICES.md에서 확인할 수 있어요.
        </p>

        <div className="info-links">
          {GITHUB_REPO_URL ? (
            <a className="btn btn-ghost btn-block" href={GITHUB_REPO_URL} target="_blank" rel="noreferrer noopener">
              <IconExternal width={15} height={15} />
              소스 코드 보기 (GitHub)
            </a>
          ) : (
            <span className="btn btn-ghost btn-block is-disabled" aria-disabled="true" title="저장소 공개 후 링크가 열립니다" data-testid="github-placeholder">
              <IconExternal width={15} height={15} />
              소스 코드 (GitHub 공개 준비 중)
            </span>
          )}
          <div className="info-footnote">© 2026 ttakdev · 광고 없음 · 무로그인 · 오프라인 우선</div>
        </div>
      </div>
    </Modal>
  )
}

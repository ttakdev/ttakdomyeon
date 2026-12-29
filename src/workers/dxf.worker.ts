// dxf-viewer의 DXF 파싱/지오메트리 준비를 메인 스레드 밖에서 실행하는 워커.
// 이 파일의 최상단에서 SetupWorker()만 호출하고 아무것도 하지 않는다 (dxf-viewer 요구사항).
import { DxfViewer } from 'dxf-viewer'

DxfViewer.SetupWorker()


import * as helpers from "../ParseHelpers.js"

/** ACAD_TABLE — AutoCAD 표 엔티티.
 *
 * 표는 두 갈래로 그릴 수 있다:
 *  - 그룹 2 의 익명 블록(*T1 …) 안에 표 테두리 선과 셀 문자(LINE · MTEXT/TEXT)가 미리 그려져
 *    있는 경우 → 블록 참조처럼 배치한다(DxfScene._DecomposeAcadTable).
 *  - 블록이 없거나 비어 있는 DXF 도 있다 → 헤더의 행/열 수(91/92), 행 높이(141), 열 너비(142)와
 *    셀 문자(302 · 300 · 1/2/3)로 DxfScene 이 테두리와 글자를 합성한다.
 *
 * 셀 레코드는 그룹 171(셀 종류: 1=문자, 2=블록)로 시작해 304(ACVALUE_END)로 끝난다. LibreDWG 는
 * 셀 문자열을 300(과 짧은 1)에, AutoCAD 2007+ DXF 는 302 에 쓴다(ezdxf 의 read_acad_table_content
 * 와 같은 규칙: 302 → 300 → 1/2/3 순서로 비어 있지 않은 값을 쓴다).
 */
export default function EntityParser() {}

EntityParser.ForEntityName = "ACAD_TABLE"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    var entity = {type: curr.value, cells: []}
    var cell = null
    var chunks = []

    var flushCell = function() {
        if (cell !== null) {
            cell.text = cell.text302 || cell.text300 || chunks.join("")
            delete cell.text302
            delete cell.text300
            entity.cells.push(cell)
        }
        cell = null
        chunks = []
    }

    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }
        switch (curr.code) {
        case 1:
            if (cell !== null) {
                /* 짧은 셀 문자열 또는 250자 청크의 마지막 조각. */
                chunks.push(curr.value)
            } else if (entity.text === undefined) {
                /* AutoCAD 표 엔티티의 override 문자열(흔치 않다). */
                entity.text = curr.value
            }
            break
        case 2:
            if (cell !== null) {
                /* R2004 형식: 셀 문자열 250자 청크(또는 BricsCAD 의 3 그룹). */
                chunks.push(curr.value)
            } else if (entity.blockName === undefined) {
                /* AcDbBlockReference: 표가 미리 그려진 익명 블록 이름 (*T1 …). */
                entity.blockName = curr.value
            }
            break
        case 3:
            if (cell !== null) {
                chunks.push(curr.value)
            }
            break
        case 10:
            entity.position = helpers.parsePoint(scanner)
            break
        case 11:
            /* 표의 가로 방향 벡터 (AcDbTable). */
            entity.direction = helpers.parsePoint(scanner)
            break
        case 210:
            entity.extrusionDirection = helpers.parsePoint(scanner)
            break
        case 90:
            if (entity.tableValue === undefined) {
                entity.tableValue = curr.value
            }
            break
        case 91:
            /* 헤더의 첫 91 만 행 수다. 셀 레코드 안의 91 은 override 플래그. */
            if (entity.rowCount === undefined) {
                entity.rowCount = curr.value
            }
            break
        case 92:
            /* 헤더의 첫 92 만 열 수다. 셀 레코드 안의 92 는 extended cell flags. */
            if (entity.columnCount === undefined) {
                entity.columnCount = curr.value
            }
            break
        case 141:
            if (cell === null) {
                if (entity.rowHeights === undefined) entity.rowHeights = []
                entity.rowHeights.push(curr.value)
            }
            break
        case 142:
            if (cell === null) {
                if (entity.columnWidths === undefined) entity.columnWidths = []
                entity.columnWidths.push(curr.value)
            }
            break
        case 140:
            if (cell !== null) cell.textHeight = curr.value
            break
        case 170:
            if (cell !== null) cell.alignment = curr.value
            break
        case 171:
            /* 새 셀 레코드 시작 (셀 종류). */
            flushCell()
            cell = {type: curr.value}
            break
        case 300:
            if (cell !== null) cell.text300 = curr.value
            break
        case 301:
            /* CELL_VALUE 표식. 셀 구분이 없는 파일이면 여기서 셀을 연다. */
            if (cell === null) cell = {type: 1}
            break
        case 302:
            if (cell !== null) cell.text302 = curr.value
            break
        case 304:
            /* ACVALUE_END — 셀 레코드 끝. */
            flushCell()
            break
        default:
            helpers.checkCommonEntityProperties(entity, curr, scanner)
            break
        }
        curr = scanner.next()
    }
    flushCell()
    if (entity.cells.length === 0) {
        delete entity.cells
    }
    return entity
}

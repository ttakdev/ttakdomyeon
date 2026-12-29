import * as helpers from "../ParseHelpers.js"

export default function EntityParser() {}

EntityParser.ForEntityName = "WIPEOUT"

/** WIPEOUT (v2.6): same subclass as IMAGE (AcDbRasterImage) - an insertion point, the U/V
 * vectors of one pixel, an image size, and the clip boundary polygon in image pixel coordinates
 * (groups 14/24) whose count follows in group 91. The scene fills that polygon with the drawing
 * background color (see DxfScene._DecomposeWipeout).
 */
EntityParser.prototype.parseEntity = function(scanner, curr) {
    var entity = {type: curr.value, boundaryPoints: []}
    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }
        switch (curr.code) {
        case 10: // Insertion point (WCS)
            entity.insertionPoint = helpers.parsePoint(scanner)
            break
        case 11: // U-vector of a single pixel (WCS)
            entity.uVector = helpers.parsePoint(scanner)
            break
        case 12: // V-vector of a single pixel (WCS)
            entity.vVector = helpers.parsePoint(scanner)
            break
        case 13: // Image size in pixels (U, V)
            entity.imageSize = helpers.parsePoint(scanner)
            break
        case 70: // Display properties
            entity.displayFlags = curr.value
            break
        case 71: // Clip boundary type: 1 rectangular, 2 polygonal
            entity.clipBoundaryType = curr.value
            break
        case 91: // Number of clip boundary vertices that follow
            entity.boundaryCount = curr.value
            break
        case 14: // Clip boundary vertex (image pixel coordinates)
            entity.boundaryPoints.push(helpers.parsePoint(scanner))
            break
        case 280: // Clipping state
            entity.clippingState = curr.value
            break
        case 340:
            entity.imagedefHandle = curr.value
            break
        case 360:
            entity.imagedefReactorHandle = curr.value
            break
        case 100:
            break
        default:
            helpers.checkCommonEntityProperties(entity, curr, scanner)
            break
        }
        curr = scanner.next()
    }
    return entity
}

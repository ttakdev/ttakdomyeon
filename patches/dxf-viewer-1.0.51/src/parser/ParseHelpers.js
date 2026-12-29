import AUTO_CAD_COLOR_INDEX from "./AutoCadColorIndex.js"
import ExtendedDataParser from "./ExtendedDataParser.js"

/**
 * Returns the truecolor value of the given AutoCad color index value
 * @returns {Number} truecolor value as a number
 */
export function getAcadColor(index) {
    return AUTO_CAD_COLOR_INDEX[index]
}

/**
 * Parses the 2D or 3D coordinate, vector, or point. When complete,
 * the scanner remains on the last group of the coordinate.
 * @param {*} scanner
 */
export function parsePoint(scanner) {
    var point = {}

    // Reread group for the first coordinate
    scanner.rewind()
    var curr = scanner.next()

    var code = curr.code
    point.x = curr.value

    code += 10
    curr = scanner.next()
    if (curr.code !== code) {
        throw new Error("Expected code for point value to be " + code +
        " but got " + curr.code + ".")
    }
    point.y = curr.value

    code += 10
    curr = scanner.next()
    if (curr.code !== code) {
        // Only the x and y are specified. Don't read z.
        scanner.rewind() // Let the calling code advance off the point
        return point
    }
    point.z = curr.value

    return point
}

/** Some entities may contain embedded object which is started by group 101. All the rest data until
 * end of entity should not be interpreted as entity attributes. There is no documentation for this
 * feature.
 * @param {object} scanner DxfArrayScanner positioned at the group to skip.
 */
export function skipEmbeddedObject(scanner) {
    /* Ensure proper start group. */
    scanner.rewind()
    let curr = scanner.next()
    if (curr.code !== 101) {
        throw new Error("Bad call for skipEmbeddedObject()")
    }
    do {
        curr = scanner.next()
    } while (curr.code !== 0)
    scanner.rewind()
}

/**
 * Attempts to parse codes common to all entities. Returns true if the group
 * was handled by this function.
 * @param {*} entity - the entity currently being parsed
 * @param {*} curr - the current group being parsed
 */
export function checkCommonEntityProperties(entity, curr, scanner) {
    let xdataParser = null
    while (curr.code >= 1000) {
        if (xdataParser == null) {
            xdataParser = new ExtendedDataParser()
        }
        if (xdataParser.Feed(curr)) {
            xdataParser.Finish(entity)
            xdataParser = null
        } else {
            curr = scanner.next()
        }
    }
    if (xdataParser) {
        xdataParser.Finish(entity)
        /* Groups following XDATA should be parsed on next iteration. */
        scanner.rewind()
        return true
    }

    switch (curr.code) {
    case 0:
        entity.type = curr.value
        break
    case 5:
        entity.handle = curr.value
        break
    case 6:
        entity.lineType = curr.value
        break
    case 8: // Layer name
        entity.layer = curr.value
        break
    case 48:
        entity.lineTypeScale = curr.value
        break
    case 60: // Object visibility: 1 = invisible (hidden whatever the layer state is)
        entity.invisible = !!curr.value
        entity.hidden = entity.hidden || entity.invisible
        break
    case 102: {
        /* XCLIP: an INSERT (or any entity) points at its extension dictionary through
         * {ACAD_XDICTIONARY 360 <handle> }, where ACAD_FILTER -> SPATIAL holds the clip. Keep
         * the handle so DxfScene can resolve the SPATIAL_FILTER object (see _BuildClipMap).
         */
        const v = String(curr.value).trim()
        if (v === "{ACAD_XDICTIONARY") {
            entity._expectXdictionary = true
        } else if (entity._expectXdictionary === true) {
            entity._expectXdictionary = false
        }
        break
    }
    case 360:
        if (entity._expectXdictionary === true) {
            entity.xdicHandle = String(curr.value).trim().toUpperCase()
            entity._expectXdictionary = false
            break
        }
        return false
    case 62: // Acad Index Color. 0 inherits ByBlock. 256 inherits ByLayer. Default is bylayer
        entity.colorIndex = curr.value
        entity.color = getAcadColor(Math.abs(curr.value))
        break
    case 67:
        entity.inPaperSpace = curr.value !== 0
        break
    case 100:
        //ignore
        break
    case 330:
        entity.ownerHandle = curr.value
        break
    case 347:
        entity.materialObjectHandle = curr.value
        break
    case 370:
        //From https://www.woutware.com/Forum/Topic/955/lineweight?returnUrl=%2FForum%2FUserPosts%3FuserId%3D478262319
        // An integer representing 100th of mm, must be one of the following values:
        // 0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158,
        // 200, 211. -3 = STANDARD, -2 = BYLAYER, -1 = BYBLOCK
        entity.lineweight = curr.value
        break
    case 420: // TrueColor Color
        // The high byte is a color method marker - 0xC2 means the low 24 bits are an RGB
        // value - but files also write a bare RGB value with no marker at all. Both forms
        // occur in the wild and both mean RGB, so keep the low 24 bits either way. Leaving
        // the marker in place splits render batches, because the same visible color reached
        // through group 62 and through here yields two different batching keys.
        entity.color = curr.value & 0xffffff
        /* TrueColor overrides the ACI value of group 62 (which may be 0 (ByBlock) or 256
         * (ByLayer) at the same time). Keep it separately so _GetEntityColor can let it win.
         */
        entity.trueColor = curr.value & 0xffffff
        break
    default:
        return false
    }
    return true
}

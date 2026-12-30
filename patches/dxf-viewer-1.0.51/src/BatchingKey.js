/** Key for render batches. */
export class BatchingKey {
    /**
     * Components order matters for lookup by prefix.
     * @param {?String} layerName Layer name, null if not bound to a layer (e.g. block definition
     *  without layer specified).
     * @param {?String} blockName Block name if applicable. If specified and geometryType is not
     *  BLOCK_INSTANCE, the batch is part of block definition. Otherwise it is block instance.
     * @param {?number} geometryType One of BatchingKey.GeometryType.
     * @param {number} color Color ARGB value.
     * @param {?number} lineType Line type ID, null for non-lines. Zero is default type (solid
     *  line).
     * @param {boolean} [isText] True for glyph geometry (TEXT / MTEXT / ATTRIB / dimension text).
     *  Text batches are kept apart from other triangles so the viewer can draw them last, on top
     *  of lines, hatches and solids.
     * @param {boolean} [isMask] True for a background mask fill (MTEXT background fill, WIPEOUT):
     *  a polygon filled with the drawing background (or the mask color) that is drawn above line
     *  work and below text, hiding what lies behind the label (v2.6). Its color is not corrected
     *  against the background.
     * @param {number} [ribbon] Thin-line stand-in for wide polylines (v2.12): 0 = ordinary
     *  geometry, 1 = thick ribbon mesh of a wide LWPOLYLINE/POLYLINE (constant or variable
     *  width), 2 = hairline centre line emitted next to the ribbon so the viewer can switch
     *  between them instantly ("얇은 선" ON shows 2 and hides 1, OFF the other way round).
     */
    constructor(layerName, blockName, geometryType, color, lineType, isText = false, isMask = false, ribbon = 0) {
        this.layerName = layerName ?? null
        this.blockName = blockName ?? null
        this.geometryType = geometryType ?? null
        this.color = color
        this.lineType = lineType ?? null
        this.isText = !!isText
        this.isMask = !!isMask
        this.ribbon = ribbon | 0
    }

    /** Comparator function. Fields lexical order corresponds to the constructor arguments order.
     * Null values are always first.
     */
    Compare(other) {
        let c = CompareValues(this.layerName, other.layerName)
        if (c !== 0) {
            return c
        }
        c = CompareValues(this.blockName, other.blockName)
        if (c !== 0) {
            return c
        }
        c = CompareValues(this.geometryType, other.geometryType)
        if (c !== 0) {
            return c
        }
        c = CompareValues(this.color, other.color)
        if (c !== 0) {
            return c
        }
        c = CompareValues(this.lineType, other.lineType)
        if (c !== 0) {
            return c
        }
        /* Geometry (0) before text (1). */
        c = CompareValues(this.isText ? 1 : 0, other.isText ? 1 : 0)
        if (c !== 0) {
            return c
        }
        /* Plain fills before background masks of the same color/type. */
        c = CompareValues(this.isMask ? 1 : 0, other.isMask ? 1 : 0)
        if (c !== 0) {
            return c
        }
        /* v2.12: ordinary geometry, thick ribbon (1) and its thin centre line (2) apart. */
        return CompareValues(this.ribbon | 0, other.ribbon | 0)
    }

    IsIndexed() {
        return this.geometryType === BatchingKey.GeometryType.INDEXED_LINES ||
               this.geometryType === BatchingKey.GeometryType.INDEXED_TRIANGLES
    }

    IsInstanced() {
        return this.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE ||
               this.geometryType === BatchingKey.GeometryType.POINT_INSTANCE
    }
}

BatchingKey.GeometryType = Object.freeze({
    POINTS: 0,
    LINES: 1,
    INDEXED_LINES: 2,
    TRIANGLES: 3,
    INDEXED_TRIANGLES: 4,
    BLOCK_INSTANCE: 5,
    /** Shaped point instances. */
    POINT_INSTANCE: 6
})

/** Comparator function for arbitrary types. Null is always first. This is used just to make some
 * ordering for keys in tree structures, so no locale-aware string comparison.
 */
export function CompareValues(v1, v2) {
    if (v1 === null) {
        if (v2 === null) {
            return 0
        }
        return -1
    }
    if (v2 === null) {
        return 1
    }
    if (v1 < v2) {
        return -1
    }
    if (v1 > v2) {
        return 1
    }
    return 0
}

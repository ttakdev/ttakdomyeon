/** Key for materials. */
import {BatchingKey, CompareValues} from "./BatchingKey.js"

export class MaterialKey {
    /**
     * @param {Number} instanceType One of InstanceType values.
     * @param {?number} geometryType One of BatchingKey.GeometryType.
     * @param {number} color Color RGB value as the drawing specifies it, before the contrast
     *  correction against the background color is applied.
     * @param {?number} lineType Line type ID, null for non-lines. Zero is default type (solid
     *  line).
     * @param {boolean} [isMask] True for a background mask fill material (v2.6): its color is not
     *  contrast corrected and follows the drawing background when it is ColorCode.BACKGROUND, so
     *  it must not share an entry with a plain entity material of the same color.
     */
    constructor(instanceType, geometryType, color, lineType, isMask = false) {
        this.instanceType = instanceType
        this.geometryType = geometryType ?? null
        this.color = color
        this.lineType = lineType ?? null
        this.isMask = !!isMask
    }

    /** Comparator function. Fields lexical order corresponds to the constructor arguments order.
     * Null values are always first.
     */
    Compare(other) {
        let c = CompareValues(this.instanceType, other.instanceType)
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
        return CompareValues(this.isMask ? 1 : 0, other.isMask ? 1 : 0)
    }
}

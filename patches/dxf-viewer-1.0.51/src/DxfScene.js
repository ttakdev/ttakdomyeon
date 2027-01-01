import {DynamicBuffer, NativeType} from "./DynamicBuffer.js"
import {BatchingKey} from "./BatchingKey.js"
import {Matrix3, Vector2, Vector3} from "three"
import {MatrixRotateCW, MatrixScale, MatrixTranslate} from "./math/utils.js"
import {OcsBasis, OcsToWcsMatrix, WcsToOcs} from "./math/Ocs.js"
import {TextRenderer, ParseSpecialChars, HAlign, VAlign} from "./TextRenderer.js"
import {DefaultTextOptions} from "./TextRendererOptions.js"
import {RBTree} from "./RBTree.js"
import {MTextFormatParser} from "./MTextFormatParser.js"
import dimStyleCodes from "./parser/DimStyleCodes.js"
import {LinearDimension} from "./LinearDimension.js"
import colorTable from "./parser/AutoCadColorIndex.js"
import {HatchCalculator, HatchStyle} from "./HatchCalculator.js"
import {LookupPattern, Pattern} from "./Pattern.js"
import "./patterns/index.js"
import earcut from "earcut"


/** Use 16-bit indices for indexed geometry. */
const INDEXED_CHUNK_SIZE = 0x10000
/** Arc angle for tessellating point circle shape. */
const POINT_CIRCLE_TESSELLATION_ANGLE = 15 * Math.PI / 180
const POINT_SHAPE_BLOCK_NAME = "__point_shape"
/** Flatten a block if its total vertices count in all instances is less than this value. */
const BLOCK_FLATTENING_VERTICES_THRESHOLD = 1024
/** Number of subdivisions per spline point. */
const SPLINE_SUBDIVISION = 4
/** Limit hatch lines number to some reasonable value to mitigate hanging and out-of-memory issues
 * on bad files.
 */
const MAX_HATCH_LINES = 20000
/** Limit hatch segments number per line to some reasonable value to mitigate hanging and
 * out-of-memory issues on bad files.
 */
const MAX_HATCH_SEGMENTS = 20000
/** Widest rim (as a share of one line's text height) of the MTEXT background mask around the
 * laid-out text box (v1.0.3). The DXF box scale (group 45) still tightens it; this caps it so a
 * mask hugs the letters instead of hiding the line work around the label.
 */
const MTEXT_MASK_PAD_RATIO = 0.08


/** Default values for system variables. Entry may be either value or function to call for obtaining
 * a value, the function `this` argument is DxfScene.
 */
const DEFAULT_VARS = {
    /* https://knowledge.autodesk.com/support/autocad/learn-explore/caas/CloudHelp/cloudhelp/2016/ENU/AutoCAD-Core/files/GUID-A17A69D7-25EF-4F57-B4EB-D53A56AB909C-htm.html */
    DIMTXT: function() {
        //XXX should select value for imperial or metric units
        return 2.5 //XXX 0.18 for imperial
    },
    DIMASZ: 2.5, //XXX 0.18 for imperial
    DIMCLRD: 0,
    DIMCLRE: 0,
    DIMCLRT: 0,
    DIMDEC: 2, //XXX 4 for imperial,
    DIMDLE: 0,
    DIMDSEP: ".".charCodeAt(0), //XXX "," for imperial,
    DIMEXE: 1.25, //XXX 0.18 for imperial
    DIMEXO: 0.625, // XXX 0.0625 for imperial
    DIMFXL: 1,
    DIMFXLON: false,
    DIMGAP: 0.625, //XXX for imperial
    DIMLFAC: 1,
    DIMRND: 0,
    DIMSAH: 0,
    DIMSCALE: 1,
    DIMSD1: 0,
    DIMSD2: 0,
    DIMSE1: 0,
    DIMSE2: 0,
    DIMSOXD: false,
    DIMTSZ: 0,
    DIMZIN: 8 //XXX 0 for imperial,
}

/** @param {?{x: number, y: number}} v
 * @param {string} what Names the point in the error message.
 * @throws {Error} When the point is missing or has a non-finite coordinate, as one does when a
 *  file lacks the group code, or spells it "nan".
 */
function CheckFinitePoint(v, what) {
    if (!Number.isFinite(v?.x) || !Number.isFinite(v?.y)) {
        throw new Error(`Non-finite ${what} (${v?.x}, ${v?.y})`)
    }
}

/** @param {Array<{x: number, y: number}>} vertices
 * @param {Matrix3} transform
 * @returns {Vector2[]} New vertices, the source ones are left untouched.
 */
function TransformVertices(vertices, transform) {
    return vertices.map(v => new Vector2(v.x, v.y).applyMatrix3(transform))
}

/** Determinant of the linear 2x2 part of a Matrix3 (column-major elements). */
function Det2(matrix) {
    const e = matrix.elements
    return e[0] * e[4] - e[1] * e[3]
}

/** Apply the linear part of a Matrix3 to a direction vector (translation ignored). */
function TransformDirection(matrix, x, y) {
    const e = matrix.elements
    return {x: e[0] * x + e[3] * y, y: e[1] * x + e[4] * y}
}

/**
 * Pick the readable-text correction for a TEXT / ATTRIB whose final orientation is mirrored.
 *
 * Glyph layout ends up in the plane through OCS (group 210), rotation (group 50), the text
 * generation flags (group 71: 2 = backward, 4 = upside down) and, inside a block definition, the
 * block context transform. A mirrored composite (det < 0) is what AutoCAD writes for mirrored
 * blocks and for text on an inverted extrusion plane; AutoCAD shows such text upright when
 * MIRRTEXT is 0, and so do commercial DWG viewers. The correction is one more mirror about the
 * centre line of the text box, which leaves the box - and the alignment point - in place.
 *
 * @param {object} entity Raw DXF TEXT / ATTRIB entity.
 * @param {number} rotation Rotation in degrees (group 50).
 * @param {?Matrix3} blockTransform Block definition transform, null at top level.
 * @returns {number} 0 = none, 1 = mirror in X about the box centre, 2 = mirror in Y.
 */
function ReadableTextMirrorFix(entity, rotation, blockTransform) {
    const flags = Number(entity.textGenerationFlags) || 0
    const fx = (flags & 2) ? -1 : 1
    const fy = (flags & 4) ? -1 : 1
    const rad = (Number(rotation) || 0) * Math.PI / 180
    /* Image of the glyph baseline direction under F(flags) then R(rotation) then OCS then block. */
    let dx = Math.cos(rad) * fx
    let dy = Math.sin(rad) * fx
    let det = fx * fy
    const ocs = OcsToWcsMatrix(OcsBasis(entity.extrusionDirection), 0)
    if (ocs) {
        const v = TransformDirection(ocs, dx, dy)
        dx = v.x
        dy = v.y
        det *= Det2(ocs)
    }
    if (blockTransform) {
        const v = TransformDirection(blockTransform, dx, dy)
        dx = v.x
        dy = v.y
        det *= Det2(blockTransform)
    }
    if (det > 0) {
        return 0
    }
    /* Both choices of a box-centre mirror give a proper rotation; pick the one that leaves the
     * text upright (baseline direction within +/-90 degrees of the X axis).
     */
    const angle = Math.atan2(dy, dx) * 180 / Math.PI
    if (angle > 90 || angle <= -90) {
        /* Mirror in X reverses the baseline: angle + 180. */
        return 1
    }
    return 2
}

/* ---------------------------------------------------------------------------------------------
 * XCLIP (SPATIAL_FILTER) clipping helpers.
 *
 * A clipped block reference is clipped in its own block coordinates against the clip polygon
 * (the SPATIAL_FILTER boundary mapped through the stored inverse insert matrix). Line segments
 * are split into the parts inside the polygon; triangles (solid fills, text glyphs, 3DFACE) are
 * clipped with Sutherland-Hodgman against a convex piece, and a concave boundary is triangulated
 * with earcut first so several convex pieces are clipped. Points are kept when inside.
 * -------------------------------------------------------------------------------------------*/

function PolygonSignedArea(poly) {
    let area = 0
    for (let i = 0, n = poly.length; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n]
        area += a.x * b.y - b.x * a.y
    }
    return area / 2
}

function IsConvexPolygon(poly) {
    const n = poly.length
    if (n < 3) {
        return false
    }
    let sign = 0
    for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n], c = poly[(i + 2) % n]
        const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
        if (Math.abs(cross) < 1e-12) {
            continue
        }
        const s = cross > 0 ? 1 : -1
        if (sign === 0) {
            sign = s
        } else if (sign !== s) {
            return false
        }
    }
    return sign !== 0
}

function PointInPolygon(poly, x, y) {
    let inside = false
    const n = poly.length
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y
        /* A point on an edge counts as inside, so lines lying on the clip border survive. */
        const cross = (xj - xi) * (y - yi) - (yj - yi) * (x - xi)
        if (Math.abs(cross) <= 1e-9 * (1 + Math.abs(xi) + Math.abs(yi)) &&
            x >= Math.min(xi, xj) - 1e-9 && x <= Math.max(xi, xj) + 1e-9 &&
            y >= Math.min(yi, yj) - 1e-9 && y <= Math.max(yi, yj) + 1e-9) {
            return true
        }
        if (((yi > y) !== (yj > y)) &&
            (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
            inside = !inside
        }
    }
    return inside
}

/** Emit the sub-segments of segment (x1,y1)-(x2,y2) that lie inside poly. */
function ClipSegmentToPolygon(poly, x1, y1, x2, y2, emit) {
    const dx = x2 - x1, dy = y2 - y1
    if (dx === 0 && dy === 0) {
        if (PointInPolygon(poly, x1, y1)) {
            emit(x1, y1, x2, y2)
        }
        return
    }
    const ts = [0, 1]
    const n = poly.length
    for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n]
        const ex = b.x - a.x, ey = b.y - a.y
        const den = dx * ey - dy * ex
        if (Math.abs(den) < 1e-15) {
            continue
        }
        const px = a.x - x1, py = a.y - y1
        const t = (px * ey - py * ex) / den
        const u = (px * dy - py * dx) / den
        if (t > 0 && t < 1 && u >= -1e-12 && u <= 1 + 1e-12) {
            ts.push(t)
        }
    }
    ts.sort((a, b) => a - b)
    let prev = ts[0]
    for (let i = 1; i < ts.length; i++) {
        const t = ts[i]
        if (t - prev > 1e-12) {
            const tm = (prev + t) / 2
            if (PointInPolygon(poly, x1 + dx * tm, y1 + dy * tm)) {
                emit(x1 + dx * prev, y1 + dy * prev, x1 + dx * t, y1 + dy * t)
            }
        }
        prev = t
    }
}

/** Sutherland-Hodgman clip of a convex subject polygon against a convex clip polygon. */
function ClipConvexPolygon(subject, clip) {
    let output = subject
    const sign = PolygonSignedArea(clip) >= 0 ? 1 : -1
    for (let i = 0; i < clip.length && output.length > 0; i++) {
        const a = clip[i], b = clip[(i + 1) % clip.length]
        const ex = b.x - a.x, ey = b.y - a.y
        const inside = p => sign * (ex * (p.y - a.y) - ey * (p.x - a.x)) >= -1e-12
        const intersect = (p, q) => {
            const dx = q.x - p.x, dy = q.y - p.y
            const den = dx * ey - dy * ex
            if (Math.abs(den) < 1e-18) {
                return q
            }
            const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den
            return {x: p.x + dx * t, y: p.y + dy * t}
        }
        const input = output
        output = []
        let prev = input[input.length - 1]
        let prevIn = inside(prev)
        for (let k = 0; k < input.length; k++) {
            const cur = input[k]
            const curIn = inside(cur)
            if (curIn) {
                if (!prevIn) {
                    output.push(intersect(prev, cur))
                }
                output.push(cur)
            } else if (prevIn) {
                output.push(intersect(prev, cur))
            }
            prev = cur
            prevIn = curIn
        }
    }
    return output
}

/** Convex pieces a clip polygon is made of: itself when convex, earcut triangles otherwise. */
/** v1.0.3: block-space bounding box of a block batch's vertices, cached on the batch (a block
 * is measured once however many times its clipped instances are processed). Null for a batch
 * without vertices.
 * @param {object} batch Block batch (vertices and/or indexed chunks).
 * @returns {?{minX: number, maxX: number, minY: number, maxY: number}}
 */
function BatchBounds(batch) {
    if (batch._bounds !== undefined) {
        return batch._bounds
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    const scan = (buf) => {
        for (let i = 0; i + 1 < buf.size; i += 2) {
            const x = buf.Get(i), y = buf.Get(i + 1)
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
        }
    }
    if (batch.vertices) {
        scan(batch.vertices)
    }
    if (batch.chunks) {
        for (const chunk of batch.chunks) {
            scan(chunk.vertices)
        }
    }
    batch._bounds = Number.isFinite(minX) ? {minX, maxX, minY, maxY} : null
    return batch._bounds
}

function ClipPolygonPieces(poly) {
    if (IsConvexPolygon(poly)) {
        return [poly]
    }
    const flat = []
    for (const p of poly) {
        flat.push(p.x, p.y)
    }
    const idx = earcut(flat)
    const pieces = []
    for (let i = 0; i + 2 < idx.length; i += 3) {
        pieces.push([poly[idx[i]], poly[idx[i + 1]], poly[idx[i + 2]]])
    }
    return pieces
}

/** Emit the triangles of triangle (a,b,c) inside the clip polygon (list of convex pieces). */
function ClipTriangleToPolygon(clip, ax, ay, bx, by, cx, cy, emit) {
    const subject = [{x: ax, y: ay}, {x: bx, y: by}, {x: cx, y: cy}]
    for (const piece of clip.pieces) {
        const out = ClipConvexPolygon(subject, piece)
        for (let i = 1; i + 1 < out.length; i++) {
            emit(out[0].x, out[0].y, out[i].x, out[i].y, out[i + 1].x, out[i + 1].y)
        }
    }
}

/** @param {{x: number, y: number}} a
 * @param {{x: number, y: number}} b
 * @param {{x: number, y: number}} c
 * @returns {number} Twice the signed area of the triangle, positive when it is counter-clockwise.
 */
function DoubledSignedArea(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

const QUAD_SPLIT_02 = Object.freeze([[0, 1, 2], [0, 2, 3]])
const QUAD_SPLIT_13 = Object.freeze([[0, 1, 3], [1, 2, 3]])

/** Comparison key for a DXF layer name: DXF layer names are case-insensitive, and a writer may
 * pad them with spaces or store a different Unicode normalization (NFC vs NFD in Korean layer
 * names). v2.6 uses this to find the LAYER record an entity means.
 * @param {string} name
 * @returns {string}
 */
function NormalizeLayerKey(name) {
    return String(name).trim().normalize("NFC").toUpperCase()
}

/** Split a quad into two triangles along whichever diagonal lies inside it.
 *
 * Either diagonal does for a convex quad. A concave one has a single inner diagonal, the one from
 * its reflex corner, and when corners 1 and 3 lie on the same side of the 0-2 diagonal the reflex
 * corner is one of them.
 *
 * @param {Array<{x: number, y: number}>} corners Four corners in outline order.
 * @returns {Array<number[]>} Two triangles, as indices into `corners`. Shared, not to be modified.
 */
function SplitQuad(corners) {
    const [c0, c1, c2, c3] = corners
    return DoubledSignedArea(c0, c1, c2) * DoubledSignedArea(c0, c2, c3) >= 0 ?
        QUAD_SPLIT_02 : QUAD_SPLIT_13
}

/** This class prepares an internal representation of a DXF file, optimized fo WebGL rendering. It
 * is decoupled in such a way so that it should be possible to build it in a web-worker, effectively
 * transfer it to the main thread, and easily apply it to a Three.js scene there.
 */
export class DxfScene {

    constructor(options) {
        this.options = Object.create(DxfScene.DefaultOptions)
        if (options) {
            Object.assign(this.options, options.sceneOptions)
        }

        /* Scene origin. All input coordinates are made local to this point to minimize precision
        * loss.
        */
        this.origin = null
        /* RBTree<BatchingKey, RenderBatch> */
        this.batches = new RBTree((b1, b2) => b1.key.Compare(b2.key))
        /* Indexed by layer name, value is layer object from parsed DXF. */
        this.layers = new Map()
        /* Indexed by block name, value is Block. */
        this.blocks = new Map()
        /** Indexed by dimension style name, value is DIMSTYLE object from parsed DXF. */
        this.dimStyles = new Map()
        /** Indexed by variable name (without leading '$'). */
        this.vars = new Map()
        this.fontStyles = new Map()
        /* LTYPE table entries by upper-case name: {name, pattern: [dash, -gap, ...], ...}. */
        this.lineTypes = new Map()
        this.ltScale = 1
        /* Remaining number of dash pieces the whole scene may generate; guards against a tiny
         * linetype pattern over a huge drawing exploding the vertex count.
         */
        this._dashBudget = 2000000
        /* Indexed by entity handle. */
        this.inserts = new Map()
        /* Every top-level INSERT by upper-case handle, including the filtered-out ones: ATTRIBs
         * are top-level entities pointing at their INSERT through group 330 and follow its
         * visibility (v2.5).
         */
        this.allInserts = new Map()
        this.filteredInsertHandles = new Set()
        this.bounds = null
        this.pointShapeBlock = null
        this.numBlocksFlattened = 0
        this.numEntitiesFiltered = 0
        /* Entities dropped because they are malformed, see _ProcessDxfEntity(). */
        this.numEntitiesSkipped = 0
        /* XCLIP (SPATIAL_FILTER): indexed by upper-case INSERT handle. Built in Build(). */
        this.clips = new Map()
        /* Names of blocks that are referenced at least once by an unclipped INSERT. Block
         * definition batches of any other block (only ever used through a clipped INSERT) are
         * dropped before serialization instead of being transferred to the main thread unused.
         */
        this.usedBlocks = new Set()
        this.numTopEntities = 0
        this.numTextEntities = 0
        /* Blocks whose definition has single-line text (TEXT / ATTRIB) that needs a readable
         * correction when an INSERT mirrors the block (det < 0). Indexed by Block object, filled
         * lazily by _BlockNeedsMirrorBake().
         */
        this._mirrorTextCache = new Map()
        /* Serial for the temporary block names used by _ProcessMirroredInsertInstance(). */
        this._mirrorBlockSerial = 0
        /* Loose layer-name index (trimmed, NFC, upper-case) -> canonical LAYER name, built lazily
         * by _CanonicalLayerName() (v2.6).
         */
        this._layerIndex = null
    }

    /** Canonical LAYER table name for a layer name read from an entity or another record.
     *
     * DXF layer names are case-insensitive in AutoCAD, yet group 8 / group 2 record them as the
     * writer spelled them, sometimes with surrounding spaces or a different Unicode
     * normalization. An exact Map lookup then misses the LAYER record: a BYLAYER entity loses its
     * color (falls to 0 = black, which the dark-background contrast rule turns into white) and
     * its visibility no longer follows the layer toggle. v2.6 resolves names through this index.
     *
     * @param {?string} name Layer name as the entity spells it.
     * @returns {?string} Name of the LAYER table record, null when no record matches.
     */
    _CanonicalLayerName(name) {
        if (name === null || name === undefined) {
            return null
        }
        if (this.layers.has(name)) {
            return name
        }
        if (this._layerIndex === null) {
            this._layerIndex = new Map()
            for (const layerName of this.layers.keys()) {
                const key = NormalizeLayerKey(layerName)
                if (!this._layerIndex.has(key)) {
                    this._layerIndex.set(key, layerName)
                }
            }
        }
        return this._layerIndex.get(NormalizeLayerKey(name)) ?? null
    }

    /** @param {?string} name Layer name. @returns {?object} LAYER table record, null if unknown. */
    _GetLayer(name) {
        const canonical = this._CanonicalLayerName(name)
        return canonical === null ? null : (this.layers.get(canonical) ?? null)
    }

    /** Build the scene from the provided parsed DXF.
     * @param {{}} dxf Parsed DXF file.
     * @param {?Function[]} fontFetchers List of font fetchers. Fetcher should return promise with
     *  loaded font object (opentype.js). They are invoked only when necessary. Each glyph is being
     *  searched sequentially in each provided font.
     */
    async Build(dxf, fontFetchers, progressCbk = null) {
        const header = dxf.header || {}
        /* v1.0.3: "prepare" progress — entities laid out so far out of all entities of the top
         * level and the block definitions. Reported now and then to DxfWorker (progress phase
         * "prepare"), so the loading screen can show a percentage while geometry is generated.
         */
        let progressTotal = Array.isArray(dxf.entities) ? dxf.entities.length : 0
        if (dxf.blocks) {
            for (const [, block] of Object.entries(dxf.blocks)) {
                if (block && Array.isArray(block.entities)) {
                    progressTotal += block.entities.length
                }
            }
        }
        let progressDone = 0
        let progressTick = 0
        const ReportProgress = (force = false) => {
            if (!progressCbk) {
                return
            }
            if (force || (progressTick++ & 255) === 0) {
                progressCbk(progressDone, progressTotal)
            }
        }

        for (const [name, value] of Object.entries(header)) {
            if (name.startsWith("$")) {
                this.vars.set(name.slice(1), value)
            }
        }

        /* Zero angle direction, 0 is +X. */
        this.angBase = this.vars.get("ANGBASE") ?? 0
        /* 0 - CCW, 1 - CW */
        this.angDir = this.vars.get("ANGDIR") ?? 0
        this.pdMode = this.vars.get("PDMODE") ?? 0
        this.pdSize = this.vars.get("PDSIZE") ?? 0
        this.isMetric = (this.vars.get("MEASUREMENT") ?? 1) == 1

        if (dxf.tables && dxf.tables.layer) {
            for (const [, layer] of Object.entries(dxf.tables.layer.layers)) {
                layer.displayName = ParseSpecialChars(layer.name)
                this.layers.set(layer.name, layer)
            }
        }

        if (dxf.tables && dxf.tables.dimstyle) {
            for (const [, style] of Object.entries(dxf.tables.dimstyle.dimStyles)) {
                this.dimStyles.set(style.name, style)
            }
        }

        if (dxf.tables && dxf.tables.style) {
            for (const [, style] of Object.entries(dxf.tables.style.styles)) {
                this.fontStyles.set(style.styleName, style)
            }
        }

        if (dxf.tables && dxf.tables.lineType && dxf.tables.lineType.lineTypes) {
            for (const [, lt] of Object.entries(dxf.tables.lineType.lineTypes)) {
                if (lt && lt.name) {
                    this.lineTypes.set(String(lt.name).toUpperCase(), lt)
                }
            }
        }
        const ltScaleVar = Number(this.vars.get("LTSCALE"))
        this.ltScale = Number.isFinite(ltScaleVar) && ltScaleVar > 0 ? ltScaleVar : 1

        if (dxf.blocks) {
            for (const [, block] of Object.entries(dxf.blocks)) {
                this.blocks.set(block.name, new Block(block))
            }
        }
        this.numTopEntities = Array.isArray(dxf.entities) ? dxf.entities.length : 0
        this.clips = this._BuildClipMap(dxf)

        /* Index INSERTs before anything is filtered: an ATTRIB is a separate top-level entity
         * whose owner is its INSERT (group 330). When the INSERT itself is hidden (60=1, invisible
         * attribute flag, frozen layer, paper space) its attributes must not be drawn either, and
         * checking that needs the INSERT's filter result up front.
         */
        this.allInserts.clear()
        this.filteredInsertHandles.clear()
        if (Array.isArray(dxf.entities)) {
            for (const entity of dxf.entities) {
                if (entity && entity.type === "INSERT") {
                    const h = this._NormHandle(entity.handle)
                    this.allInserts.set(h, entity)
                    if (!this._FilterEntity(entity)) {
                        this.filteredInsertHandles.add(h)
                    }
                }
            }
        }

        this.textRenderer = new TextRenderer(fontFetchers, this.options.textOptions)
        this.hasMissingChars = false
        await this._FetchFonts(dxf)

        /* Scan all entities to analyze block usage statistics. */
        for (const entity of dxf.entities) {
            if (!this._FilterEntity(entity)) {
                continue
            }
            if (entity.type === "INSERT") {
                this.inserts.set(this._NormHandle(entity.handle), entity)
                const block = this.blocks.get(entity.name)
                if (block) {
                    /* MINSERT draws columnCount x rowCount copies of the block: count them all so
                     * SetFlatten() does not flatten a block drawn a thousand times.
                     */
                    const copies = this._InsertCopies(entity)
                    for (let i = 0; i < copies; i++) {
                        block.RegisterInsert(entity)
                    }
                }

            } else if (entity.type === "ACAD_TABLE") {
                /* Table geometry lives in the anonymous block named by group 2; count it like an
                 * INSERT so SetFlatten() and the unused-block pruning know it is drawn.
                 */
                const block = this.blocks.get(entity.blockName)
                if (block) {
                    block.RegisterInsert(entity)
                }
            } else if (entity.type == "DIMENSION") {
                if ((entity.block ?? null) !== null) {
                    const block = this.blocks.get(entity.block)
                    block?.RegisterInsert(entity)
                }
            }
        }

        for (const block of this.blocks.values()) {
            if (block.data.hasOwnProperty("entities")) {
                const blockCtx = block.DefinitionContext()
                for (const entity of block.data.entities) {
                    progressDone++
                    ReportProgress()
                    if (!this._FilterEntity(entity)) {
                        continue
                    }
                    this._ProcessDxfEntity(entity, blockCtx)
                }
            }
            if (block.SetFlatten()) {
                this.numBlocksFlattened++
            }
        }
        console.log(`${this.numBlocksFlattened} blocks flattened`)

        for (const entity of dxf.entities) {
            progressDone++
            ReportProgress()
            if (!this._FilterEntity(entity)) {
                this.numEntitiesFiltered++
                continue
            }
            if ((entity.type === "TEXT" || entity.type === "MTEXT" || entity.type === "ATTRIB" ||
                 entity.type === "ATTDEF" ||
                 entity.type === "DIMENSION") && String(entity.text ?? "").trim() !== "") {
                this.numTextEntities++
            } else if (entity.type === "ACAD_TABLE") {
                this.numTextEntities += this._AcadTableCellTexts(entity).length
            }
            this._ProcessDxfEntity(entity)
        }
        console.log(`${this.numEntitiesFiltered} entities filtered`)
        if (this.numEntitiesSkipped > 0) {
            console.warn(`${this.numEntitiesSkipped} malformed entities skipped`)
        }

        ReportProgress(true)
        this._PruneUnusedBlockBatches()
        this.scene = this._BuildScene()

        delete this.batches
        delete this.layers
        delete this.blocks
        delete this.textRenderer
        delete this.clips
        delete this.lineTypes
    }

    /** Upper-case handle for group 330 / 5 comparisons (handles are hex, case is not fixed). */
    _NormHandle(handle) {
        return handle === undefined || handle === null ? "" : String(handle).trim().toUpperCase()
    }

    /** A constant attribute (ATTDEF flag 2) is drawn from its block definition; some writers also
     * emit an ATTRIB with the same tag on the INSERT. Drawing both would show the same text
     * twice, so the ATTRIB copy is dropped.
     * @param {object} entity Raw ATTRIB entity.
     * @returns {boolean}
     */
    _IsConstantAttrib(entity) {
        if (entity.type !== "ATTRIB" || entity.ownerHandle === undefined) {
            return false
        }
        const tag = String(entity.tag ?? "").trim().toUpperCase()
        if (!tag) {
            return false
        }
        const insert = this.allInserts.get(this._NormHandle(entity.ownerHandle))
        if (!insert) {
            return false
        }
        const block = this.blocks.get(insert.name)
        const entities = block?.data?.entities
        if (!Array.isArray(entities)) {
            return false
        }
        return entities.some(e => e && e.type === "ATTDEF" && e.constant &&
            String(e.tag ?? "").trim().toUpperCase() === tag)
    }

    /** @returns {boolean} False to suppress the specified entity, true to permit rendering. */
    _FilterEntity(entity) {
        if (entity.hidden) {
            return false
        }
        /* An ATTRIB follows its INSERT: attributes of a hidden / frozen-layer / paper-space INSERT
         * are hidden even when the ATTRIB itself carries no invisible flag.
         */
        if (entity.type === "ATTRIB" && entity.ownerHandle !== undefined) {
            if (this.filteredInsertHandles.has(this._NormHandle(entity.ownerHandle))) {
                return false
            }
            if (this._IsConstantAttrib(entity)) {
                return false
            }
        }
        const layerName = this._GetEntityLayer(entity)
        if (layerName != "0") {
            const layer = this._GetLayer(layerName)
            if (layer?.frozen) {
                return false
            }
        }
        return !this.options.suppressPaperSpace || !entity.inPaperSpace
    }

    async _FetchFonts(dxf) {

        function IsTextEntity(entity) {
            return entity.type === "TEXT" || entity.type === "MTEXT" ||
                   entity.type === "DIMENSION" || entity.type === "ATTDEF" ||
                   entity.type === "ATTRIB" || entity.type === "ACAD_TABLE"
        }

        /** @returns {string[]} The strings a text entity renders. */
        const GetTexts = (entity) => {
            if (entity.type === "ACAD_TABLE") {
                /* Cells of a table drawn from its anonymous block are scanned with that block;
                 * the synthesized table draws its cell texts itself.
                 */
                return this._AcadTableCellTexts(entity)
            }
            if (entity.type === "TEXT" || entity.type === "ATTRIB" || entity.type === "ATTDEF") {
                return [ParseSpecialChars(entity.text)]
            }
            if (entity.type === "MTEXT") {
                const parser = new MTextFormatParser()
                parser.Parse(entity.text)
                //XXX formatted MTEXT may specify some fonts explicitly, this is not yet supported
                return Array.from(parser.GetText(), text => ParseSpecialChars(text))
            }
            /* DIMENSION. No block context: this pre-scan only wants the texts, and resolved colors
             * are discarded with the rest of the dimension. Whether the geometry is renderable is
             * reported when it is rendered, not here.
             */
            return this._CreateLinearDimension(entity, null, false)?.GetTexts() ?? []
        }

        /* Should return false if unable to resolve some characters, true otherwise. */
        const ProcessEntity = async (entity) => {
            if (!this._FilterEntity(entity)) {
                return true
            }
            let texts
            try {
                texts = GetTexts(entity)
            } catch {
                /* Malformed, e.g. no text at all. Decomposition fails on it the same way, and that
                 * is where it is reported and skipped.
                 */
                return true
            }
            for (const text of texts) {
                if (!await this.textRenderer.FetchFonts(text)) {
                    this.hasMissingChars = true
                    return false
                }
            }
            return true
        }

        for (const entity of dxf.entities) {
            if (IsTextEntity(entity)) {
                if (!await ProcessEntity(entity)) {
                    /* Failing to resolve some character means that all fonts have been loaded and
                     * checked. No mean to check the rest strings. However until it is encountered,
                     * all strings should be checked, even if all fonts already loaded. This needed
                     * to properly set `hasMissingChars` which allows displaying some warning in a
                     * viewer.
                     */
                    return
                }
            }
        }
        for (const block of this.blocks.values()) {
            if (block.data.hasOwnProperty("entities")) {
                for (const entity of block.data.entities) {
                    if (IsTextEntity(entity)) {
                        if (!await ProcessEntity(entity)) {
                            return
                        }
                    }
                }
            }
        }
    }

    /** Render one DXF entity into the batches.
     *
     * A malformed entity is skipped rather than failing the whole drawing. Everything that can
     * fail on bad input happens in _DecomposeDxfEntity(), before anything is written to a batch,
     * so a skipped entity never leaves part of itself behind. A throw from the writes themselves
     * is a bug here, not in the file, and is deliberately left to fail the build.
     *
     * @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     */
    _ProcessDxfEntity(entity, blockCtx = null) {
        let renderEntities
        try {
            renderEntities = this._DecomposeDxfEntity(entity, blockCtx)
        } catch (error) {
            this.numEntitiesSkipped++
            const handle = entity.handle !== undefined ? ` ${entity.handle}` : ""
            const block = blockCtx ? ` in block ${blockCtx.name}` : ""
            console.warn(`Skipped malformed ${entity.type} entity${handle}${block}:`, error)
            return
        }
        for (const renderEntity of renderEntities) {
            this._ProcessEntity(renderEntity, blockCtx)
        }
    }

    /**
     * @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     * @returns {Entity[]} Validated render entities, still to be written to the batches.
     * @throws {Error} When the entity is malformed.
     */
    _DecomposeDxfEntity(entity, blockCtx) {
        let renderEntities
        switch (entity.type) {
        case "LINE":
            renderEntities = this._DecomposeLine(entity, blockCtx)
            break
        case "POLYLINE":
        case "LWPOLYLINE":
            renderEntities = this._DecomposePolyline(entity, blockCtx)
            break
        case "ARC":
            renderEntities = this._DecomposeArc(entity, blockCtx)
            break
        case "CIRCLE":
            renderEntities = this._DecomposeCircle(entity, blockCtx)
            break
        case "ELLIPSE":
            renderEntities = this._DecomposeEllipse(entity, blockCtx)
            break
        case "POINT":
            renderEntities = this._DecomposePoint(entity, blockCtx)
            break
        case "SPLINE":
            renderEntities = this._DecomposeSpline(entity, blockCtx)
            break
        case "INSERT":
            /* Works with rendering batches without intermediate entities. */
            this._ProcessInsert(entity, blockCtx)
            return []
        case "TEXT":
            renderEntities = this._DecomposeText(entity, blockCtx)
            break
        case "MTEXT":
            renderEntities = this._DecomposeMText(entity, blockCtx)
            break
        case "WIPEOUT":
            renderEntities = this._DecomposeWipeout(entity, blockCtx)
            break
        case "3DFACE":
            renderEntities = this._Decompose3DFace(entity, blockCtx)
            break
        case "SOLID":
            renderEntities = this._DecomposeSolid(entity, blockCtx)
            break
        case "DIMENSION":
            renderEntities = this._DecomposeDimension(entity, blockCtx)
            break
        case "ATTRIB":
            renderEntities = this._DecomposeAttribute(entity, blockCtx)
            break
        case "ATTDEF":
            renderEntities = this._DecomposeAttDef(entity, blockCtx)
            break
        case "HATCH":
            renderEntities = this._DecomposeHatch(entity, blockCtx)
            break
        case "ACAD_TABLE":
            renderEntities = this._DecomposeAcadTable(entity, blockCtx)
            break
        default:
            console.log("Unhandled entity type: " + entity.type)
            return []
        }
        /* Materialized so that a throw part way through leaves nothing written. */
        renderEntities = Array.from(renderEntities)
        /* Decomposers work in the entity's OCS; this is the one place it is mapped to WCS. Fresh
         * vertices are made rather than transforming in place, because render entities may hold
         * the parsed vertex objects themselves, and a block definition is decomposed again for
         * every nested insert of it.
         */
        const ocsTransform = this._GetEntityOcsTransform(entity)
        for (const renderEntity of renderEntities) {
            if (ocsTransform) {
                renderEntity.vertices = TransformVertices(renderEntity.vertices, ocsTransform)
            }
            renderEntity.Validate()
        }
        return renderEntities
    }
    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessEntity(entity, blockCtx = null) {
        switch (entity.type) {
        case Entity.Type.POINTS:
            this._ProcessPoints(entity, blockCtx)
            break
        case Entity.Type.LINE_SEGMENTS:
            this._ProcessLineSegments(entity, blockCtx)
            break
        case Entity.Type.POLYLINE:
            this._ProcessPolyline(entity, blockCtx)
            break
        case Entity.Type.TRIANGLES:
            this._ProcessTriangles(entity, blockCtx)
            break
        default:
            throw new Error("Unhandled entity type: " + entity.type)
        }
    }

    /**
     * @param {object} entity Raw DXF entity.
     * @param {?object} vertex Polyline vertex the line type is queried for, if any.
     * @param {?BlockContext} blockCtx
     * @returns {number}
     */
    _GetLineType(entity, vertex = null, blockCtx = null) {
        /* Dashed lines are split into visible pieces when they are decomposed (see
         * _GetLineTypePattern), so the batch line type stays 0.
         */
        return 0
    }

    /** Check if start/end with are not specified. */
    _IsPlainLine(entity) {
        return true
    }

    /** Linetype dash pattern of an entity in drawing units, null for a solid line.
     *
     * The linetype comes from the entity (group 6) or, for BYLAYER / absent, from its layer. The
     * LTYPE table pattern (group 49 elements) is scaled by $LTSCALE and the entity's own linetype
     * scale (group 48).
     *
     * @param {object} entity Raw DXF entity.
     * @param {?string} layerName Resolved layer name, undefined to resolve from the entity.
     * @param {?BlockContext} blockCtx
     * @returns {?number[]}
     */
    _GetLineTypePattern(entity, layerName, blockCtx = null) {
        if (!this.lineTypes || this.lineTypes.size === 0) {
            return null
        }
        let name = entity.lineType
        if (!name || /^BYLAYER$/i.test(String(name))) {
            const ln = layerName !== undefined && layerName !== null ? layerName
                : this._GetEntityLayer(entity, blockCtx)
            const layer = ln ? this._GetLayer(ln) : null
            name = layer ? layer.lineType : null
        }
        if (!name || /^(BYLAYER|BYBLOCK|CONTINUOUS)$/i.test(String(name))) {
            return null
        }
        const lt = this.lineTypes.get(String(name).toUpperCase())
        if (!lt || !Array.isArray(lt.pattern) || lt.pattern.length === 0) {
            return null
        }
        const entityScale = Number(entity.lineTypeScale)
        const scale = (Number.isFinite(entityScale) && entityScale > 0 ? entityScale : 1) *
            (this.ltScale || 1)
        const pattern = []
        for (const raw of lt.pattern) {
            const v = Number(raw) * scale
            if (!Number.isFinite(v) || v === 0) {
                continue
            }
            pattern.push(v)
        }
        if (pattern.length === 0 || !pattern.some(v => v > 0)) {
            return null
        }
        return pattern
    }

    _CreateDashState(pattern) {
        return {pattern, idx: 0, remain: Math.abs(pattern[0]), on: pattern[0] > 0}
    }

    _AdvanceDashState(st) {
        st.idx = (st.idx + 1) % st.pattern.length
        st.remain = Math.abs(st.pattern[st.idx])
        st.on = st.pattern[st.idx] > 0
    }

    /** Visible [t0, t1] intervals of the straight segment a→b for the linetype pattern state.
     * @returns {?Array<number[]>} Null when the dash budget is exhausted.
     */
    _DashIntervals(a, b, st) {
        const dx = b.x - a.x, dy = b.y - a.y
        const len = Math.hypot(dx, dy)
        if (!(len > 1e-12)) {
            return []
        }
        if (this._dashBudget <= 0) {
            return null
        }
        const out = []
        let t = 0
        let guard = 0
        while (t < len - 1e-9) {
            if (++guard > 100000) {
                return null
            }
            const step = Math.min(st.remain, len - t)
            if (st.on && step > 1e-12) {
                out.push([t / len, (t + step) / len])
            }
            t += step
            st.remain -= step
            if (st.remain <= 1e-9) {
                this._AdvanceDashState(st)
            }
        }
        this._dashBudget -= out.length
        return out
    }

    /** Visible segment pairs (flat vertex pairs) of a dashed thin polyline.
     * @returns {?Array<{x: number, y: number}>} Null when the dash budget is exhausted.
     */
    _DashThinPolyline(vertices, closed, pattern) {
        const st = this._CreateDashState(pattern)
        const n = vertices.length
        const segCount = closed ? n : n - 1
        const pairs = []
        for (let i = 0; i < segCount; i++) {
            const a = vertices[i], b = vertices[(i + 1) % n]
            const intervals = this._DashIntervals(a, b, st)
            if (intervals === null) {
                return null
            }
            const dx = b.x - a.x, dy = b.y - a.y
            for (const [t0, t1] of intervals) {
                pairs.push({x: a.x + dx * t0, y: a.y + dy * t0},
                           {x: a.x + dx * t1, y: a.y + dy * t1})
            }
        }
        return pairs
    }

    *_DecomposeLine(entity, blockCtx) {
        /* start/end width, bulge - seems cannot be present, at least with current parser */
        if (entity.vertices.length !== 2) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        const pattern = this._GetLineTypePattern(entity, layer, blockCtx)
        if (pattern) {
            const [a, b] = entity.vertices
            const st = this._CreateDashState(pattern)
            const intervals = this._DashIntervals(a, b, st)
            if (intervals && intervals.length > 0) {
                const dx = b.x - a.x, dy = b.y - a.y
                const vertices = []
                for (const [t0, t1] of intervals) {
                    vertices.push({x: a.x + dx * t0, y: a.y + dy * t0},
                                  {x: a.x + dx * t1, y: a.y + dy * t1})
                }
                yield new Entity({
                    type: Entity.Type.LINE_SEGMENTS,
                    vertices,
                    layer, color, lineType: 0
                })
                return
            }
        }
        yield new Entity({
            type: Entity.Type.LINE_SEGMENTS,
            vertices: entity.vertices,
            layer, color,
            lineType: this._GetLineType(entity, entity.vertices[0], blockCtx)
        })
    }

    /** Generate vertices for bulged line segment.
     *
     * @param {Vector2[]} vertices Generated vertices pushed here.
     * @param {{x: number, y: number}} startVtx Starting vertex. Assuming it is already present in
     *  the vertices array.
     * @param {{x: number, y: number}} endVtx Ending vertex.
     * @param {number} bulge Bulge value (see DXF specification).
     */
    _GenerateBulgeVertices(vertices, startVtx, endVtx, bulge) {
        const a = 4 * Math.atan(bulge)
        const aAbs = Math.abs(a)
        if (aAbs < this.options.arcTessellationAngle) {
            vertices.push(new Vector2(endVtx.x, endVtx.y))
            return
        }
        const ha = a / 2
        const sha = Math.sin(ha)
        const cha = Math.cos(ha)
        const d = {x: endVtx.x - startVtx.x, y: endVtx.y - startVtx.y}
        const dSq = d.x * d.x + d.y * d.y
        if (dSq < Number.MIN_VALUE * 2) {
            /* No vertex is pushed since end vertex is duplicate of start vertex. */
            return
        }
        const D = Math.sqrt(dSq)
        let R = D / 2 / sha
        d.x /= D
        d.y /= D
        const center = {
            x: (d.x * sha - d.y * cha) * R + startVtx.x,
            y: (d.x * cha + d.y * sha) * R + startVtx.y
        }

        let numSegments = Math.floor(aAbs / this.options.arcTessellationAngle)
        if (numSegments < this.options.minArcTessellationSubdivisions) {
            numSegments = this.options.minArcTessellationSubdivisions
        }
        if (numSegments > 1) {
            const startAngle = Math.atan2(startVtx.y - center.y, startVtx.x - center.x)
            const step = a / numSegments
            if (a < 0) {
                R = -R
            }
            for (let i = 1; i < numSegments; i++) {
                const a = startAngle + i * step
                const v = new Vector2(
                    center.x + R * Math.cos(a),
                    center.y + R * Math.sin(a)
                )
                vertices.push(v)
            }
        }
        vertices.push(new Vector2(endVtx.x, endVtx.y))
    }

    /** Generate vertices for arc segment.
     *
     * @param {object} params
     * @param {Vector2[]} params.vertices Generated vertices pushed here.
     * @param {{x: number, y: number}} params.center Center vector.
     * @param {number} params.radius
     * @param {?number} params.startAngle Start angle in radians. Zero if not specified. Arc is
     *  drawn in CCW direction from start angle towards end angle.
     * @param {?number} params.endAngle Optional end angle in radians. Full circle is drawn if not
     *  specified.
     * @param {?number} params.tessellationAngle Arc tessellation angle in radians, default value
     *  is taken from scene options.
     * @param {?number} params.yRadius Specify to get ellipse arc. `radius` parameter used as X
     *  radius.
     * @param {?Matrix3} params.transform Optional transform matrix for the arc. Applied as last
     *  operation.
     * @param {?number} params.rotation Optional rotation angle for generated arc. Mostly for
     *  ellipses.
     * @param {?boolean} params.ccwAngleDir True (the default) counts angles counter-clockwise from
     *  the positive X direction, false counts them clockwise.
     * @returns {Vector2[]} List of generated vertices.
     */
    _GenerateArcVertices({vertices, center, radius, startAngle = null, endAngle = null,
                          tessellationAngle = null, yRadius = null, transform = null,
                          rotation = null, ccwAngleDir = true}) {
        if (!center || !radius) {
            return
        }
        if (!tessellationAngle) {
            tessellationAngle = this.options.arcTessellationAngle
        }
        if (yRadius === null) {
            yRadius = radius
        }
        /* Normalize angles - make them starting from +X in CCW direction. End angle should be
         * greater than start angle.
         */
        if (startAngle === undefined || startAngle === null) {
            startAngle = 0
        } else {
            startAngle += this.angBase
        }
        let isClosed = false
        if (endAngle === undefined || endAngle === null) {
            endAngle = startAngle + 2 * Math.PI
            isClosed = true
        } else {
            endAngle += this.angBase
        }

        //XXX this.angDir - not clear, seem in practice it does not alter arcs rendering.
        if (!ccwAngleDir) {
            const tmp = startAngle
            startAngle = -endAngle
            endAngle = -tmp
        }

        while (endAngle <= startAngle) {
            endAngle += Math.PI * 2
        }

        const arcAngle = endAngle - startAngle

        let numSegments = Math.floor(arcAngle / tessellationAngle)
        if (numSegments === 0) {
            numSegments = 1
        }
        const step = arcAngle / numSegments

        let rotationTransform = null
        if (rotation) {
            rotationTransform = new Matrix3().makeRotation(rotation)
        }

        for (let i = 0; i <= numSegments; i++) {
            if (i === numSegments && isClosed) {
                break
            }
            let a
            if (ccwAngleDir) {
                a = startAngle + i * step
            } else {
                a = startAngle + (numSegments - i) * step
            }
            const v = new Vector2(radius * Math.cos(a), yRadius * Math.sin(a))

            if (rotationTransform) {
                v.applyMatrix3(rotationTransform)
            }
            v.add(center)
            if (transform) {
                v.applyMatrix3(transform)
            }
            vertices.push(v)
        }
    }

    *_DecomposeArc(entity, blockCtx) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        const vertices = []
        this._GenerateArcVertices({vertices, center: entity.center, radius: entity.radius,
                                   startAngle: entity.startAngle, endAngle: entity.endAngle})
        const closed = entity.endAngle === undefined
        const pattern = this._GetLineTypePattern(entity, layer, blockCtx)
        if (pattern) {
            const pairs = this._DashThinPolyline(vertices, closed, pattern)
            if (pairs) {
                if (pairs.length > 0) {
                    yield new Entity({type: Entity.Type.LINE_SEGMENTS, vertices: pairs, layer, color})
                }
                return
            }
        }
        yield new Entity({
            type: Entity.Type.POLYLINE,
            vertices, layer, color, lineType,
            shape: closed
        })
    }

    *_DecomposeCircle(entity, blockCtx) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        const vertices = []
        this._GenerateArcVertices({vertices, center: entity.center, radius: entity.radius})
        const pattern = this._GetLineTypePattern(entity, layer, blockCtx)
        if (pattern) {
            const pairs = this._DashThinPolyline(vertices, true, pattern)
            if (pairs) {
                if (pairs.length > 0) {
                    yield new Entity({type: Entity.Type.LINE_SEGMENTS, vertices: pairs, layer, color})
                }
                return
            }
        }
        yield new Entity({
            type: Entity.Type.POLYLINE,
            vertices, layer, color, lineType,
            shape: true
        })
    }

    *_DecomposeEllipse(entity, blockCtx) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        const vertices = []
        /* Center and major axis are in WCS, but the ellipse lies in the plane its extrusion
         * direction is normal to. It is generated in its own frame - X along the major axis, Y
         * along the minor one - and that frame is projected onto WCS XY.
         */
        const center = entity.center
        if (!center) {
            return
        }
        const major = new Vector3(entity.majorAxisEndPoint.x, entity.majorAxisEndPoint.y,
                                  entity.majorAxisEndPoint.z ?? 0)
        const xR = major.length()
        const yR = xR * entity.axisRatio
        const xAxis = major.divideScalar(xR)
        const normal = OcsBasis(entity.extrusionDirection)?.az ?? new Vector3(0, 0, 1)
        const yAxis = new Vector3().crossVectors(normal, xAxis)
        const transform = new Matrix3().set(xAxis.x, yAxis.x, center.x,
                                            xAxis.y, yAxis.y, center.y,
                                            0, 0, 1)

        const startAngle = entity.startAngle ?? 0
        let endAngle = entity.endAngle ?? startAngle + 2 * Math.PI
        while (endAngle <= startAngle) {
            endAngle += Math.PI * 2
        }
        const isClosed = (entity.endAngle ?? null) === null ||
            Math.abs(endAngle - startAngle - 2 * Math.PI) < 1e-6

        this._GenerateArcVertices({vertices, center: {x: 0, y: 0}, radius: xR,
                                   startAngle: entity.startAngle,
                                   endAngle: isClosed ? null : entity.endAngle,
                                   yRadius: yR,
                                   transform})

        const pattern = this._GetLineTypePattern(entity, layer, blockCtx)
        if (pattern) {
            const pairs = this._DashThinPolyline(vertices, isClosed, pattern)
            if (pairs) {
                if (pairs.length > 0) {
                    yield new Entity({type: Entity.Type.LINE_SEGMENTS, vertices: pairs, layer, color})
                }
                return
            }
        }
        yield new Entity({
            type: Entity.Type.POLYLINE,
            vertices, layer, color, lineType,
            shape: isClosed
        })
    }

    *_DecomposePoint(entity, blockCtx) {
        if (this.pdMode === PdMode.NONE) {
            /* Points not displayed. */
            return
        }
        if (this.pdMode !== PdMode.DOT && this.pdSize <= 0) {
            /* Currently not supported. */
            return
        }
        /* Checked up front: the instanced path below writes the position without a render entity
         * to validate, and _CreatePointMarker() would draw a missing one at zero.
         */
        CheckFinitePoint(entity.position, "position")
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const markType = this.pdMode & PdMode.MARK_MASK
        const isShaped = (this.pdMode & PdMode.SHAPE_MASK) !== 0

        if (isShaped) {
            if (blockCtx) {
                /* Instancing only ever happens at top level: a nested INSERT is flattened into its
                 * enclosing block definition rather than instanced, and the point shape is no
                 * different. Emitting it inline also keeps the deferred colour out of the batch
                 * key -- an instance batch resolves BYLAYER/BYBLOCK, it cannot carry one.
                 */
                yield* this._GeneratePointShapeEntities(entity.position, layer, color, null, true)
                return
            }
            /* Shaped mark should be instanced. */
            const key = new BatchingKey(layer, POINT_SHAPE_BLOCK_NAME,
                                        BatchingKey.GeometryType.POINT_INSTANCE, color, 0)
            const batch = this._GetBatch(key)
            batch.PushVertex(this._TransformVertex(entity.position, blockCtx))
            this._CreatePointShapeBlock()
            return
        }

        if (markType === PdMode.DOT) {
            yield new Entity({
                type: Entity.Type.POINTS,
                vertices: [entity.position],
                layer, color,
                lineType: null
            })
            return
        }

        const vertices = []
        this._CreatePointMarker(vertices, markType, entity.position)
        yield new Entity({
            type: Entity.Type.LINE_SEGMENTS,
            vertices, layer, color,
            lineType: null
        })
    }

    *_DecomposeAttribute(entity, blockCtx) {
        if (!this.textRenderer.canRender) {
            return
        }

        /* The owner INSERT supplies the default layer and color of its attributes. An attribute
         * that names its own (non-zero) layer keeps it, so an OFF layer also hides its attributes
         * and the layer toggle controls them like any other entity (v2.5).
         */
        const insertEntity = this.inserts.get(this._NormHandle(entity.ownerHandle))
        const ownerEntity = insertEntity ?? entity
        const ownLayer = entity.layer !== undefined && entity.layer !== null && entity.layer !== "0" ?
            entity.layer : null
        const layer = ownLayer ?? this._GetEntityLayer(ownerEntity, blockCtx)
        let color = this._GetEntityColor(ownerEntity, blockCtx)
        if (ownLayer || (entity.trueColor !== undefined && entity.trueColor !== null)) {
            /* BYBLOCK (0) still means the INSERT's color. */
            if (entity.colorIndex !== 0) {
                color = this._GetEntityColor(entity, blockCtx)
            }
        }

        //XXX lookup font style attributes

        const fontSize = Number(entity.textHeight) > 0 ? Number(entity.textHeight) : 1
        const widthFactor = Number(entity.widthFactor) > 0 ? Number(entity.widthFactor) : 1
        const flags = Number(entity.textGenerationFlags) || 0
        yield* this.textRenderer.Render({
            text: ParseSpecialChars(entity.text),
            fontSize,
            startPos: entity.startPoint,
            endPos: entity.endPoint,
            rotation: entity.rotation,
            hAlign: entity.horizontalJustification,
            vAlign: entity.verticalJustification,
            widthFactor,
            flags,
            mirrorFix: ReadableTextMirrorFix(entity, entity.rotation, blockCtx?.transform ?? null),
            color,
            layer
        })
    }

    /** ATTDEF (attribute definition).
     *
     * AutoCAD standard visibility: inside a block definition an ATTDEF is NOT drawn when the block
     * is inserted - the INSERT's ATTRIB carries the value. The one exception is a constant
     * attribute (group 70 bit 2): it has no ATTRIB and its default text is part of the block.
     * Drawing both the ATTDEF and the ATTRIB is what makes the same text appear twice, overlapping
     * (v2.5). A model-space ATTDEF is an ordinary visible text entity.
     */
    *_DecomposeAttDef(entity, blockCtx) {
        if (!this.textRenderer.canRender) {
            return
        }
        if (blockCtx && !entity.constant) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        const style = this._GetEntityTextStyle(entity)
        const fixedHeight = style?.fixedTextHeight === 0 ? null : style?.fixedTextHeight
        const entityHeight = Number(entity.textHeight)
        const fontSize = entityHeight > 0 ? entityHeight : (fixedHeight > 0 ? fixedHeight : 1)
        const widthFactor = Number(entity.widthFactor) > 0 ? Number(entity.widthFactor) : 1
        const flags = Number(entity.textGenerationFlags) || 0
        yield* this.textRenderer.Render({
            text: ParseSpecialChars(entity.text),
            fontSize,
            startPos: entity.startPoint,
            endPos: entity.endPoint,
            rotation: entity.rotation,
            hAlign: entity.horizontalJustification,
            vAlign: entity.verticalJustification,
            widthFactor,
            flags,
            mirrorFix: ReadableTextMirrorFix(entity, entity.rotation, blockCtx?.transform ?? null),
            color,
            layer
        })
    }


    /** Create line segments for point marker.
     * @param {Vector2[]} vertices Generated vertices pushed here.
     * @param {number} markType One of PdMode values.
     * @param {?{x: number, y: number}} position point center position, default is zero.
     */
    _CreatePointMarker(vertices, markType, position = null) {
        const _this = this
        function PushVertex(offsetX, offsetY) {
            vertices.push({
                x: (position?.x ?? 0) + offsetX * _this.pdSize * 0.5,
                y: (position?.y ?? 0) + offsetY * _this.pdSize * 0.5
            })
        }

        switch (markType) {
        case PdMode.PLUS:
            PushVertex(0, 1.5)
            PushVertex(0, -1.5)
            PushVertex(-1.5, 0)
            PushVertex(1.5, 0)
            break
        case PdMode.CROSS:
            PushVertex(-1, 1)
            PushVertex(1, -1)
            PushVertex(1, 1)
            PushVertex(-1, -1)
            break
        case PdMode.TICK:
            PushVertex(0, 1)
            PushVertex(0, 0)
            break
        default:
            console.warn("Unsupported point display type: " + markType)
        }
    }

    /** Create point shape block if not yet done. */
    _CreatePointShapeBlock() {
        if (this.pointShapeBlock) {
            return
        }
        /* This mimics DXF block entity. */
        this.pointShapeBlock = new Block({
            name: POINT_SHAPE_BLOCK_NAME,
            position: {x: 0, y: 0}
        })
        /* The point shape block is instanced from POINT_INSTANCE batches, never through
         * _ProcessInsert(); keep its definition batches from being pruned as unused.
         */
        this.usedBlocks.add(POINT_SHAPE_BLOCK_NAME)
        /* Fix block origin at zero. */
        this.pointShapeBlock.offset = new Vector2(0, 0)
        const blockCtx = this.pointShapeBlock.DefinitionContext()

        /* The block is the shape itself, centred on zero; the dot is excluded because the
         * instanced path draws it from the instance translations instead.
         */
        for (const entity of this._GeneratePointShapeEntities({x: 0, y: 0}, null,
                                                              ColorCode.BY_BLOCK, 0, false)) {
            this._ProcessEntity(entity, blockCtx)
        }
    }

    /** Geometry of one point display marker, as configured by $PDMODE and $PDSIZE.
     *
     * Shared by the two ways a marker is drawn: once at the origin for the instanced shape block,
     * and inline at the point's own position when the point is inside a block definition.
     *
     * @param {{x: number, y: number}} position Centre of the marker.
     * @param {?string} layer
     * @param {number} color
     * @param {?number} lineType
     * @param {Boolean} includeDot False for the shape block, whose dot comes from the instance
     *  translations instead -- that is what `scene.pointShapeHasDot` tells the renderer.
     * @returns {Generator<Entity>}
     */
    *_GeneratePointShapeEntities(position, layer, color, lineType, includeDot) {
        const markType = this.pdMode & PdMode.MARK_MASK
        if (markType === PdMode.DOT) {
            if (includeDot) {
                yield new Entity({
                    type: Entity.Type.POINTS,
                    vertices: [position],
                    layer, color, lineType
                })
            }
        } else if (markType !== PdMode.NONE) {
            const vertices = []
            this._CreatePointMarker(vertices, markType, position)
            yield new Entity({
                type: Entity.Type.LINE_SEGMENTS,
                vertices, layer, color, lineType
            })
        }

        if (this.pdMode & PdMode.SQUARE) {
            const r = this.pdSize * 0.5
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: [
                    {x: position.x - r, y: position.y + r},
                    {x: position.x + r, y: position.y + r},
                    {x: position.x + r, y: position.y - r},
                    {x: position.x - r, y: position.y - r}
                ],
                layer, color, lineType,
                shape: true
            })
        }
        if (this.pdMode & PdMode.CIRCLE) {
            const vertices = []
            this._GenerateArcVertices({vertices, center: position,
                                       radius: this.pdSize * 0.5,
                                       tessellationAngle: POINT_CIRCLE_TESSELLATION_ANGLE})
            yield new Entity({
                type: Entity.Type.POLYLINE, vertices,
                layer, color, lineType,
                shape: true
            })
        }
    }

    *_Decompose3DFace(entity, blockCtx) {
        yield *this._DecomposeFace(entity, entity.vertices, blockCtx, this.options.wireframeMesh)
    }

    *_DecomposeSolid(entity, blockCtx) {
        /* SOLID corners go in "Z" order: the third and the fourth are swapped against the outline,
         * which is the order 3DFACE uses.
         */
        const p = entity.points
        const vertices = p.length > 3 ? [p[0], p[1], p[3], p[2]] : p
        yield *this._DecomposeFace(entity, vertices, blockCtx, false)
    }

    /**
     * @param {object} entity
     * @param {Array<{x: number, y: number}>} vertices Three or four corners, in outline order. The
     *  fourth one may repeat one of the others, which makes the face a triangle.
     * @param {?BlockContext} blockCtx
     * @param {boolean} wireframe Yield the visible edges instead of the triangles.
     * @returns {Generator<Entity>}
     */
    *_DecomposeFace(entity, vertices, blockCtx, wireframe) {
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        const corners = vertices.slice(0, 4).map(v => new Vector2(v.x, v.y))
        if (corners.length < 3) {
            throw new Error(`Face with ${corners.length} corners`)
        }

        if (wireframe) {
            yield* this._GenerateFaceOutline(corners, entity.invisibleEdges ?? 0, layer, color)
            return
        }

        /* A repeated corner leaves a triangle with no area. */
        const triangles = (corners.length == 4 ? SplitQuad(corners) : [[0, 1, 2]])
            .filter(t => Math.abs(DoubledSignedArea(...t.map(i => corners[i]))) > Number.EPSILON)
        if (triangles.length == 0) {
            return
        }

        /* A single triangle leaves a corner unused, which is not worth storing: a TIN is often
         * made of nothing but three-corner faces.
         */
        if (triangles.length == 1) {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: triangles[0].map(i => corners[i]), indices: [0, 1, 2], layer, color
            })
        } else {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: corners, indices: triangles.flat(), layer, color
            })
        }
    }

    *_DecomposeText(entity, blockCtx) {
        if (!this.textRenderer.canRender) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        const style = this._GetEntityTextStyle(entity)
        const fixedHeight = style?.fixedTextHeight === 0 ? null : style?.fixedTextHeight
        /* A TEXT entity whose height (group 40) is missing or 0 takes the height fixed in its
         * text style; only when there is none either fall back to 1 drawing unit. `??` alone
         * passed a literal 0 through and the text collapsed to nothing.
         */
        const entityHeight = Number(entity.textHeight)
        const fontSize = entityHeight > 0 ? entityHeight : (fixedHeight > 0 ? fixedHeight : 1)
        const widthFactor = Number(entity.xScale) > 0 ? Number(entity.xScale) : 1
        const flags = Number(entity.textGenerationFlags) || 0
        yield* this.textRenderer.Render({
            text: ParseSpecialChars(entity.text),
            fontSize,
            startPos: entity.startPoint,
            endPos: entity.endPoint,
            rotation: entity.rotation,
            hAlign: entity.halign,
            vAlign: entity.valign,
            widthFactor,
            flags,
            mirrorFix: ReadableTextMirrorFix(entity, entity.rotation, blockCtx?.transform ?? null),
            color, layer
        })
    }

    *_DecomposeMText(entity, blockCtx) {
        if (!this.textRenderer.canRender) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        const style = this._GetEntityTextStyle(entity)
        const fixedHeight = style?.fixedTextHeight === 0 ? null : style?.fixedTextHeight
        const parser = new MTextFormatParser()
        parser.Parse(ParseSpecialChars(entity.text))

        let position = entity.position
        let rotation = entity.rotation
        let direction = entity.direction
        let transform = null
        const basis = OcsBasis(entity.extrusionDirection)
        if (basis && basis.az.z < 0) {
            /* Inverted extrusion (mirrored plane, e.g. (0, 0, -1)): MTEXT is a WCS entity, so keep
             * it readable instead of mirroring the glyphs. A direction vector is already a WCS
             * direction; an angle is measured in the OCS, where the X axis points to -WCS X.
             */
            if (direction) {
                rotation = Math.atan2(direction.y, direction.x) * 180 / Math.PI
                direction = null
            } else if (Number.isFinite(rotation)) {
                rotation = 180 - rotation
            }
        } else if (basis) {
            /* The text plane is tilted. The insertion point and direction are in WCS, while a
             * rotation angle is measured from the OCS X axis. The text is laid out unrotated at
             * zero, and that layout frame is projected onto WCS XY.
             */
            let xAxis = null
            if (direction) {
                xAxis = new Vector3(direction.x, direction.y, direction.z ?? 0)
            }
            if (!xAxis || xAxis.lengthSq() === 0) {
                const angle = (rotation ?? 0) * Math.PI / 180
                xAxis = basis.ax.clone().multiplyScalar(Math.cos(angle))
                    .addScaledVector(basis.ay, Math.sin(angle))
            }
            xAxis.normalize()
            const yAxis = new Vector3().crossVectors(basis.az, xAxis)
            transform = new Matrix3().set(xAxis.x, yAxis.x, position.x,
                                          xAxis.y, yAxis.y, position.y,
                                          0, 0, 1)
            position = {x: 0, y: 0}
            rotation = 0
            direction = null
        }

        /* Background mask (v2.6): group 90 bit 1 = fill with the background fill color (63 ACI /
         * 421 TrueColor), bit 2 = fill with the drawing window color (the drawing background).
         * Group 45 is the box scale around the text (default 1.5, 1 = exact text box), so the mask
         * grows by (scale - 1) / 2 of the text box on every side.
         */
        const bgSetting = Number(entity.backgroundFillSetting) || 0
        const maskOn = (bgSetting & 3) !== 0
        const boxScale = Number(entity.fillBoxScale) > 1 ? Number(entity.fillBoxScale) : 1.5
        let maskColor = null
        if (maskOn) {
            if (bgSetting & 2) {
                maskColor = ColorCode.BACKGROUND
            } else if (entity.backgroundFillTrueColor !== undefined &&
                       entity.backgroundFillTrueColor !== null) {
                maskColor = entity.backgroundFillTrueColor & 0xffffff
            } else {
                const aci = Number(entity.backgroundFillColor)
                maskColor = Number.isFinite(aci) && colorTable[aci] !== undefined ?
                    colorTable[aci] : 0x000000
            }
        }

        const renderEntities = []
        let layout = null
        for (const renderEntity of this.textRenderer.RenderMText({
            formattedText: parser.GetContent(),
            // May still be overwritten by inline formatting codes
            fontSize: entity.height ?? fixedHeight,
            position, rotation, direction,
            attachment: entity.attachmentPoint,
            lineSpacing: entity.lineSpacing,
            width: entity.width,
            color, layer,
            onLayout: (l) => { layout = l }
        })) {
            renderEntities.push(renderEntity)
        }

        /* v1.0.3: the old mask grew by (boxScale-1)/2 of the box width on each side (0.25 x width
         * for the default 1.5) which made a wide black slab cutting the pipes and dimension lines
         * around a label. The mask now keeps a thin rim of at most MTEXT_MASK_PAD_RATIO of the
         * text height on every side (the DXF box scale can only make it tighter).
         */
        let mask = null
        if (maskColor !== null && layout !== null && layout.width > 0 && layout.height > 0) {
            const lineHeight = layout.fontSize ?? layout.height
            const pad = Math.max(0, Math.min((boxScale - 1) / 2, MTEXT_MASK_PAD_RATIO)) * lineHeight
            const x0 = -pad, x1 = layout.width + pad
            const y0 = -layout.height - pad, y1 = pad
            const corner = (x, y) => new Vector2(x, y).applyMatrix3(layout.transform)
            mask = new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: [corner(x0, y1), corner(x1, y1), corner(x1, y0), corner(x0, y0)],
                indices: [0, 1, 2, 0, 2, 3],
                layer, color: maskColor, mask: true
            })
        }

        if (!transform) {
            if (mask) {
                yield mask
            }
            yield* renderEntities
            return
        }
        if (mask) {
            mask.vertices = TransformVertices(mask.vertices, transform)
            yield mask
        }
        for (const renderEntity of renderEntities) {
            renderEntity.vertices = TransformVertices(renderEntity.vertices, transform)
            yield renderEntity
        }
    }

    /** WIPEOUT: an opaque polygon of the drawing background color (v2.6).
     *
     * The boundary vertices (groups 14/24) are in image pixel coordinates: WCS = O + u*U + v*V with
     * the insertion point O (10) and the single-pixel U (11) / V (12) vectors. A rectangular clip
     * boundary (71 = 1) gives two opposite corners; without usable boundary vertices the whole
     * image (13: size in pixels) is masked.
     * @param {object} entity Raw DXF WIPEOUT entity.
     * @param {?BlockContext} blockCtx
     * @returns {Generator<Entity>}
     */
    *_DecomposeWipeout(entity, blockCtx) {
        const o = entity.insertionPoint
        const u = entity.uVector
        const v = entity.vVector
        if (!o || !u || !v) {
            return
        }
        const toWorld = (p) => ({x: o.x + p.x * u.x + p.y * v.x, y: o.y + p.x * u.y + p.y * v.y})
        let raw = Array.isArray(entity.boundaryPoints) ? entity.boundaryPoints.slice() : []
        if (entity.clipBoundaryType === 1 && raw.length === 2) {
            const [a, b] = raw
            raw = [a, {x: b.x, y: a.y}, b, {x: a.x, y: b.y}]
        } else if (raw.length < 3) {
            const w = Number(entity.imageSize?.x) || 1, h = Number(entity.imageSize?.y) || 1
            raw = [{x: -0.5, y: -0.5}, {x: w - 0.5, y: -0.5},
                   {x: w - 0.5, y: h - 0.5}, {x: -0.5, y: h - 0.5}]
        }
        let vertices = raw.map(toWorld)
        if (vertices.length > 3) {
            const a = vertices[0], b = vertices[vertices.length - 1]
            if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) {
                vertices.pop()
            }
        }
        if (vertices.length < 3) {
            return
        }
        const coords = []
        for (const p of vertices) {
            coords.push(p.x, p.y)
        }
        const indices = earcut(coords)
        if (indices.length === 0) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        yield new Entity({
            type: Entity.Type.TRIANGLES, vertices, indices, layer,
            color: ColorCode.BACKGROUND, mask: true
        })
    }

    /**
     * @param {object} entity Raw DXF DIMENSION entity.
     * @param {?BlockContext} blockCtx
     * @param {Boolean} reportInvalid Warn about geometry which cannot be laid out. Only the call
     *  which renders the dimension does, so that a dimension the font pre-scan also builds is not
     *  reported twice.
     * @returns {?LinearDimension} Dimension handler instance, null if not possible to create from
     * the provided entity.
     */
    _CreateLinearDimension(entity, blockCtx = null, reportInvalid = true) {
        const type = (entity.dimensionType || 0) & 0xf
        /* For now support linear dimensions only. */
        if ((type != 0 && type != 1) || !entity.linearOrAngularPoint1 ||
            !entity.linearOrAngularPoint2 || !entity.anchorPoint) {

            return null
        }

        let style = null
        if (entity.hasOwnProperty("styleName")) {
            style = this.dimStyles.get(entity.styleName)
        }

        /* The definition points are in WCS while the layout is made in the dimension's OCS, like
         * the text midpoint, and taken to WCS along with everything else the entity produces.
         */
        const basis = OcsBasis(entity.extrusionDirection)
        const ToOcs = p => new Vector2().copy(basis ? WcsToOcs(basis, p) : p)

        const dim = new LinearDimension({
            p1: ToOcs(entity.linearOrAngularPoint1),
            p2: ToOcs(entity.linearOrAngularPoint2),
            anchor: ToOcs(entity.anchorPoint),
            isAligned: type == 1,
            angle: entity.angle,
            text: entity.text,
            textAnchor: entity.middleOfText ? new Vector2().copy(entity.middleOfText) : null,
            textRotation: entity.textRotation

        /* styleResolver */
        }, valueName => {
            const value = this._GetDimStyleValue(valueName, entity, style)
            if (DIM_COLOR_VARS.has(valueName)) {
                return this._ResolveDimStyleColor(value, entity, blockCtx)
            }
            return value

        /* textWidthCalculator */
        }, (text, fontSize) => {
            return this.textRenderer.GetLineWidth(text, fontSize)
        })

        if (!dim.IsValid()) {
            if (reportInvalid) {
                console.warn("Invalid dimension geometry detected for " + entity.handle)
            }
            return null
        }

        return dim
    }

    /** Resolve a DIMSTYLE color variable to an RGB value.
     *
     * DIMCLRD, DIMCLRE and DIMCLRT hold DXF *color numbers*, not colors: 0 is BYBLOCK, 256 is
     * BYLAYER and 1..255 index the ACI table. They default to 0. Using one directly as an RGB
     * value - which is what happened until 2026-09-16 - paints every synthesized dimension
     * 0x000000, and would turn a DIMCLRD of 1 ("red") into 0x000001.
     *
     * A dimension's geometry lives in a block, so BYBLOCK means the DIMENSION entity's own color.
     *
     * @param {?number} value Raw variable value.
     * @param {{}} entity The DIMENSION entity.
     * @param {?BlockContext} blockCtx
     * @returns {number} RGB value, or a ColorCode sentinel when inside a block definition, exactly
     *  as _GetEntityColor would return.
     */
    _ResolveDimStyleColor(value, entity, blockCtx) {
        if (value === null || value === undefined || value === 0) {
            /* BYBLOCK: the dimension's geometry takes the entity's color. */
            return this._GetEntityColor(entity, blockCtx)
        }
        if (value === 256) {
            const layerName = this._GetEntityLayer(entity, blockCtx)
            const layer = layerName !== null ? this._GetLayer(layerName) : null
            if (layer) {
                return layer.color
            }
            return blockCtx ? ColorCode.BY_LAYER : 0
        }
        const color = colorTable[value]
        if (color === undefined) {
            console.warn(`Unrecognized dimension style color index: ${value}`)
            return this._GetEntityColor(entity, blockCtx)
        }
        return color
    }

    *_DecomposeDimension(entity, blockCtx) {
        if ((entity.block ?? null) !== null && this.blocks.has(entity.block)) {
            /* Dimension may have pre-rendered block attached. Then just render this block instead
             * of synthesizing dimension geometry from parameters.
             *
             * Create dummy INSERT entity. The block content is in the dimension's OCS, at the
             * elevation of its text midpoint.
             */
            const insert = {
                name: entity.block,
                position: {
                    x: 0, y: 0,
                    z: this._GetDimensionElevation(entity, OcsBasis(entity.extrusionDirection))
                },
                extrusionDirection: entity.extrusionDirection,
                layer: entity.layer,
                color: entity.color,
                colorIndex: entity.colorIndex
            }
            this._ProcessInsert(insert, blockCtx)
            return
        }

        /* https://ezdxf.readthedocs.io/en/stable/tutorials/linear_dimension.html
         * https://ezdxf.readthedocs.io/en/stable/tables/dimstyle_table_entry.html
         */

        const dim = this._CreateLinearDimension(entity, blockCtx)
        if (!dim) {
            return
        }

        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        const layout = dim.GenerateLayout()

        for (const line of layout.lines) {
            const vertices = [line.start, line.end]

            yield new Entity({
                type: Entity.Type.LINE_SEGMENTS,
                vertices,
                layer,
                color: line.color ?? color
            })
        }

        for (const triangle of layout.triangles) {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: triangle.vertices,
                indices: triangle.indices,
                layer,
                color: triangle.color ?? color
            })
        }

        if (this.textRenderer.canRender) {
            for (const text of layout.texts) {
                yield* this.textRenderer.Render({
                    text: text.text,
                    fontSize: text.size,
                    startPos: text.position,
                    rotation: text.angle,
                    hAlign: HAlign.CENTER,
                    vAlign: VAlign.MIDDLE,
                    color: text.color ?? color,
                    layer
                })
            }
        }
    }


    /** Cell texts of an ACAD_TABLE that its synthesized geometry draws (non-empty text cells).
     * @param {object} entity Raw DXF ACAD_TABLE entity.
     * @returns {string[]} Texts after DXF escape decoding, empty strings dropped.
     */
    _AcadTableCellTexts(entity) {
        const cells = Array.isArray(entity?.cells) ? entity.cells : []
        const texts = []
        for (const cell of cells) {
            if (!cell || (cell.type !== undefined && Number(cell.type) !== 1)) {
                continue
            }
            const text = ParseSpecialChars(String(cell.text ?? ""))
            if (text.trim() !== "") {
                texts.push(text)
            }
        }
        return texts
    }

    /** ACAD_TABLE (AutoCAD 표):
     *  - DXF 가 표를 미리 그려 둔 익명 블록(그룹 2, 보통 "*T1")을 담고 있으면 그 블록을 INSERT 처럼
     *    배치한다 — 테두리 선과 셀 문자가 블록 안에 정확히 들어 있어 병합 셀·정렬까지 그대로다.
     *  - 블록이 없거나 비어 있는 DXF 는 행 높이(141)·열 너비(142)·셀 문자로 테두리와 글자를 합성한다.
     * @param {object} entity Raw DXF ACAD_TABLE entity.
     * @param {?BlockContext} blockCtx
     * @returns {Generator<Entity>}
     */
    *_DecomposeAcadTable(entity, blockCtx) {
        CheckFinitePoint(entity.position, "table insertion point")
        const blockName = entity.blockName
        const block = blockName ? this.blocks.get(blockName) : null
        if (block && block.HasGeometry()) {
            /* Direction vector (11/21): the table's horizontal axis. Tables carry no scale.
             * The INSERT parser calls this field rotation (deg, CCW).
             */
            const dir = entity.direction
            let rotation = 0
            if (dir && Number.isFinite(dir.x) && Number.isFinite(dir.y) &&
                Math.abs(dir.x) + Math.abs(dir.y) > 1e-12) {
                rotation = Math.atan2(dir.y, dir.x) * 180 / Math.PI
            }
            this._ProcessInsert({
                type: "INSERT",
                name: blockName,
                position: entity.position,
                rotation,
                xScale: 1,
                yScale: 1,
                extrusionDirection: entity.extrusionDirection,
                layer: entity.layer,
                color: entity.color,
                trueColor: entity.trueColor,
                colorIndex: entity.colorIndex,
                lineType: entity.lineType,
                lineTypeScale: entity.lineTypeScale
            }, blockCtx)
            return
        }
        yield* this._SynthesizeAcadTable(entity, blockCtx)
    }

    /** Draw an ACAD_TABLE whose anonymous block is missing or empty: grid lines from the column
     * widths (142) and row heights (141), cell texts centred in their cells. The insertion point
     * (10) is the top-left corner and rows grow downward along -Y of the table frame.
     * @param {object} entity Raw DXF ACAD_TABLE entity.
     * @param {?BlockContext} blockCtx
     * @returns {Generator<Entity>}
     */
    *_SynthesizeAcadTable(entity, blockCtx) {
        const pos = entity.position
        let widths = Array.isArray(entity.columnWidths) ? entity.columnWidths.map(Number) : []
        let heights = Array.isArray(entity.rowHeights) ? entity.rowHeights.map(Number) : []
        const columnCount = Math.floor(Number(entity.columnCount))
        const rowCount = Math.floor(Number(entity.rowCount))
        if (widths.length === 0 && columnCount > 0) {
            /* Widths missing: split the table into equal columns? Without any width the table has
             * no known extent, so do not guess one.
             */
            return
        }
        if (heights.length === 0 && rowCount > 0) {
            return
        }
        const cols = widths.length
        const rows = heights.length
        if (cols === 0 || rows === 0 ||
            widths.some(v => !Number.isFinite(v) || v <= 0) ||
            heights.some(v => !Number.isFinite(v) || v <= 0)) {
            console.warn("ACAD_TABLE without usable column widths / row heights, skipped")
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        const dir = entity.direction
        const angle = (dir && Number.isFinite(dir.x) && Number.isFinite(dir.y) &&
            Math.abs(dir.x) + Math.abs(dir.y) > 1e-12) ? Math.atan2(dir.y, dir.x) : 0
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        /* Table frame: x to the right along the direction vector, y downward (negative). */
        const ToWorld = (lx, ly) => ({x: pos.x + lx * cos - ly * sin, y: pos.y + lx * sin + ly * cos})
        const xs = [0]
        for (const w of widths) xs.push(xs[xs.length - 1] + w)
        const ys = [0]
        for (const h of heights) ys.push(ys[ys.length - 1] - h)

        const vertices = []
        for (let r = 0; r <= rows; r++) {
            vertices.push(ToWorld(xs[0], ys[r]), ToWorld(xs[cols], ys[r]))
        }
        for (let c = 0; c <= cols; c++) {
            vertices.push(ToWorld(xs[c], ys[0]), ToWorld(xs[c], ys[rows]))
        }
        yield new Entity({
            type: Entity.Type.LINE_SEGMENTS,
            vertices, layer, color
        })

        if (!this.textRenderer.canRender) {
            return
        }
        const cells = Array.isArray(entity.cells) ? entity.cells : []
        const rotation = angle * 180 / Math.PI
        for (let i = 0; i < cells.length; i++) {
            const cell = cells[i]
            if (!cell || (cell.type !== undefined && Number(cell.type) !== 1)) {
                continue
            }
            const text = ParseSpecialChars(String(cell.text ?? ""))
            if (text.trim() === "") {
                continue
            }
            const r = Math.floor(i / cols)
            const c = i % cols
            if (r >= rows) {
                continue
            }
            const cellHeight = Number(cell.textHeight)
            let fontSize = cellHeight > 0 ? cellHeight : heights[r] * 0.6
            /* Keep the text inside its cell: shrink it when a narrow column cannot hold it. */
            const unitWidth = this.textRenderer.GetLineWidth(text, 1)
            if (unitWidth > 0) {
                fontSize = Math.min(fontSize, (widths[c] * 0.9) / unitWidth)
            }
            const center = ToWorld((xs[c] + xs[c + 1]) / 2, (ys[r] + ys[r + 1]) / 2)
            yield* this.textRenderer.Render({
                text,
                fontSize,
                startPos: center,
                rotation,
                hAlign: HAlign.CENTER,
                vAlign: VAlign.MIDDLE,
                color, layer
            })
        }
    }

    /**
     * @param {Vector2[]} loop Loop vertices.
     * @param {number[] | null} result Resulting coordinates appended to this array.
     * @returns {number[]} Each pair of numbers form vertex coordinate. This format is required for
     *  `earcut` library.
     */
    _GetBoundaryLoopCoords(loop, result) {
        if (!result) {
            result = []
        }
        for (const v of loop) {
            result.push(v.x)
            result.push(v.y)
        }
        return result
    }

    *_DecomposeHatch(entity, blockCtx) {
        const boundaryLoops = this._GetHatchBoundaryLoops(entity)
        if (boundaryLoops.length == 0) {
            console.warn("HATCH entity with empty boundary loops array " +
                "(perhaps some loop types are not implemented yet)")
            return
        }

        const style = entity.hatchStyle ?? 0
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        let filteredBoundaryLoops = null

        /* Make external loop first, outermost the second, all the rest in arbitrary order. Now is
         * required only for solid infill.
         */
        boundaryLoops.sort((a, b) => {
            if (a.isExternal != b.isExternal) {
                return a.isExternal ? -1 : 1
            }
            if (a.isOutermost != b.isOutermost) {
                return a.isOutermost ? -1 : 1
            }
            return 0
        })

        if (style == HatchStyle.THROUGH_ENTIRE_AREA) {
            /* Leave external loops only. A hatch can have several of them - the inner structure is
             * what this style ignores, not the other outlines.
             */
            filteredBoundaryLoops = []
            for (const loop of boundaryLoops) {
                if (loop.isExternal) {
                    filteredBoundaryLoops.push(loop.vertices)
                }
            }
            if (filteredBoundaryLoops.length == 0) {
                filteredBoundaryLoops = null
            }

        } else if (style == HatchStyle.OUTERMOST) {
            /* Leave external and outermost loop. */
            filteredBoundaryLoops = []
            for (const loop of boundaryLoops) {
                if (loop.isExternal || loop.isOutermost) {
                    filteredBoundaryLoops.push(loop.vertices)
                }
            }
            if (filteredBoundaryLoops.length == 0) {
                filteredBoundaryLoops = null
            }
        }

        if (!filteredBoundaryLoops) {
            /* Fall-back to full list. */
            filteredBoundaryLoops = boundaryLoops.map(loop => loop.vertices)
        }

        const calc = new HatchCalculator(filteredBoundaryLoops, style)

        if (entity.isSolid) {
            /* Each region is triangulated on its own: the loops of one hatch may well be disjoint
             * areas rather than a single contour with its islands.
             */
            for (const {contour, holes} of calc.GetSolidRegions()) {
                const coords = this._GetBoundaryLoopCoords(contour)
                const vertices = [...contour]
                const holeIndices = []
                for (const hole of holes) {
                    holeIndices.push(coords.length / 2)
                    this._GetBoundaryLoopCoords(hole, coords)
                    vertices.push(...hole)
                }
                const indices = earcut(coords, holeIndices)
                if (indices.length == 0) {
                    continue
                }
                yield new Entity({
                    type: Entity.Type.TRIANGLES,
                    vertices, indices, layer, color
                })
            }
            return
        }

        let pattern = null
        if (entity.definitionLines) {
            pattern = new Pattern(entity.definitionLines, entity.patternName, false)
        }
        /* QCAD embeds a single 45 degree solid line into every hatch it exports, whatever the
         * pattern is named, so a definition of that shape may be a placeholder for the named
         * pattern - but it may equally be the truth, because ANSI31 is that line. Only the named
         * pattern can tell the two apart, and where it agrees the embedded copy is the one to
         * keep: it records the spacing the hatch was actually drawn at, while the registry's has
         * still to be scaled, and `$MEASUREMENT` says by how much and is wrong by a factor of 25.4
         * in six of the drawings in test-data/.
         */
        if ((pattern == null || pattern.isQcadDefault) && entity.patternName) {
            const _pattern = LookupPattern(entity.patternName, this.isMetric)
            if (!_pattern) {
                console.log(`Hatch pattern with name ${entity.patternName} not found ` +
                            `(metric: ${this.isMetric})`)
            } else if (pattern == null || pattern.ContradictsNamedPattern(_pattern)) {
                pattern = _pattern
            }
        }
        if (pattern == null) {
            pattern = LookupPattern("ANSI31")
        }

        if (!pattern) {
            return
        }

        const seedPoints = entity.seedPoints ? entity.seedPoints : [{x: 0, y: 0}]

        for (const seedPoint of seedPoints) {

            /* Seems pattern transform is not applied at all if using lines definition embedded into
             * HATCH entity (according to observation of AutoDesk viewer behavior).
             */
            const patTransform = pattern.offsetInLineSpace ? calc.GetPatternTransform({
                seedPoint,
                angle: entity.patternAngle,
                scale: entity.patternScale
            }) : new Matrix3()

            for (const line of pattern.lines) {
                yield* this._DecomposeHatchPatternLine(line, calc, patTransform,
                                                       pattern.offsetInLineSpace,
                                                       {layer, color})
            }
        }
    }

    /**
     * Generate segments for one line of a hatch pattern. The pattern line defines a whole family
     * of parallel lines, each one `offset` further than the previous one; this covers the part of
     * the family which intersects the hatch bounding box.
     * @param {Object} line Pattern line definition.
     * @param {HatchCalculator} calc
     * @param {Matrix3} patTransform Pattern transform, identity matrix when the pattern is taken
     *  from the lines definition embedded into the HATCH entity.
     * @param {Boolean} offsetInLineSpace Pattern offsets are already rotated by the line angle.
     * @param {Object} renderParams `layer` and `color` for produced entities.
     */
    *_DecomposeHatchPatternLine(line, calc, patTransform, offsetInLineSpace, renderParams) {
        let offsetX
        let offsetY
        if (offsetInLineSpace) {
            offsetX = line.offset.x
            offsetY = line.offset.y
        } else {
            const sin = Math.sin(-(line.angle ?? 0))
            const cos = Math.cos(-(line.angle ?? 0))
            offsetX = line.offset.x * cos - line.offset.y * sin
            offsetY = line.offset.x * sin + line.offset.y * cos
        }

        /* Normalize offset so that Y is always non-negative. Inverting offset vector direction
         * does not change lines positions.
         */
        if (offsetY < 0) {
            offsetY = -offsetY
            offsetX = -offsetX
        }

        const lineTransform = calc.GetLineTransform({
            patTransform,
            basePoint: line.base,
            angle: line.angle ?? 0
        })

        const bbox = calc.GetBoundingBox(lineTransform)
        const margin = (bbox.max.x - bbox.min.x) * 0.05

        /* First determine range of line indices. Line with index 0 goes through base point
         * (which is [0; 0] in line coordinates system). Line with index `n`` starts in `n`
         * offset vectors added to the base point.
         */
        let minLineIdx, maxLineIdx
        if (offsetY == 0) {
            /* Degenerated to single line. */
            minLineIdx = 0
            maxLineIdx = 0
        } else {
            minLineIdx = Math.ceil(bbox.min.y / offsetY)
            maxLineIdx = Math.floor(bbox.max.y / offsetY)
        }

        if (maxLineIdx - minLineIdx > MAX_HATCH_LINES) {
            console.warn("Too many lines produced by hatching pattern")
            return
        }

        let dashPatLength
        if (line.dashes && line.dashes.length > 1) {
            dashPatLength = 0
            for (const dash of line.dashes) {
                if (dash < 0) {
                    dashPatLength -= dash
                } else {
                    dashPatLength += dash
                }
            }
        } else {
            dashPatLength = null
        }

        const ocsTransform = lineTransform.clone().invert()

        for (let lineIdx = minLineIdx; lineIdx <= maxLineIdx; lineIdx++) {
            yield* this._DecomposeHatchLine(line.dashes, calc, {
                y: lineIdx * offsetY,
                xBase: lineIdx * offsetX,
                xStart: bbox.min.x - margin,
                xEnd: bbox.max.x + margin,
                ocsTransform,
                dashPatLength
            }, renderParams)
        }
    }

    /**
     * Generate segments for a single line of a hatch pattern line family, clipping it against the
     * boundary loops and applying the dash pattern if there is one.
     * @param {?number[]} dashes Dash pattern of the pattern line, negative values are spaces.
     * @param {HatchCalculator} calc
     * @param {Object} lineParams Position of the line in line space (`y`, `xBase`, `xStart`,
     *  `xEnd`), `ocsTransform` back into OCS, and `dashPatLength` (null for a solid line).
     * @param {Object} renderParams `layer` and `color` for produced entities.
     */
    *_DecomposeHatchLine(dashes, calc, {y, xBase, xStart, xEnd, ocsTransform, dashPatLength},
                         {layer, color}) {

        const lineLength = xEnd - xStart
        const start = new Vector2(xStart, y).applyMatrix3(ocsTransform)
        const end = new Vector2(xEnd, y).applyMatrix3(ocsTransform)
        const lineVec = end.clone().sub(start)
        const clippedSegments = calc.ClipLine([start, end])

        function GetParam(x) {
            return (x - xStart) / lineLength
        }

        function RenderSegment(seg) {
            const p1 = lineVec.clone().multiplyScalar(seg[0]).add(start)
            const p2 = lineVec.clone().multiplyScalar(seg[1]).add(start)
            if (seg[1] - seg[0] <= Number.EPSILON) {
                return new Entity({
                    type: Entity.Type.POINTS,
                    vertices: [p1],
                    layer, color
                })
            }
            return new Entity({
                type: Entity.Type.LINE_SEGMENTS,
                vertices: [p1, p2],
                layer, color
            })
        }

        /** Clip segment against `clippedSegments`. */
        function *ClipSegment(segStart, segEnd) {
            for (const seg of clippedSegments) {
                if (seg[0] >= segEnd) {
                    return
                }
                if (seg[1] <= segStart) {
                    continue
                }
                const _start = Math.max(segStart, seg[0])
                const _end = Math.min(segEnd, seg[1])
                yield [_start, _end]
                segStart = _end
            }
        }

        if (dashPatLength === null) {
            /* Single solid line. */
            for (const seg of clippedSegments) {
                yield RenderSegment(seg)
            }
            return
        }

        /* Determine range for segment indices. One segment is one full sequence of dashes. */
        const minSegIdx = Math.floor((xStart - xBase) / dashPatLength)
        const maxSegIdx = Math.floor((xEnd - xBase) / dashPatLength)
        if (maxSegIdx - minSegIdx >= MAX_HATCH_SEGMENTS) {
            console.warn("Too many segments produced by hatching pattern line")
            return
        }

        for (let segIdx = minSegIdx; segIdx <= maxSegIdx; segIdx++) {
            let segStartParam = GetParam(xBase + segIdx * dashPatLength)

            for (let dashLength of dashes) {
                const isSpace = dashLength < 0
                if (isSpace) {
                    dashLength = -dashLength
                }
                const dashLengthParam = dashLength / lineLength
                if (!isSpace) {
                    for (const seg of ClipSegment(segStartParam,
                                                  segStartParam + dashLengthParam)) {
                        yield RenderSegment(seg)
                    }
                }
                segStartParam += dashLengthParam
            }
        }
    }

    /**
     * @typedef {Object} HatchBoundaryLoop
     * @property {Vector2[]} vertices List of points in OCS coordinates.
     * @property {Boolean} isExternal
     * @property {Boolean} isOutermost
     */

    /** @returns {HatchBoundaryLoop[]} Each loop is a list of points in OCS coordinates. */
    _GetHatchBoundaryLoops(entity) {
        if (!entity.boundaryLoops) {
            return []
        }

        const result = []

        const AddPoints = (vertices, points) => {
            const n = points.length
            if (n == 0) {
                return
            }
            if (vertices.length == 0) {
                vertices.push(points[0])
            } else {
                const lastPt = vertices[vertices.length - 1]
                if (lastPt.x != points[0].x || lastPt.y != points[0].y) {
                    vertices.push(points[0])
                }
            }
            for (let i = 1; i < n; i++) {
                vertices.push(points[i])
            }
        }

        for (const loop of entity.boundaryLoops) {
            /* A textbox path (group 92 bit 8) is the bounding box of a text entity the
             * associative hatch was created from, not a piece of its outline: AutoCAD writes one
             * per label in the boundary set, and hatching them paints a rectangle wherever that
             * label happens to sit. They are marked external like a real outline, so the style
             * filters below keep them. ezdxf ignores them when building hatch paths
             * (`filter_text_boxes`) and the Autodesk viewer shows no such rectangles; that they
             * may be the box of text *inside* the hatch, where island detection would want them
             * as holes, does not change what they are - a text box is never a fill area.
             */
            if (loop.isTextbox) {
                continue
            }

            const vertices = []

            if (loop.type & 2) {
                /* Polyline. */
                for (let vtxIdx = 0; vtxIdx < loop.polyline.vertices.length; vtxIdx++) {
                    const vtx = loop.polyline.vertices[vtxIdx]
                    if ((vtx.bulge ?? 0) == 0) {
                        vertices.push(new Vector2(vtx.x, vtx.y))
                    } else {
                        const prevVtx = loop.polyline.vertices[vtxIdx == 0 ?
                            loop.polyline.vertices.length - 1 : vtxIdx - 1]
                        if ((prevVtx.bulge ?? 0) == 0) {
                            /* Start vertex is not produced by _GenerateBulgeVertices(). */
                            vertices.push(new Vector2(vtx.x, vtx.y))
                        }
                        const nextVtx = loop.polyline.vertices[
                            vtxIdx == loop.polyline.vertices.length - 1 ? 0 : vtxIdx + 1]
                        this._GenerateBulgeVertices(vertices, vtx, nextVtx, vtx.bulge)
                    }
                }

            } else if (loop.edges && loop.edges.length > 0) {
                for (const edge of loop.edges) {
                    switch (edge.type) {
                    case 1:
                        /* Line segment. */
                        AddPoints(vertices, [new Vector2(edge.start.x, edge.start.y),
                                             new Vector2(edge.end.x, edge.end.y)])
                        break
                    case 2: {
                        /* Circular arc. */
                        const arcVertices = []
                        this._GenerateArcVertices({
                            vertices: arcVertices,
                            center: edge.start,
                            radius: edge.radius,
                            startAngle: edge.startAngle,
                            endAngle: edge.endAngle,
                            ccwAngleDir: edge.isCcw
                        })
                        AddPoints(vertices, arcVertices)
                        break
                    }
                    case 3: {
                        /* Elliptic arc. */
                        const center = edge.start
                        const majorAxisEndPoint = edge.end
                        const xR = Math.sqrt(majorAxisEndPoint.x * majorAxisEndPoint.x +
                                             majorAxisEndPoint.y * majorAxisEndPoint.y)
                        const axisRatio = edge.radius
                        const yR = xR * axisRatio
                        const rotation = Math.atan2(majorAxisEndPoint.y, majorAxisEndPoint.x)
                        const arcVertices = []
                        this._GenerateArcVertices({
                            vertices: arcVertices,
                            center,
                            radius: xR,
                            startAngle: edge.startAngle,
                            endAngle: edge.endAngle,
                            yRadius: yR,
                            ccwAngleDir: edge.isCcw
                        })
                        if (rotation !== 0) {
                            //XXX should account angDir?
                            const cos = Math.cos(rotation)
                            const sin = Math.sin(rotation)
                            for (const v of arcVertices) {
                                const tx = v.x - center.x
                                const ty = v.y - center.y
                                /* Rotate the vertex around the ellipse center point. */
                                v.x = tx * cos - ty * sin + center.x
                                v.y = tx * sin + ty * cos + center.y
                            }
                        }
                        AddPoints(vertices, arcVertices)
                        break
                    }
                    case 4:
                        /* Spline. */
                        if (!edge.controlPoints) {
                            //XXX a spline given by fit points has no control points to interpolate,
                            //and converting one form to the other is the same unsolved gap as for
                            //SPLINE entities. Skipping the edge leaves the loop open, which is what
                            //dropping the whole path used to do.
                            console.warn("Hatch boundary spline edge without control points")
                            break
                        }
                        const controlPoints = edge.controlPoints.map(p => [p.x, p.y])
                        const subdivisions = controlPoints.length * SPLINE_SUBDIVISION
                        const step = 1 / subdivisions
                        for (let i = 0; i <= subdivisions; i++) {
                            const pt = this._InterpolateSpline(i * step, edge.degreeOfSplineCurve,
                                                               controlPoints,
                                                               edge.knotValues)
                            vertices.push(new Vector2(pt[0], pt[1]))
                        }
                        break
                    default:
                        console.warn("Unhandled hatch boundary loop edge type: " + edge.type)
                    }
                }
            }

            if (vertices.length > 2) {
                const first = vertices[0]
                const last = vertices[vertices.length - 1]
                if (last.x == first.x && last.y == first.y) {
                    vertices.length = vertices.length - 1
                }
            }
            if (vertices.length > 2) {
                result.push({
                    vertices,
                    isExternal: loop.isExternal,
                    isOutermost: loop.isOutermost
                })
            }
        }

        return result
    }

    _GetDimStyleValue(valueName, entity, style) {
        const entries = entity?.xdata?.ACAD?.DSTYLE?.values
        if (entries) {
            let isVarCode = true
            let found = false
            for (const e of entries) {
                if (isVarCode) {
                    if (e.code != 1070) {
                        /* Unexpected group code. */
                        break
                    }
                    if (dimStyleCodes.get(e.value) == valueName) {
                        found = true
                    }
                } else if (found) {
                    return e.value
                }
                isVarCode = !isVarCode
            }
        }
        if (style && style.hasOwnProperty(valueName)) {
            return style[valueName]
        }
        if (this.vars.has(valueName)) {
            return this.vars.get(valueName)
        }
        if (DEFAULT_VARS.hasOwnProperty(valueName)) {
            const value = DEFAULT_VARS[valueName]
            if (value instanceof Function) {
                return value.call(this)
            }
            return value
        }
        return null
    }

    /**
     * Updates batches directly.
     * @param {object} entity Raw DXF INSERT entity.
     * @param {?BlockContext} blockCtx Nested block insert when non-null.
     */
    _ProcessInsert(entity, blockCtx = null) {
        if (blockCtx) {
            if (blockCtx.IsRecursiveReference(entity.name)) {
                console.warn("Recursive block reference: " +
                             blockCtx.DescribeBlockPath(entity.name))
                return
            }
            /* Flatten nested blocks definition. */
            const block = this.blocks.get(entity.name)
            if (!block) {
                console.warn("Unresolved nested block reference: " + entity.name)
                return
            }
            const nestedCtx = blockCtx.NestedBlockContext(block, entity)
            /* BYBLOCK entities of the nested block take the color of their own INSERT (which may
             * be a sentinel of the enclosing block in turn). v2.6.
             */
            nestedCtx.byBlockColor = this._GetEntityColor(entity, blockCtx)
            if (block.data.entities) {
                for (const child of block.data.entities) {
                    /* v2.5: nested block entities went straight to the decomposer, so 60=1 hidden
                     * entities and entities on frozen layers inside a block-in-block were drawn.
                     */
                    if (!this._FilterEntity(child)) {
                        continue
                    }
                    this._ProcessDxfEntity(child, nestedCtx)
                }
            }
            return
        }

        const block = this.blocks.get(entity.name)
        if (!block) {
            console.warn("Unresolved block reference in INSERT: " + entity.name)
            return
        }
        if (!block.HasGeometry()) {
            return
        }

        /* XCLIP: an INSERT whose extension dictionary holds an enabled SPATIAL_FILTER only shows
         * the part of the block inside the clipping polygon. The regular instancing path below
         * draws the whole block, so clipped references are clipped per instance instead.
         */
        const clip = this.clips.get(String(entity.handle ?? "").trim().toUpperCase())
        if (clip) {
            this._ProcessClippedInsert(entity, block, clip)
            return
        }

        const layer = this._GetEntityLayer(entity, null)
        const color = this._GetEntityColor(entity, null)
        const lineType = this._GetLineType(entity, null, null)
        const baseTransform = block.InstantiationContext().GetInsertionTransform(entity)

        /* Update bounding box and origin with transformed block bounds corner points. */
        const bounds = block.bounds
        this._UpdateBounds(new Vector2(bounds.minX, bounds.minY).applyMatrix3(baseTransform))
        this._UpdateBounds(new Vector2(bounds.maxX, bounds.maxY).applyMatrix3(baseTransform))
        this._UpdateBounds(new Vector2(bounds.minX, bounds.maxY).applyMatrix3(baseTransform))
        this._UpdateBounds(new Vector2(bounds.maxX, bounds.minY).applyMatrix3(baseTransform))

        /* MINSERT (columnCount x rowCount): the parser already reads groups 70/71/44/45, but the
         * grid was ignored ("XXX grid instancing not supported yet"), so only one cell appeared.
         * Array spacing is measured along the INSERT's rotated X/Y axes, unscaled.
         */
        const columns = Math.max(1, Math.min(1000, Math.floor(Number(entity.columnCount) || 1)))
        const rows = Math.max(1, Math.min(1000, Math.floor(Number(entity.rowCount) || 1)))
        const colSpacing = Number(entity.columnSpacing) || 0
        const rowSpacing = Number(entity.rowSpacing) || 0
        const angle = (Number(entity.rotation) || 0) * Math.PI / 180
        const cosA = Math.cos(angle), sinA = Math.sin(angle)

        for (let c = 0; c < columns; c++) {
            for (let r = 0; r < rows; r++) {
                let transform = baseTransform
                if (c !== 0 || r !== 0) {
                    const ox = c * colSpacing, oy = r * rowSpacing
                    const shiftX = ox * cosA - oy * sinA
                    const shiftY = ox * sinA + oy * cosA
                    transform = new Matrix3().copy(baseTransform)
                    MatrixTranslate(transform, shiftX, shiftY)
                    this._UpdateBounds(new Vector2(bounds.minX, bounds.minY).applyMatrix3(transform))
                    this._UpdateBounds(new Vector2(bounds.maxX, bounds.maxY).applyMatrix3(transform))
                    this._UpdateBounds(new Vector2(bounds.minX, bounds.maxY).applyMatrix3(transform))
                    this._UpdateBounds(new Vector2(bounds.maxX, bounds.minY).applyMatrix3(transform))
                }
                /* A mirrored placement (det < 0) turns the block's shared glyph geometry inside
                 * out, and shared batches have no per-placement correction. When the block
                 * carries single-line text, decompose this placement on its own so
                 * ReadableTextMirrorFix() can see the mirror (see _ProcessMirroredInsertInstance).
                 */
                if (Det2(transform) < 0 && this._BlockNeedsMirrorBake(block)) {
                    this._ProcessMirroredInsertInstance(block, entity, transform)
                    continue
                }
                this.usedBlocks.add(entity.name)
                const matrix = new Matrix3().copy(transform)
                MatrixTranslate(matrix, -this.origin.x, -this.origin.y)
                //XXX grid instancing not supported yet
                if (block.flatten) {
                    for (const batch of block.batches) {
                        this._FlattenBatch(batch, layer, color, lineType, matrix)
                    }
                } else {
                    const key = new BatchingKey(layer, entity.name, BatchingKey.GeometryType.BLOCK_INSTANCE,
                                                color, lineType)
                    const batch = this._GetBatch(key)
                    batch.PushInstanceTransform(matrix)
                }
            }
        }
    }

    /** Flatten block definition batch. It is merged into suitable instant rendering batch. */
    _FlattenBatch(blockBatch, layerName, blockColor, blockLineType, transform) {
        /* AutoCAD layer inheritance: only entities on layer "0" inside a block definition take
         * the INSERT's layer (their batch has no layer name). An entity on its own layer keeps it
         * - so a layer that is OFF also hides the block content on it and the layer toggle
         * controls it (v2.5). Previously the INSERT layer replaced every block entity's layer.
         */
        const targetLayerName = blockBatch.key.layerName ?? layerName
        const layer = targetLayerName ? this._GetLayer(targetLayerName) : null
        let color, lineType = 0
        if (blockBatch.key.color === ColorCode.BY_BLOCK) {
            color = blockColor
        } else if (blockBatch.key.color === ColorCode.BY_LAYER) {
            /* BYLAYER: the entity's own layer color, else the INSERT layer color. `?? 0` here was
             * the v2.5 green-bar regression: a layer name the LAYER table spells differently (or a
             * layer record without color) left `layer` undefined and color 0 (black), which the
             * dark-background contrast rule flips to white. v2.6 falls back to the INSERT layer and
             * finally to white, never to black.
             */
            color = layer?.color ?? (layerName ? this._GetLayer(layerName)?.color : undefined) ?? 0xffffff
        } else {
            color = blockBatch.key.color
        }
        //XXX line type
        /* Text keeps its own batch key and render order when a block is flattened. */
        const key = new BatchingKey(layer ? layer.name : targetLayerName, null,
                                    blockBatch.key.geometryType, color, lineType,
                                    blockBatch.key.isText, blockBatch.key.isMask,
                                    blockBatch.key.ribbon ?? 0)
        const batch = this._GetBatch(key)
        batch.Merge(blockBatch, transform)
    }

    /** Whether the block definition (or a nested block it references) contains single-line text
     * whose glyphs need a per-placement readable correction when an INSERT mirrors the block.
     * MTEXT has no text generation flags and is left as the block defines it. Cached per block.
     * @param {Block} block
     * @returns {boolean}
     */
    _BlockNeedsMirrorBake(block) {
        if (this._mirrorTextCache.has(block)) {
            return this._mirrorTextCache.get(block)
        }
        /* Set first so a recursive block reference cannot re-enter this block. */
        this._mirrorTextCache.set(block, false)
        let result = false
        const entities = block.data?.entities
        if (Array.isArray(entities)) {
            for (const entity of entities) {
                if (!entity || typeof entity !== "object") {
                    continue
                }
                if (entity.type === "TEXT" || entity.type === "ATTRIB") {
                    result = true
                    break
                }
                if (entity.type === "INSERT") {
                    const nested = this.blocks.get(entity.name)
                    if (nested && nested !== block && this._BlockNeedsMirrorBake(nested)) {
                        result = true
                        break
                    }
                }
            }
        }
        this._mirrorTextCache.set(block, result)
        return result
    }

    /** Draw one placement of a block whose insertion transform mirrors the block (det < 0).
     *
     * Text inside a block definition is laid out once in block coordinates and shared by every
     * placement. A mirrored placement flips that shared glyph geometry, and a shared batch has no
     * way to fix one placement without the others. So this placement is decomposed on its own
     * with a context whose transform is the placement transform: ReadableTextMirrorFix() then sees
     * the mirror and keeps each TEXT / ATTRIB upright (AutoCAD MIRRTEXT=0 style), while the rest
     * of the geometry is still mirrored like the block reference asks. The batches produced are
     * written to top-level batches the same way a flattened block is.
     *
     * @param {Block} block Block definition of the INSERT.
     * @param {object} insertEntity Raw INSERT entity, its layer and color are inherited.
     * @param {Matrix3} storedTransform Placement transform of the block definition batches
     *  (block.offset already compensated), as GetInsertionTransform() returns it.
     */
    _ProcessMirroredInsertInstance(block, insertEntity, storedTransform) {
        const layer = this._GetEntityLayer(insertEntity, null)
        const color = this._GetEntityColor(insertEntity, null)
        const offset = block.offset
        /* Raw block entities are in block coordinates, before block.offset is subtracted. */
        const transform = new Matrix3().copy(storedTransform)
        transform.multiply(new Matrix3().makeTranslation(-offset.x, -offset.y))
        /* Unique temporary block name so the temporary batches cannot collide with the block's
         * own definition batches or with those of another mirrored placement.
         */
        const name = `\u0001mirror:${block.data.name}:${++this._mirrorBlockSerial}`
        const tempBlock = new Block(Object.assign({}, block.data, { name }))
        this.blocks.set(name, tempBlock)
        try {
            const ctx = tempBlock.DefinitionContext()
            ctx.transform = transform
            /* Keep the original name on the expansion path for recursive reference detection. */
            ctx.blockPath = [block.data.name]
            const entities = block.data?.entities ?? []
            for (const entity of entities) {
                if (!this._FilterEntity(entity)) {
                    continue
                }
                this._ProcessDxfEntity(entity, ctx)
            }
            if (tempBlock.offset === null) {
                return
            }
            /* Definition batches hold vertices shifted by tempBlock.offset. Move them to scene
             * coordinates (origin-shifted) like a flattened block instance.
             */
            const matrix = new Matrix3().makeTranslation(tempBlock.offset.x - this.origin.x,
                                                       tempBlock.offset.y - this.origin.y)
            for (const batch of tempBlock.batches) {
                this._FlattenBatch(batch, layer, color, 0, matrix)
            }
        } finally {
            for (const batch of tempBlock.batches) {
                this.batches.remove(batch)
            }
            this.blocks.delete(name)
        }
    }

    /** Number of copies an INSERT draws (MINSERT columnCount x rowCount). */
    _InsertCopies(entity) {
        const columns = Math.max(1, Math.min(1000, Math.floor(Number(entity.columnCount) || 1)))
        const rows = Math.max(1, Math.min(1000, Math.floor(Number(entity.rowCount) || 1)))
        return columns * rows
    }

    /** Resolve XCLIP filters for top-level INSERTs from the parsed OBJECTS section.
     * @param {{}} dxf Parsed DXF file.
     * @returns {Map<string, {{polygon: Array<{x: number, y: number}>, pieces: Array}>}} Clip per
     *  upper-case INSERT handle, polygons in block coordinates.
     */
    _BuildClipMap(dxf) {
        const clips = new Map()
        const objects = dxf.objects
        if (!objects || !Array.isArray(dxf.entities)) {
            return clips
        }
        const dicts = objects.dictionaries || {}
        const filters = objects.spatialFilters || {}
        const norm = h => (h === null || h === undefined ? null : String(h).trim().toUpperCase())
        for (const entity of dxf.entities) {
            if (!entity || entity.type !== "INSERT") {
                continue
            }
            const xdic = norm(entity.xdicHandle)
            if (!xdic) {
                continue
            }
            const xdicEntries = dicts[xdic]
            if (!xdicEntries) {
                continue
            }
            /* INSERT extension dictionary -> ACAD_FILTER dictionary -> SPATIAL filter object.
             * Some writers put the filter handle straight into the extension dictionary.
             */
            const filterEntry = xdicEntries.ACAD_FILTER ?? xdicEntries.SPATIAL ?? null
            if (!filterEntry) {
                continue
            }
            let filter = filters[filterEntry] ?? null
            if (!filter) {
                const filterEntries = dicts[filterEntry]
                if (filterEntries) {
                    const spatial = filterEntries.SPATIAL ?? filterEntries.SPATIAL_FILTER ?? null
                    filter = spatial ? (filters[spatial] ?? null) : null
                }
            }
            if (!filter) {
                continue
            }
            const clip = this._CreateClip(filter)
            if (clip) {
                clips.set(norm(entity.handle), clip)
            }
        }
        return clips
    }

    /** Build a clip (polygon in block coordinates and its convex pieces) from a SPATIAL_FILTER.
     * @param {{}} filter Parsed SPATIAL_FILTER object.
     * @returns {?{polygon: Array<{x: number, y: number}>, pieces: Array}}
     */
    _CreateClip(filter) {
        if (filter.enabled === false || !Array.isArray(filter.matrix) || filter.matrix.length < 24) {
            return null
        }
        if (filter.inverted) {
            /* An inverted clip keeps what is outside the boundary. Clipping only supports the
             * inside, so leave the reference whole rather than hiding the wrong part.
             */
            return null
        }
        const ext = filter.extrusion
        if (ext && (Math.abs(ext.x ?? 0) > 1e-9 || Math.abs(ext.y ?? 0) > 1e-9 || (ext.z ?? 1) <= 0)) {
            /* Clip planes other than the drawing XY plane are not supported; leave the reference
             * unclipped rather than clipping it wrongly.
             */
            return null
        }
        const m = filter.matrix.slice(-24)
        /* Inverse insert matrix, file order: x' = m0*x + m1*y + m3, y' = m4*x + m5*y + m7.
         * It maps the clip boundary (given in WCS when the clip was made) to block coordinates.
         */
        const [m0, m1, , m3, m4, m5, , m7] = m
        const points = filter.boundary
            .filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))
            .map(p => ({x: m0 * p.x + m1 * p.y + m3, y: m4 * p.x + m5 * p.y + m7}))
        let polygon
        if (points.length === 2) {
            /* A rectangular clip boundary is stored as its two opposite corners. */
            const a = points[0], b = points[1]
            polygon = [{x: a.x, y: a.y}, {x: b.x, y: a.y}, {x: b.x, y: b.y}, {x: a.x, y: b.y}]
        } else if (points.length >= 3) {
            polygon = points
        } else {
            return null
        }
        /* Drop repeated consecutive points and a repeated closing point. */
        const clean = []
        for (const p of polygon) {
            if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
                return null
            }
            const last = clean[clean.length - 1]
            if (last && Math.abs(last.x - p.x) < 1e-9 && Math.abs(last.y - p.y) < 1e-9) {
                continue
            }
            clean.push(p)
        }
        while (clean.length > 1 &&
               Math.abs(clean[0].x - clean[clean.length - 1].x) < 1e-9 &&
               Math.abs(clean[0].y - clean[clean.length - 1].y) < 1e-9) {
            clean.pop()
        }
        if (clean.length < 3 || Math.abs(PolygonSignedArea(clean)) < 1e-9) {
            return null
        }
        return {polygon: clean, pieces: ClipPolygonPieces(clean)}
    }

    /** Drop block definition batches that will never be drawn: blocks only referenced through
     * clipped INSERTs, and blocks that were flattened into top-level batches (a flattened block
     * has no BLOCK_INSTANCE referencing its definition batches). They would otherwise be
     * serialized and transferred to the main thread unused.
     */
    _PruneUnusedBlockBatches() {
        const remove = []
        this.batches.each(batch => {
            const name = batch.key.blockName
            if (name === null || batch.key.IsInstanced() || name === POINT_SHAPE_BLOCK_NAME) {
                return
            }
            const block = this.blocks.get(name)
            if (!this.usedBlocks.has(name) || block?.flatten) {
                remove.push(batch)
            }
        })
        for (const batch of remove) {
            this.batches.remove(batch)
        }
        if (remove.length > 0) {
            console.log(`${remove.length} unused block definition batches dropped`)
        }
    }

    /** Draw a clipped INSERT: the block's geometry is clipped against the clip polygon (in block
     * coordinates) and written to ordinary top-level batches, so each clipped reference gets its
     * own clipped geometry (other references to the same block stay whole).
     * @param {object} entity Raw DXF INSERT entity.
     * @param {Block} block
     * @param {{polygon: Array<{x: number, y: number}>, pieces: Array}} clip
     */
    _ProcessClippedInsert(entity, block, clip) {
        let transform
        try {
            transform = block.InstantiationContext().GetInsertionTransform(entity)
        } catch (error) {
            console.warn("Skipped clipped INSERT with a bad transform:", error)
            return
        }
        /* Block definition batches hold vertices shifted by block.offset (TransformVertex).
         * The clip polygon is in block coordinates, so shift it the same way once.
         */
        const ox = block.offset?.x ?? 0, oy = block.offset?.y ?? 0
        const storedPolygon = clip.polygon.map(p => ({x: p.x - ox, y: p.y - oy}))
        const storedClip = {polygon: storedPolygon, pieces: ClipPolygonPieces(storedPolygon)}
        const insertLayer = this._GetEntityLayer(entity, null)
        const blockColor = this._GetEntityColor(entity, null)
        const toWorld = (x, y) => {
            const v = new Vector2(x, y).applyMatrix3(transform)
            this._UpdateBounds(v)
            return v
        }
        /* v1.0.3: nothing of a batch whose block-space bounds lie wholly outside the clip polygon
         * can survive the clip, so skip clipping its vertices one by one (a huge block clipped to
         * a small window used to pay the per-segment clip cost for the whole block).
         */
        let clipMinX = Infinity, clipMaxX = -Infinity, clipMinY = Infinity, clipMaxY = -Infinity
        for (const p of storedPolygon) {
            if (p.x < clipMinX) clipMinX = p.x
            if (p.x > clipMaxX) clipMaxX = p.x
            if (p.y < clipMinY) clipMinY = p.y
            if (p.y > clipMaxY) clipMaxY = p.y
        }
        let clippedBatchesSkipped = 0
        for (const blockBatch of block.batches) {
            const bb = BatchBounds(blockBatch)
            if (bb === null || bb.maxX < clipMinX || bb.minX > clipMaxX ||
                bb.maxY < clipMinY || bb.minY > clipMaxY) {
                clippedBatchesSkipped++
                continue
            }
            const targetLayerName = blockBatch.key.layerName ?? insertLayer
            const layer = targetLayerName ? this._GetLayer(targetLayerName) : null
            const layerName = layer ? layer.name : targetLayerName
            let color
            if (blockBatch.key.color === ColorCode.BY_BLOCK) {
                color = blockColor
            } else if (blockBatch.key.color === ColorCode.BY_LAYER) {
                /* Same fallback as _FlattenBatch (v2.6): own layer color, else the INSERT layer's,
                 * else white - never 0 (black), which the contrast rule turns into white anyway.
                 */
                color = layer?.color ?? (insertLayer ? this._GetLayer(insertLayer)?.color : undefined) ?? 0xffffff
            } else {
                color = blockBatch.key.color
            }
            const isMask = !!blockBatch.key.isMask
            const gtype = blockBatch.key.geometryType
            const ribbonMode = blockBatch.key.ribbon ?? 0
            if (gtype === BatchingKey.GeometryType.POINTS) {
                const out = this._GetBatch(new BatchingKey(layerName, null,
                    BatchingKey.GeometryType.POINTS, color, 0, blockBatch.key.isText, isMask, ribbonMode))
                const buf = blockBatch.vertices
                for (let i = 0; i + 1 < buf.size; i += 2) {
                    const x = buf.Get(i), y = buf.Get(i + 1)
                    if (PointInPolygon(storedPolygon, x, y)) {
                        const v = toWorld(x, y)
                        out.PushVertex({x: v.x - this.origin.x, y: v.y - this.origin.y})
                    }
                }
            } else if (gtype === BatchingKey.GeometryType.LINES) {
                const out = this._GetBatch(new BatchingKey(layerName, null,
                    BatchingKey.GeometryType.LINES, color, blockBatch.key.lineType ?? 0,
                    blockBatch.key.isText, isMask, ribbonMode))
                const buf = blockBatch.vertices
                for (let i = 0; i + 3 < buf.size; i += 4) {
                    this._EmitClippedSegment(storedClip, buf.Get(i), buf.Get(i + 1),
                        buf.Get(i + 2), buf.Get(i + 3), out, toWorld)
                }
            } else if (gtype === BatchingKey.GeometryType.INDEXED_LINES) {
                const out = this._GetBatch(new BatchingKey(layerName, null,
                    BatchingKey.GeometryType.LINES, color, blockBatch.key.lineType ?? 0,
                    blockBatch.key.isText, isMask, ribbonMode))
                for (const chunk of blockBatch.chunks) {
                    const vbuf = chunk.vertices, ibuf = chunk.indices
                    for (let i = 0; i + 1 < ibuf.size; i += 2) {
                        const a = ibuf.Get(i) * 2, b = ibuf.Get(i + 1) * 2
                        this._EmitClippedSegment(storedClip, vbuf.Get(a), vbuf.Get(a + 1),
                            vbuf.Get(b), vbuf.Get(b + 1), out, toWorld)
                    }
                }
            } else if (gtype === BatchingKey.GeometryType.TRIANGLES) {
                const out = this._GetBatch(new BatchingKey(layerName, null,
                    BatchingKey.GeometryType.TRIANGLES, color, 0, blockBatch.key.isText, isMask, ribbonMode))
                const buf = blockBatch.vertices
                for (let i = 0; i + 5 < buf.size; i += 6) {
                    this._EmitClippedTriangle(storedClip, buf.Get(i), buf.Get(i + 1),
                        buf.Get(i + 2), buf.Get(i + 3), buf.Get(i + 4), buf.Get(i + 5), out, toWorld)
                }
            } else if (gtype === BatchingKey.GeometryType.INDEXED_TRIANGLES) {
                const out = this._GetBatch(new BatchingKey(layerName, null,
                    BatchingKey.GeometryType.TRIANGLES, color, 0, blockBatch.key.isText, isMask, ribbonMode))
                for (const chunk of blockBatch.chunks) {
                    const vbuf = chunk.vertices, ibuf = chunk.indices
                    for (let i = 0; i + 2 < ibuf.size; i += 3) {
                        const a = ibuf.Get(i) * 2, b = ibuf.Get(i + 1) * 2, c = ibuf.Get(i + 2) * 2
                        this._EmitClippedTriangle(storedClip, vbuf.Get(a), vbuf.Get(a + 1),
                            vbuf.Get(b), vbuf.Get(b + 1), vbuf.Get(c), vbuf.Get(c + 1), out, toWorld)
                    }
                }
            }
        }
    }

    _EmitClippedSegment(clip, x1, y1, x2, y2, batch, toWorld) {
        ClipSegmentToPolygon(clip.polygon, x1, y1, x2, y2, (ax, ay, bx, by) => {
            const a = toWorld(ax, ay)
            const b = toWorld(bx, by)
            batch.PushVertex({x: a.x - this.origin.x, y: a.y - this.origin.y})
            batch.PushVertex({x: b.x - this.origin.x, y: b.y - this.origin.y})
        })
    }

    _EmitClippedTriangle(clip, ax, ay, bx, by, cx, cy, batch, toWorld) {
        ClipTriangleToPolygon(clip, ax, ay, bx, by, cx, cy, (x1, y1, x2, y2, x3, y3) => {
            const p1 = toWorld(x1, y1)
            const p2 = toWorld(x2, y2)
            const p3 = toWorld(x3, y3)
            batch.PushVertex({x: p1.x - this.origin.x, y: p1.y - this.origin.y})
            batch.PushVertex({x: p2.x - this.origin.x, y: p2.y - this.origin.y})
            batch.PushVertex({x: p3.x - this.origin.x, y: p3.y - this.origin.y})
        })
    }

    /**
     * Generate entities for shaped polyline (e.g. line resulting in mesh). All segments are shaped
     * (have start/end width). Segments may be bulge.
     * @param {Array<{x: number, y: number}>} vertices
     * @param {?string} layer
     * @param {number} color
     * @param {?number} lineType
     * @param {Boolean} shape True if closed polyline.
     * @returns {Generator<Entity>}
     */
    *_GenerateShapedPolyline(vertices, layer, color, lineType, shape) {
        //XXX
        yield new Entity({
                             type: Entity.Type.POLYLINE,
                             vertices,
                             layer,
                             color,
                             lineType,
                             shape
        })
    }

    /** Flatten a POLYLINE / LWPOLYLINE into ordered segment data: bulge arcs tessellated and
     * per-vertex widths (groups 40/41, or constant width 43) carried along them.
     *
     * @param {object} entity Raw DXF polyline entity.
     * @param {Array<object>} entityVertices Vertices, closing duplicate already removed.
     * @param {boolean} closed True for a closed polyline.
     * @returns {?{pts: Array<{x: number, y: number}>, wS: number[], wE: number[], closed: boolean,
     *  hasWidth: boolean}} `pts` holds the start point of every segment; a closed path's last
     *  segment ends at pts[0], an open path's extra last entry is the end point. wS[i] / wE[i]
     *  are the widths at the start and end of segment i.
     */
    _BuildPolylinePath(entity, entityVertices, closed) {
        const is3d = !!(entity.is3dPolyline || entity.is3dPolygonMesh)
        const constWidth = !is3d && Number(entity.width) > 0 ? Number(entity.width) : 0
        const defStart = !is3d && Number(entity.startWidth) > 0 ? Number(entity.startWidth) : constWidth
        const defEnd = !is3d && Number(entity.endWidth) > 0 ? Number(entity.endWidth) : constWidth
        const startW = v => {
            if (is3d) {
                return 0
            }
            const w = Number(v.startWidth) || 0
            return w > 0 ? w : defStart
        }
        const endW = v => {
            if (is3d) {
                return 0
            }
            const w = Number(v.endWidth) || 0
            return w > 0 ? w : defEnd
        }
        const pts = []
        const wS = []
        const wE = []
        const n = entityVertices.length
        const segCount = closed ? n : n - 1
        for (let i = 0; i < segCount; i++) {
            const a = entityVertices[i]
            const b = entityVertices[(i + 1) % n]
            const w1 = startW(a)
            const w2 = endW(a)
            if (a.bulge && !is3d) {
                /* _GenerateBulgeVertices fills the interior vertices and the end point. */
                const arc = []
                this._GenerateBulgeVertices(arc, a, b, a.bulge)
                if (arc.length === 0) {
                    continue
                }
                let prev = {x: a.x, y: a.y}
                const count = arc.length
                for (let k = 0; k < count; k++) {
                    const cur = arc[k]
                    const f0 = k / count
                    const f1 = (k + 1) / count
                    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > 1e-12) {
                        pts.push(prev)
                        wS.push(w1 + (w2 - w1) * f0)
                        wE.push(w1 + (w2 - w1) * f1)
                    }
                    prev = cur
                }
            } else {
                pts.push({x: a.x, y: a.y})
                wS.push(w1)
                wE.push(w2)
            }
        }
        if (pts.length === 0) {
            return null
        }
        if (!closed) {
            /* End point of the last segment. */
            pts.push({x: entityVertices[n - 1].x, y: entityVertices[n - 1].y})
        }
        let hasWidth = false
        for (let i = 0; i < wS.length; i++) {
            if (wS[i] > 0 || wE[i] > 0) {
                hasWidth = true
                break
            }
        }
        return {pts, wS, wE, closed, hasWidth}
    }

    /** Filled ribbon geometry for a wide polyline: one quad per segment with mitred joins. */
    _BuildRibbonGeometry(path) {
        const {pts, wS, wE, closed} = path
        const segCount = closed ? pts.length : pts.length - 1
        if (segCount < 1) {
            return null
        }
        const normals = new Array(segCount)
        let lastNormal = null
        for (let i = 0; i < segCount; i++) {
            const a = pts[i], b = pts[(i + 1) % pts.length]
            const dx = b.x - a.x, dy = b.y - a.y
            const len = Math.hypot(dx, dy)
            if (len > 1e-12) {
                lastNormal = {x: -dy / len, y: dx / len}
            }
            normals[i] = lastNormal ?? {x: 0, y: 1}
        }
        const vertexCount = pts.length
        const left = new Array(vertexCount)
        const right = new Array(vertexCount)
        for (let v = 0; v < vertexCount; v++) {
            const inSeg = closed ? (v - 1 + segCount) % segCount : v - 1
            const outSeg = closed ? v % segCount : v
            const hasIn = inSeg >= 0 && inSeg < segCount
            const hasOut = outSeg >= 0 && outSeg < segCount
            let n, halfW
            if (hasIn && hasOut) {
                const nA = normals[inSeg], nB = normals[outSeg]
                const w = Math.max(wE[inSeg], wS[outSeg])
                let mx = nA.x + nB.x, my = nA.y + nB.y
                const ml = Math.hypot(mx, my)
                let cosHalf = 0
                if (ml > 1e-9) {
                    mx /= ml
                    my /= ml
                    cosHalf = mx * nA.x + my * nA.y
                }
                if (cosHalf < 0.25) {
                    n = nB
                    halfW = w / 2
                } else {
                    n = {x: mx, y: my}
                    halfW = w / 2 / cosHalf
                }
            } else if (hasOut) {
                n = normals[outSeg]
                halfW = wS[outSeg] / 2
            } else if (hasIn) {
                n = normals[inSeg]
                halfW = wE[inSeg] / 2
            } else {
                continue
            }
            const p = pts[v]
            left[v] = {x: p.x + n.x * halfW, y: p.y + n.y * halfW}
            right[v] = {x: p.x - n.x * halfW, y: p.y - n.y * halfW}
        }
        const vertices = []
        for (let v = 0; v < vertexCount; v++) {
            vertices.push(left[v] ?? pts[v], right[v] ?? pts[v])
        }
        const indices = []
        for (let s = 0; s < segCount; s++) {
            const a = s * 2
            const b = s * 2 + 1
            const j = closed ? (s + 1) % vertexCount : s + 1
            const c = j * 2 + 1
            const d = j * 2
            indices.push(a, b, c, a, c, d)
        }
        return {vertices, indices}
    }

    /** Ribbon geometry of a dashed wide polyline: one quad per visible dash piece. */
    _BuildDashedRibbonGeometry(path, pattern) {
        const {pts, wS, wE, closed} = path
        const segCount = closed ? pts.length : pts.length - 1
        const st = this._CreateDashState(pattern)
        const vertices = []
        const indices = []
        for (let i = 0; i < segCount; i++) {
            const a = pts[i], b = pts[(i + 1) % pts.length]
            const dx = b.x - a.x, dy = b.y - a.y
            const len = Math.hypot(dx, dy)
            if (!(len > 1e-12)) {
                continue
            }
            const intervals = this._DashIntervals(a, b, st)
            if (intervals === null) {
                return null
            }
            if (intervals.length === 0) {
                continue
            }
            const nx = -dy / len, ny = dx / len
            for (const [t0, t1] of intervals) {
                const p0 = {x: a.x + dx * t0, y: a.y + dy * t0}
                const p1 = {x: a.x + dx * t1, y: a.y + dy * t1}
                const w0 = (wS[i] + (wE[i] - wS[i]) * t0) / 2
                const w1 = (wS[i] + (wE[i] - wS[i]) * t1) / 2
                const base = vertices.length
                vertices.push(
                    {x: p0.x + nx * w0, y: p0.y + ny * w0},
                    {x: p0.x - nx * w0, y: p0.y - ny * w0},
                    {x: p1.x - nx * w1, y: p1.y - ny * w1},
                    {x: p1.x + nx * w1, y: p1.y + ny * w1}
                )
                indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
            }
        }
        return {vertices, indices}
    }

    *_DecomposePolyline(entity, blockCtx = null) {

        if (entity.isPolyfaceMesh) {
            yield *this._DecomposePolyfaceMesh(entity, blockCtx)
            return
        }

        let entityVertices, verticesCount
        if (entity.includesCurveFitVertices || entity.includesSplineFitVertices) {
            entityVertices = entity.vertices.filter(v => v.splineVertex || v.curveFittingVertex)
            verticesCount = entityVertices.length
        } else {
            entityVertices = entity.vertices
            verticesCount = entity.vertices.length
        }
        if (entity.shape && verticesCount > 1) {
            const first = entityVertices[0]
            const last = entityVertices[verticesCount - 1]
            if (last.x === first.x && last.y === first.y) {
                /* Closed explicitly as well as by the flag. A closed shape returns to its first
                 * vertex by itself, and the segment from the repeated one is zero-length, so its
                 * bulge and widths do not matter either.
                 */
                entityVertices = entityVertices.slice(0, -1)
                verticesCount--
            }
        }
        if (verticesCount < 2) {
            return
        }
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const closed = !!entity.shape
        const path = this._BuildPolylinePath(entity, entityVertices, closed)
        if (!path) {
            return
        }
        const pattern = this._GetLineTypePattern(entity, layer, blockCtx)

        if (!path.hasWidth) {
            if (pattern) {
                const pairs = this._DashThinPolyline(path.pts, closed, pattern)
                if (pairs) {
                    if (pairs.length > 0) {
                        yield new Entity({type: Entity.Type.LINE_SEGMENTS, vertices: pairs,
                                          layer, color})
                    }
                    return
                }
            }
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: path.pts,
                layer, color,
                lineType: 0,
                shape: closed
            })
            return
        }

        /* Wide polyline: draw the ribbon (filled triangles) instead of the centre line. */
        /* AutoCAD filled dot arrowhead (_DOT / _DOTSMALL / template copies): a closed wide
         * polyline of two vertices whose two segments are semicircles (bulge ±1). Its outer edge is
         * a circle, which AutoCAD draws, while the reference CAD app draws this dot marker as a
         * filled diamond ◆ of the same bounding size. v2.5 draws the diamond so dimension dots
         * match the app the field screenshots compare against.
         */
        const dot = this._GetDotArrowDiamond(entityVertices, closed, path)
        if (dot) {
            yield new Entity({type: Entity.Type.TRIANGLES, vertices: dot,
                              indices: [0, 1, 2, 0, 2, 3], layer, color})
            return
        }
        /* v2.12 thin-line mode ("얇은 선", default ON): a wide polyline is also emitted as a
         * hairline centre line (ribbon = 2) next to its thick ribbon mesh (ribbon = 1). The viewer
         * shows one and hides the other, so switching thin lines needs no scene rebuild. The
         * ribbon stays authored-width for the OFF state (v2.2 behaviour).
         */
        if (pattern) {
            const pairs = this._DashThinPolyline(path.pts, closed, pattern)
            if (pairs && pairs.length > 0) {
                yield new Entity({type: Entity.Type.LINE_SEGMENTS, vertices: pairs,
                                  layer, color, ribbon: 2})
            }
        } else {
            yield new Entity({type: Entity.Type.POLYLINE, vertices: path.pts,
                              layer, color, lineType: 0, shape: closed, ribbon: 2})
        }
        if (pattern) {
            const dashed = this._BuildDashedRibbonGeometry(path, pattern)
            if (dashed) {
                if (dashed.indices.length > 0) {
                    yield new Entity({type: Entity.Type.TRIANGLES, vertices: dashed.vertices,
                                      indices: dashed.indices, layer, color, ribbon: 1})
                }
                return
            }
        }
        const ribbon = this._BuildRibbonGeometry(path)
        if (ribbon) {
            yield new Entity({type: Entity.Type.TRIANGLES, vertices: ribbon.vertices,
                              indices: ribbon.indices, layer, color, ribbon: 1})
        }
    }

    /** Corners of the diamond ◆ for AutoCAD's filled dot arrowhead polyline, null otherwise.
     *
     * The dot is a closed, constant-width polyline of two vertices with bulge ±1 on both
     * segments (two semicircles; outer radius = chord/2 + width/2). v2.2 tessellated it into a
     * 36-gon ribbon, which read as a circle ●. The reference CAD app shows the dot as ◆, so the
     * same bounding size is rendered as a 4-corner diamond oriented along the chord.
     *
     * @param {Array<object>} vertices Raw polyline vertices (closed path, no repeated end).
     * @param {boolean} closed
     * @param {?object} path Result of _BuildPolylinePath().
     * @returns {?Array<{x: number, y: number}>} Four diamond corners, null when not a dot.
     */
    _GetDotArrowDiamond(vertices, closed, path) {
        if (!closed || vertices.length !== 2 || !path || !path.hasWidth) {
            return null
        }
        const b0 = Number(vertices[0].bulge), b1 = Number(vertices[1].bulge)
        if (!(Math.abs(Math.abs(b0) - 1) < 1e-6 && Math.abs(Math.abs(b1) - 1) < 1e-6) ||
            Math.sign(b0) !== Math.sign(b1)) {
            return null
        }
        const w0 = path.wS[0], w1 = path.wE[0]
        if (!(w0 > 0) || Math.abs(w0 - w1) > 1e-6) {
            return null
        }
        const a = vertices[0], b = vertices[1]
        const dx = b.x - a.x, dy = b.y - a.y
        const chord = Math.hypot(dx, dy)
        if (!(chord > 1e-9)) {
            return null
        }
        const r = chord * 0.5 + w0 * 0.5
        const cx = (a.x + b.x) * 0.5, cy = (a.y + b.y) * 0.5
        const ux = dx / chord, uy = dy / chord
        const vx = -uy, vy = ux
        return [
            {x: cx + ux * r, y: cy + uy * r},
            {x: cx + vx * r, y: cy + vy * r},
            {x: cx - ux * r, y: cy - uy * r},
            {x: cx - vx * r, y: cy - vy * r}
        ]
    }

    *_DecomposePolyfaceMesh(entity, blockCtx = null) {
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        const vertices = []
        const faces = []

        for (const v of entity.vertices) {
            if (v.faces) {
                const face = {
                    indices: [],
                    hiddenEdges: []
                }
                for (let vIdx of v.faces) {
                    if (vIdx == 0) {
                        break
                    }
                    if (vIdx > vertices.length) {
                        /* It was observed that some software may produce negative values as 16-bits
                         * complements. Seen this in files produced by `dwg2dxf`.
                         */
                        if (0x10000 - vIdx > vertices.length) {
                            /* Index out of range, give up. */
                            continue
                        }
                        vIdx = vIdx - 0x10000
                    }
                    face.indices.push(vIdx < 0 ? -vIdx - 1 : vIdx - 1)
                    face.hiddenEdges.push(vIdx < 0)
                }
                if (face.indices.length == 3 || face.indices.length == 4) {
                    faces.push(face)
                }
            } else {
                vertices.push(new Vector2(v.x, v.y))
            }
        }

        if (!this.options.wireframeMesh) {
            yield* this._GeneratePolyfaceTriangles(vertices, faces, layer, color)
            return
        }
        yield* this._GenerateFaceEdges(vertices, faces, layer, color)
    }

    /** The outline of a single face, 3DFACE in wireframe mode, without its invisible edges.
     *
     * A face seen edge-on still has its edges drawn, as AutoCAD draws them in a plan view.
     *
     * @param {Vector2[]} corners Three or four corners, in outline order.
     * @param {number} invisibleEdges Bit 1 hides the edge from the first corner to the second,
     *  bit 2 the one from the second to the third, and so on.
     * @param {?string} layer
     * @param {number} color
     * @returns {Generator<Entity>}
     */
    *_GenerateFaceOutline(corners, invisibleEdges, layer, color) {
        /* A repeated corner is dropped along with the zero-length edge it starts, so that a
         * triangle given as four corners draws as one.
         */
        const outline = []
        const hiddenEdges = []
        for (let i = 0; i < corners.length; i++) {
            if (corners[i].equals(corners[(i + 1) % corners.length])) {
                continue
            }
            outline.push(corners[i])
            hiddenEdges.push((invisibleEdges & (1 << i)) != 0)
        }
        if (outline.length < 2) {
            return
        }
        if (outline.length == 2) {
            /* Both edges are the same segment, so it is drawn once if either of them is visible. */
            hiddenEdges[0] &&= hiddenEdges[1]
            hiddenEdges[1] = true
        }
        yield* this._GenerateFaceEdges(outline, [{indices: [...outline.keys()], hiddenEdges}],
                                       layer, color)
    }

    /** Visible edges of mesh faces, as polylines.
     *
     * @param {Vector2[]} vertices All vertices of the mesh.
     * @param {Array<{indices: number[], hiddenEdges: boolean[]}>} faces Faces as indices into
     *  `vertices`, in outline order. `hiddenEdges[i]` hides the edge starting at `indices[i]`.
     * @param {?string} layer
     * @param {number} color
     * @returns {Generator<Entity>}
     */
    *_GenerateFaceEdges(vertices, faces, layer, color) {
        /* Runs of mesh vertex indices. A face edge extends the previous run when it starts where
         * that one ends, so a face with every edge visible comes out as one run with its first
         * vertex repeated at the end. That repeat is what closes it; flagging the run as a closed
         * shape as well would add a zero-length closing segment.
         */
        const runs = []
        for (const face of faces) {
            for (let i = 0; i < face.indices.length; i++) {
                if (face.hiddenEdges[i]) {
                    continue
                }
                const startIdx = face.indices[i]
                const endIdx = face.indices[i < face.indices.length - 1 ? i + 1 : 0]
                const prev = runs.at(-1)
                if (prev?.at(-1) === startIdx) {
                    prev.push(endIdx)
                } else {
                    runs.push([startIdx, endIdx])
                }
            }
        }

        /* A two-vertex run needs no special case: _ProcessPolyline() already writes short
         * polylines un-indexed.
         */
        for (const run of runs) {
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: run.map(vIdx => vertices[vIdx]),
                layer, color
            })
        }
    }

    /** Triangles for the faces of a polyface mesh, as few entities as the chunk size allows.
     *
     * Faces share the mesh vertices, so they go into one entity holding each referenced vertex
     * once. Emitting one entity per face would have to hand each of them the whole vertex array,
     * which is then written in full per face -- vertices times faces.
     *
     * @param {Vector2[]} vertices All vertices of the mesh.
     * @param {Array<{indices: number[]}>} faces Faces of three or four zero-based indices into
     *  `vertices`.
     * @param {?string} layer
     * @param {number} color
     * @returns {Generator<Entity>}
     */
    *_GeneratePolyfaceTriangles(vertices, faces, layer, color) {
        const meshVertices = []
        const indices = []
        /* Mesh vertex index -> index in meshVertices. Unreferenced vertices are left out, so they
         * do not extend the bounds either.
         */
        const remap = new Map()

        for (const face of faces) {
            const idx = face.indices.map(meshIdx => {
                let i = remap.get(meshIdx)
                if (i === undefined) {
                    i = meshVertices.length
                    remap.set(meshIdx, i)
                    meshVertices.push(vertices[meshIdx])
                }
                return i
            })
            if (idx.length == 3) {
                indices.push(idx[0], idx[1], idx[2])
            } else {
                for (const t of SplitQuad(idx.map(i => meshVertices[i]))) {
                    indices.push(idx[t[0]], idx[t[1]], idx[t[2]])
                }
            }
        }
        if (indices.length > 0) {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: meshVertices, indices, layer, color
            })
        }
    }

    *_DecomposeSpline(entity, blockCtx = null) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        if (!entity.controlPoints) {
            //XXX knots or fit points not supported yet
            return
        }
        const controlPoints = entity.controlPoints.map(p => [p.x, p.y])
        const vertices = []
        const subdivisions = controlPoints.length * SPLINE_SUBDIVISION
        const step = 1 / subdivisions
        for (let i = 0; i <= subdivisions; i++) {
            const pt = this._InterpolateSpline(i * step, entity.degreeOfSplineCurve, controlPoints,
                                               entity.knotValues)
            vertices.push({x: pt[0], y: pt[1]})
        }
        yield new Entity({type: Entity.Type.POLYLINE, vertices, layer, color, lineType})
    }

    /** Get a point on a B-spline.
     * https://github.com/thibauts/b-spline
     * @param {number} t Point position on spline, [0..1].
     * @param {number} degree B-spline degree.
     * @param {number[][]} points Control points. Each point should have the same dimension which
     *  defines dimension of the result.
     * @param {?number[]} knots Knot vector. Should have size `points.length + degree + 1`. Default
     *  is uniform spline.
     * @param {?number} weights Optional weights vector.
     * @returns {number[]} Resulting point on the specified position.
     */
    _InterpolateSpline(t, degree, points, knots = null, weights = null) {
        let i, j, s, l             // function-scoped iteration variables
        const n = points.length    // points count
        const d = points[0].length // point dimensionality

        if (degree < 1) {
            throw new Error("Degree must be at least 1 (linear)")
        }
        if (degree > (n - 1)) {
            throw new Error("Degree must be less than or equal to point count - 1")
        }

        if (!weights) {
            // build weight vector of length [n]
            weights = []
            for (i = 0; i < n; i++) {
                weights[i] = 1
            }
        }

        if (!knots) {
            // build knot vector of length [n + degree + 1]
            knots = []
            for (i = 0; i < n + degree + 1; i++) {
                knots[i] = i
            }
        } else {
            if (knots.length !== n + degree + 1) {
                throw new Error("Bad knot vector length")
            }
        }

        const domain = [
            degree,
            knots.length - 1 - degree
        ]

        // remap t to the domain where the spline is defined
        const low  = knots[domain[0]]
        const high = knots[domain[1]]
        t = t * (high - low) + low

        if (t < low) {
            t = low
        } else if (t > high) {
            t = high
        }

        // find s (the spline segment) for the [t] value provided
        for (s = domain[0]; s < domain[1]; s++) {
            if (t >= knots[s] && t <= knots[s + 1]) {
                break
            }
        }

        // convert points to homogeneous coordinates
        const v = []
        for (i = 0; i < n; i++) {
            v[i] = []
            for (j = 0; j < d; j++) {
                v[i][j] = points[i][j] * weights[i]
            }
            v[i][d] = weights[i]
        }

        // l (level) goes from 1 to the curve degree + 1
        let alpha
        for (l = 1; l <= degree + 1; l++) {
            // build level l of the pyramid
            for (i = s; i > s - degree - 1 + l; i--) {
                alpha = (t - knots[i]) / (knots[i + degree + 1 - l] - knots[i])
                // interpolate each component
                for (j = 0; j < d + 1; j++) {
                    v[i][j] = (1 - alpha) * v[i - 1][j] + alpha * v[i][j]
                }
            }
        }

        // convert back to cartesian and return
        const result = []
        for (i = 0; i < d; i++) {
            result[i] = v[s][i] / v[s][d]
        }
        return result
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessPoints(entity, blockCtx = null) {
        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.POINTS, entity.color, 0)
        const batch = this._GetBatch(key)
        for (const v of entity.vertices) {
            batch.PushVertex(this._TransformVertex(v, blockCtx))
        }
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessLineSegments(entity, blockCtx = null) {
        if (entity.vertices.length % 2 !== 0) {
            throw Error("Even number of vertices expected")
        }
        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.LINES, entity.color, entity.lineType,
                                    entity.text, entity.mask, entity.ribbon)
        const batch = this._GetBatch(key)
        for (const v of entity.vertices) {
            batch.PushVertex(this._TransformVertex(v, blockCtx))
        }
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessPolyline(entity, blockCtx = null) {
        if (entity.vertices.length < 2) {
            return
        }
        /* It is more optimal to render short polylines un-indexed. Also DXF often contains
         * polylines with just two points.
         */
        const verticesCount = entity.vertices.length
        if (verticesCount <= 3) {
            const key = new BatchingKey(entity.layer, blockCtx?.name,
                                        BatchingKey.GeometryType.LINES, entity.color,
                                        entity.lineType, entity.text, entity.mask, entity.ribbon)
            const batch = this._GetBatch(key)
            let prev = null
            for (const v of entity.vertices) {
                if (prev !== null) {
                    batch.PushVertex(this._TransformVertex(prev, blockCtx))
                    batch.PushVertex(this._TransformVertex(v, blockCtx))
                }
                prev = v
            }
            if (entity.shape && verticesCount > 2) {
                batch.PushVertex(this._TransformVertex(entity.vertices[verticesCount - 1],
                                                       blockCtx))
                batch.PushVertex(this._TransformVertex(entity.vertices[0], blockCtx))
            }
            return
        }

        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.INDEXED_LINES,
                                    entity.color, entity.lineType, entity.text, entity.mask,
                                    entity.ribbon)
        const batch = this._GetBatch(key)
        /* Line may be split if exceeds chunk limit. */
        for (const lineChunk of entity._IterateLineChunks()) {
            const chunk = batch.PushChunk(lineChunk.verticesCount)
            for (const v of lineChunk.vertices) {
                chunk.PushVertex(this._TransformVertex(v, blockCtx))
            }
            for (const idx of lineChunk.indices) {
                chunk.PushIndex(idx)
            }
            chunk.Finish()
        }
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessTriangles(entity, blockCtx = null) {
        if (entity.vertices.length < 3) {
            return
        }
        if (entity.indices.length % 3 !== 0) {
            console.error("Unexpected size of indices array: " + entity.indices.length)
            return
        }
        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.INDEXED_TRIANGLES,
                                    entity.color, 0, entity.text, entity.mask, entity.ribbon)
        const batch = this._GetBatch(key)
        /* A large solid hatch may exceed the chunk limit. */
        for (const triChunk of entity._IterateTriangleChunks()) {
            const chunk = batch.PushChunk(triChunk.verticesCount)
            for (const v of triChunk.vertices) {
                chunk.PushVertex(this._TransformVertex(v, blockCtx))
            }
            for (const idx of triChunk.indices) {
                chunk.PushIndex(idx)
            }
            chunk.Finish()
        }
    }

    /** Resolve entity color.
     *
     * @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     * @returns {number} RGB color value. For block entity it also may be one of ColorCode values
     *  which are resolved on block instantiation.
     */
    _GetEntityColor(entity, blockCtx = null) {
        /* TrueColor (group 420) overrides the ACI value of group 62, which is often still
         * written as 256 (ByLayer) or 0 (ByBlock) next to it. Letting the ACI branch decide
         * would paint such an entity with its layer color instead of the explicit TrueColor.
         */
        if (entity.trueColor !== undefined && entity.trueColor !== null) {
            return entity.trueColor
        }
        let color = ColorCode.BY_LAYER
        if (entity.colorIndex === 0) {
            color = ColorCode.BY_BLOCK
        } else if (entity.colorIndex === 256) {
            /* Resolve color instantly if the entity has layer assigned, otherwise the layer is
             * taken from `INSERT` layer when rendering. An entity on layer "0" inside a block
             * definition takes the layer of the INSERT, so it must stay BY_LAYER. The layer name
             * is looked up loosely (case/space/NFC): v2.6 - an exact Map.get missed a layer the
             * writer spelled differently, and the batch then took color 0 (black -> white).
             */
            const ownLayer = entity.hasOwnProperty("layer") && entity.layer != null ?
                this._GetLayer(entity.layer) : null
            const ownLayerIsZero = ownLayer !== null ? ownLayer.name === "0" : entity.layer === "0"
            if (ownLayer && ownLayer.color != null && !(blockCtx && ownLayerIsZero)) {
                return ownLayer.color
            }
            color = ColorCode.BY_LAYER
        } else if (entity.hasOwnProperty("color") && entity.color != null) {
            /* Index is converted to color value by parser now. */
            color = entity.color
        }

        if (blockCtx) {
            /* A block-in-block INSERT carries its own color: the BYBLOCK colors of the entities
             * it contains take that color (which may itself still be a BYBLOCK/BYLAYER sentinel
             * of the enclosing block). v2.6.
             */
            if (color === ColorCode.BY_BLOCK && blockCtx.byBlockColor !== undefined &&
                blockCtx.byBlockColor !== null) {
                return blockCtx.byBlockColor
            }
            return color
        }
        if (color === ColorCode.BY_BLOCK) {
            /* BY_BLOCK is not useful when not in block. As reported by users, AutoCAD uses white
             * color in such case.
             */
            return 0xffffff
        }
        if (color === ColorCode.BY_LAYER) {
            if (entity.hasOwnProperty("layer")) {
                const layer = this._GetLayer(entity.layer)
                if (layer && layer.color != null) {
                    return layer.color
                }
            }
        } else {
            return color
        }
        /* Fallback to black. */
        return 0
    }

    /** @returns {?string} Layer name, null for block entity. */
    _GetEntityLayer(entity, blockCtx = null) {
        if (entity.hasOwnProperty("layer") && entity.layer != null) {
            /* Layer "0" inside a block definition is special in AutoCAD: its entities appear on the
             * layer of the INSERT (and take its color and visibility), not on layer 0 itself.
             */
            const name = this._CanonicalLayerName(entity.layer) ?? entity.layer
            if (blockCtx && name === "0") {
                return null
            }
            return name
        }
        /* For block definition missing layer means taking layer from corresponding `INSERT` entity,
         * for instant entities use layer "0" as fallback to match reference software behavior.
         */
        return blockCtx ? null : "0"
    }

    /** @returns {?object} Text style record from the STYLE table, null if the entity names
     *  none or it is not found.
     */
    _GetEntityTextStyle(entity) {
        if (entity.hasOwnProperty("styleName")) {
            return this.fontStyles.get(entity.styleName) ?? null
        }
        return null
    }

    /** The OCS Z of the plane a DIMENSION lies in. The text midpoint is in OCS and carries it,
     * which is where AutoCAD and ezdxf take it from; a dimension written without one still has
     * its definition point, which is in WCS but in the same plane.
     *
     * @param {object} entity Raw DXF DIMENSION entity.
     * @param {?Object} basis The entity's OCS axes from OcsBasis(), null for the default OCS.
     * @returns {number}
     */
    _GetDimensionElevation(entity, basis) {
        if (entity.middleOfText) {
            return entity.middleOfText.z ?? 0
        }
        if (basis && entity.anchorPoint) {
            return WcsToOcs(basis, entity.anchorPoint).z
        }
        return entity.anchorPoint?.z ?? 0
    }

    /** Transform from the entity's OCS to WCS XY, applied to everything its decomposer produces.
     *
     * Only the entity types whose coordinates are in OCS have one. LINE, POINT, 3DFACE, SPLINE and
     * 3D polylines and meshes are in WCS already; ELLIPSE and MTEXT are in WCS too, but lie in a
     * plane their extrusion direction tilts, so their decomposers account for it themselves. Each
     * type keeps its elevation - the OCS Z of its plane - somewhere different.
     *
     * @param {object} entity Raw DXF entity.
     * @returns {?Matrix3} Null if no transform is required.
     */
    _GetEntityOcsTransform(entity) {
        const basis = OcsBasis(entity.extrusionDirection)
        if (!basis) {
            return null
        }
        let elevation
        switch (entity.type) {
        case "ARC":
        case "CIRCLE":
            elevation = entity.center?.z
            break
        case "LWPOLYLINE":
        case "HATCH":
            elevation = entity.elevation
            break
        case "POLYLINE":
            if (entity.is3dPolyline || entity.is3dPolygonMesh || entity.isPolyfaceMesh) {
                return null
            }
            elevation = entity.elevation
            break
        case "SOLID":
            elevation = entity.points?.[0]?.z
            break
        case "TEXT":
        case "ATTRIB":
            elevation = entity.startPoint?.z
            break
        case "DIMENSION":
            elevation = this._GetDimensionElevation(entity, basis)
            break
        default:
            return null
        }
        return OcsToWcsMatrix(basis, elevation ?? 0)
    }

    /** @returns {RenderBatch} */
    _GetBatch(key) {
        let batch = this.batches.find({key})
        if (batch !== null) {
            return batch
        }
        batch = new RenderBatch(key)
        this.batches.insert(batch)
        if (key.blockName !== null && !key.IsInstanced()) {
            /* Block definition batch. */
            const block = this.blocks.get(key.blockName)
            if (block) {
                block.batches.push(batch)
            }
        }
        return batch
    }

    /**
     * Apply all necessary final transforms to a vertex before just before storing it in a rendering
     * batch.
     * @param {{x: number, y: number}} v
     * @param {BlockContext} blockCtx
     * @returns {{x: number, y: number}}
     */
    _TransformVertex(v, blockCtx = null) {
        if (blockCtx) {
            /* Block definition in block coordinates. So it should not touch bounds and origin. */
            return blockCtx.TransformVertex(v)
        }
        this._UpdateBounds(v)
        return {x: v.x - this.origin.x, y: v.y - this.origin.y}
    }

    /** @param {{x: number, y: number}} v Vertex to extend bounding box with and set origin. */
    _UpdateBounds(v) {
        if (this.bounds === null) {
            this.bounds = {minX: v.x, maxX: v.x, minY: v.y, maxY: v.y}
        } else {
            if (v.x < this.bounds.minX) {
                this.bounds.minX = v.x
            } else if (v.x > this.bounds.maxX) {
                this.bounds.maxX = v.x
            }
            if (v.y < this.bounds.minY) {
                this.bounds.minY = v.y
            } else if (v.y > this.bounds.maxY) {
                this.bounds.maxY = v.y
            }
        }
        if (this.origin === null) {
            this.origin = {x: v.x, y: v.y}
        }
    }

    _BuildScene() {
        let verticesSize = 0
        let indicesSize = 0
        let transformsSize = 0
        this.batches.each(b => {
            verticesSize += b.GetVerticesBufferSize()
            indicesSize += b.GetIndicesBufferSize()
            transformsSize += b.GetTransformsSize()
        })

        const scene = {
            vertices: new ArrayBuffer(verticesSize),
            indices: new ArrayBuffer(indicesSize),
            transforms: new ArrayBuffer(transformsSize),
            batches: [],
            layers: [],
            origin: this.origin,
            bounds: this.bounds,
            hasMissingChars: this.hasMissingChars,
            numEntitiesSkipped: this.numEntitiesSkipped,
            entityCount: this.numTopEntities,
            textCount: this.numTextEntities
        }

        const buffers = {
            vertices: new Float32Array(scene.vertices),
            verticesOffset: 0,
            indices: new Uint16Array(scene.indices),
            indicesOffset: 0,
            transforms: new Float32Array(scene.transforms),
            transformsOffset: 0
        }

        this.batches.each(b => {
            scene.batches.push(b.Serialize(buffers))
        })

        for (const layer of this.layers.values()) {
            if (layer.frozen) {
                continue
            }
            scene.layers.push({
                name: layer.name,
                displayName: layer.displayName,
                color: layer.color,
                /* A layer switched off keeps its geometry - unlike a frozen one it is a view
                 * setting the user may turn back on, so the viewer hides the objects rather than
                 * the scene dropping them. Absent group 62 means the layer is on.
                 */
                visible: layer.visible ?? true
            })
        }

        scene.pointShapeHasDot = (this.pdMode & PdMode.MARK_MASK) === PdMode.DOT

        return scene
    }
}

class RenderBatch {
    constructor(key) {
        this.key = key
        if (key.IsIndexed()) {
            this.chunks = []
        } else if (key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            this.transforms = new DynamicBuffer(NativeType.FLOAT32)
        } else {
            this.vertices = new DynamicBuffer(NativeType.FLOAT32)
        }
    }

    PushVertex(v) {
        const idx = this.vertices.Push(v.x)
        this.vertices.Push(v.y)
        return idx
    }

    /**
     * @param {Matrix3} matrix 3x3 Transform matrix. Assuming 2D affine transform so only top 3x2
     *  sub-matrix is taken.
     */
    PushInstanceTransform(matrix) {
        /* Storing in row-major order as expected by renderer. */
        for (let row = 0; row < 2; row++) {
            for (let col = 0; col < 3; col++) {
                this.transforms.Push(matrix.elements[col * 3 + row])
            }
        }
    }

    /** This method actually reserves space for the specified number of indexed vertices in some
     * chunk. The returned object should be used to push exactly the same amount vertices and any
     * number of their referring indices.
     * @param {number} verticesCount Number of vertices in the chunk.
     * @returns {IndexedChunkWriter}
     */
    PushChunk(verticesCount) {
        if (verticesCount > INDEXED_CHUNK_SIZE) {
            throw new Error("Vertices count exceeds chunk limit: " + verticesCount)
        }
        /* Find suitable chunk with minimal remaining space to fill them as fully as possible. */
        let curChunk = null
        let curSpace = 0
        for (const chunk of this.chunks) {
            const space = INDEXED_CHUNK_SIZE - chunk.vertices.GetSize() / 2
            if (space < verticesCount) {
                continue
            }
            if (curChunk === null || space < curSpace) {
                curChunk = chunk
                curSpace = space
            }
        }
        if (curChunk === null) {
            curChunk = this._NewChunk(verticesCount)
        }
        return new IndexedChunkWriter(curChunk, verticesCount)
    }

    /** Merge other batch into this one. They should have the same geometry type. Instanced batches
     * are disallowed.
     *
     * @param {RenderBatch} batch
     * @param {?Matrix3} transform Optional transform to apply for merged vertices.
     */
    Merge(batch, transform = null) {
        if (this.key.geometryType !== batch.key.geometryType) {
            throw new Error("Rendering batch merging geometry type mismatch: " +
                            `${this.key.geometryType} !== ${batch.key.geometryType}`)
        }
        if (this.key.IsInstanced()) {
            throw new Error("Attempted to merge instanced batch")
        }
        if (this.key.IsIndexed()) {
            /* Merge chunks. */
            for (const chunk of batch.chunks) {
                const verticesSize = chunk.vertices.size
                const chunkWriter = this.PushChunk(verticesSize / 2)
                for (let i = 0; i < verticesSize; i += 2) {
                    const v = new Vector2(chunk.vertices.Get(i), chunk.vertices.Get(i + 1))
                    if (transform) {
                        v.applyMatrix3(transform)
                    }
                    chunkWriter.PushVertex(v)
                }
                const numIndices = chunk.indices.size
                for (let i = 0; i < numIndices; i++) {
                    chunkWriter.PushIndex(chunk.indices.Get(i))
                }
                chunkWriter.Finish()
            }
        } else {
            const n = batch.vertices.size
            for (let i = 0; i < n; i += 2) {
                const v = new Vector2(batch.vertices.Get(i), batch.vertices.Get(i + 1))
                if (transform) {
                    v.applyMatrix3(transform)
                }
                this.PushVertex(v)
            }
        }
    }

    /** @returns {number} Vertices buffer required size in bytes. */
    GetVerticesBufferSize() {
        if (this.key.IsIndexed()) {
            let size = 0
            for (const chunk of this.chunks) {
                size += chunk.vertices.GetSize()
            }
            return size * Float32Array.BYTES_PER_ELEMENT
        } else if (this.key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            return 0
        } else {
            return this.vertices.GetSize() * Float32Array.BYTES_PER_ELEMENT
        }
    }

    /** @returns {number} Indices buffer required size in bytes. */
    GetIndicesBufferSize() {
        if (this.key.IsIndexed()) {
            let size = 0
            for (const chunk of this.chunks) {
                size += chunk.indices.GetSize()
            }
            return size * Uint16Array.BYTES_PER_ELEMENT
        } else {
            return 0
        }
    }

    /** @returns {number} Instances transforms buffer required size in bytes. */
    GetTransformsSize() {
        if (this.key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            return this.transforms.GetSize() * Float32Array.BYTES_PER_ELEMENT
        } else {
            return 0
        }
    }

    Serialize(buffers) {
        if (this.key.IsIndexed()) {
            const batch = {
                key: this.key,
                chunks: []
            }
            for (const chunk of this.chunks) {
                batch.chunks.push(chunk.Serialize(buffers))
            }
            return batch

        } else if (this.key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            const size = this.transforms.GetSize()
            const batch = {
                key: this.key,
                transformsOffset: buffers.transformsOffset,
                transformsSize: size
            }
            this.transforms.CopyTo(buffers.transforms, buffers.transformsOffset)
            buffers.transformsOffset += size
            return batch

        } else {
            const size = this.vertices.GetSize()
            const batch = {
                key: this.key,
                verticesOffset: buffers.verticesOffset,
                verticesSize: size
            }
            this.vertices.CopyTo(buffers.vertices, buffers.verticesOffset)
            buffers.verticesOffset += size
            return batch
        }
    }

    _NewChunk(initialCapacity) {
        const chunk = new IndexedChunk(initialCapacity)
        this.chunks.push(chunk)
        return chunk
    }
}

class Block {
    /** @param {{}} data Raw DXF entity. */
    constructor(data) {
        this.data = data
        /* Number of times referenced from top-level entities (INSERT). */
        this.useCount = 0
        /* Number of times referenced by other block. */
        this.nestedUseCount = 0
        /* Total number of vertices in this block. Used for flattening decision. */
        this.verticesCount = 0
        /* Offset {x,y} to apply for all vertices. Used to move origin near vertices location to
         * minimize precision loss.
         */
        this.offset = null
        /* Definition batches. Used for root blocks flattening. */
        this.batches = []
        this.flatten = false
        /** Bounds in block coordinates (with offset applied). */
        this.bounds = null
    }

    /** Set block flattening flag based on usage statistics.
     * @returns {Boolean} New flatten flag state.
     */
    SetFlatten() {
        if (!this.HasGeometry()) {
            return false
        }
        /* Flatten if a block is used once (pure optimization if shares its layer with other
         * geometry) or if total instanced vertices number is less than a threshold (trade some
         * space for draw calls number).
         */
        this.flatten = this.useCount === 1 ||
                       this.useCount * this.verticesCount <= BLOCK_FLATTENING_VERTICES_THRESHOLD
        return this.flatten
    }

    /** @returns {Boolean} True if has something to draw. */
    HasGeometry() {
        /* Offset is set on first geometry vertex encountered. */
        return this.offset !== null
    }

    /** @param {{}} entity May be either INSERT or DIMENSION. */
    RegisterInsert(entity) {
        this.useCount++
    }

    RegisterNestedUse(usedByBlock) {
        this.nestedUseCount++
    }

    /** @returns {BlockContext} Context for block definition. */
    DefinitionContext() {
        return new BlockContext(this, BlockContext.Type.DEFINITION)
    }

    InstantiationContext() {
        return new BlockContext(this, BlockContext.Type.INSTANTIATION)
    }

    UpdateBounds(v) {
        if (this.bounds === null) {
            this.bounds = {minX: v.x, maxX: v.x, minY: v.y, maxY: v.y}
        } else {
            if (v.x < this.bounds.minX) {
                this.bounds.minX = v.x
            } else if (v.x > this.bounds.maxX) {
                this.bounds.maxX = v.x
            }
            if (v.y < this.bounds.minY) {
                this.bounds.minY = v.y
            } else if (v.y > this.bounds.maxY) {
                this.bounds.maxY = v.y
            }
        }
    }
}

class BlockContext {
    constructor(block, type) {
        this.block = block
        this.type = type
        this.origin = this.block.data.position
        /* Transform to apply for block definition entities not including block offset. */
        this.transform = new Matrix3()
        /* Names of the blocks being expanded, outermost first. A nested context keeps `block`
         * pointing to the outermost block, so this is the only record of what is on the expansion
         * path, and thus the only way to detect a reference cycle which does not include the
         * outermost block.
         */
        this.blockPath = [this.name]
        /* Color a BYBLOCK entity inside this block takes: the color of the INSERT that references
         * the block (a nested INSERT sets it, see _ProcessInsert). Null at the outermost block
         * definition: its BYBLOCK colors stay sentinels until the top-level INSERT is flattened
         * (v2.6).
         */
        this.byBlockColor = null
    }

    /** @returns {string} Block name */
    get name() {
        return this.block.data.name
    }

    /** Check if instantiating the specified block would re-enter a block which is already being
     * expanded, which would recurse indefinitely.
     *
     * @param {string} blockName Name of the block referenced by a nested `INSERT`.
     * @returns {Boolean} True if the reference closes a cycle.
     */
    IsRecursiveReference(blockName) {
        return this.blockPath.includes(blockName)
    }

    /** @returns {string} Block reference chain, for diagnostic messages. */
    DescribeBlockPath(blockName) {
        return this.blockPath.concat(blockName).join(" -> ")
    }

    /**
     * @param {{x: number, y: number}} v
     * @returns {{x: number, y: number}}
     */
    TransformVertex(v) {
        const result = new Vector2(v.x, v.y).applyMatrix3(this.transform)
        if (this.type !== BlockContext.Type.DEFINITION &&
            this.type !== BlockContext.Type.NESTED_DEFINITION) {

            throw new Error("Unexpected transform type")
        }
        this.block.verticesCount++
        if (this.block.offset === null) {
            /* This is the first vertex. Take it as a block origin. So the result is always zero
             * vector for the first vertex.
             */
            this.block.offset = result
            const v = new Vector2()
            this.block.UpdateBounds(v)
            return v
        }
        result.sub(this.block.offset)
        this.block.UpdateBounds(result)
        return result
    }

    /**
     * Get transform for block instance.
     * @param {object} entity Raw DXF INSERT entity.
     * @returns {Matrix3} Transform matrix for block instance to apply to the block definition.
     * @throws {Error} When the transform comes out non-finite.
     */
    GetInsertionTransform(entity) {
        CheckFinitePoint(this.origin, "block base point")
        CheckFinitePoint(entity.position, "insertion point")
        const mInsert = new Matrix3().makeTranslation(-this.origin.x, -this.origin.y)
        const yScale = entity.yScale || 1
        const xScale = entity.xScale || 1
        const rotation = -(entity.rotation || 0) * Math.PI / 180
        let x = entity.position.x
        const y = entity.position.y
        MatrixScale(mInsert, xScale, yScale)
        MatrixRotateCW(mInsert, rotation)
        MatrixTranslate(mInsert, x, y)
        /* XXX Exact only while the block content is flat at z = 0 of the block: a tilted insert
         * also maps block-local Z into WCS X and Y, and that Z is dropped when the block
         * definition is decomposed. Elevated or tilted entities inside a block inserted with a
         * tilted extrusion direction - directly or through a nested INSERT - land off their true
         * position.
         */
        const ocsTransform = OcsToWcsMatrix(OcsBasis(entity.extrusionDirection),
                                            entity.position.z ?? 0)
        if (ocsTransform) {
            mInsert.premultiply(ocsTransform)
        }
        if (this.type === BlockContext.Type.INSTANTIATION) {
            mInsert.multiply(new Matrix3().makeTranslation(this.block.offset.x,
                                                           this.block.offset.y))
        }
        /* An infinite scale gets past the fallbacks above, and an instance written with a
         * non-finite transform poisons the scene bounds the same way a NaN vertex does.
         */
        if (!mInsert.elements.every(Number.isFinite)) {
            throw new Error("Non-finite insertion transform")
        }
        return mInsert
    }

    /**
     * Create context for nested block.
     * @param {Block} block Nested block.
     * @param {object} entity Raw DXF INSERT entity.
     * @returns {BlockContext} Context to use for nested block entities.
     */
    NestedBlockContext(block, entity) {
        block.RegisterNestedUse(this.block)
        const nestedCtx = new BlockContext(block, BlockContext.Type.NESTED_DEFINITION)
        const nestedTransform = nestedCtx.GetInsertionTransform(entity)
        const ctx = new BlockContext(this.block, BlockContext.Type.NESTED_DEFINITION)
        ctx.transform = new Matrix3().multiplyMatrices(this.transform, nestedTransform)
        ctx.blockPath = this.blockPath.concat(block.data.name)
        return ctx
    }
}

BlockContext.Type = Object.freeze({
    DEFINITION: 0,
    NESTED_DEFINITION: 1,
    INSTANTIATION: 2
})

class IndexedChunk {
    constructor(initialCapacity) {
        if (initialCapacity < 16) {
            initialCapacity = 16
        }
        /* Average two indices per vertex. */
        this.indices = new DynamicBuffer(NativeType.UINT16, initialCapacity * 2)
        /* Two components per vertex. */
        this.vertices = new DynamicBuffer(NativeType.FLOAT32, initialCapacity * 2)
    }

    Serialize(buffers) {
        const chunk = {}
        {
            const size = this.vertices.GetSize()
            chunk.verticesOffset = buffers.verticesOffset
            chunk.verticesSize = size
            this.vertices.CopyTo(buffers.vertices, buffers.verticesOffset)
            buffers.verticesOffset += size
        }
        {
            const size = this.indices.GetSize()
            chunk.indicesOffset = buffers.indicesOffset
            chunk.indicesSize = size
            this.indices.CopyTo(buffers.indices, buffers.indicesOffset)
            buffers.indicesOffset += size
        }
        return chunk
    }
}

class IndexedChunkWriter {
    constructor(chunk, verticesCount) {
        this.chunk = chunk
        this.verticesCount = verticesCount
        this.verticesOffset = this.chunk.vertices.GetSize() / 2
        this.numVerticesPushed = 0
    }

    PushVertex(v) {
        if (this.numVerticesPushed === this.verticesCount) {
            throw new Error()
        }
        this.chunk.vertices.Push(v.x)
        this.chunk.vertices.Push(v.y)
        this.numVerticesPushed++
    }

    PushIndex(idx) {
        if (idx < 0 || idx >= this.verticesCount) {
            throw new Error(`Index out of range: ${idx}/${this.verticesCount}`)
        }
        this.chunk.indices.Push(idx + this.verticesOffset)
    }

    Finish() {
        if (this.numVerticesPushed !== this.verticesCount) {
            throw new Error(`Not all vertices pushed: ${this.numVerticesPushed}/${this.verticesCount}`)
        }
    }
}

/** Internal entity representation. DXF features are decomposed into these simpler entities. Whole
 * entity always shares single material.
 */
export class Entity {
    /** @param {object} params
     * @param {number} params.type See Entity.Type
     * @param {Array<{x: number, y: number}>} params.vertices
     * @param {?number[]} params.indices Indices for indexed geometry.
     * @param {?string} params.layer
     * @param {number} params.color
     * @param {?number} params.lineType
     * @param {Boolean} params.shape true if closed shape.
     * @param {Boolean} [params.mask] true for a background mask fill (MTEXT background fill /
     *  WIPEOUT) - drawn above line work and below text, not color corrected (v2.6).
     * @param {number} [params.ribbon] v2.12 thin-line mode: 1 = thick ribbon mesh of a wide
     *  polyline, 2 = its hairline centre line stand-in.
     */
    constructor({type, vertices, indices = null, layer = null, color, lineType = 0,
                 shape = false, text = false, mask = false, ribbon = 0}) {
        this.type = type
        this.vertices = vertices
        this.indices = indices
        this.layer = layer
        this.color = color
        this.lineType = lineType
        this.shape = shape
        /* True for text glyph triangles, which are drawn above all other geometry. */
        this.text = !!text
        /* True for background mask fills (v2.6). */
        this.mask = !!mask
        /* v2.12: 1 = thick ribbon of a wide polyline, 2 = its thin hairline centre line. */
        this.ribbon = ribbon | 0
    }

    /** Check the entity can be written to a batch. A non-finite vertex would otherwise poison the
     * scene origin and bounds, which blanks the whole drawing, and an index past the vertices
     * draws garbage.
     *
     * @throws {Error} When the entity is not valid.
     */
    Validate() {
        for (const v of this.vertices) {
            CheckFinitePoint(v, "vertex")
        }
        if (this.indices) {
            const n = this.vertices.length
            for (const idx of this.indices) {
                if (!Number.isInteger(idx) || idx < 0 || idx >= n) {
                    throw new Error(`Index ${idx} out of range of ${n} vertices`)
                }
            }
        }
    }

    *_IterateVertices(startIndex, count) {
        for (let idx = startIndex; idx < startIndex + count; idx++) {
            yield this.vertices[idx]
        }
    }

    /** Split line into chunks with at most INDEXED_CHUNK_SIZE vertices in each one. Each chunk is
     * an object with the following properties:
     *  * "verticesCount" - length of "vertices"
     *  * "vertices" - iterator for included vertices.
     *  * "indices" - iterator for indices.
     *  Closed shapes are handled properly.
     *
     * Consecutive chunks **overlap by one vertex**: the last vertex of a chunk is repeated as the
     * first vertex of the next one. Without that overlap the segment spanning a chunk boundary
     * belongs to no chunk at all, and a polyline longer than INDEXED_CHUNK_SIZE draws with a gap
     * at every boundary.
     */
    *_IterateLineChunks() {
        const verticesCount = this.vertices.length
        if (verticesCount < 2) {
            return
        }
        const _this = this
        let chunkOffset = 0
        let isClosingEmitted = false

        while (chunkOffset < verticesCount - 1) {
            const remaining = verticesCount - chunkOffset
            const count = Math.min(INDEXED_CHUNK_SIZE, remaining)
            const isLast = count === remaining

            let vertices, indices, chunkVerticesCount

            if (isLast && this.shape && chunkOffset === 0) {
                /* The whole shape fits in one chunk, so it is closed by an index pointing back at
                 * its own first vertex and that vertex is not stored twice. This is the common
                 * case by far - most closed polylines are small.
                 */
                vertices = this._IterateVertices(chunkOffset, count)
                indices = _IterateLineIndices(count, true)
                chunkVerticesCount = count
                isClosingEmitted = true

            } else if (isLast && this.shape && count < INDEXED_CHUNK_SIZE) {
                /* The shape's first vertex lives in an earlier chunk and cannot be addressed from
                 * here, so it is repeated to carry the closing segment. There is room for it.
                 */
                vertices = (function*() {
                    yield* _this._IterateVertices(chunkOffset, count)
                    yield _this.vertices[0]
                })()
                indices = _IterateLineIndices(count + 1, false)
                chunkVerticesCount = count + 1
                isClosingEmitted = true

            } else {
                vertices = this._IterateVertices(chunkOffset, count)
                indices = _IterateLineIndices(count, false)
                chunkVerticesCount = count
            }

            yield {
                verticesCount: chunkVerticesCount,
                vertices,
                indices
            }

            /* Step back one vertex, so the next chunk starts where this one ended. */
            chunkOffset += count - 1
        }

        if (this.shape && !isClosingEmitted) {
            /* Corner case - the closing vertex did not fit into the last chunk, so the closing
             * segment gets a chunk of its own.
             */
            yield {
                verticesCount: 2,
                vertices: (function*() {
                    yield _this.vertices[verticesCount - 1]
                    yield _this.vertices[0]
                })(),
                indices: _IterateLineIndices(2, false)
            }
        }
    }

    /** Split triangles into chunks with at most INDEXED_CHUNK_SIZE vertices in each one, in the
     * same form as _IterateLineChunks() yields. Triangles are independent, so unlike line chunks
     * these need no overlap; a vertex shared by triangles on both sides of a split is stored in
     * each chunk referring to it.
     *
     * Triangles are taken in the order of their median vertex index rather than as given. Earcut
     * emits a large polygon's triangles in z-order, so a chunk filled in that order references
     * vertices from all along the boundary, each of them stored again by a later chunk - over a
     * third of the vertices for a 500k-vertex hatch. Boundary order keeps each chunk to a
     * contiguous run of the boundary instead. The median rather than the lowest index, because
     * on a boundary with rounding noise in its coordinates earcut leaves fans of tens of thousands
     * of triangles around one vertex: by lowest index the whole fan lands in its hub's chunk and
     * drags its spokes in from all around the boundary, while by median each fan triangle goes
     * with its spokes and only the hub is repeated.
     */
    *_IterateTriangleChunks() {
        if (this.vertices.length <= INDEXED_CHUNK_SIZE) {
            /* Everything but a large solid hatch, so no remapping for the common case. */
            yield {
                verticesCount: this.vertices.length,
                vertices: this.vertices,
                indices: this.indices
            }
            return
        }
        const numTriangles = this.indices.length / 3
        const medianIndices = new Uint32Array(numTriangles)
        const order = new Uint32Array(numTriangles)
        for (let i = 0; i < numTriangles; i++) {
            const a = this.indices[i * 3]
            const b = this.indices[i * 3 + 1]
            const c = this.indices[i * 3 + 2]
            medianIndices[i] = a + b + c - Math.min(a, b, c) - Math.max(a, b, c)
            order[i] = i
        }
        order.sort((a, b) => medianIndices[a] - medianIndices[b])

        let vertices = []
        let indices = []
        /* Entity vertex index -> index in the current chunk. */
        let remap = new Map()
        for (const triangle of order) {
            const base = triangle * 3
            let numNew = 0
            for (let j = base; j < base + 3; j++) {
                if (!remap.has(this.indices[j])) {
                    numNew++
                }
            }
            if (vertices.length + numNew > INDEXED_CHUNK_SIZE) {
                yield {verticesCount: vertices.length, vertices, indices}
                vertices = []
                indices = []
                remap = new Map()
            }
            for (let j = base; j < base + 3; j++) {
                const idx = this.indices[j]
                let chunkIdx = remap.get(idx)
                if (chunkIdx === undefined) {
                    chunkIdx = vertices.length
                    remap.set(idx, chunkIdx)
                    vertices.push(this.vertices[idx])
                }
                indices.push(chunkIdx)
            }
        }
        if (indices.length > 0) {
            yield {verticesCount: vertices.length, vertices, indices}
        }
    }
}

Entity.Type = Object.freeze({
    POINTS: 0,
    /** Each vertices pair defines a segment. */
    LINE_SEGMENTS: 1,
    POLYLINE: 2,
    TRIANGLES: 3
})

function* _IterateLineIndices(verticesCount, close) {
    for (let idx = 0; idx < verticesCount - 1; idx++) {
        yield idx
        yield idx + 1
    }
    if (close && verticesCount > 2) {
        yield verticesCount - 1
        yield 0
    }
}

/** Point display mode, $PDMODE system variable. */
const PdMode = Object.freeze({
    DOT: 0,
    NONE: 1,
    PLUS: 2,
    CROSS: 3,
    TICK: 4,
    MARK_MASK: 0xf,

    CIRCLE: 0x20,
    SQUARE: 0x40,

    SHAPE_MASK: 0xf0
})

/** DIMSTYLE variables holding a DXF color number rather than a plain value. */
const DIM_COLOR_VARS = new Set(["DIMCLRD", "DIMCLRE", "DIMCLRT"])

/** Special color values, used for block entities. Regular entity color is resolved instantly. */
export const ColorCode = Object.freeze({
    BY_LAYER: -1,
    BY_BLOCK: -2,
    /** Background mask fill that follows the drawing background color (MTEXT group 90 bit 2, WIPEOUT).
     * The viewer resolves it to the current clear color, so the mask stays the drawing background
     * in both the dark and the light theme (v2.6).
     */
    BACKGROUND: -3
})

/** Default values for `sceneOptions`, the scene generation options a viewer is constructed
 * with. An option left out takes its value from here.
 */
DxfScene.DefaultOptions = {
    /** Target angle for each segment of tessellated arc, in radians.
     * @default 10 degrees
     */
    arcTessellationAngle: 10 / 180 * Math.PI,
    /** Divide arc to at least the specified number of segments.
     * @default
     */
    minArcTessellationSubdivisions: 8,
    /** Render meshes (3DFACE group, POLYLINE polyface mesh) as wireframe instead of solid.
     * @default
     */
    wireframeMesh: false,
    /** Suppress paper-space entities when true (only model-space is rendered).
     * @default
     */
    suppressPaperSpace: false,
    /* Read from the leaf module rather than from TextRenderer.DefaultOptions, which is not yet
     * initialized at this point when the module graph is entered through TextRenderer.js. See
     * TextRendererOptions.js.
     */
    /** Text rendering options. See {@link TextRendererOptions}. */
    textOptions: DefaultTextOptions
}

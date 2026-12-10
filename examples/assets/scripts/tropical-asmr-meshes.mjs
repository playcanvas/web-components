import {
    ADDRESS_CLAMP_TO_EDGE,
    ADDRESS_REPEAT,
    BoxGeometry,
    ConeGeometry,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    Mat3,
    Mat4,
    PIXELFORMAT_RGBA8,
    PIXELFORMAT_SRGBA8,
    SphereGeometry,
    Texture,
    Vec3,
    math
} from 'playcanvas';

import { JETTY, SEA_LEVEL, noise, random } from './tropical-asmr-world.mjs';

/**
 * The island's things, made from code: a small kit for building meshes, the textures painted for
 * them on canvases, and the jetty, the boat, the palms and trees and the corals built with it.
 * Every builder returns plain geometry - positions, normals, uvs, colors and indices - for
 * tropical-asmr.mjs to turn into meshes.
 */

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------

/**
 * Geometry under construction: arrays that grow as parts are added.
 */
export class Geo {
    /** @type {number[]} */
    positions = [];

    /** @type {number[]} */
    normals = [];

    /** @type {number[]} */
    uvs = [];

    /** @type {number[]} */
    colors = [];

    /** @type {number[]} */
    indices = [];

    /**
     * Texture coordinates for a map of its own, laid out by unwrap, if it has one.
     *
     * @type {number[]|null}
     */
    uvs1 = null;

    /** The number of vertices so far. */
    get count() {
        return this.positions.length / 3;
    }

    /**
     * Adds a vertex.
     *
     * @param {number[]} p - The position.
     * @param {number[]} n - The normal.
     * @param {number} u - The u texture coordinate.
     * @param {number} v - The v texture coordinate.
     * @param {number[]} [c] - The color, RGBA.
     * @returns {number} Its index.
     */
    vertex(p, n, u, v, c = WHITE) {
        this.positions.push(p[0], p[1], p[2]);
        this.normals.push(n[0], n[1], n[2]);
        this.uvs.push(u, v);
        this.colors.push(c[0], c[1], c[2], c[3] ?? 1);
        return this.count - 1;
    }

    /**
     * Adds a triangle.
     *
     * @param {number} a - The first vertex.
     * @param {number} b - The second.
     * @param {number} c - The third.
     */
    tri(a, b, c) {
        this.indices.push(a, b, c);
    }

    /**
     * Adds a quad, its corners counterclockwise as seen from the front.
     *
     * @param {number} a - The first corner.
     * @param {number} b - The second.
     * @param {number} c - The third.
     * @param {number} d - The fourth.
     */
    quad(a, b, c, d) {
        this.indices.push(a, b, c, a, c, d);
    }

    /**
     * Adds a box, along three axes.
     *
     * @param {number[]} center - Its center.
     * @param {number[][]} axes - Its three unit axes.
     * @param {number[]} half - Its half sizes along them.
     * @param {number[]} [color] - Its color.
     * @param {number} [uvScale] - Meters per texture repeat.
     * @param {number[]} [uvOffset] - Where in the texture it starts; by default, somewhere set by
     * where the box is.
     */
    box(center, axes, half, color = WHITE, uvScale = 1, uvOffset = [center[0] * 0.37, center[2] * 0.29]) {
        const box = new BoxGeometry({ halfExtents: new Vec3(half[0], half[1], half[2]) });
        // texture coordinates in meters, u along each face's longer side, so wood grain follows it
        const { positions, normals, uvs } = box;
        for (let i = 0; i < uvs.length / 2; i++) {
            const axis = normals[i * 3] ? 0 : (normals[i * 3 + 1] ? 1 : 2);
            const s = (axis + 1) % 3;
            const t = (axis + 2) % 3;
            const along = [positions[i * 3 + s] + half[s], positions[i * 3 + t] + half[t]];
            const [u, v] = half[s] >= half[t] ? along : [along[1], along[0]];
            uvs[i * 2] = u / uvScale + uvOffset[0];
            uvs[i * 2 + 1] = v / uvScale + uvOffset[1];
        }
        this.place(box, placement(center, axes[0], axes[1], axes[2]), () => color);
    }

    /**
     * Adds a tapered cylinder from a to b, in rings along its length so a color function can
     * vary along it.
     *
     * @param {number[]} a - One end's center.
     * @param {number[]} b - The other's.
     * @param {number} r0 - The radius at a.
     * @param {number} r1 - The radius at b.
     * @param {number} sides - How many sides.
     * @param {number} rings - How many rings along it, at least 1.
     * @param {(p: number[]) => number[]} colorAt - The color at a point.
     * @param {boolean} [capB] - Whether to close the end at b.
     */
    cylinder(a, b, r0, r1, sides, rings, colorAt, capB = false) {
        const axis = normalize(sub(b, a));
        const side = normalize(cross(axis, Math.abs(axis[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]));
        const length = distance(a, b);
        const cone = new ConeGeometry({ baseRadius: r0, peakRadius: r1, height: length, heightSegments: rings, capSegments: sides });
        // texture v runs along it in turns of its girth, so a texture keeps its proportions
        const { positions, normals, uvs, indices } = cone;
        for (let i = 0; i < uvs.length / 2; i++) {
            uvs[i * 2 + 1] = (positions[i * 3 + 1] + length * 0.5) / (Math.PI * 2 * Math.max(r0, 0.02));
        }
        // the engine closes both ends, and the cap at a, and at b unless asked for, would only
        // add triangles that are never seen, where the cylinder is buried or joins another
        cone.indices = indices.filter((_, i) => {
            const ny = normals[indices[i - (i % 3)] * 3 + 1];
            return ny !== -1 && (ny !== 1 || capB);
        });
        this.place(cone, placement(lerp(a, b, 0.5), cross(axis, side), axis, side), colorAt);
    }

    /**
     * Adds a sphere, squashed or stretched along its axes.
     *
     * @param {number[]} center - Its center.
     * @param {number[]} radii - Its radius along x, y and z.
     * @param {number} segments - Segments around it.
     * @param {number} rings - Rings from pole to pole.
     * @param {number[]} color - Its color.
     */
    sphere(center, radii, segments, rings, color) {
        const sphere = new SphereGeometry({ radius: 1, latitudeBands: rings, longitudeBands: segments });
        this.place(sphere, placement(center, [radii[0], 0, 0], [0, radii[1], 0], [0, 0, radii[2]]), () => color);
    }

    /**
     * Adds one of the engine's geometries, carried into place by a matrix: its positions through
     * the matrix, its normals through the matrix's inverse transpose, so a squashed shape keeps
     * true normals, and its triangles turned round if the matrix mirrors, so they still face out.
     * Only the vertices its triangles use are added, each in the color of where it lands.
     *
     * @param {import('playcanvas').Geometry} geometry - The geometry.
     * @param {Mat4} matrix - Where it goes.
     * @param {(p: number[]) => number[]} colorAt - The color at a point.
     */
    place(geometry, matrix, colorAt) {
        const { positions, normals, uvs, indices } = geometry;
        const normalMatrix = new Mat3().invertMat4(matrix).transpose();
        const mirrors = new Vec3().cross(matrix.getX(), matrix.getY()).dot(matrix.getZ()) < 0;
        const added = new Map();
        const p = new Vec3();
        const n = new Vec3();
        const vertex = (i) => {
            let index = added.get(i);
            if (index === undefined) {
                matrix.transformPoint(p.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]), p);
                normalMatrix.transformVector(n.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]), n).normalize();
                const at = [p.x, p.y, p.z];
                index = this.vertex(at, [n.x, n.y, n.z], uvs[i * 2], uvs[i * 2 + 1], colorAt(at));
                added.set(i, index);
            }
            return index;
        };
        for (let i = 0; i < indices.length; i += 3) {
            const a = vertex(indices[i]);
            const b = vertex(indices[i + 1]);
            const c = vertex(indices[i + 2]);
            if (mirrors) {
                this.tri(a, c, b);
            } else {
                this.tri(a, b, c);
            }
        }
    }

    /**
     * Adds a loft: rings of points, each a closed loop with as many points as the others, joined
     * one to the next into a smooth skin that faces away from the loft's middle. A ring shrunk to
     * a single point closes the loft's end in a smooth curve.
     *
     * @param {number[][][]} rings - The rings, in order along the loft.
     * @param {(p: number[], ring: number) => number[]} colorAt - The color at a point of a ring.
     */
    loft(rings, colorAt) {
        const first = this.count;
        const firstIndex = this.indices.length;
        const n = rings[0].length;
        let middle = [0, 0, 0];
        rings.forEach((ring, r) => ring.forEach((p) => {
            this.vertex(p, [0, 1, 0], 0, r, colorAt(p, r));
            middle = add(middle, p);
        }));
        middle = scale(middle, 1 / (rings.length * n));
        // which way round the rings run
        let facing = 0;
        for (let r = 0; r < rings.length - 1; r++) {
            for (let k = 0; k < n; k++) {
                const a = rings[r][k];
                facing += dot(cross(sub(rings[r][(k + 1) % n], a), sub(rings[r + 1][k], a)), sub(a, middle));
            }
        }
        for (let r = 0; r < rings.length - 1; r++) {
            for (let k = 0; k < n; k++) {
                const a = first + r * n + k;
                const b = first + r * n + ((k + 1) % n);
                if (facing > 0) {
                    this.quad(a, b, b + n, a + n);
                } else {
                    this.quad(a, a + n, b + n, b);
                }
            }
        }
        this.smoothNormals(first, firstIndex);
    }

    /**
     * Closes a ring of points with a flat fan, facing one way.
     *
     * @param {number[][]} ring - The ring.
     * @param {number[]} normal - The way the cap faces.
     * @param {number[]} color - Its color.
     */
    cap(ring, normal, color) {
        let center = [0, 0, 0];
        for (const p of ring) center = add(center, p);
        center = scale(center, 1 / ring.length);
        const middle = this.vertex(center, normal, 0.5, 0.5, color);
        const first = this.count;
        for (const p of ring) this.vertex(p, normal, 0, 0, color);
        const n = ring.length;
        const turn = dot(cross(sub(ring[0], center), sub(ring[1], center)), normal) > 0;
        for (let k = 0; k < n; k++) {
            if (turn) {
                this.tri(middle, first + k, first + ((k + 1) % n));
            } else {
                this.tri(middle, first + ((k + 1) % n), first + k);
            }
        }
    }

    /**
     * Recomputes smooth normals for the vertices from a given index on, from the faces that use
     * them.
     *
     * @param {number} [from] - The first vertex.
     * @param {number} [fromIndex] - The first index into the index list.
     */
    smoothNormals(from = 0, fromIndex = 0) {
        for (let v = from; v < this.count; v++) {
            this.normals[v * 3] = this.normals[v * 3 + 1] = this.normals[v * 3 + 2] = 0;
        }
        const p = this.positions;
        for (let i = fromIndex; i < this.indices.length; i += 3) {
            const a = this.indices[i];
            const b = this.indices[i + 1];
            const c = this.indices[i + 2];
            const e1 = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]];
            const e2 = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
            const n = cross(e1, e2);
            for (const v of [a, b, c]) {
                if (v >= from) {
                    this.normals[v * 3] += n[0];
                    this.normals[v * 3 + 1] += n[1];
                    this.normals[v * 3 + 2] += n[2];
                }
            }
        }
        for (let v = from; v < this.count; v++) {
            const n = normalize([this.normals[v * 3], this.normals[v * 3 + 1], this.normals[v * 3 + 2]]);
            this.normals[v * 3] = n[0];
            this.normals[v * 3 + 1] = n[1];
            this.normals[v * 3 + 2] = n[2];
        }
    }
}

const WHITE = [1, 1, 1, 1];

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = a => Math.sqrt(dot(a, a));
const normalize = (a) => {
    const l = length(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
};
const distance = (a, b) => length(sub(a, b));
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * A matrix that carries a part's x, y and z axes onto three others, and its middle to a point.
 *
 * @param {number[]} origin - Where its middle goes.
 * @param {number[]} x - Where its x axis goes.
 * @param {number[]} y - Where its y axis goes.
 * @param {number[]} z - Where its z axis goes.
 * @returns {Mat4} The matrix.
 */
const placement = (origin, x, y, z) => new Mat4().set([...x, 0, ...y, 0, ...z, 0, ...origin, 1]);
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 1];

/** How finely unwrap tells apart the ways a chart's edges run, over a quarter turn. */
const TURNS = 180;

/** The longest a chart may run, in texels, before unwrap cuts it in two. */
const LONGEST_CHART = 1024;

/**
 * Lays geometry out flat for a map of its own: texture coordinates, its uvs1, that give each
 * texel of the map one place on the geometry, for a map baked over it. Its surfaces are cut into
 * charts, each a connected piece facing much the same way, along one of the six axes, laid flat
 * on the plane across its average facing and turned square to its edges, and cut in two where it
 * would leave much of its rectangle empty, or run long; the charts are packed on shelves, the
 * tallest first, a few texels apart, so filtering never mixes two. A vertex that charts share is
 * copied, one for each.
 *
 * @param {Geo[]} geos - The geometry, all to share one map.
 * @param {object} options - Options.
 * @param {number} options.density - Texels per meter.
 * @param {number} [options.below] - The share of that on surfaces that face down, seen less.
 * @param {number} [options.pad] - Texels kept clear around each chart.
 * @returns {{ width: number, height: number }} The map's size, in texels.
 */
export const unwrap = (geos, { density, below = 1, pad = 2 }) => {
    // Each geometry's triangles in charts: those that share a vertex and face most nearly along
    // the same one of the six axes
    const charts = [];
    for (const geo of geos) {
        const p = geo.positions;
        const index = geo.indices;
        const count = index.length / 3;
        const facing = new Uint8Array(count);
        for (let t = 0; t < count; t++) {
            const a = index[t * 3] * 3;
            const b = index[t * 3 + 1] * 3;
            const c = index[t * 3 + 2] * 3;
            const e1x = p[b] - p[a];
            const e1y = p[b + 1] - p[a + 1];
            const e1z = p[b + 2] - p[a + 2];
            const e2x = p[c] - p[a];
            const e2y = p[c + 1] - p[a + 1];
            const e2z = p[c + 2] - p[a + 2];
            const nx = e1y * e2z - e1z * e2y;
            const ny = e1z * e2x - e1x * e2z;
            const nz = e1x * e2y - e1y * e2x;
            const ax = Math.abs(nx);
            const ay = Math.abs(ny);
            const az = Math.abs(nz);
            facing[t] = ax >= ay && ax >= az ? (nx < 0 ? 1 : 0) : (ay >= az ? (ny < 0 ? 3 : 2) : (nz < 0 ? 5 : 4));
        }
        const parent = new Int32Array(count);
        for (let t = 0; t < count; t++) parent[t] = t;
        const root = (t) => {
            while (parent[t] !== t) t = parent[t] = parent[parent[t]];
            return t;
        };
        const first = new Int32Array(geo.count * 6).fill(-1);
        for (let t = 0; t < count; t++) {
            for (let k = 0; k < 3; k++) {
                const key = index[t * 3 + k] * 6 + facing[t];
                if (first[key] < 0) {
                    first[key] = t;
                } else {
                    parent[root(t)] = root(first[key]);
                }
            }
        }
        const byRoot = new Map();
        for (let t = 0; t < count; t++) {
            let chart = byRoot.get(root(t));
            if (!chart) {
                chart = { geo, facing: facing[t], triangles: [] };
                byRoot.set(root(t), chart);
                charts.push(chart);
            }
            chart.triangles.push(t);
        }
    }

    // Each chart laid flat on the plane across the way it faces on the whole, turned along
    // whichever of its longer edges fits it in the smallest rectangle, with its size in texels at
    // the density, though at least two texels across, so every chart has texels of its own
    const fit = (chart) => {
        const p = chart.geo.positions;
        const index = chart.geo.indices;
        const vertices = new Set();
        let nx = 0;
        let ny = 0;
        let nz = 0;
        chart.area = 0;
        for (const t of chart.triangles) {
            const a = index[t * 3] * 3;
            const b = index[t * 3 + 1] * 3;
            const c = index[t * 3 + 2] * 3;
            vertices.add(a).add(b).add(c);
            const e1x = p[b] - p[a];
            const e1y = p[b + 1] - p[a + 1];
            const e1z = p[b + 2] - p[a + 2];
            const e2x = p[c] - p[a];
            const e2y = p[c + 1] - p[a + 1];
            const e2z = p[c + 2] - p[a + 2];
            const cx = e1y * e2z - e1z * e2y;
            const cy = e1z * e2x - e1x * e2z;
            const cz = e1x * e2y - e1y * e2x;
            nx += cx;
            ny += cy;
            nz += cz;
            chart.area += Math.sqrt(cx * cx + cy * cy + cz * cz) / 2;
        }
        const normal = normalize([nx, ny, nz]);
        // turned square to the normal, or along the way most of its edges run, by length (edges
        // at right angles counting as one way, as a rectangle's do)
        const across = normalize(cross(normal, Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        const other = cross(normal, across);
        const turns = new Float64Array(TURNS);
        for (const t of chart.triangles) {
            for (let k = 0; k < 3; k++) {
                const a = index[t * 3 + k] * 3;
                const b = index[t * 3 + ((k + 1) % 3)] * 3;
                const dx = p[b] - p[a];
                const dy = p[b + 1] - p[a + 1];
                const dz = p[b + 2] - p[a + 2];
                const x = dx * across[0] + dy * across[1] + dz * across[2];
                const y = dx * other[0] + dy * other[1] + dz * other[2];
                const angle = Math.atan2(y, x) + Math.PI;
                turns[Math.floor((angle / (Math.PI / 2)) * TURNS) % TURNS] += Math.sqrt(x * x + y * y);
            }
        }
        let most = 0;
        for (let i = 1; i < TURNS; i++) {
            if (turns[i] > turns[most]) most = i;
        }
        const turn = ((most + 0.5) / TURNS) * (Math.PI / 2);
        const ways = [across, add(scale(across, Math.cos(turn)), scale(other, Math.sin(turn)))];
        let smallest = Infinity;
        for (const u of ways) {
            const v = cross(normal, u);
            let lo0 = Infinity;
            let lo1 = Infinity;
            let hi0 = -Infinity;
            let hi1 = -Infinity;
            for (const i of vertices) {
                const s0 = p[i] * u[0] + p[i + 1] * u[1] + p[i + 2] * u[2];
                const s1 = p[i] * v[0] + p[i + 1] * v[1] + p[i + 2] * v[2];
                if (s0 < lo0) lo0 = s0;
                if (s0 > hi0) hi0 = s0;
                if (s1 < lo1) lo1 = s1;
                if (s1 > hi1) hi1 = s1;
            }
            const area = (hi0 - lo0) * (hi1 - lo1);
            if (area < smallest - 1e-9) {
                smallest = area;
                chart.frame = [u, v];
                chart.lo = [lo0, lo1];
                chart.extent = [hi0 - lo0, hi1 - lo1];
            }
        }
        // (lying long side down, so the shelves it is packed on run level)
        if (chart.extent[1] > chart.extent[0]) {
            chart.frame.reverse();
            chart.lo.reverse();
            chart.extent.reverse();
        }
        chart.texels = density * (chart.facing === 3 ? below : 1);
        chart.scale = chart.extent.map(e => Math.max(chart.texels, 2 / Math.max(e, 1e-9)));
        chart.size = chart.extent.map((e, k) => Math.max(2, Math.ceil(e * chart.scale[k])));
    };
    // and a chart that fills too little of its rectangle, a long strip that curves, or runs too
    // far, cut in two across its length, each half laid flat again, till each fits
    const laid = [];
    const lay = (chart) => {
        fit(chart);
        const fill = (chart.area * chart.texels * chart.texels) / (chart.size[0] * chart.size[1]);
        const size = Math.max(...chart.size);
        if ((fill > 0.5 || size < 8) && size <= LONGEST_CHART || chart.triangles.length < 4) {
            laid.push(chart);
            return;
        }
        const p = chart.geo.positions;
        const index = chart.geo.indices;
        const along = chart.frame[chart.extent[0] >= chart.extent[1] ? 0 : 1];
        const middle = (t) => {
            let sum = 0;
            for (let k = 0; k < 3; k++) {
                const v = index[t * 3 + k];
                sum += p[v * 3] * along[0] + p[v * 3 + 1] * along[1] + p[v * 3 + 2] * along[2];
            }
            return sum;
        };
        const order = chart.triangles.map(t => [t, middle(t)]).sort((a, b) => a[1] - b[1]).map(([t]) => t);
        const half = order.length >> 1;
        lay({ geo: chart.geo, facing: chart.facing, triangles: order.slice(0, half) });
        lay({ geo: chart.geo, facing: chart.facing, triangles: order.slice(half) });
    };
    charts.forEach(lay);

    // The charts packed in shelves across a map about as wide as it is tall: tallest first, each
    // on the first shelf with room left for it, or on a new one
    laid.sort((a, b) => b.size[1] - a.size[1] || b.size[0] - a.size[0]);
    let area = 0;
    let widest = 0;
    for (const { size } of laid) {
        area += (size[0] + pad * 2) * (size[1] + pad * 2);
        widest = Math.max(widest, size[0] + pad * 2);
    }
    const width = Math.max(widest, Math.ceil(Math.sqrt(area * 1.05) / 4) * 4);
    const shelves = [];
    let top = 0;
    for (const chart of laid) {
        const w = chart.size[0] + pad * 2;
        let shelf = shelves.find(s => s.x + w <= width);
        if (!shelf) {
            shelf = { x: 0, y: top };
            shelves.push(shelf);
            top += chart.size[1] + pad * 2;
        }
        chart.at = [shelf.x + pad, shelf.y + pad];
        shelf.x += w;
    }
    const height = Math.ceil(top / 4) * 4;

    // Each geometry's vertices again, one for each chart that uses them, with their place in
    // the map
    for (const geo of geos) {
        const { positions: p, normals: n, uvs, colors, indices } = geo;
        const out = { positions: [], normals: [], uvs: [], colors: [], uvs1: [], indices: new Array(indices.length) };
        for (const chart of laid) {
            if (chart.geo !== geo) continue;
            const [u, v] = chart.frame;
            const copies = new Map();
            for (const tri of chart.triangles) {
                for (let k = 0; k < 3; k++) {
                    const i = indices[tri * 3 + k];
                    let copy = copies.get(i);
                    if (copy === undefined) {
                        copy = out.positions.length / 3;
                        copies.set(i, copy);
                        out.positions.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
                        out.normals.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
                        out.uvs.push(uvs[i * 2], uvs[i * 2 + 1]);
                        out.colors.push(colors[i * 4], colors[i * 4 + 1], colors[i * 4 + 2], colors[i * 4 + 3]);
                        const q = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
                        out.uvs1.push(
                            (chart.at[0] + (dot(q, u) - chart.lo[0]) * chart.scale[0]) / width,
                            (chart.at[1] + (dot(q, v) - chart.lo[1]) * chart.scale[1]) / height
                        );
                    }
                    out.indices[tri * 3 + k] = copy;
                }
            }
        }
        Object.assign(geo, out);
    }
    return { width, height };
};

/** The most triangles a leaf of an occlusion BVH holds, short of its deepest. */
const LEAF_TRIANGLES = 4;

/** How deep an occlusion BVH may run: as many nodes as a ray may put by to visit later. */
export const BVH_DEPTH = 32;

/** How many bins occlusionBvh sorts triangles into, along each axis, to choose where to split. */
const BVH_BINS = 12;

/**
 * A bounding volume hierarchy over geometry's triangles, for rays to find the nearest of them
 * quickly: a tree of boxes, each node holding its two children's, down to leaves of a few
 * triangles. Each node's triangles are split where the boxes either side would be met least
 * often, by the surface area heuristic, binned.
 *
 * @param {Geo[]} geos - The geometry.
 * @param {number} longest - The furthest a triangle may run, in meters: a longer one is cut in
 * two across its longest edge, again and again, so no leaf's box takes in much empty space.
 * @returns {{ corner: number[], nodes: Float32Array, triangles: Float32Array }} The tree: its
 * lowest corner; its nodes, from the root, sixteen floats each: for each of its two children, its
 * box's lowest corner, then what it holds (a node, or a leaf's first triangle), then its box's
 * highest corner, then how many triangles a leaf holds (none for a node); and every triangle, leaf
 * after leaf, as a corner relative to the tree's and the two edges from it, four floats each.
 */
export const occlusionBvh = (geos, longest) => {
    // Every triangle, cut across its longest edge till none runs further than the longest
    const pieces = [];
    const cut = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
        const ab = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2;
        const bc = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2;
        const ca = (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2;
        const most = Math.max(ab, bc, ca);
        if (most <= longest * longest) {
            pieces.push(ax, ay, az, bx, by, bz, cx, cy, cz);
        } else if (most === ab) {
            const mx = (ax + bx) / 2;
            const my = (ay + by) / 2;
            const mz = (az + bz) / 2;
            cut(ax, ay, az, mx, my, mz, cx, cy, cz);
            cut(mx, my, mz, bx, by, bz, cx, cy, cz);
        } else if (most === bc) {
            const mx = (bx + cx) / 2;
            const my = (by + cy) / 2;
            const mz = (bz + cz) / 2;
            cut(ax, ay, az, bx, by, bz, mx, my, mz);
            cut(ax, ay, az, mx, my, mz, cx, cy, cz);
        } else {
            const mx = (cx + ax) / 2;
            const my = (cy + ay) / 2;
            const mz = (cz + az) / 2;
            cut(ax, ay, az, bx, by, bz, mx, my, mz);
            cut(mx, my, mz, bx, by, bz, cx, cy, cz);
        }
    };
    for (const geo of geos) {
        const p = geo.positions;
        const indices = geo.indices;
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i] * 3;
            const b = indices[i + 1] * 3;
            const c = indices[i + 2] * 3;
            cut(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
        }
    }
    const count = pieces.length / 9;

    // Each one's bounds and middle, and the lowest corner of all
    const lo = new Float64Array(count * 3);
    const hi = new Float64Array(count * 3);
    const middle = new Float64Array(count * 3);
    const corner = count ? [Infinity, Infinity, Infinity] : [0, 0, 0];
    for (let t = 0; t < count; t++) {
        for (let a = 0; a < 3; a++) {
            const v0 = pieces[t * 9 + a];
            const v1 = pieces[t * 9 + 3 + a];
            const v2 = pieces[t * 9 + 6 + a];
            const l = Math.min(v0, v1, v2);
            const h = Math.max(v0, v1, v2);
            lo[t * 3 + a] = l;
            hi[t * 3 + a] = h;
            middle[t * 3 + a] = (l + h) / 2;
            corner[a] = Math.min(corner[a], l);
        }
    }

    // Where to split triangles s to e of the order: across the way their middles spread furthest,
    // between the bins that leave the least cost either side (each side's surface times its
    // triangles)
    const order = new Uint32Array(count);
    for (let t = 0; t < count; t++) order[t] = t;
    const binCount = new Int32Array(BVH_BINS);
    const binBox = new Float64Array(BVH_BINS * 6);
    const rightArea = new Float64Array(BVH_BINS);
    const rightCount = new Int32Array(BVH_BINS);
    const sweep = new Float64Array(6);
    const clear = (box, o) => {
        box[o] = box[o + 1] = box[o + 2] = Infinity;
        box[o + 3] = box[o + 4] = box[o + 5] = -Infinity;
    };
    const merge = (box, o, from, f) => {
        for (let a = 0; a < 3; a++) {
            box[o + a] = Math.min(box[o + a], from[f + a]);
            box[o + 3 + a] = Math.max(box[o + 3 + a], from[f + 3 + a]);
        }
    };
    const area = (box) => {
        const x = box[3] - box[0];
        const y = box[4] - box[1];
        const z = box[5] - box[2];
        return x * y + y * z + z * x;
    };
    const binOf = (t, a, low, scale) => Math.min(BVH_BINS - 1, Math.floor((middle[t * 3 + a] - low) * scale));
    const split = (s, e) => {
        const mlo = [Infinity, Infinity, Infinity];
        const mhi = [-Infinity, -Infinity, -Infinity];
        for (let i = s; i < e; i++) {
            for (let a = 0; a < 3; a++) {
                const m = middle[order[i] * 3 + a];
                mlo[a] = Math.min(mlo[a], m);
                mhi[a] = Math.max(mhi[a], m);
            }
        }
        const a = mhi[0] - mlo[0] >= mhi[1] - mlo[1] && mhi[0] - mlo[0] >= mhi[2] - mlo[2] ? 0 : (mhi[1] - mlo[1] >= mhi[2] - mlo[2] ? 1 : 2);
        if (!(mhi[a] > mlo[a])) return (s + e) >> 1;
        const scale = BVH_BINS / (mhi[a] - mlo[a]);
        binCount.fill(0);
        for (let b = 0; b < BVH_BINS; b++) clear(binBox, b * 6);
        for (let i = s; i < e; i++) {
            const t = order[i];
            const b = binOf(t, a, mlo[a], scale) * 6;
            binCount[b / 6]++;
            binBox[b] = Math.min(binBox[b], lo[t * 3]);
            binBox[b + 1] = Math.min(binBox[b + 1], lo[t * 3 + 1]);
            binBox[b + 2] = Math.min(binBox[b + 2], lo[t * 3 + 2]);
            binBox[b + 3] = Math.max(binBox[b + 3], hi[t * 3]);
            binBox[b + 4] = Math.max(binBox[b + 4], hi[t * 3 + 1]);
            binBox[b + 5] = Math.max(binBox[b + 5], hi[t * 3 + 2]);
        }
        clear(sweep, 0);
        let n = 0;
        for (let b = BVH_BINS - 1; b > 0; b--) {
            merge(sweep, 0, binBox, b * 6);
            n += binCount[b];
            rightArea[b] = n ? area(sweep) : 0;
            rightCount[b] = n;
        }
        clear(sweep, 0);
        n = 0;
        let best = Infinity;
        let bestBin = 0;
        for (let b = 0; b < BVH_BINS - 1; b++) {
            merge(sweep, 0, binBox, b * 6);
            n += binCount[b];
            if (n && rightCount[b + 1]) {
                const cost = n * area(sweep) + rightCount[b + 1] * rightArea[b + 1];
                if (cost < best) {
                    best = cost;
                    bestBin = b + 1;
                }
            }
        }
        if (!bestBin) return (s + e) >> 1;
        let i = s;
        let j = e - 1;
        while (i <= j) {
            const t = order[i];
            if (binOf(t, a, mlo[a], scale) < bestBin) {
                i++;
            } else {
                order[i] = order[j];
                order[j] = t;
                j--;
            }
        }
        return i === s || i === e ? (s + e) >> 1 : i;
    };

    // Each node's record holds its two children's: triangles s to e of the order go into the
    // child written at w, a leaf if they are few, or deep enough, else a node of their own
    const nodes = new Float32Array(Math.max(1, count - 1) * 16);
    let used = 1;
    const child = (s, e, w, depth) => {
        const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (let i = s; i < e; i++) {
            const t = order[i] * 3;
            for (let a = 0; a < 3; a++) {
                box[a] = Math.min(box[a], lo[t + a]);
                box[3 + a] = Math.max(box[3 + a], hi[t + a]);
            }
        }
        for (let a = 0; a < 3; a++) {
            nodes[w + a] = box[a] - corner[a];
            nodes[w + 4 + a] = box[3 + a] - corner[a];
        }
        if (e - s <= LEAF_TRIANGLES || depth >= BVH_DEPTH) {
            nodes[w + 3] = s;
            nodes[w + 7] = e - s;
            return;
        }
        const node = used++;
        nodes[w + 3] = node;
        nodes[w + 7] = 0;
        const m = split(s, e);
        child(s, m, node * 16, depth + 1);
        child(m, e, node * 16 + 8, depth + 1);
    };
    if (count <= LEAF_TRIANGLES) {
        // (one leaf, beside nothing)
        child(0, count, 0, 1);
    } else {
        const m = split(0, count);
        child(0, m, 0, 1);
        child(m, count, 8, 1);
    }

    const triangles = new Float32Array(count * 12);
    for (let i = 0; i < count; i++) {
        const t = order[i] * 9;
        for (let a = 0; a < 3; a++) {
            triangles[i * 12 + a] = pieces[t + a] - corner[a];
            triangles[i * 12 + 4 + a] = pieces[t + 3 + a] - pieces[t + a];
            triangles[i * 12 + 8 + a] = pieces[t + 6 + a] - pieces[t + a];
        }
    }
    return { corner, nodes: nodes.subarray(0, used * 16), triangles };
};

// ---------------------------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------------------------

/**
 * Makes a texture from a canvas.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @param {HTMLCanvasElement} canvas - The canvas.
 * @param {string} name - The texture's name.
 * @param {boolean} [srgb] - Whether it holds colors, rather than data.
 * @param {boolean} [repeat] - Whether it repeats.
 * @returns {Texture} The texture.
 */
export const canvasTexture = (device, canvas, name, srgb = true, repeat = true) => {
    const texture = new Texture(device, {
        name,
        format: srgb ? PIXELFORMAT_SRGBA8 : PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: repeat ? ADDRESS_REPEAT : ADDRESS_CLAMP_TO_EDGE,
        addressV: repeat ? ADDRESS_REPEAT : ADDRESS_CLAMP_TO_EDGE,
        anisotropy: 8
    });
    texture.setSource(canvas);
    return texture;
};

const _whites = new WeakMap();

/**
 * A plain white texture, for a material that takes its colors from its vertices alone, so it can
 * share its shaders with materials that have a texture of their own: the engine builds a program
 * for each set of textures a material has, its shadows' included.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @returns {Texture} The texture, one for the device.
 */
export const whiteTexture = (device) => {
    let texture = _whites.get(device);
    if (!texture) {
        texture = new Texture(device, {
            name: 'white',
            width: 1,
            height: 1,
            format: PIXELFORMAT_SRGBA8,
            mipmaps: false,
            minFilter: FILTER_LINEAR,
            magFilter: FILTER_LINEAR
        });
        texture.lock().fill(255);
        texture.unlock();
        _whites.set(device, texture);
    }
    return texture;
};

/**
 * A canvas of a given size, and its context.
 *
 * @param {number} width - Its width.
 * @param {number} height - Its height.
 * @returns {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D }} The canvas.
 */
const makeCanvas = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return { canvas, ctx: canvas.getContext('2d') };
};

/**
 * Sun bleached timber: a pale gray brown, its grain running along the texture's u, with knots and
 * the darker checks of weathered wood. Gray, so vertex colors can tint each plank.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintWood = () => {
    const W = 512;
    const H = 256;
    const { canvas, ctx } = makeCanvas(W, H);
    const rng = random(31);
    ctx.fillStyle = '#b3a38c';
    ctx.fillRect(0, 0, W, H);
    // grain: long wavering streaks
    for (let i = 0; i < 260; i++) {
        const y = rng() * H;
        const shade = rng();
        ctx.strokeStyle = shade < 0.5 ? `rgba(70, 58, 44, ${0.08 + rng() * 0.18})` : `rgba(225, 215, 195, ${0.06 + rng() * 0.12})`;
        ctx.lineWidth = 0.5 + rng() * 2.2;
        ctx.beginPath();
        const amp = rng() * 3;
        const freq = 0.004 + rng() * 0.01;
        const phase = rng() * 10;
        for (let x = -10; x <= W + 10; x += 8) {
            const yy = y + Math.sin(x * freq + phase) * amp;
            if (x < 0) ctx.moveTo(x, yy);
            else ctx.lineTo(x, yy);
        }
        ctx.stroke();
    }
    // knots: small dark ovals drawn out along the grain, which bends around them in a faint
    // streak or two
    for (let i = 0; i < 7; i++) {
        const x = rng() * W;
        const y = rng() * H;
        const r = 2 + rng() * 3.5;
        for (let ring = 2; ring >= 1; ring--) {
            ctx.strokeStyle = `rgba(70, 55, 40, ${0.07 * ring})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.ellipse(x, y, r * (2.4 + ring * 2.2), r * (0.7 + ring * 0.35), 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillStyle = 'rgba(72, 54, 38, 0.7)';
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.5, r * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    // checks: thin dark cracks along the grain
    for (let i = 0; i < 40; i++) {
        const x = rng() * W;
        const y = rng() * H;
        ctx.strokeStyle = `rgba(40, 32, 24, ${0.3 + rng() * 0.4})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 20 + rng() * 80, y + (rng() - 0.5) * 2);
        ctx.stroke();
    }
    return canvas;
};

// ---------------------------------------------------------------------------------------------
// The jetty
// ---------------------------------------------------------------------------------------------

/**
 * A point in the jetty's own frame: how far along it, how far across it and how high.
 *
 * @param {number} along - Meters along it, from its start on the beach.
 * @param {number} across - Meters across it, from its middle; positive is the boat's side.
 * @param {number} y - The height.
 * @returns {number[]} The world position.
 */
export const jettyPoint = (along, across, y) => [
    JETTY.x + JETTY.dirX * along - JETTY.dirZ * across,
    y,
    JETTY.z + JETTY.dirZ * along + JETTY.dirX * across
];

/** The jetty's axes: along it, up, and across it. */
export const JETTY_AXES = [[JETTY.dirX, 0, JETTY.dirZ], [0, 1, 0], [-JETTY.dirZ, 0, JETTY.dirX]];

/** Where the jetty's lanterns hang: along, across and height. */
export const JETTY_LANTERNS = [
    [JETTY.length + JETTY.headDepth - 0.35, -JETTY.headWidth * 0.5 + 0.35, JETTY.deck + 2.05],
    [JETTY.length + JETTY.headDepth - 0.35, JETTY.headWidth * 0.5 - 0.35, JETTY.deck + 2.05],
    [JETTY.length * 0.5, -JETTY.width * 0.5 - 0.1, JETTY.deck + 2.05],
    [1.2, JETTY.width * 0.5 + 0.1, JETTY.deck + 2.05]
];

/** Where the mooring lines are tied on the jetty: along and across, on the deck's edge. */
export const JETTY_CLEATS = [
    [JETTY.length + 0.5, JETTY.headWidth * 0.5 - 0.12],
    [JETTY.length + JETTY.headDepth - 0.45, JETTY.headWidth * 0.5 - 0.12]
];

/**
 * The jetty: timber piles driven into the sand, bearers and joists across them, and a deck of
 * weathered planks, with a few steps up from the beach, a ladder down into the water at its head,
 * cleats for the boat's lines and posts for its lanterns. Below the high water mark the wood is
 * green with weed.
 *
 * @param {(x: number, z: number) => number} heightAt - The sea floor's height.
 * @returns {{ wood: Geo, metal: Geo, glass: Geo, piles: number[][] }} The timber, the cleats and
 * lantern frames, the lanterns' glass, and where the piles stand (x, z, radius) for collisions.
 */
export const buildJetty = (heightAt) => {
    const wood = new Geo();
    const metal = new Geo();
    const glass = new Geo();
    const piles = [];
    const rng = random(5);
    const [A, U, S] = JETTY_AXES;
    const J = JETTY;
    const deckTop = J.deck;
    const plankThick = 0.045;

    // Weathered timber: lighter where the sun bleaches it, green and dark below the tide line
    const weed = [0.32, 0.4, 0.22];
    const timber = (shade) => (p) => {
        const wet = 1 - math.smoothstep(-0.15, 0.55, p[1]);
        const deep = 1 - math.smoothstep(-1.5, -0.2, p[1]);
        const c = mix3([shade, shade * 0.96, shade * 0.9], weed, wet * 0.85);
        return mix3(c, [0.2, 0.26, 0.15], deep * 0.6);
    };

    // A pile, driven well into the sand. Its rings lie a step apart from the water's surface up
    // and down, one of them on it: the view of the pile under the water wavers with the ripples
    // and above it stands still (see islandBent), and a ring that straddled the surface would
    // carry some of the wavering up out of the water
    const pile = (along, across, top, radius = 0.13) => {
        const [x, , z] = jettyPoint(along, across, 0);
        const floor = heightAt(x, z);
        const step = (top - SEA_LEVEL) / Math.max(1, Math.ceil((top - SEA_LEVEL) / 0.35));
        const base = [x, SEA_LEVEL - step * Math.ceil((SEA_LEVEL - floor + 0.6) / step), z];
        const tip = [x, top, z];
        const rings = Math.max(2, Math.round((top - base[1]) / step));
        wood.cylinder(base, tip, radius * 1.05, radius, 10, rings, timber(0.72 + rng() * 0.12), true);
        piles.push([x, z, radius + 0.05]);
    };

    const bearerTop = deckTop - plankThick - 0.18;
    const bearerHalf = 0.11;

    // The walkway: pairs of piles every 2.9 m, a bearer across each pair, three joists along
    const spans = Math.round(J.length / 2.9);
    for (let i = 0; i <= spans; i++) {
        const along = (i / spans) * J.length;
        for (const s of [-1, 1]) {
            pile(along, s * (J.width * 0.5 + 0.1), bearerTop + 0.05);
        }
        wood.box(jettyPoint(along, 0, bearerTop - bearerHalf), JETTY_AXES, [0.1, bearerHalf, J.width * 0.5 + 0.28], timber(0.7)([0, 1, 0]), 2);
    }
    for (const across of [-0.8, 0, 0.8]) {
        wood.box(jettyPoint(J.length * 0.5, across, deckTop - plankThick - 0.09), JETTY_AXES, [J.length * 0.5 + 0.2, 0.09, 0.05], timber(0.66)([0, 1, 0]), 3);
    }

    // The head: a grid of piles, bearers across, and joists along
    const headAlongs = [J.length, J.length + J.headDepth * 0.5, J.length + J.headDepth];
    const headAcross = [-J.headWidth * 0.5 + 0.1, -J.headWidth * 0.17, J.headWidth * 0.17, J.headWidth * 0.5 - 0.1];
    for (const along of headAlongs) {
        for (const across of headAcross) {
            const corner = Math.abs(across) > J.headWidth * 0.4 && along > J.length + J.headDepth * 0.9;
            // the outer corners rise above the deck as mooring posts
            pile(along, across, corner ? deckTop + 0.75 : bearerTop + 0.05, corner ? 0.15 : 0.13);
        }
        wood.box(jettyPoint(along, 0, bearerTop - bearerHalf), JETTY_AXES, [0.1, bearerHalf, J.headWidth * 0.5 + 0.15], timber(0.7)([0, 1, 0]), 2);
    }
    for (let k = 0; k < 7; k++) {
        const across = -J.headWidth * 0.5 + 0.3 + (k / 6) * (J.headWidth - 0.6);
        wood.box(jettyPoint(J.length + J.headDepth * 0.5, across, deckTop - plankThick - 0.09), JETTY_AXES, [J.headDepth * 0.5 + 0.1, 0.09, 0.05], timber(0.66)([0, 1, 0]), 3);
    }

    // The deck: planks laid across, each a little different, with gaps between, and each cut
    // from its own stretch of timber, so a knot in one does not turn up again in the next
    const grain = random(77);
    const plank = (along, across, halfWidth, halfLength, alongAxis) => {
        const shade = 0.68 + rng() * 0.3 - (rng() < 0.12 ? 0.18 : 0);
        const tint = [shade, shade * (0.94 + rng() * 0.04), shade * (0.86 + rng() * 0.06), 1];
        const center = jettyPoint(along, across, deckTop - plankThick * 0.5 + (rng() - 0.5) * 0.008);
        const axes = alongAxis ? JETTY_AXES : JETTY_AXES;
        wood.box(center, axes, [halfWidth, plankThick * 0.5, halfLength], tint, 1.6, [grain(), grain()]);
    };
    for (let along = 0.1; along < J.length - 0.05; along += 0.205) {
        plank(along, (rng() - 0.5) * 0.04, 0.095, J.width * 0.5 + 0.08 + rng() * 0.04, true);
    }
    for (let along = J.length + 0.1; along < J.length + J.headDepth; along += 0.205) {
        plank(along, 0, 0.095, J.headWidth * 0.5 + 0.06, true);
    }

    // Steps up from the sand, on stringers
    const stepSand = heightAt(...[jettyPoint(-2.6, 0, 0)[0], jettyPoint(-2.6, 0, 0)[2]]);
    for (let s = 1; s <= 3; s++) {
        const along = -2.6 + (s - 0.5) * 0.65;
        const top = stepSand + (deckTop - stepSand) * (s / 4);
        wood.box(jettyPoint(along, 0, top - 0.03), JETTY_AXES, [0.3, 0.03, J.width * 0.5 - 0.05], timber(0.8)([0, 1, 0]), 1.6);
    }
    for (const s of [-1, 1]) {
        const a = jettyPoint(-2.7, s * (J.width * 0.5 - 0.1), stepSand - 0.1);
        const b = jettyPoint(0.1, s * (J.width * 0.5 - 0.1), deckTop - plankThick);
        const mid = lerp(a, b, 0.5);
        const axis = normalize(sub(b, a));
        const up = normalize(cross(S, axis));
        wood.box(mid, [axis, up, S], [distance(a, b) * 0.5, 0.1, 0.04], timber(0.7)([0, 1, 0]), 2);
    }

    // The ladder down into the water, on the head's far side from the boat
    const ladderAlong = J.length + J.headDepth * 0.55;
    const ladderAcross = -J.headWidth * 0.5 - 0.08;
    for (const off of [-0.25, 0.25]) {
        const top = jettyPoint(ladderAlong + off, ladderAcross, deckTop + 0.7);
        const bottom = jettyPoint(ladderAlong + off, ladderAcross, -1.4);
        metal.cylinder(bottom, top, 0.022, 0.022, 8, 6, () => [0.62, 0.62, 0.6, 1], true);
    }
    for (let y = -1.2; y < deckTop; y += 0.3) {
        const a = jettyPoint(ladderAlong - 0.25, ladderAcross, y);
        const b = jettyPoint(ladderAlong + 0.25, ladderAcross, y);
        metal.cylinder(a, b, 0.016, 0.016, 6, 1, p => (p[1] < 0.3 ? [0.42, 0.45, 0.35, 1] : [0.62, 0.62, 0.6, 1]));
    }

    // Cleats for the boat's lines
    for (const [along, across] of JETTY_CLEATS) {
        const c = jettyPoint(along, across, deckTop + 0.04);
        metal.box(c, JETTY_AXES, [0.16, 0.025, 0.035], [0.22, 0.22, 0.24, 1]);
        for (const off of [-0.07, 0.07]) {
            metal.box(add(c, add(scale(A, off), scale(U, -0.02))), JETTY_AXES, [0.025, 0.04, 0.03], [0.22, 0.22, 0.24, 1]);
        }
    }

    // Lantern posts: a post, an arm, and a lantern hanging from it, its glass lit at night
    for (const [along, across, height] of JETTY_LANTERNS) {
        const onHead = along > J.length;
        const postAcross = across + (onHead ? 0 : Math.sign(across) * 0.12);
        const base = jettyPoint(along, postAcross, onHead ? deckTop : bearerTop - 0.3);
        const top = jettyPoint(along, postAcross, height + 0.35);
        wood.box(lerp(base, top, 0.5), JETTY_AXES, [0.06, (top[1] - base[1]) * 0.5, 0.06], timber(0.76)([0, 1, 0]), 2);
        const inward = onHead ? -Math.sign(across) : -Math.sign(across);
        const armEnd = jettyPoint(along, postAcross + inward * 0.45, height + 0.32);
        wood.box(lerp(top, armEnd, 0.5), JETTY_AXES, [0.035, 0.035, 0.24], timber(0.76)([0, 1, 0]), 2);
        const lamp = jettyPoint(along, postAcross + inward * 0.4, height);
        const brass = [0.3, 0.22, 0.12, 1];
        metal.box(add(lamp, [0, 0.16, 0]), JETTY_AXES, [0.1, 0.025, 0.1], brass);
        metal.box(add(lamp, [0, -0.13, 0]), JETTY_AXES, [0.085, 0.02, 0.085], brass);
        metal.cylinder(add(lamp, [0, 0.18, 0]), add(lamp, [0, 0.32, 0]), 0.012, 0.012, 6, 1, () => brass);
        for (const [sa, sc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
            const corner = add(lamp, add(scale(A, sa * 0.075), scale(S, sc * 0.075)));
            metal.box(corner, JETTY_AXES, [0.008, 0.14, 0.008], brass);
        }
        glass.box(lamp, JETTY_AXES, [0.07, 0.12, 0.07], [1, 1, 1, 1]);
    }

    return { wood, metal, glass, piles };
};

// ---------------------------------------------------------------------------------------------
// The boat
// ---------------------------------------------------------------------------------------------

/**
 * The boat: a day-sailing keelboat, of the kind of a Sonar or a J/22, its measures in meters (see
 * buildBoat). Its frame: x to starboard, y up from the waterline, z aft, from the middle of its
 * deck.
 */
export const BOAT = {
    /** Its length on deck, and its greatest beam. */
    length: 6.6,
    beam: 2.3,
    /** How deep its hull reaches below the waterline at its deepest, its keel aside. */
    draft: 0.34,
    /**
     * Its sheer, the line of its deck's edge: the height above the waterline where it is lowest,
     * how far aft that is, a share of its length, and how fast it rises from there toward the
     * bow and the stern, with the square of the share.
     */
    sheer: [0.57, 0.8, 0.36],
    /** Its transom's half beam, at the sheer. */
    transom: 0.95,
    /** How far its stem falls for every meter aft: raked back some 40 degrees from upright. */
    rake: 1.2,
    /** How much higher the middle of its deck stands than the deck's edges, where it is widest. */
    camber: 0.045,
    /**
     * Its cockpit: where it starts and ends, shares of the length; how far in from the sheer its
     * sides stand; the heights of its benches and its sole above the waterline; how wide the
     * benches are; and how high its coaming stands above the deck.
     */
    cockpit: { from: 0.46, to: 0.93, inset: 0.27, bench: 0.44, sole: 0.12, seat: 0.42, coaming: 0.09 },
    /** Its fin keel: where its root's leading and trailing edges are (z), and its tip's, and how deep its tip is. */
    keel: { root: [-0.45, 0.55], tip: [-0.05, 0.57], depth: 1.2 }
};

/**
 * The sheer's height above the waterline, a share t of the way from the bow to the stern.
 *
 * @param {number} t - From 0 at the bow to 1 at the transom.
 * @returns {number} The height.
 */
const sheerAt = t => BOAT.sheer[0] + BOAT.sheer[2] * (t - BOAT.sheer[1]) ** 2;

/**
 * The deck's half beam, out to the sheer: fine at the bow, widest a little aft of the middle,
 * narrowing a little to the transom.
 *
 * @param {number} t - From 0 at the bow to 1 at the transom.
 * @returns {number} The half beam.
 */
const halfBeamAt = (t) => {
    const half = BOAT.beam * 0.5;
    return t <= 0.6 ?
        half * Math.pow(Math.sin(Math.PI * 0.5 * t / 0.6), 0.8) :
        half - (half - BOAT.transom) * ((t - 0.6) / 0.4) ** 2;
};

/**
 * The height of the hull's lowest point, its keel line: the stem, raked, turning in a rounded
 * forefoot into the long curve of the bottom, which is deepest halfway along and rises aft to
 * just under the water at the transom.
 *
 * @param {number} t - From 0 at the bow to 1 at the transom.
 * @returns {number} The height.
 */
const keelLineAt = (t) => {
    const stem = sheerAt(0) - 0.02 - BOAT.rake * t * BOAT.length;
    const d = BOAT.draft;
    const bottom = t < 0.5 ? -d * (1 - ((0.5 - t) / 0.45) ** 2) : -d + (d - 0.03) * ((t - 0.5) / 0.5) ** 1.5;
    // the higher of the two, the corner between them rounded
    return Math.min(0.5 * (stem + bottom + Math.sqrt((stem - bottom) ** 2 + 0.0144)), sheerAt(t));
};

/** How many points a hull section has up each side, from its keel to its sheer. */
const SECTION_POINTS = 14;

/**
 * A section across the hull: points up its starboard side, from the keel line out and up to the
 * sheer, each as x out from the centerline and y up from the waterline. Each is a quarter of a
 * superellipse, a V at the bow, round in the bilge amidships and fuller aft, its bottom lifted
 * toward the keel by the bottom's rise, the deadrise.
 *
 * @param {number} t - From 0 at the bow to 1 at the transom.
 * @returns {number[][]} The points.
 */
const hullSection = (t) => {
    const b = halfBeamAt(t);
    const s = sheerAt(t);
    const h = s - keelLineAt(t);
    const n = 1.4 + 1.0 * math.smoothstep(0.02, 0.45, t) + 0.4 * math.smoothstep(0.5, 1, t);
    const rise = 0.06 + 0.12 * (1 - math.smoothstep(0.5, 1, t)) + 0.3 * (1 - math.smoothstep(0.05, 0.4, t));
    const pts = [];
    for (let i = 0; i <= SECTION_POINTS; i++) {
        const a = (i / SECTION_POINTS) * Math.PI * 0.5;
        const c = Math.cos(a);
        const x = b * Math.pow(Math.sin(a), 2 / n);
        pts.push([x, s - h * Math.pow(c, 2 / n) + rise * x * c * c]);
    }
    return pts;
};

/**
 * How far out from the centerline the hull's outside is, at a height.
 *
 * @param {number} t - From 0 at the bow to 1 at the transom.
 * @param {number} y - The height above the waterline.
 * @returns {number} The half width, 0 below the keel line.
 */
const hullHalfWidth = (t, y) => {
    const pts = hullSection(t);
    if (y <= pts[0][1]) return 0;
    for (let k = 0; k < pts.length - 1; k++) {
        const [x0, y0] = pts[k];
        const [x1, y1] = pts[k + 1];
        if (y <= y1) return x0 + (x1 - x0) * (y - y0) / Math.max(y1 - y0, 1e-6);
    }
    return pts[pts.length - 1][0];
};

/**
 * The deck's height above the waterline: the sheer's, and the camber above it, highest along the
 * centerline.
 *
 * @param {number} t - From 0 at the bow to 1 at the transom.
 * @param {number} x - How far out from the centerline.
 * @returns {number} The height.
 */
const deckHeightAt = (t, x) => {
    const b = halfBeamAt(t);
    return sheerAt(t) + BOAT.camber * (b / (BOAT.beam * 0.5)) * (1 - Math.min((x / Math.max(b, 1e-4)) ** 2, 1));
};

/**
 * How far out the cockpit's sides stand from the centerline, following the hull in from the
 * sheer; and forward and aft of the cockpit, where the deck's columns are laid out as if it went
 * on, at most halfway out.
 *
 * @param {number} t - From 0 at the bow to 1 at the transom.
 * @returns {number} The half width.
 */
const cockpitHalfWidth = (t) => {
    const b = halfBeamAt(t);
    return Math.max(b - BOAT.cockpit.inset, b * 0.5);
};

/**
 * The boat's plan, as the water sees it (see islandHullPlan): at its deck and at its waterline,
 * where its middle is, as z; its half length; its half beam where it is widest; how far aft of
 * its middle that is (its shoulder, as z); and its half beam at the transom, a share of the
 * widest.
 */
export const BOAT_PLAN = (() => {
    const L = BOAT.length;
    let bow = 1;
    let widest = 0;
    let shoulder = 0;
    for (let k = 0; k <= 600; k++) {
        const t = k / 600;
        if (keelLineAt(t) < 0) {
            bow = Math.min(bow, t);
            const w = hullHalfWidth(t, 0);
            if (w > widest) {
                widest = w;
                shoulder = t;
            }
        }
    }
    const waterBow = (bow - 0.5) * L;
    return {
        deck: { middle: 0, half: L * 0.5, beam: BOAT.beam * 0.5, shoulder: 0.1 * L, stern: BOAT.transom / (BOAT.beam * 0.5) },
        waterline: {
            middle: (waterBow + L * 0.5) * 0.5,
            half: (L * 0.5 - waterBow) * 0.5,
            beam: widest,
            shoulder: (shoulder - 0.5) * L,
            stern: hullHalfWidth(1, 0) / widest
        }
    };
})();

// The rig's paint, metal, rope and cloth (sRGB, as the boat's other vertex colors are)
const RIGGING = {
    spar: [0.78, 0.79, 0.81, 1],
    fitting: [0.13, 0.135, 0.14, 1],
    wire: [0.82, 0.83, 0.84, 1],
    rope: [0.9, 0.88, 0.82, 1],
    sheet: [0.16, 0.25, 0.52, 1],
    halyard: [0.78, 0.2, 0.16, 1],
    grip: [0.05, 0.05, 0.05, 1]
};

/** Where the mast stands, a share of the way aft. */
const MAST_AT = 0.375;

/** Where the shrouds come down to the deck's edge, a share of the way aft: a little aft of the mast. */
const SHROUD_AT = MAST_AT + 0.025;

/**
 * The boat's rig, in its frame (see BOAT): a fractional sloop's. Its aluminum mast stands on the
 * deck, held by a forestay to the stem, a backstay to the transom, and on each side by a cap
 * shroud over a spreader and a lower shroud, both down to the deck's edge a little aft of it.
 * The mainsail is set, its boom let out to starboard, away from the jetty, nearly square across
 * the trade wind, which blows from astern; and the jib is set on the forestay, let out to
 * starboard too, filling ahead of the mast.
 */
export const RIG = (() => {
    const z = (MAST_AT - 0.5) * BOAT.length;
    const foot = deckHeightAt(MAST_AT, 0);
    const out = t => halfBeamAt(t) - 0.075;
    return {
        /** The mast: where it stands, fore and aft; the heights of its foot and its top; its radius, and at the top. */
        mast: { z, foot, top: 8.9, radius: 0.042, tip: 0.03 },
        /** How high up the mast the forestay and the cap shrouds meet it. */
        hounds: 7.75,
        /** The spreaders: their height, their length, and how far they sweep aft, in degrees. */
        spreaders: { height: 4.6, length: 0.72, sweep: 18 },
        /** Where the starboard cap shroud comes down to the deck (the port one mirrored), and the lower shroud a little forward of it. */
        chainplate: [out(SHROUD_AT), deckHeightAt(SHROUD_AT, out(SHROUD_AT)), (SHROUD_AT - 0.5) * BOAT.length],
        lower: [out(SHROUD_AT - 0.035), deckHeightAt(SHROUD_AT - 0.035, out(SHROUD_AT - 0.035)), (SHROUD_AT - 0.035 - 0.5) * BOAT.length],
        /** Where the forestay comes down to the stem, and the backstay to the transom. */
        stem: [0, sheerAt(0) + 0.04, -BOAT.length * 0.5 + 0.09],
        stern: [0, sheerAt(1) + 0.05, BOAT.length * 0.5 - 0.05],
        /** The boom: its gooseneck's height, its length and radius, and how far it is let out to starboard, in degrees from straight aft. */
        boom: { height: foot + 0.86, length: 3.25, radius: 0.04, angle: 75 },
        /**
         * The mainsail: the heights of its tack and its head on the mast; its foot's length, out
         * along the boom; how far its battens hold its leech out beyond a straight line from clew
         * to head, at most (the roach); its head board's width; and how deep it is cut to set, a
         * share of its width.
         */
        sail: { tack: foot + 0.92, head: 8.72, foot: 3.05, roach: 0.34, headboard: 0.15, camber: 0.12 },
        /**
         * The jib: how far up the forestay from its fitting its tack is, and its head, a share of
         * the forestay's length; how far its clew stands out from its luff, square to it, and how
         * far up the luff from the tack that is; its head's width; how deep it is cut; and how far
         * it is let out, turned about the forestay from the centerline to starboard, in degrees.
         */
        jib: { tack: 0.1, head: 0.93, span: 2.25, clew: 1.25, headWidth: 0.05, camber: 0.11, angle: 50 }
    };
})();

/** The way the boom points, out to starboard and aft, in the boat's frame. */
export const BOOM_DIRECTION = [Math.sin(RIG.boom.angle * Math.PI / 180), 0, Math.cos(RIG.boom.angle * Math.PI / 180)];

/** How far aft the mainsail's luff runs up the mast: in its track, on the mast's after face. */
export const LUFF_Z = RIG.mast.z + RIG.mast.radius;

/** Where the boom pivots on the mast, at its gooseneck. */
export const GOOSENECK = [0, RIG.boom.height, LUFF_Z + 0.025];

/** The forestay, from its fitting on the stem up to the hounds, on the mast's forward face. */
export const FORESTAY = [RIG.stem, [0, RIG.hounds, RIG.mast.z - RIG.mast.radius]];

/**
 * Each sail's frame, in the boat's (see buildSail): where its tack is; the way up its luff; the
 * way across it, square to the luff, toward its clew; and the way to leeward, square to both. The
 * mainsail's luff runs up the mast and its foot along the boom; the jib's luff runs up the
 * forestay, and it is let out by turning it about the forestay.
 */
export const SAIL_FRAMES = (() => {
    const main = { tack: [0, RIG.sail.tack, LUFF_Z], up: [0, 1, 0], across: BOOM_DIRECTION };
    const [stem, hounds] = FORESTAY;
    const up = normalize(sub(hounds, stem));
    // square to the luff in the centerline plane, aft and down, then turned out to starboard
    const turn = RIG.jib.angle * Math.PI / 180;
    const across = add(scale([0, -up[2], up[1]], Math.cos(turn)), [Math.sin(turn), 0, 0]);
    const jib = { tack: add(stem, scale(up, RIG.jib.tack)), up, across };
    for (const frame of [main, jib]) frame.leeward = cross(frame.up, frame.across);
    return { main, jib };
})();

/** How long the jib's luff is, from its tack to its head on the forestay. */
const JIB_LUFF = distance(...FORESTAY) * RIG.jib.head - RIG.jib.tack;

/** How far apart the points of the sails' cloths are, about, in meters (see buildSail). */
const SAIL_SPACING = 0.15;

/** The mainsail's battens: each a share of the way up its leech, and how far in from it it runs. */
const BATTENS = [[0.225, 0.5], [0.425, 0.5], [0.625, 0.72], [0.825, 0.55]];

/**
 * The sails as they are cut (see buildSail), each laid flat, x across from its luff and y up it,
 * in meters: how long its luff is; how many rows of points its cloth has up it; how wide it is
 * the widest, at its clew, and how far up the luff that is, a share of it; its width a share of
 * the way up; how deep it is cut; its battens; whether it has a foot of its own along a boom; its
 * frame in the boat (see SAIL_FRAMES); and for its texture (see paintSail), its cloth's color
 * (sRGB), the texture's size, a seed for its shades, and where up the luff its telltales are. The
 * mainsail is dyed the brand's orange, to carry the PlayCanvas mark and name printed in white
 * (see SAIL_PRINT); the jib is plain white sailcloth. The mainsail's leech curves
 * out beyond a straight line from its clew to its head board, held by its battens; the jib's
 * runs straight from its clew to its narrow head, and its foot straight from its tack to its
 * clew, with its clew on a row of its own.
 */
export const SAILS = (() => {
    const { tack, head, foot, roach, headboard, camber } = RIG.sail;
    const mainHeight = head - tack;
    const main = {
        height: mainHeight,
        rows: Math.round(mainHeight / SAIL_SPACING),
        span: foot,
        clew: 0,
        width: v => foot * (1 - v) + headboard * v + roach * Math.pow(Math.sin(Math.PI * v), 1.2),
        camber,
        battens: BATTENS,
        foot: true,
        frame: SAIL_FRAMES.main,
        cloth: [240, 102, 44],
        texels: [1024, 2048],
        seed: 7411,
        telltales: [0.55, 0.8]
    };
    const { span, headWidth } = RIG.jib;
    const rows = Math.round(JIB_LUFF / SAIL_SPACING);
    const c = Math.round(RIG.jib.clew / JIB_LUFF * rows) / rows;
    const jib = {
        height: JIB_LUFF,
        rows,
        span,
        clew: c,
        width: v => (v < c ? span * v / c : span + (headWidth - span) * (v - c) / (1 - c)),
        camber: RIG.jib.camber,
        battens: [],
        foot: false,
        frame: SAIL_FRAMES.jib,
        cloth: [234, 232, 224],
        texels: [512, 2048],
        seed: 7433,
        telltales: [0.25, 0.5, 0.75]
    };
    return { main, jib };
})();

/**
 * What each sail's cloth is kept out of (see SailCloth), each a capsule a little thicker than
 * what it stands for, from one end to the other, and its radius: the mainsail out of the mast and
 * the boom (second, for it swings: see SAIL_BOOM), and, let out, the shrouds and spreader it
 * presses against on either side; the jib out of the mast.
 */
export const SAIL_OBSTACLES = (() => {
    const { mast, boom, hounds, spreaders, chainplate, lower } = RIG;
    const sweep = spreaders.sweep * Math.PI / 180;
    const mastCapsule = [[0, mast.foot, mast.z], [0, mast.top, mast.z], mast.radius + 0.012];
    const shrouds = (side) => {
        const tip = [side * spreaders.length * Math.cos(sweep), spreaders.height, mast.z + spreaders.length * Math.sin(sweep)];
        return [
            [[side * 0.04, hounds - 0.02, mast.z], tip, 0.03],
            [tip, [side * chainplate[0], chainplate[1], chainplate[2]], 0.03],
            [[side * 0.045, spreaders.height - 0.05, mast.z], [side * lower[0], lower[1], lower[2]], 0.03],
            [[side * mast.radius, spreaders.height, mast.z], tip, 0.035]
        ];
    };
    return {
        main: [
            mastCapsule,
            [GOOSENECK, add(GOOSENECK, scale(BOOM_DIRECTION, boom.length)), boom.radius + 0.015],
            ...shrouds(1),
            ...shrouds(-1)
        ],
        jib: [mastCapsule]
    };
})();

/** Which of the mainsail's obstacles is the boom (see SAIL_OBSTACLES). */
export const SAIL_BOOM = 1;

/**
 * A point on a sail, in the boat's frame, from where it is on the sail laid flat (see buildSail).
 *
 * @param {{ tack: number[], up: number[], across: number[], leeward: number[] }} frame - The sail's frame.
 * @param {number} x - How far across it from the luff.
 * @param {number} y - How far up the luff.
 * @param {number} [depth] - How far to leeward.
 * @returns {number[]} The point.
 */
export const sailPoint = (frame, x, y, depth = 0) => add(frame.tack, add(add(scale(frame.across, x), scale(frame.up, y)), scale(frame.leeward, depth)));

/**
 * A ring for a loft: a streamlined section across a fin or a blade, at height y, round at its
 * leading edge, ahead, and sharp at its trailing edge (a NACA four digit section, closed).
 *
 * @param {number} y - Its height.
 * @param {number} zFront - Its leading edge.
 * @param {number} zBack - Its trailing edge.
 * @param {number} half - Its half thickness.
 * @param {number} n - How many points, even.
 * @returns {number[][]} The points.
 */
const foilRing = (y, zFront, zBack, half, n) => {
    const m = n / 2;
    const pts = [];
    for (let k = 0; k < n; k++) {
        const side = k <= m ? 1 : -1;
        const j = k <= m ? k : n - k;
        const c = (1 - Math.cos((j / m) * Math.PI)) * 0.5;
        const t = (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1036 * c * c * c * c) / 0.1;
        pts.push([side * half * t, y, zFront + (zBack - zFront) * c]);
    }
    return pts;
};

/**
 * Adds a rope or a wire: a tube from a to b, sagging by `sag` in its middle, in straight lengths.
 *
 * @param {Geo} geo - The geometry to add it to.
 * @param {number[]} a - One end.
 * @param {number[]} b - The other.
 * @param {number} radius - Its radius.
 * @param {number[]} color - Its color.
 * @param {number} [sag] - How far its middle sags below a straight line.
 */
const rigLine = (geo, a, b, radius, color, sag = 0) => {
    const lengths = sag > 0 ? 8 : 1;
    let from = a;
    for (let s = 1; s <= lengths; s++) {
        const f = s / lengths;
        const to = add(lerp(a, b, f), [0, -4 * sag * f * (1 - f), 0]);
        geo.cylinder(from, to, radius, radius, 6, 1, () => color);
        from = to;
    }
};

/**
 * Adds a rope along a path of points, each length sagging a little.
 *
 * @param {Geo} geo - The geometry to add it to.
 * @param {number[][]} points - The points.
 * @param {number} radius - Its radius.
 * @param {number[]} color - Its color.
 * @param {number} [sag] - How far each length sags.
 */
const rigPath = (geo, points, radius, color, sag = 0) => {
    for (let k = 0; k < points.length - 1; k++) rigLine(geo, points[k], points[k + 1], radius, color, sag);
};

/**
 * Adds a winch: its base, its drum and its top, on a surface at a point, upright.
 *
 * @param {Geo} geo - The geometry to add it to.
 * @param {number[]} base - Where it stands.
 */
const winch = (geo, base) => {
    const at = y => add(base, [0, y, 0]);
    geo.cylinder(at(-0.01), at(0.03), 0.07, 0.068, 16, 1, () => RIGGING.fitting);
    geo.cylinder(at(0.03), at(0.11), 0.055, 0.05, 16, 1, () => RIGGING.spar);
    geo.cylinder(at(0.11), at(0.135), 0.05, 0.04, 16, 1, () => RIGGING.fitting, true);
};

/**
 * Adds a cleat: a base and its two horns, lengthwise along a direction on a surface.
 *
 * @param {Geo} geo - The geometry to add it to.
 * @param {number[]} at - Where it stands.
 * @param {number[]} along - The way its horns run, level.
 * @param {number[]} color - Its color.
 * @param {number} [size] - Its half length.
 */
const cleat = (geo, at, along, color, size = 0.08) => {
    const side = normalize(cross([0, 1, 0], along));
    const axes = [side, [0, 1, 0], along];
    geo.box(add(at, [0, 0.01, 0]), axes, [0.018, 0.012, size * 0.45], color);
    geo.box(add(at, [0, 0.035, 0]), axes, [0.014, 0.012, size], color);
};

/**
 * The rig (see RIG), in the boat's frame: the spars, the mast with its spreaders and the boom,
 * with their black fittings; the standing rigging, stainless wire; and the running rigging, rope.
 * The sails are cloths of their own (see buildSail).
 *
 * @returns {{ spars: Geo, wire: Geo, rope: Geo }} The spars, the wire and the rope.
 */
const buildRig = () => {
    const spars = new Geo();
    const boomGeo = new Geo();
    const wire = new Geo();
    const rope = new Geo();
    const { mast, boom, hounds, spreaders, chainplate, lower, stem, stern } = RIG;
    const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const spar = () => RIGGING.spar;
    const fitting = () => RIGGING.fitting;

    // The mast, tapering above the hounds: its step and its boot on the deck, the spreaders'
    // bracket, the tangs at the hounds, and the crane at the masthead that holds the backstay
    // clear of the mainsail's head
    spars.cylinder([0, mast.foot - 0.03, mast.z], [0, hounds, mast.z], mast.radius, mast.radius, 14, 10, spar);
    spars.cylinder([0, hounds, mast.z], [0, mast.top, mast.z], mast.radius, mast.tip, 14, 3, spar, true);
    spars.cylinder([0, mast.foot - 0.01, mast.z], [0, mast.foot + 0.05, mast.z], 0.07, 0.052, 14, 1, fitting, true);
    spars.box([0, hounds, mast.z], AXES, [0.05, 0.03, 0.05], RIGGING.fitting);
    spars.box([0, spreaders.height, mast.z], AXES, [0.056, 0.035, 0.05], RIGGING.fitting);
    spars.box([0, mast.top - 0.035, mast.z + 0.09], AXES, [0.016, 0.02, 0.11], RIGGING.fitting);
    const crane = [0, mast.top - 0.04, mast.z + 0.19];

    // The spreaders, swept aft, each with its tip's boot where the cap shroud passes over it
    const sweep = spreaders.sweep * Math.PI / 180;
    const tips = [-1, 1].map(side => [side * spreaders.length * Math.cos(sweep), spreaders.height, mast.z + spreaders.length * Math.sin(sweep)]);
    for (const tip of tips) {
        const root = [Math.sign(tip[0]) * mast.radius, spreaders.height, mast.z + mast.radius * Math.sin(sweep)];
        spars.cylinder(root, tip, 0.019, 0.012, 8, 1, spar, true);
        spars.box(tip, AXES, [0.016, 0.03, 0.016], RIGGING.fitting);
    }

    // The boom, from its gooseneck on the mast's after face out to its end fitting, with the
    // mainsheet's block under its end: in a geometry of its own, to swing (see NoonBoat)
    const along = BOOM_DIRECTION;
    const across = [-along[2], 0, along[0]];
    const boomAt = d => add(GOOSENECK, scale(along, d));
    const BOOM_AXES = [across, [0, 1, 0], along];
    boomGeo.cylinder(boomAt(0.03), boomAt(boom.length), boom.radius, boom.radius, 12, 4, spar, true);
    boomGeo.box(boomAt(0.01), BOOM_AXES, [0.03, 0.045, 0.035], RIGGING.fitting);
    boomGeo.box(boomAt(boom.length + 0.012), BOOM_AXES, [boom.radius + 0.004, boom.radius + 0.006, 0.02], RIGGING.fitting);
    boomGeo.box(add(boomAt(boom.length - 0.3), [0, -boom.radius - 0.06, 0]), BOOM_AXES, [0.022, 0.035, 0.028], RIGGING.fitting);

    // The standing rigging: the forestay, from its fitting on the stem; the backstay, from the
    // crane down to the transom; and each side, the cap shroud from the hounds over its
    // spreader's tip, and the lower shroud from under the spreaders, each down to the deck by its
    // turnbuckle, on its chainplate
    const stay = (a, b) => wire.cylinder(a, b, 0.0028, 0.0028, 6, 1, () => RIGGING.wire);
    const footing = (foot, top) => {
        const turnbuckle = add(foot, scale(normalize(sub(top, foot)), 0.16));
        wire.cylinder(foot, turnbuckle, 0.007, 0.006, 6, 1, () => RIGGING.wire);
        spars.box(add(foot, [0, -0.005, 0]), AXES, [0.012, 0.012, 0.03], RIGGING.wire);
        return turnbuckle;
    };
    stay(footing(stem, FORESTAY[1]), FORESTAY[1]);
    stay(crane, footing(stern, crane));
    for (const side of [-1, 1]) {
        const tip = tips[side < 0 ? 0 : 1];
        const cap = [side * chainplate[0], chainplate[1], chainplate[2]];
        stay([side * 0.04, hounds - 0.02, mast.z], tip);
        stay(tip, footing(cap, tip));
        const foot = [side * lower[0], lower[1], lower[2]];
        const top = [side * 0.045, spreaders.height - 0.05, mast.z];
        stay(top, footing(foot, top));
    }

    // The jib's hanks along the forestay, from its tack to its head
    const jibFrame = SAIL_FRAMES.jib;
    for (let y = 0.25; y < JIB_LUFF; y += 0.62) {
        spars.box(sailPoint(jibFrame, 0, y), [[1, 0, 0], jibFrame.up, cross([1, 0, 0], jibFrame.up)], [0.008, 0.02, 0.012], RIGGING.wire);
    }

    // The halyards: the main's down the mast's face to its cleat; the jib's, from the jib's head
    // up to its sheave over the forestay and down the mast. The sheets and the vang move with
    // the boom and the jib (see buildRunningRigging); their fairleads and the vang's foot stay.
    const halyardAt = (y, radius, a) => [Math.sin(a) * (radius + 0.005), y, mast.z - Math.cos(a) * (radius + 0.005)];
    const cleatAt = 1.1 + mast.foot;
    rigLine(rope, halyardAt(mast.top - 0.06, mast.tip, -0.7), halyardAt(hounds + 0.06, mast.radius, -0.7), 0.004, RIGGING.halyard);
    rigLine(rope, halyardAt(hounds + 0.06, mast.radius, -0.7), halyardAt(cleatAt, mast.radius, -0.7), 0.004, RIGGING.halyard);
    spars.box(halyardAt(cleatAt - 0.02, mast.radius - 0.003, -0.7), AXES, [0.012, 0.035, 0.012], RIGGING.fitting);
    const jibHead = sailPoint(jibFrame, 0, JIB_LUFF);
    const sheave = halyardAt(hounds + 0.1, mast.radius, 0.6);
    rigLine(rope, jibHead, sheave, 0.004, RIGGING.rope);
    rigLine(rope, sheave, halyardAt(cleatAt, mast.radius, 0.6), 0.004, RIGGING.rope);
    spars.box(halyardAt(cleatAt - 0.02, mast.radius - 0.003, 0.6), AXES, [0.012, 0.035, 0.012], RIGGING.fitting);

    spars.box(RUNNING.vangFoot, AXES, [0.02, 0.03, 0.02], RIGGING.fitting);
    for (const side of [-1, 1]) {
        spars.box(add(RUNNING.fairlead(side), [0, -0.015, 0]), AXES, [0.018, 0.022, 0.03], RIGGING.fitting);
    }

    return { spars, boom: boomGeo, wire, rope };
};

/**
 * Where the running rigging is led, in the boat's frame: the traveler, across the cockpit's
 * after end, its height and how far it runs either side; the vang's foot on the mast; the jib
 * sheets' fairleads and winches, each side; and where the lazy jib sheet passes the mast's front.
 */
export const RUNNING = (() => {
    const { from, to } = BOAT.cockpit;
    const { mast } = RIG;
    const lead = (t, side) => {
        const x = halfBeamAt(t) - 0.13;
        return [side * x, deckHeightAt(t, x) + 0.045, (t - 0.5) * BOAT.length];
    };
    const winchAt = (t, side) => {
        const x = side * (halfBeamAt(t) - BOAT.cockpit.inset + 0.15);
        return [x, deckHeightAt(t, Math.abs(x)) + 0.12, (t - 0.5) * BOAT.length];
    };
    return {
        traveler: { z: (to - 0.5) * BOAT.length + 0.07, y: deckHeightAt(to, 0.55) + 0.012, reach: 0.55 },
        vangFoot: [0, mast.foot + 0.12, mast.z + mast.radius + 0.015],
        fairlead: side => lead(from - 0.04, side),
        winch: side => winchAt(from + 0.05, side),
        aheadOfMast: side => [side * 0.05, mast.foot + 0.05, mast.z - 0.25]
    };
})();

/**
 * A point on the boom, let out to an angle: so far out along it from the gooseneck, and below it.
 *
 * @param {number} angle - How far the boom is let out, in radians from straight aft, to starboard
 * positive.
 * @param {number} along - How far out along it.
 * @param {number} [below] - How far below its middle.
 * @returns {number[]} The point, in the boat's frame.
 */
export const boomPoint = (angle, along, below = 0) => [
    GOOSENECK[0] + Math.sin(angle) * along,
    GOOSENECK[1] - below,
    GOOSENECK[2] + Math.cos(angle) * along
];

/**
 * Where the mainsail's clew is with the boom let out to an angle: at the boom's end, as it is cut
 * (see SAIL_FRAMES), turned about the gooseneck with the boom.
 *
 * @param {number} angle - The boom's angle, in radians (see boomPoint).
 * @returns {number[]} The point, in the boat's frame.
 */
export const mainClewAt = (angle) => {
    const { frame, span } = SAILS.main;
    const p = sailPoint(frame, span, 0);
    const turn = angle - RIG.boom.angle * Math.PI / 180;
    const x = p[0] - GOOSENECK[0];
    const z = p[2] - GOOSENECK[2];
    return [GOOSENECK[0] + x * Math.cos(turn) + z * Math.sin(turn), p[1], GOOSENECK[2] - x * Math.sin(turn) + z * Math.cos(turn)];
};

/**
 * Where the jib's clew is, turned about the forestay to an angle from the centerline, and drawn in
 * toward the forestay by a share of its span, as it is while it crosses the foredeck in front of
 * the mast in a tack.
 *
 * @param {number} angle - How far the jib is let out, in radians, to starboard positive.
 * @param {number} [reach] - The share of its span the clew stands out from the luff.
 * @returns {number[]} The point, in the boat's frame.
 */
export const jibClewAt = (angle, reach = 1) => {
    const { frame, span, clew, height } = SAILS.jib;
    const up = frame.up;
    const across = add(scale([0, -up[2], up[1]], Math.cos(angle)), [Math.sin(angle), 0, 0]);
    return add(frame.tack, add(scale(across, span * reach), scale(up, clew * height)));
};

/**
 * Adds the boat's running rigging, as it is trimmed: the mainsheet's two parts, from the block
 * under the boom's end down to the traveler's car, which runs out under it to leeward; the vang's
 * two parts, from the boom down to the mast's foot; and the jib's sheets from its clew, the working
 * sheet to leeward through its fairlead to its winch, and the lazy sheet slack round the front of
 * the mast to the other side's. Rebuilt as the boom swings and the jib's clew moves (see
 * NoonBoat), always with the same number of vertices.
 *
 * @param {Geo} geo - The geometry to add it to.
 * @param {number} boom - The boom's angle, in radians (see boomPoint).
 * @param {number[]} clew - Where the jib's clew is, in the boat's frame.
 */
export const buildRunningRigging = (geo, boom, clew) => {
    const { boom: { length, radius } } = RIG;
    const { traveler } = RUNNING;
    const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const top = boomPoint(boom, length - 0.3, radius + 0.06);
    const car = math.clamp(Math.sin(boom) * 2, -1, 1) * traveler.reach;
    const foot = [car, traveler.y + 0.073, traveler.z];
    geo.box([car, traveler.y + 0.02, traveler.z], AXES, [0.035, 0.012, 0.03], RIGGING.fitting);
    geo.box(foot, AXES, [0.028, 0.035, 0.022], RIGGING.fitting);
    const sheetAcross = normalize(cross(sub(foot, top), [0, 1, 0]));
    for (const side of [-1, 1]) {
        const off = scale(sheetAcross, side * 0.013);
        rigLine(geo, add(top, off), add(foot, off), 0.0045, RIGGING.sheet);
    }
    const vangTop = boomPoint(boom, 0.7, radius);
    const vangAcross = [Math.cos(boom) * 0.01, 0, -Math.sin(boom) * 0.01];
    for (const side of [-1, 1]) {
        rigLine(geo, add(vangTop, scale(vangAcross, side)), add(RUNNING.vangFoot, scale(vangAcross, side)), 0.004, RIGGING.rope);
    }
    const side = clew[0] < 0 ? -1 : 1;
    rigPath(geo, [clew, RUNNING.fairlead(side), RUNNING.winch(side)], 0.0045, RIGGING.sheet, 0.02);
    rigPath(geo, [clew, RUNNING.aheadOfMast(side), RUNNING.fairlead(-side), RUNNING.winch(-side)], 0.0045, RIGGING.sheet, 0.06);
};

/**
 * Adds a rail of rectangular section along a path: its sides upright, mitered at every corner so
 * that neighboring lengths meet exactly, with its texture running along it; right round a closed
 * loop, or along an open path, its ends squared off. Up crossed with the way the path runs
 * points to the side `inboard` moves it toward.
 *
 * @param {Geo} geo - The geometry to add it to.
 * @param {number[][]} path - The points along its middle.
 * @param {boolean} closed - Whether the path closes on itself.
 * @param {number} inboard - How far to move it off the path, sideways.
 * @param {number} halfWidth - Half its width.
 * @param {number} halfHeight - Half its height.
 * @param {number[]} color - Its color.
 */
const rail = (geo, path, closed, inboard, halfWidth, halfHeight, color) => {
    const n = path.length;
    const up = [0, 1, 0];
    const segments = closed ? n : n - 1;
    const lengths = [];
    const sides = [];
    for (let i = 0; i < segments; i++) {
        const a = path[i];
        const b = path[(i + 1) % n];
        lengths.push(distance(a, b));
        sides.push(normalize(cross(up, sub(b, a))));
    }
    const corners = path.map((p, i) => {
        const before = sides[closed ? (i + n - 1) % n : Math.max(i - 1, 0)];
        const after = sides[closed ? i : Math.min(i, segments - 1)];
        const miter = normalize(add(before, after));
        const stretch = 1 / Math.max(dot(miter, after), 0.3);
        const edge = (offset, height) => add(add(p, scale(miter, offset * stretch)), scale(up, height));
        return {
            sharp: dot(before, after) < 0.9,
            miter,
            innerTop: edge(inboard + halfWidth, halfHeight),
            outerTop: edge(inboard - halfWidth, halfHeight),
            innerBottom: edge(inboard + halfWidth, -halfHeight),
            outerBottom: edge(inboard - halfWidth, -halfHeight)
        };
    });
    let u = 0;
    for (let i = 0; i < segments; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % n];
        const u1 = u + lengths[i];
        // the sides' normals: smooth round the gentle bends, square at the sharp ones
        const inA = a.sharp ? sides[i] : a.miter;
        const inB = b.sharp ? sides[i] : b.miter;
        const top = normalize(cross(sub(b.outerTop, a.outerTop), sub(a.innerTop, a.outerTop)));
        const face = (corner, normal, v) => corner.map((c, k) => geo.vertex(c, normal[k], k === 0 || k === 3 ? u : u1, v[k], color));
        const quad = ([p, q, r, w]) => geo.quad(p, q, r, w);
        const across = halfWidth * 2;
        const deep = halfHeight * 2;
        quad(face([a.outerTop, b.outerTop, b.innerTop, a.innerTop], [top, top, top, top], [0, 0, across, across]));
        const bottom = scale(top, -1);
        quad(face([a.innerBottom, b.innerBottom, b.outerBottom, a.outerBottom], [bottom, bottom, bottom, bottom], [0.3, 0.3, 0.3 + across, 0.3 + across]));
        quad(face([a.innerTop, b.innerTop, b.innerBottom, a.innerBottom], [inA, inB, inB, inA], [0.5, 0.5, 0.5 + deep, 0.5 + deep]));
        const outA = scale(inA, -1);
        const outB = scale(inB, -1);
        quad(face([a.outerBottom, b.outerBottom, b.outerTop, a.outerTop], [outA, outB, outB, outA], [0.7, 0.7, 0.7 + deep, 0.7 + deep]));
        u = u1;
    }
    if (!closed) {
        // its ends, squared off
        const end = (c, out) => {
            const ring = [c.outerBottom, c.innerBottom, c.innerTop, c.outerTop];
            const ids = ring.map((p, k) => geo.vertex(p, out, k === 1 || k === 2 ? halfWidth * 2 : 0, k >= 2 ? halfHeight * 2 : 0, color));
            if (dot(cross(sub(ring[1], ring[0]), sub(ring[2], ring[0])), out) >= 0) geo.quad(ids[0], ids[1], ids[2], ids[3]);
            else geo.quad(ids[0], ids[3], ids[2], ids[1]);
        };
        end(corners[0], normalize(sub(path[0], path[1])));
        end(corners[n - 1], normalize(sub(path[n - 1], path[n - 2])));
    }
};

/**
 * The boat (see BOAT): a fiberglass keelboat, white, with a navy stripe under its sheer and red
 * bottom paint, its deck white with panels of gray non-skid (see paintDeck), round a long open
 * cockpit with teak on its benches and its coaming, a fin keel and a rudder hung on its transom,
 * and rigged to sail (see RIG). Its frame: x to starboard, y up from the waterline, z aft.
 *
 * @returns {{ skin: Geo, deck: Geo, paint: Geo, wood: Geo, spars: Geo, wire: Geo, rope: Geo }}
 * The hull's outer skin with its keel and its rudder's blade (painted in its shader, see
 * hullChunks); the deck and the cockpit molded in it; the paint and metal of its fittings, its
 * rub rail and its fenders; the woodwork; and the rig's spars, wire and rope.
 */
export const buildBoat = () => {
    const skin = new Geo();
    const deck = new Geo();
    const paint = new Geo();
    const wood = new Geo();
    const L = BOAT.length;
    const half = L * 0.5;
    const { from, to, bench, sole, seat, coaming } = BOAT.cockpit;
    const zAt = t => (t - 0.5) * L;
    const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const varnish = [0.52, 0.32, 0.16, 1];
    const metal = [0.75, 0.75, 0.76, 1];

    // The stations, closer together toward the bow, where the hull turns fastest, with one at
    // each end of the cockpit
    const STATIONS = 48;
    const stations = [];
    for (let s = 0; s <= STATIONS; s++) stations.push((s / STATIONS) ** 1.25);
    for (const t of [from, to]) {
        let nearest = 1;
        for (let s = 1; s < STATIONS; s++) {
            if (Math.abs(stations[s] - t) < Math.abs(stations[nearest] - t)) nearest = s;
        }
        stations[nearest] = t;
    }

    // The hull's skin: its sections, from the port sheer down to the keel line and up to the
    // starboard sheer, joined station to station (its paint, its stripes and its stains are all
    // its shader's)
    const skinFirst = skin.count;
    const skinIndex = skin.indices.length;
    const rows = stations.map((t) => {
        const pts = hullSection(t);
        const row = [];
        for (let k = pts.length - 1; k >= 1; k--) row.push(skin.vertex([-pts[k][0], pts[k][1], zAt(t)], [0, 1, 0], -pts[k][0], t * 4));
        for (let k = 0; k < pts.length; k++) row.push(skin.vertex([pts[k][0], pts[k][1], zAt(t)], [0, 1, 0], pts[k][0], t * 4));
        return row;
    });
    for (let s = 0; s < rows.length - 1; s++) {
        for (let k = 0; k < rows[s].length - 1; k++) {
            skin.quad(rows[s][k], rows[s][k + 1], rows[s + 1][k + 1], rows[s + 1][k]);
        }
    }
    skin.smoothNormals(skinFirst, skinIndex);

    // The transom: a flat panel across the stern, in bands across the boat
    const sternSection = hullSection(1);
    for (let k = 0; k < sternSection.length - 1; k++) {
        const [x0, y0] = sternSection[k];
        const [x1, y1] = sternSection[k + 1];
        const v = (x, y) => skin.vertex([x, y, half], [0, 0, 1], x, y);
        skin.quad(v(-x0, y0), v(x0, y0), v(x1, y1), v(-x1, y1));
    }

    // The fin keel: a streamlined section from inside the hull down to its tip, which is flat
    const { root, tip, depth } = BOAT.keel;
    const keelRings = [];
    for (let k = 0; k <= 12; k++) {
        const f = k / 12;
        const front = root[0] + (tip[0] - root[0]) * f;
        const back = root[1] + (tip[1] - root[1]) * f;
        keelRings.push(foilRing(-0.2 + (0.2 - depth) * f, front, back, (back - front) * 0.06, 20));
    }
    skin.loft(keelRings, () => WHITE);
    skin.cap(keelRings[keelRings.length - 1], [0, -1, 0], WHITE);

    // The rudder, hung on the transom by its pintles: its blade, a streamlined section deeper
    // than the hull, narrower where it rises past the transom to its head, which the tiller's
    // stainless fitting grips; the tiller reaches forward from it over the aft deck into the
    // cockpit, its extension folded back along it
    const bladeRings = [];
    for (let k = 0; k <= 16; k++) {
        const f = k / 16;
        const y = 0.8 - 1.75 * f;
        const below = Math.max((0.36 - y) / 1.31, 0);
        const head = math.smoothstep(0.15, 0.5, y);
        const front = half + 0.045 + 0.04 * below;
        const back = half + 0.41 - 0.09 * below * below - 0.12 * head;
        bladeRings.push(foilRing(y, front, back, (back - front) * 0.06, 16));
    }
    skin.loft(bladeRings, () => WHITE);
    skin.cap(bladeRings[0], [0, 1, 0], WHITE);
    skin.cap(bladeRings[bladeRings.length - 1], [0, -1, 0], WHITE);
    for (const side of [-1, 1]) {
        paint.box([side * 0.024, 0.765, half + 0.17], AXES, [0.004, 0.045, 0.085], metal);
    }
    for (const y of [0.1, 0.45]) {
        paint.box([0, y, half + 0.025], AXES, [0.04, 0.014, 0.03], metal);
    }
    const tillerAft = [0, 0.74, half + 0.17];
    const tillerFore = [0, 0.88, half - 1.2];
    const tillerAxis = normalize(sub(tillerFore, tillerAft));
    wood.box(lerp(tillerAft, tillerFore, 0.5), [[1, 0, 0], cross(tillerAxis, [1, 0, 0]), tillerAxis], [0.022, 0.018, distance(tillerAft, tillerFore) * 0.5], varnish);
    const hinge = add(tillerFore, [0.03, 0.012, 0.02]);
    const grip = add(lerp(tillerFore, tillerAft, 0.72), [0.03, 0.01, 0]);
    paint.cylinder(hinge, grip, 0.01, 0.01, 8, 4, p => (distance(p, grip) < 0.24 ? RIGGING.grip : metal), true);

    // The deck: crowned, over the foredeck, the side decks and the aft deck, open over the
    // cockpit. Its columns at each station run from the port sheer in to the cockpit's side,
    // across to the other side and out to the starboard sheer, so the side decks share their
    // edges with the foredeck and the aft deck. Its texture is laid on it from above (see
    // paintDeck); the walls of the cockpit take its plain white, from a corner of it.
    const OUTER = 4;
    const INNER = 10;
    const deckUv = p => [p[0] / DECK_SPAN + 0.5, p[2] / L + 0.5];
    const wall = (p, n) => deck.vertex(p, n, 0.002, 0.002);
    const flat = p => deck.vertex(p, [0, 1, 0], ...deckUv(p));
    const deckFirst = deck.count;
    const deckIndex = deck.indices.length;
    const deckRows = stations.map((t) => {
        const b = halfBeamAt(t);
        const c = cockpitHalfWidth(t);
        const xs = [];
        for (let k = 0; k <= OUTER; k++) xs.push(-b + (b - c) * k / OUTER);
        for (let k = 1; k < INNER; k++) xs.push(-c + 2 * c * k / INNER);
        for (let k = 0; k <= OUTER; k++) xs.push(c + (b - c) * k / OUTER);
        return xs.map(x => flat([x, deckHeightAt(t, x), zAt(t)]));
    });
    for (let s = 0; s < stations.length - 1; s++) {
        const open = stations[s] >= from - 1e-6 && stations[s + 1] <= to + 1e-6;
        for (let k = 0; k < deckRows[s].length - 1; k++) {
            if (open && k >= OUTER && k < OUTER + INNER) continue;
            deck.quad(deckRows[s][k], deckRows[s + 1][k], deckRows[s + 1][k + 1], deckRows[s][k + 1]);
        }
    }
    deck.smoothNormals(deckFirst, deckIndex);

    // The cockpit, molded with the deck: its coaming, standing up round its sides and its front
    // and sloping down to the deck at its aft end; the benches along each side; the sole between
    // them; and the walls at its front and its back
    const inCockpit = stations.filter(t => t >= from - 1e-6 && t <= to + 1e-6);
    const w = 0.015;
    const rise = t => coaming * math.smoothstep(0, 0.35 / L, to - t);
    const topAt = t => deckHeightAt(t, cockpitHalfWidth(t)) + rise(t);
    const benchIn = t => cockpitHalfWidth(t) - w - seat;
    // a surface between two rows of points, its quads facing along n (roughly)
    const strip = (a, b, n, make) => {
        const ra = a.map(p => make(p, n));
        const rb = b.map(p => make(p, n));
        for (let k = 0; k < a.length - 1; k++) {
            const p = a[k];
            const face = cross(sub(a[k + 1], p), sub(b[k], p));
            if (dot(face, n) >= 0) deck.quad(ra[k], ra[k + 1], rb[k + 1], rb[k]);
            else deck.quad(ra[k], rb[k], rb[k + 1], ra[k + 1]);
        }
    };
    for (const side of [-1, 1]) {
        const x = (t, out) => side * (cockpitHalfWidth(t) + out);
        // the coaming's outside, on the side deck, and its inside, down to the bench
        strip(inCockpit.map(t => [x(t, w), deckHeightAt(t, cockpitHalfWidth(t) + w), zAt(t)]),
            inCockpit.map(t => [x(t, w), topAt(t), zAt(t)]), [side, 0, 0], wall);
        strip(inCockpit.map(t => [x(t, -w), topAt(t), zAt(t)]),
            inCockpit.map(t => [x(t, -w), bench, zAt(t)]), [-side, 0, 0], wall);
        // the bench's top and its front, and the sole's half on this side
        strip(inCockpit.map(t => [x(t, -w), bench, zAt(t)]),
            inCockpit.map(t => [side * benchIn(t), bench, zAt(t)]), [0, 1, 0], flat);
        strip(inCockpit.map(t => [side * benchIn(t), bench, zAt(t)]),
            inCockpit.map(t => [side * benchIn(t), sole, zAt(t)]), [-side, 0, 0], wall);
        strip(inCockpit.map(t => [side * benchIn(t), sole, zAt(t)]),
            inCockpit.map(t => [0, sole, zAt(t)]), [0, 1, 0], flat);
    }
    // the walls across its ends, in columns: up from the benches and the sole to the coaming's
    // top at the front, and to the aft deck at the back
    const across = (t, z, toward, top) => {
        const c = cockpitHalfWidth(t) + w;
        const b = benchIn(t);
        const xs = [-c, -b, ...Array.from({ length: 7 }, (_, k) => -b + 2 * b * (k + 1) / 8), b, c];
        for (let k = 0; k < xs.length - 1; k++) {
            const low = Math.abs(xs[k] + xs[k + 1]) * 0.5 < b ? sole : bench;
            strip([[xs[k], low, z], [xs[k + 1], low, z]], [[xs[k], top(xs[k]), z], [xs[k + 1], top(xs[k + 1]), z]], [0, 0, toward], wall);
        }
    };
    across(from, zAt(from) + 2 * w, 1, x => deckHeightAt(from, x) + coaming);
    across(to, zAt(to), -1, x => deckHeightAt(to, x));
    // the front of the coaming, outside, facing forward over the foredeck
    const frontXs = Array.from({ length: 11 }, (_, k) => (k / 10 * 2 - 1) * (cockpitHalfWidth(from) + w));
    strip(frontXs.map(x => [x, deckHeightAt(from, x), zAt(from)]), frontXs.map(x => [x, deckHeightAt(from, x) + coaming, zAt(from)]), [0, 0, -1], wall);

    // The teak: the cap along the coaming's top, and slats along each bench
    const frontZ = zAt(from) + w;
    const corner = side => [side * cockpitHalfWidth(from), deckHeightAt(from, cockpitHalfWidth(from)) + coaming + 0.011, frontZ];
    const capPath = [
        ...[...inCockpit].reverse().slice(0, -1).map(t => [-cockpitHalfWidth(t), topAt(t) + 0.011, zAt(t)]),
        corner(-1),
        ...frontXs.slice(1, -1).map(x => [x * cockpitHalfWidth(from) / (cockpitHalfWidth(from) + w), deckHeightAt(from, x) + coaming + 0.011, frontZ]),
        corner(1),
        ...inCockpit.slice(1).map(t => [cockpitHalfWidth(t), topAt(t) + 0.011, zAt(t)])
    ];
    rail(wood, capPath, false, 0, 0.034, 0.011, varnish);
    for (const side of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
            const out = w + 0.045 + k * 0.083;
            const slat = inCockpit.slice(0, -1).map(t => [side * (cockpitHalfWidth(t) - out), bench + 0.01, zAt(t)]);
            slat.push([side * (cockpitHalfWidth(to) - out), bench + 0.01, zAt(to) - 0.02]);
            slat[0] = [slat[0][0], slat[0][1], zAt(from) + 2 * w + 0.02];
            rail(wood, slat, false, 0, 0.036, 0.01, [0.6, 0.42, 0.25, 1]);
        }
    }

    // The toe rails, teak, along each side deck's edge from near the bow to the transom; and the
    // rub rail, round the hull just under the sheer, dark
    for (const side of [-1, 1]) {
        const path = stations.filter(t => t > 0.035).map((t) => {
            const x = halfBeamAt(t) - 0.022;
            return [side * x, deckHeightAt(t, x) + 0.016, zAt(t)];
        });
        rail(wood, path, false, 0, 0.012, 0.016, varnish);
    }
    const rubAt = (t, side) => {
        const y = sheerAt(t) - 0.024;
        return [side * hullHalfWidth(t, y), y, zAt(t)];
    };
    const rub = [];
    for (const t of stations.slice(1)) rub.push(rubAt(t, -1));
    for (const t of stations.slice(1).reverse()) rub.push(rubAt(t, 1));
    rail(paint, rub, true, -0.012, 0.012, 0.022, [0.12, 0.14, 0.18, 1]);

    // Fittings: the stem's plate; a hatch on the foredeck, its smoked top in a white frame; the
    // mooring cleats at the bow, by the shrouds and at the stern quarters; the jib's fairlead
    // tracks on the side decks; the winches either side of the cockpit; and the mainsheet's
    // traveler across its aft end
    paint.box(add(RIG.stem, [0, -0.01, -0.03]), AXES, [0.025, 0.012, 0.08], metal);
    const hatchT = 0.21;
    const hatch = [0, deckHeightAt(hatchT, 0), zAt(hatchT)];
    paint.box(add(hatch, [0, 0.015, 0]), AXES, [0.27, 0.035, 0.27], [0.86, 0.86, 0.84, 1]);
    paint.box(add(hatch, [0, 0.053, 0]), AXES, [0.24, 0.006, 0.24], [0.1, 0.1, 0.105, 1]);
    cleat(paint, [0, deckHeightAt(0.07, 0), zAt(0.07)], [0, 0, 1], metal);
    for (const side of [-1, 1]) {
        for (const t of [from - 0.02, 0.975]) {
            const x = side * (halfBeamAt(t) - 0.12);
            cleat(paint, [x, deckHeightAt(t, Math.abs(x)), zAt(t)], [0, 0, 1], metal);
        }
        const trackFrom = [side * (halfBeamAt(from - 0.08) - 0.13), 0, zAt(from - 0.08)];
        const trackTo = [side * (halfBeamAt(from) - 0.13), 0, zAt(from)];
        trackFrom[1] = deckHeightAt(from - 0.08, Math.abs(trackFrom[0])) + 0.008;
        trackTo[1] = deckHeightAt(from, Math.abs(trackTo[0])) + 0.008;
        const trackAxis = normalize(sub(trackTo, trackFrom));
        paint.box(lerp(trackFrom, trackTo, 0.5), [normalize(cross([0, 1, 0], trackAxis)), [0, 1, 0], trackAxis], [0.014, 0.008, distance(trackFrom, trackTo) * 0.5], metal);
        const wt = from + 0.05;
        const wx = side * (cockpitHalfWidth(wt) + 0.15);
        winch(paint, [wx, deckHeightAt(wt, Math.abs(wx)), zAt(wt)]);
    }
    const travelerZ = zAt(to) + 0.07;
    const travelerY = deckHeightAt(to, 0.55) + 0.012;
    paint.box([0, travelerY, travelerZ], AXES, [0.62, 0.012, 0.02], metal);
    for (const side of [-1, 1]) paint.box([side * 0.63, travelerY + 0.005, travelerZ], AXES, [0.02, 0.02, 0.025], RIGGING.fitting);

    // The fenders, hung over the port side against the jetty, each from the toe rail (taken
    // aboard when the boat sails)
    const fenders = new Geo();
    for (const t of [0.25, 0.52]) {
        const b = halfBeamAt(t);
        const top = [-(b + 0.085), 0.52, zAt(t)];
        const bottom = [-(hullHalfWidth(t, 0.18) + 0.085), 0.12, zAt(t)];
        fenders.cylinder(bottom, top, 0.085, 0.085, 14, 3, () => [0.05, 0.09, 0.22, 1], true);
        fenders.sphere(bottom, [0.083, 0.03, 0.083], 12, 6, [0.05, 0.09, 0.22, 1]);
        rigLine(fenders, add(top, [0, 0.02, 0]), [-(b - 0.03), deckHeightAt(t, b - 0.03) + 0.03, zAt(t)], 0.005, RIGGING.rope);
    }

    const { spars, boom, wire, rope } = buildRig();
    return { skin, deck, paint, wood, spars, boom, fenders, wire, rope };
};

/** How wide a span of the boat, across it, its deck's texture covers. */
const DECK_SPAN = 2.6;

/**
 * The deck's texture, laid on it from above (see buildBoat), x across it and its length down:
 * white gelcoat, with panels of gray non-skid on the foredeck, each side deck and the aft deck
 * and on the cockpit's sole, inside smooth borders; and smooth round the mast's step, the hatch
 * and the fittings.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintDeck = () => {
    const W = 512;
    const H = 1024;
    const { canvas, ctx } = makeCanvas(W, H);
    const L = BOAT.length;
    const { from, to, inset } = BOAT.cockpit;
    // drawn in meters, x across and z along
    ctx.setTransform(W / DECK_SPAN, 0, 0, H / L, W * 0.5, H * 0.5);
    const zAt = t => (t - 0.5) * L;
    ctx.fillStyle = 'rgb(226, 227, 222)';
    ctx.fillRect(-DECK_SPAN, -L, DECK_SPAN * 2, L * 2);

    // a panel: an outline traced by its side's half width from t0 to t1, inset by a border
    const BORDER = 0.07;
    const panel = (t0, t1, outer, inner) => {
        const pts = [];
        const n = 40;
        const t = k => t0 + (t1 - t0) * k / n;
        for (let k = 0; k <= n; k++) pts.push([outer(t(k)), zAt(t(k))]);
        for (let k = n; k >= 0; k--) pts.push([inner(t(k)), zAt(t(k))]);
        ctx.beginPath();
        pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
        ctx.closePath();
        ctx.fill();
    };
    const gray = 'rgb(196, 199, 197)';
    ctx.fillStyle = gray;
    // the foredeck, between the borders, aft from where it is wide enough to the coaming
    const tip = 0.06;
    const edge = t => Math.max(halfBeamAt(t) - BORDER, 0);
    panel(tip, from - BORDER / L, edge, t => -edge(t));
    // the side decks, from the coaming out
    for (const side of [-1, 1]) {
        panel(from - BORDER / L, to, t => side * edge(t), t => side * (halfBeamAt(t) - inset + 0.015 + 0.05));
    }
    // the aft deck
    panel(to + 0.04 / L + BORDER / L, 1 - BORDER / L, edge, t => -edge(t));
    // the sole
    const soleIn = t => halfBeamAt(t) - inset - 0.015 - BOAT.cockpit.seat - 0.05;
    panel(from + 0.09 / L, to - 0.05 / L, soleIn, t => -soleIn(t));

    // the smooth places round the mast's step, the hatch and the cleats
    ctx.fillStyle = 'rgb(226, 227, 222)';
    const clear = (x, z, r) => {
        ctx.beginPath();
        ctx.arc(x, z, r, 0, Math.PI * 2);
        ctx.fill();
    };
    clear(0, RIG.mast.z, 0.16);
    ctx.fillRect(-0.33, zAt(0.21) - 0.33, 0.66, 0.66);
    clear(0, zAt(0.07), 0.12);

    // the non-skid's texture: a fine grid of raised diamonds, lighter on their tops
    const tone = ctx.getImageData(0, 0, W, H);
    const d = tone.data;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            if (d[i] > 215) continue;
            const s = ((x + y) % 3 === 0 ? -9 : 0) + ((x - y + 300) % 3 === 0 ? 5 : 0);
            d[i] += s;
            d[i + 1] += s;
            d[i + 2] += s;
        }
    }
    ctx.putImageData(tone, 0, 0);
    return canvas;
};

// ---------------------------------------------------------------------------------------------
// The sails
// ---------------------------------------------------------------------------------------------

/**
 * Where the mainsail is printed with the PlayCanvas mark and name, on the sail laid flat, and in
 * what ink: each a rectangle, its corner nearest the tack and its size, in meters (see
 * buildSail), and its ink's color (sRGB). The mark fills the cloth between the lowest two
 * battens, clear of their pockets; the name runs along below it, clear of the patches at the tack
 * and the clew. Both are printed in white on the orange cloth, the mark as the brand's square
 * with its two chevrons left as the bare cloth.
 */
export const SAIL_PRINT = {
    mark: { x: 0.18, y: 1.62, width: 1.4, height: 1.4, ink: [244, 242, 236] },
    word: { x: 0.16, y: 0.86, width: 2.24, height: 0.56, ink: [244, 242, 236] }
};

/**
 * A print's rectangle (see SAIL_PRINT) in a sail's texture coordinates (see buildSail): its
 * corner nearest the head and the luff, and its size.
 *
 * @param {{ x: number, y: number, width: number, height: number }} rect - The print's rectangle,
 * in meters on the sail laid flat.
 * @param {{ span: number, height: number }} [sail] - The sail, by default the mainsail.
 * @returns {number[]} The u and v of its corner, and its width and height in u and v.
 */
export const sailPrintUv = ({ x, y, width, height }, sail = SAILS.main) => [x / sail.span, 1 - (y + height) / sail.height, width / sail.span, height / sail.height];

/**
 * A sail's cloth, for the boat to simulate (see SAILS): points in rows across it, from its foot
 * to its head, each row a share of the way up its luff with its points spread evenly across the
 * sail's width there, about 15 cm apart, joined row to row into triangles. Each point has two
 * places: on the sail laid flat, in meters from its tack, x out from the luff and y up it, which
 * its texture coordinates follow (u across, v down the luff from the head); and in the shape the
 * sail is cut to set in, deepest a little forward of halfway across it and a little flatter
 * toward its head, as a depth to leeward. The cloth keeps the lengths that shape has between
 * neighboring points, stiffly, and across each fold between two triangles, softly; and along each
 * batten, near the leech, between points two apart, stiffly.
 *
 * @param {object} sail - The sail, as it is cut (see SAILS).
 * @returns {{ count: number, flat: Float32Array, shape: Float32Array, uvs: Float32Array, triangles: Uint16Array, links: Uint16Array, rest: Float32Array, kinds: Uint8Array, luff: number[], clew: number, battens: number[][], width: (v: number) => number, height: number, foot: boolean, frame: object }}
 * The cloth: its points' places, flat and as cut (x, y and depth); its triangles; the pairs of
 * points it keeps the lengths between, those lengths, and each pair's kind (0 along the cloth, 1
 * across a fold, 2 along a batten); the points along its luff, foot to head, and at its clew; its
 * battens' points; its width a share of the way up; its height; whether it has a foot of its own
 * along a boom; and its frame in the boat (see SAIL_FRAMES).
 */
export const buildSail = (sail) => {
    const { height, rows: ROWS, width, camber, span } = sail;

    const flat = [];
    const shape = [];
    const rows = [];
    for (let j = 0; j <= ROWS; j++) {
        const v = j / ROWS;
        const w = width(v);
        const n = w < 1e-6 ? 0 : Math.max(1, Math.round(w / SAIL_SPACING));
        const deepest = camber * (1 - 0.35 * v * v) * w;
        rows.push({ first: flat.length / 2, n });
        for (let i = 0; i <= n; i++) {
            const t = n ? i / n : 0;
            flat.push(w * t, v * height);
            shape.push(w * t, v * height, 4 * t * (1 - t) * (1 + 0.5 * (0.5 - t)) * deepest);
        }
    }
    const count = flat.length / 2;

    // Triangles row to row, each row's points taken in step by their share of its width
    const triangles = [];
    for (let j = 0; j < ROWS; j++) {
        const a = rows[j];
        const b = rows[j + 1];
        let i = 0;
        let k = 0;
        while (i < a.n || k < b.n) {
            if (k === b.n || (i < a.n && (i + 1) / a.n <= (k + 1) / b.n)) {
                triangles.push(a.first + i, a.first + i + 1, b.first + k);
                i++;
            } else {
                triangles.push(a.first + i, b.first + k + 1, b.first + k);
                k++;
            }
        }
    }

    // The lengths kept: each edge once, then across each fold, between the two corners opposite
    // the edge the triangles share, then along the battens
    const edges = [];
    const folds = [];
    const opposite = new Map();
    for (let t = 0; t < triangles.length; t += 3) {
        for (let e = 0; e < 3; e++) {
            const p = triangles[t + e];
            const q = triangles[t + (e + 1) % 3];
            const r = triangles[t + (e + 2) % 3];
            const key = Math.min(p, q) * 65536 + Math.max(p, q);
            const other = opposite.get(key);
            if (other === undefined) {
                opposite.set(key, r);
                edges.push(p, q);
            } else {
                folds.push(other, r);
            }
        }
    }
    const battenLinks = [];
    const battens = sail.battens.map(([up, length]) => {
        const row = rows[Math.round(up * ROWS)];
        const w = width(up);
        const points = [];
        for (let i = 0; i <= row.n; i++) {
            if (flat[(row.first + i) * 2] >= w - length - 0.001) points.push(row.first + i);
        }
        for (let k = 0; k + 2 < points.length; k++) battenLinks.push(points[k], points[k + 2]);
        return points;
    });
    const links = new Uint16Array([...edges, ...folds, ...battenLinks]);
    const kinds = new Uint8Array(links.length / 2);
    kinds.fill(1, edges.length / 2, (edges.length + folds.length) / 2);
    kinds.fill(2, (edges.length + folds.length) / 2);
    const rest = new Float32Array(links.length / 2);
    for (let l = 0; l < rest.length; l++) {
        const a = links[l * 2] * 3;
        const b = links[l * 2 + 1] * 3;
        rest[l] = Math.hypot(shape[a] - shape[b], shape[a + 1] - shape[b + 1], shape[a + 2] - shape[b + 2]);
    }

    const uvs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
        uvs[i * 2] = flat[i * 2] / span;
        uvs[i * 2 + 1] = 1 - flat[i * 2 + 1] / height;
    }
    const clewRow = rows[Math.round(sail.clew * ROWS)];

    return {
        count,
        flat: new Float32Array(flat),
        shape: new Float32Array(shape),
        uvs,
        triangles: new Uint16Array(triangles),
        links,
        rest,
        kinds,
        luff: rows.map(row => row.first),
        clew: clewRow.first + clewRow.n,
        battens,
        width,
        height,
        foot: sail.foot,
        frame: sail.frame
    };
};

/**
 * A sail's cloth laid flat (see buildSail), its u across from the luff and its v down the luff
 * from the head: sailcloth of its color in panels a shade apart, their seams square to the leech, each a
 * band of overlap stitched in two rows of zigzags; tapes along its edges; patches, layer over
 * layer, at its corners, the stainless rings in them, and the mainsail's head board; the
 * mainsail's batten pockets; the sailmaker's label; and telltales, red and green, to read the
 * wind by.
 *
 * @param {object} sail - The sail, as it is cut (see SAILS).
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintSail = (sail) => {
    const [W, H] = sail.texels;
    const { canvas, ctx } = makeCanvas(W, H);
    const { width, height, span, battens } = sail;
    const main = sail.foot;
    const clew = [width(sail.clew), sail.clew * height];
    const head = [width(1), height];
    const rng = random(sail.seed);
    const [r, g, b] = sail.cloth;
    const tone = (shade, alpha = 1) => `rgba(${r + shade}, ${g + shade}, ${b + shade}, ${alpha})`;
    // drawn in meters on the sail, y up the luff from the tack
    ctx.setTransform(W / span, 0, 0, -H / height, 0, H);
    ctx.lineJoin = 'round';
    ctx.fillStyle = tone(0);
    ctx.fillRect(-1, -1, span + 2, height + 2);

    // The panels, square to the leech and 0.9 m wide up it from the clew, each a shade apart,
    // then their seams: a band of overlap with a row of zigzag stitches each side
    const leech = normalize([head[0] - clew[0], head[1] - clew[1], 0]);
    const panels = Math.ceil(Math.hypot(head[0] - clew[0], head[1] - clew[1]) / 0.9) + 1;
    const zigzag = (b, from, to) => {
        ctx.beginPath();
        for (let a = from, k = 0; a <= to; a += 0.009, k++) {
            ctx.lineTo(a, b + (k % 2 ? 0.0022 : -0.0022));
        }
        ctx.stroke();
    };
    ctx.save();
    ctx.transform(leech[1], -leech[0], leech[0], leech[1], clew[0], clew[1]);
    for (let k = -3; k < panels; k++) {
        ctx.fillStyle = tone(Math.round((rng() - 0.5) * 6));
        ctx.fillRect(-4, k * 0.9, 8, 0.9);
    }
    ctx.lineWidth = 0.0018;
    for (let k = -2; k < panels; k++) {
        ctx.fillStyle = tone(-8);
        ctx.fillRect(-4, k * 0.9 - 0.011, 8, 0.022);
        ctx.strokeStyle = tone(-55, 0.55);
        zigzag(k * 0.9 - 0.007, -4, 4);
        zigzag(k * 0.9 + 0.007, -4, 4);
    }
    ctx.restore();

    // Faint mottling, as cloth has
    for (let k = 0; k < 60; k++) {
        ctx.fillStyle = tone(rng() < 0.5 ? -10 : 8, 0.05);
        ctx.beginPath();
        ctx.ellipse(rng() * span, rng() * height, 0.1 + rng() * 0.4, 0.1 + rng() * 0.5, rng() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
    }

    // The patches at the corners, in layers each a little darker, with seams fanning out from the
    // corner
    const patch = (x, y, radii) => {
        for (const r of radii) {
            ctx.fillStyle = tone(-7, 0.85);
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = tone(-60, 0.5);
            ctx.lineWidth = 0.0018;
            ctx.beginPath();
            ctx.arc(x, y, r - 0.008, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.strokeStyle = tone(-30, 0.35);
        for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(a) * radii[0], y + Math.sin(a) * radii[0]);
            ctx.stroke();
        }
    };
    const size = main ? 1 : 0.8;
    patch(0, 0, [0.42, 0.31, 0.2].map(r => r * size));
    patch(clew[0], clew[1], [0.46, 0.34, 0.22].map(r => r * size));
    patch(0, height, [0.42, 0.3, 0.18].map(r => r * size));
    if (main) {
        // the head board, a plate riveted to the head
        const { headboard } = RIG.sail;
        ctx.fillStyle = 'rgb(150, 153, 158)';
        ctx.fillRect(-0.01, height - 0.15, headboard + 0.02, 0.16);
        ctx.fillStyle = 'rgb(95, 97, 100)';
        for (const [x, y] of [[0.03, height - 0.04], [0.09, height - 0.04], [0.03, height - 0.11], [0.09, height - 0.11]]) {
            ctx.beginPath();
            ctx.arc(x, y, 0.007, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // The tapes along the edges: the luff's, and round the rest, the foot's and the leech's,
    // following its curve
    ctx.fillStyle = tone(-12);
    ctx.fillRect(-0.01, -0.01, 0.045, height + 0.02);
    ctx.strokeStyle = tone(-12);
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let k = 0; k <= 120; k++) {
        const v = k / 120;
        ctx.lineTo(width(v), v * height);
    }
    ctx.stroke();
    ctx.strokeStyle = tone(-60, 0.45);
    ctx.lineWidth = 0.0018;
    ctx.beginPath();
    ctx.moveTo(0.032, height);
    ctx.lineTo(0.032, 0.027);
    if (main) ctx.lineTo(span, 0.027);
    ctx.stroke();

    // The batten pockets, in from the leech, each with its elastic end
    for (const [up, length] of battens) {
        const y = up * height;
        const x1 = width(up);
        const x0 = x1 - length;
        ctx.fillStyle = tone(-10);
        ctx.fillRect(x0, y - 0.028, length + 0.03, 0.056);
        ctx.strokeStyle = tone(-60, 0.5);
        ctx.strokeRect(x0 + 0.006, y - 0.022, length, 0.044);
        ctx.fillStyle = 'rgb(60, 62, 66)';
        ctx.fillRect(x0, y - 0.024, 0.035, 0.048);
    }

    // The stainless rings at the tack, the clew and the head, each in from its corner, and the
    // mainsail's cunningham above its tack
    const ring = (x, y, r) => {
        ctx.fillStyle = 'rgb(170, 172, 176)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgb(70, 72, 75)';
        ctx.beginPath();
        ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
        ctx.fill();
    };
    const inward = (corner, a, b, reach) => {
        const d = normalize(add(normalize([a[0] - corner[0], a[1] - corner[1], 0]), normalize([b[0] - corner[0], b[1] - corner[1], 0])));
        return [corner[0] + d[0] * reach, corner[1] + d[1] * reach];
    };
    ring(...inward([0, 0], [0, height], clew, 0.065), 0.02);
    ring(...inward(clew, [0, 0], head, 0.07), 0.022);
    if (main) ring(0.045, 0.28, 0.016);
    else ring(...inward([0, height], [0, 0], clew, 0.07), 0.016);

    // The sailmaker's label, by the tack, and the telltales: a red and a green ribbon a little aft
    // of the luff
    const labelY = 0.12 + 0.5 * clew[1] / clew[0];
    ctx.fillStyle = 'rgb(205, 207, 210)';
    ctx.fillRect(0.5, labelY, 0.16, 0.07);
    ctx.fillStyle = 'rgb(40, 60, 110)';
    ctx.fillRect(0.515, labelY + 0.04, 0.13, 0.012);
    ctx.fillRect(0.515, labelY + 0.015, 0.08, 0.008);
    for (const up of sail.telltales) {
        const x = 0.3 + (1 - up) * 0.1;
        const y = up * height;
        ctx.fillStyle = 'rgb(185, 38, 32)';
        ctx.fillRect(x, y + 0.012, 0.15, 0.011);
        ctx.fillStyle = 'rgb(32, 132, 62)';
        ctx.fillRect(x, y - 0.012, 0.15, 0.011);
    }
    return canvas;
};

/**
 * The PlayCanvas mark, as the mainsail is printed with it (see SAIL_PRINT and sailChunks): how
 * much of each texel the ink covers, in red, on a square 512 across: all of the brand's square but
 * its two chevrons, drawn from the mark's own outlines, which are left as the bare cloth.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintSailMark = () => {
    const { canvas, ctx } = makeCanvas(512, 512);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#000';
    ctx.fill(new Path2D('m 177,128 155,76 -155,76 v -37 l 76,-37 -76,-37 z'));
    ctx.fill(new Path2D('m 177,305 155,-76 v 37 l -76,37 76,37 v 37 z'));
    return canvas;
};

/**
 * The PlayCanvas name, as the mainsail is printed with it (see SAIL_PRINT and sailChunks): how
 * much of each texel the ink of its letters, bold, covers, in red, on a canvas four times as wide
 * as it is tall.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintSailWord = () => {
    const W = 1024;
    const H = 256;
    const { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const font = size => `700 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
    ctx.font = font(100);
    const size = Math.floor(100 * (W - 40) / ctx.measureText('PlayCanvas').width);
    ctx.font = font(size);
    const metrics = ctx.measureText('PlayCanvas');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText('PlayCanvas', W * 0.5, (H + metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) * 0.5);
    return canvas;
};

// ---------------------------------------------------------------------------------------------
// Palms, trees and bushes
// ---------------------------------------------------------------------------------------------

/** How wide the frond textures are, in texels, and the strip down their left edge the stem takes. */
const FROND_TEXELS = 128;
const FROND_STEM_TEXELS = 3;

/**
 * Where across a frond's texture its stem is drawn from: the middle of its strip (see paintFrond),
 * at the texture's left edge, where the leaflets spring from the midrib.
 */
const FROND_STEM_U = FROND_STEM_TEXELS * 0.5 / FROND_TEXELS;

/**
 * A coconut palm's frond, one side of it: leaflets springing from the midrib along the texture's
 * left edge and reaching across it toward its tip, longest at the middle of the frond. Alpha marks
 * the leaflets. A dead frond's are dry, tan to gray brown, narrower, hanging closer to the midrib,
 * and some torn away. Down the left edge runs a strip of the stem's color, pale and yellow at the
 * frond's foot and greener toward its tip, which the stem itself is drawn with (see buildPalm), so
 * it sways and flutters with the leaflets, as one mesh with them.
 *
 * @param {boolean} [dead] - Paint a dead frond.
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintFrond = (dead = false) => {
    const W = FROND_TEXELS;
    const H = 512;
    const { canvas, ctx } = makeCanvas(W, H);
    const stem = () => {
        const gradient = ctx.createLinearGradient(0, 0, 0, H);
        gradient.addColorStop(0, dead ? 'rgb(150, 128, 94)' : 'rgb(172, 164, 92)');
        gradient.addColorStop(1, dead ? 'rgb(126, 110, 84)' : 'rgb(118, 136, 66)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, FROND_STEM_TEXELS, H);
    };
    if (dead) {
        const rng = random(19);
        ctx.clearRect(0, 0, W, H);
        for (let i = 0; i < 96; i++) {
            const v = (i + rng() * 0.5) / 96;
            const reach = Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * v)), 0.6) * (0.8 + rng() * 0.2);
            // hanging close along the midrib; thick enough that the alpha test keeps them once
            // the texture is mipmapped
            const angle = 0.75 + rng() * 0.3;
            const width = 4.2 + rng() * 2.0;
            const shade = rng();
            const gray = rng();
            if (rng() < 0.1) continue;
            const len = reach * W * 1.2;
            const r = 128 + shade * 40 - gray * 10;
            const g = 104 + shade * 32 + gray * 4;
            const b = 70 + shade * 22 + gray * 22;
            ctx.fillStyle = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
            ctx.save();
            ctx.translate(0, v * H);
            ctx.rotate(angle);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(len * 0.4, -width, len, 0);
            ctx.quadraticCurveTo(len * 0.4, width, 0, 0);
            ctx.fill();
            ctx.restore();
        }
        stem();
        return canvas;
    }
    const rng = random(17);
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < 96; i++) {
        const v = (i + rng() * 0.5) / 96;
        const y = v * H;
        const reach = Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * v)), 0.6) * (0.85 + rng() * 0.15);
        const len = reach * W * 1.25;
        const angle = 0.55 + rng() * 0.15;
        const width = 3.2 + rng() * 2.0;
        const shade = rng();
        const g = Math.round(82 + shade * 42);
        ctx.fillStyle = `rgb(${Math.round(62 + shade * 30 + (v > 0.85 ? 30 : 0))}, ${g}, ${Math.round(34 + shade * 16)})`;
        ctx.save();
        ctx.translate(0, y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.4, -width, len, 0);
        ctx.quadraticCurveTo(len * 0.4, width, 0, 0);
        ctx.fill();
        // the leaflet's paler midrib
        ctx.strokeStyle = 'rgba(170, 175, 110, 0.4)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len * 0.95, 0);
        ctx.stroke();
        ctx.restore();
    }
    stem();
    return canvas;
};

/**
 * A palm's trunk: gray brown, ringed with the scars of fallen fronds. u runs around it, v along.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintBark = () => {
    const W = 128;
    const H = 256;
    const { canvas, ctx } = makeCanvas(W, H);
    const rng = random(23);
    ctx.fillStyle = '#847868';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 600; i++) {
        ctx.fillStyle = `rgba(${rng() < 0.5 ? '60, 52, 44' : '170, 160, 145'}, ${0.08 + rng() * 0.12})`;
        ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 6, 1 + rng() * 2);
    }
    // the rings: the scars of fallen fronds, unevenly spaced, some sharp and some worn away, each
    // wavering and broken in places; the gaps are scaled to fill the texture so it repeats
    const gaps = [];
    for (let k = 0; k < 15; k++) gaps.push(9 + rng() * 14);
    const total = gaps.reduce((sum, g) => sum + g, 0);
    let y = 0;
    for (const gap of gaps) {
        const strength = 0.2 + rng() * 0.45;
        const phase = rng() * 10;
        for (const dy of [-H, 0, H]) {
            ctx.strokeStyle = `rgba(50, 42, 34, ${strength})`;
            ctx.lineWidth = 1.4 + rng() * 1.6;
            ctx.beginPath();
            let drawing = false;
            for (let x = 0; x <= W; x += 4) {
                const yy = y + dy + Math.sin((x / W) * Math.PI * 4 + phase) * 1.6;
                // worn through in places
                const gone = Math.sin((x / W) * Math.PI * 6 + phase * 3) > 0.75;
                if (gone) {
                    drawing = false;
                    continue;
                }
                if (!drawing) ctx.moveTo(x, yy);
                else ctx.lineTo(x, yy);
                drawing = true;
            }
            ctx.stroke();
            ctx.strokeStyle = `rgba(200, 190, 170, ${strength * 0.4})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, y + dy + 3);
            ctx.lineTo(W, y + dy + 3);
            ctx.stroke();
        }
        y += gap * (H / total);
    }
    // fine fissures running up the trunk between the rings
    for (let i = 0; i < 40; i++) {
        const x = rng() * W;
        const y0 = rng() * H;
        ctx.strokeStyle = `rgba(55, 47, 38, ${0.12 + rng() * 0.18})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x + (rng() - 0.5) * 3, y0 + 8 + rng() * 22);
        ctx.stroke();
    }
    return canvas;
};

/**
 * Broad tropical leaves for the jungle's leaf cards: glossy, dark and light greens, overlapping,
 * on a transparent ground.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintLeaves = () => {
    const size = 256;
    const { canvas, ctx } = makeCanvas(size, size);
    const rng = random(99);
    // a sprig's worth of leaves, overlapping, older ones darker and bluer, young ones yellower,
    // filling the card so that up close it reads as foliage and far off as a mass
    for (let i = 0; i < 120; i++) {
        const x = 14 + rng() * (size - 28);
        const y = 14 + rng() * (size - 28);
        const length = 13 + rng() * 13;
        const width = length * (0.34 + rng() * 0.14);
        const shade = rng();
        const age = rng();
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rng() * Math.PI * 2);
        const r = 42 + shade * 50 + (1 - age) * 22;
        const g = 66 + shade * 62 + (1 - age) * 12;
        const b = 26 + shade * 24 + age * 12;
        ctx.fillStyle = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
        ctx.beginPath();
        ctx.moveTo(-length, 0);
        ctx.quadraticCurveTo(0, -width * 1.4, length, 0);
        ctx.quadraticCurveTo(0, width * 1.4, -length, 0);
        ctx.fill();
        // the half of the leaf turned from the light, a little darker
        ctx.fillStyle = 'rgba(10, 20, 8, 0.18)';
        ctx.beginPath();
        ctx.moveTo(-length, 0);
        ctx.quadraticCurveTo(0, width * 1.4, length, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = `rgba(${Math.round(100 + shade * 40)}, ${Math.round(118 + shade * 30)}, 72, 0.3)`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(-length * 0.95, 0);
        ctx.lineTo(length * 0.95, 0);
        ctx.stroke();
        ctx.restore();
    }
    return canvas;
};

/**
 * The shapes the island's coconut palms grow in. A trunk leaves the ground leaning `lean` degrees
 * from upright and straightens as it rises, by `curl` of that lean at its top, so the ones on the
 * open beach arch out over the sand and lift their crowns back toward the sky. `young` palms have
 * barely any trunk yet: a rosette of fronds springing from the sand.
 */
export const PALM_SHAPES = {
    tall: { length: [15, 18], lean: 6, curl: 0.5 },
    upright: { length: [11, 14], lean: 11, curl: 0.6 },
    leaning: { length: [11, 14], lean: 22, curl: 0.7 },
    arching: { length: [10, 13], lean: 36, curl: 0.8 },
    reaching: { length: [9, 11], lean: 55, curl: 0.88 },
    short: { length: [6, 8], lean: 15, curl: 0.55 },
    young: { length: [0.05, 0.2], lean: 8, curl: 0, young: true }
};

/**
 * A coconut palm: a slender ringed trunk, swollen at its foot into a boss of roots that push out
 * into the sand, leaning and curving back up toward the light; a crown of drooping fronds; a few dead ones hanging down the trunk, dry and gray
 * brown; and bunches of coconuts beneath the crown. Its trunk leans toward +x; its frame's origin
 * is the trunk's foot. It is grown twice over from the same numbers: in full, and coarse, for far
 * off, with fewer rings and sides, half the joints along each frond, plainer nuts and no roots.
 *
 * @param {() => number} rng - The random numbers to grow it by.
 * @param {{ length: number[], lean: number, curl: number, young?: boolean }} shape - The shape to
 * grow it in, one of PALM_SHAPES.
 * @returns {{ trunk: Geo, fronds: Geo, dead: Geo, nuts: Geo, far: { trunk: Geo, fronds: Geo, dead: Geo, nuts: Geo }, height: number, top: number[], reach: number }}
 * The trunk, the green fronds, the dead ones, the coconuts, all four again coarse, how tall it
 * stands (for its sway), where its crown is, and how far from its foot any of it reaches.
 */
export const buildPalm = (rng, shape) => {
    const trunk = new Geo();
    const fronds = new Geo();
    const dead = new Geo();
    const nuts = new Geo();
    const far = { trunk: new Geo(), fronds: new Geo(), dead: new Geo(), nuts: new Geo() };
    const young = !!shape.young;
    const length = shape.length[0] + rng() * (shape.length[1] - shape.length[0]);
    const lean = (shape.lean + (rng() - 0.5) * 6) * (Math.PI / 180);
    const segments = young ? 3 : 16;
    const sides = 8;

    // The trunk's curve: leaving the ground at its lean, straightening as it rises, with a
    // little sideways wander
    const wander = (rng() - 0.5) * 0.5;
    const spine = [[0, 0, 0]];
    for (let i = 1; i <= segments; i++) {
        const s = (i - 0.5) / segments;
        const theta = lean * (1 - shape.curl * Math.pow(s, 1.3));
        const step = length / segments;
        const p = spine[i - 1];
        spine.push([p[0] + Math.sin(theta) * step, p[1] + Math.cos(theta) * step, Math.sin((i / segments) * Math.PI) * wander]);
    }
    const radiusAt = young ?
        s => 0.24 - 0.06 * s :
        s => 0.17 * (1 - 0.25 * s) + 0.14 * Math.exp(-s * 14);
    // and a grown palm's trunk flares into a boss of roots where it enters the sand
    const flare = along => (young ? 0 : 0.16 * Math.exp(-along / 0.22));

    // The trunk's rings: one at each joint of its spine; and on a grown palm, more about its foot,
    // where it rises upright out of the sand before it takes its lean, so its foot meets the sand
    // all the way round however far it leans
    const rings = [];
    let along = 0;
    for (let i = 0; i <= segments; i++) {
        if (i > 0) along += distance(spine[i], spine[i - 1]);
        const tangent = normalize(sub(spine[Math.min(i + 1, segments)], spine[Math.max(i - 1, 0)]));
        rings.push({ center: spine[i], tangent, s: i / segments, along });
    }
    // the foot's curve, from upright at the sand to the trunk's lean at its first joint
    const joint = rings[1].along;
    const leaning = normalize(sub(spine[1], spine[0]));
    const footAt = (a) => {
        const w = math.smoothstep(0, joint, a);
        return { center: lerp([0, a, 0], scale(leaning, a), w), tangent: normalize(lerp([0, 1, 0], leaning, w)) };
    };
    // (the coarse trunk keeps every other joint, and of the foot's rings only the middle one)
    rings.forEach((ring, i) => {
        ring.coarse = i % 2 === 0 || i === segments;
    });
    if (!young) {
        const foot = [0.06, 0.14, 0.25, 0.4, 0.6].filter(a => a < joint * 0.8).map(a => ({ ...footAt(a), s: a / length, along: a, coarse: a === 0.25 }));
        rings[0].tangent = [0, 1, 0];
        rings.splice(1, 0, ...foot);
    }
    const trunkTube = (geo, list, sides) => {
        const first = geo.count;
        for (const { center, tangent, s, along: at } of list) {
            const side = normalize(cross(tangent, [0, 0, 1]));
            const other = cross(side, tangent);
            // darker at the foot, where the sand and the spray reach it, and brown in its roots
            const g = 0.72 + 0.28 * Math.min(at / 1.4, 1);
            const roots = (1 - math.smoothstep(0.15, 0.45, at)) * (young ? 0 : 0.8);
            const color = mix3([g, g, g], [0.62, 0.52, 0.42], roots);
            const radius = radiusAt(s) + flare(at);
            for (let k = 0; k <= sides; k++) {
                const a = (k / sides) * Math.PI * 2;
                const n = add(scale(side, Math.cos(a)), scale(other, Math.sin(a)));
                geo.vertex(add(center, scale(n, radius)), n, k / sides, at / 1.6, color);
            }
        }
        for (let i = 0; i < list.length - 1; i++) {
            for (let k = 0; k < sides; k++) {
                const a = first + i * (sides + 1) + k;
                const b = a + sides + 1;
                geo.quad(a, b, b + 1, a + 1);
            }
        }
    };
    trunkTube(trunk, rings, sides);
    trunkTube(far.trunk, rings.filter(ring => ring.coarse), 5);

    // A grown palm's roots: a mat of them about its foot, pushing out and down into the sand,
    // which lies 0.15 m above the foot (each grown from its own numbers, so the rest of the
    // island grows as it did before they were added)
    if (!young) {
        const grow = random(Math.floor(length * 1000) + 7);
        const many = 24 + Math.floor(grow() * 7);
        for (let k = 0; k < many; k++) {
            const a = ((k + grow() * 0.8) / many) * Math.PI * 2;
            const out = [Math.cos(a), 0, Math.sin(a)];
            const leave = 0.17 + grow() * 0.15;
            const run = 0.1 + grow() * 0.14;
            const thick = 0.014 + grow() * 0.012;
            // each leaves the trunk nearly level, then arches down into the sand
            const from = add(footAt(Math.min(leave, joint)).center, scale(out, (radiusAt(leave / length) + flare(leave)) * 0.85));
            const level = add(from, scale(out, run * 0.55));
            const to = add(add(from, scale(out, run)), [0, -leave - 0.04 - grow() * 0.06, 0]);
            const curve = [0, 0.35, 0.7, 1].map(t => lerp(lerp(from, level, t), lerp(level, to, t), t));
            tube(trunk, curve, t => thick * (1 - 0.6 * t), 4, [0.5, 0.42, 0.34, 1], 1.6);
        }
    }

    // The crown: a knob of leaf bases, the fronds springing from it
    const top = spine[segments];
    // a young palm's leaf bases, green brown and half in the sand
    const knob = [add(top, [0, young ? 0 : 0.1, 0]), young ? [0.17, 0.2, 0.17] : [0.28, 0.32, 0.28]];
    const knobColor = young ? [0.42, 0.46, 0.28, 1] : [0.55, 0.5, 0.36, 1];
    trunk.sphere(...knob, 8, 5, knobColor);
    far.trunk.sphere(...knob, 5, 3, knobColor);
    const golden = Math.PI * (3 - Math.sqrt(5));
    const crown = add(top, [0, -0.6, 0]);
    // a frond springing from the trunk's side, `below` meters under its top: the crown spans the
    // last meter of the trunk, its oldest fronds lowest; the coarse one has every other joint.
    // Its stem runs the whole length, a bare stalk for its first STALK of it and then the midrib
    // its leaflets spring from, thick where it leaves the crown and thin at the tip; it is drawn
    // with the frond's texture, from the stem's strip down its edge (see paintFrond). The coarse
    // frond has none: as far off as it is drawn, the stem would be a pixel wide, and the strip
    // along the leaflets' edge stands in for it
    const STALK = 0.15;
    const frond = (azimuth, elevation, len, droop, color, below = 0, [full, coarse] = [fronds, far.fronds], narrow = 1) => {
        const d0 = [Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.sin(azimuth)];
        const steps = 10;
        const points = [];
        let p = add(top, [Math.cos(azimuth) * 0.12, 0.15 - below, Math.sin(azimuth) * 0.12]);
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const dir = normalize(add(d0, [0, -droop * t * t * 1.6, 0]));
            points.push(p);
            p = add(p, scale(dir, len / steps));
        }
        // a point along it, a share t of the way from its foot
        const at = (t) => {
            const f = Math.min(t * steps, steps - 1e-6);
            const i = Math.floor(f);
            return lerp(points[i], points[i + 1], f - i);
        };
        const thickness = t => len * (0.0085 - 0.0068 * Math.pow(t, 0.6));
        const stemUV = t => [FROND_STEM_U, Math.max(t - STALK, 0) / (1 - STALK)];
        tube(full, points, thickness, 4, color, 1, stemUV);
        for (const [geo, stride] of [[full, 1], [coarse, 2]]) {
            for (const wing of [-1, 1]) {
                const first = geo.count;
                for (let i = 0; i <= steps; i += stride) {
                    // (t, how far along the leaflets, from the end of the stalk to the tip)
                    const t = i / steps;
                    const s = STALK + (1 - STALK) * t;
                    const tangent = normalize(sub(at(Math.min(s + 0.05, 1)), at(Math.max(s - 0.05, 0))));
                    const side = normalize(cross(tangent, [0, 1, 0]));
                    // the leaflets hang down from the midrib, forming a keel
                    const hang = normalize(add(add(scale(side, wing), [0, -0.5, 0]), scale(tangent, 0.25)));
                    const width = narrow * (len / 4.8) * 1.15 * Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * t)), 0.6);
                    const rib = at(s);
                    const tip = add(rib, scale(hang, width));
                    const outward = normalize(add(scale(normalize(sub(rib, crown)), 0.7), [0, 0.6, 0]));
                    const outTip = normalize(add(scale(normalize(sub(tip, crown)), 0.7), [0, 0.5, 0]));
                    geo.vertex(rib, outward, 0, t, color);
                    geo.vertex(tip, outTip, 1, t, color);
                }
                for (let i = 0; i < steps / stride; i++) {
                    const a = first + i * 2;
                    if (wing > 0) geo.quad(a, a + 2, a + 3, a + 1);
                    else geo.quad(a, a + 1, a + 3, a + 2);
                }
            }
        }
    };
    const count = young ? 9 + Math.floor(rng() * 5) : 20 + Math.floor(rng() * 6);
    let longest = 0;
    for (let i = 0; i < count; i++) {
        const azimuth = i * golden + rng() * 0.3;
        const level = i / count;
        const g = 0.85 + rng() * 0.25;
        if (young) {
            // a young palm's fronds rise from the sand and arch over
            const len = 2.2 + rng() * 1.4;
            longest = Math.max(longest, len);
            frond(azimuth, 1.05 - level * 0.75 + (rng() - 0.5) * 0.2, len, 0.7 + level * 0.5, [g, g, g, 1]);
            continue;
        }
        const elevation = (0.7 - level * 1.05) + (rng() - 0.5) * 0.2;
        const len = 4.2 + rng() * 1.4 - (level > 0.85 ? 0.7 : 0);
        longest = Math.max(longest, len);
        const old = level > 0.75 ? (level - 0.75) * 2 : 0;
        frond(azimuth, elevation, len, 0.55 + level * 0.6 + rng() * 0.2, [g + old * 0.4, g, g * (1 - old * 0.5), 1], level * 0.8);
    }
    if (!young) {
        // dead fronds, dry and gray brown, hanging from the bottom of the crown below the green
        // ones, drawn with the dead frond texture (the engine clamps vertex colors to one, so a
        // tint cannot turn the green one brown)
        for (let i = 0; i < 2 + Math.floor(rng() * 3); i++) {
            const g = 0.82 + rng() * 0.18;
            frond(rng() * Math.PI * 2, -0.95 - rng() * 0.3, 3.4 + rng() * 1.0, 0.05, [g, g, g, 1], 0.85 + rng() * 0.15, [dead, far.dead], 0.6);
        }

        // The coconuts, in bunches under the crown, each bunch ripening together
        const bunches = 1 + Math.floor(rng() * 3);
        const ripeness = [[0.33, 0.42, 0.12, 1], [0.52, 0.5, 0.16, 1], [0.42, 0.3, 0.15, 1]];
        for (let b = 0; b < bunches; b++) {
            const a = rng() * Math.PI * 2;
            const hub = add(top, [Math.cos(a) * 0.36, -0.45 - rng() * 0.3, Math.sin(a) * 0.36]);
            const color = ripeness[Math.floor(rng() * ripeness.length)];
            const many = 5 + Math.floor(rng() * 7);
            for (let k = 0; k < many; k++) {
                const ka = rng() * Math.PI * 2;
                const kr = 0.08 + rng() * 0.14;
                const c = add(hub, [Math.cos(ka) * kr, -rng() * 0.3, Math.sin(ka) * kr]);
                const size = 0.9 + rng() * 0.25;
                nuts.sphere(c, [0.12 * size, 0.15 * size, 0.12 * size], 8, 6, color);
                far.nuts.sphere(c, [0.12 * size, 0.15 * size, 0.12 * size], 4, 3, color);
            }
        }
        // the nuts take the bark texture: sample it between two rings, so they stay plain
        for (const geo of [nuts, far.nuts]) {
            for (let k = 0; k < geo.uvs.length; k += 2) {
                geo.uvs[k] = 0.5;
                geo.uvs[k + 1] = 0.035;
            }
        }
    }
    const height = Math.max(top[1] + (young ? 2 : 0.5), 3);
    const reach = Math.max(Math.hypot(top[0], top[2]) + longest + 0.5, (height + 1.5) / 1.6);
    return { trunk, fronds, dead, nuts, far, height, top, reach };
};

/**
 * A rainforest tree's bark: smooth and pale, gray brown, blotched with pale lichen and green with
 * algae in places, with faint cracks running up it. u runs around the trunk, v along it.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintJungleBark = () => {
    const W = 128;
    const H = 256;
    const { canvas, ctx } = makeCanvas(W, H);
    const rng = random(41);
    ctx.fillStyle = '#7d7466';
    ctx.fillRect(0, 0, W, H);
    // the blotches, wrapping around the trunk so its seam does not show
    const blot = (x, y, rx, ry, style) => {
        ctx.fillStyle = style;
        for (const dx of [-W, 0, W]) {
            ctx.beginPath();
            ctx.ellipse(x + dx, y, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
        }
    };
    // faint mottling, darker, paler and greener, drawn out up the trunk
    for (let i = 0; i < 140; i++) {
        const tone = ['96, 86, 72', '138, 130, 116', '98, 104, 80'][Math.floor(rng() * 3)];
        blot(rng() * W, rng() * H, 4 + rng() * 10, 8 + rng() * 22, `rgba(${tone}, ${0.06 + rng() * 0.1})`);
    }
    // crusts of lichen: paler, sharp edged, ragged patches, each a crowd of overlapping specks
    // round two or three middles, with a few strays about it, most small and a few larger; and
    // smaller patches of green algae
    for (let i = 0; i < 24; i++) {
        const algae = rng() < 0.3;
        const size = algae ? 2 + rng() * 2 : 2 + Math.pow(rng(), 2.5) * 11;
        const tone = algae ? '92, 110, 66' : rng() < 0.6 ? '178, 180, 168' : '160, 168, 146';
        const middles = [[rng() * W, rng() * H]];
        for (let m = 1; m < 1 + Math.floor(rng() * 3); m++) middles.push([middles[0][0] + (rng() - 0.5) * size * 2, middles[0][1] + (rng() - 0.5) * size * 3]);
        const specks = Math.round(5 + size * 2.5);
        for (let k = 0; k < specks; k++) {
            const [x, y] = middles[k % middles.length];
            const stray = k >= specks - 4;
            const a = rng() * Math.PI * 2;
            const d = Math.sqrt(rng()) * size * (stray ? 2 : 0.9);
            const r = stray ? 0.5 + rng() * 0.7 : 0.7 + rng() * size * 0.4;
            blot(x + Math.cos(a) * d, y + Math.sin(a) * d * 1.4, r, r * (0.6 + rng() * 0.8), `rgba(${tone}, ${algae ? 0.3 : 0.4 + rng() * 0.3})`);
        }
    }
    // faint cracks, wandering up the trunk
    ctx.lineWidth = 1;
    for (let i = 0; i < 26; i++) {
        let x = rng() * W;
        let y = rng() * H;
        ctx.strokeStyle = `rgba(58, 50, 42, ${0.25 + rng() * 0.25})`;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
            x += (rng() - 0.5) * 4;
            y += 6 + rng() * 10;
            ctx.lineTo(x, y);
        }
        ctx.stroke();
    }
    return canvas;
};

/**
 * Adds a tube along a curve: a trunk, a limb or a twig, each ring of it as wide as `radiusAt`
 * says, which may vary around the ring (a buttressed foot). The normals follow the surface.
 *
 * @param {Geo} geo - The geometry to add it to.
 * @param {number[][]} spine - Points along the tube's middle, from its foot.
 * @param {(t: number, angle: number, p: number[]) => number} radiusAt - Its radius a share of
 * the way along it, at an angle around it.
 * @param {number} sides - Sides around it.
 * @param {number[]} color - Its color.
 * @param {number} circumference - Meters (in the tree's units) per texture repeat along it.
 * @param {((t: number) => number[])|null} [uvAt] - Its texture coordinates a share of the way along
 * it, the same all round, in place of ones that run round and along it.
 */
const tube = (geo, spine, radiusAt, sides, color, circumference, uvAt = null) => {
    const rings = spine.length - 1;
    const grid = [];
    const radials = [];
    let along = 0;
    let side = null;
    for (let i = 0; i <= rings; i++) {
        const t = i / rings;
        const tangent = normalize(sub(spine[Math.min(i + 1, rings)], spine[Math.max(i - 1, 0)]));
        // carry the frame along the curve, so the tube does not twist
        side = normalize(side ? sub(side, scale(tangent, dot(side, tangent))) : cross(tangent, Math.abs(tangent[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]));
        const other = cross(tangent, side);
        if (i > 0) along += distance(spine[i], spine[i - 1]);
        const ring = [];
        const rad = [];
        for (let k = 0; k <= sides; k++) {
            const a = (k / sides) * Math.PI * 2;
            const n = add(scale(side, Math.cos(a)), scale(other, Math.sin(a)));
            ring.push(add(spine[i], scale(n, radiusAt(t, a, spine[i]))));
            rad.push(n);
        }
        grid.push({ ring, along });
        radials.push(rad);
    }
    const first = geo.count;
    for (let i = 0; i <= rings; i++) {
        for (let k = 0; k <= sides; k++) {
            const ring = grid[i].ring;
            const du = sub(ring[k === sides ? 1 : k + 1], ring[k === 0 ? sides - 1 : k - 1]);
            const dv = sub(grid[Math.min(i + 1, rings)].ring[k], grid[Math.max(i - 1, 0)].ring[k]);
            let n = normalize(cross(du, dv));
            if (dot(n, radials[i][k]) < 0) n = scale(n, -1);
            const [u, v] = uvAt ? uvAt(i / rings) : [k / sides, grid[i].along / circumference];
            geo.vertex(ring[k], n, u, v, color);
        }
    }
    for (let i = 0; i < rings; i++) {
        for (let k = 0; k < sides; k++) {
            const i0 = first + i * (sides + 1) + k;
            const i1 = i0 + sides + 1;
            geo.quad(i0, i0 + 1, i1 + 1, i1);
        }
    }
};

/**
 * A jungle tree, a meter tall, for scaling to size: a pale trunk running clean up to the crown
 * from a foot flared into buttress roots, then on up through the crown as its leader; limbs
 * leaving it at different heights and curving out and up, some with a side branch; and clumps of
 * leaf cards at their ends and along them, so the crown is broad and rounded, with gaps that show
 * a limb here and there. Each card faces partly out from the crown's heart, so the crown is lit
 * as one rounded mass, and partly its own way, so the light breaks up leaf by leaf; and cards are
 * darker the deeper and lower in the crown they lie, the way the leaves inside a real crown are in
 * each other's shade. Cheap enough to plant by the thousand. The trunk and limbs are grown coarse
 * too, for far off: half the rings and sides; and the leaves, a third of the cards, larger, all
 * from the outside of the crown.
 *
 * @param {() => number} rng - The random numbers to grow it by.
 * @param {number} size - Its rough height, in meters.
 * @param {boolean} [bush] - A bush instead: no trunk, a few low clumps.
 * @returns {{ bark: Geo, farBark: Geo, leaves: Geo, farLeaves: Geo, roots: Geo, spread: number }}
 * The trunk and limbs, again coarse, the leaf cards, again coarse, the surface roots (none for a
 * bush), and how far the crown spreads from the trunk.
 */
export const growTree = (rng, size, bush = false) => {
    const bark = new Geo();
    const farBark = new Geo();
    const leaves = new Geo();
    const farLeaves = new Geo();
    const roots = new Geo();
    const clumps = [];
    const barkColor = [1, 1, 1, 1];
    if (bush) {
        for (let i = 0; i < 4; i++) {
            const a = rng() * Math.PI * 2;
            const r = size * (0.15 + rng() * 0.15);
            clumps.push([[Math.cos(a) * r, size * (0.35 + rng() * 0.2), Math.sin(a) * r], size * (0.36 + rng() * 0.12)]);
        }
    } else {
        // The trunk, from below the ground (so it meets a slope on its downhill side too) up
        // through the crown, its rings closer together at the foot where the buttresses flare
        const lean = rng() * Math.PI * 2;
        const crownBase = 0.46 + rng() * 0.12;
        const leaderTop = crownBase + 0.2 + rng() * 0.06;
        const fins = 3 + Math.floor(rng() * 3);
        const finPhase = rng() * Math.PI * 2;
        const finSize = 0.6 + rng() * 0.8;
        const trunkAt = (t) => {
            const y = -0.3 + (leaderTop + 0.3) * Math.pow(t, 1.5);
            const bend = 0.035 * Math.pow(Math.max(y, 0) / leaderTop, 2);
            return [Math.cos(lean) * bend + Math.sin(y * 9) * 0.004, y, Math.sin(lean) * bend + Math.cos(y * 7) * 0.004];
        };
        const spine = [];
        for (let i = 0; i <= 12; i++) spine.push(trunkAt(i / 12));
        const trunkRadius = (t, a, p) => {
            const above = Math.max(p[1], 0);
            const buttress = Math.exp(-above / 0.07);
            const lobe = Math.pow(Math.max(Math.cos(fins * a + finPhase), 0), 3);
            return 0.03 * (1 - 0.55 * (p[1] / leaderTop)) * (1 + buttress * (0.35 + finSize * 2.2 * lobe));
        };
        tube(bark, spine, trunkRadius, 14, barkColor, 0.19);
        tube(farBark, spine.filter((p, i) => i % 2 === 0), trunkRadius, 8, barkColor, 0.19);

        // The surface roots, running on from the buttresses' feet across the ground, snaking,
        // tapering, half sunk in it, forking; a few more between the buttresses. Their heights
        // are above the ground, which the shader lays them on (see rootGLSL). Grown from numbers
        // of their own, seeded by the buttresses', so the trees' other numbers are as they were
        const rootRng = random(Math.floor(finPhase * 1e6 + finSize * 1e3 + fins));
        const rootAt = (a, from, reach, r0, depth) => {
            const wander = rootRng() * 10;
            // (few rings and sides: there are thousands of them, and they lie half buried)
            const rings = 6;
            const sides = 5;
            const points = [];
            for (let i = 0; i <= rings; i++) {
                const t = i / rings;
                const d = from + reach * t;
                const swing = a + 0.18 * Math.sin(t * 5 + wander) * t;
                points.push([Math.cos(swing) * d, 0, Math.sin(swing) * d]);
            }
            tube(roots, points, t => r0 * (1 - 0.8 * t), sides, barkColor, 0.06);
            // their middles a little above the ground at first, then sinking into it
            const first = roots.count - (rings + 1) * (sides + 1);
            for (let i = 0; i <= rings; i++) {
                const t = i / rings;
                const r = r0 * (1 - 0.8 * t);
                for (let k = 0; k <= sides; k++) roots.positions[(first + i * (sides + 1) + k) * 3 + 1] += r * (0.25 - 0.5 * t);
            }
            for (let f = 0; f < 2 - depth; f++) {
                if (rootRng() > 0.6 - 0.25 * depth) continue;
                const t = 0.25 + rootRng() * 0.45;
                rootAt(a + (rootRng() < 0.5 ? -1 : 1) * (0.3 + rootRng() * 0.4), from + reach * t, reach * (0.35 + rootRng() * 0.35), r0 * (1 - 0.8 * t) * 0.85, depth + 1);
            }
        };
        for (let k = 0; k < fins; k++) {
            const a = (Math.PI * 2 * k - finPhase) / fins;
            rootAt(a + (rootRng() - 0.5) * 0.2, 0.06 + 0.03 * finSize, 0.18 + rootRng() * 0.25, 0.012 + rootRng() * 0.006, 0);
            if (rootRng() < 0.7) rootAt(a + Math.PI / fins + (rootRng() - 0.5) * 0.3, 0.035, 0.1 + rootRng() * 0.15, 0.007 + rootRng() * 0.004, 1);
        }
        // the trunk's own pale bark, a little darker low on their sides, where the litter lies
        // against them
        for (let v = 0; v < roots.count; v++) {
            const shade = 0.75 + 0.25 * math.smoothstep(-0.2, 0.7, roots.normals[v * 3 + 1]);
            roots.colors[v * 4] = shade;
            roots.colors[v * 4 + 1] = 0.97 * shade;
            roots.colors[v * 4 + 2] = 0.93 * shade;
        }
        clumps.push([add(spine[12], [0, 0.07, 0]), 0.17 + rng() * 0.03]);

        // The limbs, spiraling up the leader, curving out and then up
        const limbs = 5 + Math.floor(rng() * 3);
        const golden = Math.PI * (3 - Math.sqrt(5));
        for (let i = 0; i < limbs; i++) {
            const along = crownBase - 0.04 + (leaderTop - 0.06 - crownBase) * (i / limbs);
            const start = trunkAt(Math.pow((along + 0.3) / (leaderTop + 0.3), 1 / 1.5));
            const a = i * golden + rng() * 0.6;
            const dir = [Math.cos(a), 0, Math.sin(a)];
            const out = 0.16 + rng() * 0.14;
            const rise = 0.1 + rng() * 0.12;
            const limbAt = s => add(start, add(scale(dir, out * s), [Math.sin(s * 5 + i) * 0.008, rise * (1.4 * s - 0.4 * s * s), Math.cos(s * 4 + i) * 0.008]));
            const points = [0, 0.25, 0.5, 0.75, 1].map(limbAt);
            const limbRadius = t => 0.016 * (1 - 0.65 * t);
            tube(bark, points, limbRadius, 6, barkColor, 0.1);
            tube(farBark, [points[0], points[2], points[4]], limbRadius, 4, barkColor, 0.1);
            clumps.push([limbAt(1.05), 0.15 + rng() * 0.07]);
            clumps.push([add(limbAt(0.55), [0, 0.05, 0]), 0.11 + rng() * 0.04]);
            // a side branch from the limb's middle
            if (rng() < 0.6) {
                const b = a + (rng() < 0.5 ? -1 : 1) * (0.7 + rng() * 0.5);
                const from = limbAt(0.5);
                const twigAt = s => add(from, add(scale([Math.cos(b), 0, Math.sin(b)], out * 0.5 * s), [0, 0.09 * s, 0]));
                const twigRadius = t => 0.008 * (1 - 0.6 * t);
                tube(bark, [0, 0.5, 1].map(twigAt), twigRadius, 4, barkColor, 0.05);
                tube(farBark, [twigAt(0), twigAt(1)], twigRadius, 3, barkColor, 0.05);
                clumps.push([twigAt(1.1), 0.11 + rng() * 0.04]);
            }
        }
    }
    const heart = [0, 0, 0];
    for (const [c] of clumps) {
        heart[0] += c[0] / clumps.length;
        heart[1] += c[1] / clumps.length;
        heart[2] += c[2] / clumps.length;
    }
    heart[1] -= size * 0.1;
    let reachOfCrown = 0;
    let spread = 0;
    for (const [c, radius] of clumps) {
        reachOfCrown = Math.max(reachOfCrown, distance(c, heart) + radius);
        spread = Math.max(spread, Math.hypot(c[0], c[2]) + radius);
    }
    let outer = 0;
    for (const [c, radius] of clumps) {
        const cards = bush ? 12 : Math.round(8 + radius * 36);
        for (let q = 0; q < cards; q++) {
            const dir = normalize([rng() - 0.5, rng() - 0.3, rng() - 0.5]);
            // most cards out on the clump's surface, a few inside it to close the gaps
            const reach = 0.3 + 0.7 * Math.sqrt(rng());
            const center = add(c, scale(dir, radius * reach));
            const n = normalize([rng() - 0.5, rng() * 0.8 + 0.15, rng() - 0.5]);
            const u = normalize(cross(n, Math.abs(n[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]));
            const v = cross(n, u);
            const half = radius * (0.42 + rng() * 0.28);
            // the leaves' shade: deep in the crown, and low in it, little light gets in
            const depth = distance(center, heart) / reachOfCrown;
            const height = (center[1] - heart[1]) / reachOfCrown;
            const shade = Math.min(Math.max(0.3 + 0.55 * depth + 0.25 * height, 0.28), 1.05) * (0.85 + rng() * 0.25);
            const card = (geo, size) => {
                const first = geo.count;
                for (let k = 0; k < 4; k++) {
                    const su = k & 1 ? 1 : -1;
                    const sv = k & 2 ? 1 : -1;
                    const corner = add(center, add(scale(u, su * size), scale(v, sv * size)));
                    const round = normalize(add(scale(normalize(sub(corner, heart)), 0.7), scale(normalize(sub(corner, c)), 0.3)));
                    const own = dot(n, round) < 0 ? scale(n, -1) : n;
                    const out = normalize(add(scale(round, 0.6), scale(own, 0.4)));
                    geo.vertex(corner, out, k & 1 ? 1 : 0, k & 2 ? 1 : 0, [shade, shade, shade * 0.95, 1]);
                }
                geo.indices.push(first, first + 1, first + 3, first, first + 3, first + 2);
            };
            card(leaves, half);
            // far off, where only a crown's outside shows, every other card out on the clump's
            // surface, larger, stands in for the rest
            if (reach > 0.75 && outer++ % 2 === 0) card(farLeaves, half * 1.15);
        }
    }
    return { bark, farBark, leaves, farLeaves, roots, spread };
};

/**
 * A fern of the forest floor: a rosette of arching fronds, each a strip with the palm frond's
 * leaflets painted on it, standing on its base at the origin, about a meter across.
 *
 * @param {() => number} rng - The random numbers to grow it by.
 * @returns {Geo} The fronds.
 */
export const buildFern = (rng) => {
    const fronds = new Geo();
    const count = 7 + Math.floor(rng() * 4);
    for (let f = 0; f < count; f++) {
        const azimuth = (f / count) * Math.PI * 2 + rng() * 0.5;
        const rise = 0.55 + rng() * 0.55;
        const len = 0.6 + rng() * 0.5;
        const steps = 6;
        const points = [];
        let p = [0, 0.04, 0];
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const elevation = rise - t * t * 1.9;
            points.push(p);
            p = add(p, scale([Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.sin(azimuth)], len / steps));
        }
        const shade = 0.8 + rng() * 0.3;
        for (const wing of [-1, 1]) {
            const first = fronds.count;
            for (let i = 0; i <= steps; i++) {
                const t = i / steps;
                const tangent = normalize(sub(points[Math.min(i + 1, steps)], points[Math.max(i - 1, 0)]));
                const side = normalize(cross(tangent, [0, 1, 0]));
                const width = 0.17 * Math.sin(Math.PI * (0.08 + 0.88 * t));
                const tip = add(points[i], add(scale(side, wing * width), [0, -width * 0.25, 0]));
                const normal = normalize(add(cross(side, tangent), [0, 0.6, 0]));
                const c = [shade * (0.7 + 0.3 * t), shade * (0.75 + 0.25 * t), shade * 0.7, 1];
                fronds.vertex(points[i], normal, 0, t, c);
                fronds.vertex(tip, normal, 1, t, c);
            }
            for (let i = 0; i < steps; i++) {
                const a = first + i * 2;
                if (wing > 0) fronds.quad(a, a + 2, a + 3, a + 1);
                else fronds.quad(a, a + 1, a + 3, a + 2);
            }
        }
    }
    return fronds;
};

/**
 * A tuft of coarse grass, the kind that grows in the sand at the back of a beach: a fountain of
 * narrow blades, dark at the root and sun bleached at the tips, about half a meter across.
 *
 * @param {() => number} rng - The random numbers to grow it by.
 * @returns {Geo} The blades.
 */
export const buildTuft = (rng) => {
    const blades = new Geo();
    const count = 18 + Math.floor(rng() * 8);
    for (let b = 0; b < count; b++) {
        const azimuth = rng() * Math.PI * 2;
        const lean = 0.15 + rng() * 0.55;
        const len = 0.3 + rng() * 0.35;
        const base = [Math.cos(azimuth) * rng() * 0.12, 0, Math.sin(azimuth) * rng() * 0.12];
        const out = [Math.cos(azimuth), 0, Math.sin(azimuth)];
        const side = [-out[2], 0, out[0]];
        const steps = 3;
        const first = blades.count;
        const dry = rng();
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const p = add(base, add(scale(out, Math.sin(lean) * len * t * (0.6 + t * 0.6)), [0, Math.cos(lean) * len * t - lean * 0.12 * t * t, 0]));
            const width = 0.012 * (1 - t * 0.9);
            const normal = normalize(add(scale(out, -0.3), [0, 1, 0]));
            const c = [0.28 + t * (0.2 + dry * 0.3), 0.36 + t * (0.16 + dry * 0.12), 0.14 + t * (0.06 + dry * 0.1), 1];
            // (u runs along the blade, root to tip, for the wind's flutter)
            blades.vertex(add(p, scale(side, -width)), normal, t, 0, c);
            blades.vertex(add(p, scale(side, width)), normal, t, 1, c);
        }
        for (let i = 0; i < steps; i++) {
            const a = first + i * 2;
            blades.quad(a, a + 2, a + 3, a + 1);
        }
    }
    return blades;
};

// ---------------------------------------------------------------------------------------------
// The strand: what the sea and the palms leave on the beach
// ---------------------------------------------------------------------------------------------

/**
 * Wrack: the sea grass and weed the tide leaves. The texture's top half is a band of it as it
 * lies along the shore (along u): along the band's middle, which wanders, clumps matted together,
 * dark and nearly neutral where the weed is still damp, with dried strands lying over them in a
 * warm brown; between the clumps, gaps; and all round them stray strands, ever fewer out to the
 * edges. Its bottom half is strays alone, a few strands scattered as the wind leaves them. Alpha
 * marks the strands, each a few texels wide so the alpha test keeps them once the texture is
 * mipmapped. The colors are the photographs': damp clumps about 40% of the lit sand's
 * brightness, dried strands about 67%.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintWrack = () => {
    const W = 512;
    const H = 256;
    const { canvas, ctx } = makeCanvas(W, H * 2);
    const rng = random(83);
    ctx.clearRect(0, 0, W, H * 2);
    ctx.lineCap = 'round';
    // the band's middle as it wanders along u, and how thick the clumps along it are
    const middle = x => H * (0.5 + 0.13 * Math.sin(x / W * 5.1 + 0.6) + 0.07 * Math.sin(x / W * 13.3 + 2.1));
    const clumpAt = x => Math.max(0, 0.45 + 0.5 * Math.sin(x / W * 15.7 + 1.3) + 0.3 * Math.sin(x / W * 37.1 + 0.4));
    // a point stays within the ellipse the half's edge lies outside of
    let top = 0;
    const inside = (x, y) => ((x - W / 2) / (W * 0.48)) ** 2 + ((y - top - H / 2) / (H * 0.46)) ** 2 < 1;
    const damp = () => {
        const g = 44 + rng() * 26;
        return [g + rng() * 6, g + 2 + rng() * 6, g - 2 + rng() * 4];
    };
    const dried = () => (rng() < 0.2 ?
        [112 + rng() * 26, 106 + rng() * 22, 94 + rng() * 18] :
        [88 + rng() * 34, 72 + rng() * 26, 48 + rng() * 18]);
    const strand = (cx, cy, len, angle, width, c) => {
        const dx = Math.cos(angle) * len * 0.5;
        const dy = Math.sin(angle) * len * 0.5;
        if (!inside(cx - dx, cy - dy) || !inside(cx + dx, cy + dy)) return;
        const bend = (rng() - 0.5) * len * 0.4;
        ctx.strokeStyle = `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(cx - dx, cy - dy);
        ctx.quadraticCurveTo(cx - (dy / len) * bend, cy + (dx / len) * bend, cx + dx, cy + dy);
        ctx.stroke();
    };
    const lying = () => (rng() - 0.5) * 0.7 + (rng() < 0.3 ? (rng() - 0.5) * 2.8 : 0);
    // the band: clumps of damp weed matted together, in knots and short tangled blades
    for (let i = 0; i < 900; i++) {
        const x = W * (0.06 + rng() * 0.88);
        const clump = clumpAt(x);
        if (rng() > clump) continue;
        const y = middle(x) + (rng() + rng() - 1) * H * 0.14 * (0.4 + clump);
        if (rng() < 0.25) {
            const c = damp();
            ctx.fillStyle = `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
            ctx.beginPath();
            ctx.ellipse(x, y, 5 + rng() * 11, 3 + rng() * 6, (rng() - 0.5) * 1.2, 0, Math.PI * 2);
            ctx.fill();
        } else {
            strand(x, y, 14 + rng() * 40, (rng() - 0.5) * 2, 3 + rng() * 3, damp());
        }
    }
    // dried strands over the clumps, and the strays that run out beyond them
    for (let i = 0; i < 380; i++) {
        const x = W * (0.08 + rng() * 0.84);
        const stray = rng() < 0.45;
        const spread = stray ? 0.36 : 0.1 + 0.14 * clumpAt(x);
        const y = middle(x) + (rng() + rng() - 1) * H * spread;
        const len = stray ? 25 + rng() * 90 : 35 + rng() * 120;
        strand(x, y, len, lying(), 2.6 + rng() * 2.6, rng() < 0.18 ? damp() : dried());
    }
    // the strays alone, in the bottom half
    top = H;
    for (let i = 0; i < 70; i++) {
        const x = W * (0.1 + rng() * 0.8);
        const y = top + H * (0.15 + rng() * 0.7);
        strand(x, y, 25 + rng() * 110, lying(), 2.6 + rng() * 2.4, rng() < 0.25 ? damp() : dried());
    }
    for (let i = 0; i < 6; i++) {
        const c = damp();
        ctx.fillStyle = `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
        ctx.beginPath();
        ctx.ellipse(W * (0.2 + rng() * 0.6), top + H * (0.3 + rng() * 0.4), 4 + rng() * 7, 3 + rng() * 4, rng() * 3, 0, Math.PI * 2);
        ctx.fill();
    }
    return canvas;
};

/**
 * A clump of wrack as it lies on the sand: a mat, a couple of crumpled layers of the band a
 * couple of meters long, lying along the shore (along x); a heap, a few shorter layers crossing
 * each other over a low dome of weed; or strays, a single flat layer of loose strands. Its edges
 * touch the sand.
 *
 * @param {() => number} rng - Random numbers.
 * @param {'mat'|'heap'|'strays'} [kind] - What to make.
 * @returns {Geo} The clump, for the wrack texture.
 */
export const buildWrack = (rng, kind = 'mat') => {
    const geo = new Geo();
    const heap = kind === 'heap';
    const strays = kind === 'strays';
    const layers = heap ? 4 : strays ? 1 : 2;
    // the band is the texture's top half, the strays its bottom half
    const v0 = strays ? 0.5 : 0;
    for (let l = 0; l < layers; l++) {
        const length = heap ? 0.55 + rng() * 0.3 : strays ? 1.2 + rng() * 0.6 : 1.6 + rng() * 0.8;
        const width = heap ? 0.4 + rng() * 0.2 : strays ? 0.6 + rng() * 0.3 : 0.7 + rng() * 0.3;
        const turn = heap ? (l / layers) * Math.PI + (rng() - 0.5) * 0.6 : (rng() - 0.5) * 0.35;
        const offset = [(rng() - 0.5) * (heap ? 0.12 : 0.4), (rng() - 0.5) * (heap ? 0.12 : 0.15)];
        const high = heap ? 0.1 + rng() * 0.08 : 0;
        const phase = rng() * 10;
        // a heap is mostly damp weed, darker; in a mat the lower layer is a little darker (vertex
        // colors are gamma: 0.8 is about two thirds as bright)
        const shade = heap ? 0.72 + l * 0.05 : l === 0 ? 0.88 : 1;
        const tint = [shade, shade, shade * 0.97, 1];
        const flip = rng() < 0.5;
        const nu = strays ? 4 : 8;
        const nv = strays ? 2 : 3;
        const first = geo.count;
        const firstIndex = geo.indices.length;
        for (let j = 0; j <= nv; j++) {
            for (let i = 0; i <= nu; i++) {
                const u = i / nu;
                const v = j / nv;
                const lx = (u - 0.5) * length;
                const lz = (v - 0.5) * width;
                // crumpled, and a heap domed in its middle; the edges down on the sand
                const edge = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
                const crumple = 0.018 * Math.sin(u * 9 + phase) * Math.sin(v * 6 + phase * 1.3) + 0.012 * Math.sin(u * 17 + phase * 2.1);
                const y = 0.006 + l * 0.006 + (crumple + 0.012) * edge + high * Math.pow(edge, 1.5);
                const x = offset[0] + lx * Math.cos(turn) - lz * Math.sin(turn);
                const z = offset[1] + lx * Math.sin(turn) + lz * Math.cos(turn);
                geo.vertex([x, y, z], [0, 1, 0], flip ? 1 - u : u, v0 + v * 0.5, tint);
            }
        }
        for (let j = 0; j < nv; j++) {
            for (let i = 0; i < nu; i++) {
                const a = first + j * (nu + 1) + i;
                const b = a + nu + 1;
                geo.quad(a, b, b + 1, a + 1);
            }
        }
        geo.smoothNormals(first, firstIndex);
    }
    return geo;
};

/**
 * Sun bleached driftwood's grain: silver gray, streaked along the texture's v, which runs along a
 * branch, with darker checks and cracks. Gray, so vertex colors tint each piece.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintDriftwood = () => {
    const W = 128;
    const H = 512;
    const { canvas, ctx } = makeCanvas(W, H);
    const rng = random(61);
    ctx.fillStyle = 'rgb(206, 202, 194)';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) {
        const x = rng() * W;
        const y = rng() * H;
        const len = 20 + rng() * 160;
        const g = 150 + rng() * 90;
        ctx.strokeStyle = `rgba(${Math.round(g)}, ${Math.round(g * 0.98)}, ${Math.round(g * 0.93)}, ${0.25 + rng() * 0.35})`;
        ctx.lineWidth = 0.8 + rng() * 2.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rng() - 0.5) * 6, y + len);
        ctx.stroke();
        // and wrapping round the top and bottom, so the grain tiles along the branch
        ctx.beginPath();
        ctx.moveTo(x, y - H);
        ctx.lineTo(x + (rng() - 0.5) * 6, y - H + len);
        ctx.stroke();
    }
    // cracks along the grain, dark
    for (let i = 0; i < 18; i++) {
        const x = rng() * W;
        const y = rng() * H;
        ctx.strokeStyle = `rgba(70, 64, 56, ${0.4 + rng() * 0.3})`;
        ctx.lineWidth = 1 + rng() * 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rng() - 0.5) * 4, y + 30 + rng() * 90);
        ctx.stroke();
    }
    return canvas;
};

/**
 * A piece of driftwood: a branch the sea has stripped and the sun bleached, lying along x on the
 * sand, sunk a little into it, its ends worn round; a fork or two off it, one of them sometimes
 * propped up off the sand.
 *
 * @param {() => number} rng - Random numbers.
 * @returns {{ wood: Geo, length: number, radius: number }} The branch, for the driftwood texture,
 * and its size.
 */
export const buildDriftwood = (rng) => {
    const wood = new Geo();
    const length = 0.9 + rng() * 2.2;
    const radius = 0.035 + rng() * 0.03 * length;
    const warm = rng() < 0.3;
    const shade = 0.66 + rng() * 0.14;
    const color = warm ? [0.95 * shade, 0.86 * shade, 0.74 * shade, 1] : [0.94 * shade, 0.92 * shade, 0.88 * shade, 1];
    // the trunk, bowing a little, sunk 40% of its thickness into the sand
    const bow = (rng() - 0.5) * 0.3 * length;
    const kink = (rng() - 0.5) * 0.05;
    const knots = rng() * 10;
    const taper = t => radius * (1 - 0.55 * t) * (1 + 0.14 * Math.sin(t * 17 + knots) * Math.sin(t * 5 + knots));
    const trunk = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
        const t = i / 8;
        return [(t - 0.5) * length, taper(t) * 0.6, bow * Math.sin(Math.PI * t) + kink * Math.sin(Math.PI * 3 * t)];
    });
    tube(wood, trunk, t => taper(t), 7, color, 0.45);
    // worn round at its ends
    wood.sphere(trunk[0], [radius, radius, radius], 7, 4, color);
    wood.sphere(trunk[8], [taper(1), taper(1), taper(1)], 5, 3, color);
    const forks = 1 + Math.floor(rng() * 2.2);
    for (let f = 0; f < forks; f++) {
        const t0 = 0.3 + rng() * 0.5;
        const i = Math.min(7, Math.floor(t0 * 8));
        const from = lerp(trunk[i], trunk[i + 1], t0 * 8 - i);
        const side = rng() < 0.5 ? -1 : 1;
        const swing = side * (0.4 + rng() * 0.6);
        const rise = rng() < 0.3 ? 0.3 + rng() * 0.5 : 0;
        const reach = length * (0.2 + rng() * 0.3);
        const r0 = taper(t0) * 0.6;
        const dir = [Math.cos(swing) * Math.cos(rise), Math.sin(rise), Math.sin(swing) * Math.cos(rise)];
        // lying on the sand, its own thickness above it, or rising off it
        const spine = [0, 1, 2, 3].map((k) => {
            const t = k / 3;
            const p = add(from, scale(dir, reach * t));
            return [p[0], rise > 0 ? p[1] : Math.max(p[1], r0 * (1 - 0.6 * t) * 0.6), p[2] + side * 0.04 * Math.sin(Math.PI * t)];
        });
        tube(wood, spine, t => r0 * (1 - 0.6 * t), 5, color, 0.45);
        wood.sphere(spine[3], [r0 * 0.4, r0 * 0.4, r0 * 0.4], 5, 3, color);
    }
    return { wood, length, radius };
};

/**
 * Dead wood on the jungle floor, lying along x, a third of its thickness sunk into the litter, for
 * the jungle bark's texture (u around it, v along it): a fallen limb, gray, a fork or two off it,
 * snapped off at its thick end and worn round at its thin one; or a whole fallen trunk, browner
 * and mossier, broken at both ends, with the stubs of its own limbs. Moss grows in patches on
 * its upper side; its under side and its foot in the litter are dark and damp.
 *
 * @param {() => number} rng - Random numbers.
 * @param {boolean} [log] - A fallen trunk instead of a limb.
 * @returns {{ wood: Geo, length: number, radius: number }} The wood, and its size.
 */
export const buildDeadwood = (rng, log = false) => {
    const wood = new Geo();
    const length = log ? 4 + rng() * 4.5 : 1.2 + rng() * 2.2;
    const radius = log ? 0.13 + rng() * 0.12 : 0.03 + rng() * 0.035;
    // (gamma, as vertex colors are: weathered gray, or a trunk's browner bark)
    const color = log ? [0.9, 0.84, 0.76, 1] : [0.86, 0.8, 0.72, 1];
    const moss = [0.7, 0.88, 0.4];
    const lichen = [1, 0.98, 0.92];
    const inner = [0.6, 0.5, 0.4, 1];
    const bow = (rng() - 0.5) * (log ? 0.1 : 0.25) * length;
    const knots = rng() * 10;
    const taper = t => radius * (1 - (log ? 0.3 : 0.5) * t) * (1 + 0.1 * Math.sin(t * 13 + knots) * Math.sin(t * 4 + knots));
    const rings = log ? 14 : 8;
    // a limb kinks where its twigs grew; a trunk runs straighter
    const spine = [];
    let kink = 0;
    for (let i = 0; i <= rings; i++) {
        const t = i / rings;
        if (i > 0 && i < rings) kink += (rng() - 0.5) * (log ? 0.02 : 0.08) * length / rings * 4;
        spine.push([(t - 0.5) * length, taper(t) * 0.65, bow * Math.sin(Math.PI * t) + kink]);
    }
    tube(wood, spine, t => taper(t), log ? 12 : 7, color, log ? 1.1 : 0.5);

    // a broken end: splinters, jagged, around the paler wood inside
    const ends = [];
    const brokenEnd = (center, axis, r) => {
        const side = normalize(cross(axis, Math.abs(axis[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]));
        const other = cross(axis, side);
        const lip = [];
        const rim = [];
        const n = 11;
        for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2;
            const out = add(scale(side, Math.cos(a)), scale(other, Math.sin(a)));
            lip.push(add(center, add(scale(out, r * 1.03), scale(axis, -r * 0.15))));
            rim.push(add(center, add(scale(out, r * (0.6 + rng() * 0.3)), scale(axis, r * rng() * (0.15 + 1.1 * (k % 2))))));
        }
        ends.push([lip, rim, axis]);
    };
    const outward = (i, j) => normalize(sub(spine[i], spine[j]));
    brokenEnd(spine[0], outward(0, 1), taper(0));
    if (log) {
        brokenEnd(spine[rings], outward(rings, rings - 1), taper(1));
        // the stubs of its limbs, short, out to the sides and a little up, toward its top
        const stubs = 2 + Math.floor(rng() * 3);
        for (let s = 0; s < stubs; s++) {
            const t = 0.3 + rng() * 0.6;
            const i = Math.min(rings - 1, Math.floor(t * rings));
            const at = lerp(spine[i], spine[i + 1], t * rings - i);
            const a = (rng() < 0.5 ? -1 : 1) * (0.4 + rng() * 0.5);
            const dir = normalize([0.4 + rng() * 0.4, Math.cos(a) * 0.5, Math.sin(a)]);
            const r = taper(t) * (0.35 + rng() * 0.2);
            const reach = taper(t) + 0.04 + rng() * 0.18;
            const stub = [0, 1, 2].map(k => add(at, scale(dir, reach * k / 2)));
            tube(wood, stub, k => r * (1 - 0.3 * k), 6, color, 0.5);
            brokenEnd(stub[2], dir, r * 0.7);
        }
    } else {
        wood.sphere(spine[rings], [taper(1), taper(1), taper(1)], 5, 3, color);
        const forks = 1 + Math.floor(rng() * 2.2);
        for (let f = 0; f < forks; f++) {
            const t0 = 0.3 + rng() * 0.5;
            const i = Math.min(rings - 1, Math.floor(t0 * rings));
            const from = lerp(spine[i], spine[i + 1], t0 * rings - i);
            const side = rng() < 0.5 ? -1 : 1;
            const swing = side * (0.4 + rng() * 0.6);
            const reach = length * (0.2 + rng() * 0.25);
            const r0 = taper(t0) * 0.6;
            // lying on the litter, its own thickness above it
            const fork = [0, 1, 2, 3].map((k) => {
                const t = k / 3;
                const p = add(from, scale([Math.cos(swing), 0, Math.sin(swing)], reach * t));
                return [p[0], Math.max(r0 * (1 - 0.6 * t) * 0.6, p[1] * (1 - t)), p[2] + side * 0.03 * Math.sin(Math.PI * t)];
            });
            tube(wood, fork, t => r0 * (1 - 0.6 * t), 5, color, 0.5);
            wood.sphere(fork[3], [r0 * 0.4, r0 * 0.4, r0 * 0.4], 4, 3, color);
        }
    }

    // moss in patches on top, pale lichen in others on its sides, the under side damp and
    // dark, darkest where it meets the litter
    const patch = [rng() * 10, rng() * 10, rng() * 10];
    for (let v = 0; v < wood.count; v++) {
        const p = wood.positions.slice(v * 3, v * 3 + 3);
        const up = wood.normals[v * 3 + 1];
        const noise = 0.5 + 0.25 * (Math.sin(p[0] * 2.3 + patch[0]) + Math.sin(p[0] * 5.1 + p[2] * 3.7 + patch[1]));
        const green = math.smoothstep(0, 0.6, up) * math.smoothstep(0.4, 0.65, noise) * (log ? 1 : 0.2);
        const pale = math.smoothstep(0.55, 0.75, 0.5 + 0.5 * Math.sin(p[0] * 3.7 + up * 2 + patch[2])) * (1 - green) * 0.7;
        const dark = (1 - 0.35 * math.smoothstep(0.1, -0.6, up)) * (0.5 + 0.5 * math.smoothstep(0, radius * 0.9, p[1]));
        for (let c = 0; c < 3; c++) {
            const k = v * 4 + c;
            const bark = wood.colors[k] + (lichen[c] - wood.colors[k]) * pale;
            wood.colors[k] = (bark + (moss[c] - bark) * green) * dark;
        }
    }
    for (const [lip, rim, axis] of ends) {
        wood.loft([lip, rim], () => color);
        wood.cap(rim, axis, inner);
    }
    return { wood, length, radius };
};

/**
 * A coconut fallen from its palm: the husk's three faces, lying on its side along x, sunk a
 * little into the sand. Fresh ones green to yellow, older ones the brown of a dried husk, and the
 * oldest weathered gray.
 *
 * @param {() => number} rng - Random numbers.
 * @param {'fresh'|'brown'|'gray'} age - How long it has lain there.
 * @returns {Geo} The coconut.
 */
export const buildCoconut = (rng, age) => {
    const geo = new Geo();
    const half = 0.13 + rng() * 0.03;
    const girth = 0.1 + rng() * 0.02;
    // (gamma, as vertex colors are: a fresh husk's yellow green, a dried one's brown)
    const colors = {
        fresh: [0.45, 0.47, 0.16],
        brown: [0.5, 0.36, 0.23],
        gray: [0.43, 0.4, 0.36]
    };
    const base = colors[age];
    const segments = 9;
    const rings = 8;
    const first = geo.count;
    const firstIndex = geo.indices.length;
    for (let r = 0; r <= rings; r++) {
        const s = r / rings;
        // blunt at the stalk's end, a point at the other
        const profile = Math.pow(Math.sin(Math.PI * s), s < 0.5 ? 0.55 : 0.85);
        const x = (s - 0.5) * 2 * half;
        for (let k = 0; k <= segments; k++) {
            const a = (k / segments) * Math.PI * 2;
            const ridge = 1 + 0.08 * Math.cos(3 * a);
            const y = Math.cos(a) * girth * profile * ridge;
            const z = Math.sin(a) * girth * profile * ridge;
            const fiber = 0.88 + 0.24 * ((k * 7 + r * 3) % 5) / 4;
            geo.vertex([x, girth * 0.85 + y, z], [0, 1, 0], k / segments, s, [base[0] * fiber, base[1] * fiber, base[2] * fiber, 1]);
        }
    }
    for (let r = 0; r < rings; r++) {
        for (let k = 0; k < segments; k++) {
            const i0 = first + r * (segments + 1) + k;
            const i1 = i0 + segments + 1;
            geo.quad(i0, i0 + 1, i1 + 1, i1);
        }
    }
    geo.smoothNormals(first, firstIndex);
    return geo;
};

/**
 * A palm frond fallen to the sand beneath its palm: its stalk, and the leafy blade beyond it, its
 * dry leaflets spread and drooping from the midrib onto the sand on either side, the blade
 * curving a little as it lies along x. The leaflets take the dead frond's texture, the same as
 * the dead fronds still hanging in the crowns.
 *
 * @param {() => number} rng - Random numbers.
 * @returns {{ leaves: Geo, stalk: Geo }} The blade, for the dead frond texture, and the stalk
 * and midrib, for vertex colors.
 */
export const buildFallenFrond = (rng) => {
    const leaves = new Geo();
    const stalk = new Geo();
    const length = 3 + rng() * 1.4;
    const bare = 0.22 + rng() * 0.06;
    const curve = (rng() - 0.5) * 0.5;
    const steps = 12;
    const color = [0.68 + rng() * 0.08, 0.6 + rng() * 0.06, 0.47 + rng() * 0.05, 1];
    // the midrib, raised off the sand on its own thickness, thick at the stalk and thin at the tip
    const thick = t => 0.045 * (1 - 0.75 * t);
    const rib = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        rib.push([t * length, thick(t) * 0.8, curve * length * t * t]);
    }
    tube(stalk, rib, t => thick(t), 5, color, 0.5);
    // the broad boot where it clasped the trunk
    stalk.sphere(rib[0], [0.16, 0.045, 0.11], 7, 4, [color[0] * 0.9, color[1] * 0.88, color[2] * 0.85, 1]);
    // and its leaflets, from the end of the stalk to the tip
    const blade = 10;
    for (const wing of [-1, 1]) {
        const first = leaves.count;
        for (let i = 0; i <= blade; i++) {
            const t = i / blade;
            const along = bare + (1 - bare) * t;
            const at = along * steps;
            const k = Math.min(steps - 1, Math.floor(at));
            const center = lerp(rib[k], rib[k + 1], at - k);
            const tangent = normalize(sub(rib[k + 1], rib[k]));
            const side = normalize(cross(tangent, [0, 1, 0]));
            const width = (length * (1 - bare) / 4.8) * 1.15 * Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * t)), 0.6);
            // spread flat, drooping from the midrib down to the sand, some lifted on others
            const lift = 0.01 + 0.03 * Math.max(0, Math.sin(t * 9 + wing * 2 + length));
            const tip = add(center, scale(side, wing * width));
            tip[1] = lift;
            const up = normalize(add([0, 1, 0], scale(side, wing * 0.25)));
            leaves.vertex([center[0], center[1] + thick(along) * 0.6, center[2]], up, 0, t, WHITE);
            leaves.vertex(tip, up, 1, t, WHITE);
        }
        for (let i = 0; i < blade; i++) {
            const a = first + i * 2;
            if (wing > 0) leaves.quad(a, a + 2, a + 3, a + 1);
            else leaves.quad(a, a + 1, a + 3, a + 2);
        }
    }
    return { leaves, stalk };
};

// ---------------------------------------------------------------------------------------------
// The reef
// ---------------------------------------------------------------------------------------------

/**
 * A sea fan's lattice: a fine, branching net, purple, on a transparent ground. The fan stands
 * across the current, so it is painted flat.
 *
 * @returns {HTMLCanvasElement} The canvas.
 */
export const paintFan = () => {
    const size = 256;
    const { canvas, ctx } = makeCanvas(size, size);
    const rng = random(71);
    ctx.lineCap = 'round';
    const branch = (x, y, angle, length, width, depth) => {
        const x2 = x + Math.cos(angle) * length;
        const y2 = y + Math.sin(angle) * length;
        ctx.strokeStyle = `rgba(${170 + rng() * 40}, ${60 + rng() * 30}, ${150 + rng() * 50}, 1)`;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        if (depth > 0) {
            const forks = 2;
            for (let i = 0; i < forks; i++) {
                const spread = (i - 0.5) * (0.5 + rng() * 0.5);
                branch(x2, y2, angle + spread, length * (0.72 + rng() * 0.2), Math.max(width * 0.72, 1), depth - 1);
            }
        }
    };
    for (let i = 0; i < 5; i++) {
        branch(size * 0.5, size - 4, -Math.PI * 0.5 + (i - 2) * 0.32, size * 0.22, 5, 6);
    }
    // the net between the branches
    ctx.strokeStyle = 'rgba(160, 70, 150, 0.55)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 260; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const dx = (size * 0.5 - x);
        const dy = (size - y);
        if (dx * dx + dy * dy > size * size * 0.8) continue;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rng() - 0.5) * 14, y + (rng() - 0.5) * 14);
        ctx.stroke();
    }
    return canvas;
};

/**
 * The reef's corals and its smaller inhabitants, each about a meter across at most, standing on
 * their base at the origin. Vertex colors carry each one's own markings and the shade at its foot;
 * a tint per copy varies their hues across the reef. The corals are grown coarse too, for far off,
 * from the same numbers: with half the segments, fewer sides to their branches, rods and
 * tentacles, and fewer rings.
 *
 * @param {() => number} rng - The random numbers to grow them by.
 * @returns {{ full: Record<string, Geo>, coarse: Record<string, Geo> }} The geometries, by kind,
 * and the coarse ones of the kinds that have them.
 */
export const buildCorals = (rng) => {
    const shadeAt = (y, top) => Math.min(1, 0.45 + 0.55 * math.smoothstep(0, top, y));

    // Brain coral: a dome furrowed by meandering grooves
    const growBrain = (segs, rings) => {
        const brain = new Geo();
        for (let r = 0; r <= rings; r++) {
            const phi = (r / rings) * (Math.PI * 0.5 + 0.25);
            for (let s = 0; s <= segs; s++) {
                const theta = (s / segs) * Math.PI * 2;
                const n = [Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)];
                const warp = noise(n[0] * 3 + 7, n[2] * 3 + n[1] * 2, 0, 3) * 5;
                const groove = Math.abs(Math.sin((n[0] * 9 + n[2] * 5 + n[1] * 7) + warp));
                const radius = 0.5 * (1 - 0.06 * (1 - groove));
                const p = [n[0] * radius, Math.max(n[1] * radius * 0.78, -0.08), n[2] * radius];
                const shade = shadeAt(p[1], 0.3) * (0.7 + 0.3 * groove);
                brain.vertex(p, n, s / segs, r / rings, [0.64 * shade, 0.43 * shade, 0.24 * shade, 1]);
            }
        }
        for (let r = 0; r < rings; r++) {
            for (let s = 0; s < segs; s++) {
                const i0 = r * (segs + 1) + s;
                const i1 = i0 + segs + 1;
                brain.quad(i0, i0 + 1, i1 + 1, i1);
            }
        }
        brain.smoothNormals();
        return brain;
    };

    // Staghorn coral: branches forking upward and outward, pale at their growing tips
    const branching = new Geo();
    const coarseBranching = new Geo();
    {
        const grow = (from, dir, length, radius, depth) => {
            const to = add(from, scale(dir, length));
            const tipShade = depth === 0 ? 1 : 0;
            const colorAt = (p) => {
                const s = shadeAt(p[1], 0.5);
                return mix3([0.64 * s, 0.44 * s, 0.28 * s], [0.85, 0.76, 0.66], tipShade * math.smoothstep(0, 1, distance(p, from) / length));
            };
            branching.cylinder(from, to, radius, radius * 0.75, 5, 1, colorAt, depth === 0);
            coarseBranching.cylinder(from, to, radius, radius * 0.75, 3, 1, colorAt, depth === 0);
            if (depth === 0) return;
            for (let i = 0; i < 2; i++) {
                const a = rng() * Math.PI * 2;
                const next = normalize(add(dir, [Math.cos(a) * 0.55, 0.15, Math.sin(a) * 0.55]));
                grow(to, next, length * (0.7 + rng() * 0.25), radius * 0.75, depth - 1);
            }
        };
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + rng();
            grow([Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08], normalize([Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6]), 0.28, 0.045, 3);
        }
    }

    // Table coral: a broad, flat plate on a short stalk, its rim pale and growing. The rings are
    // where the plate's circles fall, out from the stalk, as fractions of its radius: the pale rim
    // shades across the last of them, so a coarse plate keeps the last but one where the full
    // plate has it.
    const growTable = (stalk, segs, rings) => {
        const table = new Geo();
        table.cylinder([0, -0.05, 0], [0, 0.32, 0], 0.09, 0.06, stalk, 2, () => [0.2, 0.17, 0.12, 1]);
        for (const side of [1, -1]) {
            const first = table.count;
            for (const f of rings) {
                for (let s = 0; s <= segs; s++) {
                    const a = (s / segs) * Math.PI * 2;
                    const rim = 0.75 + 0.1 * Math.sin(a * 5 + 1.3) + 0.06 * Math.sin(a * 11);
                    const radius = rim * f;
                    const y = 0.34 + 0.08 * f * f + (side > 0 ? 0.03 : -0.01) * (1 - f);
                    const c = side > 0 ? mix3([0.55, 0.42, 0.26], [0.78, 0.68, 0.56], math.smoothstep(0.8, 1, f)) : [0.18, 0.15, 0.11, 1];
                    table.vertex([Math.cos(a) * radius, y, Math.sin(a) * radius], [0, side, 0], f, s / segs, c);
                }
            }
            for (let r = 0; r < rings.length - 1; r++) {
                for (let s = 0; s < segs; s++) {
                    const i0 = first + r * (segs + 1) + s;
                    const i1 = i0 + segs + 1;
                    if (side > 0) table.quad(i0, i0 + 1, i1 + 1, i1);
                    else table.quad(i0, i1, i1 + 1, i0 + 1);
                }
            }
        }
        return table;
    };

    // Finger coral: a clump of stubby, round tipped columns
    const finger = new Geo();
    const coarseFinger = new Geo();
    for (let i = 0; i < 13; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 0.28;
        const h = 0.22 + rng() * 0.3;
        const base = [Math.cos(a) * r, -0.05, Math.sin(a) * r];
        const top = add(base, [(rng() - 0.5) * 0.08, h, (rng() - 0.5) * 0.08]);
        const radius = 0.035 + rng() * 0.025;
        const colorAt = (p) => {
            const s = shadeAt(p[1], 0.35);
            return [0.6 * s, 0.44 * s, 0.3 * s, 1];
        };
        finger.cylinder(base, top, radius, radius * 0.9, 6, 2, colorAt);
        finger.sphere(top, [radius * 0.9, radius * 0.9, radius * 0.9], 6, 4, [0.76, 0.62, 0.5, 1]);
        coarseFinger.cylinder(base, top, radius, radius * 0.9, 4, 1, colorAt);
        coarseFinger.sphere(top, [radius * 0.9, radius * 0.9, radius * 0.9], 4, 2, [0.76, 0.62, 0.5, 1]);
    }

    // Boulder coral: a lumpy mound, slow growing and massive
    const growBoulder = (segs, rings) => {
        const boulder = new Geo();
        for (let r = 0; r <= rings; r++) {
            const phi = (r / rings) * (Math.PI * 0.5 + 0.3);
            for (let s = 0; s <= segs; s++) {
                const theta = (s / segs) * Math.PI * 2;
                const n = [Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)];
                const lump = 1 + 0.18 * noise(n[0] * 2.5 + 3, n[2] * 2.5 + n[1] * 2.5, 0, 9) + 0.08 * noise(n[0] * 6, n[2] * 6 + n[1] * 4, 0, 10);
                const p = [n[0] * 0.55 * lump, Math.max(n[1] * 0.42 * lump, -0.1), n[2] * 0.55 * lump];
                const s2 = shadeAt(p[1], 0.3);
                boulder.vertex(p, n, s / segs, r / rings, [0.6 * s2, 0.41 * s2, 0.24 * s2, 1]);
            }
        }
        for (let r = 0; r < rings; r++) {
            for (let s = 0; s < segs; s++) {
                const i0 = r * (segs + 1) + s;
                const i1 = i0 + segs + 1;
                boulder.quad(i0, i0 + 1, i1 + 1, i1);
            }
        }
        boulder.smoothNormals();
        return boulder;
    };

    // A sea fan: two crossed, painted planes, standing up into the current
    const fan = new Geo();
    for (const [ax, az] of [[1, 0], [0.94, 0.34]]) {
        const first = fan.count;
        const n = [-az, 0, ax];
        for (let k = 0; k < 4; k++) {
            const u = k & 1 ? 1 : 0;
            const v = k & 2 ? 1 : 0;
            fan.vertex([(u - 0.5) * ax * 1.1, v * 1.1 - 0.02, (u - 0.5) * az * 1.1], n, u, 1 - v, [1, 1, 1, 1]);
        }
        fan.quad(first, first + 1, first + 3, first + 2);
    }

    // Soft coral: a bush of slender, swaying rods
    const soft = new Geo();
    const coarseSoft = new Geo();
    for (let i = 0; i < 9; i++) {
        const a = rng() * Math.PI * 2;
        let p = [Math.cos(a) * 0.06, -0.05, Math.sin(a) * 0.06];
        let dir = normalize([Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35]);
        const segs = 5;
        const len = 0.5 + rng() * 0.45;
        for (let s = 0; s < segs; s++) {
            const next = add(p, scale(dir, len / segs));
            const colorAt = (q) => {
                const t = math.smoothstep(0, 1, q[1] / len);
                return mix3([0.46, 0.27, 0.22], [0.68, 0.5, 0.42], t);
            };
            soft.cylinder(p, next, 0.022 * (1 - s / segs * 0.6), 0.022 * (1 - (s + 1) / segs * 0.6), 5, 1, colorAt, s === segs - 1);
            coarseSoft.cylinder(p, next, 0.022 * (1 - s / segs * 0.6), 0.022 * (1 - (s + 1) / segs * 0.6), 3, 1, colorAt, s === segs - 1);
            p = next;
            dir = normalize(add(dir, [(rng() - 0.5) * 0.3, 0, (rng() - 0.5) * 0.3]));
        }
    }

    // An anemone: a stout column crowned with a mop of tentacles, the clownfish's home
    const anemone = new Geo();
    const coarseAnemone = new Geo();
    {
        anemone.cylinder([0, -0.05, 0], [0, 0.12, 0], 0.16, 0.18, 10, 1, () => [0.55, 0.4, 0.3, 1]);
        coarseAnemone.cylinder([0, -0.05, 0], [0, 0.12, 0], 0.16, 0.18, 6, 1, () => [0.55, 0.4, 0.3, 1]);
        for (let i = 0; i < 46; i++) {
            const a = rng() * Math.PI * 2;
            const r = Math.sqrt(rng()) * 0.2;
            const base = [Math.cos(a) * r, 0.12, Math.sin(a) * r];
            const tip = add(base, [Math.cos(a) * (0.05 + r * 0.6), 0.12 + rng() * 0.08, Math.sin(a) * (0.05 + r * 0.6)]);
            const colorAt = p => mix3([0.6, 0.55, 0.35], [0.85, 0.82, 0.55], math.smoothstep(0.12, 0.3, p[1]));
            anemone.cylinder(base, tip, 0.014, 0.009, 4, 2, colorAt, true);
            coarseAnemone.cylinder(base, tip, 0.014, 0.009, 3, 1, colorAt, true);
        }
    }

    // A long-spined sea urchin: a small black test, its five white spots and blue ones between
    // them round the orange-ringed vent on top, in a ball of long, thin, black spines out from all
    // over it but its underside, the lowest lying out on the sand. Far off, fewer and thicker spines
    const growUrchin = (spines, thick) => {
        const urchin = new Geo();
        // (its own random numbers: the reef is laid out by rng's, after the corals are grown)
        const own = random(57);
        // (the reef sets each one this far into the floor)
        const sand = 0.04;
        const middle = [0, sand + 0.035, 0];
        urchin.sphere(middle, [0.046, 0.038, 0.046], 9, 6, [0.016, 0.013, 0.02, 1]);
        urchin.cylinder(add(middle, [0, 0.031, 0]), add(middle, [0, 0.043, 0]), 0.011, 0.007, 7, 1, () => [0.62, 0.2, 0.03, 1], true);
        urchin.sphere(add(middle, [0, 0.043, 0]), [0.005, 0.003, 0.005], 5, 3, [0.01, 0.01, 0.01, 1]);
        for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            urchin.sphere(add(middle, [Math.cos(a) * 0.024, 0.031, Math.sin(a) * 0.024]), [0.0045, 0.003, 0.0045], 5, 3, [0.72, 0.74, 0.78, 1]);
            const b = a + Math.PI / 5;
            urchin.sphere(add(middle, [Math.cos(b) * 0.032, 0.026, Math.sin(b) * 0.032]), [0.0035, 0.0025, 0.0035], 4, 2, [0.04, 0.2, 0.5, 1]);
        }
        // the spines, spread evenly by the golden angle from round the vent down to a little below
        // the test's middle, leaning out from it, a little longer about its middle
        for (let i = 0; i < spines; i++) {
            const t = (i + 0.5) / spines;
            const polar = 0.35 + t * 1.5;
            const a = i * 2.3999632 + own() * 0.4;
            const out = [Math.sin(polar) * Math.cos(a), Math.cos(polar), Math.sin(polar) * Math.sin(a)];
            const base = add(middle, [out[0] * 0.044, out[1] * 0.036, out[2] * 0.044]);
            const lean = Math.min(polar + 0.18 + (own() - 0.5) * 0.3, 1.95);
            const turn = a + (own() - 0.5) * 0.2;
            let d = [Math.sin(lean) * Math.cos(turn), Math.cos(lean), Math.sin(lean) * Math.sin(turn)];
            const length = (0.2 + 0.07 * Math.sin(Math.min(polar, 1.6))) * (0.75 + own() * 0.4);
            // a spine that would go into the sand lies out on it
            if (base[1] + d[1] * length < sand + 0.004) {
                d = normalize([d[0], (sand + 0.004 - base[1]) / length, d[2]]);
            }
            urchin.cylinder(base, add(base, scale(d, length)), thick, thick * 0.12, 3, 1, () => [0.012, 0.01, 0.016, 1], true);
        }
        return urchin;
    };
    const urchin = growUrchin(140, 0.0024);
    // (the numbers the first urchin took from rng, still taken, so the reef stays as it was laid out)
    for (let i = 0; i < 136; i++) rng();

    // A sea star, lying on the sand
    const star = new Geo();
    {
        const center = star.vertex([0, 0.03, 0], [0, 1, 0], 0.5, 0.5, [1, 1, 1, 1]);
        const pts = [];
        for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            const r = i % 2 === 0 ? 0.16 : 0.035;
            pts.push(star.vertex([Math.cos(a) * r, 0.012, Math.sin(a) * r], [0, 1, 0], 0, 0, [0.9, 0.9, 0.9, 1]));
        }
        for (let i = 0; i < 10; i++) {
            star.tri(center, pts[(i + 1) % 10], pts[i]);
        }
    }

    return {
        full: { brain: growBrain(28, 11), branching, table: growTable(7, 36, [0, 1, 2, 3, 4, 5, 6].map(r => r / 6)), finger, boulder: growBoulder(28, 12), fan, soft, anemone, urchin, star },
        coarse: { brain: growBrain(14, 6), branching: coarseBranching, table: growTable(4, 18, [0, 0.5, 5 / 6, 1]), finger: coarseFinger, boulder: growBoulder(14, 6), soft: coarseSoft, anemone: coarseAnemone, urchin: growUrchin(40, 0.004) }
    };
};

// ---------------------------------------------------------------------------------------------
// The far islands
// ---------------------------------------------------------------------------------------------

/**
 * A high volcanic island far out on the horizon, 15 to 25 km off, seen only as a silhouette
 * through the haze. Its skyline is drawn first, along its long axis: one tall spire and lesser
 * ones strung along a ridge, the ridge notched between them, its ends tapering in long low
 * tails to the sea. The island is that skyline drawn out into knife-edged ridges whose flanks
 * fall to the sea on either side, ribbed and cut by gullies, forested, with bare rock on the
 * steepest faces.
 *
 * @param {() => number} rng - The random numbers.
 * @param {object} shape - The island's shape.
 * @param {number} shape.length - Its half length, in meters, along local x.
 * @param {number} shape.width - Its half width, along local z.
 * @param {number} shape.peak - The height of its tallest spire, in meters.
 * @param {number} [shape.spires] - How many lesser spires stand along its ridge, anywhere along
 * it, lower toward its ends.
 * @param {number} [shape.sharp] - How sharp its spires are: the power of their flanks' curve.
 * @param {number} [shape.seed] - Picks the noise its ridges and outline are cut from.
 * @returns {{ positions: Float32Array, normals: Float32Array, colors: Float32Array, indices: Uint32Array }} The geometry, in the island's own frame, sea level at 0.
 */
export const buildFarIsland = (rng, { length, width, peak, spires = 4, sharp = 1.8, seed = 0 }) => {
    // The spires, along the island's long axis (-1 to 1): the tallest off center, the rest
    // strung along the ridge on either side, lower toward its ends
    const towers = [{ x: (rng() - 0.5) * 0.6, h: 1, wl: 0.18 + rng() * 0.17, wr: 0.18 + rng() * 0.17, s: sharp }];
    for (let i = 0; i < spires; i++) {
        const x = (rng() * 2 - 1) * 0.7;
        towers.push({
            x,
            h: (0.45 + rng() * 0.4) * (1 - 0.6 * Math.abs(x)),
            wl: 0.07 + rng() * 0.13,
            wr: 0.07 + rng() * 0.13,
            s: sharp * (0.8 + rng() * 0.5)
        });
    }

    // Ridged noise: sharp crests where the noise crosses zero
    const ridged = (x, z, octaves) => {
        let sum = 0;
        let amplitude = 1;
        let norm = 0;
        for (let i = 0; i < octaves; i++) {
            const n = 1 - Math.abs(noise(x, z, 0, seed + i * 7) * 1.6);
            sum += n * n * amplitude;
            norm += amplitude;
            amplitude *= 0.5;
            const nx = x * 1.9 - z * 0.8 + 3.7;
            z = x * 0.8 + z * 1.9 - 5.1;
            x = nx;
        }
        return sum / norm;
    };

    // The skyline, as a fraction of the peak: the spires, each steeper on one side than the
    // other, over the ridge between them, which falls to the island's ends in short low tails;
    // broken into saddles and teeth, most deeply high up, its peaks sharp and its saddles round
    const skyline = (x) => {
        const ax = Math.abs(x);
        let h = Math.max(0.5 * Math.pow(1 - math.smoothstep(0.15, 0.95, ax), 0.8), 0.1 * (1 - math.smoothstep(0.7, 1.02, ax)));
        for (const t of towers) {
            const d = x - t.x;
            const f = Math.max(1 - Math.abs(d) / (d < 0 ? t.wl : t.wr), 0);
            h = Math.max(h, t.h * Math.pow(f, t.s));
        }
        const saddles = ridged(x * 7 + 40, 0.5, 2) - 0.5;
        const teeth = ridged(x * 24 + 13, 2.5, 2) - 0.5;
        const high = math.smoothstep(0.08, 0.45, h);
        return h * (1 + (0.3 * saddles + 0.22 * teeth) * high) + 0.015 * noise(x * 90, 7.5, 0, seed + 5) * h;
    };

    const height = (x, z) => {
        // the crest wanders from side to side; the island is widest at its middle
        const crest = 0.22 * noise(x * 2.3 + 3, 1.5, 0, seed + 1);
        const half = Math.sqrt(Math.max(1 - Math.pow(Math.abs(x), 2.4), 0)) * (1 + 0.22 * noise(x * 3.1, 8.5, 0, seed + 2) * 1.4);
        const t = Math.abs(z - crest) / Math.max(half, 0.04);
        // knife-edged ridges whose flanks fall concave to the sea, ribbed and cut by gullies
        // that run down them, deepest partway down
        const flank = Math.pow(Math.max(1 - t, 0), 1.25);
        const rib = ridged(x * 13 + 7, t * 2.2, 2);
        const gully = 1 - 0.32 * math.smoothstep(0.05, 0.3, t) * (1 - math.smoothstep(0.6, 1, t)) * (1 - rib);
        // a narrow coastal plain at the foot, and below the shore the slope down into the sea
        const shore = Math.max(t, Math.abs(x) / 1.02);
        const plain = 0.025 * (1 - math.smoothstep(0.8, 1, shore));
        return peak * (skyline(x) * flank * gully + plain) - 80 * math.smoothstep(0.98, 1.12, shore);
    };

    const cellsX = 256;
    const cellsZ = 96;
    const nx = cellsX + 1;
    const nz = cellsZ + 1;
    const reach = 1.15;
    const heights = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            heights[j * nx + i] = height((i / cellsX * 2 - 1) * reach, (j / cellsZ * 2 - 1) * reach);
        }
    }

    const positions = new Float32Array(nx * nz * 3);
    const normals = new Float32Array(nx * nz * 3);
    const colors = new Float32Array(nx * nz * 4);
    const dx = (2 * reach * length) / cellsX;
    const dz = (2 * reach * width) / cellsZ;
    // seen from kilometers off, a forest is darker than its leaves, for the shade between its
    // crowns, and rock darker than a lit face, for its gullies
    const forest = [0.17, 0.21, 0.15];
    const rock = [0.3, 0.28, 0.24];
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            const k = j * nx + i;
            const h = heights[k];
            positions[k * 3] = -reach * length + i * dx;
            positions[k * 3 + 1] = h;
            positions[k * 3 + 2] = -reach * width + j * dz;
            const hx = heights[j * nx + Math.min(i + 1, cellsX)] - heights[j * nx + Math.max(i - 1, 0)];
            const hz = heights[Math.min(j + 1, cellsZ) * nx + i] - heights[Math.max(j - 1, 0) * nx + i];
            normals.set(normalize([-hx / (2 * dx), 1, -hz / (2 * dz)]), k * 3);
            // bare rock where the faces are too steep for the forest to hold
            const bare = math.smoothstep(0.3, 0.55, 1 - normals[k * 3 + 1]) * math.smoothstep(60, 200, h);
            const shade = 0.9 + 0.2 * noise(i * 0.21, j * 0.21, 0, seed + 9);
            for (let c = 0; c < 3; c++) {
                colors[k * 4 + c] = (forest[c] + (rock[c] - forest[c]) * bare) * shade;
            }
            colors[k * 4 + 3] = 1;
        }
    }

    const indices = new Uint32Array(cellsX * cellsZ * 6);
    let o = 0;
    for (let j = 0; j < cellsZ; j++) {
        for (let i = 0; i < cellsX; i++) {
            const k00 = j * nx + i;
            const k10 = k00 + 1;
            const k01 = k00 + nx;
            const k11 = k01 + 1;
            indices[o++] = k00;
            indices[o++] = k11;
            indices[o++] = k10;
            indices[o++] = k00;
            indices[o++] = k01;
            indices[o++] = k11;
        }
    }
    return { positions, normals, colors, indices };
};

// ---------------------------------------------------------------------------------------------
// Fish
// ---------------------------------------------------------------------------------------------

/**
 * A fish, a meter long, its nose to -z at z = -0.5 and the tip of its tail at z = 0.5, its back
 * up: a body of oval sections, deepest a little way back from the head and narrowing to the root
 * of the tail, the tail fin behind it, the dorsal and anal fins along its back and its belly, and
 * a pectoral fin on each side. Each vertex's color says what it is for the fish's shaders (see
 * fishChunks): red, 1 on a fin; green, how high up the fish it is, 0 at the belly to 1 at the
 * back. The fins are drawn from both sides.
 *
 * @param {object} shape - The fish's shape, in shares of its length, or of its depth for its fins.
 * @param {number} shape.depth - How deep its body is at its deepest.
 * @param {number} shape.width - How wide.
 * @param {number} shape.peak - How far back from its nose its body is deepest, a share of the body.
 * @param {number} shape.peduncle - How deep the root of its tail is, a share of its depth.
 * @param {number} shape.tail - How long its tail fin is.
 * @param {number} shape.span - How tall its tail fin is, a share of its depth.
 * @param {number} shape.fork - How deep the fork in its tail is, a share of the tail fin; 0 for
 * a square tail.
 * @param {number[]} shape.dorsal - Where its dorsal fin starts and ends along the body, and how
 * tall it stands.
 * @param {number[]} shape.anal - The same for its anal fin.
 * @returns {Geo} The fish.
 */
export const buildFish = ({ depth, width, peak, peduncle, tail, span, fork, dorsal, anal }) => {
    const geo = new Geo();
    const nose = -0.5;
    const root = 0.5 - tail;
    const bodyLength = root - nose;
    // the body's half depth and half width along it, 0 at the nose to 1 at the root of the tail:
    // a rounded head, then a taper to the root of the tail
    const half = (s) => {
        if (s < peak) {
            return Math.pow(1 - ((peak - s) / peak) ** 2, 0.5);
        }
        const t = (s - peak) / (1 - peak);
        return peduncle + (1 - peduncle) * Math.pow(1 - t * t, 1.3);
    };
    const halfDepth = s => half(s) * depth * 0.5;
    const halfWidth = s => half(s) * width * 0.5 * (s < peak ? 1 : 1 - 0.4 * (s - peak) / (1 - peak));

    // The body, ring by ring, from a point at the nose to the root of the tail
    const rings = [0, 0.04, 0.12, 0.24, 0.38, 0.52, 0.66, 0.8, 0.92, 1];
    const sides = 8;
    const first = geo.count;
    const firstIndex = geo.indices.length;
    for (const s of rings) {
        const z = nose + s * bodyLength;
        const h = Math.max(halfDepth(s), 0.002);
        const w = Math.max(halfWidth(s), 0.002);
        for (let k = 0; k < sides; k++) {
            const a = (k / sides) * Math.PI * 2;
            const up = Math.cos(a);
            geo.vertex([Math.sin(a) * w, up * h, z], [0, 1, 0], s, 0.5 + 0.5 * up, [0, 0.5 + 0.5 * up, 0, 1]);
        }
    }
    // (each ring closes on its first vertex, so the body's normals are smooth all round)
    for (let r = 0; r < rings.length - 1; r++) {
        for (let k = 0; k < sides; k++) {
            const i0 = first + r * sides + k;
            const i1 = i0 + sides;
            const next = (k + 1) % sides - k;
            geo.quad(i0, i1, i1 + next, i0 + next);
        }
    }
    geo.smoothNormals(first, firstIndex);

    // A fin: a flat shape in the fish's middle plane, or tilted out from its side, drawn from both
    // sides; its points' heights up the fish, for its color, from their own height
    const fin = (points, triangles, upAt) => {
        for (const side of [1, -1]) {
            const base = geo.count;
            const a = sub(points[triangles[1]], points[triangles[0]]);
            const b = sub(points[triangles[2]], points[triangles[0]]);
            const n = scale(normalize(cross(a, b)), side);
            for (const p of points) {
                geo.vertex(p, n, 0, 0, [1, upAt(p), 0, 1]);
            }
            for (let i = 0; i < triangles.length; i += 3) {
                if (side > 0) {
                    geo.tri(base + triangles[i], base + triangles[i + 1], base + triangles[i + 2]);
                } else {
                    geo.tri(base + triangles[i], base + triangles[i + 2], base + triangles[i + 1]);
                }
            }
        }
    };
    const heightUp = p => math.clamp(0.5 + p[1] / depth, 0, 1);

    // The tail fin: two lobes, swept back from the root of the tail, the fork between them
    const rootHalf = halfDepth(1);
    const tip = span * depth * 0.5;
    const notch = 0.5 - fork * tail * 0.75;
    fin([
        [0, rootHalf, root - 0.02],
        [0, tip, 0.5],
        [0, 0, notch],
        [0, -tip, 0.5],
        [0, -rootHalf, root - 0.02]
    ], [0, 2, 1, 0, 4, 2, 4, 3, 2], heightUp);

    // The dorsal and anal fins: strips along the back and the belly, rising out of the body
    const strip = ([from, to, height], sign) => {
        const steps = 5;
        const points = [];
        const triangles = [];
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const s = from + (to - from) * t;
            const z = nose + s * bodyLength;
            const edge = halfDepth(s);
            // rising over its first third, then lower toward its end, its rays swept back
            const tall = height * depth * Math.sin(Math.PI * 0.5 * Math.min(t / 0.35, 1)) * (1 - 0.5 * t);
            points.push([0, sign * edge * 0.85, z], [0, sign * (edge + tall), z + 0.03 * t]);
            if (i > 0) {
                const a = (i - 1) * 2;
                triangles.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
            }
        }
        fin(points, triangles, heightUp);
    };
    strip(dorsal, 1);
    strip(anal, -1);

    // The pectoral fins, just behind the gills, low on each side, angled back
    const ps = 0.3;
    const pz = nose + ps * bodyLength;
    const py = -halfDepth(ps) * 0.25;
    for (const side of [1, -1]) {
        const x = side * halfWidth(ps) * 0.9;
        fin([
            [x, py + 0.025, pz],
            [x + side * 0.05, py - 0.01, pz + 0.12],
            [x, py - 0.02, pz + 0.01]
        ], [0, 1, 2], () => 0.4);
    }
    return geo;
};

// ---------------------------------------------------------------------------------------------
// Birds
// ---------------------------------------------------------------------------------------------

/**
 * A bird with its wings spread straight out, a meter across from tip to tip, its bill to -z, its
 * back up, the line its wings swing about at z = 0: a body of oval sections from the bill's base
 * back to its tail, a head and a bill, an eye on each side, each wing a thin, cambered sheet out
 * along x, drawn from above and from below, its tail and any streamers behind. Each vertex's color
 * is its albedo, linear; and its part, a fourth stream, says what it is for the birds' shaders (see
 * birdChunks): x, 0 on its body, 1 on a wing, 2 on its tail, 3 on a streamer; y, how far out along
 * that it is, 0 at its root to 1 at its tip; z, 1 where a male frigatebird is red at the throat;
 * w, 1 where a female is white at the breast.
 *
 * @param {object} shape - The bird's shape, in shares of its span.
 * @param {number[]} shape.body - How long its body is from the bill's base to the root of its
 * tail, how deep at its deepest, half of it, how far back along it its wings are, a share of it,
 * and how wide it is, a share of its depth.
 * @param {number} shape.head - How big its head is, a share of its body's depth.
 * @param {number[]} shape.bill - How long its bill is, how deep at its base, how far its tip hooks
 * down, and how far it points up.
 * @param {number[][]} shape.wing - The wing's outline: at points out along it, from its root (0)
 * to its tip (1), how far forward of the line it swings about its leading edge lies, and how far
 * back its trailing edge does.
 * @param {number} shape.camber - How far its wings arch, a share of their chord.
 * @param {number[]} shape.tail - How long its tail is, how wide at its root and at its corners,
 * half of it, and how long at its middle, a share of its length: under 1, forked; over, wedged.
 * @param {number} [shape.streamers] - How long its two streamers are, if it has them.
 * @param {number[]} shape.eye - How big its eye is, and how far a stripe runs back from it.
 * @param {object} colors - Its colors, linear: `back`, `belly`, `cap`, `bill`, `eye`, `wing`,
 * `under`, its wings' upper and under sides; `tail`; `tip`, its outer wing's leading part, from
 * `from` out and over `chord` of it, `top` and `bottom`; and `bar`, a band across the upper arm,
 * `from` and `to` along it and `front` and `rear` across it.
 * @param {boolean} [marks] - Whether it has a frigatebird's throat and breast.
 * @returns {Geo} The bird, its parts in `parts`.
 */
export const buildBird = (shape, colors, marks = false) => {
    const geo = new Geo();
    const parts = [];
    geo.parts = parts;
    const vertex = (p, n, c, part) => {
        parts.push(part[0], part[1], part[2] ?? 0, part[3] ?? 0);
        return geo.vertex(p, n, 0, 0, [c[0], c[1], c[2], 1]);
    };
    const mixColor = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const smooth = (a, b, x) => {
        const t = math.clamp((x - a) / (b - a), 0, 1);
        return t * t * (3 - 2 * t);
    };
    const [length, depth, shoulder, wide] = shape.body;
    const along = s => (s - shoulder) * length;

    // The body: a rounded head, a neck a little narrower, the breast deepest at the wings, then a
    // taper to the root of the tail
    const profile = [[0, 0.42], [0.04, 0.62], [0.1, 0.74], [0.17, 0.68], [0.24, 0.72], [0.33, 0.92], [0.45, 1], [0.58, 0.95], [0.72, 0.78], [0.86, 0.55], [1, 0.3]];
    const headScale = shape.head / 0.74;
    const radius = s => depth * (s < 0.24 ? headScale : 1) * profile.find(([t]) => t >= s - 1e-6)[1];
    const lift = s => depth * 0.18 * (1 - smooth(0.17, 0.33, s));
    const sides = 8;
    let first = geo.count;
    let firstIndex = geo.indices.length;
    for (const [s] of profile) {
        const r = radius(s);
        for (let k = 0; k < sides; k++) {
            const a = (k / sides) * Math.PI * 2;
            const up = Math.cos(a);
            const y = up * r * (up < 0 ? 1.08 : 1) + lift(s);
            const high = 0.5 + 0.5 * up;
            let c = mixColor(colors.belly, colors.back, smooth(0.3, 0.7, high));
            if (colors.cap && s < 0.22 && high > 0.55) c = mixColor(c, colors.cap, smooth(0.55, 0.8, high) * (1 - smooth(0.12, 0.22, s)));
            const throat = marks && high < 0.4 && s > 0.1 && s < 0.3 ? 1 : 0;
            const breast = marks && high < 0.5 && s >= 0.3 && s < 0.62 ? 1 : 0;
            vertex([Math.sin(a) * r * wide, y, along(s)], [0, 1, 0], c, [0, s, throat, breast]);
        }
    }
    for (let r = 0; r < profile.length - 1; r++) {
        for (let k = 0; k < sides; k++) {
            const i0 = first + r * sides + k;
            const i1 = i0 + sides;
            const next = (k + 1) % sides - k;
            geo.quad(i0, i1, i1 + next, i0 + next);
        }
    }
    // (closed at the tail's root)
    const tailRing = first + (profile.length - 1) * sides;
    const tailEnd = vertex([0, lift(1), along(1) + depth * 0.15], [0, 0, 1], colors.back, [0, 1]);
    for (let k = 0; k < sides; k++) {
        geo.tri(tailRing + k, tailEnd, tailRing + (k + 1) % sides);
    }
    geo.smoothNormals(first, firstIndex);

    // The bill, from the front of the head to a point, its tip hooked down or turned up
    const [billLength, billDepth, hook, raise] = shape.bill;
    const z0 = along(0) + depth * 0.1;
    const y0 = lift(0) - depth * 0.08;
    first = geo.count;
    firstIndex = geo.indices.length;
    const billRing = (t, half) => {
        const base = geo.count;
        for (let k = 0; k < 4; k++) {
            const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
            vertex([Math.sin(a) * half * 0.7, y0 + Math.cos(a) * half + raise * billLength * t, z0 - billLength * t], [0, 1, 0], colors.bill, [0, 0]);
        }
        return base;
    };
    const rings = [billRing(0, billDepth * 0.5), billRing(0.55, billDepth * 0.3), billRing(0.9, billDepth * 0.16)];
    const tip = vertex([0, y0 + raise * billLength - hook, z0 - billLength], [0, 0, -1], colors.bill, [0, 0]);
    for (let r = 0; r < rings.length - 1; r++) {
        for (let k = 0; k < 4; k++) {
            const k1 = (k + 1) % 4;
            geo.quad(rings[r] + k, rings[r] + k1, rings[r + 1] + k1, rings[r + 1] + k);
        }
    }
    for (let k = 0; k < 4; k++) {
        geo.tri(rings[2] + k, rings[2] + (k + 1) % 4, tip);
    }
    geo.smoothNormals(first, firstIndex);

    // An eye on each side of the head, and the stripe back from it, if it has one
    const [eyeSize, stripe] = shape.eye;
    const eyeS = 0.08;
    const eyeR = radius(eyeS);
    const eyeY = lift(eyeS) + eyeR * 0.25;
    const eyeX = Math.sqrt(Math.max(1 - 0.0625, 0)) * eyeR * wide + 0.0008;
    for (const side of [1, -1]) {
        const base = geo.count;
        const z = along(eyeS);
        const h = eyeSize * 0.5;
        for (const [dz, dy] of [[-h, -h], [h + stripe, -h * 0.6], [h + stripe, h * 0.6], [-h, h]]) {
            vertex([side * eyeX, eyeY + dy, z + dz], [side, 0, 0], colors.eye, [0, eyeS]);
        }
        if (side > 0) geo.quad(base, base + 3, base + 2, base + 1);
        else geo.quad(base, base + 1, base + 2, base + 3);
    }

    // The wings: a sheet out along each side, arched a little, from above and from below
    const shoulderX = depth * wide * 0.8;
    const rootY = depth * 0.3;
    const chords = [0, 0.3, 0.65, 1];
    const wingColor = (u, c, top) => {
        const tipped = colors.tip && u >= colors.tip.from && c <= colors.tip.chord * (top ? 1 : 0.6);
        if (top) {
            if (tipped) return colors.tip.top;
            const bar = colors.bar;
            if (bar && u >= bar.from && u <= bar.to && c >= bar.front && c <= bar.rear) return bar.color;
            return colors.wing;
        }
        return tipped && colors.tip.bottom ? colors.tip.bottom : colors.under;
    };
    for (const side of [1, -1]) {
        for (const top of [true, false]) {
            first = geo.count;
            firstIndex = geo.indices.length;
            for (const [u, lead, trail] of shape.wing) {
                const x = shoulderX + u * (0.5 - shoulderX);
                const chord = trail - lead;
                for (const c of chords) {
                    const arch = shape.camber * chord * Math.sin(Math.PI * Math.pow(c, 0.8)) * (1 - 0.6 * u);
                    vertex([side * x, rootY + arch * (top ? 1 : 0.55), lead + chord * c], [0, top ? 1 : -1, 0], wingColor(u, c, top), [1, u]);
                }
            }
            const n = chords.length;
            for (let i = 0; i < shape.wing.length - 1; i++) {
                for (let j = 0; j < n - 1; j++) {
                    const a = first + i * n + j;
                    const b = a + 1;
                    const c = a + n + 1;
                    const d = a + n;
                    if ((side > 0) === top) geo.quad(a, b, c, d);
                    else geo.quad(a, d, c, b);
                }
            }
            geo.smoothNormals(first, firstIndex);
        }
    }

    // The tail: two halves, each from its root to its corner and back to its middle, which the
    // shaders spread or close; and the streamers, two thin strips trailing from its middle
    const [tailLength, rootWidth, cornerWidth, middle] = shape.tail;
    const tailZ = along(1) - depth * 0.1;
    const tailY = lift(1) + depth * 0.05;
    for (const side of [1, -1]) {
        for (const top of [true, false]) {
            first = geo.count;
            firstIndex = geo.indices.length;
            const y = tailY + side * 0.0006 + (top ? 0.0003 : -0.0003);
            const color = top ? (colors.tail ?? colors.back) : (colors.tailUnder ?? colors.belly);
            const corner = middle > 1 ? 1 / middle : 1;
            const center = middle > 1 ? 1 : middle;
            const points = [
                [[0, y, tailZ], 0],
                [[side * rootWidth, y, tailZ], 0],
                [[side * (rootWidth + (cornerWidth - rootWidth) * 0.5), y, tailZ + tailLength * corner * 0.5], 0.5],
                [[side * cornerWidth, y, tailZ + tailLength * corner], 1],
                [[0, y, tailZ + tailLength * center], center / Math.max(corner, center)]
            ];
            for (const [p, s] of points) {
                vertex(p, [0, top ? 1 : -1, 0], color, [2, s]);
            }
            const tris = [[0, 1, 2], [0, 2, 4], [2, 3, 4]];
            for (const [a, b, c] of tris) {
                if ((side > 0) === top) geo.tri(first + a, first + c, first + b);
                else geo.tri(first + a, first + b, first + c);
            }
        }
    }
    if (shape.streamers) {
        const steps = 8;
        const color = colors.streamer ?? colors.tail ?? colors.back;
        for (const side of [1, -1]) {
            for (const top of [true, false]) {
                first = geo.count;
                for (let i = 0; i <= steps; i++) {
                    const s = i / steps;
                    const z = tailZ + tailLength * 0.3 + shape.streamers * s;
                    const half = 0.004 * (1 - 0.5 * s);
                    const x = side * 0.003;
                    for (const e of [-1, 1]) {
                        vertex([x + e * half, tailY + (top ? 0.0004 : -0.0004), z], [0, top ? 1 : -1, 0], color, [3, s]);
                    }
                }
                for (let i = 0; i < steps; i++) {
                    const a = first + i * 2;
                    if (top) geo.quad(a, a + 2, a + 3, a + 1);
                    else geo.quad(a, a + 1, a + 3, a + 2);
                }
            }
        }
    }
    return geo;
};

// ---------------------------------------------------------------------------------------------
// Crabs
// ---------------------------------------------------------------------------------------------

/**
 * Starts a crab: the kit's geometry with what the crabs' shaders read besides (see crabChunks).
 * `parts` is each vertex's part: x, what it is, 0 the body, 1 an eye, 2 a leg's thigh, 3 the
 * rest of the leg below its knee, 4 a shell, 5 a feeler; y, which one, a leg's index (0-3 the
 * right legs, front to back, 4-7 the left) or a side; z, how far out along it. `alts` is each
 * vertex's color in the crab's other look, linear. `limbs` are its walking legs' links, as
 * crabLeg leaves them. Whatever is added inside `as` takes the part and the other look given.
 *
 * @returns {Geo} The geometry, with `parts`, `alts`, `limbs` and `as`.
 */
const crabGeo = () => {
    const geo = new Geo();
    geo.parts = [];
    geo.alts = [];
    geo.limbs = [];
    geo.as = (part, alt, add) => {
        const first = geo.count;
        add();
        for (let i = first; i < geo.count; i++) {
            const p = [geo.positions[i * 3], geo.positions[i * 3 + 1], geo.positions[i * 3 + 2]];
            const c = typeof alt === 'function' ? alt(p, i - first) : alt;
            geo.parts.push(part[0], part[1] ?? 0, typeof part[2] === 'function' ? part[2](p) : (part[2] ?? 0), 0);
            geo.alts.push(c[0], c[1], c[2], 1);
        }
    };
    return geo;
};

/**
 * Adds a crab's walking leg, standing on the ground: from its hip a thigh up and out to its knee,
 * then the rest of it out and down, bent again at its last joint so its tip points into the sand,
 * with a knob at each joint. What its shaders bend it by goes in `geo.limbs`: its hip, its heading
 * out, its thigh's length and the length from its knee to its tip, and their angles up from level.
 *
 * @param {Geo} geo - The crab (see crabGeo).
 * @param {number} index - The leg: 0-3 the right legs, front to back, 4-7 the left.
 * @param {number[]} hip - Where its hip is.
 * @param {number} yaw - Which way it heads out from the hip: its angle from +x toward +z.
 * @param {object} leg - Its shape.
 * @param {number} leg.thigh - Its thigh's length.
 * @param {number} leg.shin - How far its tip is from its knee.
 * @param {number} leg.reach - How far out from its hip its tip stands.
 * @param {number} leg.ground - How high the ground is.
 * @param {number} leg.radius - How thick it is at its hip.
 * @param {number[][]} colors - Its colors, linear: its thigh's, its shin's, its tip's and its
 * joints'.
 * @param {number[][]} alts - The same, in the other look.
 */
const crabLeg = (geo, index, hip, yaw, { thigh, shin, reach, ground, radius }, colors, alts) => {
    const out = [Math.cos(yaw), 0, Math.sin(yaw)];
    const at = ([r, y]) => [hip[0] + out[0] * r, hip[1] + y, hip[2] + out[2] * r];
    // the knee up, the tip reach out and down on the ground
    const tip = [reach, ground - hip[1]];
    const d = Math.min(Math.hypot(tip[0], tip[1]), thigh + shin - 1e-4);
    const up = Math.atan2(tip[1], tip[0]) + Math.acos(math.clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1));
    const knee = [thigh * Math.cos(up), thigh * Math.sin(up)];
    const chord = [tip[0] - knee[0], tip[1] - knee[1]];
    const span = Math.hypot(chord[0], chord[1]);
    const down = Math.atan2(chord[1], chord[0]);
    // the last joint up and out of the line from knee to tip, so the leg arches over
    const bend = [knee[0] + chord[0] * 0.64 - chord[1] / span * span * 0.1, knee[1] + chord[1] * 0.64 + chord[0] / span * span * 0.1];
    const [thighColor, shinColor, tipColor, jointColor] = colors;
    const [thighAlt, shinAlt, tipAlt, jointAlt] = alts;
    geo.as([2, index, 0.25], thighAlt, () => geo.cylinder(hip, at(knee), radius, radius * 0.82, 5, 1, () => thighColor, false));
    geo.as([3, index, 0.5], jointAlt, () => geo.sphere(at(knee), [radius * 0.85, radius * 0.85, radius * 0.85], 5, 3, jointColor));
    geo.as([3, index, 0.6], shinAlt, () => geo.cylinder(at(knee), at(bend), radius * 0.78, radius * 0.6, 5, 1, () => shinColor, false));
    geo.as([3, index, 0.8], jointAlt, () => geo.sphere(at(bend), [radius * 0.6, radius * 0.6, radius * 0.6], 5, 3, jointColor));
    geo.as([3, index, 0.95], tipAlt, () => geo.cylinder(at(bend), at(tip), radius * 0.55, radius * 0.08, 4, 1, () => tipColor, true));
    geo.limbs[index] = { hip, yaw, thigh, shin: span, up, down };
};

/**
 * A land hermit crab in a turban snail's shell, the shell some 0.6 across and as long, its eyes to
 * -z, standing with its middle at the origin and its feet on the ground 0.22 below: the shell
 * resting on the ground behind it, its mouth facing forward and down, its spire pointing back and
 * up over the crab's right; and out of its mouth the crab's front, its eyes on short stalks, two
 * long feelers and two short, its big left claw across the mouth and its small right one, and its
 * two pairs of walking legs (see crabGeo for its parts).
 *
 * @param {object} colors - Its colors, linear: `body`, `claw`, `tip`, its legs' tips; `eye`,
 * `feeler`; `shell`, `band`, its shell's and the bands on it, `lip`, its mouth's rim, and
 * `mouth`, inside its mouth.
 * @param {object} alts - The same, in its other look.
 * @returns {Geo} The crab.
 */
export const buildHermitCrab = (colors, alts) => {
    const geo = crabGeo();
    const ground = -0.22;
    const rng = random(77);
    const grains = (c, p) => {
        const g = noise(p[0] * 60 + 5.3, p[2] * 60 + p[1] * 40, 0, 71);
        return g > 0.35 ? lerp(c, [0.85, 0.8, 0.74], 0.55) : c;
    };

    // The shell, a turban snail's: a tube coiled round its axis, growing as it goes, each whorl
    // wrapped over the last, from the apex to the mouth, where the crab comes out of it; built on
    // its own axes, the apex at the origin, the axis up z, then turned so its mouth faces forward
    // and down and its spire points back and up, over the crab's right
    const growth = 2.3;
    const climb = 1.4;
    const whorl = 0.19;
    const turns = 3.4;
    const sides = 12;
    const perTurn = 12;
    const scaleAt = theta => Math.pow(growth, theta / (Math.PI * 2));
    const centerAt = theta => scale([Math.cos(theta), -Math.sin(theta), -climb], whorl * scaleAt(theta));
    const ringAt = (theta, size, color, alt) => {
        const center = centerAt(theta);
        const out = [Math.cos(theta), -Math.sin(theta), 0];
        const radius = whorl * scaleAt(theta) * size;
        const ring = [];
        for (let k = 0; k < sides; k++) {
            const a = (k / sides) * Math.PI * 2;
            // spiral cords along the coil
            const r = radius * (1 + 0.05 * Math.max(0, Math.cos(a * 4)) + 0.02 * (rng() - 0.5));
            ring.push(add(center, add(scale(out, Math.cos(a) * r), [0, 0, Math.sin(a) * r])));
            const banded = k === 2 || k === 3 || k === 8;
            shellColors.push(color ?? (banded ? colors.band : colors.shell));
            shellAlts.push(alt ?? (banded ? alts.band : alts.shell));
        }
        return ring;
    };
    const shellColors = [];
    const shellAlts = [];
    const rings = [];
    // in from the lip of the mouth to the dark inside, then out round the whorls to the apex
    rings.push(ringAt(-0.7, 0, colors.mouth, alts.mouth));
    rings.push(ringAt(-0.25, 0.8, colors.mouth, alts.mouth));
    for (let r = 0; r <= turns * perTurn; r++) {
        rings.push(ringAt(-(r / perTurn) * Math.PI * 2, 1, r === 0 ? colors.lip : null, r === 0 ? alts.lip : null));
    }
    rings.push(rings[rings.length - 1].map(() => [0, 0, 0]));
    for (let k = 0; k < sides; k++) {
        shellColors.push(colors.shell);
        shellAlts.push(alts.shell);
    }
    // turned and set in place: the mouth's middle just behind the crab's front
    const mouthAt = centerAt(0);
    const spire = normalize([0.35, 0.8, 0.55]);
    const facing = normalize(sub([0, -0.3, -1], scale(spire, dot([0, -0.3, -1], spire))));
    const across = cross(scale(facing, -1), spire);
    const place = p => {
        const q = sub(p, mouthAt);
        return add([0, 0.05, -0.02], add(add(scale(across, q[0]), scale(facing, -q[1])), scale(spire, q[2])));
    };
    for (const ring of rings) ring.forEach((p, k) => (ring[k] = place(p)));
    let next = 0;
    geo.as([4, 0, 0], (p, i) => shellAlts[i], () => geo.loft(rings, () => shellColors[next++]));

    // The crab's front, out of the shell's mouth
    geo.as([0, 0, 0], alts.body, () => geo.sphere([0, 0.1, -0.12], [0.1, 0.07, 0.1], 7, 4, colors.body));
    for (const side of [1, -1]) {
        const which = side > 0 ? 0 : 1;
        geo.as([1, which, 0.5], alts.body, () => geo.cylinder([side * 0.04, 0.13, -0.19], [side * 0.06, 0.23, -0.24], 0.018, 0.016, 4, 1, () => colors.body, false));
        geo.as([1, which, 1], alts.eye, () => geo.sphere([side * 0.062, 0.245, -0.25], [0.026, 0.03, 0.026], 5, 3, colors.eye));
        // the long feelers, curving forward and out, and the short ones
        const root = [side * 0.025, 0.12, -0.22];
        const points = [root, [side * 0.07, 0.24, -0.4], [side * 0.15, 0.3, -0.6], [side * 0.27, 0.3, -0.82]];
        for (let s = 0; s < 3; s++) {
            geo.as([5, which, p => Math.min(distance(p, root) / 0.75, 1)], alts.feeler, () => geo.cylinder(points[s], points[s + 1], 0.008 - s * 0.002, 0.006 - s * 0.002, 3, 1, () => colors.feeler, s === 2));
        }
        geo.as([5, which, p => Math.min(distance(p, root) / 0.75, 1) * 0.4], alts.feeler, () => geo.cylinder([side * 0.015, 0.1, -0.22], [side * 0.05, 0.17, -0.34], 0.006, 0.003, 3, 1, () => colors.feeler, true));
    }
    // the big left claw across the mouth, the small right one by it
    geo.as([0, 0, 0], p => grains(alts.claw, p), () => {
        geo.sphere([-0.08, 0.02, -0.23], [0.12, 0.1, 0.07], 8, 5, colors.claw);
        geo.cylinder([-0.03, -0.02, -0.29], [0.04, -0.06, -0.33], 0.035, 0.01, 4, 1, () => colors.claw, true);
        geo.sphere([0.1, 0.0, -0.25], [0.055, 0.05, 0.05], 6, 4, colors.claw);
        geo.cylinder([0.12, -0.02, -0.29], [0.1, -0.06, -0.33], 0.022, 0.006, 4, 1, () => colors.claw, true);
    });
    for (let i = 0; i < geo.count; i++) {
        if (geo.parts[i * 4] === 0 && geo.positions[i * 3 + 2] < -0.18) {
            const p = [geo.positions[i * 3], geo.positions[i * 3 + 1], geo.positions[i * 3 + 2]];
            const g = grains([geo.colors[i * 4], geo.colors[i * 4 + 1], geo.colors[i * 4 + 2]], p);
            geo.colors[i * 4] = g[0];
            geo.colors[i * 4 + 1] = g[1];
            geo.colors[i * 4 + 2] = g[2];
        }
    }

    // Two pairs of walking legs, reaching forward and out
    const legs = [
        { z: -0.16, yaw: -1.05, thigh: 0.24, shin: 0.34, reach: 0.34, radius: 0.036 },
        { z: -0.08, yaw: -0.55, thigh: 0.26, shin: 0.36, reach: 0.38, radius: 0.036 }
    ];
    legs.forEach((leg, i) => {
        for (const side of [1, -1]) {
            const hip = [side * 0.08, 0.03, leg.z];
            crabLeg(geo, side > 0 ? i : i + 4, hip, side > 0 ? leg.yaw : Math.PI - leg.yaw, { ...leg, ground },
                [colors.body, colors.body, colors.tip, colors.body], [alts.body, alts.body, alts.tip, alts.body]);
        }
    });
    return geo;
};

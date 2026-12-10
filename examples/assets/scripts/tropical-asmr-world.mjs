import {
    ADDRESS_CLAMP_TO_EDGE,
    ADDRESS_REPEAT,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    FILTER_NEAREST,
    FILTER_NEAREST_MIPMAP_NEAREST,
    FloatPacking,
    PIXELFORMAT_R16F,
    PIXELFORMAT_R8,
    PIXELFORMAT_RGBA16F,
    PIXELFORMAT_RGBA32F,
    PIXELFORMAT_RGBA8,
    SHADERLANGUAGE_GLSL,
    Texture,
    math
} from 'playcanvas';

/**
 * @import { AppBase, StandardMaterial } from 'playcanvas';
 */

/**
 * The world the tropical island's scripts share: the shape of the island and of the reef around
 * it, the heightfield they are sampled into, the waves on the sea, and the textures the shaders
 * read all of these from. Everything is made from code, the first time a script asks for it.
 *
 * The island is a volcanic peak ringed by a coastal plain and white beaches. A lagoon a few meters
 * deep surrounds it, dotted with coral heads, and a fringing reef closes the lagoon off from the
 * ocean, which falls away beyond it to the deep. The trade wind blows from the east, so the swell
 * breaks on the reef's windward side, and the west, where the jetty is, lies in the island's lee.
 *
 * Compass directions: north is -z, east is +x.
 */

/** The engine version the shader chunk overrides were written against. */
export const CHUNKS_VERSION = '2.24';

/** The terrain spans this many meters in x and z, centered on the origin. */
export const WORLD_SIZE = 1200;

/** Height samples along each side of the terrain: 2 m apart. */
export const HEIGHT_SAMPLES = 601;

/** Texels along each side of the sea map: 4 m apart. */
const SEA_TEXELS = 301;

/** The sea's mean level. */
export const SEA_LEVEL = 0;

/** The depth of the ocean floor beyond the terrain. */
export const OCEAN_FLOOR = -48;

/** The canopy map spans this many meters in x and z around the island, in this many texels a side. */
export const CANOPY_SIZE = 480;
const CANOPY_TEXELS = 512;

/** The canopy map's heights: meters a step, so a byte reaches 32 m above the ground. */
const CANOPY_STEP = 0.125;

/**
 * The contact map spans this many meters around the eye, in this many texels a side, and is
 * painted again whenever the eye crosses into another cell of this size: so it always reaches at
 * least CONTACT_SIZE / 2 - CONTACT_CELL * 0.71 meters from the eye.
 */
const CONTACT_SIZE = 256;
const CONTACT_TEXELS = 1024;
const CONTACT_CELL = 24;

/** Texels along each side of the tiling noise and ripple textures. */
const NOISE_SIZE = 256;

/** Texels along each side of a caustics frame, and how many frames make the loop. */
const CAUSTICS_SIZE = 128;
const CAUSTICS_FRAMES = 32;

/** How long the caustics take to loop, in seconds. */
export const CAUSTICS_PERIOD = 6;

/** Gravity, for the speed of the waves. */
const GRAVITY = 9.81;

// ---------------------------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------------------------

/**
 * A small, fast, seeded pseudo random number generator (mulberry32).
 *
 * @param {number} seed - The seed.
 * @returns {() => number} A function returning numbers in [0, 1).
 */
export const random = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The gradients of the lattice noise, 256 unit vectors in a shuffled order. */
const GRADIENTS = (() => {
    const rng = random(4242);
    const g = new Float32Array(512);
    for (let i = 0; i < 256; i++) {
        const a = rng() * Math.PI * 2;
        g[i * 2] = Math.cos(a);
        g[i * 2 + 1] = Math.sin(a);
    }
    return g;
})();

/**
 * Hashes a lattice point to one of the 256 gradients.
 *
 * @param {number} ix - The integer x.
 * @param {number} iz - The integer z.
 * @param {number} period - The lattice wraps after this many cells, 0 for no wrapping.
 * @param {number} seed - Picks one of many unrelated lattices.
 * @returns {number} The gradient's index, times two.
 */
const gradientIndex = (ix, iz, period, seed) => {
    if (period) {
        ix = ((ix % period) + period) % period;
        iz = ((iz % period) + period) % period;
    }
    let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) & 255) * 2;
};

/**
 * Gradient noise in two dimensions, about -0.7 to 0.7.
 *
 * @param {number} x - The x coordinate, in lattice cells.
 * @param {number} z - The z coordinate, in lattice cells.
 * @param {number} [period] - The noise repeats after this many cells, 0 for never.
 * @param {number} [seed] - Picks one of many unrelated noises.
 * @returns {number} The noise.
 */
export const noise = (x, z, period = 0, seed = 0) => {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const g00 = gradientIndex(ix, iz, period, seed);
    const g10 = gradientIndex(ix + 1, iz, period, seed);
    const g01 = gradientIndex(ix, iz + 1, period, seed);
    const g11 = gradientIndex(ix + 1, iz + 1, period, seed);
    const n00 = GRADIENTS[g00] * fx + GRADIENTS[g00 + 1] * fz;
    const n10 = GRADIENTS[g10] * (fx - 1) + GRADIENTS[g10 + 1] * fz;
    const n01 = GRADIENTS[g01] * fx + GRADIENTS[g01 + 1] * (fz - 1);
    const n11 = GRADIENTS[g11] * (fx - 1) + GRADIENTS[g11 + 1] * (fz - 1);
    const a = n00 + (n10 - n00) * ux;
    const b = n01 + (n11 - n01) * ux;
    return a + (b - a) * uz;
};

/**
 * Fractal noise: octaves of gradient noise, each twice the frequency and half the amplitude of
 * the one before, turned a little so their lattices never line up.
 *
 * @param {number} x - The x coordinate.
 * @param {number} z - The z coordinate.
 * @param {number} octaves - How many octaves.
 * @returns {number} The noise, about -1 to 1.
 */
export const fbm = (x, z, octaves) => {
    let sum = 0;
    let amplitude = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
        sum += noise(x, z) * amplitude;
        norm += amplitude;
        amplitude *= 0.5;
        const nx = x * 1.6 - z * 1.2 + 17.1;
        z = x * 1.2 + z * 1.6 - 9.3;
        x = nx;
    }
    return (sum / norm) * 1.6;
};

/**
 * Ridged fractal noise, for the mountain: sharp crests between rounded valleys.
 *
 * @param {number} x - The x coordinate.
 * @param {number} z - The z coordinate.
 * @param {number} octaves - How many octaves.
 * @returns {number} The noise, 0 to about 1.
 */
const ridged = (x, z, octaves) => {
    let sum = 0;
    let amplitude = 1;
    let norm = 0;
    let weight = 1;
    for (let i = 0; i < octaves; i++) {
        let n = 1 - Math.abs(noise(x, z) * 1.4);
        n *= n * weight;
        weight = math.clamp(n * 1.5, 0, 1);
        sum += n * amplitude;
        norm += amplitude;
        amplitude *= 0.5;
        const nx = x * 1.6 - z * 1.2 + 5.7;
        z = x * 1.2 + z * 1.6 + 3.1;
        x = nx;
    }
    return sum / norm;
};

/**
 * The smaller of two values, with the corner between them rounded off over k.
 *
 * @param {number} a - One value.
 * @param {number} b - The other.
 * @param {number} k - How far the rounding reaches.
 * @returns {number} The smooth minimum.
 */
const smin = (a, b, k) => {
    const h = math.clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
    return b + (a - b) * h - k * h * (1 - h);
};

/**
 * The difference between two angles, -PI to PI.
 *
 * @param {number} a - One angle, in radians.
 * @param {number} b - The other.
 * @returns {number} The difference.
 */
const angleBetween = (a, b) => {
    let d = (a - b) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
};

// ---------------------------------------------------------------------------------------------
// The island
// ---------------------------------------------------------------------------------------------

/** The bearing, around the island's center, of the cove the jetty stands in: west-southwest. */
const COVE_ANGLE = 2.88;

/** The bearing of the channel through the reef, south of the cove: the boat's way out. */
const CHANNEL_ANGLE = 2.42;

/**
 * The rough circle the beach line follows, and the reef's crest further out: how far each lies
 * from the island's center, and sines of the bearing that vary it, each an amplitude in meters, a
 * number of cycles around the island and an offset.
 */
const SHORE_LINE = { radius: 176, terms: [[19, 2, 0.7], [12, 3, 2.2], [7, 5, 4.1], [4, 9, 1.3], [2.2, 14, 0.2]] };
const REEF_LINE = { radius: 326, terms: [...SHORE_LINE.terms, [14, 3, 1.1], [7, 7, 2.3]] };

/**
 * A line's radius at a bearing: its mean radius plus each of its sines, in order. (A plain loop:
 * the heightfield asks it hundreds of thousands of times as the island is built.)
 *
 * @param {{ radius: number, terms: number[][] }} line - The line.
 * @param {number} angle - The bearing, atan2(z, x).
 * @returns {number} The radius, in meters.
 */
const lineRadius = (line, angle) => {
    const terms = line.terms;
    let r = line.radius;
    for (let i = 0; i < terms.length; i++) {
        const term = terms[i];
        r += term[0] * Math.sin(term[1] * angle + term[2]);
    }
    return r;
};

/**
 * How far the beach line lies from the island's center, by bearing: a rough circle, with a cove
 * bitten out of its western shore.
 *
 * @param {number} angle - The bearing, atan2(z, x).
 * @returns {number} The distance, in meters.
 */
export const shoreRadius = (angle) => {
    const r = lineRadius(SHORE_LINE, angle);
    const cove = angleBetween(angle, COVE_ANGLE) / 0.2;
    return r - 34 * Math.exp(-cove * cove);
};

/**
 * How far the crest of the reef lies from the island's center, by bearing: 150 m off the shore on
 * average, though straight across the cove.
 *
 * @param {number} angle - The bearing, atan2(z, x).
 * @returns {number} The distance, in meters.
 */
export const reefRadius = (angle) => {
    return lineRadius(REEF_LINE, angle);
};

/** The jetty: from a point on the cove's beach, straight out into the lagoon. */
export const JETTY = (() => {
    const r = shoreRadius(COVE_ANGLE);
    const dx = Math.cos(COVE_ANGLE);
    const dz = Math.sin(COVE_ANGLE);
    const startOffset = -9;
    return {
        /** Where it starts, 9 m up the beach. */
        x: dx * (r + startOffset),
        z: dz * (r + startOffset),
        /** The way it points, out to sea. */
        dirX: dx,
        dirZ: dz,
        /** How long its walkway is, and how wide. */
        length: 58,
        width: 2.2,
        /** The T-shaped platform at its end: how far across, and how deep. */
        headWidth: 9,
        headDepth: 4.5,
        /** The height of its deck above the sea. */
        deck: 1.45
    };
})();

/**
 * Where the boat is moored: alongside the jetty's head, on its northern side, its bow pointing out
 * to sea, ready to go.
 */
export const MOORING = (() => {
    const along = JETTY.length + JETTY.headDepth * 0.5 - 1.2;
    // the side of the head, offset by half the boat's beam and a fender's width
    const side = JETTY.headWidth * 0.5 + 1.32;
    const px = -JETTY.dirZ;
    const pz = JETTY.dirX;
    return {
        x: JETTY.x + JETTY.dirX * along + px * side,
        z: JETTY.z + JETTY.dirZ * along + pz * side,
        // the yaw that turns the boat's bow, its -z, out along the jetty
        heading: Math.atan2(-JETTY.dirX, -JETTY.dirZ)
    };
})();

/**
 * The lagoon's floor plan at a point. Off the beaches a shelf of sand and coral runs out a meter
 * or so deep, and drops at its edge to the lagoon floor; out in the lagoon, in places, the floor
 * falls away into deep basins, the drowned valleys of the old volcano. The cove is kept clear of
 * both: there the sand slopes evenly out beneath the jetty.
 *
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number} [angle] - Its bearing, atan2(z, x), if known.
 * @param {number} [r] - Its distance from the island's center, if known.
 * @param {number} [offshore] - How far out from the beach line it is, if known.
 * @param {number} [u] - How far past the reef's crest it is, if known.
 * @returns {{ open: number, shelfEdge: number, basin: number }} How far the point is from the
 * cove, 0 in it to 1; how far from the beach the shelf ends there; and how far into a basin the
 * point lies, 0 to 1.
 */
const lagoonPlan = (x, z, angle = Math.atan2(z, x), r = Math.hypot(x, z), offshore = r - shoreRadius(angle), u = r - reefRadius(angle)) => {
    const open = 1 - Math.exp(-((angleBetween(angle, COVE_ANGLE) / 0.32) ** 2));
    const shelfEdge = 28 + 26 * (fbm(x / 90 + 2.2, z / 90 - 7.1, 2) * 0.5 + 0.5);
    const basin = open * math.smoothstep(shelfEdge + 3, shelfEdge + 16, offshore) * (1 - math.smoothstep(-54, -40, u)) *
        math.smoothstep(-0.05, 0.15, fbm(x / 110 + 5.3, z / 110 - 2.6, 3));
    return { open, shelfEdge, basin };
};

/** The coral heads dotted about the lagoon: x, z, radius, and how near the surface they reach. */
export const BOMMIES = (() => {
    const rng = random(77);
    const list = [];
    // the boat's way from the jetty out through the channel stays clear
    const jettyEnd = { x: JETTY.x + JETTY.dirX * (JETTY.length + 6), z: JETTY.z + JETTY.dirZ * (JETTY.length + 6) };
    const channel = reefRadius(CHANNEL_ANGLE) - 40;
    const gate = { x: Math.cos(CHANNEL_ANGLE) * channel, z: Math.sin(CHANNEL_ANGLE) * channel };
    const clearOfRoute = (x, z) => {
        const ex = gate.x - jettyEnd.x;
        const ez = gate.z - jettyEnd.z;
        const t = math.clamp(((x - jettyEnd.x) * ex + (z - jettyEnd.z) * ez) / (ex * ex + ez * ez), 0, 1);
        return Math.hypot(x - jettyEnd.x - ex * t, z - jettyEnd.z - ez * t) > 28;
    };
    let attempts = 0;
    while (list.length < 34 && attempts++ < 2000) {
        const angle = rng() * Math.PI * 2;
        const inner = shoreRadius(angle) + 45;
        const outer = reefRadius(angle) - 42;
        const r = inner + (outer - inner) * rng();
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        const radius = 4.5 + rng() * 8;
        if (!clearOfRoute(x, z) || lagoonPlan(x, z).basin > 0.15) continue;
        if (list.some(b => Math.hypot(b.x - x, b.z - z) < b.radius + radius + 10)) continue;
        list.push({ x, z, radius, top: -0.7 - rng() * 1.1 });
    }
    // and one close to the jetty, for the first swim
    const nearAlong = JETTY.length * 0.62;
    const nx = JETTY.x + JETTY.dirX * nearAlong + JETTY.dirZ * 14;
    const nz = JETTY.z + JETTY.dirZ * nearAlong - JETTY.dirX * 14;
    list.push({ x: nx, z: nz, radius: 6, top: -1.1 });
    return list;
})();

/** How far from the island's center the coral heads' mounds reach: each to twice its radius. */
const BOMMIES_REACH = Math.max(...BOMMIES.map(b => Math.hypot(b.x, b.z) + b.radius * 2)) + 1;

/**
 * The mountain's main ridge: its crest line, north to south through the summit, and the height
 * of the crest at each of its points, the peaks along it and the saddles between. The summit is
 * the long, high stretch in the middle: a crown of rock, its ends falling away sheer.
 */
const RIDGE = [
    [50, -118, 58],
    [44, -94, 98],
    [34, -62, 90],
    [27, -36, 142],
    [21, -12, 150],
    [15, 14, 100],
    [6, 52, 116],
    [-6, 88, 64],
    [-14, 110, 28]
];

/** How far along the crest line each of its points lies. */
const RIDGE_ALONG = RIDGE.map((p, i) => RIDGE.slice(1, i + 1).reduce((sum, q, j) => sum + Math.hypot(q[0] - RIDGE[j][0], q[1] - RIDGE[j][1]), 0));

/**
 * Where a point lies relative to the mountain's ridge line: how far from it, on which side, how
 * far along it, and how high the crest stands there.
 *
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @returns {{ distance: number, height: number, side: number, along: number, beyond: number }}
 * The distance to the crest line; the crest's height at its nearest point; which side of it the
 * point is on (its distance from the line, negative to the west); how far along the line it
 * is; and how far past either end of it.
 */
const ridgeCrest = (x, z) => {
    let best = Infinity;
    let height = 0;
    let side = 0;
    let along = 0;
    let weights = 0;
    let beyond = 0;
    const last = RIDGE.length - 2;
    for (let i = 0; i <= last; i++) {
        const [ax, az, ah] = RIDGE[i];
        const [bx, bz, bh] = RIDGE[i + 1];
        const ex = bx - ax;
        const ez = bz - az;
        const length = Math.hypot(ex, ez);
        const u = ((x - ax) * ex + (z - az) * ez) / (length * length);
        const t = math.clamp(u, 0, 1);
        const dist = Math.hypot(ax + ex * t - x, az + ez * t - z);
        // how far along: blended between the stretches of the line near the point, so it runs
        // on smoothly round the bends
        const w = Math.exp(-dist / 6);
        along += (RIDGE_ALONG[i] + u * length) * w;
        weights += w;
        if (dist < best) {
            best = dist;
            // the crest rises to each peak in a smooth curve
            height = ah + (bh - ah) * t * t * (3 - 2 * t);
            side = (ex * (z - az) - ez * (x - ax)) / length;
        }
        if (i === 0) beyond = Math.max(beyond, -u * length);
        if (i === last) beyond = Math.max(beyond, (u - 1) * length);
    }
    return { distance: best, height, side, along: along / weights, beyond };
};

/**
 * The height of the land, or of the sea floor, at a point, before it is sampled into the
 * heightfield.
 *
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @returns {number} The height, in meters above the sea's mean level.
 */
export const landHeight = (x, z) => {
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    const shore = shoreRadius(angle);
    const inland = shore - r;

    if (inland >= 0) {
        // The beach rises to a low berm, and behind it the coastal plain rolls gently up to the
        // foot of the mountain
        const beach = 1.9 * Math.pow(math.smoothstep(0, 26, inland), 0.85) + 0.25 * fbm(x / 23, z / 23, 2) * math.smoothstep(4, 20, inland);
        const plain = math.smoothstep(16, 70, inland) * (1.5 + 2.5 * (fbm(x / 60 + 4.1, z / 60 - 2.7, 3) * 0.5 + 0.5));

        // The mountain: the worn rim of an old volcano. A knife edged ridge runs north and south
        // through the summit, a crown of rock, and on to lower peaks; walls fall sheer from the
        // crest, fluted by gullies with sharp ribs between them, onto broad flanks, which spurs
        // and deep valleys run down to the coastal plain. A lower shoulder stands to the south
        // west
        const dx = x - 22;
        const dz = z + 18;
        const d = Math.hypot(dx, dz);
        const ridges = ridged(x / 85 + 3.3, z / 85 - 1.7, 5);
        const crags = ridged(x / 24 - 1.3, z / 24 + 2.9, 4);
        const crest = ridgeCrest(x, z);
        // (the gullies and valleys of one side of the ridge don't line up with the other's, and
        // die away past its ends)
        const facing = math.smoothstep(-10, 10, crest.side);
        const ends = 1 - math.smoothstep(0, 30, crest.beyond);
        const fluteAt = (crest.along + 7 * fbm(x / 27 + 2.1, z / 27 - 4.4, 2)) / 23 + facing * 0.37;
        const flute = Math.abs(Math.cos(Math.PI * fluteAt)) ** 0.6 * (0.6 + 0.4 * math.smoothstep(0, 10, crest.distance)) * ends;
        const crown = 22 * math.smoothstep(122, 146, crest.height);
        const wall = Math.max(crest.distance - crown, 0) + flute * 14;
        const rise = crest.height * (0.86 + 0.18 * ridges);
        const walls = rise * 0.46 * (0.82 + 0.3 * crags) * (1 - math.smoothstep(0, 32, wall));
        // and below the walls, the flanks, steepest at their foot
        const flanks = rise * 0.54 * Math.exp(-Math.max(crest.distance - crown * 0.5 - 20, 0) / 70);
        const knife = walls + flanks;
        const mass = 62 * Math.exp(-Math.pow(d / 118, 1.6));
        let peak = -smin(-knife, -mass * (0.62 + 0.5 * ridges), 10);
        const sx = x + 62;
        const sz = z - 44;
        peak += 30 * Math.exp(-((sx * sx + sz * sz) / (54 * 54))) * (0.7 + 0.4 * ridges);
        const valleyAt = (crest.along + 20 * fbm(x / 70 - 3.3, z / 70 + 6.1, 2)) / 68 + facing * 0.45;
        const valley = (1 - Math.abs(Math.sin(Math.PI * valleyAt))) * math.smoothstep(14, 44, crest.distance) * ends;
        peak *= (1 - 0.28 * valley) * math.smoothstep(22, 95, inland);
        // and the ground beneath the jungle is never level: hummocks and hollows, low banks, and
        // the beds of streams that run only after rain (no finer than the heightfield's 2 m
        // spacing can hold; the shaders add the rest)
        const hummocks = fbm(x / 13 + 7.7, z / 13 - 3.1, 2) * 0.8 + fbm(x / 31 - 2.2, z / 31 + 5.4, 3) * 1.6;
        const gullies = (1 - Math.abs(fbm(x / 47 + 1.9, z / 47 + 8.3, 3))) ** 6 * 2.2;
        const relief = (hummocks * math.smoothstep(14, 46, inland) - gullies * math.smoothstep(34, 70, inland)) * (1 - math.smoothstep(60, 140, peak));
        return beach + plain + peak + relief + fbm(x / 9, z / 9, 2) * 0.35 * math.smoothstep(30, 60, inland);
    }

    // The reef: a ridge whose crest comes up to within half a meter of the surface, with a gentle
    // back slope toward the lagoon and a steep fore slope, cut into spurs and grooves, falling away
    // to the deep. Its crest is rough: no finer than the heightfield's 2 m spacing can hold, or it
    // beats against the grid in a lattice of diamonds (the shaders add the finer lumps).
    const offshore = -inland;
    const reef = reefRadius(angle);
    const u = r - reef;
    let h;
    if (u < 0) {
        // Inside it, the sea floor: the beach runs on down under the water to the shelf off it,
        // and over the shelf's edge to the lagoon's sandy floor, and its basins, up to the reef's
        // back slope
        const plan = lagoonPlan(x, z, angle, r, offshore, u);
        let floorDepth = 3.1 + 0.9 * fbm(x / 70 - 6.2, z / 70 + 1.9, 3) + 0.25 * fbm(x / 13, z / 13, 2);
        const shelfDepth = 1.2 + 0.45 * fbm(x / 31 + 4.4, z / 31 + 0.7, 2);
        floorDepth += (shelfDepth - floorDepth) * plan.open * (1 - math.smoothstep(plan.shelfEdge - 4, plan.shelfEdge + 8, offshore));
        h = -smin(offshore * 0.085, floorDepth, 1.2) - plan.basin * (3.5 + 2.5 * (fbm(x / 40 - 1.1, z / 40 + 3.3, 2) * 0.5 + 0.5));
        const back = -0.45 - 3.7 * (1 - math.smoothstep(-44, -8, u)) - 20 * (1 - math.smoothstep(-58, -42, u)) + fbm(x / 9, z / 9, 1) * 0.35;
        h = Math.max(h, back);
    } else {
        // Beyond it, the fore slope, its roughness gone 80 m down it and its grooves by 90 m
        const fore = -0.45 - 30 * Math.pow(math.smoothstep(2, 30, u), 1.1) - 17 * math.smoothstep(26, 80, u);
        h = fore;
        if (u < 90) {
            const grooves = Math.sin(angle * reef / 3.5 + fbm(x / 40, z / 40, 2) * 3) * math.smoothstep(4, 22, u) * (1 - math.smoothstep(50, 90, u));
            h = fore + fbm(x / 9, z / 9, 1) * 0.45 * (1 - math.smoothstep(30, 80, u)) + grooves * 1.6;
        }
    }

    // The channel the boat leaves the lagoon by: a gap through the reef, four meters deep
    const across = Math.abs(angleBetween(angle, CHANNEL_ANGLE)) * r;
    const gap = 1 - math.smoothstep(13, 26, across);
    if (gap > 0 && u > -70 && u < 40) {
        const depth = -4.6 + fbm(x / 11, z / 11, 2) * 0.5;
        const reach = math.smoothstep(-70, -45, u) * (1 - math.smoothstep(20, 40, u));
        h = Math.min(h, h + (depth - h) * gap * reach);
    }

    // The coral heads rise from the lagoon floor in lumpy mounds
    if (r < BOMMIES_REACH) {
        for (let i = 0; i < BOMMIES.length; i++) {
            const b = BOMMIES[i];
            const bx = x - b.x;
            const bz = z - b.z;
            const d2 = (bx * bx + bz * bz) / (b.radius * b.radius);
            if (d2 < 4) {
                const lump = fbm(x / 3.1 + i, z / 3.1 - i, 3) * 0.35;
                const mound = b.top + lump - Math.pow(d2, 1.2) * 1.6;
                h = Math.max(h, mound);
            }
        }
    }

    return Math.max(h, OCEAN_FLOOR);
};

// ---------------------------------------------------------------------------------------------
// The waves
// ---------------------------------------------------------------------------------------------

/**
 * The waves on the sea, as a sum of Gerstner waves. The swell rolls in from the open ocean on the
 * trade wind and breaks on the reef, so inside the lagoon little of it is left; the wind's chop
 * runs everywhere, calmer in the lagoon's shelter; and along the beaches a slow surge laps up and
 * down the sand. Each wave: its length, height, heading (radians, the way it travels, in the xz
 * plane), steepness (how far its crests lean together: 1 for the circular orbits of a real wave)
 * and which of those groups it belongs to.
 *
 * The same waves move the water's vertices on the GPU and float the boat on the CPU, so the two
 * always agree. GLSL code for them is generated from this table, see wavesGLSL.
 */
const WAVES = [
    { length: 61, height: 0.36, heading: Math.PI + 0.08, steep: 1, group: 'swell' },
    { length: 43, height: 0.24, heading: Math.PI + 0.42, steep: 1, group: 'swell' },
    { length: 29, height: 0.14, heading: Math.PI - 0.37, steep: 1, group: 'swell' },
    { length: 9.7, height: 0.06, heading: Math.PI + 0.22, steep: 0.9, group: 'chop' },
    { length: 6.3, height: 0.042, heading: Math.PI - 0.53, steep: 0.9, group: 'chop' },
    { length: 4.1, height: 0.026, heading: Math.PI + 0.74, steep: 0.9, group: 'chop' },
    { length: 2.6, height: 0.014, heading: Math.PI - 0.12, steep: 0.9, group: 'chop' }
].map((w, i) => {
    const k = (Math.PI * 2) / w.length;
    return {
        ...w,
        k,
        omega: Math.sqrt(GRAVITY * k),
        dirX: Math.cos(w.heading),
        dirZ: Math.sin(w.heading),
        phase: i * 2.17
    };
});

/**
 * The surge that laps the beaches. Each wave runs in over the last few tens of meters of the
 * lagoon and up the sand, quick at first and slowing to a stop, then drains back, slow to start and
 * quicker as it goes. The waves arrive out of step along the shore and each runs up to its own
 * height, so the water's edge scallops and breathes instead of rising and falling all around the
 * island in one smooth contour.
 *
 * length: the surge's wavelength, in meters; period: its period, in seconds; rise: the share of
 * each cycle the uprush takes; trough: how far below the sea's level the backwash draws down;
 * low, high: the least and the most a wave rises above that trough, halved. So the waves reach
 * from 4 to 15 cm above the sea's level: on the beach's gentle slope, 1.5 to 3.5 m up the sand.
 */
export const SWASH = { length: 16, period: 8.5, rise: 0.3, trough: 0.05, low: 0.045, high: 0.1 };

/**
 * How far out of step the surge's waves are along the shore: sines of the bearing, each an
 * amplitude in radians of phase, a number of whole cycles around the island and an offset. Their
 * cycles are some 30 to 85 m long along the beach, and between them they shift a wave's arrival by
 * up to a third of its period.
 */
const SWASH_STEPS = [[1.3, 13, 0.4], [0.8, 23, 2.1], [0.4, 37, 5.0]];

/** The sea map stores the distance to the shore from this far inland (where it is negative). */
export const SHORE_OFFSET = 16;

/** The sea map stores how far a point is past the reef's crest from this far inside it. */
export const REEF_PAST_OFFSET = 64;

/**
 * The surf on the reef. The swell bends around the island as it nears it, so it comes in square
 * to the reef all the way round, though the lee gets only half of it: fewer of its waves break
 * there, and their white water runs less far; none break in the channel. Each crest stands up and
 * breaks on the reef's front, where the water shoals to a meter or so; its white water runs in
 * over the reef flat behind as a bore, slowing as it goes and spending itself, and leaves foam
 * that tears apart and fades. A crest reaches the reef first at its windward point and sweeps
 * along it to either side, out of step from place to place; the bigger waves come in sets, and
 * break in some places and not others.
 *
 * breakAt: how far past the reef's crest the waves break, in meters; height: how tall the biggest
 * stand as they break; bore: how fast their white water first runs in, in meters a second; reach:
 * how far in the biggest's runs; lip: how long, in seconds, the white of a breaking crest lasts on
 * its face; roll: how long its roller lasts as it runs in; foam: how long the foam it leaves
 * lasts; steps: how far out of step the waves come along the reef, as sines of the bearing: an
 * amplitude, in cycles, a number of cycles around the island, and an offset.
 */
const REEF_SURF = {
    breakAt: 5,
    height: 1.1,
    bore: 3.4,
    reach: 18,
    lip: 1.6,
    roll: 3,
    foam: 5,
    steps: [[0.35, 9, 0.4], [0.25, 23, 1.7], [0.15, 47, 4.1]]
};

/**
 * The strip of the sea along the reef that the breakers stand up in: from this far out beyond
 * where they break to this far in behind, in meters. The sea's grid is too coarse out there to
 * shape a wave, so the strip has a fine grid of its own, and the rest of the sea leaves a hole
 * for it (see NoonWater).
 */
export const REEF_BAND = { outside: 18, inside: 26 };

/**
 * How far down the skirts hang under the ends of the strip's pieces, in meters, which hide the
 * cracks between pieces drawn at different grids (see NoonWater).
 */
export const BAND_SKIRT = 1.5;

/**
 * How far from the island's center the waves break along a bearing, and so where the strip the
 * breakers stand in is laid (see REEF_BAND).
 *
 * @param {number} angle - The bearing, atan2(z, x).
 * @returns {number} The radius, in meters.
 */
export const breakRadius = angle => reefRadius(angle) + REEF_SURF.breakAt;

/**
 * GLSL for the breakers on the reef, see REEF_SURF, which both the water's shaders share:
 * islandBreaker(xz, time, slope, peak) gives the height of the water a breaking wave lifts at a
 * point, above the sea's level; through slope, how much it rises for each meter in toward the
 * island; and through peak, how tall the wave it is part of stands, so a point's share of that
 * says how near its top it is.
 * Each crest slows as it shoals on the reef's front and stands up, taller and steeper in front,
 * until it breaks; then its white water runs in over the reef flat as a bore, low and steep
 * fronted, its back drawn out behind it, and spends itself.
 *
 * @returns {string} The GLSL.
 */
export const breakerGLSL = () => {
    const f = (n) => n.toFixed(6);
    const main = WAVES[0];
    const swell = `vec2(${f(main.dirX)}, ${f(main.dirZ)})`;
    const period = (Math.PI * 2) / main.omega;
    const s = REEF_SURF;
    const b = REEF_BAND;
    const sines = (terms) => terms.map(([a, n, o]) => `${f(a)} * sin(${f(n)} * angle + ${f(o)})`).join(' + ');
    return /* glsl */ `
    // how far the reef's crest lies from the island's center, by bearing (see reefRadius)
    float islandReefRadius(float angle) {
        return ${f(REEF_LINE.radius)} + ${sines(REEF_LINE.terms)};
    }

    // and where the waves break (see breakRadius)
    float islandBreakRadius(float angle) {
        return islandReefRadius(angle) + ${f(s.breakAt)};
    }

    // how much of the swell breaks on the reef along a bearing (xz, a point on it, a unit vector):
    // all of it on the windward side, half in the lee, none in the channel
    float islandSurfShare(vec2 bearing, float r) {
        float share = 0.5 + 0.5 * smoothstep(-0.6, 0.6, -dot(${swell}, bearing));
        vec2 channel = vec2(${f(Math.cos(CHANNEL_ANGLE))}, ${f(Math.sin(CHANNEL_ANGLE))});
        float across = abs(bearing.x * channel.y - bearing.y * channel.x) * r;
        return share * (1.0 - step(0.0, dot(bearing, channel)) * (1.0 - smoothstep(13.0, 30.0, across)));
    }

    // how hard a wave breaks, by its number and the bearing, 0 to 1: the bigger ones come in sets,
    // and break harder in some places than others, and in the lee fewer break at all
    float islandSurfBreaks(float wave, float angle, float share) {
        float size = 0.5 + 0.22 * sin(wave * 0.61 + angle * 6.0 + 0.3) + 0.18 * sin(wave * 1.97 + angle * 17.0 + 2.6) +
            0.1 * sin(wave * 3.13 + angle * 41.0 + 5.2);
        return smoothstep(0.3, 0.7, size - (1.0 - share) * 0.5);
    }

    // the swell's phase where the waves break along a bearing, at breakPoint, in cycles: it
    // counts up by one as each breaks there
    float islandBreakPhase(vec2 breakPoint, float angle, float time) {
        return (${f(main.omega)} * time - ${f(main.k)} * dot(${swell}, breakPoint) - ${f(main.phase)}) * ${f(1 / (Math.PI * 2))} + ${sines(s.steps)};
    }

    // which wave broke last at a phase (see islandBreakPhase), and how long ago, in seconds
    vec2 islandPhaseTiming(float cycles) {
        float last = floor(cycles);
        return vec2(last, (cycles - last) * ${f(period)});
    }

    // what the breakers along a bearing (a unit vector, at an angle) go by, time seconds in: x, its
    // angle; y, how far from the island's center its waves break; z, the share of the swell that
    // breaks there; w, the swell's phase there. All of it changes smoothly along the reef, so the
    // strip along it works it out at its points and shares it out between them over its pixels
    vec4 islandBreakerBearing(vec2 bearing, float angle, float time) {
        float radius = islandBreakRadius(angle);
        return vec4(angle, radius, islandSurfShare(bearing, radius), islandBreakPhase(bearing * radius, angle, time));
    }

    // how far in a wave's white water runs, by how hard it broke and the share of the swell
    float islandBoreReach(float breaks, float share) {
        return mix(0.35, 1.0, breaks) * mix(0.6, 1.0, share) * ${f(s.reach)};
    }

    // how far in it has run, age seconds after the wave broke: quickly at first, then slowing
    float islandBoreFront(float age, float reach) {
        return reach * (1.0 - exp(-age * ${f(s.bore)} / reach));
    }

    // how tall a wave stands as it breaks
    float islandBreakerHeight(float breaks, float share) {
        return ${f(s.height)} * mix(0.45, 1.0, breaks) * mix(0.65, 1.0, share);
    }

    // a hump of water, of a height, with its top x meters behind a point, w0 wide behind and w1 in
    // front: adds its height to h, and to dh its slope, and keeps the taller's height in peak
    void islandHump(float x, float height, float w0, float w1, inout float h, inout float dh, inout float peak) {
        float w = x < 0.0 ? w0 : w1;
        float g = height * exp(-0.5 * x * x / (w * w));
        h += g;
        dh -= g * x / (w * w);
        peak = g > 0.5 * h ? height : peak;
    }

    // the two waves the breakers along a bearing are made of (see islandBreakerBearing): the next,
    // on its way in, which slows as the water shoals and stands up until it breaks, and the last,
    // broken, its white water running in as a bore and spending itself. Gives how far in from the
    // break their tops are (x the next's, y the last's) through tops, and how tall they stand
    // through heights; returns the seconds until the next breaks, and since the last did
    vec2 islandBreakerWaves(vec4 along, out vec2 tops, out vec2 heights) {
        vec2 timing = islandPhaseTiming(along.w);
        float to = ${f(period)} - timing.y;
        float age = timing.y;
        float breaks = islandSurfBreaks(timing.x, along.x, along.z);
        tops = vec2(-min(to * ${f(s.bore)}, 12.0), islandBoreFront(age, islandBoreReach(breaks, along.z)));
        heights = vec2(
            islandBreakerHeight(islandSurfBreaks(timing.x + 1.0, along.x, along.z), along.z) * exp(-to * ${f(1 / 0.9)}),
            islandBreakerHeight(breaks, along.z) * (0.4 + 0.6 * exp(-age * ${f(1 / 0.35)})) * exp(-age * 0.5) * (1.0 - smoothstep(4.0, ${f(period - 0.05)}, age))
        );
        return vec2(to, age);
    }

    // where the strip's rows crowd along a bearing (see NoonWater), in meters in from the break:
    // about the top of whichever of its two waves stands taller, sliding from the last to the next
    // as one dies and the other rises
    float islandBreakerFocus(vec4 along) {
        vec2 tops;
        vec2 heights;
        islandBreakerWaves(along, tops, heights);
        vec2 weights = heights * heights * along.z * along.z;
        return (dot(weights, tops) + 4e-4) / (weights.x + weights.y + 1e-4);
    }

    // islandBreaker, given what its bearing goes by (see islandBreakerBearing)
    float islandBreakerAlong(vec2 xz, vec4 along, out float slope, out float peak) {
        slope = 0.0;
        peak = 1.0;
        if (along.z <= 0.0) {
            return 0.0;
        }
        float behind = along.y - length(xz);
        // (none toward the strip's edges, where it meets the rest of the sea)
        float window = smoothstep(${f(-b.outside + 1)}, ${f(-b.outside + 5)}, behind) * (1.0 - smoothstep(${f(b.inside - 5)}, ${f(b.inside - 1)}, behind));
        if (window <= 0.0) {
            return 0.0;
        }
        vec2 tops;
        vec2 heights;
        vec2 timing = islandBreakerWaves(along, tops, heights);
        float h = 0.0;
        float dh = 0.0;
        // the next stands taller and steeper in front as it comes; the last's bore is low and
        // steep fronted, its back drawn out as it goes
        islandHump(behind - tops.x, heights.x, 3.5, mix(0.6, 2.5, 1.0 - exp(-timing.x * ${f(1 / 0.8)})), h, dh, peak);
        islandHump(behind - tops.y, heights.y, mix(3.5, 7.0, 1.0 - exp(-timing.y)), 0.6, h, dh, peak);
        slope = dh * window;
        return h * window;
    }

    float islandBreaker(vec2 xz, float time, out float slope, out float peak) {
        vec2 bearing = xz / max(length(xz), 1.0);
        return islandBreakerAlong(xz, islandBreakerBearing(bearing, atan(xz.y, xz.x), time), slope, peak);
    }
    `;
};

/**
 * GLSL for the surf on the reef, see REEF_SURF: islandReefSurf(xz, time, lace, footprint) gives
 * how white the water is at a point, with `lace` a noise, 0 to 1, that the foam left behind tears
 * apart along, faded to 0.5 where it is finer than a pixel, and `footprint` the width of a pixel
 * on the water there. Worth calling only near the reef's crest: where the sea map's y is from -30
 * to 14. Needs breakerGLSL's functions.
 *
 * @returns {string} The GLSL.
 */
export const reefSurfGLSL = () => {
    const f = (n) => n.toFixed(6);
    const period = (Math.PI * 2) / WAVES[0].omega;
    const s = REEF_SURF;
    return /* glsl */ `
    // islandReefSurf, given what its bearing goes by (see islandBreakerBearing)
    float islandReefSurfAlong(vec2 xz, vec4 along, float lace, float footprint) {
        float share = along.z;
        if (share <= 0.0) {
            return 0.0;
        }
        float angle = along.x;
        // how far in over the reef from where the waves break, negative on their way in (worked
        // out here, as the sea map's is too coarse for the white water's edges)
        float behind = along.y - length(xz);
        // which wave broke here last, and how long ago
        vec2 timing = islandPhaseTiming(along.w);
        float last = timing.x;
        float since = timing.y;
        // (lines finer than a pixel are spread over it, so they never break into steps; far off,
        // where the lace is finer than a pixel, the foam is drawn as the share of it still there)
        float spread = footprint * footprint;
        float far = smoothstep(0.2, 1.5, footprint);
        float edge = 0.06 + footprint * 0.15 + far * 0.3;
        float white = 0.0;
        // that wave and the two before it, whose foam may still be there
        for (int i = 0; i < 3; i++) {
            float wave = last - float(i);
            float age = since + float(i) * ${f(period)};
            float breaks = islandSurfBreaks(wave, angle, share);
            // (the white comes as the crest pitches over, not all at once)
            float onset = smoothstep(0.0, 0.35, age);
            // the crest pitching over, white on its face for a moment at the break
            float lip = exp(-age * ${f(1 / s.lip)}) * exp(-behind * behind / (2.5 + spread)) * sqrt(sqrt(2.5 / (2.5 + spread)));
            // its white water running in, slowing: a roller at the bore's front, brightest as it
            // breaks and spending itself as it runs
            float reach = islandBoreReach(breaks, share);
            float front = islandBoreFront(age, reach);
            float wash = 0.0;
            // (its front is ragged)
            float ragged = behind + (lace - 0.5) * 3.0;
            if (ragged > -1.5 - footprint && ragged < front + 0.6 + footprint) {
                float roller = smoothstep(front + 0.6 + footprint, front - 0.6 - footprint, ragged) * exp(-max(front - ragged, 0.0) * 0.35) * exp(-age * ${f(1 / s.roll)});
                roller *= mix(0.6, 1.0, smoothstep(0.25, 0.6, lace));
                // and the foam it leaves, as much as the roller had in it as it passed: as it ages
                // it tears apart into patches, fewer and smaller, until it is gone
                float passed = -reach / ${f(s.bore)} * log(max(1.0 - max(behind, 0.0) / reach, 1e-3));
                float left = max(age - passed, 0.0);
                float spent = exp(-passed * ${f(1 / (s.roll * 1.7))});
                float tear = 1.0 - 0.85 * exp(-left * ${f(1 / s.foam)}) * spent;
                float foam = smoothstep(tear - edge, tear + edge, lace);
                // (none seaward of the break)
                wash = max(roller, foam) * smoothstep(-1.5 - footprint, 0.0, ragged);
            }
            white = 1.0 - (1.0 - white) * (1.0 - mix(0.15, 1.0, breaks) * onset * max(lip, wash));
        }
        return white * smoothstep(0.0, 0.25, share);
    }

    float islandReefSurf(vec2 xz, float time, float lace, float footprint) {
        vec2 bearing = xz / max(length(xz), 1.0);
        return islandReefSurfAlong(xz, islandBreakerBearing(bearing, atan(xz.y, xz.x), time), lace, footprint);
    }
    `;
};

/**
 * GLSL for the surge on the beaches, see SWASH: the water's two shaders move its surface by it and
 * foam its edge, and the terrain's wets the sand it uncovers.
 *
 * @returns {string} The GLSL.
 */
export const swashGLSL = () => {
    const f = (n) => n.toFixed(6);
    const steps = SWASH_STEPS.map(([a, n, o]) => `${f(a)} * sin(${f(n)} * angle + ${f(o)})`).join(' + ');
    return /* glsl */ `
    // the surge's share at a point: it dies away offshore, and on land above its reach
    float islandSurgeShare(float shore, float depth) {
        return (1.0 - smoothstep(14.0, 46.0, shore)) * smoothstep(-1.2, -0.6, depth);
    }

    // how high one of the surge's waves runs, by its number and the bearing: half its rise above
    // the trough. The bigger ones come in sets.
    float islandSwashReach(float wave, float angle) {
        float s = 0.5 + 0.25 * sin(wave * 0.73 + angle * 5.0 + 0.9) + 0.25 * sin(wave * 2.39 + angle * 13.0 + 1.1);
        return mix(${f(SWASH.low)}, ${f(SWASH.high)}, s);
    }

    // the surge at a point: x, how far through its cycle it is there, from 0 as a wave's front
    // arrives to 1 as its backwash ends; y, how high this wave runs; z, how high the one before ran
    vec3 islandSwash(vec2 xz, float shore, float time) {
        float angle = atan(xz.y, xz.x);
        float th = (${f((Math.PI * 2) / SWASH.length)} * shore + ${f((Math.PI * 2) / SWASH.period)} * time + ${steps}) * ${f(1 / (Math.PI * 2))};
        float wave = floor(th);
        return vec3(th - wave, islandSwashReach(wave, angle), islandSwashReach(wave - 1.0, angle));
    }

    // the surge's shape through its cycle, from -1 at its trough to 1 at its crest
    float islandSwashShape(float p) {
        float q = p < ${f(SWASH.rise)} ? 1.0 - p * ${f(1 / SWASH.rise)} : (p - ${f(SWASH.rise)}) * ${f(1 / (1 - SWASH.rise))};
        return 1.0 - 2.0 * q * q;
    }

    // the level the surge brings the water to, from the sea's own, at a point of its cycle
    float islandSwashLevel(float p, float reach) {
        return reach * (islandSwashShape(p) + 1.0) - ${f(SWASH.trough)};
    }

    // the point of a wave's cycle where its backwash drains below a height (from the sea's level)
    // it had risen above
    float islandSwashDrained(float height, float reach) {
        float w = (height + ${f(SWASH.trough)}) / reach - 1.0;
        return ${f(SWASH.rise)} + sqrt(clamp(0.5 - 0.5 * w, 0.0, 1.0)) * ${f(1 - SWASH.rise)};
    }
    `;
};

/**
 * GLSL for the waves: islandWaves(xz, time, sea, footprint) returns the displacement at a point,
 * and islandWaveNormal(...) the normal. `sea` is the sea map's texel there: x, the swell's share
 * (1 on the ocean, a few percent in the lagoon); y, how far past the reef's crest; z, the distance to the
 * shore, negative inland; w, the water's depth. Waves shorter than about four times the footprint
 * (the distance between vertices, or the width of a pixel on the water) are faded out, so they
 * never alias.
 *
 * @returns {string} The GLSL.
 */
export const wavesGLSL = () => {
    const terms = WAVES.map((w) => {
        const amp = w.group === 'swell' ? 'swellAmp' : 'chopAmp';
        const f = (n) => n.toFixed(6);
        return /* glsl */ `
        {
            vec2 dir = vec2(${f(w.dirX)}, ${f(w.dirZ)});
            float keep = 1.0 - smoothstep(0.12, 0.3, footprint * ${f(1 / w.length)});
            float a = ${f(w.height * 0.5)} * ${amp} * keep;
            float th = ${f(w.k)} * dot(dir, xz) - ${f(w.omega)} * time + ${f(w.phase)};
            float c = cos(th);
            float s = sin(th);
            d += vec3(dir.x * ${f(w.steep)} * a * c, a * s, dir.y * ${f(w.steep)} * a * c);
            n += vec3(dir.x * ${f(w.k)} * a * c, ${f(w.steep * w.k)} * a * s, dir.y * ${f(w.k)} * a * c);
        }`;
    }).join('');
    return /* glsl */ `
    ${swashGLSL()}

    // the shares of the swell and the chop at a point: the swell is all but gone inside the reef
    // and dies away in the shallows, the chop is gentler in the lagoon and over the sand
    void islandWaveShares(vec4 sea, out float swellAmp, out float chopAmp, out float surgeAmp) {
        float depth = max(sea.w, 0.0);
        swellAmp = sea.x * smoothstep(0.2, 5.0, depth);
        chopAmp = mix(0.45, 1.0, sea.x) * smoothstep(0.0, 1.6, depth);
        surgeAmp = islandSurgeShare(sea.z, sea.w);
    }

    // the displacement of the surface at xz, and through n the sums its normal is made of: the
    // normal is normalize(vec3(-n.x, 1.0 - n.y, -n.z))
    vec3 islandWaves(vec2 xz, float time, vec4 sea, float footprint, out vec3 n) {
        float swellAmp;
        float chopAmp;
        float surgeAmp;
        islandWaveShares(sea, swellAmp, chopAmp, surgeAmp);
        vec3 d = vec3(0.0);
        n = vec3(0.0);
        ${terms}
        // the surge runs in toward the beach, up and down the sand
        if (surgeAmp > 0.0) {
            vec3 swash = islandSwash(xz, sea.z, time);
            d.y += surgeAmp * islandSwashLevel(swash.x, swash.y);
        }
        return d;
    }
    `;
};

/**
 * Samples the sea map on the CPU, as the shaders do: bilinearly, clamped to its edges.
 *
 * @param {Island} island - The island.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {Float32Array} out - Receives the four channels: swell share, distance past the reef's crest, shore distance
 * (negative inland), depth.
 * @returns {Float32Array} The output.
 */
export const sampleSea = (island, x, z, out) => {
    const { seaData, seaOrigin, seaSpacing } = island;
    const n = SEA_TEXELS;
    const gx = math.clamp((x - seaOrigin) / seaSpacing - 0.5, 0, n - 1.001);
    const gz = math.clamp((z - seaOrigin) / seaSpacing - 0.5, 0, n - 1.001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    for (let c = 0; c < 4; c++) {
        const k = (j * n + i) * 4 + c;
        const a = seaData[k] + (seaData[k + 4] - seaData[k]) * fx;
        const b = seaData[k + n * 4] + (seaData[k + n * 4 + 4] - seaData[k + n * 4]) * fx;
        out[c] = a + (b - a) * fz;
    }
    return out;
};

const _sea = new Float32Array(4);

/**
 * How high one of the surge's waves runs, as the shaders' islandSwashReach.
 *
 * @param {number} wave - The wave's number.
 * @param {number} angle - The bearing, atan2(z, x).
 * @returns {number} Half its rise above the trough, in meters.
 */
export const swashReach = (wave, angle) => {
    const s = 0.5 + 0.25 * Math.sin(wave * 0.73 + angle * 5 + 0.9) + 0.25 * Math.sin(wave * 2.39 + angle * 13 + 1.1);
    return SWASH.low + (SWASH.high - SWASH.low) * s;
};

/**
 * Where the surge is in its cycles at a point, as the shaders' islandSwash: the whole part is the
 * wave's number, the rest how far through it the surge is, from 0 as its front arrives.
 *
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number} shore - The distance to the shore, negative inland.
 * @param {number} time - The sea's clock, in seconds.
 * @returns {number} The cycles.
 */
export const swashCycles = (x, z, shore, time) => {
    const angle = Math.atan2(z, x);
    let th = (Math.PI * 2 / SWASH.length) * shore + (Math.PI * 2 / SWASH.period) * time;
    for (const [a, n, o] of SWASH_STEPS) th += a * Math.sin(n * angle + o);
    return th / (Math.PI * 2);
};

/**
 * The surge's shape through its cycle, as the shaders' islandSwashShape.
 *
 * @param {number} p - How far through its cycle it is, from 0 to 1.
 * @returns {number} From -1 at its trough to 1 at its crest.
 */
const swashShape = (p) => {
    const q = p < SWASH.rise ? 1 - p / SWASH.rise : (p - SWASH.rise) / (1 - SWASH.rise);
    return 1 - 2 * q * q;
};

/**
 * The height of the sea's surface at a point and time, as the water's vertex shader moves it,
 * ignoring the small sideways motion of the Gerstner waves.
 *
 * @param {Island} island - The island.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number} time - The sea's clock, in seconds.
 * @returns {number} The height.
 */
export const waveHeight = (island, x, z, time) => {
    const sea = sampleSea(island, x, z, _sea);
    const depth = Math.max(sea[3], 0);
    const swellAmp = sea[0] * math.smoothstep(0.2, 5, depth);
    const chopAmp = (0.45 + 0.55 * sea[0]) * math.smoothstep(0, 1.6, depth);
    const surgeAmp = (1 - math.smoothstep(14, 46, sea[2])) * math.smoothstep(-1.2, -0.6, sea[3]);
    let h = SEA_LEVEL;
    for (let i = 0; i < WAVES.length; i++) {
        const w = WAVES[i];
        const a = w.height * 0.5 * (w.group === 'swell' ? swellAmp : chopAmp);
        h += a * Math.sin(w.k * (w.dirX * x + w.dirZ * z) - w.omega * time + w.phase);
    }
    if (surgeAmp > 0) {
        const cycles = swashCycles(x, z, sea[2], time);
        const wave = Math.floor(cycles);
        const reach = swashReach(wave, Math.atan2(z, x));
        h += surgeAmp * (reach * (swashShape(cycles - wave) + 1) - SWASH.trough);
    }
    return h;
};

/**
 * How fast the water runs past a point that stands still in it, as a pile feels it: its velocity
 * across the sea there, from the same waves' orbits as waveHeight (each wave's water swinging to
 * and fro along its heading as it rises and falls) and the surge running up the beach and back, at
 * about the speed of a wave in water a meter deep.
 *
 * @param {Island} island - The island.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number} time - The sea's clock, in seconds.
 * @param {number[]|Float32Array} out - Receives the velocity's x and z.
 * @returns {number[]|Float32Array} The output.
 */
export const waveFlow = (island, x, z, time, out) => {
    const sea = sampleSea(island, x, z, _sea);
    const depth = Math.max(sea[3], 0);
    const swellAmp = sea[0] * math.smoothstep(0.2, 5, depth);
    const chopAmp = (0.45 + 0.55 * sea[0]) * math.smoothstep(0, 1.6, depth);
    const surgeAmp = (1 - math.smoothstep(14, 46, sea[2])) * math.smoothstep(-1.2, -0.6, sea[3]);
    let ux = 0;
    let uz = 0;
    for (let i = 0; i < WAVES.length; i++) {
        const w = WAVES[i];
        const a = w.height * 0.5 * (w.group === 'swell' ? swellAmp : chopAmp);
        const speed = w.steep * a * w.omega * Math.sin(w.k * (w.dirX * x + w.dirZ * z) - w.omega * time + w.phase);
        ux += w.dirX * speed;
        uz += w.dirZ * speed;
    }
    if (surgeAmp > 0) {
        // as the surge's level rises the water runs up toward the island; as it falls, back down
        const cycles = swashCycles(x, z, sea[2], time);
        const wave = Math.floor(cycles);
        const p = cycles - wave;
        const q = p < SWASH.rise ? 1 - p / SWASH.rise : (p - SWASH.rise) / (1 - SWASH.rise);
        const dq = p < SWASH.rise ? -1 / SWASH.rise : 1 / (1 - SWASH.rise);
        const rising = swashReach(wave, Math.atan2(z, x)) * -4 * q * dq / SWASH.period;
        const r = Math.hypot(x, z) || 1;
        ux -= (x / r) * surgeAmp * rising * 3.1;
        uz -= (z / r) * surgeAmp * rising * 3.1;
    }
    out[0] = ux;
    out[1] = uz;
    return out;
};

// ---------------------------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------------------------

/**
 * Tiling noise: four independent channels of fractal noise that repeat seamlessly.
 *
 * @returns {Uint8Array} The texels, RGBA.
 */
const makeNoise = () => {
    const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
    for (let c = 0; c < 4; c++) {
        for (let y = 0; y < NOISE_SIZE; y++) {
            for (let x = 0; x < NOISE_SIZE; x++) {
                let sum = 0;
                let amplitude = 0.5;
                for (let o = 0, period = 4; o < 5; o++, period *= 2) {
                    const s = period / NOISE_SIZE;
                    sum += noise(x * s, y * s, period, c * 5 + o + 1) * amplitude;
                    amplitude *= 0.5;
                }
                data[(y * NOISE_SIZE + x) * 4 + c] = math.clamp(Math.round((sum * 1.25 + 0.5) * 255), 0, 255);
            }
        }
    }
    return data;
};

/** The way the trade wind blows, from the east-northeast. */
export const WIND = [-0.96, 0.28];

/**
 * The ripples' two fields, each a tiling sum of little waves (see makeRippleWaves): the size of
 * the tile it repeats over, in meters; the way its waves run across the tile, which is downwind
 * as the water lays the tile on the sea (the second turned, see waterFragmentGLSL); how many
 * cycles across the tile its longest and shortest waves make; and how far, in radians, they fan
 * out either side of the wind.
 */
const RIPPLE_FIELDS = [
    { tile: 9, toward: WIND, cycles: [2, 15], fan: 0.75 },
    { tile: 3.7, toward: [-0.6, 0.8], cycles: [2.5, 24], fan: 1.1 }
];

/** How many little waves make each ripple field. */
export const RIPPLE_WAVES = 48;

/** Texels along each side of the ripple map. */
export const RIPPLE_TEXELS = NOISE_SIZE;

/**
 * Texels along each side of the wake map, into which a walker wading has its wake drawn around it
 * each frame (see NoonWalk), and how far the map reaches, in meters: 2 cm a texel, four to the
 * wake's shortest ripples.
 */
export const WAKE_TEXELS = 512;
export const WAKE_SIZE = WAKE_TEXELS * 0.02;

/**
 * The little waves the ripple fields are made of, for the ripple map to be drawn from every frame
 * (see rippleGLSL). Each runs across its tile a whole number of cycles, so the field tiles, and
 * mostly downwind, fanning out to either side. Each runs at its own speed, as ripples on water do:
 * gravity and the water's surface tension set it by its length (about 0.4 m/s for a 10 cm ripple,
 * 1.25 m/s for a meter long one, 2.6 m/s for 4.5 m), so the longer overtake the shorter, and the
 * pattern changes as it goes rather than sliding as one.
 *
 * @returns {{ waves: Float32Array, phases: Float64Array, turns: Float64Array }} Per wave: its
 * cycles across the tile (x, y), its slope's share of the texel (z) and, filled in each frame, its
 * phase (w); its phase at the start; and how fast its phase turns, in radians a second.
 */
export const makeRippleWaves = () => {
    const rng = random(9001);
    const count = RIPPLE_FIELDS.length * RIPPLE_WAVES;
    const waves = new Float32Array(count * 4);
    const phases = new Float64Array(count);
    const turns = new Float64Array(count);
    RIPPLE_FIELDS.forEach((field, f) => {
        const heading = Math.atan2(field.toward[1], field.toward[0]);
        const taken = new Set();
        const list = [];
        while (list.length < RIPPLE_WAVES) {
            const cycles = field.cycles[0] + rng() * (field.cycles[1] - field.cycles[0]);
            const angle = heading + (rng() * 2 - 1) * field.fan;
            const kx = Math.round(cycles * Math.cos(angle));
            const ky = Math.round(cycles * Math.sin(angle));
            if ((kx === 0 && ky === 0) || taken.has(`${kx},${ky}`)) continue;
            taken.add(`${kx},${ky}`);
            const k = Math.hypot(kx, ky);
            // capillary-gravity waves: omega^2 = g k + (sigma / rho) k^3, k in radians a meter
            const perMeter = Math.PI * 2 * k / field.tile;
            const omega = Math.sqrt(9.81 * perMeter + 7.28e-5 * perMeter * perMeter * perMeter);
            list.push({ kx, ky, amp: 1 / Math.pow(k, 1.6), omega, phase: rng() * Math.PI * 2 });
        }
        // the slopes, across the tile, scaled so the steepest are near the texel's ends
        let sx = 0;
        let sy = 0;
        for (const w of list) {
            sx += (w.amp * Math.PI * 2 * w.kx) ** 2 * 0.5;
            sy += (w.amp * Math.PI * 2 * w.ky) ** 2 * 0.5;
        }
        const scale = 1 / (3.5 * Math.sqrt(Math.max(sx, sy)));
        list.forEach((w, i) => {
            const j = f * RIPPLE_WAVES + i;
            waves[j * 4] = w.kx;
            waves[j * 4 + 1] = w.ky;
            waves[j * 4 + 2] = w.amp * Math.PI * 2 * scale * 0.5;
            phases[j] = w.phase;
            turns[j] = w.omega;
        });
    });
    return { waves, phases, turns };
};

/**
 * The caustics the sunlit waves throw on the sea floor, as a loop of frames: a tiling wave surface
 * whose waves all complete whole cycles in the loop's time, through which a grid of photons is
 * refracted onto a floor beneath. Where the waves focus the photons, the floor is bright. Each
 * frame's density is stored as a quarter of its value, so the mean is 0.25 and four times the mean
 * still fits.
 *
 * @returns {Uint8Array} The frames, one after another, one byte a texel.
 */
const makeCaustics = () => {
    const N = CAUSTICS_SIZE;
    const rng = random(1234);
    const waves = [];
    for (let i = 0; i < 22; i++) {
        let kx = 0;
        let ky = 0;
        while (kx === 0 && ky === 0) {
            kx = Math.round((rng() - 0.5) * 12);
            ky = Math.round((rng() - 0.5) * 12);
        }
        const k = Math.hypot(kx, ky);
        // whole cycles per loop, roughly following deep water's dispersion
        const cycles = Math.max(1, Math.round(Math.sqrt(k) * 1.1)) * (rng() < 0.5 ? 1 : -1);
        waves.push({ kx, ky, amp: 1 / Math.pow(k, 1.9), cycles, phase: rng() * Math.PI * 2 });
    }
    const photons = 2;
    const P = N * photons;
    const W = waves.length;
    const frames = new Uint8Array(N * N * CAUSTICS_FRAMES);
    const density = new Float32Array(N * N);
    const blurred = new Float32Array(N * N);
    // how far a photon is bent per unit of slope: sets how sharply the caustics focus
    const bend = 0.055;
    // Each wave's phase is its part along u, the same in every frame, plus its part along v with
    // the time, the same along a row: the cosine of their sum is cos u cos v - sin u sin v, from
    // tables of each part, rather than a cosine for every wave at every photon
    const cosU = new Float64Array(P * W);
    const sinU = new Float64Array(P * W);
    for (let px = 0; px < P; px++) {
        const u = (px + 0.5) / P;
        for (let i = 0; i < W; i++) {
            const angle = Math.PI * 2 * waves[i].kx * u;
            cosU[px * W + i] = Math.cos(angle);
            sinU[px * W + i] = Math.sin(angle);
        }
    }
    const rowXc = new Float64Array(W);
    const rowXs = new Float64Array(W);
    const rowYc = new Float64Array(W);
    const rowYs = new Float64Array(W);
    // a photon, from its place in the grid, lands where its slopes bend it to
    const deposit = (px, v, sx, sy) => {
        const u = (px + 0.5) / P;
        // where it lands, in texels, wrapping around the tile
        const lx = (u - sx * bend) * N - 0.5;
        const ly = (v - sy * bend) * N - 0.5;
        const ix = Math.floor(lx);
        const iy = Math.floor(ly);
        const fx = lx - ix;
        const fy = ly - iy;
        const x0 = ((ix % N) + N) % N;
        const y0 = ((iy % N) + N) % N;
        const x1 = (x0 + 1) % N;
        const y1 = (y0 + 1) % N;
        density[y0 * N + x0] += (1 - fx) * (1 - fy);
        density[y0 * N + x1] += fx * (1 - fy);
        density[y1 * N + x0] += (1 - fx) * fy;
        density[y1 * N + x1] += fx * fy;
    };
    for (let f = 0; f < CAUSTICS_FRAMES; f++) {
        const t = f / CAUSTICS_FRAMES;
        density.fill(0);
        for (let py = 0; py < P; py++) {
            const v = (py + 0.5) / P;
            // along this row, each wave's slope along x and y, as a cosine and a sine to be turned
            // by its part along u
            for (let i = 0; i < W; i++) {
                const w = waves[i];
                const angle = Math.PI * 2 * (w.ky * v + w.cycles * t) + w.phase;
                const a = w.amp * Math.PI * 2;
                const cv = Math.cos(angle) * a;
                const sv = Math.sin(angle) * a;
                rowXc[i] = w.kx * cv;
                rowXs[i] = w.kx * sv;
                rowYc[i] = w.ky * cv;
                rowYs[i] = w.ky * sv;
            }
            // two photons at a time, sharing the row's values
            for (let px = 0; px < P; px += 2) {
                let sx0 = 0;
                let sy0 = 0;
                let sx1 = 0;
                let sy1 = 0;
                for (let i = 0, j = px * W; i < W; i++, j++) {
                    const xc = rowXc[i];
                    const xs = rowXs[i];
                    const yc = rowYc[i];
                    const ys = rowYs[i];
                    const cu0 = cosU[j];
                    const su0 = sinU[j];
                    const cu1 = cosU[j + W];
                    const su1 = sinU[j + W];
                    sx0 += cu0 * xc - su0 * xs;
                    sy0 += cu0 * yc - su0 * ys;
                    sx1 += cu1 * xc - su1 * xs;
                    sy1 += cu1 * yc - su1 * ys;
                }
                deposit(px, v, sx0, sy0);
                deposit(px + 1, v, sx1, sy1);
            }
        }
        // a light blur takes the grain of the photon grid out, then scale to the mean
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                let sum = 0;
                for (let j = -1; j <= 1; j++) {
                    for (let i = -1; i <= 1; i++) {
                        const wgt = (i === 0 ? 2 : 1) * (j === 0 ? 2 : 1);
                        sum += density[((y + j + N) % N) * N + ((x + i + N) % N)] * wgt;
                    }
                }
                blurred[y * N + x] = sum / 16;
            }
        }
        const mean = photons * photons;
        for (let i = 0; i < N * N; i++) {
            frames[f * N * N + i] = math.clamp(Math.round(blurred[i] / mean * 0.25 * 255), 0, 255);
        }
    }
    return frames;
};

// ---------------------------------------------------------------------------------------------
// The shared island
// ---------------------------------------------------------------------------------------------

/**
 * @typedef {object} Island
 * @property {Float32Array} heights - The heightfield, HEIGHT_SAMPLES by HEIGHT_SAMPLES, x fastest.
 * @property {number} origin - World x and z of the heightfield's first sample.
 * @property {number} spacing - Meters between samples.
 * @property {(x: number, z: number) => number} heightAt - The ground's height at a point,
 * interpolated across the same triangles the terrain is built from.
 * @property {(x: number, z: number, out: number[]) => number[]} normalAt - The ground's normal.
 * @property {Float32Array} seaData - The sea map, four floats a texel.
 * @property {number} seaOrigin - World x and z of the sea map's first texel's corner.
 * @property {number} seaSpacing - Meters between texels.
 * @property {Uint8Array} noise - The tiling noise, four channels a texel.
 * @property {Texture} heightMap - The heightfield, for the shaders.
 * @property {Texture} seaMap - The sea map, for the shaders.
 * @property {Texture} noiseMap - Four channels of tiling noise.
 * @property {Texture} rippleMap - Tiling ripples for the water's surface.
 * @property {Texture} wakeMap - The wake of a walker wading, drawn around it while there is one.
 * @property {Texture} causticsMap - The caustics, a loop of frames in a volume texture.
 * @property {Texture} canopyMap - How much sky the jungle's crowns hide (r), how high above the
 * ground they reach (g) and the wrack on the beaches (b), for the shaders: empty until the jungle
 * is planted and the wrack laid, by paintCanopy and paintWrackLine.
 * @property {Uint8Array|null} wrack - The canopy map's wrack channel, kept for paintCanopy.
 * @property {Float32Array} [canopyCover] - How much sky the crowns hide, at the canopy map's
 * texels, as paintCanopy last painted it.
 * @property {Float32Array} [canopyTop] - How high above the ground the tallest crown reaches.
 * @property {{ x: number, z: number, crownX: number, crownY: number, crownZ: number, spread: number, young: boolean }[]} palms -
 * Where each palm stands, and where its crown hangs, how high and how wide, for what falls from
 * it and for the water's reflection.
 * @property {{ x: number, z: number, radius: number }[]} trees - Where each of the jungle's trees
 * stands, and how thick its trunk is at the foot, buttresses and all, for walking into.
 * @property {Texture} [mirrorMap] - What the water reflects of the island (see paintMirror).
 * @property {Texture} [mirrorTops] - The top of the tallest thing in each texel, and in each block at every coarser scale:
 * of what is solid to the ground, and the highest top and lowest bottom of the palms' crowns.
 * @property {Texture} [mirrorPalms] - The palms' crowns, as the water reflects them: a row each.
 * @property {Texture} [mirrorCanopy] - How tall what grows stands above the ground, filtered, as the water reflects it.
 * @property {Texture} contactMap - How much of the sky whatever stands on the ground hides from
 * the ground about its foot, for the shaders: around the eye, painted by paintContacts.
 * @property {number[]} contactParams - The contact map's corner, x and z, and one over its size.
 * @property {number[]} contacts - What stands on the ground, the land's or the sea floor's, five
 * numbers each, added by addContact.
 * @property {object} state - What the scripts tell each other each frame: the sea's clock, the
 * camera, the sun, the light, whether the camera is under water.
 */

/** @type {WeakMap<AppBase, Island>} */
const islands = new WeakMap();

/**
 * The world every island script shares, made the first time any of them asks for it.
 *
 * @param {AppBase} app - The application.
 * @returns {Island} The island.
 */
export const getIsland = (app) => {
    let island = islands.get(app);
    if (island) {
        return island;
    }
    const device = app.graphicsDevice;

    // The heightfield
    const n = HEIGHT_SAMPLES;
    const spacing = WORLD_SIZE / (n - 1);
    const origin = -WORLD_SIZE / 2;
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            heights[j * n + i] = landHeight(origin + i * spacing, origin + j * spacing);
        }
    }

    const heightAt = (x, z) => {
        const gx = math.clamp((x - origin) / spacing, 0, n - 1.001);
        const gz = math.clamp((z - origin) / spacing, 0, n - 1.001);
        const i = Math.floor(gx);
        const j = Math.floor(gz);
        const fx = gx - i;
        const fz = gz - j;
        const k = j * n + i;
        const h00 = heights[k];
        const h11 = heights[k + n + 1];
        if (fx > fz) {
            const h10 = heights[k + 1];
            return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
        }
        const h01 = heights[k + n];
        return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
    };

    const normalAt = (x, z, out) => {
        const e = spacing;
        const hx = heightAt(x + e, z) - heightAt(x - e, z);
        const hz = heightAt(x, z + e) - heightAt(x, z - e);
        const len = Math.hypot(hx, 2 * e, hz);
        out[0] = -hx / len;
        out[1] = (2 * e) / len;
        out[2] = -hz / len;
        return out;
    };

    const halfHeights = new Uint16Array(n * n);
    for (let i = 0; i < n * n; i++) {
        halfHeights[i] = FloatPacking.float2Half(heights[i]);
    }
    const heightMap = new Texture(device, {
        name: 'island-heights',
        width: n,
        height: n,
        format: PIXELFORMAT_R16F,
        mipmaps: false,
        minFilter: FILTER_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        levels: [halfHeights]
    });

    // The sea map: how much of the swell reaches each point, how far it is past the reef's crest
    // and from the shore, and how deep the water is. Coarser than the heightfield: these all change
    // slowly.
    const sn = SEA_TEXELS;
    const seaSpacing = WORLD_SIZE / sn;
    const seaOrigin = -WORLD_SIZE / 2;
    const seaData = new Float32Array(sn * sn * 4);
    for (let j = 0; j < sn; j++) {
        for (let i = 0; i < sn; i++) {
            const x = seaOrigin + (i + 0.5) * seaSpacing;
            const z = seaOrigin + (j + 0.5) * seaSpacing;
            const r = Math.hypot(x, z);
            const angle = Math.atan2(z, x);
            const u = r - reefRadius(angle);
            const across = Math.abs(angleBetween(angle, CHANNEL_ANGLE)) * r;
            const gap = 1 - math.smoothstep(13, 30, across);
            // the swell, all of it outside the reef, a little leaking through the channel
            let swell = math.smoothstep(-30, 12, u);
            swell = Math.max(swell, gap * 0.35 * math.smoothstep(-80, 0, u));
            swell = 0.05 + 0.95 * swell;
            const shore = math.clamp(r - shoreRadius(angle), -SHORE_OFFSET, 255 - SHORE_OFFSET);
            const k = (j * sn + i) * 4;
            seaData[k] = swell;
            // how far past the reef's crest, where the swell breaks (see reefSurfGLSL)
            seaData[k + 1] = math.clamp(u, -REEF_PAST_OFFSET, 255 / 2 - REEF_PAST_OFFSET);
            seaData[k + 2] = shore;
            seaData[k + 3] = SEA_LEVEL - landHeight(x, z);
        }
    }
    const seaBytes = new Uint8Array(sn * sn * 4);
    for (let i = 0; i < sn * sn; i++) {
        seaBytes[i * 4] = Math.round(seaData[i * 4] * 255);
        // (half a meter a step)
        seaBytes[i * 4 + 1] = Math.round((seaData[i * 4 + 1] + REEF_PAST_OFFSET) * 2);
        seaBytes[i * 4 + 2] = Math.round(seaData[i * 4 + 2] + SHORE_OFFSET);
        // the depth, from 2 m above the sea to 61.75 m below it, a quarter meter a step
        seaBytes[i * 4 + 3] = math.clamp(Math.round((seaData[i * 4 + 3] + 2) * 4), 0, 255);
    }
    // the CPU reads the same quantized values the GPU does
    for (let i = 0; i < sn * sn; i++) {
        seaData[i * 4] = seaBytes[i * 4] / 255;
        seaData[i * 4 + 1] = seaBytes[i * 4 + 1] / 2 - REEF_PAST_OFFSET;
        seaData[i * 4 + 2] = seaBytes[i * 4 + 2] - SHORE_OFFSET;
        seaData[i * 4 + 3] = seaBytes[i * 4 + 3] / 4 - 2;
    }
    const seaMap = new Texture(device, {
        name: 'island-sea',
        width: sn,
        height: sn,
        format: PIXELFORMAT_RGBA8,
        mipmaps: false,
        minFilter: FILTER_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        levels: [seaBytes]
    });

    const noiseData = makeNoise();
    const noiseMap = new Texture(device, {
        name: 'island-noise',
        width: NOISE_SIZE,
        height: NOISE_SIZE,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_REPEAT,
        addressV: ADDRESS_REPEAT,
        // (its noises are broad for the pixels they are sampled at, finer ones fading out with
        // distance: more than 2x is a cost a dozen samples a pixel pay without a visible gain)
        anisotropy: 2,
        levels: [noiseData]
    });

    // drawn every frame, as the ripples run (see NoonLight's drawRipples)
    const rippleMap = new Texture(device, {
        name: 'island-ripples',
        width: RIPPLE_TEXELS,
        height: RIPPLE_TEXELS,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_REPEAT,
        addressV: ADDRESS_REPEAT,
        anisotropy: 8
    });

    // drawn every frame while a walker wading leaves a wake (see NoonWalk's _showWake)
    const wakeMap = new Texture(device, {
        name: 'island-wake',
        width: WAKE_TEXELS,
        height: WAKE_TEXELS,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        anisotropy: 4
    });

    const causticsMap = new Texture(device, {
        name: 'island-caustics',
        width: CAUSTICS_SIZE,
        height: CAUSTICS_SIZE,
        depth: CAUSTICS_FRAMES,
        volume: true,
        format: PIXELFORMAT_R8,
        mipmaps: false,
        minFilter: FILTER_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_REPEAT,
        addressV: ADDRESS_REPEAT,
        addressW: ADDRESS_REPEAT,
        levels: [makeCaustics()]
    });

    const canopyMap = new Texture(device, {
        name: 'island-canopy',
        width: CANOPY_TEXELS,
        height: CANOPY_TEXELS,
        format: PIXELFORMAT_RGBA8,
        mipmaps: false,
        minFilter: FILTER_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        levels: [new Uint8Array(CANOPY_TEXELS * CANOPY_TEXELS * 4)]
    });

    const contactMap = new Texture(device, {
        name: 'island-contact',
        width: CONTACT_TEXELS,
        height: CONTACT_TEXELS,
        format: PIXELFORMAT_R8,
        mipmaps: false,
        minFilter: FILTER_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        levels: [new Uint8Array(CONTACT_TEXELS * CONTACT_TEXELS)]
    });

    island = {
        heights,
        origin,
        spacing,
        heightAt,
        normalAt,
        seaData,
        seaOrigin,
        seaSpacing,
        noise: noiseData,
        heightMap,
        seaMap,
        noiseMap,
        rippleMap,
        wakeMap,
        causticsMap,
        canopyMap,
        wrack: null,
        palms: [],
        trees: [],
        contactMap,
        contactParams: [0, 0, 1 / CONTACT_SIZE, 0],
        contacts: [],
        state: {
            time: 0,
            underwater: false,
            eye: [0, 0, 0],
            sunDirection: [0, 1, 0],
            daylight: 1,
            night: 0
        }
    };
    islands.set(app, island);
    return island;
};

/**
 * Paints the jungle's crowns into the island's canopy map, so the shaders can shade what grows and
 * lies beneath them: under a closed canopy, little of the sky's light reaches the forest floor.
 * Each crown hides most of the sky straight above the ground it spreads over, a little less toward
 * its edge, and where crowns overlap, less still gets through. The map also keeps how high above
 * the ground the tallest crown over each point reaches.
 *
 * @param {Island} island - The island.
 * @param {{ x: number, z: number, radius: number, top: number, density?: number }[]} crowns - Each
 * crown: where it stands, how far it spreads, how far above the ground its top is, in meters, and
 * how much of the sky its middle hides, 0.75 unless it says.
 * @returns {(x: number, z: number) => number} How much of the sky the crowns hide at a point,
 * from 0 to 1, for planting what grows in their shade.
 */
export const paintCanopy = (island, crowns) => {
    const n = CANOPY_TEXELS;
    const texel = CANOPY_SIZE / n;
    const origin = -CANOPY_SIZE / 2;
    const cover = new Float32Array(n * n);
    const top = new Float32Array(n * n);
    for (const c of crowns) {
        const reach = c.radius * 1.4;
        const i0 = Math.max(0, Math.floor((c.x - reach - origin) / texel));
        const i1 = Math.min(n - 1, Math.ceil((c.x + reach - origin) / texel));
        const j0 = Math.max(0, Math.floor((c.z - reach - origin) / texel));
        const j1 = Math.min(n - 1, Math.ceil((c.z + reach - origin) / texel));
        for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
                const dx = origin + (i + 0.5) * texel - c.x;
                const dz = origin + (j + 0.5) * texel - c.z;
                // (the square's corners, well past its reach, are passed over at once)
                if (dx * dx + dz * dz > 1.05 * reach * reach) continue;
                const d = Math.hypot(dx, dz) / c.radius;
                const w = 1 - math.smoothstep(0.4, 1.4, d);
                if (w <= 0) continue;
                const k = j * n + i;
                cover[k] = 1 - (1 - cover[k]) * (1 - (c.density ?? 0.75) * w);
                if (w > 0.2) top[k] = Math.max(top[k], c.top);
            }
        }
    }
    // soften the cover a little, so the light under the edge of a crown fades rather than steps
    const soft = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            let sum = 0;
            let weight = 0;
            // (those of its neighbors within the map)
            for (let dj = Math.max(-2, -j); dj <= Math.min(2, n - 1 - j); dj++) {
                for (let di = Math.max(-2, -i); di <= Math.min(2, n - 1 - i); di++) {
                    const ii = i + di;
                    const jj = j + dj;
                    const w = 3 - Math.max(Math.abs(di), Math.abs(dj));
                    sum += cover[jj * n + ii] * w;
                    weight += w;
                }
            }
            soft[j * n + i] = sum / weight;
        }
    }
    island.canopyCover = soft;
    island.canopyTop = top;
    const bytes = island.canopyMap.lock();
    for (let k = 0; k < n * n; k++) {
        bytes[k * 4] = Math.round(math.clamp(soft[k], 0, 1) * 255);
        bytes[k * 4 + 1] = Math.min(255, Math.round(top[k] / CANOPY_STEP));
        bytes[k * 4 + 2] = island.wrack ? island.wrack[k] : 0;
        bytes[k * 4 + 3] = 255;
    }
    island.canopyMap.unlock();
    return (x, z) => {
        const i = Math.floor((x - origin) / texel);
        const j = Math.floor((z - origin) / texel);
        return i < 0 || j < 0 || i >= n || j >= n ? 0 : soft[j * n + i];
    };
};

/**
 * Paints the wrack along the beaches into the canopy map's blue channel: the sea grass, weed and
 * driftwood the last high tide left. Close by, its clumps are drawn as meshes; far off, where they
 * are not, the terrain draws this instead, a thin dark line along each beach.
 *
 * @param {Island} island - The island.
 * @param {{ x: number, z: number, radius: number, strength: number }[]} marks - Each clump: where
 * it lies, how far it spreads, and how much of the sand it hides, from 0 to 1.
 */
export const paintWrackLine = (island, marks) => {
    const n = CANOPY_TEXELS;
    const texel = CANOPY_SIZE / n;
    const origin = -CANOPY_SIZE / 2;
    const cover = new Float32Array(n * n);
    for (const m of marks) {
        const reach = m.radius + texel;
        const i0 = Math.max(0, Math.floor((m.x - reach - origin) / texel));
        const i1 = Math.min(n - 1, Math.ceil((m.x + reach - origin) / texel));
        const j0 = Math.max(0, Math.floor((m.z - reach - origin) / texel));
        const j1 = Math.min(n - 1, Math.ceil((m.z + reach - origin) / texel));
        for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
                const d = Math.hypot(origin + (i + 0.5) * texel - m.x, origin + (j + 0.5) * texel - m.z);
                const w = m.strength * (1 - math.smoothstep(m.radius * 0.4, reach, d));
                const k = j * n + i;
                if (w > 0) cover[k] = 1 - (1 - cover[k]) * (1 - w);
            }
        }
    }
    island.wrack = new Uint8Array(n * n);
    const bytes = island.canopyMap.lock();
    for (let k = 0; k < n * n; k++) {
        island.wrack[k] = Math.round(math.clamp(cover[k], 0, 1) * 255);
        bytes[k * 4 + 2] = island.wrack[k];
    }
    island.canopyMap.unlock();
};

/** What stands on the island, as the mirror map records it (see paintMirror). */
export const MIRROR_KINDS = { wetSand: 1, sand: 2, scrub: 3, rock: 4, bush: 5, jungle: 6 };

/** The mirror map names four palms a texel, two to a channel: the first, plus the second times this. */
export const MIRROR_PALM_PACK = 1024;

/** The coarsest level of the mirror map's tops: one cell over the whole of it. */
export const MIRROR_TOP_LEVEL = Math.log2(CANOPY_TEXELS);

/**
 * Builds the island's mirror map, for the water to reflect the island in (see the water's
 * islandMirror): over the canopy map's square, at its texels, how tall the jungle's and the
 * bushes' crowns stand over the ground, solid to it, the palms whose crowns reach into it, and what
 * the ground is, sand or scrub or rock. None of it is met as a texel's flat top, which would show
 * the map's grid in the reflections: the ground is the heightfield, what grows on it is filtered
 * (a copy beside it), and the palms are their own shapes, a row each beside it. And the map of its
 * tops: the top of the tallest thing in each texel, and at every coarser scale in each block of
 * them, a max mip chain, so a ray that passes over a block clear of all of it crosses it in one
 * step, and of the crowns' tops and bottoms, so one that passes beneath them does too. Called once
 * everything that grows has been planted.
 *
 * @param {Island} island - The island.
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 */
export const paintMirror = (island, device) => {
    const n = CANOPY_TEXELS;
    const texel = CANOPY_SIZE / n;
    const origin = -CANOPY_SIZE / 2;
    // how tall what grows stands above the ground (the water meets what is solid to the ground
    // as the heightfield and this, filtered, have it: see islandMirrorSolid), and what the ground is
    const grown = new Float32Array(n * n);
    const kind = new Uint8Array(n * n);
    // and the highest the ground rises anywhere in each texel, so the tops pass over none of it
    const ground = new Float32Array(n * n);
    const cover = island.canopyCover;
    const top = island.canopyTop;
    const normal = [0, 0, 0];
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            const k = j * n + i;
            const x = origin + (i + 0.5) * texel;
            const z = origin + (j + 0.5) * texel;
            const h = island.heightAt(x, z);
            let rise = h;
            for (let v = -1; v <= 1; v++) {
                for (let u = -1; u <= 1; u++) {
                    rise = Math.max(rise, island.heightAt(x + u * texel * 0.5, z + v * texel * 0.5));
                }
            }
            ground[k] = rise + 0.02;
            // (under the sea, nothing grows to reflect)
            if (h <= 0) continue;
            island.normalAt(x, z, normal);
            kind[k] = h < 0.45 ? MIRROR_KINDS.wetSand : h < 2.4 ? MIRROR_KINDS.sand : normal[1] < 0.52 ? MIRROR_KINDS.rock : MIRROR_KINDS.scrub;
            if (cover[k] > 0.3 && top[k] > 0.5) {
                grown[k] = top[k];
            }
        }
    }
    // The palms: a grown palm's crown is a drooping umbrella of fronds, thick at its middle and
    // hanging lower toward its edge, over the trunk and the open sand; a young palm is a rosette
    // of leaves on the sand (see islandCrown). Each palm's row holds its crown's middle, x, y and
    // z, and its reach, negative for a young palm, whose middle is on the sand; each texel names,
    // one more than their rows, the four palms that reach furthest into it (a fifth is rare), two
    // to a channel, the second times MIRROR_PALM_PACK
    const palms = island.palms;
    if (palms.length >= MIRROR_PALM_PACK) {
        throw new Error('paintMirror: too many palms for the mirror map to name');
    }
    const crowns = new Float32Array(Math.max(palms.length, 1) * 4);
    const named = new Float32Array(n * n * 4);
    const nearness = new Float32Array(n * n * 4).fill(1);
    // and, for a ray to cross a block clear of them in one step, the highest a crown's top and
    // the lowest a crown's bottom reach in each texel (a young palm's rosette is solid to the sand)
    const crownTop = new Float32Array(n * n).fill(-1);
    const crownBottom = new Float32Array(n * n).fill(1e4);
    const rosetteTop = new Float32Array(n * n).fill(-1);
    palms.forEach((palm, p) => {
        const reach = palm.spread;
        const y = palm.young ? island.heightAt(palm.crownX, palm.crownZ) : palm.crownY;
        // (how far its top rises over its middle's height, and how far it falls to its rim)
        const rise = palm.young ? 1.5 : 1.6;
        const fall = palm.young ? 1.5 : 3.8;
        crowns.set([palm.crownX, y, palm.crownZ, palm.young ? -reach : reach], p * 4);
        const i0 = Math.max(0, Math.floor((palm.crownX - reach - origin) / texel));
        const i1 = Math.min(n - 1, Math.floor((palm.crownX + reach - origin) / texel));
        const j0 = Math.max(0, Math.floor((palm.crownZ - reach - origin) / texel));
        const j1 = Math.min(n - 1, Math.floor((palm.crownZ + reach - origin) / texel));
        for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
                // the nearest the texel comes to the crown's middle, as a share of its reach
                const x0 = origin + i * texel;
                const z0 = origin + j * texel;
                const dx = Math.max(x0 - palm.crownX, palm.crownX - x0 - texel, 0);
                const dz = Math.max(z0 - palm.crownZ, palm.crownZ - z0 - texel, 0);
                const q = Math.hypot(dx, dz) / reach;
                if (q >= 1) continue;
                // and the furthest
                const fx = Math.max(Math.abs(x0 - palm.crownX), Math.abs(x0 + texel - palm.crownX));
                const fz = Math.max(Math.abs(z0 - palm.crownZ), Math.abs(z0 + texel - palm.crownZ));
                const qFar = Math.min(Math.hypot(fx, fz) / reach, 1);
                const k = j * n + i;
                // (in order, the nearest first)
                let slot = 4;
                while (slot > 0 && q < nearness[k * 4 + slot - 1]) {
                    if (slot < 4) {
                        named[k * 4 + slot] = named[k * 4 + slot - 1];
                        nearness[k * 4 + slot] = nearness[k * 4 + slot - 1];
                    }
                    slot--;
                }
                if (slot < 4) {
                    named[k * 4 + slot] = p + 1;
                    nearness[k * 4 + slot] = q;
                }
                if (palm.young) {
                    rosetteTop[k] = Math.max(rosetteTop[k], y + rise - fall * q * q);
                } else {
                    crownTop[k] = Math.max(crownTop[k], y + rise - fall * q * q);
                    crownBottom[k] = Math.min(crownBottom[k], y - 0.6 - 1.8 * qFar * qFar);
                }
            }
        }
    });

    // The tallest thing in each texel, and in each block of them at every scale above: the top
    // of what is solid to the ground (r), and the highest top (g) and lowest bottom (b) of the
    // crowns hanging over it, for a ray that passes beneath them
    let tallest = 0;
    let tops = new Float32Array(n * n * 4);
    for (let k = 0; k < n * n; k++) {
        // (what grows, filtered, reaches half a texel into its neighbors)
        const i = k % n;
        const j = (k - i) / n;
        let tallestGrown = 0;
        for (let v = Math.max(j - 1, 0); v <= Math.min(j + 1, n - 1); v++) {
            for (let u = Math.max(i - 1, 0); u <= Math.min(i + 1, n - 1); u++) {
                tallestGrown = Math.max(tallestGrown, grown[v * n + u]);
            }
        }
        tops[k * 4] = Math.max(ground[k] + tallestGrown, rosetteTop[k]);
        tops[k * 4 + 1] = crownTop[k];
        tops[k * 4 + 2] = crownBottom[k];
        tallest = Math.max(tallest, tops[k * 4], tops[k * 4 + 1]);
    }
    // and a circle around all of it that stands above the sea, so a ray that passes it by
    // is done at once
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            if (Math.max(tops[(j * n + i) * 4], tops[(j * n + i) * 4 + 1]) <= 0) continue;
            x0 = Math.min(x0, i);
            x1 = Math.max(x1, i + 1);
            z0 = Math.min(z0, j);
            z1 = Math.max(z1, j + 1);
        }
    }
    const cx = origin + (x0 + x1) * 0.5 * texel;
    const cz = origin + (z0 + z1) * 0.5 * texel;
    let radius = 0;
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            if (Math.max(tops[(j * n + i) * 4], tops[(j * n + i) * 4 + 1]) <= 0) continue;
            radius = Math.max(radius, Math.hypot(origin + (i + 0.5) * texel - cx, origin + (j + 0.5) * texel - cz));
        }
    }
    radius += texel;
    const halves = (values) => {
        const out = new Uint16Array(values.length);
        for (let i = 0; i < values.length; i++) out[i] = FloatPacking.float2Half(values[i]);
        return out;
    };
    const topLevels = [halves(tops)];
    for (let size = n; size > 1; size /= 2) {
        const half = size / 2;
        const next = new Float32Array(half * half * 4);
        for (let j = 0; j < half; j++) {
            for (let i = 0; i < half; i++) {
                const a = (2 * j * size + 2 * i) * 4;
                const b = a + 4;
                const c = a + size * 4;
                const d = c + 4;
                const k = (j * half + i) * 4;
                next[k] = Math.max(tops[a], tops[b], tops[c], tops[d]);
                next[k + 1] = Math.max(tops[a + 1], tops[b + 1], tops[c + 1], tops[d + 1]);
                next[k + 2] = Math.min(tops[a + 2], tops[b + 2], tops[c + 2], tops[d + 2]);
            }
        }
        topLevels.push(halves(next));
        tops = next;
    }

    const mirror = new Float32Array(n * n * 4);
    for (let k = 0; k < n * n; k++) {
        mirror[k * 4] = grown[k];
        mirror[k * 4 + 1] = named[k * 4] + named[k * 4 + 1] * MIRROR_PALM_PACK;
        mirror[k * 4 + 2] = named[k * 4 + 2] + named[k * 4 + 3] * MIRROR_PALM_PACK;
        mirror[k * 4 + 3] = kind[k];
    }
    const options = {
        width: n,
        height: n,
        mipmaps: false,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE
    };
    island.mirrorMap = new Texture(device, { ...options, name: 'island-mirror', format: PIXELFORMAT_RGBA32F, minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST, levels: [mirror] });
    island.mirrorTops = new Texture(device, { ...options, name: 'island-mirror-tops', format: PIXELFORMAT_RGBA16F, mipmaps: true, minFilter: FILTER_NEAREST_MIPMAP_NEAREST, magFilter: FILTER_NEAREST, levels: topLevels });
    island.mirrorCanopy = new Texture(device, { ...options, name: 'island-mirror-canopy', format: PIXELFORMAT_R16F, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR, levels: [halves(grown)] });
    island.mirrorPalms = new Texture(device, { ...options, width: crowns.length / 4, height: 1, name: 'island-mirror-palms', format: PIXELFORMAT_RGBA32F, minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST, levels: [crowns] });
    const scope = device.scope;
    scope.resolve('islandMirrorMap').setValue(island.mirrorMap);
    scope.resolve('islandMirrorTops').setValue(island.mirrorTops);
    scope.resolve('islandMirrorPalms').setValue(island.mirrorPalms);
    scope.resolve('islandMirrorCanopy').setValue(island.mirrorCanopy);
    scope.resolve('islandMirrorParams').setValue([origin, origin, 1 / CANOPY_SIZE, tallest + 1]);
    scope.resolve('islandMirrorBounds').setValue([cx, cz, radius, 0]);
};

/**
 * Adds something that stands on the ground, the land's or the sea floor's, to what the contact
 * map is painted from: a coral colony, a trunk, a pile. Beneath it the ground sees no sky at all,
 * though nobody sees that ground either; at its foot it hides half the sky, and a little way out,
 * less and less.
 *
 * @param {Island} island - The island.
 * @param {number} x - Where it stands, x.
 * @param {number} z - And z.
 * @param {number} radius - How far its foot spreads from there, in meters.
 * @param {number} reach - How far beyond its foot it still hides some of the sky: about as far as
 * it is tall, for a mound; less for a slender trunk.
 * @param {number} strength - How much of the sky it hides at its foot, from 0 to 1: about 0.6
 * for something solid, less for something open, a sea fan or a tuft of branches.
 */
export const addContact = (island, x, z, radius, reach, strength) => {
    island.contacts.push(x, z, radius, reach, strength);
    island.contactGrid = null;
};

/**
 * Paints the contact map around a point, the eye, from what was added with addContact: how much
 * of the sky the things standing on the ground hide from the ground around their feet, where
 * several crowd together, more. Paints only when the point has moved into another cell since it
 * last painted, or more has been added since.
 *
 * @param {Island} island - The island.
 * @param {number} x - The point, x.
 * @param {number} z - And z.
 * @returns {boolean} Whether it painted.
 */
export const paintContacts = (island, x, z) => {
    const gx = Math.round(x / CONTACT_CELL);
    const gz = Math.round(z / CONTACT_CELL);
    const center = `${gx},${gz}`;
    if (island.contactGrid && island.contactCenter === center) return false;
    const c = island.contacts;

    // what stands where, by cell, found again only once more has been added
    if (!island.contactGrid) {
        const grid = new Map();
        for (let k = 0; k < c.length; k += 5) {
            const key = `${Math.floor(c[k] / CONTACT_CELL)},${Math.floor(c[k + 1] / CONTACT_CELL)}`;
            let list = grid.get(key);
            if (!list) grid.set(key, list = []);
            list.push(k);
        }
        island.contactGrid = grid;
    }
    island.contactCenter = center;

    const n = CONTACT_TEXELS;
    const texel = CONTACT_SIZE / n;
    const ox = gx * CONTACT_CELL - CONTACT_SIZE / 2;
    const oz = gz * CONTACT_CELL - CONTACT_SIZE / 2;
    // how much of the sky each texel still sees, as each thing standing near it takes its share
    island.contactOpen ??= new Float32Array(n * n);
    const open = island.contactOpen;
    open.fill(1);
    const cells = Math.ceil(CONTACT_SIZE / 2 / CONTACT_CELL) + 1;
    for (let cj = -cells; cj <= cells; cj++) {
        for (let ci = -cells; ci <= cells; ci++) {
            const list = island.contactGrid.get(`${gx + ci},${gz + cj}`);
            if (!list) continue;
            for (const k of list) {
                const fx = c[k];
                const fz = c[k + 1];
                const outer = c[k + 2] + c[k + 3];
                // how far the shade fades over, from all of it, a little inside the foot's edge
                const span = c[k + 3] + 0.4 * c[k + 2];
                const strength = c[k + 4];
                const i0 = Math.max(0, Math.floor((fx - outer - ox) / texel));
                const i1 = Math.min(n - 1, Math.floor((fx + outer - ox) / texel));
                const j0 = Math.max(0, Math.floor((fz - outer - oz) / texel));
                const j1 = Math.min(n - 1, Math.floor((fz + outer - oz) / texel));
                for (let j = j0; j <= j1; j++) {
                    const dz = oz + (j + 0.5) * texel - fz;
                    for (let i = i0; i <= i1; i++) {
                        const dx = ox + (i + 0.5) * texel - fx;
                        const w = (outer - Math.sqrt(dx * dx + dz * dz)) / span;
                        if (w <= 0) continue;
                        const s = w >= 1 ? 1 : w * w * (3 - 2 * w);
                        open[j * n + i] *= 1 - strength * s;
                    }
                }
            }
        }
    }
    const bytes = island.contactMap.lock();
    for (let k = 0; k < n * n; k++) {
        bytes[k] = Math.round((1 - open[k]) * 255);
    }
    island.contactMap.unlock();
    island.contactParams[0] = ox;
    island.contactParams[1] = oz;
    return true;
};

/**
 * Applies a set of GLSL shader chunk overrides to a material.
 *
 * @param {StandardMaterial} material - The material.
 * @param {Record<string, string>} chunks - The chunks, by name.
 */
export const setChunks = (material, chunks) => {
    material.shaderChunksVersion = CHUNKS_VERSION;
    const glsl = material.getShaderChunks(SHADERLANGUAGE_GLSL);
    for (const name in chunks) {
        glsl.set(name, chunks[name]);
    }
};

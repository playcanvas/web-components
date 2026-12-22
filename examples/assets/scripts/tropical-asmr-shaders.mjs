/**
 * The island's shaders, for tropical-asmr.mjs. All GLSL: the example runs on WebGL 2.
 *
 * Most are overrides of the engine's own shader chunks, which keep everything the standard
 * material does - image based lighting from the sky, the sun's shadows - and change only what the
 * island needs: what color a surface is, how light reaches it through the water, and how the air
 * and the sea tint the view. The water, which needs nothing of the standard material, is a whole
 * shader of its own; the sky, its clouds and the haze are the engine's dynamic sky.
 *
 * The sea is clear, and it is the sea itself that colors what lies in it: every lit surface works
 * out how much water the light has come down through to reach it, and how much it then crosses to
 * reach the eye, and absorbs and scatters along both, red first, then green, so the white sand
 * shows turquoise a meter down and the reef deep blue at twenty. The water's surface only adds
 * what a surface adds - it bends the view through it, and reflects the sky - so it can be
 * perfectly clear.
 */

import { BOAT, BOAT_PLAN, BVH_DEPTH, RIG, SAILS, SAIL_PRINT } from './tropical-asmr-meshes.mjs';
import { BAND_SKIRT, JETTY, MIRROR_KINDS, MIRROR_PALM_PACK, MIRROR_TOP_LEVEL, MOORING, REEF_BAND, REEF_PAST_OFFSET, RIPPLE_WAVES, SHORE_OFFSET, SWASH, breakerGLSL, reefSurfGLSL, swashGLSL, wavesGLSL } from './tropical-asmr-world.mjs';

/** A number for GLSL: always with a decimal point. */
const f = n => n.toFixed(4);

/** How much of the sun falling on one side of the mainsail's cloth comes through to the other. */
const SAIL_TRANSMITTANCE = 0.4;

/**
 * Where the boat lies at its mooring, in the jetty's frame (along it, up, across it): for the
 * rings its hull sends out there (see ringsGLSL).
 */
const mooringAlong = (MOORING.x - JETTY.x) * JETTY.dirX + (MOORING.z - JETTY.z) * JETTY.dirZ;
const mooringAcross = (MOORING.x - JETTY.x) * -JETTY.dirZ + (MOORING.z - JETTY.z) * JETTY.dirX;

/**
 * A color, given in sRGB from 0 to 255, as a linear GLSL vec3.
 *
 * @param {number[]} rgb - The color.
 * @returns {string} The GLSL.
 */
const linearGLSL = rgb => `vec3(${rgb.map((c) => {
    const v = c / 255;
    return f(v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
}).join(', ')})`;

/**
 * The boat's plan at a level (see BOAT_PLAN), for islandHullPlan, in the boat's frame as the
 * shaders take it (see islandBoatFrame): along it is the boat's -z.
 *
 * @param {{ middle: number, half: number, beam: number, shoulder: number }} plan - The plan.
 * @returns {string} The plan, as islandHullPlan takes it, less its stern's share.
 */
const planGLSL = ({ middle, half, beam, shoulder }) => `vec4(${f(-middle)}, ${f(half)}, ${f(beam)}, ${f(middle - shoulder)})`;

/**
 * What can hide the water from the eye: the jetty, as boxes in its frame (along it, up, across
 * it), the walkway's deck and the platform's at its head, each with the joists under it, and the
 * boat, wherever it is, in its own frame. Beneath the deck the view passes between the piles to
 * the water under the jetty, so the deck's boxes reach down only as far as its joists.
 */
const standingGLSL = /* glsl */ `
    // The boat, wherever it is (see NoonBoat): the world into its frame, from its middle at the
    // waterline, along it toward its bow, up its mast, and across it to starboard, as it heels and
    // pitches; and its sails' corners in that frame, the mainsail's tack, head, clew and the
    // middle of its leech, then the jib's tack, head and clew, and the box round them and the mast
    uniform mat4 islandBoatFrame;
    uniform vec3 islandBoatSails[9];
    uniform float islandBoatMoored;     // 1 while it lies at its mooring, 0 under sail

    // Whether the straight line from p to q passes through the box from lo to hi. A box the line
    // starts inside does not count: from inside the boat, or under the jetty, it hides nothing
    bool islandSegmentHitsBox(vec3 p, vec3 q, vec3 lo, vec3 hi) {
        if (all(greaterThan(p, lo)) && all(lessThan(p, hi))) return false;
        vec3 d = q - p;
        d = mix(d, vec3(1e-6), step(abs(d), vec3(1e-6)));
        vec3 t0 = (lo - p) / d;
        vec3 t1 = (hi - p) / d;
        vec3 near = min(t0, t1);
        vec3 far = max(t0, t1);
        float enter = max(max(near.x, near.y), near.z);
        float leave = min(min(far.x, far.y), far.z);
        return enter <= leave && leave >= 0.0 && enter <= 1.0;
    }

    // A round-cornered box's distance, its corners' radii by quadrant (iq's sdRoundBox)
    float islandRoundBox(vec2 p, vec2 b, vec4 radii) {
        radii.xy = p.x > 0.0 ? radii.xy : radii.zw;
        radii.x = p.y > 0.0 ? radii.x : radii.y;
        vec2 q = abs(p) - b + radii.x;
        return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radii.x;
    }

    // The boat's plan, in its frame: how far a point is outside it, roughly, at a level where it reaches plan.y either side of plan.x along the jetty, is
    // plan.z either side of its centerline at its widest, plan.w along from plan.x, and narrows
    // from there: toward its bow, toward the jetty's head, as a parabola to a point, and toward
    // its stern, as a parabola, to a share stern of its widest at its transom.
    float islandHullPlan(vec2 b, vec4 plan, float stern) {
        float x = b.x - plan.x;
        float bow = max(x - plan.w, 0.0) / (plan.y - plan.w);
        float aft = max(plan.w - x, 0.0) / (plan.y + plan.w);
        float beam = plan.z * max(1.0 - bow * bow, 0.0) * (1.0 - (1.0 - stern) * aft * aft);
        vec2 q = vec2(abs(x) - plan.y, abs(b.y) - beam);
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    }

    // the boat's plan at its sheer and at its waterline (see BOAT_PLAN)
    #define HULL_GUNWALE ${planGLSL(BOAT_PLAN.deck)}, ${f(BOAT_PLAN.deck.stern)}
    #define HULL_WATERLINE ${planGLSL(BOAT_PLAN.waterline)}, ${f(BOAT_PLAN.waterline.stern)}

    // Whether a point is inside the boat's hull, in its frame: inside its plan at that height,
    // from its waterline's up to its gunwale's, and a little more than that, so the sea's edge
    // against it is never short of its side
    bool islandInHull(vec3 b) {
        if (abs(b.x) > ${f(BOAT_PLAN.deck.half)} || abs(b.z) > ${f(BOAT_PLAN.deck.beam)} || b.y > ${f(BOAT.sheer[0])}) return false;
        float rise = clamp(b.y * ${f(1 / BOAT.sheer[0])}, 0.0, 1.0);
        return islandHullPlan(b.xz, mix(${planGLSL(BOAT_PLAN.waterline)}, ${planGLSL(BOAT_PLAN.deck)}, rise), mix(${f(BOAT_PLAN.waterline.stern)}, ${f(BOAT_PLAN.deck.stern)}, rise)) < -0.05;
    }

    // Whether the straight line from p to q passes through the boat's hull, in its frame: through
    // the box around it, and then inside its plan. As for a box, a line that starts inside the
    // box does not count.
    bool islandSegmentHitsHull(vec3 p, vec3 q) {
        vec3 lo = vec3(${f(-BOAT_PLAN.deck.half - 0.1)}, -9.0, ${f(-BOAT_PLAN.deck.beam - 0.1)});
        vec3 hi = vec3(${f(BOAT_PLAN.deck.half + 0.1)}, ${f(BOAT.sheer[0] + BOAT.sheer[2] * BOAT.sheer[1] ** 2 + 0.15)}, ${f(BOAT_PLAN.deck.beam + 0.1)});
        if (all(greaterThan(p, lo)) && all(lessThan(p, hi))) return false;
        vec3 d = q - p;
        vec3 safe = mix(d, vec3(1e-6), step(abs(d), vec3(1e-6)));
        vec3 t0 = (lo - p) / safe;
        vec3 t1 = (hi - p) / safe;
        vec3 near = min(t0, t1);
        vec3 far = max(t0, t1);
        float enter = max(max(max(near.x, near.y), near.z), 0.0);
        float leave = min(min(min(far.x, far.y), far.z), 1.0);
        if (enter > leave) return false;
        for (int i = 0; i <= 8; i++) {
            if (islandHullPlan(p.xz + d.xz * mix(enter, leave, float(i) * 0.125), HULL_GUNWALE) < 0.05) return true;
        }
        return false;
    }

    // Whether the jetty's deck or the boat stands between two points, seen from the first
    bool islandBlocked(vec3 from, vec3 point) {
        vec2 along = vec2(${f(JETTY.dirX)}, ${f(JETTY.dirZ)});
        vec2 across = vec2(-along.y, along.x);
        vec2 e = from.xz - vec2(${f(JETTY.x)}, ${f(JETTY.z)});
        vec2 s = point.xz - vec2(${f(JETTY.x)}, ${f(JETTY.z)});
        vec3 p = vec3(dot(e, along), from.y, dot(e, across));
        vec3 q = vec3(dot(s, along), point.y, dot(s, across));
        return islandSegmentHitsBox(p, q, vec3(-4.0, ${f(JETTY.deck - 0.23)}, ${f(-JETTY.width * 0.5 - 0.35)}), vec3(${f(JETTY.length)}, ${f(JETTY.deck)}, ${f(JETTY.width * 0.5 + 0.35)})) ||
               islandSegmentHitsBox(p, q, vec3(${f(JETTY.length - 0.2)}, ${f(JETTY.deck - 0.23)}, ${f(-JETTY.headWidth * 0.5 - 0.3)}), vec3(${f(JETTY.length + JETTY.headDepth + 0.3)}, ${f(JETTY.deck)}, ${f(JETTY.headWidth * 0.5 + 0.3)})) ||
               islandSegmentHitsHull((islandBoatFrame * vec4(from, 1.0)).xyz, (islandBoatFrame * vec4(point, 1.0)).xyz);
    }
`;


/** The jetty's piles, where buildJetty drives them: pairs along the walkway, a grid under the head. */
const PILE_SPANS = Math.round(JETTY.length / 2.9);
const PILE_ACROSS = JETTY.width * 0.5 + 0.1;
const PILE_TOP = JETTY.deck - 0.045 - 0.18 + 0.05;
const HEAD_ALONGS = [JETTY.length, JETTY.length + JETTY.headDepth * 0.5, JETTY.length + JETTY.headDepth];
const HEAD_ACROSS = [-JETTY.headWidth * 0.5 + 0.1, -JETTY.headWidth * 0.17, JETTY.headWidth * 0.17, JETTY.headWidth * 0.5 - 0.1];

/**
 * What the water reflects of the island: a ray from a point on the water, along the reflected
 * view, traced through the island's mirror map (see paintMirror) and against the jetty's piles
 * and deck and the moored boat, and the color of what it meets, lit by the sun and the sky as
 * the island's own materials are, and faded by the air between. The reflected view looks up,
 * so it sees the sides of things, and the undersides of the palms' crowns and of the deck.
 */
const mirrorGLSL = /* glsl */ `
    uniform highp sampler2D islandMirrorMap;    // r: how tall what grows there stands, solid to the ground; g, b: the four palms whose crowns reach into it, nearest first, two to a channel (see islandPalmNamed); a: what the ground is
    uniform highp sampler2D islandMirrorCanopy; // how tall what grows stands, filtered
    uniform highp sampler2D islandMirrorTops;   // in each texel, and each block of them at every coarser scale: r, the top of what is solid to the ground; g and b, the highest top and lowest bottom of the crowns over it
    uniform highp sampler2D islandMirrorPalms;  // a palm a texel: its crown's middle (xyz) and its reach (w), negative for a young palm's rosette, its middle on the sand
    uniform vec4 islandMirrorParams;            // xy: the maps' corner; z: one over their size; w: the top of the tallest thing on them
    uniform vec4 islandMirrorBounds;            // xy: the center of a circle around all of it above the sea; z: its radius

    // A palm's crown at a point, from the palms a texel names (see paintMirror): x, how far inside
    // its edge the point is, in meters (negative outside); y and z, the crown's bottom and top
    // there. A grown palm's is a drooping umbrella, thick at its middle and hanging lower toward
    // its edge, where it thins to the fronds' tips, with the open space beneath; a young palm's a
    // rosette of leaves, solid to the sand.
    // Both are bounded by paraboloids, so a ray meets them exactly (islandCrownSpans)
    vec3 islandCrown(vec4 crown, vec3 p) {
        float reach = abs(crown.w);
        float q = length(p.xz - crown.xz) / reach;
        if (crown.w < 0.0) {
            return vec3((1.0 - q) * reach, -1e4, crown.y + 1.5 * (1.0 - q * q));
        }
        return vec3((1.0 - q) * reach, crown.y - 0.6 - 1.8 * q * q, crown.y + 1.6 - 3.8 * q * q);
    }

    // a span of a ray, narrowed to where a t^2 + b t + c < 0 (a >= 0); empty if x > y
    vec2 islandSpanBelow(vec2 span, float a, float b, float c) {
        if (a < 1e-7) {
            if (abs(b) < 1e-7) return c < 0.0 ? span : vec2(1.0, -1.0);
            float root = -c / b;
            return b > 0.0 ? vec2(span.x, min(span.y, root)) : vec2(max(span.x, root), span.y);
        }
        float disc = b * b - 4.0 * a * c;
        if (disc <= 0.0) return vec2(1.0, -1.0);
        float q = sqrt(disc);
        return vec2(max(span.x, (-b - q) / (2.0 * a)), min(span.y, (-b + q) / (2.0 * a)));
    }

    // The stretches of a ray from p along d that are inside a palm's crown, as how far along it
    // the ray enters and leaves each: the span within its rim and under its top, less the span
    // under its bottom, so the first (xy) and the second (zw), as a ray can go in at the rim, out
    // through the bottom and in again further in; each empty where x >= y
    vec4 islandCrownSpans(vec4 crown, vec3 p, vec3 d) {
        float r = abs(crown.w);
        vec2 o = (p.xz - crown.xz) / r;
        vec2 v = d.xz / r;
        // how far out from its middle, squared, as a share of the rim's: A t^2 + 2 B t + C
        float A = dot(v, v);
        float B = dot(o, v);
        float C = dot(o, o);
        float y = p.y - crown.y;
        vec2 span = islandSpanBelow(vec2(0.0, 1e5), A, 2.0 * B, C - 1.0);
        if (crown.w < 0.0) {
            return vec4(islandSpanBelow(span, 1.5 * A, 3.0 * B + d.y, 1.5 * C + y - 1.5), 1.0, 0.0);
        }
        span = islandSpanBelow(span, 3.8 * A, 7.6 * B + d.y, 3.8 * C + y - 1.6);
        vec2 under = islandSpanBelow(vec2(-1e9, 1e9), 1.8 * A, 3.6 * B + d.y, 1.8 * C + y + 0.6);
        if (span.x >= span.y || under.x >= under.y) return vec4(span, 1.0, 0.0);
        return vec4(span.x, min(span.y, under.x), max(span.x, under.y), span.y);
    }

    // the number of one of the four palms a texel of the mirror map names (0: none): one more
    // than its row
    float islandPalmNamed(vec4 m, int i) {
        float pair = i < 2 ? m.g : m.b;
        return (i & 1) == 0 ? mod(pair, ${MIRROR_PALM_PACK}.0) : floor(pair * ${(1 / MIRROR_PALM_PACK).toFixed(10)});
    }

    // a palm's crown, by its number
    vec4 islandPalm(float palm) {
        return texelFetch(islandMirrorPalms, ivec2(int(palm) - 1, 0), 0);
    }

    // The top of what is solid to the ground at a point: the ground as the heightfield has it (the
    // water measures its depth by it, so a ray off a film a centimeter deep starts above the sand)
    // and what grows on it, filtered, so its outline is smooth and never the map's grid
    float islandMirrorSolid(vec2 xz) {
        float ground = textureLod(islandHeightMap, (xz - islandHeightParams.xy) * islandHeightParams.z, 0.0).r;
        return ground + textureLod(islandMirrorCanopy, (xz - islandMirrorParams.xy) * islandMirrorParams.z, 0.0).r;
    }

    // A surface lit as the island's are: the sun, less where it faces away, and the sky, more on
    // what faces up
    vec3 islandMirrorLight(vec3 albedo, vec3 n, vec3 p, float sunShare) {
        float sun = max(dot(n, islandSunDirection), 0.0) * sunShare;
        return albedo * (islandSunColor * sun + islandAmbient * (0.3 + 0.2 * n.y));
    }

    // The albedo of what stands at a point of the mirror map, by its kind
    vec3 islandMirrorAlbedo(float kind, vec2 xz) {
        float vary = mix(0.8, 1.2, texture(islandNoiseMap, xz * (1.0 / 11.0)).r);
        vec3 albedo = vec3(0.07, 0.1, 0.035);                                       // the jungle's crowns
        if (kind < ${MIRROR_KINDS.wetSand}.5) albedo = vec3(0.41, 0.37, 0.295);     // wet sand
        else if (kind < ${MIRROR_KINDS.sand}.5) albedo = vec3(0.7, 0.59, 0.44);     // dry sand
        else if (kind < ${MIRROR_KINDS.scrub}.5) albedo = vec3(0.1, 0.11, 0.045);   // scrub and grass
        else if (kind < ${MIRROR_KINDS.rock}.5) albedo = vec3(0.09, 0.085, 0.04);   // the mountain's walls, hung with green
        else if (kind < ${MIRROR_KINDS.bush}.5) albedo = vec3(0.06, 0.09, 0.03);    // bushes
        return albedo * vary;
    }

    // A ray against an axis aligned box: how far along it the ray enters, and the face it enters
    // by, or -1 if it misses
    float islandRayBox(vec3 p, vec3 d, vec3 lo, vec3 hi, out vec3 n) {
        vec3 inv = 1.0 / mix(d, vec3(1e-6), step(abs(d), vec3(1e-6)));
        vec3 t0 = (lo - p) * inv;
        vec3 t1 = (hi - p) * inv;
        vec3 near = min(t0, t1);
        vec3 far = max(t0, t1);
        float enter = max(max(near.x, near.y), near.z);
        float leave = min(min(far.x, far.y), far.z);
        if (enter > leave || leave < 0.0) return -1.0;
        n = -sign(d) * step(near.yzx, near) * step(near.zxy, near);
        return max(enter, 0.0);
    }

    // A ray against the boat's hull above the water, in its frame: how far along it the ray meets
    // the hull's side, or -1. Through the box around the hull, to
    // where it first comes inside the hull's plan at the gunwale.
    float islandRayHull(vec3 p, vec3 d, out vec3 n) {
        vec3 inv = 1.0 / mix(d, vec3(1e-6), step(abs(d), vec3(1e-6)));
        vec3 t0 = (vec3(${f(-BOAT_PLAN.deck.half - 0.05)}, 0.0, ${f(-BOAT_PLAN.deck.beam - 0.05)}) - p) * inv;
        vec3 t1 = (vec3(${f(BOAT_PLAN.deck.half + 0.05)}, ${f(BOAT.sheer[0] + BOAT.sheer[2] * BOAT.sheer[1] ** 2 + 0.06)}, ${f(BOAT_PLAN.deck.beam + 0.05)}) - p) * inv;
        vec3 near = min(t0, t1);
        vec3 far = max(t0, t1);
        float enter = max(max(max(near.x, near.y), near.z), 0.0);
        float leave = min(min(far.x, far.y), far.z);
        if (enter > leave) return -1.0;
        float stride = (leave - enter) * 0.1;
        for (int i = 0; i <= 10; i++) {
            float t = enter + stride * float(i);
            if (islandHullPlan(p.xz + d.xz * t, HULL_GUNWALE) < 0.0) {
                float a = max(t - stride, enter);
                for (int j = 0; j < 4; j++) {
                    float m = 0.5 * (a + t);
                    if (islandHullPlan(p.xz + d.xz * m, HULL_GUNWALE) < 0.0) t = m; else a = m;
                }
                vec2 b = p.xz + d.xz * t;
                float s = islandHullPlan(b, HULL_GUNWALE);
                vec2 g = normalize(vec2(islandHullPlan(b + vec2(0.01, 0.0), HULL_GUNWALE) - s, islandHullPlan(b + vec2(0.0, 0.01), HULL_GUNWALE) - s) + 1e-6);
                n = vec3(g.x, 0.0, g.y);
                return t;
            }
        }
        return -1.0;
    }

    // A ray against an upright pile, in the jetty's frame (along, up, across): how far along it
    // the ray meets the pile's side, or -1
    float islandRayPile(vec3 p, vec3 d, vec2 center, float radius, float top, inout vec3 n) {
        vec2 o = p.xz - center;
        float a = dot(d.xz, d.xz);
        float b = dot(o, d.xz);
        float c = dot(o, o) - radius * radius;
        float disc = b * b - a * c;
        if (disc < 0.0 || a < 1e-8) return -1.0;
        float t = (-b - sqrt(disc)) / a;
        if (t < 0.0 || p.y + d.y * t > top) return -1.0;
        vec2 side = normalize(o + d.xz * t);
        n = vec3(side.x, 0.0, side.y);
        return t;
    }

    // A ray against a triangle: how far along it the ray meets it, or -1 (Moller and Trumbore's)
    float islandRayTriangle(vec3 p, vec3 d, vec3 a, vec3 b, vec3 c) {
        vec3 e1 = b - a;
        vec3 e2 = c - a;
        vec3 q = cross(d, e2);
        float det = dot(e1, q);
        if (abs(det) < 1e-8) return -1.0;
        vec3 s = (p - a) / det;
        vec3 r = cross(s, e1);
        float u = dot(s, q);
        float v = dot(d, r);
        if (u < 0.0 || v < 0.0 || u + v > 1.0) return -1.0;
        return dot(e2, r);
    }

    // The sky's light on a surface facing n, as the engine lights its materials with it: from
    // the ambient rectangle of the sky's environment atlas
    vec3 islandSkyAmbient(vec3 n) {
        vec2 uv = mapUv(toSphericalUv(normalize(n * vec3(-1.0, 1.0, 1.0))), vec4(128.0, 384.0, 64.0, 32.0) / atlasSize);
        return decodeRGBP(texture(islandSkyAtlas, uv));
    }

    // A ray against the boat's mast and its sails, each sail a flat sheet between its corners, in
    // the boat's frame: how far along it the ray meets them, or -1; the way what it meets faces,
    // toward the ray; its color, the sails' cloth, or the ink of the mark printed on the
    // mainsail, or the mast's; and how much of the sun on its far side comes through it
    float islandRayRig(vec3 p, vec3 d, out vec3 n, out vec3 albedo, out float through) {
        vec3 tack = islandBoatSails[0];
        vec3 head = islandBoatSails[1];
        vec3 clew = islandBoatSails[2];
        vec3 roach = islandBoatSails[3];
        float best = 1e9;
        float lower = islandRayTriangle(p, d, tack, clew, roach);
        float upper = islandRayTriangle(p, d, tack, roach, head);
        float t = lower < 0.0 ? upper : (upper < 0.0 ? lower : min(lower, upper));
        if (t >= 0.0) {
            best = t;
            n = normalize(cross(clew - tack, head - tack));
            n = dot(n, d) > 0.0 ? -n : n;
            // the mark, where it is printed: across the cloth from its luff, the way its foot
            // runs, and up it
            vec3 q = p + d * t - tack;
            vec2 m = (vec2(dot(q, normalize(clew - tack)), q.y) - vec2(${f(SAIL_PRINT.mark.x)}, ${f(SAIL_PRINT.mark.y)})) / ${f(SAIL_PRINT.mark.width)};
            albedo = m.x >= 0.0 && m.y >= 0.0 && m.x <= 1.0 && m.y <= 1.0 ? ${linearGLSL(SAIL_PRINT.mark.ink)} : ${linearGLSL(SAILS.main.cloth)};
            through = ${f(SAIL_TRANSMITTANCE)};
        }
        vec3 jibTack = islandBoatSails[4];
        vec3 jibHead = islandBoatSails[5];
        vec3 jibClew = islandBoatSails[6];
        t = islandRayTriangle(p, d, jibTack, jibClew, jibHead);
        if (t >= 0.0 && t < best) {
            best = t;
            n = normalize(cross(jibClew - jibTack, jibHead - jibTack));
            n = dot(n, d) > 0.0 ? -n : n;
            albedo = ${linearGLSL(SAILS.jib.cloth)};
            through = ${f(SAIL_TRANSMITTANCE)};
        }
        vec3 side;
        t = islandRayPile(p, d, vec2(${f(-RIG.mast.z)}, 0.0), 0.04, ${f(RIG.mast.top)}, side);
        if (t >= 0.0 && t < best) {
            best = t;
            n = side;
            albedo = vec3(0.5, 0.51, 0.53);
            through = 0.0;
        }
        return best < 1e9 ? best : -1.0;
    }

    // The jetty's piles and deck and the boat, nearer along the ray than far: if the ray meets
    // one, far becomes how far, and color its color
    void islandMirrorJetty(vec3 start, vec3 dir, inout float far, inout vec3 color) {
        vec2 along = vec2(${f(JETTY.dirX)}, ${f(JETTY.dirZ)});
        vec2 across = vec2(-along.y, along.x);
        vec2 e = start.xz - vec2(${f(JETTY.x)}, ${f(JETTY.z)});
        vec3 p = vec3(dot(e, along), start.y, dot(e, across));
        vec3 d = vec3(dot(dir.xz, along), dir.y, dot(dir.xz, across));
        // and in the boat's frame, and back out of it
        vec3 bp = (islandBoatFrame * vec4(start, 1.0)).xyz;
        vec3 bd = mat3(islandBoatFrame) * dir;
        mat3 boatToWorld = transpose(mat3(islandBoatFrame));
        vec3 n;
        // the boat's mast and sails, which stand high over the rest in the open: lit as the
        // sails are, by the sky and by the sun on the side the ray meets, and through the cloth
        // from the other
        if (islandRayBox(bp, bd, islandBoatSails[7], islandBoatSails[8], n) >= 0.0) {
            vec3 rigAlbedo;
            float through;
            float t = islandRayRig(bp, bd, n, rigAlbedo, through);
            if (t >= 0.0 && t < far) {
                far = t;
                vec3 world = boatToWorld * n;
                float sun = dot(world, islandSunDirection);
                color = rigAlbedo * (islandSkyAmbient(world) + islandSunColor * (max(sun, 0.0) + max(-sun, 0.0) * through));
            }
        }

        float best = far;
        vec3 normal = vec3(0.0, 1.0, 0.0);
        vec3 albedo = vec3(0.0);
        float t;
        vec3 hitN = vec3(0.0, 1.0, 0.0);
        // the boat's hull, white, under the navy stripe and the dark rub rail along its sheer
        t = islandRayHull(bp, bd, hitN);
        if (t >= 0.0 && t < best) {
            best = t;
            normal = boatToWorld * hitN;
            float share = 0.5 - (bp.x + bd.x * t) * ${f(1 / BOAT.length)} - ${f(BOAT.sheer[1])};
            float sheer = ${f(BOAT.sheer[0])} + ${f(BOAT.sheer[2])} * share * share;
            albedo = bp.y + bd.y * t > sheer - 0.13 ? vec3(0.03, 0.045, 0.08) : vec3(0.62, 0.62, 0.6);
        }
        // and the jetty, all of it in one box first, its normals turned out of its frame
        float near = islandRayBox(p, d, vec3(-4.5, -0.5, ${f(-JETTY.headWidth * 0.5 - 0.3)}), vec3(${f(JETTY.length + JETTY.headDepth + 0.3)}, ${f(JETTY.deck + 0.8)}, ${f(JETTY.headWidth * 0.5 + 0.3)}), n);
        if (near >= 0.0 && near < best) {
            float jettyBest = best;
            vec3 jettyNormal = normal;
            // the deck, the walkway's and the head's, with the joists beneath
            t = islandRayBox(p, d, vec3(-4.0, ${f(JETTY.deck - 0.23)}, ${f(-JETTY.width * 0.5 - 0.35)}), vec3(${f(JETTY.length)}, ${f(JETTY.deck)}, ${f(JETTY.width * 0.5 + 0.35)}), hitN);
            if (t >= 0.0 && t < jettyBest) { jettyBest = t; jettyNormal = hitN; albedo = vec3(0.24, 0.2, 0.15); }
            t = islandRayBox(p, d, vec3(${f(JETTY.length - 0.2)}, ${f(JETTY.deck - 0.23)}, ${f(-JETTY.headWidth * 0.5 - 0.3)}), vec3(${f(JETTY.length + JETTY.headDepth + 0.3)}, ${f(JETTY.deck)}, ${f(JETTY.headWidth * 0.5 + 0.3)}), hitN);
            if (t >= 0.0 && t < jettyBest) { jettyBest = t; jettyNormal = hitN; albedo = vec3(0.24, 0.2, 0.15); }
            // the walkway's piles, in two rows: the ones nearest where the ray crosses each row
            for (int row = 0; row < 2; row++) {
                float c = row == 0 ? ${f(-PILE_ACROSS)} : ${f(PILE_ACROSS)};
                if (abs(d.z) < 1e-5) continue;
                float tc = (c - p.z) / d.z;
                if (tc < 0.0 || tc > jettyBest) continue;
                float k = clamp(floor((p.x + d.x * tc) / ${f(JETTY.length / PILE_SPANS)} + 0.5), 0.0, ${PILE_SPANS}.0);
                for (int m = -1; m <= 1; m++) {
                    float a = clamp(k + float(m), 0.0, ${PILE_SPANS}.0) * ${f(JETTY.length / PILE_SPANS)};
                    t = islandRayPile(p, d, vec2(a, c), 0.13, ${f(PILE_TOP)}, hitN);
                    if (t >= 0.0 && t < jettyBest) { jettyBest = t; jettyNormal = hitN; albedo = vec3(0.26, 0.22, 0.16); }
                }
            }
            // the head's grid of piles, the outer corners standing up as mooring posts
            for (int i = 0; i < 3; i++) {
                float a = i == 0 ? ${f(HEAD_ALONGS[0])} : (i == 1 ? ${f(HEAD_ALONGS[1])} : ${f(HEAD_ALONGS[2])});
                for (int j = 0; j < 4; j++) {
                    float c = j == 0 ? ${f(HEAD_ACROSS[0])} : (j == 1 ? ${f(HEAD_ACROSS[1])} : (j == 2 ? ${f(HEAD_ACROSS[2])} : ${f(HEAD_ACROSS[3])}));
                    bool post = i == 2 && (j == 0 || j == 3);
                    t = islandRayPile(p, d, vec2(a, c), post ? 0.15 : 0.13, post ? ${f(JETTY.deck + 0.75)} : ${f(PILE_TOP)}, hitN);
                    if (t >= 0.0 && t < jettyBest) { jettyBest = t; jettyNormal = hitN; albedo = vec3(0.26, 0.22, 0.16); }
                }
            }
            if (jettyBest < best) {
                best = jettyBest;
                normal = vec3(along.x * jettyNormal.x + across.x * jettyNormal.z, jettyNormal.y, along.y * jettyNormal.x + across.y * jettyNormal.z);
            }
        }
        if (best >= far) return;
        far = best;
        vec3 hit = start + dir * best;
        // green and dark where the sea wets the timber
        albedo = mix(albedo, vec3(0.08, 0.1, 0.06), 1.0 - smoothstep(0.1, 0.6, hit.y));
        color = islandMirrorLight(albedo, normal, hit, 1.0);
    }

    // What stands at a point on the mirror map, lit: the ground, the canopy seen from its side
    // and beneath, or a palm's crown, whose top there is crownTop
    vec3 islandMirrorShade(vec3 p, bool crown, float crownTop) {
        vec2 lo = islandMirrorParams.xy;
        vec2 uv = (p.xz - lo) * islandMirrorParams.z;
        vec4 m = textureLod(islandMirrorMap, uv, 0.0);
        if (crown) {
            float vary = mix(0.8, 1.2, texture(islandNoiseMap, p.xz * (1.0 / 5.0)).g);
            if (p.y > crownTop - 0.3) {
                // its top, in the sun
                return vec3(0.1, 0.14, 0.04) * vary * (islandSunColor * 0.7 + islandAmbient * 0.5);
            }
            // the fronds' undersides, glowing yellow green with the sun through them, as they
            // look from the beach
            return vec3(0.14, 0.2, 0.06) * vary * (islandSunColor * 0.22 + islandAmbient * 0.35);
        }
        float texel = 1.0 / (islandMirrorParams.z * float(textureSize(islandMirrorMap, 0).x));
        float hl = islandMirrorSolid(p.xz - vec2(texel, 0.0));
        float hr = islandMirrorSolid(p.xz + vec2(texel, 0.0));
        float hd = islandMirrorSolid(p.xz - vec2(0.0, texel));
        float hu = islandMirrorSolid(p.xz + vec2(0.0, texel));
        vec3 n = normalize(vec3(hl - hr, 2.0 * texel, hd - hu));
        // in a palm's shade, under its crown
        float shaded = 1.0;
        if (m.g > 0.5) {
            vec3 over = islandCrown(islandPalm(islandPalmNamed(m, 0)), p);
            shaded = over.x > 0.0 && over.z > p.y + 0.5 ? 0.3 : 1.0;
        }
        // what it is: leaves, where something grows, or the ground
        float grown = textureLod(islandMirrorCanopy, uv, 0.0).r;
        float kind = grown > 0.3 ? (grown > 4.0 ? ${MIRROR_KINDS.jungle}.0 : ${MIRROR_KINDS.bush}.0) : m.a;
        vec3 color = islandMirrorLight(islandMirrorAlbedo(kind, p.xz), n, p, shaded);
        if (kind > ${MIRROR_KINDS.scrub}.5) {
            // Foliage seen from beneath is mostly its own shade: darker than from the beach, and
            // darker still the deeper under its top the ray goes in
            float top = islandMirrorSolid(p.xz);
            color *= 0.5 * mix(0.45, 1.0, smoothstep(top - 5.0, top - 0.3, p.y));
        }
        return color;
    }

    // The reflection of the island along a ray from a point on the water: its color, and how much
    // of the pixel it covers (a). Spread is how far apart, as an angle, the reflected rays of the
    // pixel's footprint fan out: a ray that passes over something closer than that, or into it
    // less deep, covers only part of the pixel with it, so the outlines of things soften as the
    // ripples break them up, rather than flickering from one pixel to the next
    vec4 islandMirror(vec3 start, vec3 dir, float spread) {
        vec2 lo = islandMirrorParams.xy;
        float size = 1.0 / islandMirrorParams.z;
        float texels = float(textureSize(islandMirrorMap, 0).x);
        float horiz = length(dir.xz);
        vec2 safe = mix(dir.xz, vec2(1e-5), step(abs(dir.xz), vec2(1e-5)));
        vec2 ta = (lo - start.xz) / safe;
        vec2 tb = (lo + size - start.xz) / safe;
        float tIn = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), 0.0);
        float tOut = min(min(max(ta.x, tb.x), max(ta.y, tb.y)), (islandMirrorParams.w - start.y) / max(dir.y, 1e-4));
        // and within the circle around the island
        vec2 off = start.xz - islandMirrorBounds.xy;
        float ca = max(horiz * horiz, 1e-8);
        float cb = dot(off, dir.xz);
        float disc = cb * cb - ca * (dot(off, off) - islandMirrorBounds.z * islandMirrorBounds.z);
        if (disc < 0.0) {
            tOut = -1.0;
        } else {
            float root = sqrt(disc);
            tIn = max(tIn, (-cb - root) / ca);
            tOut = min(tOut, (-cb + root) / ca);
        }

        // The ray walks the map's blocks, in texels: a reflected ray rises, so it is lowest where
        // it enters a block and highest where it leaves, and if it enters above the block's
        // tallest thing (the smallest blocks, by more than its spread, so a near miss is
        // measured), or above what is solid and leaves beneath the crowns, it clears the whole
        // block, and tries a block twice as big next; otherwise it
        // looks at the block's quarters, down to a single texel, where it meets what stands
        // there exactly: solid from the ground to the top, and a palm's crown between its bottom
        // and its top
        vec2 q0 = (start.xz - lo) * islandMirrorParams.z * texels;
        vec2 dq = safe * islandMirrorParams.z * texels;
        vec2 ahead = step(0.0, dq);
        float found = 0.0;
        float t = tIn;
        float tHit = 0.0;
        bool hitCrown = false;
        float graze = 1e4;      // the least clearance along the ray, as an angle (inside is negative)
        float tGraze = 0.0;
        bool grazeCrown = false;
        float crownTop = 0.0;   // the top of the crown it meets or passes, there
        float grazeTop = 0.0;
        // The palms' crowns: where a ray goes through one is exact for the whole ray, so the walk
        // only notes the palms the texels it looks at name (the first eight), and works out each
        // once, after it: kept out of the walk, the work is light enough to run many steps
        vec4 palmsA = vec4(0.0);
        vec4 palmsB = vec4(0.0);
        float tSolidHit = 1e9;
        if (tIn < tOut && horiz > 1e-3) {
            int level = 3;
            for (int i = 0; i < 32; i++) {
                if (t >= tOut) break;
                float block = exp2(float(level));
                vec2 cell = clamp(floor((q0 + dq * t) / block), vec2(0.0), vec2(texels / block - 1.0));
                vec2 edges = ((cell + ahead) * block - q0) / dq;
                float tExit = min(edges.x, edges.y);
                float y = start.y + dir.y * t;
                float margin = spread * max(t, 1.0);
                float pad = level < 2 ? margin : 0.0;
                vec4 tops = texelFetch(islandMirrorTops, ivec2(cell), level);
                if (y > tops.r + pad && (y > tops.g + pad || start.y + dir.y * tExit < tops.b - pad)) {
                    t = tExit + 1e-3;
                    level = min(level + 1, ${MIRROR_TOP_LEVEL});
                    continue;
                }
                if (level > 0) {
                    level--;
                    continue;
                }
                vec4 m = texelFetch(islandMirrorMap, ivec2(cell), 0);
                // what is solid to the ground, as it is across the texel (see islandMirrorSolid):
                // how far below it the ray is where it enters the texel and where it leaves, and
                // where between it meets it
                vec3 a = start + dir * t;
                vec3 b = start + dir * tExit;
                float fa = islandMirrorSolid(a.xz) - a.y;
                float fb = islandMirrorSolid(b.xz) - b.y;
                float inSolid = max(fa, fb);
                if (inSolid > margin) {
                    tSolidHit = fa >= 0.0 ? t : mix(t, tExit, clamp(fa / min(fa - fb, -1e-6), 0.0, 1.0));
                    break;
                }
                float angle = -inSolid / max(t, 1.0);
                if (angle < graze) {
                    graze = angle;
                    tGraze = t;
                }
                // the palms it names, each noted once
                if (m.g > 0.5 && palmsB.w < 0.5) {
                    for (int c = 0; c < 4; c++) {
                        float palm = islandPalmNamed(m, c);
                        if (palm < 0.5) break;
                        if (any(equal(palmsA, vec4(palm))) || any(equal(palmsB, vec4(palm)))) continue;
                        if (palmsA.w < 0.5) {
                            palmsA = vec4(palm, palmsA.xyz);
                        } else {
                            palmsB = vec4(palm, palmsB.xyz);
                        }
                    }
                }
                t = tExit + 1e-3;
                level = 1;
            }

            // The crowns of the palms it passed: each stretch of the ray inside one, and how deep,
            // by its height and by how far inside the crown's edge it passes halfway through; the
            // nearest it goes into deeply enough is met, and for one it misses, or only clips, how
            // near it comes, where it passes closest to the crown's middle
            float tCrown = 1e9;
            float topCrown = 0.0;
            for (int c = 0; c < 8; c++) {
                float palm = c < 4 ? palmsA[c] : palmsB[c - 4];
                if (palm < 0.5) break;
                vec4 shape = islandPalm(palm);
                vec4 spans = islandCrownSpans(shape, start, dir);
                bool meets = false;
                for (int k = 0; k < 2; k++) {
                    vec2 span = k == 0 ? spans.xy : spans.zw;
                    if (span.x >= span.y || span.y < tIn) continue;
                    meets = true;
                    vec3 at = start + dir * (0.5 * (span.x + span.y));
                    vec3 crown = islandCrown(shape, at);
                    float into = min(min(at.y - crown.y, crown.z - at.y), crown.x);
                    float tInto = max(span.x, tIn);
                    if (into > spread * max(tInto, 1.0)) {
                        if (tInto < tCrown) {
                            tCrown = tInto;
                            topCrown = crown.z;
                        }
                    } else if (-into / max(tInto, 1.0) < graze) {
                        graze = -into / max(tInto, 1.0);
                        tGraze = tInto;
                        grazeCrown = true;
                        grazeTop = crown.z;
                    }
                }
                if (meets) continue;
                float tNear = max(dot(shape.xz - start.xz, dir.xz) / max(horiz * horiz, 1e-8), tIn);
                vec3 at = start + dir * tNear;
                vec3 crown = islandCrown(shape, at);
                float into = min(min(at.y - crown.y, crown.z - at.y), crown.x);
                if (-into / max(tNear, 1.0) < graze) {
                    graze = -into / max(tNear, 1.0);
                    tGraze = tNear;
                    grazeCrown = true;
                    grazeTop = crown.z;
                }
            }

            // What it met first, the solid or a crown; or out of steps, still skimming over
            // something (sand rising as fast as the ray, or the canopy), it leaps on, further each
            // time, and meets what it lands in, or else a crown it is known to go into. The leaps
            // land at the same distances out along every ray, wherever its steps ran out, so
            // neighboring pixels' rays meet the same things
            if (tSolidHit < 1e9 || tCrown <= t) {
                found = 1.0;
                hitCrown = tCrown < tSolidHit;
                tHit = min(tCrown, tSolidHit);
                crownTop = topCrown;
            } else if (t < tOut) {
                float leap = 3.0;
                float tBefore = t;
                for (int i = 0; i < 8; i++) {
                    leap *= 2.0;
                    float tl = leap / horiz;
                    if (tl <= t) continue;
                    if (tl > min(tOut, tCrown)) break;
                    vec3 p = start + dir * tl;
                    vec4 m = textureLod(islandMirrorMap, (p.xz - lo) * islandMirrorParams.z, 0.0);
                    bool inCrown = false;
                    if (m.g > 0.5) {
                        vec3 crown = islandCrown(islandPalm(islandPalmNamed(m, 0)), p);
                        inCrown = crown.x > 0.0 && p.y > crown.y && p.y < crown.z;
                        crownTop = crown.z;
                    }
                    float solidTop = islandMirrorSolid(p.xz);
                    if (p.y < solidTop || inCrown) {
                        found = 1.0;
                        tHit = tl;
                        hitCrown = inCrown && p.y >= solidTop;
                        if (!hitCrown) {
                            // where between the last leap and this one it went into the solid,
                            // halving the stretch, so the hit moves smoothly from ray to ray
                            float tAbove = tBefore;
                            for (int k = 0; k < 5; k++) {
                                float tMid = 0.5 * (tAbove + tHit);
                                vec3 q = start + dir * tMid;
                                if (q.y < islandMirrorSolid(q.xz)) {
                                    tHit = tMid;
                                } else {
                                    tAbove = tMid;
                                }
                            }
                        }
                        break;
                    }
                    tBefore = tl;
                }
                if (found == 0.0 && tCrown < tOut) {
                    found = 1.0;
                    tHit = tCrown;
                    hitCrown = true;
                    crownTop = topCrown;
                }
            }
        }

        float far = tOut;
        float cover = 0.0;
        vec3 color = vec3(0.0);
        if (found > 0.0) {
            far = tHit;
            cover = 1.0;
            color = islandMirrorShade(start + dir * tHit, hitCrown, crownTop);
        } else if (graze < spread) {
            // past it, just: the top of what it passes over or clips, over part of the pixel
            far = tGraze;
            cover = 1.0 - smoothstep(-spread, spread, graze);
            vec3 p = start + dir * tGraze;
            if (!grazeCrown) p.y = min(p.y, islandMirrorSolid(p.xz));
            color = islandMirrorShade(p, grazeCrown, grazeTop);
        }
        // and the jetty, its piles and the boat, where they stand nearer
        float before = far;
        islandMirrorJetty(start, dir, far, color);
        if (far < before) cover = 1.0;
        if (cover <= 0.0) return vec4(0.0);
        return vec4(dynamicSkyHaze(color, start, start + dir * far), cover);
    }
`;

// ---------------------------------------------------------------------------------------------
// The ripples
// ---------------------------------------------------------------------------------------------

/**
 * The ripple map, drawn every frame: each texel the slopes of the ripples' two fields at that
 * point of their tiles, from the little waves they are made of (see makeRippleWaves). Each wave
 * is a cosine across the tile, a whole number of cycles, so the map tiles; the phases turn each
 * frame, each wave at its own speed, so the ripples run downwind and change shape as they go.
 * rg: the first field's slopes, ba: the second's, both stored about 0.5.
 */
export const rippleGLSL = /* glsl */ `
    #define RIPPLE_WAVES ${RIPPLE_WAVES}

    varying vec2 uv0;
    uniform vec4 islandRippleWaves[${RIPPLE_WAVES * 2}];  // xy: cycles across the tile; z: slope; w: phase

    vec2 rippleSlope(int first) {
        vec2 slope = vec2(0.0);
        for (int i = 0; i < RIPPLE_WAVES; i++) {
            vec4 w = islandRippleWaves[first + i];
            slope -= w.xy * (w.z * sin(6.2831853 * dot(w.xy, uv0) + w.w));
        }
        return slope;
    }

    void main(void) {
        vec2 a = rippleSlope(0);
        vec2 b = rippleSlope(RIPPLE_WAVES);
        gl_FragColor = clamp(vec4(a, b) + 0.5, 0.0, 1.0);
    }
`;

// ---------------------------------------------------------------------------------------------
// The rings: ripples spreading from what stands or wades in the water
// ---------------------------------------------------------------------------------------------

/**
 * A ring wave's numbers, for its length in meters: its wavenumber, its frequency, and the speed its
 * groups spread at, by gravity and the water's surface tension. Ripples this short run faster
 * than their groups, so each crest rises at the back of a group and dies at its front.
 *
 * @param {number} length - The wavelength.
 * @returns {{ k: number, omega: number, group: number }} The numbers.
 */
const ringWave = (length) => {
    const k = Math.PI * 2 / length;
    const omega = Math.sqrt(9.81 * k + 7.28e-5 * k * k * k);
    return { k, omega, group: (9.81 + 3 * 7.28e-5 * k * k) / (2 * omega) };
};
const RING_SHORT = { length: 0.08, slope: 0.45, ...ringWave(0.08) };
const RING_LONG = { length: 0.14, slope: 0.34, ...ringWave(0.14) };
const RING_GROUP = (RING_SHORT.group + RING_LONG.group) * 0.5;

/** How far the rings spread from what makes them before they are lost among the ripples. */
const RING_REACH = 2;

/**
 * The wake a walker wading in the sea leaves (see NoonWalk). Each push of its legs through the
 * water, a step planted, a stride, or the water running past a leg that stands still, sends out a
 * train of waves for a moment from where the leg was: the piles' ripples, 8 and 14 cm long, and a
 * swell 28 cm long, whose groups run ahead of theirs, so each push's rings spread apart as they go.
 * As the walker wades on, the trains it leaves spread in rings behind it, each from its own place,
 * and cross. How many pushes the shaders keep, the newest; how long each one's train lasts, in
 * seconds; how long after a push its rings are gone; and how fast they spread, and how far.
 */
const RING_SWELL = { length: 0.28, slope: 0.2, ...ringWave(0.28) };
export const WAKES = 40;
const WAKE_TRAIN = 1.2;
export const WAKE_LIFE = 6;
export const WAKE_SPEED = RING_SWELL.group;
export const WAKE_REACH = RING_REACH;

/**
 * How the water reads the walker's wake map (see wakeGLSL): its slopes as they are, and its
 * rings' curves, too fine to focus the sunlight as much as they would if they were longer, as a
 * twentieth of that.
 */
export const WAKE_RANGE = [1, 32 * 0.05];

/**
 * Draws the wake map (see WAKE_TEXELS in the world), or the part of it that the rings reach,
 * the rest kept clear: at each of its texels, the slopes of the wake's rings, rg; how much they
 * curve the surface, b, the Laplacian of its height, a thirty-second of it, which under a crest
 * converges the sunlight through it and under a trough spreads it (see WAKE_RANGE); and no white
 * water, a. The rings cross water already rippled, which
 * bends them, so they are never quite round, and each push's are stronger to some sides than to
 * others; toward the map's edges they fade. Needs islandWakes, islandWakeBounds and
 * islandWakeArea, which NoonWalk sets, and islandWater and islandRippleMap.
 */
export const wakeMapGLSL = /* glsl */ `
    uniform vec4 islandWater;
    uniform sampler2D islandRippleMap;
    uniform vec4 islandWakes[${WAKES}];     // each push: where, xy; when, z; and how hard, w
    uniform vec4 islandWakeBounds;          // xy, z: a circle that all their rings stay inside
    uniform vec4 islandWakeArea;            // xy: the map's corner; z: its size; w: a texel's

    void main(void) {
        vec2 xz = islandWakeArea.xy + gl_FragCoord.xy * islandWakeArea.w;
        vec2 uv = gl_FragCoord.xy * (islandWakeArea.w / islandWakeArea.z);
        float time = islandWater.y;
        vec3 wake = vec3(0.0);
        if (distance(xz, islandWakeBounds.xy) < islandWakeBounds.z) {
            const vec3 k = vec3(${f(RING_SHORT.k)}, ${f(RING_LONG.k)}, ${f(RING_SWELL.k)});
            const vec3 omega = vec3(${f(RING_SHORT.omega)}, ${f(RING_LONG.omega)}, ${f(RING_SWELL.omega)});
            const vec3 lag = vec3(${f(1 / RING_SHORT.group)}, ${f(1 / RING_LONG.group)}, ${f(1 / RING_SWELL.group)});
            const vec3 slope = vec3(${f(RING_SHORT.slope)}, ${f(RING_LONG.slope)}, ${f(RING_SWELL.slope)});
            xz += (textureLod(islandRippleMap, xz * (1.0 / 7.0), 0.0).rg - 0.5) * 0.2;
            for (int i = 0; i < ${WAKES}; i++) {
                vec4 push = islandWakes[i];
                float age = time - push.z;
                vec2 off = xz - push.xy;
                float r = length(off);
                // what reaches r now left the leg r over its group's speed before: none if the
                // push had not begun then, or was over
                vec3 then = age - r * lag;
                if (push.w <= 0.0 || r < 0.03 || then.z <= 0.0 || then.x >= ${f(WAKE_TRAIN)}) {
                    continue;
                }
                vec3 swell = sin(clamp(then, 0.0, ${f(WAKE_TRAIN)}) * ${f(Math.PI / WAKE_TRAIN)});
                vec2 dir = off / r;
                float phase = fract(push.z * 0.618) * 6.2832;
                float lop = 0.6 + 0.4 * ((dir.x * dir.x - dir.y * dir.y) * cos(phase) + 2.0 * dir.x * dir.y * sin(phase));
                float drive = push.w * lop * inversesqrt(1.0 + r * ${f(1 / 0.135)}) * (1.0 - smoothstep(${f(WAKE_LIFE * 0.6)}, ${f(WAKE_LIFE)}, age));
                vec3 waves = k * r - omega * age + phase * vec3(1.0, 1.7, 2.3);
                vec3 slopes = slope * swell * swell * drive;
                wake += vec3(dir * dot(slopes, sin(waves)), dot(slopes * k, cos(waves)));
            }
        }
        // faded out toward the map's edges, and kept with none exactly 128 of 255, which the
        // texture holds exactly; and no white water
        vec2 edge = min(uv, 1.0 - uv) * islandWakeArea.z;
        wake *= smoothstep(0.0, 1.0, min(edge.x, edge.y));
        gl_FragColor = vec4(clamp(wake * vec3(1.0, 1.0, ${f(1 / 32)}), -1.0, 1.0) * ${f(127 / 255)} + ${f(128 / 255)}, 0.0);
    }
`;

/**
 * The boat's wake under sail (see NoonBoat), drawn into the wake map around it each frame as the
 * walker's is (see wakeMapGLSL), the map spread wider and coarser for it: at each texel, the
 * slopes of the boat's waves, rg, as shares of the steepest the map holds, BOAT_WAKE_SLOPE; and
 * the white water it leaves, a. Its waves are Kelvin's: a point pushed along the water at a
 * steady speed U leaves a train of waves that keeps pace with it, filling a wedge 19.47 degrees
 * either side of its way, in two systems that cross: transverse waves, square to its way and
 * 2 pi U^2 / g long, and shorter divergent ones slanting out from it, the two meeting along the
 * wedge's edges in a line of cusps, where they stand highest. The boat's bow is one such point,
 * and its stern, a length behind, another, weaker. Each texel finds the nearest point of the
 * track the bow has left and how far it lies aside of it, and has there the waves of a point
 * that came straight that far at the speed the boat went then: so the wake follows the boat
 * round its turns. The waves fade the longer ago they were made, and where they are too short for
 * the map; and the map holds how much they focus the sunlight through them too, b, as shares of
 * the most it holds, BOAT_WAKE_FOCUS, so that in the shallows they cast bright bands across the
 * sand. Its white water, in two parts: a curl along each side of the hull from the bow, and
 * the wash behind the stern, churned white at first and soon gone, which leaves a slick of calmer
 * water that widens behind the boat and lasts: the slick as up to a quarter of a, the white water
 * as the rest. How many points of the track the shader keeps, and how far apart in time; how big
 * the map is drawn around the boat, in meters; the steepest slope it holds, and the most focus;
 * and how long after the bow passes its wake is gone.
 */
export const BOAT_TRACK = 64;
export const BOAT_TRACK_STEP = 0.4;
export const BOAT_WAKE_SIZE = 102.4;
export const BOAT_WAKE_SLOPE = 0.6;
export const BOAT_WAKE_FOCUS = 0.4;
export const BOAT_WAKE_LIFE = 26;

/**
 * How much the boat's hull, no point but some 80 cm across where it pushes the water hardest,
 * lowers its shorter waves: by exp(-k^2 b^2 / 4), for a push spread b wide.
 */
const HULL_SPREAD = 0.8 * 0.8 / 4;

export const boatWakeGLSL = /* glsl */ `
    uniform vec4 islandTrack[${BOAT_TRACK}];    // the bow's track, from where it is now back: where, xy; how fast it went there, z; how far back along it, w
    uniform vec4 islandTrackParams;             // x: how many points of it there are; y: the boat's length at its waterline; z: its half beam there; w: how long ago its second point was laid
    uniform vec4 islandWakeArea;                // xy: the map's corner; z: its size; w: a texel's

    // The Kelvin waves of a point that came straight at a speed (given as k0, g over its square),
    // at x behind it along its way and y aside of it, for waves a meter high: their slopes, back
    // along its way and out from it, and the Laplacian of their height; the shorter ones lowered
    // by the hull's breadth
    vec3 islandKelvin(float x, float y, float k0, float texel) {
        if (x < 0.05) return vec3(0.0);
        // where across the wedge: 1 on the line of cusps, beyond which the waves die away
        float q = ${f(Math.sqrt(8))} * y / x;
        float beyond = max(q - 1.0, 0.0);
        float fade = exp(-beyond * beyond * 160.0);
        if (fade < 1e-3) return vec3(0.0);
        float yy = min(y, x * ${f(1 / Math.sqrt(8))});
        float disc = sqrt(max(x * x - 8.0 * yy * yy, 0.0));
        // the two systems, each by the tangent of the angle its crests are turned from square to
        // the way: the transverse waves and the divergent ones
        vec3 wave = vec3(0.0);
        for (int i = 0; i < 2; i++) {
            float tau = i == 0 ? 2.0 * yy / (x + disc) : (x + disc) / max(4.0 * yy, 1e-4);
            float spread = sqrt(1.0 + tau * tau);
            float k = k0 * spread * spread;
            float keep = smoothstep(3.0 * texel, 6.0 * texel, 6.2832 / k) * exp(-k * k * ${f(HULL_SPREAD)});
            if (keep <= 1e-3) continue;
            float phase = k0 * (x - y * tau) * spread;
            wave -= vec3(sin(phase) * k0 * spread * vec2(1.0, -tau), cos(phase) * k * k) * keep;
        }
        // highest along the line of cusps, and lower the further behind
        float cusp = 1.0 + 1.2 * exp(-(q - 1.0) * (q - 1.0) * 40.0);
        return wave * fade * cusp * smoothstep(0.0, 1.0, x) * inversesqrt(1.0 + x * ${f(1 / 6)});
    }

    // how long ago the bow passed a point of its track
    float islandTrackAge(int i) {
        return i == 0 ? 0.0 : islandTrackParams.w + float(i - 1) * ${f(BOAT_TRACK_STEP)};
    }

    void main(void) {
        vec2 xz = islandWakeArea.xy + gl_FragCoord.xy * islandWakeArea.w;
        vec2 uv = gl_FragCoord.xy * (islandWakeArea.w / islandWakeArea.z);
        float texel = islandWakeArea.w;
        float hullLength = islandTrackParams.y;
        float halfBeam = islandTrackParams.z;

        // the nearest point of the track: found among every fourth point first, then along the
        // stretches either side of that one; how far back along the track from the bow, how far
        // aside of it and which way, the way back there, and how fast the boat went there and how
        // long ago. Water too far from the track for any wake is left at once
        int count = int(islandTrackParams.x);
        int near = 0;
        float nearest = 1e12;
        for (int i = 0; i < ${BOAT_TRACK}; i += 4) {
            if (i >= count) break;
            vec2 o = xz - islandTrack[i].xy;
            float d2 = dot(o, o);
            if (d2 < nearest) {
                nearest = d2;
                near = i;
            }
        }
        float best = 1e12;
        float back = 0.0;
        vec2 way = vec2(0.0, 1.0);
        vec2 off = vec2(0.0);
        float speed = 0.0;
        float age = 0.0;
        if (nearest < ${f(36 * 36)}) {
            int first = max(near - 4, 0);
            for (int j = 0; j < 8; j++) {
                int i = first + j;
                if (i + 1 >= count) break;
                vec4 a = islandTrack[i];
                vec4 b = islandTrack[i + 1];
                vec2 ab = b.xy - a.xy;
                float span = max(length(ab), 1e-4);
                vec2 dir = ab / span;
                // (ahead of the bow, its first stretch runs on)
                float h = clamp(dot(xz - a.xy, dir), i == 0 ? -1e4 : 0.0, span);
                vec2 o = xz - a.xy - dir * h;
                float d2 = dot(o, o);
                if (d2 < best) {
                    float along = clamp(h / span, 0.0, 1.0);
                    best = d2;
                    back = a.w + h;
                    way = dir;
                    off = o;
                    speed = max(mix(a.z, b.z, along), 0.0);
                    age = mix(islandTrackAge(i), islandTrackAge(i + 1), along);
                }
            }
        }
        float aside = sqrt(best);
        vec2 outward = aside > 1e-4 ? off / aside : vec2(-way.y, way.x);
        float strength = (1.0 - smoothstep(${f(BOAT_WAKE_LIFE * 0.55)}, ${f(BOAT_WAKE_LIFE)}, age)) * smoothstep(0.3, 1.2, speed);

        vec2 slope = vec2(0.0);
        float focus = 0.0;
        float wash = 0.0;
        if (count > 1 && strength > 0.0) {
            // the waves of the bow, and of the stern a length behind, lower; the faster the boat
            // goes, the longer and higher they are. Under a crest, curved down, the sunlight
            // through it converges, by a quarter of its curve, one less one over the water's
            // index, for each meter it goes down; under a trough it spreads
            float k0 = 9.81 / max(speed * speed, 0.04);
            float height = 0.26 * min(speed * speed * ${f(1 / 9)}, 1.6) * strength;
            vec3 waves = islandKelvin(back, aside, k0, texel) + 0.6 * islandKelvin(back - hullLength, aside, k0, texel);
            slope = (waves.x * way + waves.y * outward) * height;
            focus = 0.25 * waves.z * height;

            // the white water: a curl along each side from the bow, hugging the hull as it
            // widens; and behind the stern, the wash, churned white as the stern passes and soon
            // gone, and the slick it leaves, widening slowly
            float pace = min(speed * ${f(1 / 3)}, 1.4);
            float hull = halfBeam * sqrt(clamp(back * ${f(1 / 2.2)}, 0.0, 1.0));
            float curl = (1.0 - smoothstep(0.0, 0.18, abs(aside - hull - 0.06))) * smoothstep(-0.3, 0.1, back) * (1.0 - smoothstep(0.6, 2.4, back));
            float behind = back - hullLength;
            float sternAge = max(age - hullLength / max(speed, 0.5), 0.0);
            float strip = smoothstep(-0.5, 0.5, behind) * (1.0 - smoothstep(0.5, 1.0, aside / (halfBeam * 0.8 + 0.05 * max(behind, 0.0))));
            float white = clamp(curl * pace * pace * 0.7 + strip * exp(-sternAge * 0.6) * pow(pace, 1.5) * 0.7, 0.0, 1.0);
            float slick = strip * exp(-sternAge * 0.05);
            wash = (0.25 * slick + 0.75 * white) * strength;
        }

        // faded out toward the map's edges
        vec2 edge = min(uv, 1.0 - uv) * islandWakeArea.z;
        float edges = smoothstep(0.0, 4.0, min(edge.x, edge.y));
        vec3 shares = vec3(slope * ${f(1 / BOAT_WAKE_SLOPE)}, focus * ${f(1 / BOAT_WAKE_FOCUS)}) * edges;
        gl_FragColor = vec4(clamp(shares, -1.0, 1.0) * ${f(127 / 255)} + ${f(128 / 255)}, wash * edges);
    }
`;

/**
 * The wake as the water and the floor read it, from the wake map (see wakeMapGLSL and
 * boatWakeGLSL): islandWakeSample(xz) gives its slopes at a point on the water, xy; how much it
 * focuses the sunlight through it there, z, for each meter the light goes down, crests focusing
 * it and troughs spreading it; and the white water it leaves, w. islandWakeAt(xz) gives the
 * first three. None while there is no wake.
 */
const wakeGLSL = /* glsl */ `
    uniform sampler2D islandWakeMap;
    uniform vec4 islandWakeParams;          // xy: the map's corner; z: one over its size; w: 1 while there is a wake
    uniform vec2 islandWakeRange;           // the steepest slope the map holds, and the most it focuses the sunlight

    vec4 islandWakeSample(vec2 xz) {
        if (islandWakeParams.w == 0.0) {
            return vec4(0.0);
        }
        vec4 wake = texture(islandWakeMap, (xz - islandWakeParams.xy) * islandWakeParams.z);
        return vec4((wake.xyz - ${f(128 / 255)}) * ${f(255 / 127)} * islandWakeRange.xxy, wake.w);
    }

    vec3 islandWakeAt(vec2 xz) {
        return islandWakeSample(xz).xyz;
    }
`;

/**
 * The sea floor beneath the wake. islandWakeFloor(position) gives how far aside the wake's rings
 * show a point of it, in meters, the further the deeper it lies, and sets islandWakeLight to how
 * they focus the sunlight on it, from the rings where that sunlight came through the surface:
 * bright bands under their crests, the rings' caustics. Needs islandWater, islandRefracted and
 * wakeGLSL.
 */
const wakeFloorGLSL = /* glsl */ `
    float islandWakeLight = 1.0;

    vec2 islandWakeFloor(vec3 position) {
        float under = islandWater.z < 0.5 ? max(islandWater.x - position.y, 0.0) : 0.0;
        vec3 wake = islandWakeAt(position.xz - islandRefracted.xz * (under / max(-islandRefracted.y, 0.2)));
        islandWakeLight = 1.0 + clamp(-under * wake.z, -0.3, 0.45);
        return wake.xy * (0.25 * under);
    }
`;

// ---------------------------------------------------------------------------------------------
// The medium: the air and the sea between a surface and the eye
// ---------------------------------------------------------------------------------------------

/**
 * How far the view of a point under the water is bent aside by the ripples on the surface it is
 * seen through, across the screen, in shares of its width and height. The light from the point
 * leaves the water through a tilted patch of the surface, and so reaches the eye from a little to
 * one side, the more the deeper the point lies under it (in a few centimeters of water, the floor
 * barely wavers, and a pile's foot wavers more than where it leaves the water): so the ripples,
 * as they run, set the whole view through the water wavering, the floor, the corals and the
 * piles together. None with the eye under the water. Far off, where the ripples are finer than a
 * pixel, a little of it stays, as in the water's shader. Needs islandEye, islandWater,
 * islandWind, islandRippleMap, islandHeightMap and islandHeightParams.
 */
const bentGLSL = /* glsl */ `
    vec2 islandBent(vec3 position) {
        float level = islandWater.x;
        if (position.y >= level || islandWater.z > 0.5) {
            return vec2(0.0);
        }
        // where the view crosses the surface, and how deep the water is there
        float t = (islandEye.y - level) / (islandEye.y - position.y);
        vec2 crossing = islandEye.xz + (position.xz - islandEye.xz) * t;
        float dist = distance(islandEye, position) * t;
        float depth = level - textureLod(islandHeightMap, (crossing - islandHeightParams.xy) * islandHeightParams.z, 0.0).r;
        // the ripples' slopes there (see the water's shader), which die in a film of water
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
        vec2 slope1 = textureLod(islandRippleMap, crossing * (1.0 / 9.0), 0.0).rg - 0.5;
        vec2 slope2 = (textureLod(islandRippleMap, turn * crossing * (1.0 / 3.7), 0.0).ba - 0.5) * turn;
        vec2 ripple = (slope1 * 0.55 + slope2 * 0.35) * islandWind.z * smoothstep(0.02, 0.5, depth) * mix(0.25, 1.0, 1.0 - smoothstep(120.0, 900.0, dist));
        // and the deeper the point lies under the surface, the further aside: none at the
        // surface itself, so what stands up out of the water stays still above it
        return ripple * 0.045 * clamp((level - position.y) * 0.6, 0.0, 1.0) / max(dist * 0.08, 1.0);
    }
`;

/** What the vertex shaders of the island's lit materials share: the bend's uniforms and it. */
const vertexGLSL = /* glsl */ `
    uniform vec3 islandEye;
    uniform vec4 islandWater;
    uniform vec4 islandWind;
    uniform sampler2D islandRippleMap;
    uniform highp sampler2D islandHeightMap;
    uniform vec4 islandHeightParams;

    ${bentGLSL}
`;

/**
 * The end of a lit material's vertex shader: under the water, a point is drawn where the ripples
 * bend the view of it to (see islandBent).
 */
const bendVertexGLSL = /* glsl */ `
    #ifdef FORWARD_PASS
        gl_Position.xy += islandBent(vPositionW) * 2.0 * gl_Position.w;
    #endif
`;

/**
 * Declarations and functions every lit material on the island shares. The uniforms are global,
 * set once a frame by the noonLight script through the device's scope.
 */
const mediumGLSL = /* glsl */ `
    uniform vec3 islandEye;
    uniform vec4 islandWater;           // x: sea level; y: the sea's clock; z: 1 with the eye under water; w: caustics frame
    uniform vec3 islandExtinction;      // how fast the water dims a view through it, per meter, per channel
    uniform vec3 islandDownwelling;     // how fast it dims the daylight coming down through it
    uniform vec3 islandScatter;         // the color the water itself glows, lit from above
    uniform vec3 islandSunDirection;    // toward the sun
    uniform highp sampler3D islandCaustics;
    uniform vec4 islandCausticParams;   // x: tiles per meter; y: strength
    uniform vec3 islandRefracted;       // the way sunlight travels under the water
    uniform sampler2D islandCanopyMap;  // r: how much sky the jungle's crowns hide; g: how high they reach; b: the wrack
    uniform vec4 islandCanopyParams;    // xy: the canopy map's corner; z: one over its size
    uniform sampler2D islandContactMap; // how much sky what stands on the ground hides from it, around the eye
    uniform vec4 islandContactParams;   // xy: the contact map's corner; z: one over its size
    uniform highp sampler2D islandHeightMap;
    uniform vec4 islandHeightParams;    // xy: the heightfield's corner; z: one over its size
    uniform vec3 islandBounce;          // the sunlit sand's light, bounced back up
    uniform vec4 islandWind;            // z: the ripples' strength
    uniform sampler2D islandRippleMap;
    #if !defined(SCREENSIZE) && !defined(LIT_SCREEN_SIZE)
        #define SCREENSIZE
        uniform vec4 screen_size;       // the engine's: width, height, and one over each, in pixels
    #endif

    ${bentGLSL}

    // The sunlight the ground bounces back up onto whatever faces sideways or down above it: on a
    // white beach at noon, the brightest light on the shaded side of a trunk, a pile or a hull.
    // Beneath the jungle's crowns the ground is in their shade and bounces little; over the sea,
    // the sand below bounces less the deeper the water over it, and none where it is deep; and it
    // fades with height, as the sand fills less of what a point sees below it
    vec3 islandGroundBounce(vec3 position, vec3 normal) {
        float ground = texture(islandHeightMap, (position.xz - islandHeightParams.xy) * islandHeightParams.z).r;
        float cover = texture(islandCanopyMap, (position.xz - islandCanopyParams.xy) * islandCanopyParams.z).r;
        float near = 1.0 - smoothstep(2.0, 12.0, position.y - ground);
        float shore = smoothstep(-1.5, 0.3, ground - islandWater.x) * smoothstep(-0.1, 0.1, position.y - islandWater.x);
        return islandBounce * (0.5 - 0.5 * normal.y) * near * shore * (1.0 - 0.85 * cover);
    }

    // How much of the sky the jungle's crowns hide from a point: none at the top of the canopy,
    // more the deeper beneath it, most on the forest floor
    float islandCanopyShade(vec3 position) {
        vec4 canopy = texture(islandCanopyMap, (position.xz - islandCanopyParams.xy) * islandCanopyParams.z);
        float ground = texture(islandHeightMap, (position.xz - islandHeightParams.xy) * islandHeightParams.z).r;
        float top = canopy.g * 31.875;
        return canopy.r * (1.0 - smoothstep(top * 0.45, top + 0.5, position.y - ground));
    }

    // How much of the sky the corals, trunks and piles standing about a point on the ground hide
    // from it. The map is painted only around the eye, and the reef only drawn within 95 m of it,
    // so the shade fades out before either ends, where it is too small to miss
    float islandContactGround(vec2 xz) {
        float contact = texture(islandContactMap, (xz - islandContactParams.xy) * islandContactParams.z).r;
        return contact * (1.0 - smoothstep(55.0, 80.0, distance(xz, islandEye.xz)));
    }

    // And from a point on something standing there, less the higher above the ground it is
    float islandContact(vec3 position) {
        float ground = texture(islandHeightMap, (position.xz - islandHeightParams.xy) * islandHeightParams.z).r;
        return islandContactGround(position.xz) * (1.0 - smoothstep(0.0, 0.6, position.y - ground));
    }

    // The engine's dynamic sky: its haze, the aerial perspective, fades whatever the air lies
    // over into the color of the sky behind it, densest at the sea and thinning with height
    #include "dynamicSkyHazePS"

    // Haze over the part of a view that runs through the air, which ends where the view meets the
    // water when the eye and the surface are on either side of it
    vec3 islandAir(vec3 color, vec3 position, float air) {
        vec3 ray = position - islandEye;
        float dist = length(ray);
        return dynamicSkyHaze(color, islandEye, islandEye + ray * (air / max(dist, 1e-4)));
    }

    // The color of a surface at a position, as the eye sees it through whatever air and water lie
    // between. Under the water the light has come down through the sea to reach the surface,
    // and goes on through it to the eye, and both ways it is dimmed, red first, while the water
    // scatters its own blue green glow into the view. Where the eye is on one side of the surface
    // and the point on the other, the water's surface adds the rest: its shader handles that part.
    vec3 islandMedium(vec3 color, vec3 position) {
        float level = islandWater.x;
        vec3 ray = position - islandEye;
        float dist = length(ray);
        float below = level - position.y;
        float eyeBelow = level - islandEye.y;
        if (eyeBelow > 0.0) {
            if (below > 0.0) {
                color *= exp(-islandDownwelling * below);
                vec3 through = exp(-islandExtinction * dist);
                // the water's glow, mostly that of the water around the eye, so the view fades
                // into one blue in every direction
                vec3 glow = islandScatter * exp(-islandDownwelling * mix(eyeBelow, below, 0.12) * 0.7);
                return color * through + glow * (1.0 - through);
            }
            float air = dist * (-below) / max(eyeBelow - below, 1e-4);
            return islandAir(color, position, air);
        }
        if (below > 0.0) {
            float water = dist * below / max(below - eyeBelow, 1e-4);
            color *= exp(-islandDownwelling * below);
            vec3 through = exp(-islandExtinction * water);
            vec3 glow = islandScatter * exp(-islandDownwelling * min(below, 8.0) * 0.2);
            return color * through + glow * (1.0 - through);
        }
        return islandAir(color, position, dist);
    }

    // The caustics under the waves: the sunlight the surface focuses into a moving net of bright
    // lines on whatever lies below it, projected along the bent sunbeams from where they came
    // through the surface. The pattern is sharpest a meter or two down, and blurs out with depth.
    float islandCaustic(vec3 position) {
        float depth = islandWater.x - position.y;
        if (depth <= 0.0) {
            return 1.0;
        }
        vec2 entry = position.xz + islandRefracted.xz * (depth / max(-islandRefracted.y, 0.3));
        float fine = texture(islandCaustics, vec3(entry * islandCausticParams.x, islandWater.w)).r * 4.0;
        float broad = texture(islandCaustics, vec3(entry * islandCausticParams.x * 0.31 + vec2(0.37, 0.61), islandWater.w + 0.43)).r * 4.0;
        float c = fine * (0.5 + 0.5 * broad);
        float focus = smoothstep(0.0, 0.9, depth) * mix(1.0, 0.35, smoothstep(2.0, 18.0, depth));
        float near = 1.0 - smoothstep(30.0, 75.0, distance(position, islandEye));
        return max(mix(1.0, c, islandCausticParams.y * focus * near), 0.0);
    }
`;

/** The fog chunk: the island's air and sea instead of the engine's fog. */
const fogGLSL = /* glsl */ `
    float dBlendModeFogFactor = 1.0;

    #ifdef VERTEXSHADER
        vec3 addFog(vec3 color, float depth) {
            return color;
        }
    #else
        vec3 addFog(vec3 color) {
            return islandMedium(color, vPositionW);
        }
    #endif
`;

/**
 * Diffuse lighting with the caustics in it: the sun's light, focused by the waves, and on the sea
 * floor, by a wading walker's wake too (see islandWakeFloor).
 */
const causticDiffuseGLSL = /* glsl */ `
    float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
        float light = max(dot(worldNormal, -lightDirNorm), 0.0) * islandCaustic(vPositionW);
        #ifdef ISLAND_WAKE
        light *= islandWakeLight;
        #endif
        return light;
    }
`;

/**
 * Ambient occlusion: how much of the sky's light a point takes. Beneath the jungle's canopy, the
 * crowns hide most of the sky, so the forest floor, and the ferns, bushes and trunks on it, take
 * little of it; and low on whatever stands on the ground, a coral or a trunk, what stands about it
 * hides more. A material takes this chunk only with an ao map set, which switches the engine's
 * ambient occlusion on; the map itself is read only where the material bakes its own occlusion
 * into it (see bakeOcclusionMap), where its parts hide the sky from each other. It dims the sky's
 * light only, never the sun's.
 *
 * @param {boolean} [mapped] - Whether the material's ao map holds its own occlusion.
 * @returns {string} The chunk.
 */
const occlusionGLSL = (mapped = false) => /* glsl */ `
    #ifdef FORWARD_PASS
        void getAO() {
            dAo = (1.0 - 0.6 * islandCanopyShade(vPositionW)) * (1.0 - islandContact(vPositionW));
            ${mapped ? 'dAo *= texture2DBias({STD_AO_TEXTURE_NAME}, {STD_AO_TEXTURE_UV}, {STD_TEXTURE_BIAS}).{STD_AO_TEXTURE_CHANNEL};' : ''}
        }
    #else
        void getAO() {
            dAo = 1.0;
        }
    #endif
`;

/**
 * Draws a model's parts into a map laid out over them (see unwrap in the meshes), each triangle
 * where its texture coordinates put it, carrying where each point of it lies and the way it faces
 * to occlusionBakeGLSL: in the frame of the tree of boxes the rays search (see occlusionBvh in the
 * meshes), which bakeMatrix carries the part into.
 */
export const occlusionBakeVS = /* glsl */ `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aUv1;

    uniform mat4 bakeMatrix;

    varying vec3 vPosition;
    varying vec3 vNormal;

    void main(void) {
        vPosition = (bakeMatrix * vec4(aPosition, 1.0)).xyz;
        vNormal = mat3(bakeMatrix) * aNormal;
        gl_Position = vec4(aUv1 * 2.0 - 1.0, 0.0, 1.0);
    }
`;

/**
 * Bakes the occlusion at a texel's point on a model (see bakeOcclusionMap): how much of the sky
 * it sees past the model's parts, and the ground, looking out in bakeRays directions over the
 * hemisphere its normal faces, as many toward its pole as the light from there is worth. A part
 * close by hides the sky that way all but wholly, one halfway to the edge of reach three quarters
 * of it, and one at the edge hardly at all, so the shade is deep in a joint and fades out before
 * the reach. Each ray finds the nearest of the model's triangles down a tree of boxes over them
 * (see occlusionBvh in the meshes), from the deepest node that holds all those within reach of
 * the texel, the nearer of a node's two children first, putting the other by for later and
 * skipping any box past the nearest hit so far; then it steps along over the ground. Each
 * texel's directions are turned a little differently, so the bake's error is a fine grain that
 * occlusionFillGLSL evens out. Red is the occlusion; green, that the texel lies on the model.
 */
export const occlusionBakeGLSL = /* glsl */ `
    uniform highp sampler2D bakeNodes;      // four texels each: for each child, its box's lowest corner and what it holds, then its highest corner and how many triangles
    uniform highp sampler2D bakeTriangles;  // three texels each: a corner, and the edges from it
    uniform float bakeReach;
    uniform float bakeRays;
    uniform vec4 bakeGround;                // xyz: the tree's corner in the world; w: 1 if the ground hides the sky
    uniform highp sampler2D bakeHeightMap;
    uniform vec4 bakeHeightParams;

    varying vec3 vPosition;
    varying vec3 vNormal;

    // Where a ray enters a box, if it does before best; else further
    float bakeBox(vec3 o, vec3 inverse, vec3 lo, vec3 hi, float best) {
        vec3 a = (lo - o) * inverse;
        vec3 b = (hi - o) * inverse;
        vec3 near = min(a, b);
        vec3 far = max(a, b);
        float enter = max(max(near.x, near.y), max(near.z, 0.0));
        float leave = min(min(far.x, far.y), min(far.z, best));
        return enter <= leave ? enter : 1e30;
    }

    // The nearest of a leaf's triangles a ray hits, if nearer than best: four at a time, their
    // texels fetched together (any past the leaf's end fetched too, but not counted)
    float bakeLeaf(vec3 o, vec3 d, float first, float count, float best) {
        uint end = uint(first + count);
        for (uint t = uint(first); t < end; t += 4u) {
            for (int k = 0; k < 4; k++) {
                uint i = t + uint(k);
                ivec2 at = ivec2(int(i & 1023u) * 3, int(i >> 10u));
                vec3 corner = texelFetch(bakeTriangles, at, 0).xyz;
                vec3 e1 = texelFetch(bakeTriangles, at + ivec2(1, 0), 0).xyz;
                vec3 e2 = texelFetch(bakeTriangles, at + ivec2(2, 0), 0).xyz;
                // Moller-Trumbore, either face
                vec3 p = cross(d, e2);
                float det = dot(e1, p);
                float inv = 1.0 / det;
                vec3 q0 = o - corner;
                float u = dot(q0, p) * inv;
                vec3 q = cross(q0, e1);
                float v = dot(d, q) * inv;
                float hit = dot(e2, q) * inv;
                if (i < end && abs(det) > 1e-12 && u >= 0.0 && v >= 0.0 && u + v <= 1.0 && hit > 1e-4 && hit < best) best = hit;
            }
        }
        return best;
    }

    // Where a texel's rays start down the tree: the deepest node holding every triangle within
    // reach of it, down from the root while the box that reach takes in about it meets only one
    // child, a node
    uint bakeEntry(vec3 o) {
        vec3 lo = o - bakeReach;
        vec3 hi = o + bakeReach;
        uint node = 0u;
        for (int depth = 0; depth < ${BVH_DEPTH}; depth++) {
            ivec2 at = ivec2(int(node & 1023u) * 4, int(node >> 10u));
            vec4 lo0 = texelFetch(bakeNodes, at, 0);
            vec4 hi0 = texelFetch(bakeNodes, at + ivec2(1, 0), 0);
            vec4 lo1 = texelFetch(bakeNodes, at + ivec2(2, 0), 0);
            vec4 hi1 = texelFetch(bakeNodes, at + ivec2(3, 0), 0);
            bool meets0 = (hi0.w > 0.0 || lo0.w > 0.0) && all(lessThanEqual(lo0.xyz, hi)) && all(lessThanEqual(lo, hi0.xyz));
            bool meets1 = (hi1.w > 0.0 || lo1.w > 0.0) && all(lessThanEqual(lo1.xyz, hi)) && all(lessThanEqual(lo, hi1.xyz));
            if (meets0 && !meets1 && hi0.w == 0.0) {
                node = uint(lo0.w);
            } else if (meets1 && !meets0 && hi1.w == 0.0) {
                node = uint(lo1.w);
            } else {
                break;
            }
        }
        return node;
    }

    float bakeNearest(vec3 o, vec3 d, uint entry) {
        vec3 way = vec3(d.x < 0.0 ? min(d.x, -1e-6) : max(d.x, 1e-6),
                        d.y < 0.0 ? min(d.y, -1e-6) : max(d.y, 1e-6),
                        d.z < 0.0 ? min(d.z, -1e-6) : max(d.z, 1e-6));
        vec3 inverse = 1.0 / way;
        float best = bakeReach;
        // the nodes put by, the last the next to visit
        uint later[${BVH_DEPTH}];
        int count = 0;
        uint node = entry;
        for (int visits = 0; visits < 4096; visits++) {
            ivec2 at = ivec2(int(node & 1023u) * 4, int(node >> 10u));
            vec4 lo0 = texelFetch(bakeNodes, at, 0);
            vec4 hi0 = texelFetch(bakeNodes, at + ivec2(1, 0), 0);
            vec4 lo1 = texelFetch(bakeNodes, at + ivec2(2, 0), 0);
            vec4 hi1 = texelFetch(bakeNodes, at + ivec2(3, 0), 0);
            float t0 = bakeBox(o, inverse, lo0.xyz, hi0.xyz, best);
            float t1 = bakeBox(o, inverse, lo1.xyz, hi1.xyz, best);
            // a leaf's triangles at once
            if (hi0.w > 0.0 && t0 < best) best = bakeLeaf(o, d, lo0.w, hi0.w, best);
            if (hi1.w > 0.0 && t1 < best) best = bakeLeaf(o, d, lo1.w, hi1.w, best);
            // a node's children: the nearer first
            bool in0 = hi0.w == 0.0 && lo0.w > 0.0 && t0 < best;
            bool in1 = hi1.w == 0.0 && lo1.w > 0.0 && t1 < best;
            if (in0 && in1) {
                bool first0 = t0 <= t1;
                later[count++] = uint(first0 ? lo1.w : lo0.w);
                node = uint(first0 ? lo0.w : lo1.w);
            } else if (in0) {
                node = uint(lo0.w);
            } else if (in1) {
                node = uint(lo1.w);
            } else if (count > 0) {
                node = later[--count];
            } else {
                break;
            }
        }
        if (bakeGround.w > 0.5) {
            for (int k = 1; k <= 6; k++) {
                float t = float(k) / 6.0 * best;
                vec3 p = bakeGround.xyz + o + d * t;
                if (p.y < textureLod(bakeHeightMap, (p.xz - bakeHeightParams.xy) * bakeHeightParams.z, 0.0).r) {
                    best = t;
                    break;
                }
            }
        }
        return best;
    }

    void main(void) {
        vec3 n = normalize(vNormal);
        vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 t2 = cross(n, t1);
        // a little off the surface, the directions turned by an interleaved gradient noise
        vec3 o = vPosition + n * 0.002;
        float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        uint entry = bakeEntry(o);
        float hidden = 0.0;
        for (float i = 0.0; i < bakeRays; i++) {
            float r = sqrt((i + 0.5) / bakeRays);
            float angle = i * 2.39996323 + turn;
            vec3 d = t1 * (r * cos(angle)) + t2 * (r * sin(angle)) + n * sqrt(1.0 - r * r);
            float t = bakeNearest(o, d, entry) / bakeReach;
            hidden += 1.0 - t * t;
        }
        gl_FragColor = vec4(1.0 - hidden / bakeRays, 1.0, 0.0, 1.0);
    }
`;

/**
 * Finishes a baked occlusion map (see occlusionBakeGLSL): each texel on the model evened out
 * with those about it on the model, and each texel about a chart, in the gap between charts,
 * filled from the nearest of the chart's own, so filtering at a chart's edge finds its own
 * shade. A texel with nothing near is left unshaded.
 */
export const occlusionFillGLSL = /* glsl */ `
    uniform highp sampler2D occlusionBaked;

    void main(void) {
        ivec2 size = textureSize(occlusionBaked, 0);
        ivec2 here = ivec2(gl_FragCoord.xy);
        bool on = texelFetch(occlusionBaked, here, 0).g > 0.5;
        int reach = on ? 1 : 3;
        float sum = 0.0;
        float weight = 0.0;
        float nearest = 1e9;
        for (int y = -3; y <= 3; y++) {
            for (int x = -3; x <= 3; x++) {
                if (abs(x) > reach || abs(y) > reach) continue;
                vec2 texel = texelFetch(occlusionBaked, clamp(here + ivec2(x, y), ivec2(0), size - 1), 0).rg;
                if (texel.y < 0.5) continue;
                float d = float(x * x + y * y);
                if (on) {
                    float w = 1.0 / (1.0 + d);
                    sum += texel.x * w;
                    weight += w;
                } else if (d < nearest + 0.5) {
                    if (d < nearest - 0.5) {
                        nearest = d;
                        sum = 0.0;
                        weight = 0.0;
                    }
                    sum += texel.x;
                    weight += 1.0;
                }
            }
        }
        gl_FragColor = vec4(weight > 0.0 ? sum / weight : 1.0);
    }
`;

/**
 * The light a surface gives back without the sun or the sky lighting it directly: the sunlit
 * ground's light bounced up onto it (islandGroundBounce), and for leaves, the sunlight that has
 * passed through the leaves above and bounced between them, green-gold, lighting the shaded
 * leaves inside a crown far more than the sky alone does; without it a crown goes black inside,
 * and a jungle with it (islandLeafFill is the sun's light times the fraction that gets through;
 * what lies on the beach takes none, see foliageChunks). Both take the surface's own color, and
 * as much of the canopy's and its own shade as the sky's light does (dAo, see occlusionGLSL).
 *
 * @param {boolean} [leaves] - Whether it is for leaves.
 * @returns {string} The chunk.
 */
const bounceGLSL = (leaves = false) => /* glsl */ `
    ${leaves ? 'uniform vec3 islandLeafFill;' : ''}

    void getEmission() {
        #ifdef FORWARD_PASS
            vec3 light = islandGroundBounce(vPositionW, dNormalW)${leaves ? ' + islandLeafFill * litAsLeaves' : ''};
            #ifdef STD_AO
                light *= dAo;
            #endif
            dEmission = dAlbedo * light;
        #else
            dEmission = vec3(0.0);
        #endif
    }
`;

/**
 * The air before the far islands, 15 to 25 km out. The sky's haze thins over 250 m of height,
 * too quickly for a mountain that far off: through it a far island's peaks would stand out dark
 * while its ridges and its foot vanished, where in photographs the whole island is one tone of
 * the sky's blue, only a little paler at its foot. Here the haze thins over a kilometer instead,
 * at under a third of its density at sea level, so a peak and the ridges below it fade alike.
 */
export const farIslandChunks = {
    fogPS: /* glsl */ `
        float dBlendModeFogFactor = 1.0;

        #ifdef VERTEXSHADER
            vec3 addFog(vec3 color, float depth) {
                return color;
            }
        #else
            vec3 addFog(vec3 color) {
                const float thin = 1.0 / 1000.0;
                const float share = 0.3;
                float h0 = islandEye.y - dynSkyHaze.z;
                float h1 = vPositionW.y - dynSkyHaze.z;
                float x = thin * (h1 - h0);
                float e0 = exp(-thin * h0);
                float density = abs(x) < 1e-3 ? e0 * (1.0 - 0.5 * x) : (e0 - exp(-thin * h1)) / x;
                float amount = 1.0 - exp(-dynSkyHaze.x * share * density * distance(vPositionW, islandEye));
                return mix(color, dynamicSkyHazeColor(vPositionW - islandEye), amount);
            }
        #endif
    `
};

/**
 * The chunks every lit material on the island takes: the medium, the fog and the caustics, and
 * under the water, the ripples' bend of the view.
 *
 * @param {string} [declarations] - The material's own declarations, after the shared ones.
 * @param {object} [options] - Options.
 * @param {string} [options.vertexDeclarations] - Its vertex shader's own declarations.
 * @param {string} [options.vertexEnd] - Its own end to its vertex shader.
 * @param {boolean} [options.bends] - Whether its points are moved where the ripples bend the view
 * of them to; a surface that bends what it shows instead takes false.
 * @returns {Record<string, string>} The chunks.
 */
export const litChunks = (declarations = '', { vertexDeclarations = '', vertexEnd = '', bends = true } = {}) => ({
    litUserDeclarationPS: mediumGLSL + declarations,
    litUserDeclarationVS: vertexGLSL + vertexDeclarations,
    litUserMainEndVS: (bends ? bendVertexGLSL : '') + vertexEnd,
    fogPS: fogGLSL,
    lightDiffuseLambertPS: causticDiffuseGLSL,
    aoPS: occlusionGLSL(),
    emissivePS: bounceGLSL()
});

/** Whether a surface of the jetty or the boat stays dry below sea level: 1 if so, else 0. */
const propDryGLSL = /* glsl */ `
    uniform float propDry;
`;

/**
 * Chunk overrides for the jetty and the boat. A surface below sea level that stays dry, inside the
 * boat's hull, takes the air between it and the eye as if it lay at the surface, with none of the
 * sea's dimming, glow, caustics or bend. Whether a surface does is a uniform, propDry, which every
 * material that takes these sets, rather than chunks of its own, so the dry and the wet surfaces
 * share their shaders. The shade their parts throw on each other is read from their ao maps,
 * baked for them (see bakeOcclusionMap).
 */
export const propChunks = {
    ...litChunks(propDryGLSL, {
        bends: false,
        vertexDeclarations: propDryGLSL,
        vertexEnd: /* glsl */ `
            #ifdef FORWARD_PASS
                gl_Position.xy += islandBent(vPositionW) * 2.0 * gl_Position.w * (1.0 - propDry);
            #endif
        `
    }),
    aoPS: occlusionGLSL(true),
    fogPS: /* glsl */ `
        float dBlendModeFogFactor = 1.0;

        #ifdef VERTEXSHADER
            vec3 addFog(vec3 color, float depth) {
                return color;
            }
        #else
            vec3 addFog(vec3 color) {
                vec3 p = vPositionW;
                if (propDry > 0.5) p.y = max(p.y, islandWater.x);
                return islandMedium(color, p);
            }
        #endif
    `,
    lightDiffuseLambertPS: /* glsl */ `
        float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
            float diffuse = max(dot(worldNormal, -lightDirNorm), 0.0);
            return propDry > 0.5 ? diffuse : diffuse * islandCaustic(vPositionW);
        }
    `
};

// ---------------------------------------------------------------------------------------------
// The swash's foam
// ---------------------------------------------------------------------------------------------

/**
 * The lip of foam along the edge of the swash, which the water draws as a wave runs up the sand
 * and the terrain as it lies stranded where the wave stopped: both from this one shape, fixed to
 * the ground, so the one becomes the other without a seam. islandSwashLip(xz, footprint) gives x,
 * how far back from the water's very edge it starts and y, how wide it is, both in meters of the
 * water's depth; and z, how much foam there is, 0 in its breaks. Needs islandNoiseMap.
 */
const swashLipGLSL = /* glsl */ `
    vec3 islandSwashLip(vec2 xz, float footprint) {
        vec4 broad = mix(texture(islandNoiseMap, xz * (1.0 / 6.0) + vec2(0.43, 0.17)), vec4(0.5), smoothstep(0.15, 0.6, footprint));
        vec4 fine = mix(texture(islandNoiseMap, xz * (1.0 / 1.4) + vec2(0.11, 0.67)), vec4(0.5), smoothstep(0.04, 0.15, footprint));
        float shift = max((fine.r - 0.3) * 0.008 + (broad.g - 0.5) * 0.006, 0.0);
        float width = 0.003 + 0.006 * broad.a;
        float unbroken = smoothstep(0.22, 0.42, fine.b * 0.6 + broad.r * 0.4);
        float lace = smoothstep(0.42, 0.62, broad.r * 0.55 + fine.g * 0.45);
        return vec3(shift, width, unbroken * mix(0.6, 1.0, lace));
    }

    // how much of the lip there is at a depth of water, from islandSwashLip
    float islandSwashLipAt(float depth, vec3 lip) {
        float d = depth - lip.x;
        return smoothstep(0.0, 0.0015, d) * (1.0 - smoothstep(lip.y * 0.5, lip.y, d)) * lip.z;
    }
`;

// ---------------------------------------------------------------------------------------------
// The terrain
// ---------------------------------------------------------------------------------------------

/**
 * The crabs that throw a shade on the sand under them, too small for the sun's shadow map to show
 * its own: how many, the nearest the eye, and how far from it, in meters (see NoonCrabs).
 */
export const CRAB_SHADES = { count: 8, reach: 14 };

/**
 * The land and the sea floor, painted by height and slope: coral sand bright as flour under the
 * lagoon, rippled by the currents, with dark patches of sea grass, coralline rubble toward the
 * reef and pink crusted rock on its crest; on land, wet sand at the water's edge, dry sand above
 * it, then grass and the jungle's floor, and dark basalt where the mountain is steep.
 */
export const terrainChunks = {
    ...litChunks(/* glsl */ `
        #define ISLAND_WAKE
        ${wakeGLSL}
        ${wakeFloorGLSL}

        // Under the water, the ground's points lie too far apart to carry the ripples' bend (see
        // islandBent), so each pixel shows the ground from the pixel the bend brings it from, its
        // sand, its caustics and its shadows alike: everything after this reads the position
        // there in place of the one the pixel is at (see litUserMainStartPS below)
        #ifdef FORWARD_PASS
            vec3 terrainSeenW;
            #define vPositionW terrainSeenW
        #endif

        uniform sampler2D islandNoiseMap;
        uniform sampler2D islandSeaMap;
        uniform vec4 islandSeaParams;
        uniform vec4 crabShade[${CRAB_SHADES.count}];   // each: its middle, x and z; how far it reaches; how dark it is there
        uniform float crabShades;                       // how many there are

        ${swashGLSL()}
        ${swashLipGLSL}

        // The shade the crabs nearest the eye throw on the sand under them, darkest under their
        // middles and fading out to their edges
        float terrainCrabShade(vec2 xz) {
            float shade = 0.0;
            for (int i = 0; i < ${CRAB_SHADES.count}; i++) {
                if (float(i) >= crabShades) break;
                vec4 crab = crabShade[i];
                vec2 d = (xz - crab.xy) / crab.z;
                shade = max(shade, crab.w * (1.0 - smoothstep(0.0, 1.0, dot(d, d))));
            }
            return shade;
        }

        // The foam a wave carried up, lying on the sand where it stopped: at first just as the
        // water's lip was, then fading, and opening into a lace as its bubbles burst. below: how
        // far below the top of the run up the sand is, in meters of height; age: how long since
        // the wave stopped, in its cycles (a little before it stops, the foam is already there)
        float terrainStrandedFoam(float below, vec3 lip, float age, float bubbles) {
            float seconds = max(age, 0.0) * ${SWASH.period.toFixed(3)};
            float open = -0.25 + 0.65 * min(seconds * 0.25, 1.0);
            return islandSwashLipAt(below, lip) * smoothstep(open, open + 0.2, bubbles) *
                   smoothstep(-0.05, 0.0, age) * exp(-seconds * 0.33);
        }

        // The surface's make up, worked out once for albedo, gloss and normal
        vec4 terrainNoiseA;
        vec4 terrainNoiseB;
        vec4 terrainSea;
        float terrainWet;
        float terrainFilm;
        float terrainMark;
        float terrainSand;
        float terrainRock;
        float terrainReef;
        float terrainFootprint;
        bool terrainReady = false;

        // Four numbers from 0 to 1 for a cell of the ground, the same each time it is asked
        vec4 terrainCellHash(ivec2 cell) {
            uvec4 v = uvec4(uvec2(cell + 32768), 0x9e3779b9u, 0x7f4a7c15u);
            v = v * 1664525u + 1013904223u;
            v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
            v ^= v >> 16u;
            v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
            return vec4(v) * (1.0 / 4294967296.0);
        }

        // The dry beach above the reach of the tides, which smooth the sand below it
        float terrainDryBeach(float h) {
            return h > 0.0 ? terrainSand * (1.0 - terrainWet) * smoothstep(0.38, 0.6, h) : 0.0;
        }

        // A speck in the sand, at most one to a cell of 15 cm: a chip of shell or coral, pale
        // or pink, or a sliver of twig or weed, dark; more of them, and more of them dark, the
        // nearer the wrack. Specks smaller than a pixel fade out rather than sparkle
        vec3 terrainSpecks(vec2 xz, vec3 color, float wrack) {
            vec2 at = xz * (1.0 / 0.15);
            ivec2 cell = ivec2(floor(at));
            vec4 r = terrainCellHash(cell + ivec2(-31337, 4241));
            if (fract(r.w * 7.31) > 0.25 + 0.55 * wrack) return color;
            float dark = step(r.w, 0.12 + 0.6 * wrack);
            vec2 p = at - (vec2(cell) + 0.25 + r.xy * 0.5);
            float turn = r.z * 6.2832;
            vec2 along = vec2(cos(turn), sin(turn));
            vec2 radii = mix(vec2(0.07, 0.05), vec2(0.12, 0.035), dark) * (0.6 + fract(r.z * 13.7) * 0.8);
            vec2 q = vec2(dot(p, along), dot(p, vec2(-along.y, along.x))) / radii;
            float pixel = terrainFootprint / 0.15;
            float edge = pixel / radii.y;
            float cover = (1.0 - smoothstep(1.0 - edge, 1.0 + edge, length(q))) * clamp(radii.y / pixel, 0.0, 1.0);
            vec3 pale = mix(vec3(0.88, 0.83, 0.76), vec3(0.82, 0.62, 0.58), step(0.75, fract(r.x * 31.7)));
            vec3 speck = mix(pale, vec3(0.16, 0.13, 0.09), dark);
            return mix(color, speck, cover);
        }

        // The forest floor up close (see terrainLitter): the color of a fallen leaf, chosen by
        // chance. Those that fell long ago are dark, rotting browns; the fresh fall over them is
        // tan, ochre and brown, with some bleached pale and now and then a yellow one
        vec3 terrainLeafColor(float r, bool fresh) {
            if (!fresh) {
                if (r < 0.35) return vec3(0.06, 0.042, 0.03);
                if (r < 0.65) return vec3(0.095, 0.06, 0.038);
                if (r < 0.85) return vec3(0.13, 0.08, 0.048);
                return vec3(0.17, 0.12, 0.07);
            }
            if (r < 0.35) return vec3(0.22, 0.165, 0.1);
            if (r < 0.6) return vec3(0.19, 0.12, 0.065);
            if (r < 0.78) return vec3(0.13, 0.08, 0.05);
            if (r < 0.92) return vec3(0.17, 0.14, 0.1);
            return vec3(0.22, 0.18, 0.05);
        }

        // The face of one fallen leaf (see terrainLeafLayer), from where on it the point is:
        // at = (along it from tip to stalk, -1 to 1; across it, -1 to 1 from edge to edge;
        // how many pixels across it is, by a tenth; which color it is), and in meters, and two
        // more of its chances (place = (along, across, brightness, which half faces the light))
        vec3 terrainLeafFace(vec4 at, vec4 place, bool fresh) {
            float across = abs(at.y);
            vec3 leaf = terrainLeafColor(at.w, fresh) * mix(0.8, 1.1, place.z);
            // blotched, lighter and darker, with spots where it is rotting
            vec4 n = texture(islandNoiseMap, place.xy * (1.0 / 0.06) + vec2(at.w, place.z) * 9.0);
            leaf *= mix(1.0, mix(0.75, 1.15, n.r) * (1.0 - 0.45 * smoothstep(0.68, 0.8, n.g)), at.z);
            // curled, so that one half faces the light more than the other
            leaf *= 1.0 + 0.14 * at.z * sign(at.y) * (place.w - 0.5) * 2.0;
            // the veins that run out from its midrib toward its tip, and the midrib itself
            float vein = fract(at.x * 3.5 + across * 0.9);
            leaf *= 1.0 - 0.08 * (1.0 - smoothstep(0.0, 0.05, min(vein, 1.0 - vein))) * at.z * (1.0 - across);
            leaf *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.1, across)) * at.z;
            // and darker toward its curled edges
            return leaf * mix(1.0, 0.7, smoothstep(0.55, 1.0, across));
        }

        // One layer of fallen leaves over the ground's color: at most one leaf to a cell, a share
        // (fill) of the cells holding one, each lying its own way, its own size, round at its
        // stalk and pointed at its tip, bowed a little, its fresh edges torn here and there.
        // Where leaves of neighboring cells overlap, which lies on top is chance; and each
        // darkens the ground just about its edge, where it sits on it
        vec3 terrainLeafLayer(vec2 xz, float cell, ivec2 salt, float fill, bool fresh, vec3 under) {
            vec2 at = xz / cell;
            ivec2 base = ivec2(floor(at));
            float pixel = terrainFootprint / cell;
            float firstOrder = -1.0;
            float secondOrder = -1.0;
            vec4 firstAt = vec4(0.0), firstPlace = vec4(0.0), secondAt = vec4(0.0), secondPlace = vec4(0.0);
            float firstCover = 0.0;
            float secondCover = 0.0;
            float rim = 0.0;
            for (int j = -1; j <= 1; j++) {
                for (int i = -1; i <= 1; i++) {
                    ivec2 c = base + ivec2(i, j);
                    vec4 r = terrainCellHash(c + salt);
                    if (r.w > fill) continue;
                    vec4 s = terrainCellHash(c + salt + ivec2(7919, 104729));
                    vec2 p = at - (vec2(c) + 0.15 + r.xy * 0.7);
                    float turn = r.z * 6.2832;
                    vec2 along = vec2(cos(turn), sin(turn));
                    float len = mix(0.6, 1.1, s.x);
                    float u = dot(p, along) / len;
                    if (abs(u) >= 1.0) continue;
                    // round at the stalk's end (u = 1), drawn out to a point at the tip
                    float halfWidth = len * mix(fresh ? 0.3 : 0.22, 0.5, s.y * s.y) * pow(1.0 - u * u, u > 0.0 ? 0.45 : 0.95) * (1.0 + 0.3 * u);
                    if (fresh) halfWidth *= 1.0 - 0.16 * step(0.5, s.z) * smoothstep(0.6, 1.0, sin(u * 11.0 + s.x * 40.0));
                    float side = dot(p, vec2(-along.y, along.x)) - len * 0.15 * (s.z - 0.5) * (1.0 - u * u);
                    float v = abs(side);
                    rim = max(rim, clamp((halfWidth + 0.08 - v) / 0.08, 0.0, 1.0));
                    float cover = clamp((halfWidth - v) / pixel + 0.5, 0.0, 1.0);
                    if (cover <= 0.0) continue;
                    vec4 leafAt = vec4(u, side / max(halfWidth, 0.0001), clamp(0.1 * halfWidth / pixel, 0.0, 1.0), fract(s.w * 7.13 + r.w * 3.7));
                    vec4 place = vec4(vec2(u * len, side) * cell, fract(s.z * 11.3), fract(s.y * 5.3));
                    if (s.w > firstOrder) {
                        secondOrder = firstOrder;
                        secondAt = firstAt;
                        secondPlace = firstPlace;
                        secondCover = firstCover;
                        firstOrder = s.w;
                        firstAt = leafAt;
                        firstPlace = place;
                        firstCover = cover;
                    } else if (s.w > secondOrder) {
                        secondOrder = s.w;
                        secondAt = leafAt;
                        secondPlace = place;
                        secondCover = cover;
                    }
                }
            }
            vec3 color = under * (1.0 - 0.35 * rim);
            if (secondCover > 0.0) color = mix(color, terrainLeafFace(secondAt, secondPlace, fresh), secondCover);
            if (firstCover > 0.0) color = mix(color, terrainLeafFace(firstAt, firstPlace, fresh), firstCover);
            return color;
        }

        // Twigs over the leaves: one to a cell of 35 cm at most, half the cells holding one,
        // bowed, tapering, rounded in the light, and darkening what they lie on just beside them
        vec3 terrainTwigs(vec2 xz, vec3 color) {
            const float cell = 0.35;
            vec2 at = xz / cell;
            ivec2 base = ivec2(floor(at));
            float pixel = terrainFootprint / cell;
            for (int j = -1; j <= 1; j++) {
                for (int i = -1; i <= 1; i++) {
                    ivec2 c = base + ivec2(i, j);
                    vec4 r = terrainCellHash(c + ivec2(-9001, 7717));
                    if (r.w > 0.5) continue;
                    vec4 s = terrainCellHash(c + ivec2(-7764, 3116));
                    vec2 p = at - (vec2(c) + 0.2 + r.xy * 0.6);
                    float turn = r.z * 6.2832;
                    vec2 along = vec2(cos(turn), sin(turn));
                    float len = mix(0.3, 0.85, s.x * s.x);
                    float u = dot(p, along) / len;
                    if (abs(u) >= 1.0) continue;
                    float v = abs(dot(p, vec2(-along.y, along.x)) - len * 0.3 * (s.y - 0.5) * u * u);
                    float halfWidth = mix(0.0015, 0.004, s.z) / cell * (1.0 - 0.45 * (u * 0.5 + 0.5));
                    color *= 1.0 - 0.35 * clamp((halfWidth * 2.5 - v) / (halfWidth * 1.5 + pixel), 0.0, 1.0);
                    float cover = clamp((halfWidth - v) / pixel + 0.5, 0.0, 1.0) * clamp(2.0 * halfWidth / pixel, 0.0, 1.0);
                    vec3 bark = mix(vec3(0.04, 0.034, 0.028), vec3(0.11, 0.09, 0.07), (1.0 - v / halfWidth) * mix(0.5, 1.0, s.w));
                    color = mix(color, bark, cover);
                }
            }
            return color;
        }

        // The forest floor close by: dark, rotted crumbs; over them a bed of small leaves that
        // fell long ago, then a scatter of the fresh fall, larger and paler, then twigs (the
        // fallen branches are meshes: see NoonDeadwood). Its average, the color it gives way to where its leaves are a pixel
        // or less, is about the far litter's (see getAlbedo)
        vec3 terrainLitter(vec2 xz, float shade) {
            float crumbs = texture(islandNoiseMap, xz * (1.0 / 0.19) + vec2(0.31, 0.77)).g;
            vec3 humus = vec3(0.045, 0.036, 0.03) * shade * mix(0.65, 1.35, crumbs);
            vec3 color = terrainLeafLayer(xz, 0.05, ivec2(0), 0.95, false, humus);
            color = terrainLeafLayer(xz, 0.16, ivec2(5003, -2711), 0.4, true, color);
            return terrainTwigs(xz, color);
        }

        // The old footprints that pock a dry beach, half filled by the wind: an oval pit for
        // each, its walls steep enough to throw the far one into shade under a high sun, its rim
        // heaped a little; at most one to a cell of half a meter, trodden thick in places and
        // hardly at all in others. Returns how the ground slopes there, downhill, and how deep
        // in a pit the point lies, 0 to 1 (worked out once, for the normal and the albedo both)
        vec3 terrainPockResult;
        bool terrainPocksReady = false;
        vec3 terrainPocks(vec2 xz) {
            if (terrainPocksReady) return terrainPockResult;
            terrainPocksReady = true;
            vec2 slope = vec2(0.0);
            float hollow = 0.0;
            float trodden = 0.15 + 0.55 * smoothstep(0.3, 0.7, terrainNoiseA.a);
            vec2 at = xz * 2.0;
            ivec2 base = ivec2(floor(at));
            for (int j = -1; j <= 1; j++) {
                for (int i = -1; i <= 1; i++) {
                    ivec2 cell = base + ivec2(i, j);
                    vec4 r = terrainCellHash(cell);
                    if (r.w > trodden) continue;
                    vec4 s = terrainCellHash(cell + ivec2(7919, 104729));
                    // where it lies, which way, how long and wide, and how deep
                    vec2 center = (vec2(cell) + r.xy) * 0.5;
                    float turn = r.z * 6.2832;
                    vec2 along = vec2(cos(turn), sin(turn));
                    vec2 across = vec2(-along.y, along.x);
                    vec2 p = xz - center;
                    vec2 radii = vec2(0.12 + s.x * 0.05, 0.05 + s.y * 0.025);
                    vec2 q = vec2(dot(p, along), dot(p, across)) / radii;
                    float d = length(q);
                    if (d > 1.5) continue;
                    float depth = 0.014 + s.z * 0.018;
                    // the pit, a dimple whose walls are steep enough that a high sun lights one
                    // side and leaves the other in shade; and its rim, a low heap of sand just
                    // outside
                    float t = clamp((d - 0.15) / 0.85, 0.0, 1.0);
                    float wall = d < 1.0 ? 6.0 * depth * t * (1.0 - t) / 0.85 / max(d, 0.001) : 0.0;
                    float rim = depth * 0.2 * exp(-pow((d - 1.12) / 0.2, 2.0)) * -2.0 * (d - 1.12) / (0.04 * max(d, 0.001));
                    vec2 local = q * (wall + rim) / radii;
                    slope -= along * local.x + across * local.y;
                    if (d < 1.0) hollow = max(hollow, (1.0 - t * t * (3.0 - 2.0 * t)) * depth / 0.032);
                }
            }
            terrainPockResult = vec3(slope, hollow);
            return terrainPockResult;
        }

        #if defined(FORWARD_PASS) && defined(LIT_NEEDS_NORMAL)
        // How far the ground about a point, a few meters out, lies above it: positive in a
        // hollow, a gully's floor, negative on a rib between two
        float terrainHollow(vec2 xz) {
            vec2 uv = (xz - islandHeightParams.xy) * islandHeightParams.z;
            float reach = 6.0 * islandHeightParams.z;
            return (texture(islandHeightMap, uv + vec2(reach, 0.0)).r + texture(islandHeightMap, uv - vec2(reach, 0.0)).r +
                    texture(islandHeightMap, uv + vec2(0.0, reach)).r + texture(islandHeightMap, uv - vec2(0.0, reach)).r) * 0.25 -
                   texture(islandHeightMap, uv).r;
        }

        void terrainPrepare() {
            if (terrainReady) return;
            terrainReady = true;
            vec2 xz = vPositionW.xz;
            // how much ground one pixel covers: detail finer than that is left out, or it
            // shimmers into moire in the distance
            terrainFootprint = max(length(dFdx(xz)), length(dFdy(xz)));
            terrainNoiseA = texture(islandNoiseMap, xz * (1.0 / 61.0));
            terrainNoiseB = mix(texture(islandNoiseMap, xz * (1.0 / 7.3) + vec2(0.31, 0.77)),
                                texture(islandNoiseMap, mat2(0.6, 0.8, -0.8, 0.6) * xz * (1.0 / 43.0) + vec2(0.57, 0.13)),
                                smoothstep(0.06, 0.3, terrainFootprint));
            terrainSea = texture(islandSeaMap, (xz - islandSeaParams.xy) * islandSeaParams.z);
            float h = vPositionW.y;
            float up = normalize(vNormalW).y;
            float depth = -h;
            float shore = terrainSea.z * 255.0 - ${SHORE_OFFSET.toFixed(1)};
            // sand runs from the sea floor up over the beach's berm
            terrainSand = 1.0 - smoothstep(1.9, 2.9, h + (terrainNoiseA.r - 0.5) * 1.6);
            // the shallows' swash keeps the sand wet a hand's breadth above the reach of the surge
            terrainWet = 1.0 - smoothstep(0.08, 0.36, h - (terrainNoiseA.g - 0.5) * 0.06);
            // where the surge has just drained off the sand, a film of water lingers on it for a
            // few seconds, dark and glossy; and where each wave stopped, the foam it carried up
            // lies stranded in a lacy line, fading as its bubbles burst
            terrainFilm = 0.0;
            terrainMark = 0.0;
            if (shore < 30.0 && h > -0.08 && h < 0.3) {
                float share = islandSurgeShare(shore, depth);
                if (share > 0.0) {
                    vec3 surge = islandSwash(xz, shore, islandWater.y);
                    float p = surge.x;
                    // how high the surge must run to reach here (from the heightfield, as the
                    // water measures its depth, so the two agree to the millimeter), and how high
                    // this wave and the last ran
                    float ground = texture(islandHeightMap, (xz - islandHeightParams.xy) * islandHeightParams.z).r;
                    float g = (ground - islandWater.x) / share;
                    float crest = 2.0 * surge.y - ${SWASH.trough.toFixed(3)};
                    float lastCrest = 2.0 * surge.z - ${SWASH.trough.toFixed(3)};
                    // how many cycles ago the water last left this sand
                    float ago = 9.0;
                    if (islandSwashLevel(p, surge.y) > g) {
                        ago = 0.0;
                    } else if (p > ${SWASH.rise.toFixed(3)} && crest > g) {
                        ago = p - islandSwashDrained(g, surge.y);
                    } else if (lastCrest > g) {
                        ago = p + 1.0 - islandSwashDrained(g, surge.z);
                    }
                    // (sand the backwash never uncovers is always under the water)
                    terrainFilm = exp(-ago * ${(SWASH.period / 2.2).toFixed(4)}) * smoothstep(-0.065, -0.035, h);
                    // the foam stranded at the top of the last run up, and of this one once it
                    // is near its end; far off, like the water's lip, it is left out
                    vec3 lip = islandSwashLip(xz, terrainFootprint);
                    float bubbles = mix(0.5, texture(islandNoiseMap, xz * (1.0 / 0.53) + vec2(0.61, 0.23)).r, 1.0 - smoothstep(0.01, 0.04, terrainFootprint));
                    terrainMark = terrainStrandedFoam(lastCrest - g, lip, p + ${(1 - SWASH.rise).toFixed(3)}, bubbles);
                    if (p > ${(SWASH.rise - 0.05).toFixed(3)}) {
                        terrainMark = max(terrainMark, terrainStrandedFoam(crest - g, lip, p - ${SWASH.rise.toFixed(3)}, bubbles));
                    }
                    terrainMark *= 1.0 - smoothstep(0.2, 1.5, terrainFootprint);
                }
            }
            terrainRock = smoothstep(0.6, 0.44, up + (terrainNoiseB.b - 0.5) * 0.12) * step(0.5, h);
            // the reef: the shallow flats and coral heads far out in the lagoon, and the fore
            // reef beyond the crest, down to where the light gives out
            // and the shelf off the beaches, though not in the cove, where the jetty stands
            float cove = acos(clamp(dot(normalize(xz), vec2(${JETTY.dirX.toFixed(6)}, ${JETTY.dirZ.toFixed(6)})), -1.0, 1.0));
            float shelf = (1.0 - exp(-pow(cove / 0.32, 2.0))) * smoothstep(14.0, 30.0, shore) * smoothstep(2.4, 1.6, depth);
            float flats = max(smoothstep(55.0, 85.0, shore) * smoothstep(3.0, 1.7, depth), shelf);
            float fore = smoothstep(0.35, 0.7, terrainSea.x) * smoothstep(0.2, 1.2, depth) * (1.0 - smoothstep(16.0, 30.0, depth));
            // down the fore reef, the coral grows out along spurs, with sand in the grooves between
            if (fore > 0.0) {
                fore *= mix(0.15, 1.0, smoothstep(0.2, -0.35, terrainHollow(xz) + (terrainNoiseB.a - 0.5) * 0.4));
            }
            terrainReef = clamp(max(flats * smoothstep(0.25, 0.55, terrainNoiseB.a * 0.6 + terrainNoiseA.b * 0.4 + 0.15), fore), 0.0, 1.0);
            // the reef flat behind the crest, awash at low tide, is almost all coral and rubble,
            // cut by a few sandy runnels
            float crest = smoothstep(115.0, 135.0, shore) * smoothstep(1.6, 0.9, depth) * step(0.0, depth);
            terrainReef = max(terrainReef, crest * smoothstep(0.2, 0.42, terrainNoiseA.b * 0.7 + terrainNoiseB.g * 0.3));
        }

        // Noise on the mountain's walls, projected onto them from the side, onto whichever of
        // the two upright planes faces them best: projected down from above, as on the ground, it
        // would smear down a wall into bands like the contours on a map
        vec4 terrainWallNoise(vec2 scale, vec2 offset) {
            vec2 facing = pow(abs(normalize(vNormalW).xz), vec2(4.0));
            facing /= facing.x + facing.y + 0.00001;
            vec3 p = vPositionW;
            return texture(islandNoiseMap, vec2(p.z, p.y) * scale + offset) * facing.x +
                   texture(islandNoiseMap, vec2(p.x, p.y) * scale + offset) * facing.y;
        }

        #endif
    `, { bends: false }),
    litUserMainStartPS: /* glsl */ `
        #ifdef FORWARD_PASS
            #undef vPositionW
            vec2 pixels = -islandBent(vPositionW) * screen_size.xy;
            terrainSeenW = vPositionW + dFdx(vPositionW) * pixels.x + dFdy(vPositionW) * pixels.y;
            // and beneath a wading walker's wake, further aside by its rings
            terrainSeenW.xz += islandWakeFloor(vPositionW);
            #define vPositionW terrainSeenW
            // the engine lights the ground, and looks up its shadows, at a copy of the position it
            // takes before this
            litArgs_worldPosition = terrainSeenW;
        #endif
    `,
    diffusePS: /* glsl */ `
        void getAlbedo() {
            terrainPrepare();
            vec2 xz = vPositionW.xz;
            float h = vPositionW.y;
            float shore = terrainSea.z * 255.0 - ${SHORE_OFFSET.toFixed(1)};
            float detail = 1.0 - smoothstep(0.08, 0.5, terrainFootprint);
            vec4 fine = mix(vec4(0.5), texture(islandNoiseMap, xz * (1.0 / 1.7)), detail);

            // Coral sand: pale, a little warm, flecked with shell; bright enough under the noon sun
            // without burning out to white
            vec3 sand = vec3(0.68, 0.57, 0.42) * mix(0.9, 1.06, terrainNoiseB.r) * mix(0.93, 1.05, fine.g);

            // Under the water: broad meadows of sea grass on the lagoon floor
            float grassPatch = terrainNoiseA.g * 0.8 + terrainNoiseB.a * 0.2;
            float grass = smoothstep(0.66, 0.74, grassPatch) * smoothstep(-1.6, -2.4, h) * smoothstep(25.0, 50.0, shore) * (1.0 - terrainReef);
            vec3 seaGrass = mix(vec3(0.16, 0.19, 0.08), vec3(0.3, 0.3, 0.14), fine.r);
            // The reef: coral and rubble, mostly the browns and olives of living coral, with
            // patches of pink coralline crust, purple and pale bleached rubble
            // (the noise tiles every few meters: farther off, where its repeats would line up into a
            // lattice, it gives way to a broader, turned sample of itself)
            vec4 mottle = mix(texture(islandNoiseMap, xz * (1.0 / 3.1) + vec2(0.13, 0.41)),
                              texture(islandNoiseMap, mat2(0.8, -0.6, 0.6, 0.8) * xz * (1.0 / 19.0) + vec2(0.71, 0.29)),
                              smoothstep(0.02, 0.09, terrainFootprint));
            vec3 coral = mix(vec3(0.33, 0.26, 0.16), vec3(0.2, 0.22, 0.12), smoothstep(0.35, 0.65, mottle.r));
            coral = mix(coral, vec3(0.55, 0.36, 0.38), smoothstep(0.62, 0.78, mottle.g) * 0.8);
            coral = mix(coral, vec3(0.3, 0.2, 0.33), smoothstep(0.66, 0.8, mottle.b) * 0.7);
            coral = mix(coral, vec3(0.72, 0.68, 0.6), smoothstep(0.7, 0.85, mottle.a) * 0.6);
            coral *= mix(0.42, 0.75, fine.b);
            // far off, the patches are finer than a pixel and would only sparkle: their average
            coral = mix(coral, vec3(0.14, 0.13, 0.085) * mix(0.85, 1.1, terrainNoiseA.r), smoothstep(0.12, 0.45, terrainFootprint));
            float deep = smoothstep(-8.0, -30.0, h);
            vec3 floorColor = mix(sand, seaGrass, grass);
            // the reef flat behind the crest is rubble, broken coral grown over with algal turf
            float rubbleFlat = smoothstep(100.0, 120.0, shore) * smoothstep(3.6, 2.0, -h) * step(0.0, -h);
            vec3 rubble = mix(vec3(0.15, 0.16, 0.1), vec3(0.27, 0.27, 0.18), smoothstep(0.3, 0.7, mottle.b)) * mix(0.8, 1.1, terrainNoiseB.r);
            floorColor = mix(floorColor, rubble, rubbleFlat * 0.85);
            floorColor = mix(floorColor, coral, terrainReef);
            floorColor = mix(floorColor, vec3(0.62, 0.58, 0.5) * mix(0.75, 1.05, terrainNoiseA.b), deep * 0.5);

            // On land: wet sand at the water's edge, then the dry beach, then grass and the
            // jungle's leafy floor, and basalt where it is steep
            vec3 wetSand = vec3(0.41, 0.37, 0.295) * mix(0.92, 1.04, fine.g);
            vec3 beach = mix(sand * 1.04, wetSand * (1.0 - 0.12 * terrainFilm), max(terrainWet, terrainFilm));
            // the swash's stranded foam: a lace of bubbles, with holes, close by
            beach = mix(beach, vec3(0.82, 0.82, 0.79), terrainMark * 0.9);
            vec3 grassland = mix(vec3(0.07, 0.095, 0.035), vec3(0.12, 0.12, 0.055), terrainNoiseA.b);
            vec3 jungle = mix(vec3(0.06, 0.08, 0.03), vec3(0.12, 0.1, 0.055), fine.r);
            vec3 land = mix(grassland, jungle, smoothstep(3.5, 7.0, h + (terrainNoiseA.a - 0.5) * 4.0));
            // beneath the canopy, the floor is a litter of fallen leaves, brown and rotting, with
            // mossy patches and a few fresh yellow leaves; close up, leaf sized flecks of it
            vec4 canopyHere = texture(islandCanopyMap, (xz - islandCanopyParams.xy) * islandCanopyParams.z);
            float covered = smoothstep(0.2, 0.65, canopyHere.r);
            vec4 fleck = mix(vec4(0.5), texture(islandNoiseMap, mat2(0.8, 0.6, -0.6, 0.8) * xz * (1.0 / 0.41) + vec2(0.17, 0.59)), 1.0 - smoothstep(0.01, 0.05, terrainFootprint));
            vec3 litter = mix(vec3(0.15, 0.1, 0.06), vec3(0.09, 0.065, 0.04), smoothstep(0.3, 0.7, fleck.r));
            litter = mix(litter, vec3(0.22, 0.16, 0.08), smoothstep(0.78, 0.9, fleck.g) * 0.45);
            // and close by, the leaves and twigs themselves, where a leaf is a few pixels or more
            float leafy = (1.0 - smoothstep(0.01, 0.025, terrainFootprint)) * step(0.001, covered);
            if (leafy > 0.0) {
                litter = mix(litter, terrainLitter(xz, mix(0.8, 1.2, terrainNoiseB.r)), leafy);
            }
            // and here and there a patch of moss
            litter = mix(litter, vec3(0.05, 0.075, 0.025), smoothstep(0.6, 0.75, terrainNoiseB.g * 0.7 + fine.b * 0.3) * 0.8);
            land = mix(land, litter, covered);
            // and under the scrub at the back of the beach, the sand is strewn with its leaves
            beach = mix(beach, mix(beach * 0.7, litter * 1.5, 0.45), covered * (1.0 - terrainWet));
            // The wrack the last high tide left along the beach (see paintWrack): close by, where
            // its clumps are drawn, only the sand between them is a little darker; far off, where
            // they are not, a thin dark line of sea grass, dark and dried, along the beach
            float wrack = canopyHere.b * terrainSand * step(0.0, h);
            vec3 wrackColor = mix(vec3(0.2, 0.18, 0.14), vec3(0.4, 0.33, 0.22), fleck.g);
            float wrackFar = smoothstep(45.0, 90.0, distance(xz, islandEye.xz));
            beach = mix(beach, wrackColor, wrack * mix(0.12, 0.6, wrackFar));
            // and close by, the sand is flecked with bits of shell and coral, pale, and of twig
            // and weed, dark, thicker toward the wrack and beneath the palms
            if (terrainFootprint < 0.03 && h > -0.3) {
                beach = terrainSpecks(xz, beach, min(wrack + covered * 0.3, 1.0));
            }
            // and the old footprints' hollows, which see less of the sky, are a little darker
            float dryHere = terrainDryBeach(h);
            if (dryHere > 0.0 && terrainFootprint < 0.06) {
                beach *= 1.0 - 0.12 * terrainPocks(xz).z * dryHere * (1.0 - smoothstep(0.02, 0.06, terrainFootprint));
            }
            // from afar, what shows between the crowns on the mountain's flanks is the understory,
            // the shrubs, ferns and saplings over the litter
            vec3 understory = mix(vec3(0.035, 0.055, 0.02), vec3(0.07, 0.085, 0.035), terrainNoiseA.b);
            land = mix(land, understory, smoothstep(0.12, 0.5, terrainFootprint) * smoothstep(8.0, 25.0, h));
            // The mountain's walls, too steep for trees: ferns, moss and scrub hang on all but the
            // sheerest of them, a dark, mottled green, thickest down the gullies. Where the rock
            // shows, on the ribs between and the sheerest faces, the basalt is a dark brown,
            // streaked darker still where the rain runs down it, and the green grows on in its
            // cracks and down its streaks
            if (terrainRock > 0.0) {
                float up = normalize(vNormalW).y;
                float far = smoothstep(0.4, 1.5, terrainFootprint);
                vec4 patches = terrainWallNoise(vec2(1.0 / 17.0), vec2(0.41, 0.17));
                vec4 grit = mix(terrainWallNoise(vec2(1.0 / 2.9), vec2(0.71, 0.37)), vec4(0.5), smoothstep(0.1, 0.5, terrainFootprint));
                vec4 streaks = mix(terrainWallNoise(vec2(1.0 / 6.0, 1.0 / 55.0), vec2(0.23, 0.61)), vec4(0.5), far);
                float rib = smoothstep(-0.6, -3.0, terrainHollow(xz) + (streaks.g - 0.5) * 2.5 + (patches.r - 0.5) * 2.0);
                float sheer = smoothstep(0.17, 0.08, up + (patches.g - 0.5) * 0.12);
                float bare = max(rib * smoothstep(0.5, 0.25, up), sheer);
                vec3 basalt = mix(vec3(0.095, 0.068, 0.038), vec3(0.17, 0.125, 0.07), grit.a) * mix(0.75, 1.15, patches.b);
                basalt *= mix(1.0, 0.45, smoothstep(0.5, 0.75, streaks.r));
                vec3 hanging = mix(vec3(0.03, 0.055, 0.016), vec3(0.085, 0.105, 0.035), smoothstep(0.3, 0.7, patches.a * 0.6 + grit.r * 0.4));
                land = mix(land, mix(hanging, basalt, bare), terrainRock);
            }
            land = mix(land, beach, terrainSand);

            dAlbedo = h < 0.0 ? mix(floorColor, beach, smoothstep(-0.25, 0.0, h)) : land;

            // About the foot of whatever stands on the ground, the shade it throws in the sky's
            // light (see occlusionGLSL), and more: under water, the light comes from all about,
            // scattered by the water, so a coral hides much of all of it from the sand at its foot;
            // on land, the sand there is stirred and darker, and roots and husks lie in it
            float contact = islandContactGround(xz);
            dAlbedo *= 1.0 - contact * mix(0.25, 0.7, smoothstep(0.05, 0.6, -h));
            // and under the crabs near the eye, the shade each throws, in the sun's light and the
            // sky's alike
            if (crabShades > 0.0 && distance(xz, islandEye.xz) < ${CRAB_SHADES.reach.toFixed(1)}) {
                dAlbedo *= 1.0 - terrainCrabShade(xz);
            }
        }
    `,
    glossPS: /* glsl */ `
        void getGlossiness() {
            terrainPrepare();
            float h = vPositionW.y;
            float wet = h < 0.0 ? 0.0 : terrainWet * terrainSand;
            dGlossiness = mix(mix(0.25, 0.18, terrainRock), 0.5, wet);
            // the film the backwash leaves is a mirror, for a few seconds
            dGlossiness = mix(dGlossiness, 0.93, terrainFilm * terrainSand) + 0.0000001;
        }
    `,
    specularityFactorPS: /* glsl */ `
        void getSpecularityFactor() {
            terrainPrepare();
            // and it mirrors the sky as brightly as the sea does, though the scene's light from
            // the sky is turned down (see noonLight's skyLight)
            dSpecularityFactor = 1.0 + 1.5 * terrainFilm * terrainSand;
        }
    `,
    normalMapPS: /* glsl */ `
        void getNormal() {
            terrainPrepare();
            vec2 xz = vPositionW.xz;
            float h = vPositionW.y;
            // Ripples the currents leave in the sand, wandering, and fading toward the deep
            vec4 warp = texture(islandNoiseMap, xz * (1.0 / 13.0));
            float phase = dot(xz, vec2(0.83, 0.55)) * 3.1 + warp.r * 9.0 + warp.g * 4.0;
            float rippleFade = 1.0 - smoothstep(0.25, 0.9, terrainFootprint);
            float ripple = cos(phase) * 0.22 * terrainSand * (1.0 - terrainReef) * smoothstep(-0.2, -1.0, h) * (1.0 - smoothstep(-8.0, -16.0, h)) * rippleFade;
            vec2 slope = vec2(0.83, 0.55) * ripple;
            // and the grain of everything else, close by; farther off the rock's and the reef's
            // rough lumps
            float grainFade = 1.0 - smoothstep(0.012, 0.035, terrainFootprint);
            float lumpFade = 1.0 - smoothstep(0.04, 0.12, terrainFootprint);
            vec4 grain = grainFade > 0.0 ? texture(islandNoiseMap, xz * (1.0 / 0.9)) : vec4(0.5);
            vec4 lumps = lumpFade > 0.0 ? texture(islandNoiseMap, xz * (1.0 / 3.3) + vec2(0.5)) : vec4(0.5);
            // wet sand is smooth: its sheen would break up on the grain into blotches
            float smoothWet = max(h > 0.0 ? terrainWet : 0.0, terrainFilm) * terrainSand;
            slope += (grain.rg - 0.5) * 0.14 * grainFade * (1.0 - smoothWet * 0.9);
            // On the dry beach, close by, the old footprints, and over them the wind's ripples, a
            // hand's breadth apart and wandering, across the trade wind
            float dry = terrainDryBeach(h);
            float pockFade = 1.0 - smoothstep(0.02, 0.06, terrainFootprint);
            if (dry * pockFade > 0.0) {
                slope += terrainPocks(xz).xy * dry * pockFade;
            }
            float windFade = 1.0 - smoothstep(0.006, 0.016, terrainFootprint);
            if (dry * windFade > 0.0) {
                vec4 drift = texture(islandNoiseMap, xz * (1.0 / 2.3) + vec2(0.37, 0.11));
                vec2 across = normalize(vec2(0.96, -0.28) + (drift.rg - 0.5) * 0.5);
                float wind = cos(dot(xz, across) * 62.8 + drift.b * 12.0);
                slope += across * wind * 0.12 * dry * windFade * smoothstep(0.3, 0.6, drift.a);
            }
            // on land, the hummocks and hollows finer than the heightfield, and close by, the
            // lumps of roots and stones in the soil
            float soil = h > 0.0 ? (1.0 - terrainSand) * (1.0 - terrainRock) : 0.0;
            vec4 hummocks = texture(islandNoiseMap, mat2(0.6, -0.8, 0.8, 0.6) * xz * (1.0 / 5.7) + vec2(0.29, 0.83));
            slope += (hummocks.ba - 0.5) * 0.55 * soil * (1.0 - smoothstep(0.1, 0.4, terrainFootprint));
            slope += (lumps.rg - 0.5) * (terrainReef * 0.9 + soil * 0.4) * lumpFade;
            vec3 bump = vec3(slope.x, 0.0, slope.y);
            // the walls' knobs and ledges, across the face and up it
            if (terrainRock > 0.0) {
                vec3 n = normalize(dVertexNormalW);
                vec3 across = normalize(vec3(-n.z, 0.0, n.x) + vec3(0.00001, 0.0, 0.0));
                vec3 along = cross(n, across);
                vec2 knobs = (terrainWallNoise(vec2(1.0 / 7.0), vec2(0.13, 0.87)).rg - 0.5) * (1.0 - smoothstep(0.3, 1.2, terrainFootprint)) +
                             (terrainWallNoise(vec2(1.0 / 2.3), vec2(0.53, 0.29)).rg - 0.5) * lumpFade;
                bump += (across * knobs.x + along * knobs.y) * 0.9 * terrainRock;
            }
            dNormalW = normalize(dVertexNormalW + bump);
        }
    `
};

// ---------------------------------------------------------------------------------------------
// The sea's surface
// ---------------------------------------------------------------------------------------------

/** Declarations the water's two shaders share. */
const waterCommonGLSL = /* glsl */ `
    uniform vec3 islandEye;
    uniform vec4 islandWater;
    uniform sampler2D islandSeaMap;
    uniform vec4 islandSeaParams;       // xy: the sea map's corner; z: one over its size
    varying vec3 vWorldPos;
    varying vec2 vRestXZ;
    #ifdef ISLAND_BAND
    // the breaker at the strip's points: its height, slope and peak (see islandBreaker); and what
    // their bearings go by (see islandBreakerBearing)
    varying vec3 vBreaker;
    varying vec4 vAlong;
    #endif

    // The sea map's texel at a point: x, the share of the swell; y, how far past the reef's crest;
    // z, the distance to the shore, negative inland; w, the depth of the water
    vec4 islandSeaAt(vec2 xz) {
        vec4 s = textureLod(islandSeaMap, (xz - islandSeaParams.xy) * islandSeaParams.z, 0.0);
        return vec4(s.x, s.y * 127.5 - ${REEF_PAST_OFFSET.toFixed(1)}, s.z * 255.0 - ${SHORE_OFFSET.toFixed(1)}, s.w * 63.75 - 2.0);
    }

    ${wavesGLSL()}

    ${breakerGLSL()}
`;

/**
 * The water's vertices: a polar grid around the eye, dense close by and coarse far off, moved by
 * the waves. Each vertex carries in its y how far it is from its neighbors, so waves too short
 * for the grid there are left out instead of jittering. With ISLAND_BAND defined, they are the
 * grid of a piece of the strip along the reef instead, its rows crowded about the top of the
 * breaker along each bearing and moving in with it, which the breakers lift too, and the skirts
 * under its ends.
 */
export const waterVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;
    uniform mat4 matrix_viewProjection;
    uniform vec2 waterCenter;

    ${waterCommonGLSL}

    void main(void) {
        #ifdef ISLAND_BAND
        // (a point of the strip carries its bearing, how far apart it and its neighbors lie, and
        // how far in from where the rows crowd it lies, kept to the strip; a skirt's points, hung
        // under the ends of a piece, carry their spacing negated)
        float angle = vertex_position.x;
        vec2 bearing = vec2(cos(angle), sin(angle));
        vec4 along = islandBreakerBearing(bearing, angle, islandWater.y);
        float behind = clamp(islandBreakerFocus(along) + vertex_position.z, ${(-REEF_BAND.outside).toFixed(1)}, ${REEF_BAND.inside.toFixed(1)});
        vec2 xz = bearing * (along.y - behind);
        float spacing = abs(vertex_position.y);
        float skirt = step(vertex_position.y, 0.0);
        #else
        vec2 xz = waterCenter + vertex_position.xz;
        float spacing = vertex_position.y;
        #endif
        vec4 sea = islandSeaAt(xz);
        vec3 n;
        vec3 d = islandWaves(xz, islandWater.y, sea, spacing, n);
        #ifdef ISLAND_BAND
        float slope;
        float peak;
        float lift = islandBreakerAlong(xz, along, slope, peak);
        vBreaker = vec3(lift, slope, peak);
        vAlong = along;
        d.y += lift - skirt * ${BAND_SKIRT.toFixed(1)};
        #endif
        vec3 world = vec3(xz.x, islandWater.x, xz.y) + d;
        vWorldPos = world;
        vRestXZ = xz;
        gl_Position = matrix_viewProjection * vec4(world, 1.0);
    }
`;

/**
 * The points the rings start from, in the order of the rows of the ring flow map (see
 * NoonLight's updateRingFlows): the walkway's piles, a pair at each span, then the head's grid,
 * row by row, then three points along the boat's waterline, stern, middle and bow. Each with its
 * place in the world.
 */
export const RING_SOURCES = (() => {
    const along = [JETTY.dirX, JETTY.dirZ];
    const across = [-JETTY.dirZ, JETTY.dirX];
    const world = (a, c) => [JETTY.x + along[0] * a + across[0] * c, JETTY.z + along[1] * a + across[1] * c];
    const sources = [];
    for (let k = 0; k <= PILE_SPANS; k++) {
        sources.push(world(k * JETTY.length / PILE_SPANS, -PILE_ACROSS), world(k * JETTY.length / PILE_SPANS, PILE_ACROSS));
    }
    for (const a of HEAD_ALONGS) {
        for (const c of HEAD_ACROSS) {
            sources.push(world(a, c));
        }
    }
    const { middle, half } = BOAT_PLAN.waterline;
    for (const a of [-half, 0, half]) {
        sources.push(world(mooringAlong - middle + a, mooringAcross));
    }
    return sources;
})();
const HEAD_ROW = (PILE_SPANS + 1) * 2;
const HULL_ROW = HEAD_ROW + 12;

/**
 * The ring flow map's size: a sample of each source's flow every tenth of a second, for long
 * enough that the rings a few meters out, which left their source many seconds ago, still find
 * the flow that made them.
 */
export const RING_STEP = 0.1;
export const RING_SAMPLES = 128;

/**
 * The rings the jetty's piles and the moored boat send out on the water. Where the water runs
 * past something standing in it, the waves' orbits swinging to and fro and the surge running up
 * the beach and back, it sheds short ripples, 8 and 14 cm long, the harder the faster it runs and
 * mostly on the side it runs toward. They spread in rings, never quite round, a pile's thinning as
 * they widen and the boat's, stronger, from the whole length of its hull, at their groups' speed,
 * a fifth of a meter a second: so what they show a meter out is what the water did five seconds
 * before, which the ring flow map keeps. The ones too fine for the pixel are left out, and
 * beyond a few meters all of them.
 */
const ringsGLSL = /* glsl */ `
    uniform highp sampler2D islandRingFlows;    // a row a source: its flow (xy) over the last seconds, and its phase (zw)

    // a source's flow at a moment, between the samples either side, and its phase
    vec4 islandRingFlow(int row, float time) {
        float s = time * ${f(1 / RING_STEP)};
        float i = floor(s);
        vec4 a = texelFetch(islandRingFlows, ivec2(int(mod(i, ${RING_SAMPLES}.0)), row), 0);
        vec4 b = texelFetch(islandRingFlows, ivec2(int(mod(i + 1.0, ${RING_SAMPLES}.0)), row), 0);
        return mix(a, b, s - i);
    }

    // the rings at a point r meters out from where they start, the way dir points away from
    // there; flow, the source's flow when they left it, and its phase; spread, how much of them
    // is left after spreading that far
    vec2 islandRing(vec2 dir, float r, float spread, vec4 flow, float time, vec2 keep) {
        float speed = length(flow.xy);
        float drive = speed / (speed + 0.08) * (0.3 + 0.7 * max(dot(dir, flow.xy) / max(speed, 1e-4), 0.0));
        float phase = 3.0 * flow.w + 2.0 * flow.z;
        // the crests are never quite round, for the water they cross is already rippled: they
        // bend with the sine of three times the bearing, turned by the source's phase
        float bend = 1.3 * ((3.0 - 4.0 * dir.y * dir.y) * dir.y * flow.z + (4.0 * dir.x * dir.x - 3.0) * dir.x * flow.w);
        float s = keep.x * ${f(RING_SHORT.slope)} * sin(${f(RING_SHORT.k)} * r - ${f(RING_SHORT.omega)} * time + phase + bend) +
                  keep.y * ${f(RING_LONG.slope)} * sin(${f(RING_LONG.k)} * r - ${f(RING_LONG.omega)} * time + phase * 1.7 + bend);
        return dir * (s * drive * spread * (1.0 - smoothstep(${f(RING_REACH * 0.5)}, ${f(RING_REACH)}, r)));
    }

    #define RING_ALONG vec2(${f(JETTY.dirX)}, ${f(JETTY.dirZ)})
    #define RING_ACROSS vec2(${f(-JETTY.dirZ)}, ${f(JETTY.dirX)})
    const float HEAD_ALONG[3] = float[3](${HEAD_ALONGS.map(f).join(', ')});
    const float HEAD_ACROSS[4] = float[4](${HEAD_ACROSS.map(f).join(', ')});

    // the rings from a pile at c, of a radius, at p, all in the jetty's frame: none if p is out
    // of their reach
    vec2 islandPileRing(vec2 p, vec2 c, float radius, int row, float time, vec2 keep) {
        vec2 off = p - c;
        float d = length(off);
        float r = d - radius;
        if (r <= 0.0 || r > ${f(RING_REACH)}) return vec2(0.0);
        vec2 dir = off / d;
        vec4 flow = islandRingFlow(row, time - r * ${f(1 / RING_GROUP)});
        return islandRing(RING_ALONG * dir.x + RING_ACROSS * dir.y, r, inversesqrt(1.0 + r * ${f(1 / 0.135)}), flow, time, keep);
    }

    // the head's piles at a line across it and a column along it, the outer corners standing up
    // as mooring posts
    vec2 islandHeadRing(vec2 p, int line, int col, float time, vec2 keep) {
        float radius = line == 2 && (col == 0 || col == 3) ? 0.155 : 0.135;
        return islandPileRing(p, vec2(HEAD_ALONG[line], HEAD_ACROSS[col]), radius, ${HEAD_ROW} + line * 4 + col, time, keep);
    }

    // the slopes of all the rings at a point on the water
    vec2 islandRings(vec2 xz, float time, float footprint) {
        vec2 keep = 1.0 - smoothstep(vec2(0.12), vec2(0.3), footprint * vec2(${f(1 / RING_SHORT.length)}, ${f(1 / RING_LONG.length)}));
        vec2 e = xz - vec2(${f(JETTY.x)}, ${f(JETTY.z)});
        vec2 p = vec2(dot(e, RING_ALONG), dot(e, RING_ACROSS));
        if (keep.y <= 0.0 || p.x < ${f(-RING_REACH)} || p.x > ${f(Math.max(JETTY.length + JETTY.headDepth, mooringAlong - BOAT_PLAN.waterline.middle + BOAT_PLAN.waterline.half) + RING_REACH)} ||
            abs(p.y) > ${f(Math.max(JETTY.headWidth * 0.5, Math.abs(mooringAcross) + BOAT_PLAN.waterline.beam) + RING_REACH)}) {
            return vec2(0.0);
        }
        vec2 slope = vec2(0.0);

        // the walkway's piles: the pairs either side, which are all that can reach
        int k = int(floor(p.x * ${f(PILE_SPANS / JETTY.length)}));
        for (int i = 0; i < 2; i++) {
            int span = k + i;
            if (span < 0 || span > ${PILE_SPANS}) continue;
            float a = float(span) * ${f(JETTY.length / PILE_SPANS)};
            slope += islandPileRing(p, vec2(a, ${f(-PILE_ACROSS)}), 0.135, span * 2, time, keep);
            slope += islandPileRing(p, vec2(a, ${f(PILE_ACROSS)}), 0.135, span * 2 + 1, time, keep);
        }

        // the head's: the nearest two of its lines and of its columns, which are all that can
        // reach, for they stand further apart than the rings spread
        if (p.x > ${f(HEAD_ALONGS[0] - RING_REACH - 0.2)}) {
            int line = int(clamp(floor((p.x - HEAD_ALONG[0]) * ${f(1 / (HEAD_ALONGS[1] - HEAD_ALONGS[0]))}), 0.0, 1.0));
            int col = p.y < HEAD_ACROSS[1] ? 0 : (p.y < HEAD_ACROSS[2] ? 1 : 2);
            slope += islandHeadRing(p, line, col, time, keep);
            slope += islandHeadRing(p, line, col + 1, time, keep);
            slope += islandHeadRing(p, line + 1, col, time, keep);
            slope += islandHeadRing(p, line + 1, col + 1, time, keep);
        }

        // the boat's hull while it lies at its mooring, all along its waterline: the flow between
        // its stern, middle and bow
        vec2 b = p - vec2(${f(mooringAlong)}, ${f(mooringAcross)});
        float r = islandHullPlan(b, HULL_WATERLINE);
        if (islandBoatMoored > 0.5 && r > 0.0 && r < ${f(RING_REACH)}) {
            vec2 g = normalize(vec2(islandHullPlan(b + vec2(0.01, 0.0), HULL_WATERLINE) - r, islandHullPlan(b + vec2(0.0, 0.01), HULL_WATERLINE) - r));
            float t = clamp((b.x - g.x * r + ${f(BOAT_PLAN.waterline.middle)}) * ${f(1 / BOAT_PLAN.waterline.half)}, -1.0, 1.0);
            int row = t < 0.0 ? ${HULL_ROW} : ${HULL_ROW + 1};
            float then = time - r * ${f(1 / RING_GROUP)};
            vec4 flow = mix(islandRingFlow(row, then), islandRingFlow(row + 1, then), t < 0.0 ? t + 1.0 : t);
            slope += islandRing(RING_ALONG * g.x + RING_ACROSS * g.y, r, 1.5 * inversesqrt(1.0 + r * ${f(1 / 0.8)}), flow, time, keep);
        }
        return slope;
    }
`;

/**
 * The water's surface, blended over the scene beneath it. From above: the view through it, and
 * the sky it reflects, in the share the Fresnel equations give each - nearly all view looking straight
 * down, nearly all sky toward the horizon - with the sun's glitter on top, a glow in the crests
 * of the waves where the light comes through them, and foam where the swell breaks on the reef and
 * where the ripples run up the beach. From below: the bright disc of Snell's window overhead,
 * through which the world above shows, and outside it the sea's own color, mirrored. With
 * ISLAND_BAND defined, it draws the strip along the reef, and the breakers that stand up in it;
 * without, it leaves the strip to that. With ISLAND_DEPTH defined, it only lays the surface's
 * depth, for it to be shaded only where it is the nearest water (see NoonWater).
 */
export const waterFragmentGLSL = /* glsl */ `
    #include "gammaPS"

    uniform sampler2D islandRippleMap;
    uniform sampler2D islandNoiseMap;
    uniform highp sampler2D islandHeightMap;
    uniform vec4 islandHeightParams;    // xy: the heightfield's corner; z: one over its size
    uniform vec3 islandExtinction;
    uniform vec3 islandDownwelling;
    uniform vec3 islandScatter;
    uniform vec3 islandSunDirection;
    uniform vec3 islandSunColor;        // the light of the sun as it reaches the sea
    uniform vec3 islandAmbient;         // the sky's light from above
    uniform sampler2D islandSkyAtlas;   // the dynamic sky's prefiltered light, clouds and all
    uniform vec4 islandWind;            // xy: where the foam has drifted to; z: the ripples' strength

    ${waterCommonGLSL}

    // The engine's own reads of an environment atlas: its RGBP decoding, its rectangle for each
    // level of roughness, and its equirectangular mapping
    #include "decodePS"
    #include "envAtlasPS"
    #include "sphericalPS"

    vec3 islandSky(vec3 dir, float level) {
        vec3 d = normalize(dir) * vec3(-1.0, 1.0, 1.0);
        d.y = clamp(d.y, -1.0, 1.0);
        vec2 uv = toSphericalUv(d);
        float il = floor(level);
        vec3 a = decodeRGBP(texture(islandSkyAtlas, mapRoughnessUv(uv, il)));
        vec3 b = decodeRGBP(texture(islandSkyAtlas, mapRoughnessUv(uv, il + 1.0)));
        return mix(a, b, level - il);
    }

    ${swashLipGLSL}

    ${reefSurfGLSL()}

    #include "dynamicSkyHazePS"

    ${standingGLSL}

    ${mirrorGLSL}

    ${ringsGLSL}

    ${wakeGLSL}

    void main(void) {
        vec2 xz = vRestXZ;
        vec4 sea = islandSeaAt(xz);
        float time = islandWater.y;
        float footprint = max(length(dFdx(xz)), length(dFdy(xz)));
        vec2 bearing = xz / max(length(xz), 1.0);

        #ifndef ISLAND_BAND
        // the strip along the reef has a grid of its own, fine enough for the breakers (they
        // overlap a little at its edges, where it lies flat)
        if (sea.y > ${(-REEF_BAND.inside - 4).toFixed(1)} && sea.y < ${(REEF_BAND.outside + 4).toFixed(1)}) {
            float behind = islandBreakRadius(atan(xz.y, xz.x)) - length(xz);
            if (behind > ${(-REEF_BAND.outside + 1).toFixed(1)} && behind < ${(REEF_BAND.inside - 1).toFixed(1)}) {
                discard;
            }
        }
        #endif

        // none inside the boat, whose cockpit, as the boat heels, dips below the sea
        if (islandInHull((islandBoatFrame * vec4(vWorldPos, 1.0)).xyz)) {
            discard;
        }

        #ifdef ISLAND_DEPTH
        gl_FragColor = vec4(0.0);
        return;
        #endif

        // The sea floor beneath, from the heightfield: how deep the water is here
        float floorHeight = texture(islandHeightMap, (xz - islandHeightParams.xy) * islandHeightParams.z).r;
        float depth = vWorldPos.y - floorHeight;
        // a film of water a few centimeters deep is glassy: the waves and ripples die in it
        float glassy = smoothstep(0.02, 0.5, depth);

        // The waves' normal, with those too fine for the pixel left out
        vec3 sums;
        vec3 disp = islandWaves(xz, time, sea, footprint, sums);
        vec3 normal = vec3(-sums.x * glassy, 1.0 - sums.y, -sums.z * glassy);
        // and the breaker's, on the reef
        float breaker = 0.0;
        float breakerSlope = 0.0;
        float breakerPeak = 1.0;
        #ifdef ISLAND_BAND
        // (where a pixel is wider than a breaker's face, the breaker as the strip's points have it
        // will do)
        if (footprint < 1.0) {
            breaker = islandBreakerAlong(xz, vAlong, breakerSlope, breakerPeak);
        } else {
            breaker = vBreaker.x;
            breakerSlope = vBreaker.y;
            breakerPeak = vBreaker.z;
        }
        normal.xz += breakerSlope * bearing;
        disp.y += breaker;
        #endif

        // Ripples on the waves: the ripple map's two fields, which run downwind on their own (see
        // rippleGLSL), the second finer and laid turned, so they never line up; its slopes are
        // turned back to the world's frame. Where they are too fine for the pixel they fade, and
        // their slopes roughen the reflection instead. The wash churned up behind the boat
        // smooths them away.
        vec4 wake = islandWakeSample(xz);
        float rippleFade = 1.0 - smoothstep(0.08, 0.6, footprint);
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
        vec2 slope1 = texture(islandRippleMap, xz * (1.0 / 9.0)).rg - 0.5;
        vec2 slope2 = (texture(islandRippleMap, turn * xz * (1.0 / 3.7)).ba - 0.5) * turn;
        vec2 ripple = slope1 * 0.55 + slope2 * 0.35;
        normal.xz -= ripple * islandWind.z * glassy * mix(0.25, 1.0, rippleFade) * (1.0 - 0.75 * smoothstep(0.0, 0.2, wake.w));
        // and the rings off the jetty's piles and the boat, as the water runs past them
        normal.xz -= islandRings(xz, time, footprint) * glassy;
        // and the wake, a walker's rings (see wakeMapGLSL), which run on in water far too shallow
        // for the rest, or the boat's waves (see boatWakeGLSL)
        normal.xz -= wake.xy * smoothstep(0.01, 0.06, depth);
        normal = normalize(normal);
        float roughness = mix(0.12, 0.03, rippleFade);

        vec3 toEye = islandEye - vWorldPos;
        float dist = length(toEye);
        vec3 V = toEye / dist;

        // The water is drawn over the scene beneath it, blended: it adds its own light (color, the
        // light it sends the eye) and lets a share of what lies behind it show through (clear),
        // so the scene need not be captured for it. Its share is one number for all three
        // colors: the sea floor's own shader has already dimmed and blued it for the water over it

        if (islandWater.z > 0.5) {
            // Seen from below. Sunlight crossing into the water bends toward the vertical, so the
            // whole sky above is squeezed into a disc overhead, Snell's window; outside it the
            // surface is a mirror, reflecting the sea's own glow
            vec3 n = -normal;
            vec3 I = -V;
            vec3 refracted = refract(I, n, 1.333);
            float cosi = clamp(dot(V, n), 0.0, 1.0);
            float window = dot(refracted, refracted) > 0.0 ? 1.0 : 0.0;
            float f0 = 0.02;
            float fresnel = window > 0.0 ? f0 + (1.0 - f0) * pow(1.0 - abs(dot(refracted, normal)), 5.0) : 1.0;
            // the edge of the window is a bright, rainbow tinted ring, then the mirror
            float edge = smoothstep(0.0, 0.15, dot(refracted, refracted));
            // what the mirror shows is the sea floor below, sunlit and blued by the water twice
            // over, or in deep water the sea's own glow
            vec3 floorLight = (islandSunColor * max(islandSunDirection.y, 0.0) * 0.55 + islandAmbient * 0.5) * vec3(0.8, 0.77, 0.66);
            floorLight *= exp(-islandDownwelling * max(depth, 0.0) * 2.0);
            vec3 mirror = mix(islandScatter, floorLight, exp(-max(depth, 0.0) / 6.0));
            // the world above shows through the window
            float open = (1.0 - fresnel) * edge;
            vec3 through = exp(-islandExtinction * dist);
            vec3 glow = islandScatter * exp(-islandDownwelling * max(islandWater.x - islandEye.y, 0.0) * 0.7);
            vec3 color = mirror * (1.0 - open) * through + glow * (1.0 - through);
            float clear = open * dot(through, vec3(0.2126, 0.7152, 0.0722));
            gl_FragColor = vec4(gammaCorrectOutput(color), 1.0 - clear);
            return;
        }

        // Seen from above. The view through the water, and what it adds
        vec3 color = vec3(0.0);
        float clear = 1.0;
        // The water a breaker lifts is seen into: low on its face, through meters of it, so the
        // floor fades into the sea's own deep glow; toward its top, where it thins, the light comes
        // through it, turquoise
        if (breaker > 0.01) {
            vec3 through = exp(-islandExtinction * breaker * 3.0);
            vec3 lit = (islandSunColor * max(islandSunDirection.y, 0.0) + islandAmbient) * exp(-islandExtinction * 3.0) * 0.08;
            float thin = clamp(breaker / breakerPeak, 0.0, 1.0);
            vec3 body = mix(islandScatter, lit, thin * thin);
            color = body * (1.0 - through);
            clear = dot(through, vec3(0.2126, 0.7152, 0.0722));
        }

        // The sky, mirrored, blurred as the ripples roughen the surface; below the horizon the
        // reflection would be of the sea itself, so it is folded back up
        // Far off, the ripples are finer than a pixel and left out of the normal, but their slopes
        // are still there: the facets turned toward the eye mirror sky from higher up, bluer than
        // the horizon, and fewer of them glance at the eye, so a far sea is darker and bluer than
        // a flat mirror of the horizon would be
        float unseen = 1.0 - rippleFade;
        vec3 R = reflect(-V, normal);
        R.y = abs(R.y) + 0.32 * unseen;
        R = normalize(R);
        vec3 sky = islandSky(R, 1.0 + roughness * 18.0);

        float cosv = max(dot(normal, V), 0.0);
        float slope = 0.24 * unseen;
        cosv = sqrt(cosv * cosv + slope * slope);
        float fresnel = 0.02 + 0.98 * pow(1.0 - min(cosv, 1.0), 5.0);

        // And where the reflected view meets the island, the jetty or the boat, what it meets
        // instead of the sky (see islandMirror), where the surface reflects enough to show it.
        // Far off, where the ripples are finer than a pixel, their slopes smear it up and down,
        // and it fades toward the sky's
        float mirrored = 0.0;
        float spread = 0.003 + length(fwidth(R));
        if (fresnel > 0.03) {
            vec4 mirror = islandMirror(vWorldPos, R, spread);
            mirrored = mirror.a * smoothstep(0.03, 0.06, fresnel) * (1.0 - 0.5 * unseen);
            sky = mix(sky, mirror.rgb, mirrored);
        }
        color = mix(color, sky, fresnel);
        clear *= 1.0 - fresnel;

        // The glitter of the sun: a sharp highlight, spread by the slopes the surface's
        // roughness stands for, and the moon's own path at night; none in the jetty's shadow, or
        // the boat's, where there is any to lose
        vec3 H = normalize(islandSunDirection + V);
        float a2 = roughness * roughness;
        float nh = max(dot(normal, H), 0.0);
        float dd = nh * nh * (a2 - 1.0) + 1.0;
        float ggx = a2 / (3.14159 * dd * dd);
        float visible = smoothstep(-0.02, 0.06, islandSunDirection.y);
        float glitter = ggx * fresnel * 0.25 * visible * (1.0 - mirrored);
        if (glitter > 1e-4 && islandBlocked(vWorldPos + islandSunDirection * 8.0, vWorldPos)) {
            glitter = 0.0;
        }
        color += islandSunColor * glitter;

        // Where the waves' crests stand between the eye and the sun, light comes through them,
        // turquoise
        float crest = max(disp.y, 0.0) * smoothstep(0.0, 4.0, sea.w);
        float back = pow(max(dot(-V, islandSunDirection) * 0.5 + 0.5, 0.0), 3.0);
        color += islandScatter * crest * back * 3.5;

        // Foam. Where the swell breaks on the reef, and along the beach, a lacy edge where the
        // surge runs up the sand and slides back
        // (from afar, where their repeats would line up into a lattice, the noises fade to their
        // average)
        float far = smoothstep(0.2, 1.5, footprint);
        vec4 foamNoise = mix(texture(islandNoiseMap, xz * (1.0 / 6.0) + islandWind.xy * 0.03), vec4(0.5), smoothstep(0.15, 0.6, footprint));
        vec4 foamFine = mix(texture(islandNoiseMap, xz * (1.0 / 1.4) - islandWind.xy * 0.05), vec4(0.5), smoothstep(0.04, 0.15, footprint));
        vec4 foamBroad = texture(islandNoiseMap, mat2(0.8, 0.6, -0.6, 0.8) * xz * (1.0 / 41.0) + vec2(0.37, 0.11) + islandWind.xy * 0.004);
        float laceNoise = foamNoise.r * 0.55 + foamFine.g * 0.45;
        float lace = smoothstep(0.42, 0.62, laceNoise);
        // the surf on the reef (see islandReefSurf), its foam torn into patches as well as lace
        float surf = 0.0;
        if (sea.y > -30.0 && sea.y < 14.0) {
            float patches = mix(texture(islandNoiseMap, xz * (1.0 / 13.0) + vec2(0.71, 0.23) + islandWind.xy * 0.01).g, 0.5, smoothstep(1.2, 3.0, footprint));
            #ifdef ISLAND_BAND
            surf = islandReefSurfAlong(xz, vAlong, laceNoise * 0.5 + patches * 0.5, footprint);
            #else
            surf = islandReefSurf(xz, time, laceNoise * 0.5 + patches * 0.5, footprint);
            #endif
        }
        // Along the beaches, the surge's swash. The bigger waves break into a short run of white
        // water in the last few meters, and each runs up the sand behind a thin, bright, scalloped
        // lip of foam; where it stops, the lip is left stranded on the sand (see the terrain), and
        // the backwash drains away as a glassy sheet, with a little lace in it
        float edgeFoam = 0.0;
        float scallop = 0.0;
        if (sea.z > -12.0 && sea.z < 30.0) {
            vec3 surge = islandSwash(xz, sea.z, time);
            float p = surge.x;
            float big = smoothstep(0.06, 0.09, surge.y);
            // the white water, from the toe of the wave's front back up its face
            float white = smoothstep(0.0, 0.012, p) * exp(-p * 18.0) * big;
            white *= smoothstep(0.015, 0.05, depth) * (1.0 - smoothstep(0.18, 0.42, depth));
            white *= smoothstep(0.3, 0.55, foamBroad.g * 0.5 + foamNoise.b * 0.5);
            // the lip, while the wave runs up: scalloped, a little behind the water's very edge
            // here and there, and broken. As the wave stops, the terrain takes it over, lying
            // where it is (see terrainStrandedFoam)
            vec3 lipShape = islandSwashLip(xz, footprint);
            scallop = lipShape.x;
            float running = smoothstep(0.0, 0.02, p) * (1.0 - smoothstep(${(SWASH.rise - 0.02).toFixed(3)}, ${(SWASH.rise + 0.01).toFixed(3)}, p));
            float lip = running * islandSwashLipAt(depth, lipShape);
            // with a ragged fringe of bubbles behind it (close by, finer than the lace)
            float lipDepth = depth - lipShape.x;
            float bubbles = mix(0.5, texture(islandNoiseMap, xz * (1.0 / 0.37) + vec2(0.29, 0.53)).g, 1.0 - smoothstep(0.01, 0.04, footprint));
            float froth = smoothstep(0.56, 0.7, bubbles * 0.6 + foamFine.g * 0.4);
            float fringe = running * smoothstep(lipShape.y * 0.5, lipShape.y, lipDepth) * (1.0 - smoothstep(0.012, 0.04, lipDepth)) * froth * 0.55;
            // and the backwash's lace, thinning as it drains
            float draining = smoothstep(${SWASH.rise.toFixed(3)}, ${(SWASH.rise + 0.05).toFixed(3)}, p) * exp(-(p - ${SWASH.rise.toFixed(3)}) * ${(SWASH.period / 3).toFixed(4)});
            float trail = draining * (1.0 - smoothstep(0.005, 0.03, depth)) * froth;
            edgeFoam = lip + fringe * mix(0.6, 1.0, lace) + white * (0.3 + 0.7 * lace) + trail * 0.3;
        }
        // (far off, the swash is too fine to see)
        edgeFoam *= 1.0 - far;
        // and the boat's white water, torn into lace (the slick it leaves, up to a quarter of it,
        // shows none)
        float wakeFoam = smoothstep(0.45, 0.95, wake.w * (0.3 + 1.4 * laceNoise));
        float foam = clamp(surf + edgeFoam + wakeFoam, 0.0, 1.0);
        // (lit as the breaker's slopes face the sun and the sky)
        vec3 foamNormal = normalize(vec3(breakerSlope * bearing.x, 1.0, breakerSlope * bearing.y));
        vec3 foamLight = islandSunColor * max(dot(foamNormal, islandSunDirection), 0.0) * 0.9 + islandAmbient * (0.6 + 0.4 * foamNormal.y);

        // Where the water thins to nothing on the sand, the surface fades into the floor, the
        // foam last
        float shallow = depth - scallop;
        float edge = smoothstep(0.0, 0.01, shallow);
        color *= edge;
        clear = mix(1.0, clear, edge);
        // (the white water standing on a breaker hides all behind it)
        float covered = foam * mix(0.9, 1.0, smoothstep(0.05, 0.3, breaker)) * smoothstep(0.0, 0.0015, shallow);
        color = mix(color, foamLight * 0.85, covered);
        clear *= 1.0 - covered;

        // and the air between it and the eye hazes all of it
        float haze = dynamicSkyHazeAmount(islandEye, vWorldPos);
        color = mix(color, dynamicSkyHazeColor(vWorldPos - islandEye), haze);
        clear *= 1.0 - haze;
        gl_FragColor = vec4(gammaCorrectOutput(color), 1.0 - clear);
    }
`;


/**
 * The spray the breakers throw up: a curtain along the reef where they break, each column of it
 * a bearing (vertex_position.x) and a share of the way up it (y). As a crest pitches over, the
 * spray bursts up above it, hangs a moment, drifts in with the white water and thins away; where
 * no wave breaks, the column folds flat to nothing.
 */
export const sprayVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;
    uniform mat4 matrix_viewProjection;

    ${waterCommonGLSL}

    varying vec3 vSpray;    // x: how far along the reef, in meters; y: how far up the spray; z: how much of it

    void main(void) {
        float angle = vertex_position.x;
        float up = vertex_position.y;
        vec2 bearing = vec2(cos(angle), sin(angle));
        float radius = islandBreakRadius(angle);
        float share = islandSurfShare(bearing, radius);
        float cycles = islandBreakPhase(bearing * radius, angle, islandWater.y);
        vec2 timing = islandPhaseTiming(cycles);
        float age = timing.y;
        float breaks = islandSurfBreaks(timing.x, angle, share);
        float height = islandBreakerHeight(breaks, share);
        // A wave breaks a stretch of the reef at a time, peeling along it, a few meters a second
        // in places: how far behind the end of the stretch broken so far the column stands, in
        // meters. The spray thickens and climbs in behind that end, rather than standing up there
        // as a wall, as it would at once a column apart
        float ahead = angle + 1.0 / radius;
        float perMeter = abs(islandBreakPhase(vec2(cos(ahead), sin(ahead)) * islandBreakRadius(ahead), ahead, islandWater.y) - cycles);
        float lead = smoothstep(0.0, 4.0, fract(cycles) / max(perMeter, 1e-4));
        float amount = smoothstep(0.0, 0.12, age) * exp(-age * ${(1 / 0.75).toFixed(6)}) * breaks * smoothstep(0.0, 0.25, share) * lead;
        // it bursts up to half again the wave's height, leaning in with the wind
        float rise = height * (0.4 + 1.2 * (1.0 - exp(-age * ${(1 / 0.3).toFixed(6)}))) * mix(0.3, 1.0, lead) * step(0.003, amount);
        float front = islandBoreFront(age, islandBoreReach(breaks, share));
        vec2 xz = bearing * (radius - front * 0.6 - up * rise * 0.35);
        float slope;
        float peak;
        float base = islandBreaker(xz, islandWater.y, slope, peak);
        vec3 world = vec3(xz.x, islandWater.x + base * 0.8 + up * rise, xz.y);
        vSpray = vec3(angle * radius, up, amount);
        vWorldPos = world;
        vRestXZ = xz;
        gl_Position = matrix_viewProjection * vec4(world, 1.0);
    }
`;

/** The spray's pixels: billows of white, lit by the sun and the sky, through the air. */
export const sprayFragmentGLSL = /* glsl */ `
    #include "gammaPS"

    uniform sampler2D islandNoiseMap;
    uniform vec3 islandSunDirection;
    uniform vec3 islandSunColor;
    uniform vec3 islandAmbient;

    ${waterCommonGLSL}

    #include "dynamicSkyHazePS"

    varying vec3 vSpray;

    void main(void) {
        float up = vSpray.y;
        // billows, rising and torn, thinner toward the spray's top and its foot
        vec2 uv = vec2(vSpray.x * (1.0 / 30.0), up * 0.18 - islandWater.y * 0.04);
        float billows = texture(islandNoiseMap, uv).r * 0.65 + texture(islandNoiseMap, uv * vec2(2.7, 2.3) + vec2(0.37, 0.61)).g * 0.35;
        float density = vSpray.z * smoothstep(0.0, 0.3, up) * (1.0 - smoothstep(0.3, 1.0, up));
        float alpha = smoothstep(0.62 - 0.4 * density, 0.85 - 0.25 * density, billows) * min(density * 2.0, 1.0) * 0.85;
        if (alpha < 0.004) {
            discard;
        }
        vec3 color = islandSunColor * max(islandSunDirection.y, 0.0) * 0.85 + islandAmbient;
        color = dynamicSkyHaze(color, islandEye, vWorldPos);
        gl_FragColor = vec4(gammaCorrectOutput(color), alpha);
    }
`;


// ---------------------------------------------------------------------------------------------
// Plants
// ---------------------------------------------------------------------------------------------

/**
 * Sways a plant in the trade wind: the whole plant leans and rocks downwind, more the higher a
 * part of it stands, and its leaves flutter, the more toward their tips (the u of a leaf's
 * texture coordinates, 0 at its base and 1 at its tip), and not at all where the plant meets the
 * ground. Works on instanced plants: each instance rocks in its own time. Statements for
 * plantTransformGLSL.
 */
const swayGLSL = /* glsl */ `
    // small plants far off shrink into the ground before their patch stops being drawn, so
    // they fade out of the view rather than pop
    if (swayParams.w > 0.0) {
        posW.xyz = origin + (posW.xyz - origin) * (1.0 - smoothstep(swayParams.w * 0.7, swayParams.w, distance(origin, islandEye)));
    }
    float t = islandBreeze.w;
    float phase = dot(origin.xz, vec2(0.13, 0.07));
    float h = max(local.y, 0.0) / swayParams.x;
    float rock = 0.55 + 0.3 * sin(t * 0.9 + phase) + 0.15 * sin(t * 2.3 + phase * 2.7);
    vec2 sway = islandBreeze.xy * islandBreeze.z * swayParams.y * rock * h * h;
    #ifdef UV0
        float tip = vertex_texCoord0.x;
    #else
        float tip = 0.0;
    #endif
    vec3 flutter = vec3(
        sin(t * 6.1 + dot(posW.xyz, vec3(2.1, 1.7, 2.9))),
        sin(t * 5.3 + dot(posW.xyz, vec3(1.3, 2.7, 1.9))),
        sin(t * 4.7 + dot(posW.xyz, vec3(2.5, 1.1, 1.7)))
    ) * 0.035 * islandBreeze.z * swayParams.z * (0.25 + tip) * smoothstep(0.0, 0.3, h);
    posW.xyz += vec3(sway.x, -0.12 * length(sway), sway.y) + flutter;
`;

/**
 * Lays a tree's surface roots on the ground: each vertex's height in the tree is taken as its
 * height above the ground beneath it, in the island's heightfield, so a root follows every rise
 * and dip as it runs out from the trunk, wherever the tree stands. Far off (swayParams.w) they
 * sink into the ground, before their patch stops being drawn. Statements for
 * plantTransformGLSL.
 */
const laidGLSL = /* glsl */ `
    float ground = textureLod(islandHeightMap, (posW.xz - islandHeightParams.xy) * islandHeightParams.z, 0.0).r;
    float above = local.y * length(dModelMatrix[1].xyz);
    float away = smoothstep(swayParams.w * 0.6, swayParams.w, distance(origin, islandEye));
    posW.y = ground + mix(above, -0.4, away);
`;

/**
 * A plant's transform chunk: places each vertex in the world as the given statements do, which
 * move posW, the vertex's position in the world, given local, its position in the plant, and
 * origin, the plant's place in the world.
 *
 * @param {string} place - The GLSL statements.
 * @returns {string} The chunk.
 */
const plantTransformGLSL = place => /* glsl */ `
    uniform vec4 islandBreeze;      // xy: the way the wind blows; z: its strength; w: time
    uniform vec4 swayParams;        // x: the plant's height; y: how far it sways; z: how its leaves flutter; w: how far off it shrinks away, or 0

    vec4 getPosition() {
        dModelMatrix = getModelMatrix();
        vec3 local = vertex_position.xyz;
        vec4 posW = dModelMatrix * vec4(local, 1.0);
        vec3 origin = dModelMatrix[3].xyz;
        ${place}
        dPositionW = posW.xyz;
        return matrix_viewProjection * posW;
    }

    vec3 getWorldPosition() {
        return dPositionW;
    }
`;

/**
 * Leaves: lit softly all round, as a crown of leaves is, and glowing where the sun shines through
 * them toward the eye. What lies on the beach (litAsLeaves 0, see foliageChunks) is lit as the
 * ground is, with the caustics.
 */
const foliageDiffuseGLSL = /* glsl */ `
    float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
        float nDotL = dot(worldNormal, -lightDirNorm);
        if (litAsLeaves == 0.0) return max(nDotL, 0.0) * islandCaustic(vPositionW);
        float wrap = max((nDotL + 0.45) / 1.45, 0.0);
        float through = pow(max(dot(dViewDirW, lightDirNorm), 0.0), 4.0) * 0.7;
        return wrap * 0.9 + through;
    }
`;

/**
 * A plant's bark: the medium, and the sway; or, where laidOnGround is 1, a tree's surface roots
 * laid on the ground (see laidGLSL). That is a uniform rather than chunks of their own, so the
 * two share their shaders; every material that takes these chunks sets it.
 */
export const barkChunks = {
    ...litChunks(),
    transformVS: /* glsl */ `
        uniform float laidOnGround;
        ${plantTransformGLSL(/* glsl */ `
            if (laidOnGround == 1.0) {
                ${laidGLSL}
            } else {
                ${swayGLSL}
            }
        `)}
    `
};

/**
 * Far off, a leaf texture's smaller mips average its leaflets with the gaps between them, and an
 * alpha test at the usual threshold thins a palm's crown to its ribs. The test eases with
 * distance, so the crowns keep their fullness. And with alpha to coverage, an averaged alpha
 * would turn into as many samples, and a far crown into a ghost of itself: the alpha is
 * sharpened about the threshold, so leaves are solid with an edge a pixel wide.
 */
const foliageAlphaTestGLSL = /* glsl */ `
    uniform float alpha_ref;
    void alphaTest(float a) {
        float edge = max(fwidth(a), 0.0001);
        float far = smoothstep(8.0, 70.0, distance(vPositionW, islandEye));
        float threshold = alpha_ref * mix(1.0, 0.3, far);
        if (a < threshold) discard;
        dAlpha = clamp((a - threshold) / edge + 0.5, 0.0, 1.0);
    }
`;

/**
 * A plant's leaves: the medium, the sway, and leaves' light, where litAsLeaves is 1. What lies on
 * the beach, the wrack and the fallen fronds, takes them too, with litAsLeaves 0: alpha tested as
 * leaves are, but lit as the ground is, and shrinking away far off (swayParams.w). That is a
 * uniform rather than chunks of their own, so the two share their shaders; every material that
 * takes these chunks sets it.
 */
export const foliageChunks = {
    ...litChunks(/* glsl */ `
        uniform float litAsLeaves;
    `),
    transformVS: plantTransformGLSL(swayGLSL),
    lightDiffuseLambertPS: foliageDiffuseGLSL,
    alphaTestPS: foliageAlphaTestGLSL,
    emissivePS: bounceGLSL(true)
};

// ---------------------------------------------------------------------------------------------
// The reef
// ---------------------------------------------------------------------------------------------

/** Instanced corals, each copy tinted by a color of its own. */
const coralInstancingGLSL = /* glsl */ `
    attribute vec4 instance_line1;
    attribute vec4 instance_line2;
    attribute vec4 instance_line3;
    attribute vec4 instance_line4;
    attribute vec4 instance_color;
    // which copies this batch draws: 1, those nearer than CORAL_DETAIL; -1, those farther; 0, all
    uniform float coralDetailSide;
    // x: how far from the eye the kind is drawn; y: how far from the eye it casts a shadow, in meters
    uniform vec2 coralReach;

    mat4 getModelMatrix() {
        mat4 m = matrix_model * mat4(instance_line1, instance_line2, instance_line3, instance_line4);
        float d = distance(m[3].xyz, islandEye);
        // far off, a colony shrinks into the sea floor before its square of the reef stops being
        // drawn, so the reef fades out of the view rather than pops
        float s = max(1.0 - smoothstep(coralReach.x * 0.6, coralReach.x, d), 1e-3);
        // a square of the reef that reaches across CORAL_DETAIL draws both its full batch and its
        // coarse one, and each colony is drawn by the one for its own distance (the other
        // collapses it to a point, which draws nothing), so the colonies change one by one
        if (coralDetailSide * (CORAL_DETAIL - d) < 0.0) s = 0.0;
        #ifdef SHADOW_PASS
            // its shadow grows in from nothing as it comes within coralReach.y, so the shadows of
            // a square of the reef never appear all at once as the square starts casting them
            s *= 1.0 - smoothstep(coralReach.y * 0.8, coralReach.y, d);
        #endif
        m[0].xyz *= s;
        m[1].xyz *= s;
        m[2].xyz *= s;
        return m;
    }
`;

/**
 * The swell's surge, rocking whatever stands up into the water to and fro: sea fans, soft corals
 * and anemones' tentacles. Stiff at the base, loose at the top. Stony corals take it too, with
 * no sway (swayParams.y 0), so they share their shaders with the soft ones.
 */
const surgeGLSL = /* glsl */ `
    uniform vec4 islandBreeze;
    uniform vec3 swayParams;        // x: how tall it stands; y: how far it sways; z: how much its tips flicker

    vec4 getPosition() {
        dModelMatrix = getModelMatrix();
        vec3 local = vertex_position.xyz;
        vec4 posW = dModelMatrix * vec4(local, 1.0);
        vec3 origin = dModelMatrix[3].xyz;
        float t = islandBreeze.w;
        float phase = dot(origin.xz, vec2(0.19, 0.11));
        float h = max(local.y, 0.0) / swayParams.x;
        float surge = sin(t * 0.85 + phase) * 0.7 + sin(t * 2.1 + phase * 1.7 + local.x * 6.0) * 0.3 * swayParams.z;
        vec2 dir = normalize(vec2(-0.96, 0.28) + vec2(sin(phase), cos(phase)) * 0.4);
        posW.xz += dir * surge * swayParams.y * h * h;
        dPositionW = posW.xyz;
        return matrix_viewProjection * posW;
    }

    vec3 getWorldPosition() {
        return dPositionW;
    }
`;

/**
 * A coral's surface, worked out once for its normal and its color: noise projected onto it from
 * the three axes, as on the mountain's walls, so it wraps any shape without a seam. Its lobes,
 * knobs a hand or two across with sharp creases between them, stand out of the mesh by up to
 * `relief` times 5 cm, and close by, the cups of its polyps by a few millimeters; the creases are
 * darker, and the colony is mottled in broad patches.
 */
const coralSurfaceGLSL = /* glsl */ `
    uniform sampler2D islandNoiseMap;
    // how far its lobes stand out of its mesh, a share of 5 cm; 0 for none
    uniform float coralRelief;
    varying vec4 vCoralTint;

    // (only the forward pass has the surface's normal)
    #ifdef FORWARD_PASS
    float coralHeight;
    vec2 coralSlope;
    float coralShade;
    bool coralReady = false;

    // (a bias reads a smaller mip, which leaves out the noise's finest octaves)
    vec4 coralNoise(vec3 p, vec3 w, float scale, vec2 offset, float bias) {
        return texture(islandNoiseMap, p.zy * scale + offset, bias) * w.x +
               texture(islandNoiseMap, p.xz * scale + offset + vec2(0.37, 0.61), bias) * w.y +
               texture(islandNoiseMap, p.xy * scale + offset + vec2(0.71, 0.23), bias) * w.z;
    }

    void coralPrepare() {
        if (coralReady) return;
        coralReady = true;
        vec3 p = vPositionW;
        vec3 w = pow(abs(normalize(vNormalW)), vec3(4.0));
        w /= w.x + w.y + w.z + 0.0001;
        float footprint = max(length(dFdx(p)), length(dFdy(p)));
        // the lobes: where the noise crosses its middle runs a network of creases, and between
        // them it rises into rounded knobs a hand or two across (only its broad octaves, so the
        // creases run smoothly)
        float rise = (coralNoise(p, w, 1.0 / 0.9, vec2(0.0), 2.5).r - 0.5) * 3.5;
        float crease = min(abs(rise), 1.0);
        float lobes = 1.0 - (1.0 - crease) * (1.0 - crease);
        // (creases finer than a few pixels would only bump the normal into noise: their shading stays)
        float relief = coralRelief * 0.05 * (1.0 - smoothstep(0.015, 0.04, footprint));
        // how the lobes rise to the next pixel across and down: the noise's own change, which is
        // smooth, through the creases' V at this very pixel (the V's change read off the block of
        // pixels the GPU shades together would step along the creases like stairs)
        coralSlope = vec2(dFdx(rise), dFdy(rise)) * 2.0 * (1.0 - crease) * sign(rise) * relief;
        float polyps = mix(0.5, coralNoise(p, w, 1.0 / 0.045, vec2(0.53, 0.19), 0.0).g, 1.0 - smoothstep(0.004, 0.012, footprint));
        float patches = coralNoise(p, w, 1.0 / 1.3, vec2(0.29, 0.83), 0.0).b;
        coralHeight = coralRelief * polyps * 0.003;
        // the knobs' tops paler, the creases between them dark
        coralShade = mix(1.0, mix(0.6, 1.1, lobes), min(coralRelief * 1.5, 1.0)) * mix(0.8, 1.12, patches) * mix(0.94, 1.04, polyps);
    }
    #endif
`;

/**
 * Chunks for a coral, or anything else on the reef. What differs from one kind to the next are
 * uniforms, so the kinds share their shaders: coralReach (how far from the eye it is drawn and
 * casts a shadow; it shrinks away toward each), coralRelief (how far its lobes stand out of its
 * mesh) and swayParams (how it rocks in the surge; see surgeGLSL).
 *
 * @param {boolean} textured - Whether its color comes from its texture rather than its vertices.
 * @param {number} detail - How far from the eye its full mesh gives way to its coarse one, in
 * meters, for the batches that draw one of the two (see coralDetailSide).
 * @returns {Record<string, string>} The chunks.
 */
export const coralChunks = (textured, detail) => ({
    ...litChunks(coralSurfaceGLSL, {
        vertexDeclarations: /* glsl */ `
            varying vec4 vCoralTint;
        `,
        vertexEnd: /* glsl */ `
            #ifdef INSTANCING
                vCoralTint = instance_color;
            #else
                vCoralTint = vec4(1.0);
            #endif
        `
    }),
    transformInstancingVS: `#define CORAL_DETAIL ${detail.toFixed(1)}\n${coralInstancingGLSL}`,
    transformVS: surgeGLSL,
    ...(textured ? {} : {
        diffusePS: /* glsl */ `
            void getAlbedo() {
                coralPrepare();
                dAlbedo = saturate(vVertexColor.rgb) * vCoralTint.rgb * coralShade;
            }
        `,
        // the lobes and polyps bump the surface's normal, by the way their height changes from
        // pixel to pixel (Mikkelsen's bump mapping, which needs no tangents)
        normalMapPS: /* glsl */ `
            void getNormal() {
                if (coralRelief == 0.0) {
                    dNormalW = dVertexNormalW;
                    return;
                }
                coralPrepare();
                vec3 n = dVertexNormalW;
                vec3 p = vPositionW;
                vec3 dpdx = dFdx(p);
                vec3 dpdy = dFdy(p);
                vec3 r1 = cross(dpdy, n);
                vec3 r2 = cross(n, dpdx);
                float det = dot(dpdx, r1);
                vec3 grad = sign(det) * ((dFdx(coralHeight) + coralSlope.x) * r1 + (dFdy(coralHeight) + coralSlope.y) * r2);
                dNormalW = normalize(abs(det) * n - grad);
            }
        `
    })
});


// ---------------------------------------------------------------------------------------------
// The fish
// ---------------------------------------------------------------------------------------------

/**
 * Where a fish is and which way it faces, worked out in its vertex shader from how it swims (see
 * NoonFish), so the fish cost the CPU nothing as they swim. Its group's lead wanders the group's
 * haunt on a loop that takes long to repeat; the fish keeps its place in the group, in the
 * group's own frame, turning as the group turns, as a school's fish do, or about the group's
 * middle, a little behind the lead, so a school follows its lead round its turns; it strays
 * about its place on a loop of its own; it keeps clear of the floor and under the surface, and
 * out of the way of the eye. It faces the way it swims, found from where it was a moment before,
 * or when it barely moves, into the current; and as its heading swings, it bends into the turn.
 * Far off, it shrinks away to nothing, and its shadow sooner.
 */
const fishPoseGLSL = /* glsl */ `
    attribute vec4 fishHaunt;   // xz: the middle of the group's haunt; y: how far its lead roams; w: the group's own clock
    attribute vec4 fishWays;    // x: how fast the group swims, m/s; y: how high above the floor; z: how far under the surface, at least; w: 1 to keep its place in the group's frame
    attribute vec4 fishPlace;   // xyz: its place in the group; w: how far behind the lead it follows, in seconds
    attribute vec4 fishOwn;     // x: its length; y: how far it strays from its place; z: how fast; w: its own phase
    uniform vec4 fishSwim;      // x: its tail's beats a second; y: how far its tail sweeps, a share of its length; z: how far off it is drawn; w: how far off it casts a shadow
    uniform vec4 fishHabit;     // x: how hard it heads into the current, as if swimming at so many m/s; y: how near the floor it comes

    // the way into the current, for a fish that barely moves
    const vec2 fishCurrent = vec2(0.96, -0.28);
    // how near the eye a fish comes before it swims aside
    const float fishKeep = 1.8;
    // how hard a fish heads the way its group goes, as if swimming at so many m/s: so one that
    // barely moves lines up with its group, rather than spinning about
    const float fishAlign = 0.12;

    // what the body's bend needs of the pose (see getPosition)
    float fishBeat;
    float fishSweep;
    float fishTurn;

    vec2 fishLead(float t) {
        float u = t * fishWays.x / max(fishHaunt.y, 0.5) + fishHaunt.w;
        vec2 loop = vec2(sin(u) + 0.35 * sin(2.3 * u + 1.7), cos(0.83 * u) + 0.35 * cos(1.9 * u + 0.4));
        return fishHaunt.xz + loop * (fishHaunt.y * 0.74);
    }

    float fishSoftMin(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
        return mix(b, a, h) - k * h * (1.0 - h);
    }

    vec3 fishPoint(float t, out vec2 ahead) {
        float behind = t - fishPlace.w;
        vec2 lead = fishLead(behind);
        ahead = normalize(lead - fishLead(behind - 0.5) + vec2(1e-5, 0.0));
        vec2 place = mix(fishPlace.xz, vec2(-ahead.y, ahead.x) * fishPlace.x + ahead * fishPlace.z, fishWays.w);
        float a = t * fishOwn.z + fishOwn.w;
        vec3 stray = fishOwn.y * vec3(sin(a), 0.4 * sin(1.31 * a + 2.0), sin(0.77 * a + 4.0));
        vec2 xz = lead + place + stray.xz;
        float ground = textureLod(islandHeightMap, (xz - islandHeightParams.xy) * islandHeightParams.z, 0.0).r;
        float y = ground + fishWays.y + fishPlace.y + stray.y;
        y = fishSoftMin(y, islandWater.x - fishWays.z, 0.3);
        y = -fishSoftMin(-y, -(ground + fishHabit.y), 0.2);
        vec3 p = vec3(xz.x, y, xz.y);
        // aside from the eye: pushed out from it, by its whole distance close by and by nothing
        // a few meters off, never past a fish farther out
        vec3 away = p - islandEye;
        float d = length(away);
        return p + away * (fishKeep * exp(-(d * d) / (fishKeep * fishKeep)) / max(d, 1e-3));
    }

    mat4 getModelMatrix() {
        // a fish whose whole group is out of reach, or in the shadow pass, out of reach of its
        // shadow, is not worked out at all
        #ifdef SHADOW_PASS
            float reach = fishSwim.w;
        #else
            float reach = fishSwim.z;
        #endif
        if (distance(fishHaunt.xz, islandEye.xz) > reach + fishHaunt.y + 8.0) {
            return mat4(0.0);
        }
        float t = islandWater.y;
        vec2 ahead;
        vec2 ahead1;
        vec2 ahead2;
        vec3 p = fishPoint(t, ahead);
        vec3 p1 = fishPoint(t - 0.2, ahead1);
        vec3 p2 = fishPoint(t - 0.4, ahead2);
        vec3 v = (p - p1) * 5.0;
        vec3 v1 = (p1 - p2) * 5.0;
        float size = fishOwn.x;
        // into the current, each fish a little differently, when it barely moves
        float jitter = (fract(fishOwn.w * 0.159) - 0.5) * 1.2;
        vec2 current = mat2(cos(jitter), sin(jitter), -sin(jitter), cos(jitter)) * fishCurrent * fishHabit.x;
        vec2 bias = current + ahead * fishAlign;
        vec3 heading = v + vec3(bias.x, 0.0, bias.y);
        float level = length(heading.xz);
        heading.y = clamp(heading.y, -0.6 * level, 0.6 * level);
        vec3 back = -normalize(heading + vec3(1e-5, 0.0, 0.0));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), back));
        vec3 up = cross(back, right);
        // how fast its heading swings, to its right positive
        vec2 was = normalize(v1.xz + current + ahead1 * fishAlign + 1e-5);
        vec2 now = normalize(heading.xz + 1e-5);
        fishTurn = clamp((was.x * now.y - was.y * now.x) * 5.0, -3.0, 3.0);
        // banked into its turn, so its flank catches the light and flashes
        float bank = clamp(fishTurn * 0.3, -0.5, 0.5);
        vec3 side = right;
        right = side * cos(bank) - up * sin(bank);
        up = up * cos(bank) + side * sin(bank);
        // the tail beats as often whatever the speed, but sweeps wider the faster the fish swims
        fishSweep = fishSwim.y * clamp(0.3 + 0.5 * length(v) / size, 0.3, 1.5);
        fishBeat = t * fishSwim.x * 6.2832 * (0.85 + 0.3 * fract(fishOwn.w * 0.37)) + fishOwn.w;
        float d = distance(p, islandEye);
        float s = size * max(1.0 - smoothstep(fishSwim.z * 0.7, fishSwim.z, d), 1e-3);
        #ifdef SHADOW_PASS
            s *= max(1.0 - smoothstep(fishSwim.w * 0.7, fishSwim.w, d), 1e-3);
        #endif
        return mat4(vec4(right * s, 0.0), vec4(up * s, 0.0), vec4(back * s, 0.0), vec4(p, 1.0));
    }
`;

/**
 * A fish's body, bent: the wave that runs back along it as its tail beats, small at the head and
 * widest at the tail, and its bend into a turn, head and tail toward the side it turns to.
 */
const fishBodyGLSL = /* glsl */ `
    vec4 getPosition() {
        dModelMatrix = getModelMatrix();
        vec3 local = vertex_position.xyz;
        float back = local.z;
        local.x += fishSweep * (0.03 + 1.5 * pow(max(back + 0.15, 0.0), 2.0)) * sin(fishBeat - 7.0 * back) + fishTurn * 0.12 * back * back;
        vec4 posW = dModelMatrix * vec4(local, 1.0);
        dPositionW = posW.xyz;
        return matrix_viewProjection * posW;
    }

    vec3 getWorldPosition() {
        return dPositionW;
    }
`;

/**
 * A fish's colors: darker on its back than its belly, as fish are, so they melt into the depths
 * seen from above and into the bright surface seen from below; its markings, by the kind of its
 * pattern (1, bars across it; 2, a stripe along it; 3, a mask through its eyes, a pale band
 * behind, and a dark band at the root of its tail); dark spots, for some; its fins; and its eye.
 * Silver fish are silver on their flanks and bellies: mirrors, as fish scales are.
 */
const fishColorGLSL = /* glsl */ `
    uniform vec3 fishBack;
    uniform vec3 fishBelly;
    uniform vec3 fishFins;
    uniform vec3 fishMark;
    uniform vec4 fishPattern;   // x: its kind; y, z, w: as the kind needs (see getAlbedo)
    uniform vec4 fishEye;       // x: how far back its eye is, a share of its length; y: how high; z: how big
    uniform vec4 fishShine;     // x: how silver its flanks; y: how glossy its body; z: its fins; w: how spotted it is
    uniform vec4 fishSheen;     // x: how iridescent its flanks; y: its fins; z: how thick the film, nm; w: how far that varies over it
    varying vec3 vFishLocal;
`;

/** The albedo of the fish's colors (see fishColorGLSL), from where on the fish a point is. */
const fishAlbedoGLSL = /* glsl */ `
    void getAlbedo() {
        vec3 local = vFishLocal;
        float along = local.z + 0.5;
        float up = vVertexColor.g;
        float fin = vVertexColor.r;
        float body = 1.0 - fin;
        vec3 c = mix(fishBelly, fishBack, smoothstep(0.35, 0.8, up));
        float kind = fishPattern.x;
        float mark = 0.0;
        if (kind == 1.0) {
            // bars across it, one every y of its length from w on, z of each one dark, fading
            // out low on its flanks
            float x = (along - fishPattern.w) / fishPattern.y;
            float edge = fwidth(x);
            mark = smoothstep(fishPattern.z + edge, fishPattern.z - edge, fract(x)) * step(0.0, x) * step(along, 0.8) * smoothstep(0.1, 0.35, up);
        } else if (kind == 2.0) {
            // a stripe along it, y of the way up its side and z wide, from w of its length back
            mark = smoothstep(fishPattern.z, fishPattern.z * 0.6, abs(up - fishPattern.y)) * smoothstep(fishPattern.w, fishPattern.w + 0.05, along) * step(along, 0.85);
        } else if (kind == 3.0) {
            // a mask through its eyes, a pale band behind it, a dark band at the root of its tail
            float mask = smoothstep(0.035, 0.02, abs(along - fishEye.x - 0.01)) * step(0.25, up);
            float band = smoothstep(0.03, 0.015, abs(along - fishEye.x - 0.075)) * step(0.45, up);
            float root = smoothstep(0.03, 0.015, abs(along - 0.79));
            c = mix(c, vec3(0.95, 0.94, 0.88), band * body);
            mark = max(mask, root);
        }
        c = mix(c, fishMark, mark * (1.0 - fin * 0.5));
        if (fishShine.w > 0.0) {
            // small dark spots, scattered over its back and upper flanks
            vec2 cell = local.zy * 38.0;
            float pick = fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453);
            float spot = smoothstep(0.32, 0.22, length(fract(cell) - 0.5)) * step(0.75, pick) * smoothstep(0.5, 0.75, up) * step(along, 0.75);
            c = mix(c, fishBack * 0.25, spot * fishShine.w * body);
        }
        c = mix(c, fishFins, fin);
        // its eye: dark, in a pale ring
        float r = length(vec2(along - fishEye.x, local.y - fishEye.y));
        c = mix(c, vec3(0.7, 0.66, 0.5), smoothstep(fishEye.z * 1.25, fishEye.z, r) * body);
        c = mix(c, vec3(0.015), smoothstep(fishEye.z * 0.75, fishEye.z * 0.55, r) * body);
        dAlbedo = c;
    }
`;

/**
 * Chunks for the fish: the medium, their pose and their bend, their colors, the silver of their
 * flanks, and their iridescence: the thin film of the platelets in their skin, over their flanks
 * more than their backs, thicker and thinner in bands along them, so that their colors run and
 * shift as they bend and turn.
 *
 * @returns {Record<string, string>} The chunks.
 */
export const fishChunks = () => ({
    ...litChunks(fishColorGLSL, {
        vertexDeclarations: /* glsl */ `
            varying vec3 vFishLocal;
        `,
        vertexEnd: /* glsl */ `
            vFishLocal = vertex_position.xyz;
        `
    }),
    transformInstancingVS: fishPoseGLSL,
    transformVS: fishBodyGLSL,
    diffusePS: fishAlbedoGLSL,
    metalnessPS: /* glsl */ `
        void getMetalness() {
            dMetalness = fishShine.x * (1.0 - vVertexColor.r) * (1.0 - smoothstep(0.5, 0.8, vVertexColor.g));
        }
    `,
    glossPS: /* glsl */ `
        void getGlossiness() {
            dGlossiness = mix(fishShine.y, fishShine.z, vVertexColor.r) + 0.0000001;
        }
    `,
    iridescencePS: /* glsl */ `
        void getIridescence() {
            // over its flanks, and for a silver fish only where they are silver: the film's colors
            // turn over where the silver gives way, so there it fades out first
            float up = vVertexColor.g;
            float fin = vVertexColor.r;
            float flank = smoothstep(0.05, 0.3, up) * (1.0 - smoothstep(0.6, 0.9, up));
            float silver = fishShine.x * (1.0 - fin) * (1.0 - smoothstep(0.5, 0.8, up));
            flank *= fishShine.x > 0.0 ? smoothstep(0.08, 0.2, silver) : 1.0;
            dIridescence = mix(fishSheen.x * flank, fishSheen.y, fin);
        }
    `,
    iridescenceThicknessPS: /* glsl */ `
        void getIridescenceThickness() {
            // in bands along it, a little thicker and thinner; and on a silver fish's fins, which
            // are not silver, thinner, for the same colors over them
            vec3 local = vFishLocal;
            float bands = 0.6 * sin(local.z * 11.0 + local.y * 7.0) + 0.4 * sin(local.z * 23.0 - local.y * 13.0);
            dIridescenceThickness = fishSheen.z + fishSheen.w * bands - 80.0 * vVertexColor.r * step(0.001, fishShine.x);
        }
    `
});


// ---------------------------------------------------------------------------------------------
// The birds
// ---------------------------------------------------------------------------------------------

/**
 * Where a bird flies, and how it lies, worked out from its few numbers and the time. A bird keeps
 * to its haunt, whose middle roams a loop of its own: a bird that soars circles about it, others
 * fly the loop itself, a flock's birds each in its place about its lead and a little behind. It
 * rises and falls slowly, keeps clear of the ground, the jungle's crowns and the sea, and veers
 * aside from the eye. It faces the way it flies, nose a little up, and banks so that its wings
 * lift it the way it is turning, as a bird's do. It flaps in bouts, more as it climbs and less as
 * it glides down, beat after beat at its own pace, its body rising a little at each downstroke.
 */
const birdPoseGLSL = /* glsl */ `
    attribute vec4 birdHaunt;   // xy: the middle of its haunt, x and z; z: how high it flies, above the sea; w: its own clock
    attribute vec4 birdWays;    // x: how fast it flies, m/s; y: how wide the circles it soars in are, negative to circle clockwise, 0 for none; z: how far its haunt's middle roams; w: how far it rises and falls
    attribute vec4 birdPlace;   // xyz: its place in its flock, across, up and along its way; w: how far behind the flock's lead it follows, in seconds
    attribute vec4 birdOwn;     // x: its span; y: its own phase; z: 1 for a female frigatebird; w: how fast its haunt's middle roams, m/s
    attribute vec4 birdPart;    // the vertex's part (see buildBird)
    uniform vec4 birdFlap;      // x: its wingbeats a second; y: how far its arms beat, radians either way; z: about what angle; w: the share of a beat that is the downstroke
    uniform vec4 birdStroke;    // x: how far behind its arms its hands beat, in beats; y: how far its hands beat, radians either way; z: how far its hands sweep back on the upstroke; w: the share of the time it flaps
    uniform vec4 birdGlide;     // gliding: x: its arms' angle up, radians; y: its hands', from its arms; z: its arms' sweep back; w: its hands'
    uniform vec4 birdFrame;     // x: how far out its shoulders are, a share of its span; y: its wrists; z: how high its shoulders are; w: how much its tail spreads in a turn, a second per radian
    uniform vec4 birdTail;      // x: how far its tail is spread flying straight, a share of its spread at rest; y: the most; z: how far its streamers wave; w: how far they sag
    uniform vec4 birdReach;     // x: how far off it is drawn; y: how far off it casts a shadow; z: how far it keeps above the ground, the crowns and the sea
    uniform sampler2D islandCanopyMap;
    uniform vec4 islandCanopyParams;

    // how near the eye a bird comes before it veers aside
    const float birdKeep = 6.0;

    // what its wings and tail need of its pose (see getPosition)
    float birdBeat;
    float birdFlapping;
    float birdTurn;

    vec2 birdLead(float t) {
        float u = t * birdOwn.w / max(birdWays.z, 1.0) + birdHaunt.w;
        vec2 loop = vec2(sin(u) + 0.35 * sin(2.3 * u + 1.7), cos(0.83 * u) + 0.35 * cos(1.9 * u + 0.4));
        return birdHaunt.xy + loop * (birdWays.z * 0.74);
    }

    float birdSoftMax(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
        return mix(b, a, h) + k * h * (1.0 - h);
    }

    vec3 birdPoint(float t) {
        float behind = t - birdPlace.w;
        vec2 lead = birdLead(behind);
        vec2 ahead = normalize(lead - birdLead(behind - 0.5) + vec2(1e-5, 0.0));
        vec2 xz = lead + vec2(-ahead.y, ahead.x) * birdPlace.x + ahead * birdPlace.z;
        float r = birdWays.y;
        if (r != 0.0) {
            float a = behind * birdWays.x / r + birdHaunt.w * 2.7;
            xz += vec2(cos(a), sin(a)) * r;
        }
        float y = birdHaunt.z + birdPlace.y + birdWays.w * sin(0.19 * behind + birdHaunt.w * 1.3);
        float ground = max(textureLod(islandHeightMap, (xz - islandHeightParams.xy) * islandHeightParams.z, 0.0).r, islandWater.x);
        float crowns = textureLod(islandCanopyMap, (xz - islandCanopyParams.xy) * islandCanopyParams.z, 0.0).g * 31.875;
        y = birdSoftMax(y, ground + crowns + birdReach.z, 3.0);
        vec3 p = vec3(xz.x, y, xz.y);
        // aside from the eye: pushed out from it, by its whole distance close by and by nothing
        // a few meters off
        vec3 away = p - islandEye;
        float d = length(away);
        return p + away * (birdKeep * exp(-(d * d) / (birdKeep * birdKeep)) / max(d, 1e-3));
    }

    // where in its beat a wing is: 1 at the top, -1 at the bottom; the downstroke takes birdFlap.w
    // of the beat and the upstroke the rest
    float birdStrokeAt(float beat) {
        float b = fract(beat);
        float s = b < birdFlap.w ? b / birdFlap.w : 1.0 + (b - birdFlap.w) / (1.0 - birdFlap.w);
        return cos(3.14159265 * s);
    }

    // 0 through the downstroke; on the upstroke, rising to 1 halfway and falling back
    float birdUpstroke(float beat) {
        float b = fract(beat);
        return b < birdFlap.w ? 0.0 : sin(3.14159265 * (b - birdFlap.w) / (1.0 - birdFlap.w));
    }

    mat4 getModelMatrix() {
        // a bird whose whole haunt is out of reach, or in the shadow pass, out of reach of its
        // shadow, is not worked out at all
        #ifdef SHADOW_PASS
            float reach = birdReach.y;
        #else
            float reach = birdReach.x;
        #endif
        float roams = birdWays.z + abs(birdWays.y) + length(birdPlace.xz) + 10.0;
        if (distance(birdHaunt.xy, islandEye.xz) > reach + roams) {
            return mat4(0.0);
        }
        float t = islandWater.y;
        const float h = 0.12;
        vec3 p = birdPoint(t);
        vec3 p1 = birdPoint(t - h);
        vec3 p2 = birdPoint(t - 2.0 * h);
        vec3 v = (p - p1) / h;
        vec3 v1 = (p1 - p2) / h;
        float level = length(v.xz) + 1e-4;
        vec3 forward = normalize(vec3(v.x + 1e-4, clamp(v.y, -0.5 * level, 0.5 * level), v.z));
        // banked so that its wings lift it the way it turns and hold it up: along what it speeds
        // up by, less gravity, across its way; no steeper than 55 degrees
        vec3 lift = (v - v1) / h + vec3(0.0, 9.8, 0.0);
        lift -= forward * dot(lift, forward);
        vec3 side = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
        vec3 above = cross(side, forward);
        float bank = clamp(atan(dot(lift, side), max(dot(lift, above), 1e-3)), -0.96, 0.96);
        vec3 up = above * cos(bank) + side * sin(bank);
        // how fast its heading swings, to its right positive
        vec2 was = normalize(v1.xz + 1e-5);
        vec2 now = normalize(v.xz + 1e-5);
        birdTurn = (was.x * now.y - was.y * now.x) / h;
        // it flaps in bouts, more as it climbs
        float own = birdOwn.y;
        float urge = 0.6 * sin(t * 0.29 + own * 5.0) + 0.4 * sin(t * 0.71 + own * 11.0) + 0.15 * v.y;
        float threshold = cos(3.14159265 * birdStroke.w);
        birdFlapping = birdStroke.w > 0.99 ? 1.0 : smoothstep(threshold - 0.2, threshold + 0.2, urge);
        birdBeat = t * birdFlap.x * (0.92 + 0.16 * fract(own * 0.37)) + own;
        // nose a little up, as its wings meet the air
        const float pitch = 0.06;
        vec3 back = -(forward * cos(pitch) + up * sin(pitch));
        up = up * cos(pitch) - forward * sin(pitch);
        vec3 right = cross(up, back);
        // its body rising as its wings beat down and sinking as they rise
        float s = birdOwn.x;
        p -= up * (s * 0.012 * birdFlapping * birdStrokeAt(birdBeat - 0.1));
        return mat4(vec4(right * s, 0.0), vec4(up * s, 0.0), vec4(back * s, 0.0), vec4(p, 1.0));
    }
`;

/**
 * A bird's wings, beating or held out to glide, and its tail and streamers. Each wing turns at the
 * shoulder, up and down and swept back, and its hand turns again at the wrist, beating a little
 * behind the arm and further, so the stroke runs out along the wing; on the upstroke the hand
 * sweeps back, folding the wing. Gliding, the wings hold the bird's own shape, a frigatebird's
 * crooked back at the wrist. The tail spreads as the bird turns, and streamers trail and wave.
 */
const birdBodyGLSL = /* glsl */ `
    // the wing's turns at the shoulder and the wrist, for its normals (see birdNormalGLSL): x, the
    // arm's up; y, its sweep back; z, the hand's up from the arm; w, its sweep back
    vec4 birdBend;
    float birdHandShare;
    float birdSide;

    vec3 birdTurnArm(vec3 r) {
        float c = cos(birdBend.x);
        float s = sin(birdBend.x);
        r = vec3(r.x * c - r.y * s, r.x * s + r.y * c, r.z);
        c = cos(birdBend.y);
        s = sin(birdBend.y);
        return vec3(r.x * c - r.z * s, r.y, r.x * s + r.z * c);
    }

    vec3 birdTurnHand(vec3 r) {
        float c = cos(birdBend.z);
        float s = sin(birdBend.z);
        r = vec3(r.x * c - r.y * s, r.x * s + r.y * c, r.z);
        c = cos(birdBend.w);
        s = sin(birdBend.w);
        return vec3(r.x * c - r.z * s, r.y, r.x * s + r.z * c);
    }

    vec4 getPosition() {
        dModelMatrix = getModelMatrix();
        vec3 local = vertex_position.xyz;
        float part = birdPart.x;
        float along = birdPart.y;
        birdSide = local.x < 0.0 ? -1.0 : 1.0;
        birdHandShare = 0.0;
        birdBend = vec4(0.0);
        if (part == 1.0) {
            float stroke = birdStrokeAt(birdBeat);
            float upstroke = birdUpstroke(birdBeat);
            float armUp = birdFlap.z + birdFlap.y * stroke;
            float handUp = birdFlap.z + birdStroke.y * birdStrokeAt(birdBeat - birdStroke.x) - armUp;
            float trim = 0.025 * sin(islandWater.y * 1.3 + birdOwn.y * 9.0);
            birdBend = mix(birdGlide + vec4(trim, 0.0, -trim, 0.0),
                           vec4(armUp, birdGlide.z * 0.5 + 0.3 * birdStroke.z * upstroke, handUp, birdGlide.w * 0.5 + birdStroke.z * upstroke),
                           birdFlapping);
            vec3 q = vec3(abs(local.x), local.y, local.z);
            vec3 shoulder = vec3(birdFrame.x, birdFrame.z, 0.0);
            vec3 wrist = vec3(birdFrame.y, birdFrame.z, 0.0);
            birdHandShare = smoothstep(birdFrame.y - 0.03, birdFrame.y + 0.03, q.x);
            q = mix(q, wrist + birdTurnHand(q - wrist), birdHandShare);
            q = shoulder + birdTurnArm(q - shoulder);
            local = vec3(birdSide * q.x, q.y, q.z);
        } else if (part == 2.0) {
            float spread = clamp(birdTail.x + birdFrame.w * abs(birdTurn), birdTail.x, birdTail.y);
            local.x *= mix(1.0, spread, along);
        } else if (part == 3.0) {
            float s2 = along * along;
            local.x += birdTail.z * s2 * sin(islandWater.y * 5.0 - along * 5.0 + birdOwn.y * 6.28);
            local.y += birdTail.z * 0.6 * s2 * sin(birdBeat * 6.2832 - along * 4.0) * birdFlapping - birdTail.w * s2;
        }
        vec4 posW = dModelMatrix * vec4(local, 1.0);
        dPositionW = posW.xyz;
        return matrix_viewProjection * posW;
    }

    vec3 getWorldPosition() {
        return dPositionW;
    }
`;

/** A bird's normals, turned with its wings. */
const birdNormalGLSL = /* glsl */ `
    mat3 dNormalMatrix;

    vec3 getNormal() {
        dNormalMatrix = getNormalMatrix(dModelMatrix);
        vec3 n = getLocalNormal(vertex_normal);
        if (birdPart.x == 1.0) {
            n.x *= birdSide;
            n = normalize(mix(n, birdTurnHand(n), birdHandShare));
            n = birdTurnArm(n);
            n.x *= birdSide;
        }
        return normalize(dNormalMatrix * n);
    }
`;

/**
 * Chunks for the birds: their flight and pose, their wings' beat, their colors (their vertices',
 * and a frigatebird's red throat or white breast), and the light on them: the sun's and the sky's,
 * the light the ground or the sea below sends up onto their undersides, the beach's white, the
 * shallows' turquoise or the deep's navy, and the sunlight through their wings and tails, from
 * behind, as feathers let it through, white through a tern's and copper through a frigatebird's.
 *
 * @returns {Record<string, string>} The chunks.
 */
export const birdChunks = () => ({
    ...litChunks(/* glsl */ `
        uniform vec3 islandSunColor;
        uniform vec3 birdThroat;
        uniform vec3 birdBreast;
        uniform vec4 birdLook;      // xyz: how much of the sun's light passes through its wings and tail, by color; w: how glossy it is
        uniform float birdShade;    // how bright its wings' own color is: where they are darker, less light passes
        varying vec4 vBird;
    `, {
        bends: false,
        vertexDeclarations: /* glsl */ `
            varying vec4 vBird;
        `,
        vertexEnd: /* glsl */ `
            vBird = vec4(birdPart.xzw, birdOwn.z);
        `
    }),
    transformInstancingVS: birdPoseGLSL,
    transformVS: birdBodyGLSL,
    normalVS: birdNormalGLSL,
    diffusePS: /* glsl */ `
        void getAlbedo() {
            vec3 c = vVertexColor.rgb;
            float female = vBird.w;
            c = mix(c, birdThroat, (1.0 - female) * smoothstep(0.35, 0.65, vBird.y));
            c = mix(c, birdBreast, female * smoothstep(0.35, 0.65, vBird.z));
            dAlbedo = c;
        }
    `,
    glossPS: /* glsl */ `
        void getGlossiness() {
            dGlossiness = birdLook.w + 0.0000001;
        }
    `,
    emissivePS: /* glsl */ `
        void getEmission() {
            #ifdef FORWARD_PASS
                float depth = islandWater.x - texture(islandHeightMap, (vPositionW.xz - islandHeightParams.xy) * islandHeightParams.z).r;
                float cover = texture(islandCanopyMap, (vPositionW.xz - islandCanopyParams.xy) * islandCanopyParams.z).r;
                vec3 sea = mix(vec3(0.14, 0.3, 0.33), vec3(0.03, 0.07, 0.11), smoothstep(0.8, 12.0, depth));
                vec3 land = mix(vec3(1.0), vec3(0.15, 0.22, 0.08), cover);
                vec3 below = islandBounce * mix(land, sea, smoothstep(-0.3, 0.3, depth)) * (0.5 - 0.5 * dNormalW.y);
                float shade = clamp(dot(dAlbedo, vec3(1.0 / 3.0)) / birdShade, 0.0, 1.0);
                vec3 through = islandSunColor * birdLook.xyz * (shade * step(0.5, vBird.x) * max(dot(dNormalW, -islandSunDirection), 0.0));
                dEmission = dAlbedo * below + through;
                #ifdef STD_AO
                    dEmission *= dAo;
                #endif
            #else
                dEmission = vec3(0.0);
            #endif
        }
    `
});


// ---------------------------------------------------------------------------------------------
// The crabs
// ---------------------------------------------------------------------------------------------

/**
 * Where a crab is and how it stands, worked out from its few numbers and the time. A crab lives
 * by rounds of its own length. In each it stands a while, then turns on the spot and goes to a
 * place about its home, picked for the round, walking head first, speeding up at the start and
 * slowing at the end. Some rounds, once it has stopped, it pulls back into its shell a while; and
 * when the eye comes near, it takes fright, stops where it is and pulls back into its shell until
 * a while after the eye has gone off (the script keeps when, see NoonCrabs). It stands on the
 * sand, tilted to its slope, its legs stepping in two groups in turn, a whole number of strides to
 * each turn and each trip, so it stops with its legs at rest (see crabBodyGLSL).
 */
const crabPoseGLSL = /* glsl */ `
    attribute vec4 crabHome;    // xy: the middle of where it wanders, x and z; z: which way it faces at home, radians; w: its own clock
    attribute vec4 crabWays;    // x: how far from home it goes; y: how long a round takes, s; z: how fast it goes, m/s; w: the share of its rounds it ends in its shell
    attribute vec4 crabPlace;   // x: when it took fright, on the sea's clock, or -1 if it has not; y: when it is walking again; z, w: the least and the most share of a round it stands before it goes
    attribute vec4 crabOwn;     // x: its size, m; y: its seed; z: how much of its other look it takes; w: how fast it turns, radians a second
    attribute vec4 crabPart;    // the vertex's part (see crabGeo)
    attribute vec4 crabAlt;     // the vertex's color in the other look
    uniform vec4 crabLimbs[8];  // each leg's hip, xyz, and which way it heads out from it at rest, radians from +x toward +z
    uniform vec4 crabLinks[8];  // each leg's thigh's length, the length from its knee to its tip, and their angles up from level, at rest
    uniform vec4 crabGait;      // x: how far it goes in a stride, in sizes; y: how high a foot lifts, in sizes; z: the share of a stride a foot is down; w: the share of a trip it speeds up over, and slows down over
    uniform vec4 crabBody;      // x: how high its middle stands, in sizes; y: how much higher it stands walking, in sizes; z: how far its shell rocks with each step, radians
    uniform vec4 crabReach;     // x: how far off it is drawn; y: how far off it casts a shadow

    // what its legs, eyes and shell need of its pose (see crabBodyGLSL)
    float crabPhase;        // how many strides it has taken on this turn or trip, and a quarter
    vec2 crabStride;        // how far it goes in a stride, in its own frame, in sizes
    float crabSpin;         // how far it turns in a stride, radians
    float crabLift;         // how high a foot lifts, in sizes
    float crabStand;        // how high its middle stands, in sizes
    float crabInside;       // how far it is in its shell
    float crabRock;         // how far its shell is rocked

    // four numbers from 0 to 1 for its round k, a set for each salt: an integer hash (pcg4d), so
    // the script, which works out where the crabs near the eye are, gets the same to the bit
    vec4 crabHash(float k, uint salt) {
        uvec4 v = uvec4(uint(k + 16.0), floatBitsToUint(crabOwn.y), salt, 7u) * 1664525u + 1013904223u;
        v.x += v.y * v.w;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        v.w += v.y * v.z;
        v ^= v >> 16u;
        v.x += v.y * v.w;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        v.w += v.y * v.z;
        return vec4(v >> 8u) / 16777216.0;
    }

    // where it goes in a round, x and z; and z, 1 if it ends the round in its shell
    vec3 crabGoal(float k) {
        vec4 h = crabHash(k, 0u);
        float hide = step(h.x, crabWays.w);
        float a = h.z * 6.2831853;
        vec2 away = vec2(cos(a), sin(a)) * (crabWays.x * sqrt(h.y));
        return vec3(crabHome.xy + away, hide);
    }

    // which way it faces on a trip, head first along it, as a turn about y
    float crabFacing(vec2 from, vec2 to) {
        vec2 d = to - from;
        if (dot(d, d) < 1e-6) {
            return crabHome.z;
        }
        return atan(-d.x, -d.y);
    }

    // how far along a move it is, 0 to 1, at a share u of the move's time, speeding up over a share
    // a of it and slowing down over the same at the end; and how fast it goes, a share of its most
    float crabAlong(float u, float a, out float pace) {
        u = clamp(u, 0.0, 1.0);
        float top = 1.0 / (1.0 - a);
        pace = min(min(u, 1.0 - u) / a, 1.0);
        if (u < a) return 0.5 * top * u * u / a;
        if (u > 1.0 - a) return 1.0 - 0.5 * top * (1.0 - u) * (1.0 - u) / a;
        return top * (u - 0.5 * a);
    }

    // the sand's height at a point, as the terrain's mesh has it (see heightAt), and its slope
    float crabGround(vec2 xz, out vec3 normal) {
        float n = float(textureSize(islandHeightMap, 0).x);
        float spacing = 1.0 / (islandHeightParams.z * n);
        vec2 g = (xz - islandHeightParams.xy) / spacing - 0.5;
        vec2 i = floor(g);
        vec2 f = g - i;
        ivec2 c = ivec2(i);
        float h00 = texelFetch(islandHeightMap, c, 0).r;
        float h10 = texelFetch(islandHeightMap, c + ivec2(1, 0), 0).r;
        float h01 = texelFetch(islandHeightMap, c + ivec2(0, 1), 0).r;
        float h11 = texelFetch(islandHeightMap, c + ivec2(1, 1), 0).r;
        vec2 slope = f.x > f.y ? vec2(h10 - h00, h11 - h10) : vec2(h11 - h01, h01 - h00);
        normal = normalize(vec3(-slope.x, spacing, -slope.y));
        return h00 + slope.x * f.x + slope.y * f.y;
    }

    mat4 getModelMatrix() {
        // a crab whose every place is out of reach, or in the shadow pass, out of reach of its
        // shadow, is not worked out at all
        #ifdef SHADOW_PASS
            float reach = crabReach.y;
        #else
            float reach = crabReach.x;
        #endif
        if (distance(crabHome.xy, islandEye.xz) > reach + crabWays.x) {
            return mat4(0.0);
        }
        float s = crabOwn.x;
        // its clock, which stands still from when it takes fright, and draws back into its shell,
        // until it is walking again, a while after the eye has gone off (see NoonCrabs)
        float now = islandWater.y;
        float t = now + crabHome.w;
        float fright = 0.0;
        if (crabPlace.x >= 0.0) {
            t -= clamp(now - crabPlace.x, 0.0, crabPlace.y - crabPlace.x);
            fright = smoothstep(0.0, 0.25, now - crabPlace.x) * (1.0 - smoothstep(-0.9, -0.1, now - crabPlace.y));
        }
        float period = crabWays.y;
        float k = floor(t / period);
        float tau = t - k * period;
        vec3 before = crabGoal(k - 2.0);
        vec3 from = crabGoal(k - 1.0);
        vec3 to = crabGoal(k);
        vec4 h = crabHash(k, 1u);

        // Which way it faces: as it went last round, then as it goes this one
        float facing1 = crabFacing(from.xy, to.xy);
        float facing0 = crabFacing(before.xy, from.xy);
        float turn = mod(facing1 - facing0 + 3.14159265, 6.2831853) - 3.14159265;

        // When: it stands, turns, then goes, in time to stand a little at the end
        float span = distance(from.xy, to.xy);
        float turning = abs(turn) < 0.02 ? 0.0 : max(abs(turn) / crabOwn.w, 0.12);
        float trip = max(span / crabWays.z, 0.15);
        float start = period * mix(crabPlace.z, crabPlace.w, h.x);
        start = clamp(start, turning + 0.3, max(period - trip - 0.6, turning + 0.3));
        trip = min(trip, period - start - 0.4);

        // Its legs: a whole number of strides to the turn, and to the trip
        float strides;
        float pace;
        float along = 0.0;
        float facing = facing0;
        if (tau < start) {
            float u = clamp((tau - start + turning) / max(turning, 1e-3), 0.0, 1.0);
            float turned = smoothstep(0.0, 1.0, u);
            facing += turn * turned;
            pace = 4.0 * u * (1.0 - u);
            strides = max(floor(abs(turn) * 1.3 / crabGait.x + 0.5), 1.0);
            crabPhase = 0.25 + strides * turned;
            crabStride = vec2(0.0);
            crabSpin = turn / strides;
        } else {
            facing = facing1;
            along = crabAlong((tau - start) / trip, crabGait.w, pace);
            strides = max(floor(span / (s * crabGait.x) + 0.5), 1.0);
            crabPhase = 0.25 + strides * along;
            // the trip in its own frame
            vec2 d = (to.xy - from.xy) / s;
            float c = cos(facing);
            float n = sin(facing);
            crabStride = vec2(d.x * c - d.y * n, d.x * n + d.y * c) / strides;
            crabSpin = 0.0;
        }
        // feet lifted once it has started, and set down before it stops
        float stepping = crabPhase - 0.25;
        float going = smoothstep(0.0, 0.12, stepping) * smoothstep(0.0, 0.12, strides - stepping);
        crabLift = crabGait.y * going;
        crabStand = crabBody.x + crabBody.y * pace;
        crabRock = crabBody.z * going * sin(6.2831853 * crabPhase);

        // In its shell, a while after it stops, if it ends the round there, and out again in time
        crabInside = 0.0;
        if (to.z > 0.5) {
            float e = tau - (start + trip + 0.8);
            float left = period - (start + trip + 0.8);
            if (left > 3.0) {
                crabInside = smoothstep(0.0, 0.5, e) * (1.0 - smoothstep(left - 2.0, left - 0.2, e));
            }
        }
        crabInside = max(crabInside, fright);

        // Where it stands, tilted to the sand
        vec2 xz = mix(from.xy, to.xy, along);
        vec3 up;
        float ground = crabGround(xz, up);
        vec3 back = vec3(sin(facing), 0.0, cos(facing));
        back = normalize(back - up * dot(back, up));
        vec3 right = cross(up, back);
        vec3 p = vec3(xz.x, ground, xz.y) + up * ((crabStand - 0.04 * crabInside) * s);
        return mat4(vec4(right * s, 0.0), vec4(up * s, 0.0), vec4(back * s, 0.0), vec4(p, 1.0));
    }
`;

/**
 * A crab's legs, shell and feelers, posed. Each leg's foot, while down, keeps its place on the sand
 * as the crab goes on or turns, and while lifted swings ahead and up to its next place, a group
 * of legs half a stride behind the other; the leg reaches it with its thigh and the rest of it
 * turned at the knee, kept up, and the whole leg turned about its hip to face it. Its shell rocks
 * from side to side as it steps, its feelers wave, and it draws itself back into its shell.
 */
const crabBodyGLSL = /* glsl */ `
    // a leg's turns, for its normals: x, its heading's turn from rest; y, its thigh's turn up from
    // rest, or the rest of it's
    vec2 crabBend;
    vec2 crabOut0;
    vec2 crabOut;

    // a point in a plane, turned
    vec2 crabTurn(vec2 p, float a) {
        float c = cos(a);
        float n = sin(a);
        return vec2(p.x * c - p.y * n, p.x * n + p.y * c);
    }

    vec4 getPosition() {
        dModelMatrix = getModelMatrix();
        vec3 local = vertex_position.xyz;
        float part = crabPart.x;
        crabBend = vec2(0.0);
        if (part == 2.0 || part == 3.0) {
            int i = int(crabPart.y + 0.5);
            vec4 limb = crabLimbs[i];
            vec4 link = crabLinks[i];
            vec3 hip = limb.xyz;
            crabOut0 = vec2(cos(limb.w), sin(limb.w));
            vec2 knee0 = link.x * vec2(cos(link.z), sin(link.z));
            vec2 tip0 = knee0 + link.y * vec2(cos(link.w), sin(link.w));
            vec3 foot = hip + vec3(crabOut0.x * tip0.x, tip0.y, crabOut0.y * tip0.x);
            // the ground passing under it in a stride, in the crab's frame, as it goes and turns
            vec2 ground = -crabStride - crabSpin * vec2(foot.z, -foot.x);
            float side = i < 4 ? 0.0 : 1.0;
            float phase = fract(crabPhase + (mod(float(i) + side, 2.0) > 0.5 ? 0.0 : 0.5));
            float duty = crabGait.z;
            float lift = 0.0;
            if (phase < duty) {
                foot.xz += ground * (phase - 0.5 * duty);
            } else {
                float w = (phase - duty) / (1.0 - duty);
                foot.xz += ground * (0.5 * duty * cos(3.14159265 * w));
                lift = crabLift * sin(3.14159265 * w);
            }
            foot.y = -crabStand + lift;
            // the leg, reaching for it, its knee up
            vec2 toward = foot.xz - hip.xz;
            float r = length(toward);
            float yaw = atan(toward.y, toward.x);
            float dy = foot.y - hip.y;
            float a = link.x;
            float b = link.y;
            float d = clamp(length(vec2(r, dy)), abs(a - b) + 1e-3, a + b - 1e-3);
            float up = atan(dy, r) + acos(clamp((a * a + d * d - b * b) / (2.0 * a * d), -1.0, 1.0));
            vec2 knee = a * vec2(cos(up), sin(up));
            float down = atan(dy - knee.y, r - knee.x);
            vec3 q = local - hip;
            vec2 plane = vec2(dot(q.xz, crabOut0), q.y);
            float aside = dot(q.xz, vec2(-crabOut0.y, crabOut0.x));
            if (part == 2.0) {
                crabBend.y = up - link.z;
                plane = crabTurn(plane, crabBend.y);
            } else {
                crabBend.y = down - link.w;
                plane = knee + crabTurn(plane - knee0, crabBend.y);
            }
            crabOut = vec2(cos(yaw), sin(yaw));
            vec2 xz = crabOut * plane.x + vec2(-crabOut.y, crabOut.x) * aside;
            local = hip + vec3(xz.x, plane.y, xz.y);
        } else if (part == 4.0) {
            local.xy = vec2(0.0, 0.09) + crabTurn(local.xy - vec2(0.0, 0.09), crabRock);
        } else if (part == 5.0) {
            float w = crabPart.z;
            float t = islandWater.y * 3.1 + crabOwn.y * 7.0 + crabPart.y * 2.0;
            local.x += 0.07 * w * w * sin(t);
            local.y += 0.05 * w * w * sin(t * 1.37 + 1.0);
        }
        if (part != 4.0) {
            // drawn back into its shell
            vec3 deep = vec3(0.0, 0.035, 0.22);
            local = mix(local, deep + (local - deep) * 0.3, crabInside);
        }
        vec4 posW = dModelMatrix * vec4(local, 1.0);
        dPositionW = posW.xyz;
        return matrix_viewProjection * posW;
    }

    vec3 getWorldPosition() {
        return dPositionW;
    }
`;

/** A crab's normals, turned with its legs and shell. */
const crabNormalGLSL = /* glsl */ `
    mat3 dNormalMatrix;

    vec3 getNormal() {
        dNormalMatrix = getNormalMatrix(dModelMatrix);
        vec3 n = getLocalNormal(vertex_normal);
        float part = crabPart.x;
        if (part == 2.0 || part == 3.0) {
            vec2 plane = crabTurn(vec2(dot(n.xz, crabOut0), n.y), crabBend.y);
            float aside = dot(n.xz, vec2(-crabOut0.y, crabOut0.x));
            vec2 xz = crabOut * plane.x + vec2(-crabOut.y, crabOut.x) * aside;
            n = vec3(xz.x, plane.y, xz.y);
        } else if (part == 4.0) {
            n.xy = crabTurn(n.xy, crabRock);
        }
        return normalize(dNormalMatrix * n);
    }
`;

/**
 * Chunks for the crabs: how they go and stand, and their legs' steps, their colors (their
 * vertices', or their other look's, as much of it as each takes), and how glossy they are. They
 * take the light as the island's other things do, the sand's light up onto their undersides too.
 *
 * @returns {Record<string, string>} The chunks.
 */
export const crabChunks = () => ({
    ...litChunks(/* glsl */ `
        uniform float crabGloss;
    `, {
        vertexEnd: /* glsl */ `
            #ifdef VERTEX_COLOR
                vVertexColor = mix(vVertexColor, crabAlt, crabOwn.z);
            #endif
        `
    }),
    transformInstancingVS: crabPoseGLSL,
    transformVS: crabBodyGLSL,
    normalVS: crabNormalGLSL,
    glossPS: /* glsl */ `
        void getGlossiness() {
            dGlossiness = crabGloss + 0.0000001;
        }
    `
});


// ---------------------------------------------------------------------------------------------
// The boat's hull
// ---------------------------------------------------------------------------------------------

/**
 * Chunks for the boat's hull, outside, with its keel and its rudder's blade: its paint, in the
 * hull's own frame (x to starboard, y up from the waterline, z aft), so its stripes stay crisp
 * however coarse the mesh, and the wear of a boat kept in the water on it. Red bottom paint under
 * a dark boot stripe at the waterline, white topsides, a navy stripe just under the sheer; along
 * the waterline, a stain of weed and scum, olive and brown, thickest at the water and fading
 * upward over 8 to 18 cm, its top edge ragged; under the water, the bottom paint slimed over in
 * patches. The stained paint is duller.
 *
 * @param {{ length: number, sheer: number[] }} boat - The hull's length, and its sheer (see BOAT):
 * the height above the waterline where it is lowest, how far aft that is, and how fast it rises
 * from there.
 * @returns {Record<string, string>} The chunks.
 */
export const hullChunks = ({ length, sheer }) => ({
    ...litChunks(/* glsl */ `
        uniform sampler2D islandNoiseMap;
        varying vec3 vHullPosition;
        varying vec3 vHullNormal;

        #ifdef FORWARD_PASS
        vec3 hullColor;
        float hullStain;
        bool hullReady = false;

        // noise projected onto the hull from the side, onto its topsides, and from astern, onto
        // its transom
        vec4 hullNoise(vec3 p, vec3 n, vec2 scale, vec2 offset) {
            float side = smoothstep(0.35, 0.65, abs(n.x) / (abs(n.x) + abs(n.z) + 0.0001));
            return mix(texture(islandNoiseMap, p.xy * scale + offset + vec2(0.37, 0.61)),
                       texture(islandNoiseMap, p.zy * scale + offset), side);
        }

        // 1 between two heights, its edges a pixel or so soft
        float hullBand(float y, float lo, float hi, float w) {
            return smoothstep(lo - w, lo + w, y) * (1.0 - smoothstep(hi - w, hi + w, y));
        }

        void hullPrepare() {
            if (hullReady) return;
            hullReady = true;
            vec3 p = vHullPosition;
            vec3 n = normalize(vHullNormal);
            float w = max(fwidth(p.y) * 0.75, 0.0005);
            float t = clamp(p.z / ${length.toFixed(3)} + 0.5, 0.0, 1.0);
            float gunwale = ${f(sheer[0])} + ${f(sheer[2])} * (t - ${f(sheer[1])}) * (t - ${f(sheer[1])});

            // the paint (linear colors)
            vec3 color = vec3(0.718, 0.736, 0.7);
            color = mix(color, vec3(0.0, 0.087, 0.133), hullBand(p.y, gunwale - 0.13, gunwale - 0.07, w) * step(p.z, ${f(length * 0.5 + 0.02)}));
            color = mix(color, vec3(0.0005, 0.0014, 0.0063), hullBand(p.y, 0.02, 0.07, w));
            color = mix(color, vec3(0.148, 0.003, 0.002), 1.0 - smoothstep(0.02 - w, 0.02 + w, p.y));

            vec4 broad = hullNoise(p, n, vec2(1.0 / 0.9, 1.0 / 0.3), vec2(0.21, 0.47));
            vec4 fine = hullNoise(p, n, vec2(1.0 / 0.17), vec2(0.63, 0.11));

            // the stain along the waterline
            float reach = 0.1 + 0.12 * broad.r + 0.04 * (fine.g - 0.5);
            float stain = smoothstep(reach, reach * 0.3, p.y) * smoothstep(-0.15, -0.03, p.y) * mix(0.5, 1.0, fine.b);
            vec3 scum = mix(vec3(0.12, 0.1, 0.05), vec3(0.06, 0.06, 0.028), smoothstep(0.3, 0.7, broad.g));
            color = mix(color, scum, stain * 0.8);

            // the bottom, slimed over in patches
            float slime = smoothstep(-0.03, -0.12, p.y) * smoothstep(0.35, 0.65, broad.b * 0.7 + fine.r * 0.3);
            color = mix(color, vec3(0.05, 0.055, 0.025), slime * 0.6);

            hullColor = color;
            hullStain = max(stain, slime);
        }
        #endif
    `, {
        vertexDeclarations: /* glsl */ `
            varying vec3 vHullPosition;
            varying vec3 vHullNormal;
        `,
        vertexEnd: /* glsl */ `
            vHullPosition = vertex_position.xyz;
            #ifdef NORMALS
                vHullNormal = vertex_normal;
            #else
                vHullNormal = vec3(1.0, 0.0, 0.0);
            #endif
        `
    }),
    aoPS: occlusionGLSL(true),
    diffusePS: /* glsl */ `
        void getAlbedo() {
            hullPrepare();
            dAlbedo = hullColor;
        }
    `,
    glossPS: /* glsl */ `
        uniform float material_gloss;
        void getGlossiness() {
            hullPrepare();
            dGlossiness = material_gloss * mix(1.0, 0.5, hullStain) + 0.0000001;
        }
    `
});

// ---------------------------------------------------------------------------------------------
// The boat's sails
// ---------------------------------------------------------------------------------------------

/**
 * Chunks for the boat's sails: sailcloth, its diffuse map (see paintSail), the mainsail's printed
 * on both sides with the PlayCanvas mark, the brand's square with its two chevrons left as the
 * bare cloth, and below it the PlayCanvas name, each in its ink (see SAIL_PRINT). Each print is
 * laid out across the cloth by a rectangle of its texture coordinates, sailMarkRect and
 * sailWordRect, set on each sail's material (see sailPrintUv; off the cloth, for a sail with
 * none), and drawn from a map of how much of each texel its ink covers (see paintSailMark and
 * paintSailWord), its edges a pixel soft. A print reads true from its own side: seen from behind,
 * on the cloth's back faces, it is mirrored across its rectangle. The cloth lets through a share
 * of the sun that falls on it from the far side, colored as the cloth is, and the print on that
 * side, which stops a quarter of it, shows through the bare cloth against the light, mirrored
 * (behind a print on the near side, only as an even shade); through cloth this thin, the sun is
 * never in its own shade.
 */
export const sailChunks = {
    ...litChunks(/* glsl */ `
        uniform sampler2D sailMarkMap;
        uniform sampler2D sailWordMap;
        uniform vec4 sailMarkRect;
        uniform vec4 sailWordRect;
        uniform vec3 islandSunColor;

        #ifdef FORWARD_PASS
        // how the print on the far side colors the light through the cloth
        vec3 sailThrough;

        // How much of the cloth at uv a print within rect covers, mirrored across it from behind
        float sailPrint(sampler2D map, vec2 uv, vec4 rect, bool mirrored) {
            vec2 q = (uv - rect.xy) / rect.zw;
            q.x = mirrored ? 1.0 - q.x : q.x;
            vec2 w = fwidth(q) * 0.5 + 1e-5;
            vec2 inside = smoothstep(-w, w, q) * smoothstep(-w, w, 1.0 - q);
            return texture(map, q).r * inside.x * inside.y;
        }
        #endif
    `, { bends: false }),
    diffusePS: /* glsl */ `
        void getAlbedo() {
            vec2 uv = {STD_DIFFUSE_TEXTURE_UV};
            vec3 cloth = texture2DBias({STD_DIFFUSE_TEXTURE_NAME}, uv, {STD_TEXTURE_BIAS}).rgb;
            #ifdef FORWARD_PASS
                vec4 markRect = sailMarkRect;
                vec4 wordRect = sailWordRect;
                // the inks (linear; see SAIL_PRINT)
                const vec3 markInk = ${linearGLSL(SAIL_PRINT.mark.ink)};
                const vec3 wordInk = ${linearGLSL(SAIL_PRINT.word.ink)};
                bool behind = !gl_FrontFacing;
                float markNear = sailPrint(sailMarkMap, uv, markRect, behind);
                float wordNear = sailPrint(sailWordMap, uv, wordRect, behind);
                float markFar = sailPrint(sailMarkMap, uv, markRect, !behind);
                float wordFar = sailPrint(sailWordMap, uv, wordRect, !behind);
                dAlbedo = mix(mix(cloth, markInk, markNear), wordInk, wordNear);
                // (the layer of ink stops a quarter of the light that would come through; behind
                // the print on this side, whose ink scatters the light, the print on the far side
                // shows only as an even shade)
                float farStop = mix(1.0, 0.75, markFar) * mix(1.0, 0.75, wordFar);
                sailThrough = vec3(mix(farStop, 0.75, max(markNear, wordNear)));
            #else
                dAlbedo = cloth;
            #endif
        }
    `,
    emissivePS: /* glsl */ `
        void getEmission() {
            #ifdef FORWARD_PASS
                vec3 light = islandGroundBounce(vPositionW, dNormalW);
                light += islandSunColor * max(-dot(dNormalW, islandSunDirection), 0.0) * ${f(SAIL_TRANSMITTANCE)} * sailThrough;
                dEmission = dAlbedo * light;
            #else
                dEmission = vec3(0.0);
            #endif
        }
    `
};

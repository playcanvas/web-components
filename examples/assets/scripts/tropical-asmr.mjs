import {
    ADDRESS_CLAMP_TO_EDGE,
    BLEND_NORMAL,
    BLEND_PREMULTIPLIED,
    BUFFER_DYNAMIC,
    BlendState,
    BoundingBox,
    BoundingSphere,
    CULLFACE_NONE,
    Color,
    DepthState,
    Entity,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    FILTER_NEAREST,
    FRONTFACE_CCW,
    FUNC_EQUAL,
    Frustum,
    KEY_A,
    KEY_D,
    KEY_E,
    KEY_LEFT,
    KEY_RIGHT,
    LAYERID_SKYBOX,
    Mat4,
    Mesh,
    MeshInstance,
    PIXELFORMAT_R8,
    PIXELFORMAT_RGBA32F,
    PIXELFORMAT_RGBA8,
    Quat,
    RenderPass,
    RenderPassShaderQuad,
    RenderTarget,
    SEMANTIC_ATTR9,
    SEMANTIC_ATTR10,
    SEMANTIC_ATTR11,
    SEMANTIC_ATTR12,
    SEMANTIC_ATTR13,
    SEMANTIC_ATTR14,
    SEMANTIC_ATTR15,
    SEMANTIC_NORMAL,
    SEMANTIC_POSITION,
    SEMANTIC_TEXCOORD1,
    SHADERLANGUAGE_GLSL,
    SHADER_FORWARD,
    SORTMODE_FRONT2BACK,
    STENCILOP_INCREMENT,
    Script,
    ShaderChunks,
    ShaderMaterial,
    ShaderUtils,
    StandardMaterial,
    StencilParameters,
    TYPE_FLOAT32,
    Texture,
    Vec3,
    Vec4,
    VertexBuffer,
    VertexFormat,
    math
} from 'playcanvas';

import {
    BOAT,
    BOAT_PLAN,
    GOOSENECK,
    Geo,
    RIG,
    SAILS,
    SAIL_BOOM,
    SAIL_FRAMES,
    SAIL_OBSTACLES,
    SAIL_PRINT,
    PALM_SHAPES,
    boomPoint,
    buildBird,
    buildBoat,
    buildCoconut,
    buildCorals,
    buildDeadwood,
    buildDriftwood,
    buildFish,
    buildHermitCrab,
    buildFallenFrond,
    buildJetty,
    buildFarIsland,
    buildFern,
    buildPalm,
    buildRunningRigging,
    buildSail,
    buildTuft,
    buildWrack,
    canvasTexture,
    growTree,
    jibClewAt,
    mainClewAt,
    occlusionBvh,
    paintBark,
    paintDeck,
    paintDriftwood,
    paintJungleBark,
    paintFan,
    paintFrond,
    paintLeaves,
    paintSail,
    paintSailMark,
    paintSailWord,
    paintWood,
    paintWrack,
    sailPrintUv,
    unwrap,
    whiteTexture
} from './tropical-asmr-meshes.mjs';
import {
    BOAT_TRACK,
    BOAT_TRACK_STEP,
    BOAT_WAKE_FOCUS,
    BOAT_WAKE_LIFE,
    BOAT_WAKE_SIZE,
    BOAT_WAKE_SLOPE,
    CRAB_SHADES,
    barkChunks,
    boatWakeGLSL,
    birdChunks,
    RING_SAMPLES,
    RING_SOURCES,
    RING_STEP,
    WAKES,
    WAKE_LIFE,
    WAKE_RANGE,
    WAKE_REACH,
    WAKE_SPEED,
    coralChunks,
    crabChunks,
    hullChunks,
    farIslandChunks,
    fishChunks,
    foliageChunks,
    litChunks,
    occlusionBakeGLSL,
    occlusionBakeVS,
    occlusionFillGLSL,
    propChunks,
    rippleGLSL,
    wakeMapGLSL,
    sailChunks,
    sprayFragmentGLSL,
    sprayVertexGLSL,
    terrainChunks,
    waterFragmentGLSL,
    waterVertexGLSL
} from './tropical-asmr-shaders.mjs';
import {
    BOMMIES,
    CANOPY_SIZE,
    CAUSTICS_PERIOD,
    HEIGHT_SAMPLES,
    JETTY,
    MOORING,
    OCEAN_FLOOR,
    REEF_BAND,
    SEA_LEVEL,
    SWASH,
    WAKE_SIZE,
    WAKE_TEXELS,
    WIND,
    WORLD_SIZE,
    addContact,
    breakRadius,
    fbm,
    getIsland,
    makeRippleWaves,
    paintCanopy,
    paintContacts,
    paintMirror,
    paintWrackLine,
    random,
    sampleSea,
    setChunks,
    shoreRadius,
    swashCycles,
    swashReach,
    waveFlow,
    waveHeight
} from './tropical-asmr-world.mjs';

/**
 * @import { Entity as EntityType } from 'playcanvas';
 */

/**
 * The scripts behind Tropical ASMR: the island of the Tropical Island showcase at one moment, a
 * clear noon, rebuilt as a place to look at rather than to play. NoonLight hands every shader the
 * light, the air and the sea, from the engine's dynamic sky; NoonTerrain raises the island and
 * the reef; NoonWater lays the sea over them; NoonReef grows the corals, and NoonFish fills the
 * reef with fish; NoonVegetation plants the palms, the jungle and the bushes; NoonJetty and
 * NoonBoat build the jetty and float the boat moored at its head. NoonView films the island in a
 * demo of cut shots, or hands the camera to NoonWalk, which walks the island with the engine's
 * first person controller; and NoonAudio plays the surf, the breeze and the birds.
 *
 * The world - the island's shape, the waves, the generated textures - is in
 * tropical-asmr-world.mjs, the shaders in tropical-asmr-shaders.mjs, and the meshes, built from
 * code, in tropical-asmr-meshes.mjs.
 */

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/**
 * Converts a color to linear values, scaled.
 *
 * @param {Color} color - The color, gamma encoded as the engine's colors are.
 * @param {number} scale - What to scale it by.
 * @param {number[]} out - Receives the result.
 * @returns {number[]} The output.
 */
const linear = (() => {
    const tmp = new Color();
    return (color, scale, out) => {
        tmp.linear(color);
        out[0] = tmp.r * scale;
        out[1] = tmp.g * scale;
        out[2] = tmp.b * scale;
        return out;
    };
})();

/**
 * Builds a mesh from plain arrays.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @param {{ positions: number[]|Float32Array, normals?: number[]|Float32Array, uvs?: number[]|Float32Array, uvs1?: number[]|Float32Array|null, colors?: number[]|Float32Array, indices: number[]|Uint32Array|Uint16Array }} geometry - The geometry.
 * @param {[string, number[]|Float32Array, number][]} [streams] - Further vertex streams: their
 * semantics, data and components. They go in here, as the mesh's vertex buffer is laid out once.
 * @returns {Mesh} The mesh.
 */
const buildMesh = (device, geometry, streams = []) => {
    const mesh = new Mesh(device);
    mesh.setPositions(geometry.positions);
    if (geometry.normals) {
        mesh.setNormals(geometry.normals);
    }
    if (geometry.uvs) {
        mesh.setUvs(0, geometry.uvs);
    }
    if (geometry.uvs1) {
        mesh.setUvs(1, geometry.uvs1);
    }
    if (geometry.colors) {
        mesh.setColors(geometry.colors);
    }
    for (const [semantic, data, components] of streams) {
        mesh.setVertexStream(semantic, data, components);
    }
    mesh.setIndices(geometry.indices);
    mesh.update();
    return mesh;
};

/**
 * Makes a standard material that takes the island's air and sea, and its caustics.
 *
 * @param {object} options - Material properties to set.
 * @param {Record<string, string>} [chunks] - Further chunk overrides.
 * @returns {StandardMaterial} The material.
 */
const islandMaterial = (options, chunks = {}) => {
    const material = new StandardMaterial();
    material.useMetalness = true;
    material.metalness = 0;
    material.vertexColorGamma = true;
    Object.assign(material, options);
    setChunks(material, { ...litChunks(), ...chunks });
    material.update();
    return material;
};

/**
 * A point in the jetty's own frame: along it from where it starts, and across it, to the north
 * side positive.
 *
 * @param {number} along - Meters along the jetty.
 * @param {number} across - Meters across it.
 * @returns {number[]} The world x and z.
 */
const onJetty = (along, across = 0) => [
    JETTY.x + JETTY.dirX * along - JETTY.dirZ * across,
    JETTY.z + JETTY.dirZ * along + JETTY.dirX * across
];

/**
 * A point a distance inland of the beach line, on a bearing around the island.
 *
 * @param {number} angle - The bearing, atan2(z, x).
 * @param {number} inland - Meters inland of the beach line; negative is out to sea.
 * @returns {number[]} The world x and z.
 */
const onShore = (angle, inland) => {
    const r = shoreRadius(angle) - inland;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
};

/**
 * The jetty's coordinates of a point: how far along it, and how far across it.
 *
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @returns {{ along: number, across: number }} The jetty's coordinates.
 */
const jettyLocal = (x, z) => {
    const dx = x - JETTY.x;
    const dz = z - JETTY.z;
    return {
        along: dx * JETTY.dirX + dz * JETTY.dirZ,
        across: -dx * JETTY.dirZ + dz * JETTY.dirX
    };
};

/**
 * Where the island's heightfield lies, for a shader that reads its height map: its corner, and
 * one over its size.
 *
 * @param {object} island - The island.
 * @returns {number[]} xy: the corner; z: one over the size.
 */
const heightParams = island => [
    island.origin - island.spacing * 0.5,
    island.origin - island.spacing * 0.5,
    1 / (HEIGHT_SAMPLES * island.spacing),
    0
];

/**
 * A texture of numbers for a shader to fetch, texel by texel: never filtered, in rows of a set
 * width.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @param {string} name - Its name.
 * @param {number} format - Its pixel format.
 * @param {number} width - How many texels to a row.
 * @param {number} channels - How many numbers to a texel.
 * @param {Float32Array} values - The numbers.
 * @returns {Texture} The texture.
 */
const dataTexture = (device, name, format, width, channels, values) => {
    const height = Math.max(1, Math.ceil(values.length / (width * channels)));
    const level = new values.constructor(width * height * channels);
    level.set(values);
    return new Texture(device, {
        name,
        width,
        height,
        format,
        mipmaps: false,
        minFilter: FILTER_NEAREST,
        magFilter: FILTER_NEAREST,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        levels: [level]
    });
};

/**
 * How many rows of a map bakeOcclusionMap bakes at a time: each part is drawn once for each band
 * of this many, so no one draw runs long.
 */
const BAKE_ROWS = 128;

/**
 * Draws the parts of a model into their places in a map laid out over them (see unwrap), with a
 * shader that bakes each texel (see occlusionBakeGLSL), a band of rows at a time.
 */
class OcclusionBakePass extends RenderPass {
    /** @type {{ mesh: Mesh, matrix: Mat4, reach: number }[]} */
    parts = [];

    /** @type {import('playcanvas').Shader|null} */
    shader = null;

    execute() {
        const device = this.device;
        const { width, height } = this.renderTarget;
        device.setDrawStates(BlendState.NOBLEND, DepthState.NODEPTH, CULLFACE_NONE, FRONTFACE_CCW);
        for (let y = 0; y < height; y += BAKE_ROWS) {
            device.setScissor(0, y, width, Math.min(BAKE_ROWS, height - y));
            for (const { mesh, matrix, reach } of this.parts) {
                device.scope.resolve('bakeMatrix').setValue(matrix.data);
                device.scope.resolve('bakeReach').setValue(reach);
                device.setShader(this.shader);
                device.setVertexBuffer(mesh.vertexBuffer);
                device.draw(mesh.primitive[0], mesh.indexBuffer[0]);
            }
        }
    }
}

/**
 * The occlusion bake's shaders (see bakeOcclusionMap), made on the first call and kept by their
 * names, so a call before any bake starts compiling them.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @returns {{ bake: import('playcanvas').Shader, fill: import('playcanvas').Shader }} The shader
 * that bakes the occlusion, and the one that evens it out and fills about each chart.
 */
const occlusionShaders = device => ({
    bake: ShaderUtils.createShader(device, {
        uniqueName: 'IslandOcclusionBake',
        attributes: { aPosition: SEMANTIC_POSITION, aNormal: SEMANTIC_NORMAL, aUv1: SEMANTIC_TEXCOORD1 },
        vertexGLSL: occlusionBakeVS,
        fragmentGLSL: occlusionBakeGLSL
    }),
    fill: ShaderUtils.createShader(device, {
        uniqueName: 'IslandOcclusionFill',
        attributes: { aPosition: SEMANTIC_POSITION },
        vertexChunk: 'quadVS',
        fragmentGLSL: occlusionFillGLSL
    })
});

/**
 * The ripple map's shader (see NoonLight's drawRipples), made on the first call and kept by its
 * name, so a call before the first frame starts compiling it.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @returns {import('playcanvas').Shader} The shader.
 */
const rippleShader = device => ShaderUtils.createShader(device, {
    uniqueName: 'IslandRipples',
    attributes: { aPosition: SEMANTIC_POSITION },
    vertexChunk: 'quadVS',
    fragmentGLSL: rippleGLSL
});

/**
 * Bakes ambient occlusion into a map laid out over a model (see unwrap), on the GPU, once: for
 * the point on the model each texel stands for, how much of the sky it sees past the model's
 * parts, and the ground, as occlusionBakeGLSL finds it; then evened out, and filled about each
 * chart's edge, by occlusionFillGLSL. Each part is drawn where it stands among the others, and
 * looks as far as its own reach.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @param {object} options - Options.
 * @param {string} options.name - The map's name.
 * @param {{ width: number, height: number }} options.size - The map's size (see unwrap).
 * @param {{ mesh: Mesh, matrix?: Mat4, reach: number }[]} options.parts - The parts to bake:
 * each one's mesh, where it stands among the occluders, and how far off a part still hides the
 * sky from it, in meters.
 * @param {Geo[]} options.occluders - Everything that hides the sky, where it stands.
 * @param {number} options.rays - How many directions to look in from each texel.
 * @param {object} [options.ground] - The island, if its ground hides the sky too.
 * @returns {Texture} The map: how much of the sky each texel sees, in its red.
 */
const bakeOcclusionMap = (device, { name, size, parts, occluders, rays, ground = null }) => {
    // (no triangle running much further than the parts look)
    const tree = occlusionBvh(occluders, 2 * Math.max(...parts.map(part => part.reach)));
    // (each node four texels, so 1024 to a row; each triangle three, its corner and its two
    // edges, so 1024 to a row too)
    const data = [
        dataTexture(device, `${name}-nodes`, PIXELFORMAT_RGBA32F, 4096, 4, tree.nodes),
        dataTexture(device, `${name}-triangles`, PIXELFORMAT_RGBA32F, 3072, 4, tree.triangles)
    ];
    const scope = device.scope;
    scope.resolve('bakeNodes').setValue(data[0]);
    scope.resolve('bakeTriangles').setValue(data[1]);
    scope.resolve('bakeRays').setValue(rays);
    scope.resolve('bakeGround').setValue([...tree.corner, ground ? 1 : 0]);
    if (ground) {
        scope.resolve('bakeHeightMap').setValue(ground.heightMap);
        scope.resolve('bakeHeightParams').setValue(heightParams(ground));
    }

    // The occlusion, texel by texel, where the parts are drawn into the map
    const options = {
        width: size.width,
        height: size.height,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE
    };
    const baked = new Texture(device, { ...options, name: `${name}-baked`, format: PIXELFORMAT_RGBA8, mipmaps: false, minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST });
    const bakedTarget = new RenderTarget({ name: `${name}-baked`, colorBuffer: baked, depth: false });
    const shaders = occlusionShaders(device);
    const bake = new OcclusionBakePass(device);
    bake.name = 'IslandOcclusionBake';
    bake.init(bakedTarget);
    bake.setClearColor(new Color(0, 0, 0, 0));
    bake.shader = shaders.bake;
    const toTree = new Mat4().setTranslate(-tree.corner[0], -tree.corner[1], -tree.corner[2]);
    bake.parts = parts.map(({ mesh, matrix = Mat4.IDENTITY, reach }) => ({ mesh, matrix: new Mat4().mul2(toTree, matrix), reach }));
    bake.render();

    // Evened out, and filled about each chart
    const map = new Texture(device, { ...options, name, format: PIXELFORMAT_R8, mipmaps: true, minFilter: FILTER_LINEAR_MIPMAP_LINEAR, magFilter: FILTER_LINEAR });
    const mapTarget = new RenderTarget({ name, colorBuffer: map, depth: false });
    const fill = new RenderPassShaderQuad(device);
    fill.name = 'IslandOcclusionFill';
    fill.shader = shaders.fill;
    fill.init(mapTarget);
    scope.resolve('occlusionBaked').setValue(baked);
    fill.render();

    fill.destroy();
    bake.destroy();
    mapTarget.destroy();
    bakedTarget.destroy();
    baked.destroy();
    for (const texture of data) {
        texture.destroy();
    }
    return map;
};

// ---------------------------------------------------------------------------------------------
// The light, the air and the sea
// ---------------------------------------------------------------------------------------------

/**
 * The color of the light the dry sand bounces, linear: the sand as it looks in the sun, a warm
 * off-white, rather than its yellower albedo (see terrainChunks), which the tone mapping whitens
 * in the sun but would not in the midtones of a shaded trunk it lights.
 */
const SAND_BOUNCE = [0.64, 0.6, 0.52];

/** How the water dims a view through it, per meter, in red, green and blue. */
const EXTINCTION = [0.42, 0.075, 0.045];

/** How it dims the daylight shining down through it. */
const DOWNWELLING = [0.3, 0.052, 0.03];

/** The color of the water's own glow, before the light falling on it. */
const SCATTER = [0.0, 0.016, 0.095];

/**
 * Where a solid draw goes in the order the island's are drawn in: nearest first, so what stands in
 * front hides what lies behind it before that is shaded, above all the jungle's layered crowns,
 * whose cut out leaves the GPU cannot otherwise skip. Strictly nearest first, though, it would
 * switch shaders on almost every draw, which costs the CPU more than it saves the GPU; so the
 * draws go by bands of distance from the eye to their bounds, two to each doubling of it, and
 * within a band by material and mesh, as the engine's own order groups them.
 *
 * @param {MeshInstance} meshInstance - The draw.
 * @param {Vec3} eye - The camera's position.
 * @returns {number} Its place, the lower the sooner.
 */
const sortDistance = (meshInstance, eye) => {
    const { center, halfExtents } = meshInstance.aabb;
    const dx = Math.max(Math.abs(center.x - eye.x) - halfExtents.x, 0);
    const dy = Math.max(Math.abs(center.y - eye.y) - halfExtents.y, 0);
    const dz = Math.max(Math.abs(center.z - eye.z) - halfExtents.z, 0);
    const band = Math.max(Math.floor(Math.log2(Math.sqrt(dx * dx + dy * dy + dz * dz) * 0.5) * 2), 0);
    return band * 1e7 + (meshInstance.material.id % 1000) * 1e4 + meshInstance.mesh.id % 1e4;
};

/**
 * Hands every shader on the island what it needs of the light, the air and the sea, as global
 * uniforms, once a frame. The engine's dynamic sky, on the camera, colors the sky, points and
 * colors the sun's light and lights the scene from the sky; this reads the light back from it,
 * and turns on the sky's haze, which the island's shaders fade into.
 */
export class NoonLight extends Script {
    static scriptName = 'noonLight';

    /**
     * The entity with the directional light the dynamic sky points and colors.
     *
     * @attribute
     * @type {EntityType}
     */
    sun = null;

    /**
     * The camera, with the dynamic sky on its camera frame.
     *
     * @attribute
     * @type {EntityType}
     */
    camera = null;

    /**
     * The scene's exposure.
     *
     * @attribute
     * @range [0, 2]
     */
    exposure = 0.25;

    /**
     * How strongly the sky lights the island, as a fraction of the light the dynamic sky's
     * lighting gives it (the scene's skyboxIntensity). Below 1, the shade is deeper beside the
     * sunlit ground, as it is in photographs at noon, where shade under the palms is half as
     * bright as the sand in the sun.
     *
     * @attribute
     * @range [0, 1]
     */
    skyLight = 1;

    /**
     * How much of the sun's light passes through a crown's leaves and bounces between them,
     * lighting the leaves in its shade (see bounceGLSL in the shaders).
     *
     * @attribute
     * @range [0, 0.5]
     */
    leafLight = 0;

    /**
     * How much of the sunlight the sand bounces back up lights what faces sideways or down above
     * it, the shaded side of a trunk or a hull, as a fraction of what a white beach would bounce
     * (see islandGroundBounce in the shaders).
     *
     * @attribute
     * @range [0, 1]
     */
    groundLight = 0;

    /**
     * The density of the haze at sea level, per meter.
     *
     * @attribute
     * @range [0, 0.01]
     */
    hazeDensity = 0.0004;

    /**
     * The height over which the haze thins to a third, in meters.
     *
     * @attribute
     * @range [10, 2000]
     */
    hazeHeight = 250;

    _arrays = {
        eye: [0, 0, 0],
        water: [0, 0, 0, 0],
        scatter: [0, 0, 0],
        sunDirection: [0, 1, 0],
        sunColor: [0, 0, 0],
        leafFill: [0, 0, 0],
        bounce: [0, 0, 0],
        ambient: [0, 0, 0],
        caustics: [0, 0, 0, 0],
        refracted: [0, -1, 0],
        wind: [0, 0, 0, 0],
        breeze: [0, 0, 0, 0]
    };

    initialize() {
        this.island = getIsland(this.app);
        const scope = this.app.graphicsDevice.scope;
        const { island } = this;

        // The sun is the island's only light, so its shaders leave out the clustered lighting of
        // local lights, which would make each of them larger, slower to compile and slower to draw
        this.app.scene.clusteredLightingEnabled = false;

        // The island's shaders take seconds to compile on a first visit, longer than building it,
        // so each part's shaders start compiling as soon as it is built (see compileShaders), while
        // the rest is built. First the occlusion bake's, which the jetty and the boat wait on as
        // they build (see bakeOcclusionMap), and the ripple map's, which the first update draws
        // (see drawRipples)
        occlusionShaders(this.app.graphicsDevice);
        rippleShader(this.app.graphicsDevice);
        // then, as a shader depends on the fog it is drawn in and the sky's light, the haze given
        // to the sky, and the camera's sky and frame updated once now, as they are at the end of
        // each frame, rather than first in the first: the sky makes the haze the camera's fog and
        // makes the map of its light the materials read. (The camera frame's script has no public
        // call for this: it applies itself as each frame is about to render)
        this.hazeSky();
        const { dynamicSkyEffect, cameraFrame } = this.camera.script;
        dynamicSkyEffect.postUpdate();
        cameraFrame._applyFrame();
        const { scenePass } = cameraFrame.engineCameraFrame.renderPassCamera;
        const { layers } = this.app.scene;
        const sun = this.sun.light.light;
        const started = new Set();
        const skybox = layers.getLayerById(LAYERID_SKYBOX);
        compileShaders(this.app, scenePass, sun, skybox, skybox.meshInstances, started);
        // and each part of the island once it is built
        const built = (entity) => {
            for (const render of entity.findComponents('render')) {
                for (const id of render.layers) {
                    if (this.camera.camera.layers.includes(id)) {
                        compileShaders(this.app, scenePass, sun, layers.getLayerById(id), render.meshInstances, started);
                    }
                }
            }
        };
        this.app.on('noon:built', built);

        // Points round the island's shore, a little above it, and across it on the ground, for
        // how far the island reaches into the view (see postUpdate): a view up the mountain's
        // slopes may hold none of its shore
        this._land = [];
        this._frustum = new Frustum();
        this._view = new Mat4();
        this._viewProjection = new Mat4();
        let widest = 0;
        for (let i = 0; i < 48; i++) {
            const angle = (i / 48) * Math.PI * 2;
            const r = shoreRadius(angle);
            widest = Math.max(widest, r);
            this._land.push(new BoundingSphere(new Vec3(Math.cos(angle) * r, 10, Math.sin(angle) * r), 40));
        }
        for (let x = -widest; x <= widest; x += 40) {
            for (let z = -widest; z <= widest; z += 40) {
                if (Math.hypot(x, z) < shoreRadius(Math.atan2(z, x))) {
                    this._land.push(new BoundingSphere(new Vec3(x, island.heightAt(x, z) + 10, z), 35));
                }
            }
        }

        // The world's solid draws nearest first, by sortDistance
        this._world = this.app.scene.layers.getLayerByName('World');
        this._world.opaqueSortMode = SORTMODE_FRONT2BACK;

        // The world's textures and constants, for every shader that wants them
        scope.resolve('islandNoiseMap').setValue(island.noiseMap);
        scope.resolve('islandRippleMap').setValue(island.rippleMap);
        scope.resolve('islandSeaMap').setValue(island.seaMap);
        scope.resolve('islandHeightMap').setValue(island.heightMap);
        scope.resolve('islandCaustics').setValue(island.causticsMap);
        scope.resolve('islandSeaParams').setValue([island.seaOrigin, island.seaOrigin, 1 / WORLD_SIZE, 0]);
        scope.resolve('islandHeightParams').setValue(heightParams(island));
        scope.resolve('islandCanopyMap').setValue(island.canopyMap);
        scope.resolve('islandCanopyParams').setValue([-CANOPY_SIZE / 2, -CANOPY_SIZE / 2, 1 / CANOPY_SIZE, 0]);
        scope.resolve('islandContactMap').setValue(island.contactMap);
        scope.resolve('islandExtinction').setValue(EXTINCTION);
        scope.resolve('islandDownwelling').setValue(DOWNWELLING);

        // The ripples, drawn into the ripple map every frame (see drawRipples)
        this._ripples = makeRippleWaves();
        this._rippleTarget = new RenderTarget({ name: 'island-ripples', colorBuffer: island.rippleMap, depth: false });
        this._ripplePass = null;

        // How the water runs past each of the points the rings start from, a row each, over the
        // last seconds (see updateRingFlows), and each one's phase, so no two ring in step
        this._ringData = new Float32Array(RING_SAMPLES * RING_SOURCES.length * 4);
        const phase = random(4242);
        for (let row = 0; row < RING_SOURCES.length; row++) {
            const angle = phase() * Math.PI * 2;
            for (let i = 0; i < RING_SAMPLES; i++) {
                this._ringData[(row * RING_SAMPLES + i) * 4 + 2] = Math.cos(angle);
                this._ringData[(row * RING_SAMPLES + i) * 4 + 3] = Math.sin(angle);
            }
        }
        this._ringFlows = new Texture(this.app.graphicsDevice, {
            name: 'island-ring-flows',
            width: RING_SAMPLES,
            height: RING_SOURCES.length,
            format: PIXELFORMAT_RGBA32F,
            mipmaps: false,
            minFilter: FILTER_NEAREST,
            magFilter: FILTER_NEAREST,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            levels: [this._ringData]
        });
        this._ringFlow = [0, 0];
        this._ringNewest = -Infinity;
        this._ringTime = -Infinity;
        scope.resolve('islandRingFlows').setValue(this._ringFlows);
        // and the wake of a walker wading, none until one does (see NoonWalk)
        scope.resolve('islandWakeMap').setValue(island.wakeMap);
        scope.resolve('islandWakeParams').setValue([0, 0, 0, 0]);
        scope.resolve('islandWakeRange').setValue(WAKE_RANGE);

        // what the batches of plants and corals draw, for where the eye is once everything has
        // moved, before any of it is culled
        const chooseFromEye = () => chooseBatches(this.camera.getPosition());
        this.app.on('prerender', chooseFromEye);

        // and the shaders of what it draws only once near, compiled before the first frame rather
        // than as the demo first comes near them
        const warm = () => warmShaders(this.app, this.camera.getPosition());
        this.app.once('framerender', warm);

        // a cut in the demo moves the eye at once, and the shadows' reach jumps with it rather
        // than easing in after it (see postUpdate)
        const cut = () => {
            this._shadowReach = undefined;
        };
        this.app.on('noon:cut', cut);

        this.on('destroy', () => {
            this.app.off('noon:built', built);
            this.app.off('prerender', chooseFromEye);
            this.app.off('framerender', warm);
            this.app.off('noon:cut', cut);
            this._ripplePass?.destroy();
            this._rippleTarget.destroy();
            this._ringFlows.destroy();
        });

        this._time = 0;
    }

    /**
     * Gives the dynamic sky its haze, which its script has no attributes for.
     */
    hazeSky() {
        const sky = this.camera.script?.dynamicSkyEffect?.effect;
        if (sky) {
            sky.haze = true;
            sky.hazeDensity = this.hazeDensity;
            sky.hazeHeight = this.hazeHeight;
            sky.hazeBaseHeight = SEA_LEVEL;
        }
    }

    /**
     * Draws the ripple map (see rippleGLSL in the shaders) for this moment: each of the little
     * waves the ripples are made of turned on by its own speed.
     */
    drawRipples() {
        const device = this.app.graphicsDevice;
        if (!this._ripplePass) {
            const pass = new RenderPassShaderQuad(device);
            pass.name = 'IslandRipples';
            pass.shader = rippleShader(device);
            pass.init(this._rippleTarget);
            this._ripplePass = pass;
        }
        const { waves, phases, turns } = this._ripples;
        for (let i = 0; i < phases.length; i++) {
            waves[i * 4 + 3] = (phases[i] - turns[i] * this._time) % (Math.PI * 2);
        }
        device.scope.resolve('islandRippleWaves[0]').setValue(waves);
        this._ripplePass.render();
    }

    /**
     * Brings the ring flow map up to this moment: a sample every RING_STEP seconds of how the water
     * runs past each of the rings' sources, in a loop of RING_SAMPLES columns, so the oldest give
     * way to the newest. When the clock jumps, all of them again.
     */
    updateRingFlows() {
        const t = this._time;
        const newest = Math.floor(t / RING_STEP) + 1;
        let from = this._ringNewest + 1;
        if (t < this._ringTime || newest - from >= RING_SAMPLES) {
            from = newest - RING_SAMPLES + 1;
        }
        this._ringTime = t;
        if (from > newest) {
            return;
        }
        const data = this._ringData;
        const flow = this._ringFlow;
        for (let k = from; k <= newest; k++) {
            const column = ((k % RING_SAMPLES) + RING_SAMPLES) % RING_SAMPLES;
            for (let row = 0; row < RING_SOURCES.length; row++) {
                waveFlow(this.island, RING_SOURCES[row][0], RING_SOURCES[row][1], k * RING_STEP, flow);
                const i = (row * RING_SAMPLES + column) * 4;
                data[i] = flow[0];
                data[i + 1] = flow[1];
            }
        }
        this._ringNewest = newest;
        this._ringFlows.upload();
    }

    postUpdate(dt) {
        const { island, _arrays: a } = this;
        const scope = this.app.graphicsDevice.scope;
        this._time += dt;
        island.state.time = this._time;
        this.app.scene.exposure = this.exposure;
        this.app.scene.skyboxIntensity = this.skyLight;

        // (each solid draw, as it first appears, takes its place in the order)
        for (const mi of this._world.meshInstances) {
            if (!mi.calculateSortDistance && !mi.material.transparent) {
                mi.calculateSortDistance = sortDistance;
            }
        }

        this.hazeSky();

        const eye = this.camera.getPosition();
        a.eye[0] = eye.x;
        a.eye[1] = eye.y;
        a.eye[2] = eye.z;
        // the shade at the feet of what stands on the ground, painted around the eye
        if (paintContacts(island, eye.x, eye.z)) {
            scope.resolve('islandContactParams').setValue(island.contactParams);
        }
        island.state.eye[0] = eye.x;
        island.state.eye[1] = eye.y;
        island.state.eye[2] = eye.z;
        const underwater = eye.y < waveHeight(island, eye.x, eye.z, this._time) - 0.02;
        island.state.underwater = underwater;

        // The sun, as the dynamic sky has pointed and colored its light
        const light = this.sun.light;
        const toLight = this.sun.up;

        // The sun's shadows reach as far as the page asks, or while the island is in view, to its
        // far shore, so no slope of it is left without them and no line where they end crosses
        // it; they ease out to it and back over a few frames as the island turns into and out of
        // the view. However far they reach, the nearest of their cascades keeps the size the
        // page's distance gives it, so what is close is as sharp
        this._shadowNear ??= light.shadowDistance;
        this._shadowSpread ??= light.cascadeDistribution;
        const camera = this.camera.camera;
        const forward = this.camera.forward;
        // the view as the camera stands now: the camera's own frustum is only brought up to date
        // as it renders, a frame behind a cut in the demo
        this._view.copy(this.camera.getWorldTransform()).invert();
        this._frustum.setFromMat4(this._viewProjection.mul2(camera.projectionMatrix, this._view));
        let reach = this._shadowNear;
        for (const point of this._land) {
            if (this._frustum.containsSphere(point)) {
                const c = point.center;
                reach = Math.max(reach, (c.x - eye.x) * forward.x + (c.y - eye.y) * forward.y + (c.z - eye.z) * forward.z + point.radius);
            }
        }
        this._shadowReach = this._shadowReach === undefined ? reach : this._shadowReach + (reach - this._shadowReach) * 0.15;
        light.shadowDistance = this._shadowReach;
        const near = camera.nearClip;
        const cascades = light.numCascades;
        const first = math.lerp(near + (this._shadowNear - near) / cascades, near * (this._shadowNear / near) ** (1 / cascades), this._shadowSpread);
        const even = near + (this._shadowReach - near) / cascades;
        const logarithmic = near * (this._shadowReach / near) ** (1 / cascades);
        light.cascadeDistribution = math.clamp((even - first) / Math.max(even - logarithmic, 1e-3), 0, 1);
        a.sunDirection[0] = toLight.x;
        a.sunDirection[1] = toLight.y;
        a.sunDirection[2] = toLight.z;
        linear(light.color, light.intensity, a.sunColor);
        for (let i = 0; i < 3; i++) {
            a.leafFill[i] = a.sunColor[i] * this.leafLight;
            a.bounce[i] = a.sunColor[i] * Math.max(toLight.y, 0) * SAND_BOUNCE[i] * this.groundLight;
        }
        island.state.sunDirection[0] = toLight.x;
        island.state.sunDirection[1] = toLight.y;
        island.state.sunDirection[2] = toLight.z;

        // How much light falls on the sea: the sun from above and the sky around
        const skyLight = 0.96;
        const fromAbove = Math.max(toLight.y, 0) * light.intensity * 0.55 + skyLight;
        a.ambient[0] = 0.55 * skyLight;
        a.ambient[1] = 0.65 * skyLight;
        a.ambient[2] = 0.85 * skyLight;
        // under the water in the shallows, the white sand lights the water from below too
        const floorDepth = Math.max(SEA_LEVEL - island.heightAt(eye.x, eye.z), 0);
        const shallow = underwater ? 1 + 1.1 * Math.exp(-floorDepth / 5) : 1;
        for (let i = 0; i < 3; i++) {
            a.scatter[i] = SCATTER[i] * fromAbove * shallow;
        }

        // The water: its level, its clock, which side of it the eye is, and the caustics' frame
        a.water[0] = SEA_LEVEL;
        a.water[1] = this._time;
        a.water[2] = underwater ? 1 : 0;
        a.water[3] = (this._time / CAUSTICS_PERIOD) % 1;

        // Sunlight bends as it enters the water, toward the vertical
        const ix = -toLight.x;
        const iy = -toLight.y;
        const iz = -toLight.z;
        const eta = 1 / 1.333;
        const cosi = Math.max(-iy, 0.05);
        const k = 1 - eta * eta * (1 - cosi * cosi);
        const t = eta * cosi - Math.sqrt(Math.max(k, 0));
        a.refracted[0] = eta * ix;
        a.refracted[1] = eta * iy - t;
        a.refracted[2] = eta * iz;
        a.caustics[0] = 1 / 3.4;
        a.caustics[1] = 0.95;

        // The ripples run downwind, the piles and the boat ring, and the foam drifts
        this.drawRipples();
        this.updateRingFlows();
        a.wind[0] = -this._time * 0.9;
        a.wind[1] = this._time * 0.12;
        a.wind[2] = 1;
        a.breeze[0] = WIND[0];
        a.breeze[1] = WIND[1];
        a.breeze[2] = 0.75;
        a.breeze[3] = this._time;

        scope.resolve('islandEye').setValue(a.eye);
        scope.resolve('islandWater').setValue(a.water);
        scope.resolve('islandScatter').setValue(a.scatter);
        scope.resolve('islandSunDirection').setValue(a.sunDirection);
        scope.resolve('islandSunColor').setValue(a.sunColor);
        scope.resolve('islandLeafFill').setValue(a.leafFill);
        scope.resolve('islandBounce').setValue(a.bounce);
        scope.resolve('islandAmbient').setValue(a.ambient);
        scope.resolve('islandCausticParams').setValue(a.caustics);
        scope.resolve('islandRefracted').setValue(a.refracted);
        scope.resolve('islandWind').setValue(a.wind);
        scope.resolve('islandBreeze').setValue(a.breeze);
        if (this.app.scene.envAtlas) {
            scope.resolve('islandSkyAtlas').setValue(this.app.scene.envAtlas);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The terrain
// ---------------------------------------------------------------------------------------------

/** The terrain is cut into this many chunks along each side, so what is out of view is culled. */
const TERRAIN_CHUNKS = 8;

/**
 * The engine's chunk that looks up the sun's shadow, for surfaces that small things beside them
 * should shade: the ground, and the jetty and the boat. The engine looks it up a set distance off
 * the surface (the light's normal offset, 20 cm here, which the far cascades need), and a set
 * share of the shadow map's depth before it, which here, with the map's depth spread over
 * hundreds of meters, is some centimeters more: together they lose the shadow of anything less
 * than a hand high on the ground, a crab or a shell, and of anything standing out less than that
 * from a timber or a hull, a block bolted to a pile or a cleat on a deck. Here both are shares of
 * the texel of the cascade it is looked up in instead, a centimeter or two near the eye, more far
 * off.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @returns {string} The chunk.
 */
const nearShadowGLSL = (device) => {
    const chunk = ShaderChunks.get(device, SHADERLANGUAGE_GLSL).get('lightFunctionShadowPS');
    // (the size of one of the cascade's texels, in meters across, and the share of the map's
    // depth in a meter)
    const texel = '1.0 / (length(vec3(shadowTransform[0][0], shadowTransform[1][0], shadowTransform[2][0])) * shadowParams.x)';
    const depth = 'length(vec3(shadowTransform[0][2], shadowTransform[1][2], shadowTransform[2][2]))';
    return chunk
        .replace('vec3 surfacePosition = worldPosition;', `vec3 surfacePosition = worldPosition;\nfloat shadowTexel = ${texel};`)
        .replace('surfacePosition = surfacePosition + normal * shadowParams.y;', 'surfacePosition = surfacePosition + normal * (shadowTexel * 1.5);')
        .replace('positionInShadowSpace.z = saturate(positionInShadowSpace.z) - 0.0001;', `positionInShadowSpace.z = saturate(positionInShadowSpace.z) - shadowTexel * 0.5 * ${depth};`);
};

/**
 * The island and the sea floor around it, raised from the heightfield in chunks, and beyond them a
 * deep ocean floor out to the horizon.
 */
export class NoonTerrain extends Script {
    static scriptName = 'noonTerrain';

    initialize() {
        const island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const { heights, origin, spacing } = island;
        const n = HEIGHT_SAMPLES;

        const material = new StandardMaterial();
        material.name = 'island-terrain';
        material.useMetalness = true;
        material.metalness = 0;
        // (a white specular color, so the shader can turn the sand's reflection up where it is wet)
        material.useMetalnessSpecularColor = true;
        material.specular = new Color(1, 1, 1);
        // (the canopy's shade: set, the ao map switches ambient occlusion on, and the terrain's
        // shader works out the occlusion from the jungle's crowns above each point)
        material.aoMap = island.canopyMap;
        setChunks(material, { ...terrainChunks, lightFunctionShadowPS: nearShadowGLSL(device) });
        material.update();
        this.material = material;

        // Normals from the whole heightfield, so the chunks meet without a seam
        const normals = new Float32Array(n * n * 3);
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                const hl = heights[j * n + Math.max(i - 1, 0)];
                const hr = heights[j * n + Math.min(i + 1, n - 1)];
                const hd = heights[Math.max(j - 1, 0) * n + i];
                const hu = heights[Math.min(j + 1, n - 1) * n + i];
                const nx = hl - hr;
                const ny = 2 * spacing;
                const nz = hd - hu;
                const len = Math.hypot(nx, ny, nz);
                const k = (j * n + i) * 3;
                normals[k] = nx / len;
                normals[k + 1] = ny / len;
                normals[k + 2] = nz / len;
            }
        }

        const cells = (n - 1) / TERRAIN_CHUNKS;
        const meshInstances = [];
        for (let cz = 0; cz < TERRAIN_CHUNKS; cz++) {
            for (let cx = 0; cx < TERRAIN_CHUNKS; cx++) {
                const side = cells + 1;
                const positions = new Float32Array(side * side * 3);
                const chunkNormals = new Float32Array(side * side * 3);
                for (let j = 0; j < side; j++) {
                    for (let i = 0; i < side; i++) {
                        const gi = cx * cells + i;
                        const gj = cz * cells + j;
                        const k = (j * side + i) * 3;
                        positions[k] = origin + gi * spacing;
                        positions[k + 1] = heights[gj * n + gi];
                        positions[k + 2] = origin + gj * spacing;
                        const g = (gj * n + gi) * 3;
                        chunkNormals[k] = normals[g];
                        chunkNormals[k + 1] = normals[g + 1];
                        chunkNormals[k + 2] = normals[g + 2];
                    }
                }
                const indices = new Uint16Array(cells * cells * 6);
                let o = 0;
                for (let j = 0; j < cells; j++) {
                    for (let i = 0; i < cells; i++) {
                        const k00 = j * side + i;
                        const k10 = k00 + 1;
                        const k01 = k00 + side;
                        const k11 = k01 + 1;
                        // split along the same diagonal heightAt interpolates across
                        indices[o++] = k00;
                        indices[o++] = k11;
                        indices[o++] = k10;
                        indices[o++] = k00;
                        indices[o++] = k01;
                        indices[o++] = k11;
                    }
                }
                meshInstances.push(new MeshInstance(buildMesh(device, { positions, normals: chunkNormals, indices }), material));
            }
        }

        // The ocean floor beyond the terrain, out to the horizon, and a skirt at its far edge
        // rising to just under the surface, so no view through the water escapes to the sky
        const ring = [];
        const ringIndices = [];
        const segments = 64;
        const radii = [WORLD_SIZE * 0.46, 1500, 4000, 21000, 21500];
        const levels = [OCEAN_FLOOR - 0.4, OCEAN_FLOOR - 0.4, OCEAN_FLOOR - 0.4, OCEAN_FLOOR - 0.4, -0.6];
        for (let r = 0; r < radii.length; r++) {
            for (let s = 0; s < segments; s++) {
                const a = (s / segments) * Math.PI * 2;
                ring.push(Math.cos(a) * radii[r], levels[r], Math.sin(a) * radii[r]);
            }
        }
        for (let r = 0; r < radii.length - 1; r++) {
            for (let s = 0; s < segments; s++) {
                const a = r * segments + s;
                const b = r * segments + ((s + 1) % segments);
                const c = a + segments;
                const d = b + segments;
                ringIndices.push(a, b, c, b, d, c);
            }
        }
        const ringNormals = [];
        for (let i = 0; i < ring.length / 3; i++) {
            ringNormals.push(0, 1, 0);
        }
        // 48 m down, it shows through the water only as a trace of blue, too faint for any of the
        // terrain's detail: it takes the light, the water and the air as the terrain does, but
        // only the color the deep floor averages out to
        const deepMaterial = islandMaterial({
            name: 'island-ocean-floor',
            diffuse: new Color(0.61, 0.54, 0.43).gamma(),
            gloss: 0.25
        });
        const deep = new MeshInstance(buildMesh(device, { positions: ring, normals: ringNormals, indices: ringIndices }), deepMaterial);
        meshInstances.push(deep);

        this.entity.addComponent('render', {
            meshInstances,
            castShadows: true,
            receiveShadows: true
        });
        // only the land and the shallows cast shadows worth drawing; the deep and the ocean
        // floor beyond it do not
        meshInstances.forEach((mi) => {
            mi.castShadow = mi !== deep && mi.mesh.aabb.getMax().y > -12;
        });
        // (and nothing stands over the ocean floor to shade it)
        deep.receiveShadow = false;
        this.app.fire('noon:built', this.entity);
    }
}

// ---------------------------------------------------------------------------------------------
// The sea
// ---------------------------------------------------------------------------------------------

/** The water's grid: rings around the eye, each this much farther apart than the last. */
const WATER_SEGMENTS = 256;
const WATER_RINGS = 176;
const WATER_INNER = 0.3;
const WATER_GROWTH = 0.048;

/**
 * The strip along the reef the breakers stand up in (see REEF_BAND) is cut into this many pieces,
 * so the ones out of view are left undrawn, and each is drawn as fine as its distance needs: its
 * grids, finest first, each for pieces nearer than its reach, in meters: how many columns of points
 * a piece has along the reef, and how far apart its rows lie across the strip where they crowd,
 * about the top of the breaker. A grid any finer than a few pixels a cell would only shade its
 * pixels over and over, so its rows ride in with the breaker, and away from it, out to sea or in
 * over the flat, where the water lies flat, they open out: each this much wider apart than the
 * last for every meter from the top, on the breaker's back and in front of it, up to the widest
 * (or twice the closest, for the coarsest grids).
 */
const BAND_PIECES = 64;
const BAND_LODS = [
    { reach: 45, columns: 36, rows: 0.3 },
    { reach: 150, columns: 12, rows: 0.9 },
    { reach: 400, columns: 6, rows: 2.4 },
    { reach: Infinity, columns: 3, rows: 6 }
];
const BAND_ROWS = { back: 0.25, front: 0.12, widest: 6 };

/** The breakers' spray: how far apart its columns stand along the reef, and its rows up them. */
const SPRAY_GRID = { along: 2, rows: 5 };

/**
 * Builds the strip's pieces at one of its grids (see BAND_LODS): each a run of the reef, its
 * points in columns across it, each carrying its bearing, how far it is from its neighbors, and
 * how far in from where the rows crowd it lies, which the shader lays it at (see
 * islandBreakerFocus). Where a piece meets one drawn at another grid, their edges bend differently
 * over a breaker, so each piece hangs a skirt under its two ends to hide the crack: points that
 * carry their spacing negated, which the shader drops by BAND_SKIRT.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The graphics device.
 * @param {{ columns: number, rows: number }} grid - The grid.
 * @returns {Mesh[]} The pieces.
 */
const buildReefBand = (device, grid) => {
    const { outside, inside } = REEF_BAND;
    // the rows, out from where they crowd to either side, far enough to reach the strip's edges
    // wherever that is
    const out = (growth) => {
        const offsets = [];
        for (let x = 0; x < outside + inside;) {
            x += Math.min(grid.rows + growth * x, Math.max(BAND_ROWS.widest, grid.rows * 2));
            offsets.push(x);
        }
        return offsets;
    };
    const offsets = [...out(BAND_ROWS.back).reverse().map(x => -x), 0, ...out(BAND_ROWS.front)];
    const n = offsets.length;
    const gaps = offsets.map((x, i) => Math.max(x - (offsets[i - 1] ?? x), (offsets[i + 1] ?? x) - x));
    const columns = grid.columns * BAND_PIECES;
    const meshes = [];
    for (let p = 0; p < BAND_PIECES; p++) {
        const positions = [];
        const min = new Vec3(Infinity, SEA_LEVEL - 1.5, Infinity);
        const max = new Vec3(-Infinity, SEA_LEVEL + 2.5, -Infinity);
        const column = (c, skirt) => {
            const angle = ((p * grid.columns + c) / columns) * Math.PI * 2;
            const radius = breakRadius(angle);
            const along = (Math.PI * 2 * radius) / columns;
            for (let r = 0; r < n; r++) {
                const spacing = Math.max(gaps[r], along);
                positions.push(angle, skirt ? -spacing : spacing, offsets[r]);
            }
            for (const behind of [-outside, inside]) {
                const x = Math.cos(angle) * (radius - behind);
                const z = Math.sin(angle) * (radius - behind);
                min.x = Math.min(min.x, x);
                min.z = Math.min(min.z, z);
                max.x = Math.max(max.x, x);
                max.z = Math.max(max.z, z);
            }
        };
        for (let c = 0; c <= grid.columns; c++) column(c, false);
        column(0, true);
        column(grid.columns, true);
        const indices = [];
        const quads = (a0, b0) => {
            for (let r = 0; r < n - 1; r++) {
                const a = a0 + r;
                const d = b0 + r;
                indices.push(a, d, a + 1, a + 1, d, d + 1);
            }
        };
        for (let c = 0; c < grid.columns; c++) quads(c * n, (c + 1) * n);
        const skirts = (grid.columns + 1) * n;
        quads(skirts, 0);
        quads(grid.columns * n, skirts + n);
        const mesh = new Mesh(device);
        mesh.setPositions(new Float32Array(positions));
        mesh.setIndices(new Uint32Array(indices));
        mesh.update();
        const box = new BoundingBox();
        box.setMinMax(min, max);
        mesh.aabb = box;
        meshes.push(mesh);
    }
    return meshes;
};

/**
 * Builds the pieces of the breakers' spray, each over the same run of the reef as the strip's (see
 * sprayVertexGLSL): its points carry their bearing and how far up the spray they stand, and the
 * shader puts them where the spray is.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The graphics device.
 * @returns {Mesh[]} The pieces.
 */
const buildSpray = (device) => {
    const columns = Math.round(Math.PI * 2 * breakRadius(0) / SPRAY_GRID.along / BAND_PIECES) * BAND_PIECES;
    const perPiece = columns / BAND_PIECES;
    const rows = SPRAY_GRID.rows;
    const meshes = [];
    for (let p = 0; p < BAND_PIECES; p++) {
        const positions = [];
        const min = new Vec3(Infinity, SEA_LEVEL - 1, Infinity);
        const max = new Vec3(-Infinity, SEA_LEVEL + 6, -Infinity);
        for (let c = 0; c <= perPiece; c++) {
            const angle = ((p * perPiece + c) / columns) * Math.PI * 2;
            for (let r = 0; r < rows; r++) {
                positions.push(angle, r / (rows - 1), 0);
            }
            // (the spray runs in from the break as far as the white water)
            for (const behind of [0, REEF_BAND.inside]) {
                const radius = breakRadius(angle) - behind;
                const x = Math.cos(angle) * radius;
                const z = Math.sin(angle) * radius;
                min.x = Math.min(min.x, x);
                min.z = Math.min(min.z, z);
                max.x = Math.max(max.x, x);
                max.z = Math.max(max.z, z);
            }
        }
        const indices = [];
        for (let c = 0; c < perPiece; c++) {
            for (let r = 0; r < rows - 1; r++) {
                const a = c * rows + r;
                const b = a + 1;
                const d = a + rows;
                const e = d + 1;
                indices.push(a, d, b, b, d, e);
            }
        }
        const mesh = new Mesh(device);
        mesh.setPositions(new Float32Array(positions));
        mesh.setIndices(new Uint32Array(indices));
        mesh.update();
        const box = new BoundingBox();
        box.setMinMax(min, max);
        mesh.aabb = box;
        meshes.push(mesh);
    }
    return meshes;
};

/**
 * The sea's surface: a polar grid around the camera, out past the horizon, which the waves move,
 * drawn with a shader of its own over everything beneath it, which shows through it.
 */
export class NoonWater extends Script {
    static scriptName = 'noonWater';

    /**
     * The camera the water follows.
     *
     * @attribute
     * @type {EntityType}
     */
    camera = null;

    initialize() {
        const device = this.app.graphicsDevice;

        const positions = [0, WATER_INNER, 0];
        for (let r = 1; r <= WATER_RINGS; r++) {
            const radius = WATER_INNER * (Math.pow(1 + WATER_GROWTH, r) - 1) / WATER_GROWTH;
            const footprint = Math.max(WATER_INNER + WATER_GROWTH * radius, (Math.PI * 2 * radius) / WATER_SEGMENTS);
            for (let s = 0; s < WATER_SEGMENTS; s++) {
                const a = (s / WATER_SEGMENTS) * Math.PI * 2;
                positions.push(Math.cos(a) * radius, footprint, Math.sin(a) * radius);
            }
        }
        const indices = [];
        for (let s = 0; s < WATER_SEGMENTS; s++) {
            indices.push(0, 1 + ((s + 1) % WATER_SEGMENTS), 1 + s);
        }
        for (let r = 0; r < WATER_RINGS - 1; r++) {
            const base = 1 + r * WATER_SEGMENTS;
            for (let s = 0; s < WATER_SEGMENTS; s++) {
                const a = base + s;
                const b = base + ((s + 1) % WATER_SEGMENTS);
                const c = a + WATER_SEGMENTS;
                const d = b + WATER_SEGMENTS;
                indices.push(a, b, c, b, d, c);
            }
        }
        const mesh = new Mesh(device);
        mesh.setPositions(new Float32Array(positions));
        mesh.setIndices(new Uint32Array(indices));
        mesh.update();
        mesh.aabb = new BoundingBox(new Vec3(0, 0, 0), new Vec3(30000, 10, 30000));

        // The water is drawn with the transparent things, over the scene beneath it: it adds its
        // own light and lets a share of what is under it show through (premultiplied by that
        // share). Seen through, one stretch of it would show another behind it, a wave's back
        // behind its crest, or the hanging skirts of the strip's pieces, or the sea where the strip
        // overlaps it: so it is drawn twice, first its depth alone, then shaded only where it is
        // the nearest water, and only once there (where two stretches cross, far off, the depth
        // cannot tell them apart; the stencil keeps the first)
        const makeMaterial = (band, depth) => {
            const material = new ShaderMaterial({
                uniqueName: `NoonWater${band ? 'Band' : ''}${depth ? 'Depth' : ''}`,
                vertexGLSL: waterVertexGLSL,
                fragmentGLSL: waterFragmentGLSL,
                attributes: {
                    vertex_position: SEMANTIC_POSITION
                }
            });
            material.shaderLanguage = SHADERLANGUAGE_GLSL;
            if (band) {
                material.setDefine('ISLAND_BAND', true);
            }
            if (depth) {
                material.setDefine('ISLAND_DEPTH', true);
                material.redWrite = material.greenWrite = material.blueWrite = material.alphaWrite = false;
            } else {
                material.blendType = BLEND_PREMULTIPLIED;
                material.depthWrite = false;
                material.stencilFront = material.stencilBack = new StencilParameters({
                    func: FUNC_EQUAL,
                    ref: 0,
                    zpass: STENCILOP_INCREMENT,
                    readMask: 1,
                    writeMask: 1
                });
            }
            material.cull = CULLFACE_NONE;
            material.update();
            return material;
        };
        // (the depth first: the transparent things are drawn farthest first, and the water first
        // of them, so whatever floats over it is drawn over it)
        const drawTwice = (piece, shaded, depth) => [[depth, 2e9], [shaded, 1e9]].map(([material, order]) => {
            const meshInstance = new MeshInstance(piece, material);
            meshInstance.calculateSortDistance = () => order;
            return meshInstance;
        });
        this._materials = [makeMaterial(false, false), makeMaterial(false, true)];
        const sea = drawTwice(mesh, ...this._materials);
        sea.forEach((meshInstance) => {
            meshInstance.cull = false;
        });
        // and the strip along the reef, with the breakers in it: each piece at each of its grids,
        // the one its distance needs shown each frame (see postUpdate)
        const bandMaterials = [makeMaterial(true, false), makeMaterial(true, true)];
        this._band = BAND_LODS.map(grid => buildReefBand(device, grid).map(piece => drawTwice(piece, ...bandMaterials)));
        const band = this._band.flat(2);
        // and the spray the breakers throw up, drawn over the water, see through
        const sprayMaterial = new ShaderMaterial({
            uniqueName: 'NoonSpray',
            vertexGLSL: sprayVertexGLSL,
            fragmentGLSL: sprayFragmentGLSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION
            }
        });
        sprayMaterial.shaderLanguage = SHADERLANGUAGE_GLSL;
        sprayMaterial.blendType = BLEND_NORMAL;
        sprayMaterial.depthWrite = false;
        sprayMaterial.cull = CULLFACE_NONE;
        sprayMaterial.update();
        const spray = buildSpray(device).map((piece) => {
            const sprayMi = new MeshInstance(piece, sprayMaterial);
            sprayMi.calculateSortDistance = () => 1e8;
            return sprayMi;
        });
        this.entity.addComponent('render', {
            meshInstances: [...sea, ...band, ...spray],
            castShadows: false,
            receiveShadows: false
        });
        this._center = [0, 0];
        this.app.fire('noon:built', this.entity);
    }

    postUpdate() {
        const eye = this.camera.getPosition();
        this._center[0] = eye.x;
        this._center[1] = eye.z;
        for (const material of this._materials) {
            material.setParameter('waterCenter', this._center);
        }
        // each of the strip's pieces at the grid its distance needs
        const height = eye.y - SEA_LEVEL;
        for (let p = 0; p < BAND_PIECES; p++) {
            const box = this._band[0][p][0].mesh.aabb;
            const dx = Math.max(Math.abs(eye.x - box.center.x) - box.halfExtents.x, 0);
            const dz = Math.max(Math.abs(eye.z - box.center.z) - box.halfExtents.z, 0);
            const distance = Math.sqrt(dx * dx + dz * dz + height * height);
            const lod = BAND_LODS.findIndex(grid => distance < grid.reach);
            for (let l = 0; l < BAND_LODS.length; l++) {
                for (const meshInstance of this._band[l][p]) {
                    meshInstance.visible = l === lod;
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The reef
// ---------------------------------------------------------------------------------------------

/**
 * How far from the eye the corals are drawn, in meters: they shrink away into the sea floor over
 * the last two fifths of it, and beyond, the reef is the sea floor's color.
 */
const CORAL_REACH = 250;

/** How far from the eye the big corals cast shadows, in meters: they grow in over the last fifth. */
const CORAL_SHADOWS = 100;

/** Beyond this many meters from the eye, through the water, the corals are drawn coarse. */
const CORAL_DETAIL = 40;

/** The sides of the squares of the reef the corals are batched by, in meters. */
const CORAL_CELL = 24;

/**
 * Each kind of coral: how big it grows, how tall for its size, the tints its colonies come in, how
 * far its foot spreads for its size, how much of the sky it hides from the sand at its foot, how
 * far its lobes stand out of its mesh (see coralChunks), and for the small ones, how far from the
 * eye they are drawn, if less than CORAL_REACH. Living coral is brown, ochre, olive and
 * mauve, a few colonies cream or pale pink, and neighbors differ, so a coral head is a patchwork;
 * it is the water over it that turns it blue-green, never its own color.
 */
const CORAL_KINDS = {
    brain: { size: [0.6, 1.6], height: 0.4, foot: 0.5, hides: 0.65, relief: 0.5, tints: [[1, 1, 1], [0.85, 1.0, 0.7], [1.15, 0.8, 0.75], [1.45, 1.38, 1.3], [1.0, 0.8, 1.0]] },
    branching: { size: [0.7, 1.8], height: 0.75, foot: 0.45, hides: 0.45, relief: 0.25, tints: [[1, 1, 1], [1.2, 1.0, 0.7], [0.95, 0.9, 1.3], [1.2, 0.85, 1.0], [0.9, 0.95, 0.7]] },
    table: { size: [0.8, 2.2], height: 0.42, foot: 0.5, hides: 0.55, relief: 0.3, tints: [[1, 1, 1], [1.2, 1.15, 1.05], [0.9, 0.82, 0.75], [0.95, 0.88, 1.05]] },
    finger: { size: [0.6, 1.3], height: 0.55, foot: 0.45, hides: 0.5, relief: 0.4, tints: [[1, 1, 1], [1.15, 1.0, 1.0], [0.9, 0.95, 0.78]] },
    boulder: { size: [0.8, 2.6], height: 0.45, foot: 0.55, hides: 0.7, relief: 1, tints: [[1, 1, 1], [1.15, 0.85, 0.7], [1.4, 1.32, 1.1], [1.05, 0.88, 1.0], [0.9, 1.0, 0.75]] },
    fan: { size: [0.6, 1.4], height: 1.1, foot: 0.15, hides: 0.25, tints: [[1, 1, 1], [1.1, 0.7, 0.5], [0.9, 0.8, 1.1]] },
    soft: { size: [0.6, 1.2], height: 1.0, foot: 0.3, hides: 0.35, tints: [[1, 1, 1], [1.1, 1.05, 0.7], [0.85, 0.8, 1.1], [1.15, 0.85, 0.7]] },
    anemone: { size: [0.8, 1.4], height: 0.35, foot: 0.4, hides: 0.4, reach: 150, tints: [[1, 1, 1], [1.1, 0.85, 0.8]] },
    urchin: { size: [0.8, 1.3], height: 0.25, foot: 0.35, hides: 0.4, reach: 90, tints: [[1, 1, 1]] },
    star: { size: [0.7, 1.2], height: 0.05, foot: 0.4, hides: 0.2, reach: 60, tints: [[0.15, 0.35, 1.0], [1.0, 0.35, 0.1], [0.95, 0.15, 0.12], [1.0, 0.7, 0.2]] }
};

/** Which kinds grow where: on the shallow crest and flats, on the slopes, in the deep, on sand. */
const CORAL_ZONES = {
    crest: { branching: 30, finger: 14, brain: 14, boulder: 14, table: 12, urchin: 10, anemone: 3, soft: 3 },
    slope: { table: 18, brain: 14, boulder: 20, branching: 14, fan: 11, soft: 12, anemone: 4, urchin: 7 },
    deep: { fan: 26, boulder: 24, table: 14, soft: 20, brain: 16 },
    sand: { star: 55, urchin: 30, boulder: 15 }
};

/**
 * How much of the sea floor at a point the reef covers, 0 to 1: the flats behind the reef's crest,
 * and the shelf off the beaches either side of the jetty's cove, in the shallows; the fore reef,
 * down its slope into the deep; both in patches; and the coral heads, all over.
 *
 * @param {object} island - The island.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number} depth - How deep the water is there.
 * @returns {number} The cover.
 */
const reefCover = (() => {
    const sea = new Float32Array(4);
    return (island, x, z, depth) => {
        sampleSea(island, x, z, sea);
        const shore = sea[2];
        const cove = Math.acos(math.clamp((x * JETTY.dirX + z * JETTY.dirZ) / Math.hypot(x, z), -1, 1));
        const shelf = (1 - Math.exp(-((cove / 0.32) ** 2))) * math.smoothstep(14, 30, shore) * math.smoothstep(2.4, 1.6, depth);
        const flats = Math.max(math.smoothstep(55, 85, shore) * math.smoothstep(3.2, 1.6, depth), shelf);
        const fore = math.smoothstep(0.35, 0.7, sea[0]) * math.smoothstep(0.2, 1.2, depth) * (1 - math.smoothstep(16, 30, depth));
        const patchy = 0.45 + 0.55 * math.smoothstep(-0.25, 0.35, fbm(x / 23, z / 23, 3));
        let head = 0;
        for (const b of BOMMIES) {
            // (one well clear of the point is passed over without its distance worked out exactly)
            const bx = x - b.x;
            const bz = z - b.z;
            if (bx * bx + bz * bz > 3 * b.radius * b.radius) continue;
            const d = Math.hypot(bx, bz) / b.radius;
            if (d < 1.7) head = Math.max(head, 1 - math.smoothstep(1.1, 1.7, d));
        }
        return Math.max(Math.max(flats, fore) * patchy, head * 0.95);
    };
})();

/**
 * The reef: tens of thousands of corals, sea fans, soft corals, anemones, urchins and sea stars,
 * grown on the reef's crest and flats, down its fore slope and over the coral heads in the
 * lagoon, with a few stars and urchins out on the sand. Each kind is drawn in instanced batches by
 * squares of the reef, like the plants: only those in view and near the eye, and coarse further
 * off.
 */
export class NoonReef extends Script {
    static scriptName = 'noonReef';

    /**
     * How many colonies to grow.
     *
     * @attribute
     * @range [0, 80000]
     */
    count = 40000;

    initialize() {
        const island = getIsland(this.app);
        this.island = island;
        const device = this.app.graphicsDevice;
        const rng = random(808);
        const shapes = buildCorals(rng);
        const fanTexture = canvasTexture(device, paintFan(), 'sea-fan', true, false);

        // The instances' layout: a matrix and a tint
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR11, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR14, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR15, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_FLOAT32 }
        ]);

        // Grow the colonies
        const colonies = {};
        for (const kind in CORAL_KINDS) {
            colonies[kind] = [];
        }
        const normal = [0, 1, 0];
        const pickKind = (zone) => {
            const weights = CORAL_ZONES[zone];
            let total = 0;
            for (const k in weights) total += weights[k];
            let r = rng() * total;
            for (const k in weights) {
                r -= weights[k];
                if (r <= 0) return k;
            }
            return Object.keys(weights)[0];
        };
        let grown = 0;
        let attempts = 0;
        // the coral heads first, crowded with colonies, then the reef
        const headSpots = [];
        for (const b of BOMMIES) {
            const count = Math.round(b.radius * b.radius * 4.2);
            for (let i = 0; i < count; i++) {
                const a = rng() * Math.PI * 2;
                const d = Math.sqrt(rng()) * b.radius * 1.45;
                headSpots.push([b.x + Math.cos(a) * d, b.z + Math.sin(a) * d]);
            }
        }
        while (grown < this.count && attempts++ < this.count * 25) {
            let x;
            let z;
            if (headSpots.length) {
                [x, z] = headSpots.pop();
            } else {
                const angle = rng() * Math.PI * 2;
                const r = shoreRadius(angle) + 15 + Math.pow(rng(), 0.8) * 330;
                x = Math.cos(angle) * r;
                z = Math.sin(angle) * r;
            }
            const floor = island.heightAt(x, z);
            const depth = SEA_LEVEL - floor;
            if (depth < 0.45 || depth > 26) continue;
            const reef = reefCover(island, x, z, depth);
            let zone;
            if (rng() < reef) {
                zone = depth < 2.2 ? 'crest' : depth < 9 ? 'slope' : 'deep';
            } else if (rng() < 0.012 && depth < 5) {
                zone = 'sand';
            } else {
                continue;
            }
            const kind = pickKind(zone);
            const info = CORAL_KINDS[kind];
            // never breaking the surface
            let size = info.size[0] + rng() * (info.size[1] - info.size[0]);
            size = Math.min(size, (depth - 0.25) / info.height);
            if (size < 0.3) continue;
            island.normalAt(x, z, normal);
            const tilt = kind === 'fan' || kind === 'soft' ? 0.15 : 0.6;
            const up = new Vec3(normal[0] * tilt, 1, normal[2] * tilt).normalize();
            const rot = new Quat().setFromAxisAngle(new Vec3().cross(Vec3.UP, up).normalize(), Math.acos(math.clamp(up.y, -1, 1)) * math.RAD_TO_DEG);
            if (!isFinite(rot.w) || up.y > 0.9999) rot.set(0, 0, 0, 1);
            rot.mul(new Quat().setFromEulerAngles(0, rng() * 360, 0));
            const tall = size * (0.8 + rng() * 0.4);
            const m = new Mat4().setTRS(new Vec3(x, floor - 0.04 * size, z), rot, new Vec3(size, tall, size));
            const tint = info.tints[Math.floor(rng() * info.tints.length)];
            const v = 0.85 + rng() * 0.3;
            colonies[kind].push({ matrix: m, tint: [tint[0] * v, tint[1] * v, tint[2] * v, 1] });
            // its shade on the sand about its foot, out about as far as it stands tall
            addContact(island, x, z, size * info.foot, 0.15 + 0.8 * tall * info.height, info.hides);
            grown++;
        }

        // Each kind in batches by squares of the reef; all but the fans share their shaders, as
        // what differs between the kinds are uniforms (see coralChunks)
        const sways = { fan: [1.1, 0.12, 0.3], soft: [1.0, 0.1, 0.6], anemone: [0.35, 0.05, 1] };
        const chunks = { plain: coralChunks(false, CORAL_DETAIL), textured: coralChunks(true, CORAL_DETAIL) };
        const meshInstances = [];
        const quiet = [];
        for (const kind in colonies) {
            const list = colonies[kind];
            if (!list.length) continue;
            const textured = kind === 'fan';
            const reach = CORAL_KINDS[kind].reach ?? CORAL_REACH;
            // the big colonies throw shade on the sand; the small ones' shadows are not worth drawing
            const casts = ['table', 'boulder', 'brain'].includes(kind);
            // (the ao map switches ambient occlusion on, for the shade low among the colonies)
            const material = islandMaterial({
                name: `coral-${kind}`,
                diffuseVertexColor: !textured,
                gloss: kind === 'urchin' ? 0.6 : 0.3,
                aoMap: island.canopyMap,
                ...(textured ? {
                    diffuseMap: fanTexture,
                    opacityMap: fanTexture,
                    opacityMapChannel: 'a',
                    alphaTest: 0.4,
                    alphaToCoverage: true,
                    cull: CULLFACE_NONE
                } : {})
            }, textured ? chunks.textured : chunks.plain);
            // a material with an attribute of its own maps the instance's matrix itself
            material.setAttribute('instance_line1', SEMANTIC_ATTR11);
            material.setAttribute('instance_line2', SEMANTIC_ATTR12);
            material.setAttribute('instance_line3', SEMANTIC_ATTR14);
            material.setAttribute('instance_line4', SEMANTIC_ATTR15);
            material.setAttribute('instance_color', SEMANTIC_ATTR13);
            material.setParameter('swayParams', sways[kind] ?? [1, 0, 0]);
            material.setParameter('coralReach', [reach, casts ? CORAL_SHADOWS : reach]);
            material.setParameter('coralRelief', CORAL_KINDS[kind].relief ?? 0);
            material.setParameter('coralDetailSide', 0);
            material.update();

            const coarse = shapes.coarse[kind];
            const batches = instanceBatches(device, buildMesh(device, shapes.full[kind]), material, list.map(c => c.matrix), {
                cell: CORAL_CELL,
                farthest: reach,
                coarse: coarse ? buildMesh(device, coarse) : null,
                detail: CORAL_DETAIL,
                eachCopy: true,
                shadows: casts ? CORAL_SHADOWS : Infinity,
                tints: list.map(c => c.tint),
                format
            });
            meshInstances.push(...batches);
            if (!casts) quiet.push(...batches);
        }
        addBatches(this.entity, meshInstances);
        for (const mi of quiet) {
            mi.castShadow = false;
        }
        this.app.fire('noon:built', this.entity);
    }
}

// ---------------------------------------------------------------------------------------------
// The fish
// ---------------------------------------------------------------------------------------------

/**
 * The reef's fish, by species, all of them fish of a high volcanic island's reef in the middle of
 * the Pacific: how long they grow, in meters; their shape (see buildFish); their colors, gamma
 * encoded, their back, belly and fins and their markings; their pattern (see fishChunks); where
 * their eye is, a share of their length back from the nose and its height, and how big it is;
 * how silver their flanks, how glossy their bodies and fins, and how spotted; how iridescent
 * their flanks and fins, and how thick the film that makes their colors, and how far that varies
 * over them, in nanometers (see fishChunks); how often their
 * tails beat a second and how far they sweep; how hard they head into the current when still,
 * and how near the floor they come; and how far from the eye they are drawn, and cast shadows,
 * the small fish nearer than the big ones and the schools.
 */
const FISH_SPECIES = {
    // blue-green chromis, in clouds over the coral
    chromis: {
        length: [0.075, 0.1],
        shape: { depth: 0.42, width: 0.16, peak: 0.38, peduncle: 0.22, tail: 0.22, span: 1, fork: 0.8, dorsal: [0.3, 0.85, 0.35], anal: [0.55, 0.88, 0.3] },
        back: [0.42, 0.72, 0.7], belly: [0.7, 0.86, 0.84], fins: [0.55, 0.78, 0.78], mark: [0, 0, 0], pattern: [0, 0, 0, 0],
        eye: [0.1, 0.06, 0.032], shine: [0.4, 0.8, 0.5, 0], sheen: [0.9, 0.4, 278, 16], swim: [5.5, 0.09], habit: [0.25, 0.35], reach: 40, shadows: 20
    },
    // convict tangs, grazing the flats in shoals, six thin black bars on white
    convict: {
        length: [0.14, 0.2],
        shape: { depth: 0.55, width: 0.12, peak: 0.4, peduncle: 0.15, tail: 0.17, span: 1, fork: 0.25, dorsal: [0.25, 0.92, 0.2], anal: [0.45, 0.92, 0.18] },
        back: [0.72, 0.76, 0.62], belly: [0.9, 0.91, 0.86], fins: [0.82, 0.83, 0.74], mark: [0.05, 0.05, 0.06], pattern: [1, 0.125, 0.24, 0.115],
        eye: [0.13, 0.08, 0.028], shine: [0.15, 0.6, 0.4, 0], sheen: [0.45, 0.1, 270, 18], swim: [3.5, 0.09], habit: [0, 0.12], reach: 45, shadows: 25
    },
    // yellow tangs, about the coral heads
    yellow: {
        length: [0.15, 0.2],
        shape: { depth: 0.62, width: 0.1, peak: 0.38, peduncle: 0.15, tail: 0.17, span: 0.9, fork: 0.05, dorsal: [0.22, 0.92, 0.35], anal: [0.42, 0.92, 0.3] },
        back: [1, 0.7, 0.03], belly: [1, 0.76, 0.12], fins: [1, 0.68, 0.03], mark: [0, 0, 0], pattern: [0, 0, 0, 0],
        eye: [0.14, 0.09, 0.028], shine: [0, 0.55, 0.4, 0], sheen: [0.2, 0, 195, 15], swim: [3, 0.08], habit: [0, 0.2], reach: 55, shadows: 25
    },
    // sergeant majors, hanging about the jetty's piles, five black bars, yellow over the back
    sergeant: {
        length: [0.13, 0.17],
        shape: { depth: 0.5, width: 0.15, peak: 0.38, peduncle: 0.2, tail: 0.2, span: 0.95, fork: 0.6, dorsal: [0.25, 0.85, 0.22], anal: [0.55, 0.87, 0.22] },
        back: [0.9, 0.78, 0.28], belly: [0.86, 0.88, 0.86], fins: [0.66, 0.68, 0.62], mark: [0.05, 0.06, 0.07], pattern: [1, 0.12, 0.375, 0.2],
        eye: [0.11, 0.07, 0.032], shine: [0.35, 0.7, 0.4, 0], sheen: [0.5, 0.1, 270, 18], swim: [4, 0.1], habit: [0.15, 0.4], reach: 45, shadows: 25
    },
    // bigeye scad, in tight schools of hundreds over the sand, silver, a yellow line along them
    scad: {
        length: [0.18, 0.24],
        shape: { depth: 0.26, width: 0.13, peak: 0.42, peduncle: 0.12, tail: 0.2, span: 1.1, fork: 0.95, dorsal: [0.3, 0.8, 0.2], anal: [0.55, 0.82, 0.15] },
        back: [0.16, 0.3, 0.36], belly: [0.84, 0.86, 0.88], fins: [0.5, 0.52, 0.45], mark: [0.85, 0.74, 0.3], pattern: [2, 0.62, 0.05, 0.15],
        eye: [0.08, 0.035, 0.04], shine: [0.85, 0.85, 0.5, 0], sheen: [0.85, 0.2, 270, 18], swim: [4.5, 0.07], habit: [0, 0.6], reach: 75, shadows: 35
    },
    // bluefin trevally, hunting the lagoon in small packs, silver, spotted, their fins electric blue
    trevally: {
        length: [0.45, 0.65],
        shape: { depth: 0.36, width: 0.13, peak: 0.38, peduncle: 0.08, tail: 0.2, span: 1, fork: 1, dorsal: [0.32, 0.85, 0.22], anal: [0.55, 0.85, 0.18] },
        back: [0.32, 0.4, 0.46], belly: [0.8, 0.82, 0.84], fins: [0.15, 0.45, 0.85], mark: [0, 0, 0], pattern: [0, 0, 0, 0],
        eye: [0.08, 0.05, 0.025], shine: [0.7, 0.8, 0.5, 0.6], sheen: [0.8, 0.6, 270, 18], swim: [2.6, 0.065], habit: [0, 0.5], reach: 70, shadows: 35
    },
    // raccoon butterflyfish, in pairs about the coral heads, a black mask through their eyes
    butterfly: {
        length: [0.14, 0.18],
        shape: { depth: 0.62, width: 0.09, peak: 0.42, peduncle: 0.18, tail: 0.15, span: 0.8, fork: 0, dorsal: [0.25, 0.92, 0.3], anal: [0.45, 0.92, 0.28] },
        back: [1, 0.64, 0.1], belly: [1, 0.74, 0.28], fins: [1, 0.68, 0.14], mark: [0.05, 0.04, 0.05], pattern: [3, 0, 0, 0],
        eye: [0.13, 0.08, 0.025], shine: [0, 0.55, 0.4, 0], sheen: [0.2, 0, 195, 15], swim: [3, 0.07], habit: [0, 0.2], reach: 45, shadows: 22
    }
};

/** How many floats each fish takes in its species' instance buffer: four vec4s (see fishChunks). */
const FISH_STRIDE = 16;

/**
 * The reef's fish, in groups that keep to their own haunts: clouds of chromis over the coral
 * heads, with pairs of butterflyfish and shoals of yellow tangs about them; shoals of convict tangs
 * grazing the flats; sergeant majors under the jetty; tight schools of bigeye scad over the sand;
 * and packs of trevally roaming the lagoon. How they swim is worked out on the GPU (see
 * fishChunks): each fish is a few numbers, set once, and the fish move without the CPU. Each
 * species is one instanced draw of the groups near the eye, which this script picks.
 */
export class NoonFish extends Script {
    static scriptName = 'noonFish';

    /**
     * The camera: the groups near it are drawn.
     *
     * @attribute
     * @type {EntityType}
     */
    camera = null;

    initialize() {
        const island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const rng = random(5150);
        const depthAt = (x, z) => SEA_LEVEL - island.heightAt(x, z);

        // The groups
        this.groups = [];
        /**
         * Adds a group, if its lead can roam its haunt in water deep enough for it, roaming less
         * if not.
         *
         * @param {string} species - Its species.
         * @param {number} count - How many fish.
         * @param {object} ways - How it swims: the middle of its haunt, x and z; how far its lead
         * roams; how fast; how high above the floor and how far under the surface at least it
         * keeps; whether its fish keep their places in its own frame, as a school's do; how far
         * they spread about it, across, up and along; how far behind its lead the last of them
         * follows, in seconds; and how far and how fast each strays from its place.
         */
        const addGroup = (species, count, { x, z, roam, speed, height, top = 0.35, school = false, spread, lag = 0, stray, strayRate }) => {
            // water enough that its fish keep under the surface and still clear the floor (those
            // that swim high just come up under the surface over the shallows)
            const need = top + Math.min(height, 0.6);
            const reach = Math.max(spread[0], spread[2]) + stray;
            for (let tries = 0; tries < 4; tries++, roam *= 0.6) {
                // the lead's loop, sampled round, and the water about each point of it
                let ok = true;
                for (let k = 0; k < 160 && ok; k++) {
                    const u = k * 0.47;
                    const lx = x + roam * 0.74 * (Math.sin(u) + 0.35 * Math.sin(2.3 * u + 1.7));
                    const lz = z + roam * 0.74 * (Math.cos(0.83 * u) + 0.35 * Math.cos(1.9 * u + 0.4));
                    ok = depthAt(lx, lz) > need && depthAt(lx + reach, lz) > need * 0.6 && depthAt(lx - reach, lz) > need * 0.6 &&
                        depthAt(lx, lz + reach) > need * 0.6 && depthAt(lx, lz - reach) > need * 0.6;
                }
                if (!ok) continue;
                const info = FISH_SPECIES[species];
                const data = new Float32Array(count * FISH_STRIDE);
                const clock = rng() * 100;
                for (let i = 0; i < count; i++) {
                    const o = i * FISH_STRIDE;
                    // a place in the group: spread through an oval about its middle, and for a
                    // school, back along the lead's way by how far behind it the fish follows
                    let px;
                    let pz;
                    do {
                        px = rng() * 2 - 1;
                        pz = rng() * 2 - 1;
                    } while (px * px + pz * pz > 1);
                    data.set([x, roam, z, clock], o);
                    data.set([speed, height, top, school ? 1 : 0], o + 4);
                    data.set([px * spread[0], (rng() * 2 - 1) * spread[1], pz * spread[2], rng() * lag], o + 8);
                    const size = info.length[0] + rng() * (info.length[1] - info.length[0]);
                    data.set([size, stray * (0.6 + rng() * 0.8), strayRate * (0.7 + rng() * 0.6), rng() * 60], o + 12);
                }
                this.groups.push({ species, count, data, x, z, radius: roam + reach + (school ? lag * speed : 0), near: false });
                return;
            }
        };

        // About the coral heads: chromis over the coral in clouds of their own, here and there
        // on each head, butterflyfish in pairs, and yellow tangs
        for (const b of BOMMIES) {
            const clouds = 3 + Math.floor(b.radius / 3);
            for (let i = 0; i < clouds; i++) {
                const a = rng() * Math.PI * 2;
                const d = Math.sqrt(rng()) * b.radius;
                addGroup('chromis', 15 + Math.floor(rng() * 16), {
                    x: b.x + Math.cos(a) * d, z: b.z + Math.sin(a) * d, roam: 0.3, speed: 0.05,
                    height: 1.1, top: 0.25, spread: [0.7, 0.25, 0.7], stray: 0.25, strayRate: 0.8
                });
            }
            // (the head by the jetty has every kind, for the view from it)
            const jetty = b === BOMMIES[BOMMIES.length - 1];
            if (jetty || rng() < 0.75) {
                addGroup('butterfly', 2, {
                    x: b.x, z: b.z, roam: b.radius * 1.1, speed: 0.15, height: 0.6, top: 0.3,
                    school: true, spread: [0.35, 0.1, 0.2], lag: 0.8, stray: 0.15, strayRate: 0.5
                });
            }
            if (jetty || rng() < 0.5) {
                addGroup('yellow', 8 + Math.floor(rng() * 9), {
                    x: b.x, z: b.z, roam: b.radius * (jetty ? 0.8 : 1.3), speed: 0.22, height: 0.5, top: 0.3,
                    spread: [1.2, 0.3, 1.2], lag: 2, stray: 0.4, strayRate: 0.45
                });
            }
        }

        // Convict tangs on the flats, where the coral grows in the shallows, and two shoals beside
        // the jetty, in view of it
        const flats = (count) => {
            for (let n = 0, tries = 0; n < count && tries < 4000; tries++) {
                const angle = rng() * Math.PI * 2;
                const r = shoreRadius(angle) + 15 + rng() * 200;
                const x = Math.cos(angle) * r;
                const z = Math.sin(angle) * r;
                const depth = depthAt(x, z);
                if (depth > 0.9 && depth < 2.6 && reefCover(island, x, z, depth) > 0.5) {
                    addGroup('convict', 20 + Math.floor(rng() * 20), {
                        x, z, roam: 10 + rng() * 6, speed: 0.3, height: 0.3, top: 0.3,
                        spread: [1.6, 0.25, 1.6], lag: 2, stray: 0.4, strayRate: 0.5
                    });
                    n++;
                }
            }
        };
        flats(14);
        for (const [along, across, count] of [[34, -14, 32], [38, -7, 40]]) {
            const [x, z] = onJetty(along, across);
            addGroup('convict', count, {
                x, z, roam: 6, speed: 0.3, height: 0.3, top: 0.3,
                spread: [1.6, 0.25, 1.6], lag: 2, stray: 0.4, strayRate: 0.5
            });
        }

        // Sergeant majors in the jetty's shade, about its piles
        for (const along of [30, 44, 58]) {
            const [x, z] = onJetty(along, 0);
            addGroup('sergeant', 25 + Math.floor(rng() * 15), {
                x, z, roam: 4, speed: 0.12, height: 0.8, top: 0.4,
                spread: [1.8, 0.45, 1.8], lag: 2, stray: 0.4, strayRate: 0.5
            });
        }

        // Bigeye scad schooling off the jetty's head, and out in the lagoon
        const schools = [onJetty(JETTY.length + 8, -12)];
        for (let tries = 0; schools.length < 3 && tries < 2000; tries++) {
            const angle = rng() * Math.PI * 2;
            const r = shoreRadius(angle) + 40 + rng() * 180;
            const x = Math.cos(angle) * r;
            const z = Math.sin(angle) * r;
            if (depthAt(x, z) > 4) schools.push([x, z]);
        }
        for (const [x, z] of schools) {
            addGroup('scad', 140 + Math.floor(rng() * 80), {
                x, z, roam: 14, speed: 0.55, height: 1.1, top: 0.5, school: true,
                spread: [1.3, 0.5, 0.3], lag: 5, stray: 0.12, strayRate: 0.8
            });
        }

        // Trevally hunting the lagoon, one pack off the jetty
        const packs = [onJetty(JETTY.length - 10, 16)];
        for (let tries = 0; packs.length < 5 && tries < 2000; tries++) {
            const angle = rng() * Math.PI * 2;
            const r = shoreRadius(angle) + 30 + rng() * 200;
            const x = Math.cos(angle) * r;
            const z = Math.sin(angle) * r;
            const depth = depthAt(x, z);
            if (depth > 2 && depth < 8) packs.push([x, z]);
        }
        for (const [x, z] of packs) {
            addGroup('trevally', 3 + Math.floor(rng() * 4), {
                x, z, roam: 30, speed: 1.1, height: 0.8, top: 0.4, school: true,
                spread: [1.8, 0.5, 0.8], lag: 2.5, stray: 0.4, strayRate: 0.5
            });
        }

        // One draw a species, of whichever of its groups are near the eye
        // (iridescent: the film's own strength and thickness are the fish's, see fishChunks; it is
        // guanine, the platelets in their skin)
        const material = islandMaterial({
            name: 'fish', diffuseVertexColor: true, vertexColorGamma: false,
            useIridescence: true, iridescence: 1, iridescenceRefractionIndex: 1.83
        }, fishChunks());
        material.setAttribute('fishHaunt', SEMANTIC_ATTR11);
        material.setAttribute('fishWays', SEMANTIC_ATTR12);
        material.setAttribute('fishPlace', SEMANTIC_ATTR13);
        material.setAttribute('fishOwn', SEMANTIC_ATTR14);
        material.update();
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR11, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR14, components: 4, type: TYPE_FLOAT32 }
        ]);
        const color = c => linear(new Color(...c), 1, [0, 0, 0]);
        this.species = [];
        for (const name in FISH_SPECIES) {
            const info = FISH_SPECIES[name];
            const groups = this.groups.filter(g => g.species === name);
            const total = groups.reduce((n, g) => n + g.count, 0);
            if (!total) continue;
            const data = new Float32Array(total * FISH_STRIDE);
            const vb = new VertexBuffer(device, format, total, { usage: BUFFER_DYNAMIC, data });
            const mi = new MeshInstance(buildMesh(device, buildFish(info.shape)), material);
            mi.setInstancing(vb, true);
            mi.instancingCount = 0;
            mi.visible = false;
            mi.setParameter('fishBack', color(info.back));
            mi.setParameter('fishBelly', color(info.belly));
            mi.setParameter('fishFins', color(info.fins));
            mi.setParameter('fishMark', color(info.mark));
            mi.setParameter('fishPattern', info.pattern);
            mi.setParameter('fishEye', [...info.eye, 0]);
            mi.setParameter('fishShine', info.shine);
            mi.setParameter('fishSheen', info.sheen);
            mi.setParameter('fishSwim', [...info.swim, info.reach, info.shadows]);
            mi.setParameter('fishHabit', [...info.habit, 0, 0]);
            this.species.push({ info, groups, vb, mi, data, aabb: new BoundingBox() });
        }
        this.entity.addComponent('render', { meshInstances: this.species.map(s => s.mi), castShadows: true, receiveShadows: true });
        nearDraws.push(...this.species.map(s => s.mi));
        this.app.fire('noon:built', this.entity);
    }

    postUpdate() {
        // (after the camera has moved, so a cut in the demo finds its fish in the same frame)
        const eye = this.camera.getPosition();
        for (const species of this.species) {
            // a group is near while any of it is within reach, and stays so until 10 m beyond,
            // so one on the edge is not packed in and out as the eye moves about
            let changed = false;
            for (const g of species.groups) {
                const d = Math.hypot(g.x - eye.x, g.z - eye.z) - g.radius;
                const near = d < species.info.reach + (g.near ? 10 : 0);
                if (near !== g.near) {
                    g.near = near;
                    changed = true;
                }
            }
            if (changed) {
                this._pack(species);
            }
        }
    }

    /**
     * Packs the groups of a species that are near the eye into its instance buffer, and bounds them.
     *
     * @param {object} species - The species.
     * @private
     */
    _pack(species) {
        const { data, aabb, mi } = species;
        let n = 0;
        const min = new Vec3(Infinity, -30, Infinity);
        const max = new Vec3(-Infinity, SEA_LEVEL, -Infinity);
        for (const g of species.groups) {
            if (!g.near) continue;
            data.set(g.data, n * FISH_STRIDE);
            n += g.count;
            min.x = Math.min(min.x, g.x - g.radius);
            min.z = Math.min(min.z, g.z - g.radius);
            max.x = Math.max(max.x, g.x + g.radius);
            max.z = Math.max(max.z, g.z + g.radius);
        }
        species.vb.setData(data.buffer);
        mi.instancingCount = n;
        mi.visible = n > 0;
        if (n > 0) {
            aabb.setMinMax(min, max);
            mi.setCustomAabb(aabb);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The birds
// ---------------------------------------------------------------------------------------------

/**
 * The island's birds, the seabirds of a Pacific high island: how wide their wings span, in meters;
 * their shape and colors, linear (see buildBird), and a frigatebird's red throat and white breast;
 * how they beat their wings: beats a second, how far their arms beat either way and about what
 * angle, in degrees, and the share of a beat that is the downstroke; how far behind the arm the
 * hand beats, in beats, how far the hand beats, in degrees, how far it sweeps back on the upstroke,
 * and the share of the time they flap at all; their wings' shape gliding, the arms' angle up, the
 * hands' from the arms, the arms' sweep back and the hands', in degrees; their tails, how far
 * spread flying straight and at most, a share of their spread at rest, how much more a turn
 * spreads them, a second per radian, and how far their streamers wave and sag, shares of their
 * span; the sunlight through their wings and tails, and how glossy they are; and how far off they
 * are drawn, and cast shadows, and how far above the ground, the crowns and the sea they keep.
 */
const BIRD_SPECIES = {
    // great frigatebirds, soaring for minutes without a beat, black, their long wings crooked
    frigate: {
        span: [2.05, 2.3],
        shape: {
            body: [0.22, 0.034, 0.38, 0.85], head: 0.6, bill: [0.06, 0.016, 0.009, 0],
            wing: [[0, -0.045, 0.085], [0.12, -0.05, 0.088], [0.28, -0.052, 0.075], [0.45, -0.042, 0.055], [0.62, -0.032, 0.04], [0.78, -0.022, 0.027], [0.9, -0.013, 0.015], [1, -0.002, 0.004]],
            wrist: 0.28, camber: 0.06, tail: [0.21, 0.018, 0.05, 0.25], eye: [0.007, 0]
        },
        colors: {
            back: [0.022, 0.019, 0.018], belly: [0.02, 0.018, 0.017], bill: [0.16, 0.16, 0.17], eye: [0.005, 0.005, 0.005],
            wing: [0.022, 0.019, 0.017], under: [0.017, 0.015, 0.014], tail: [0.02, 0.018, 0.017],
            bar: { color: [0.06, 0.045, 0.033], from: 0.08, to: 0.3, front: 0.3, rear: 0.7 }
        },
        throat: [0.55, 0.035, 0.02], breast: [0.62, 0.61, 0.58],
        flap: [2, 32, 2, 0.55], stroke: [0.08, 40, 25, 0.08], glide: [9, -16, -14, 30],
        tail: [0.35, 1.4, 2.5, 0, 0], glow: [0.009, 0.0055, 0.0035], gloss: 0.45,
        reach: 3000, shadows: 0, clearance: 25
    },
    // white terns, in pairs about the palms, white all over, their wings translucent
    tern: {
        span: [0.76, 0.8],
        shape: {
            body: [0.24, 0.042, 0.4, 0.9], head: 0.85, bill: [0.06, 0.016, 0, 0.012],
            wing: [[0, -0.05, 0.1], [0.15, -0.055, 0.1], [0.33, -0.058, 0.085], [0.5, -0.05, 0.065], [0.68, -0.04, 0.045], [0.84, -0.026, 0.026], [1, -0.004, 0.004]],
            wrist: 0.33, camber: 0.07, tail: [0.15, 0.022, 0.045, 0.75], eye: [0.016, 0]
        },
        colors: {
            back: [0.7, 0.71, 0.7], belly: [0.76, 0.77, 0.76], bill: [0.01, 0.012, 0.016], eye: [0.004, 0.004, 0.005],
            wing: [0.66, 0.67, 0.67], under: [0.72, 0.73, 0.72], tail: [0.7, 0.71, 0.7]
        },
        flap: [3.2, 34, 6, 0.55], stroke: [0.09, 46, 28, 0.8], glide: [6, -5, -6, 18],
        tail: [0.85, 1.4, 0.6, 0, 0], glow: [0.035, 0.035, 0.033], gloss: 0.3,
        reach: 600, shadows: 60, clearance: 6
    },
    // brown noddies, in flocks low over the lagoon and the reef, a pale cap on dark brown
    noddy: {
        span: [0.78, 0.86],
        shape: {
            body: [0.25, 0.042, 0.4, 0.9], head: 0.85, bill: [0.06, 0.014, 0.002, 0],
            wing: [[0, -0.048, 0.1], [0.15, -0.054, 0.1], [0.32, -0.056, 0.082], [0.5, -0.048, 0.062], [0.68, -0.038, 0.044], [0.84, -0.025, 0.026], [1, -0.004, 0.004]],
            wrist: 0.32, camber: 0.07, tail: [0.2, 0.02, 0.035, 1.45], eye: [0.012, 0]
        },
        colors: {
            back: [0.05, 0.036, 0.026], belly: [0.055, 0.04, 0.03], cap: [0.42, 0.42, 0.43], bill: [0.008, 0.008, 0.009], eye: [0.004, 0.004, 0.004],
            wing: [0.045, 0.032, 0.024], under: [0.05, 0.037, 0.028], tail: [0.03, 0.022, 0.017],
            tip: { from: 0.55, chord: 1, top: [0.022, 0.017, 0.014], bottom: [0.03, 0.023, 0.018] }
        },
        flap: [3, 28, 2, 0.55], stroke: [0.08, 36, 22, 0.6], glide: [3, -10, -8, 22],
        tail: [1, 1.25, 0.4, 0, 0], glow: [0.012, 0.008, 0.005], gloss: 0.35,
        reach: 500, shadows: 60, clearance: 1.2
    },
    // white-tailed tropicbirds, circling before the cliffs of the mountain's crown, white, black
    // at their wingtips and across their arms, trailing two long streamers
    tropicbird: {
        span: [0.9, 0.95],
        shape: {
            body: [0.27, 0.052, 0.4, 0.95], head: 0.8, bill: [0.055, 0.02, 0.004, 0],
            wing: [[0, -0.055, 0.11], [0.15, -0.06, 0.11], [0.33, -0.062, 0.095], [0.5, -0.054, 0.075], [0.68, -0.044, 0.054], [0.84, -0.03, 0.032], [1, -0.006, 0.006]],
            wrist: 0.33, camber: 0.07, tail: [0.12, 0.02, 0.04, 1.4], streamers: 0.42, eye: [0.012, 0.03]
        },
        colors: {
            back: [0.72, 0.72, 0.7], belly: [0.76, 0.76, 0.74], bill: [0.85, 0.35, 0.03], eye: [0.006, 0.006, 0.007],
            wing: [0.72, 0.72, 0.7], under: [0.76, 0.76, 0.74], tail: [0.74, 0.74, 0.72],
            tip: { from: 0.62, chord: 0.55, top: [0.014, 0.014, 0.015], bottom: [0.12, 0.12, 0.12] },
            bar: { color: [0.014, 0.014, 0.015], from: 0.05, to: 0.32, front: 0.35, rear: 0.75 }
        },
        flap: [4.2, 30, 4, 0.5], stroke: [0.07, 38, 20, 1], glide: [4, -6, -6, 16],
        tail: [1, 1.2, 0.5, 0.018, 0.03], glow: [0.035, 0.035, 0.033], gloss: 0.3,
        reach: 1500, shadows: 0, clearance: 18
    }
};

/** How many floats each bird takes in its species' instance buffer: four vec4s (see birdChunks). */
const BIRD_STRIDE = 16;

/**
 * The island's birds: great frigatebirds soaring high over the mountain and lower over the cove,
 * pairs of white terns about the palms along the beaches, flocks of brown noddies low over the
 * lagoon and the reef, and tropicbirds circling the mountain's crown. How they fly is worked out on
 * the GPU (see birdChunks): each bird is a few numbers, set once, and the birds fly without the
 * CPU. Each species is one instanced draw.
 */
export class NoonBirds extends Script {
    static scriptName = 'noonBirds';

    initialize() {
        const island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const rng = random(7310);
        const deg = Math.PI / 180;
        const flocks = { frigate: [], tern: [], noddy: [], tropicbird: [] };

        /**
         * Adds a flock, or a lone bird, flying above the ground by its species' clearance at
         * least wherever its haunt takes it.
         *
         * @param {string} species - Its species.
         * @param {number} count - How many birds.
         * @param {object} ways - How it flies: the middle of its haunt, x and z; how high above
         * the sea; how fast; how wide the circles it soars in, negative for clockwise; how far its
         * haunt's middle roams, and how fast; how far it rises and falls; how far its birds spread
         * about its lead, across, up and along; and how far behind the lead they follow, in seconds.
         */
        const addFlock = (species, count, { x, z, height, speed, circle = 0, roam = 0, drift = 0, swing = 0, spread = [0, 0, 0], lag = 0 }) => {
            const info = BIRD_SPECIES[species];
            const clock = rng() * 100;
            // the haunt's highest ground, from its middle's loop and its circles about that
            let ground = SEA_LEVEL;
            const reach = Math.abs(circle) + Math.max(spread[0], spread[2]);
            for (let k = 0; k < 240; k++) {
                const u = k * 0.37;
                const lx = x + roam * 0.74 * (Math.sin(u) + 0.35 * Math.sin(2.3 * u + 1.7));
                const lz = z + roam * 0.74 * (Math.cos(0.83 * u) + 0.35 * Math.cos(1.9 * u + 0.4));
                for (let a = 0; a < 8; a++) {
                    const angle = a * Math.PI / 4;
                    ground = Math.max(ground, island.heightAt(lx + Math.cos(angle) * reach, lz + Math.sin(angle) * reach));
                }
            }
            const base = Math.max(height, ground + info.clearance + swing);
            const data = new Float32Array(count * BIRD_STRIDE);
            for (let i = 0; i < count; i++) {
                const o = i * BIRD_STRIDE;
                const span = info.span[0] + rng() * (info.span[1] - info.span[0]);
                data.set([x, z, base, clock], o);
                data.set([speed * (0.95 + rng() * 0.1), circle, roam, swing], o + 4);
                data.set([(rng() * 2 - 1) * spread[0], (rng() * 2 - 1) * spread[1], (rng() * 2 - 1) * spread[2], rng() * lag], o + 8);
                data.set([span, rng(), species === 'frigate' && rng() < 0.45 ? 1 : 0, drift], o + 12);
            }
            const r = roam * 1.3 + reach + 6;
            flocks[species].push({ data, count, min: [x - r, SEA_LEVEL, z - r], max: [x + r, base + swing + Math.max(spread[1], 0) + 45, z + r] });
        };
        const at = ([x, z]) => ({ x, z });

        // Frigatebirds: a kettle high over the mountain, each bird circling at its own height;
        // lower ones over the lagoon and the reef; and some hanging over the jungle behind the
        // cove, in the sky above it from the jetty
        for (let i = 0; i < 8; i++) {
            addFlock('frigate', 1, {
                x: 10 + (rng() * 2 - 1) * 40, z: -15 + (rng() * 2 - 1) * 50, height: 185 + rng() * 120,
                speed: 9 + rng(), circle: (rng() < 0.5 ? -1 : 1) * (30 + rng() * 25), roam: 50, drift: 1.2, swing: 15
            });
        }
        for (const angle of [2.55, 2.75, 2.9, 3.05, 3.25, 3.45, 0.2, 0.45, 5.6]) {
            addFlock('frigate', 1, {
                ...at(onShore(angle, -30 - rng() * 60)), height: 45 + rng() * 60,
                speed: 8.5 + rng(), circle: (rng() < 0.5 ? -1 : 1) * (25 + rng() * 20), roam: 40, drift: 1, swing: 10
            });
        }
        for (const angle of [2.7, 2.82, 2.95, 3.08]) {
            addFlock('frigate', 1, {
                ...at(onShore(angle, 25 + rng() * 40)), height: 60 + rng() * 30,
                speed: 8.5 + rng(), circle: (rng() < 0.5 ? -1 : 1) * (20 + rng() * 15), roam: 30, drift: 1, swing: 8
            });
        }

        // White terns in pairs along the beaches by the jetty, over the sand and the shallows
        // before the palms, and over the palms' crowns
        for (const angle of [2.62, 2.78, 2.98, 3.12, 3.28, 3.46, 3.74]) {
            addFlock('tern', 2, {
                ...at(onShore(angle, -8 - rng() * 6)), height: 7 + rng() * 6,
                speed: 6.5, roam: 14 + rng() * 6, drift: 6.5, swing: 3, spread: [0.7, 0.3, 0.6], lag: 0.6
            });
        }
        for (const [angle, inland] of [[3.12, 3], [2.9, 25]]) {
            addFlock('tern', 2, {
                ...at(onShore(angle, inland)), height: 24 + rng() * 6,
                speed: 6.5, roam: 12, drift: 6.5, swing: 3, spread: [0.7, 0.3, 0.6], lag: 0.6
            });
        }

        // Brown noddies wheeling low over the lagoon off the jetty, over the reef by the breakers,
        // and out beyond the reef to the west
        const noddies = [
            onJetty(JETTY.length + 14, -14),
            [Math.cos(0.3) * (breakRadius(0.3) - 25), Math.sin(0.3) * (breakRadius(0.3) - 25)],
            [Math.cos(2.7) * 380, Math.sin(2.7) * 380],
            onShore(3.4, -90)
        ];
        for (const [x, z] of noddies) {
            addFlock('noddy', 12 + Math.floor(rng() * 8), {
                x, z, height: 3.5, speed: 9, circle: (rng() < 0.5 ? -1 : 1) * 14, roam: 30, drift: 2.5, swing: 1.5,
                spread: [7, 1.5, 7], lag: 1.5
            });
        }

        // Tropicbirds circling before the cliffs of the mountain's crown
        for (let i = 0; i < 4; i++) {
            addFlock('tropicbird', 1, {
                x: -15 + (rng() * 2 - 1) * 15, z: -15 + (rng() * 2 - 1) * 30, height: 120 + rng() * 25,
                speed: 8.5, circle: (rng() < 0.5 ? -1 : 1) * (30 + rng() * 15), roam: 20, drift: 1, swing: 8
            });
        }

        // One draw a species, of all its birds
        const material = islandMaterial({ name: 'bird', diffuseVertexColor: true, vertexColorGamma: false }, birdChunks());
        material.setAttribute('birdHaunt', SEMANTIC_ATTR11);
        material.setAttribute('birdWays', SEMANTIC_ATTR12);
        material.setAttribute('birdPlace', SEMANTIC_ATTR13);
        material.setAttribute('birdOwn', SEMANTIC_ATTR14);
        material.setAttribute('birdPart', SEMANTIC_ATTR10);
        material.update();
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR11, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR14, components: 4, type: TYPE_FLOAT32 }
        ]);
        const meshInstances = [];
        const bounds = [];
        const shadeless = [];
        for (const name in BIRD_SPECIES) {
            const info = BIRD_SPECIES[name];
            const groups = flocks[name];
            const total = groups.reduce((n, g) => n + g.count, 0);
            if (!total) continue;
            const data = new Float32Array(total * BIRD_STRIDE);
            const min = new Vec3(Infinity, Infinity, Infinity);
            const max = new Vec3(-Infinity, -Infinity, -Infinity);
            let n = 0;
            for (const g of groups) {
                data.set(g.data, n * BIRD_STRIDE);
                n += g.count;
                min.min(new Vec3(...g.min));
                max.max(new Vec3(...g.max));
            }
            const vb = new VertexBuffer(device, format, total, { data });
            const geo = buildBird(info.shape, info.colors, !!info.throat);
            const mesh = buildMesh(device, geo, [[SEMANTIC_ATTR10, geo.parts, 4]]);
            const mi = new MeshInstance(mesh, material);
            mi.setInstancing(vb, true);
            mi.instancingCount = total;
            const aabb = new BoundingBox();
            aabb.setMinMax(min, max);
            bounds.push(aabb);
            if (!info.shadows) shadeless.push(mi);
            const { shape } = info;
            const shoulder = shape.body[1] * shape.body[3] * 0.8;
            const [glideArm, glideHand, glideArmSweep, glideHandSweep] = info.glide;
            mi.setParameter('birdFlap', [info.flap[0], info.flap[1] * deg, info.flap[2] * deg, info.flap[3]]);
            mi.setParameter('birdStroke', [info.stroke[0], info.stroke[1] * deg, info.stroke[2] * deg, info.stroke[3]]);
            mi.setParameter('birdGlide', [glideArm * deg, glideHand * deg, glideArmSweep * deg, glideHandSweep * deg]);
            mi.setParameter('birdFrame', [shoulder, shoulder + shape.wrist * (0.5 - shoulder), shape.body[1] * 0.3, info.tail[2]]);
            mi.setParameter('birdTail', [info.tail[0], info.tail[1], info.tail[3], info.tail[4]]);
            mi.setParameter('birdReach', [info.reach, info.shadows, info.clearance, 0]);
            const wing = info.colors.wing;
            mi.setParameter('birdLook', [...info.glow, info.gloss]);
            mi.setParameter('birdShade', (wing[0] + wing[1] + wing[2]) / 3);
            mi.setParameter('birdThroat', info.throat ?? [0, 0, 0]);
            mi.setParameter('birdBreast', info.breast ?? [0, 0, 0]);
            meshInstances.push(mi);
        }
        // (all added as casters, as a layer only keeps those that cast when added; then those that
        // fly too high for their shadows to be seen are told not to; and bounded after, as the
        // render component clears their bounds)
        this.entity.addComponent('render', { meshInstances, castShadows: true, receiveShadows: true });
        meshInstances.forEach((mi, i) => mi.setCustomAabb(bounds[i]));
        for (const mi of shadeless) {
            mi.castShadows = false;
        }
        nearDraws.push(...meshInstances);
        this.app.fire('noon:built', this.entity);
    }
}

// ---------------------------------------------------------------------------------------------
// The plants
// ---------------------------------------------------------------------------------------------

/**
 * The sides of the squares of ground the palms and the jungle's trees are batched by. Small
 * enough that each of the sun's shadow cascades, a column of light a few tens of meters across
 * near the eye, draws only the trees in it, rather than every tree on the island four times.
 */
const PALM_CELL = 40;
const TREE_CELL = 60;

/**
 * Beyond this many meters from the eye, the palms are drawn with their coarse meshes, where a
 * trunk is a few pixels wide.
 */
const FAR_DETAIL = 100;

/**
 * Beyond this many meters from the eye, the jungle's trees' trunks and limbs are drawn coarse,
 * and beyond the second, their crowns and the bushes, which stand out from the forest as rounded
 * masses until they are a few pixels to a leaf card.
 */
const TREE_DETAIL = 60;
const CROWN_DETAIL = 90;

/**
 * The batches drawn only so far from the eye, or coarse beyond some distance, with the bounds
 * their distance is measured to, and where the eye was when they were last chosen.
 */
const reachBatches = [];
const chosenFrom = new Vec3(Infinity, Infinity, Infinity);

/**
 * Shows the batches the eye is near enough to draw, at the detail it needs, and hides the rest,
 * and lets those that cast shadows only so far off cast them. The eye's camera and the sun's
 * shadow cameras then cull what is shown by its bounds, so the shadows draw what the eye draws. A
 * batch's distance is the eye's to the nearest of its copies, at the least. Once a frame, and only
 * once the eye has moved.
 *
 * @param {Vec3} eye - Where the eye is.
 */
const chooseBatches = (eye) => {
    if (chosenFrom.distance(eye) < 0.25) return;
    chosenFrom.copy(eye);
    const nearest = new Vec3();
    for (const { min, max, near, far, detail, reach, shadows, eachCopy } of reachBatches) {
        nearest.set(math.clamp(eye.x, min.x, max.x), math.clamp(eye.y, min.y, max.y), math.clamp(eye.z, min.z, max.z));
        const d = nearest.distance(eye);
        near.visible = d < Math.min(detail, reach);
        if (far) {
            // where each copy picks its own mesh, both draw while any copy might be on either side
            const farthest = eachCopy ? Math.hypot(Math.max(eye.x - min.x, max.x - eye.x), Math.max(eye.y - min.y, max.y - eye.y), Math.max(eye.z - min.z, max.z - eye.z)) : d;
            far.visible = farthest >= detail && d < reach;
        }
        if (shadows !== null) {
            near.castShadows = d < shadows;
            if (far) far.castShadows = d < shadows;
        }
    }
};

/** The draws, besides the batches above, made only once the eye is near them: the fish. */
const nearDraws = [];

/**
 * Starts compiling the shaders some draws need, without waiting for any of them: each one's in the
 * camera's main pass, and in the sun's shadows if it ever casts one. The browser compiles them in
 * the background, several at once, while the island is still being built, rather than one after
 * another as the first frame meets them, which takes seconds on a first visit. The engine has no
 * call for this, so each draw is asked for its shaders as the engine's renderers ask for them (see
 * renderForwardPrepareMaterials and submitCasters there), which compiles each the first time.
 *
 * @param {import('playcanvas').AppBase} app - The app.
 * @param {import('playcanvas').RenderPassForward} scenePass - The camera frame's pass that draws
 * the scene.
 * @param {import('playcanvas').Light} sun - The sun's light.
 * @param {import('playcanvas').Layer} layer - The layer the draws are in.
 * @param {MeshInstance[]} meshInstances - The draws.
 * @param {Set<string>} started - The kinds of draw already started, which are passed over.
 */
const compileShaders = (app, scenePass, sun, layer, meshInstances, started) => {
    const { scene, renderer } = app;
    const { cameraComponent } = scenePass;
    const camera = cameraComponent.camera;
    const clustered = scene.clusteredLightingEnabled;
    const lights = layer.getLightList(clustered);
    const view = renderer.getViewUniformFormat(clustered, lights);
    const shadowRenderer = renderer.shadowRenderer;
    shadowRenderer.initViewUniformFormat();
    const shadowPass = shadowRenderer.getShadowPass(sun);
    const shadowParams = sun.getRenderData(camera, 0).shadowCamera.shaderParams;
    // the camera as the scene pass draws with it: linear, untoned (the camera frame tone maps the
    // scene as it composes it), with its textures of the scene, in the camera's fog
    const { gammaCorrection, toneMapping } = cameraComponent;
    const params = camera.shaderParams;
    const { sceneTextures } = params;
    cameraComponent.gammaCorrection = scenePass.gammaCorrection ?? gammaCorrection;
    cameraComponent.toneMapping = scenePass.toneMapping ?? toneMapping;
    params.sceneTextures = scenePass.sceneTextures ?? sceneTextures;
    params.fog = (camera.fogParams ?? scene.fog).type;
    const forward = camera.shaderPassInfo?.index ?? SHADER_FORWARD;
    for (const mi of meshInstances) {
        // (draws of one material, and with the same streams, use the same shaders)
        const kind = `${mi.material.id}/${mi._shaderDefs}`;
        if (!started.has(`${layer.id}/${kind}`)) {
            started.add(`${layer.id}/${kind}`);
            mi.getShaderInstance(forward, lights, scene, params, view);
        }
        if (mi.castShadows && !started.has(`shadow/${kind}`)) {
            started.add(`shadow/${kind}`);
            // (a shadow is drawn with no lights, which this layer's list stands in for: they
            // make no difference to a shadow's shader)
            mi.getShaderInstance(shadowPass, lights, scene, shadowParams, shadowRenderer.viewUniformFormat);
        }
    }
    cameraComponent.gammaCorrection = gammaCorrection;
    cameraComponent.toneMapping = toneMapping;
    params.sceneTextures = sceneTextures;
};

/**
 * Compiles the shaders of everything drawn only once the eye is near it, which would otherwise
 * compile as the demo first cuts to it, a stall of up to half a second on a first visit. One of
 * each kind of batch, and each near draw, is shown, casting shadows if it ever does, and drawn
 * wherever it lies (in view or not) in a render of its own before the first frame, which then
 * draws over it.
 *
 * @param {import('playcanvas').AppBase} app - The app.
 * @param {Vec3} eye - Where the eye is.
 */
const warmShaders = (app, eye) => {
    // the first frame's choice first, so the throwaway render's own choosing leaves this be
    chooseBatches(eye);
    const kinds = new Map();
    const add = (mi, casts) => {
        const key = `${mi.material.id}/${mi.mesh.id}`;
        const prior = kinds.get(key);
        if (!prior || mi.instancingCount < prior.mi.instancingCount) {
            kinds.set(key, { mi, casts: casts || !!prior?.casts });
        }
    };
    for (const { near, far, shadows } of reachBatches) {
        add(near, shadows !== null || near.castShadows);
        if (far) add(far, shadows !== null || far.castShadows);
    }
    for (const mi of nearDraws) add(mi, mi.castShadows);
    const shown = [...kinds.values()].map(({ mi, casts }) => {
        const was = { mi, visible: mi.visible, castShadows: mi.castShadows, cull: mi.cull, count: mi.instancingCount };
        mi.visible = true;
        mi.castShadows = casts;
        mi.cull = false;
        mi.instancingCount = Math.max(mi.instancingCount, 1);
        return was;
    });
    app.render();
    for (const { mi, visible, castShadows, cull, count } of shown) {
        mi.visible = visible;
        mi.castShadows = castShadows;
        mi.cull = cull;
        mi.instancingCount = count;
    }
};

/** Each batch's bounds, kept for addBatches to give back after its render component clears them. */
const batchBounds = new WeakMap();

/**
 * Adds a render component that draws batches from instanceBatches, and gives the batches back
 * their own bounds, which the component replaces with its own (none) as it takes them.
 *
 * @param {Entity} entity - The entity to draw them.
 * @param {MeshInstance[]} meshInstances - The batches.
 */
const addBatches = (entity, meshInstances) => {
    entity.addComponent('render', { meshInstances, castShadows: true, receiveShadows: true });
    for (const mi of meshInstances) {
        mi.setCustomAabb(batchBounds.get(mi) ?? null);
    }
};

/**
 * Draws many copies of one mesh with hardware instancing, in batches by quarter of the island, or
 * by squares of the ground, so a batch out of view of the eye, or of a cascade of the sun's
 * shadows, is culled. A batch out of reach of the eye is hidden from both, and given a coarse
 * mesh, a batch draws it in both once every copy is far enough off: chooseBatches decides.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @param {Mesh} mesh - The mesh.
 * @param {StandardMaterial} material - Its material.
 * @param {Mat4[]} transforms - Where each copy goes.
 * @param {object} [options] - Options.
 * @param {number} [options.cell] - Batch by squares of the ground this many meters a side.
 * @param {number} [options.farthest] - Skip a batch whose every copy is farther than this from
 * the eye, or 0 to draw it at any distance.
 * @param {Mesh} [options.coarse] - The mesh to draw far off instead.
 * @param {number} [options.detail] - How far off, in meters.
 * @param {boolean} [options.eachCopy] - Whether the material picks the mesh for each copy by its
 * own distance (as the corals' does, by coralDetailSide), rather than the batch for all of them.
 * @param {number} [options.shadows] - How far from the eye a batch casts shadows, in meters, if
 * not as far as it is drawn.
 * @param {number[][]} [options.tints] - A tint for each copy, after its matrix in the format.
 * @param {VertexFormat} [options.format] - The copies' format, if not the engine's own.
 * @returns {MeshInstance[]} The batches.
 */
const instanceBatches = (device, mesh, material, transforms, { cell = 0, farthest = 0, coarse = null, detail = FAR_DETAIL, eachCopy = false, shadows = Infinity, tints = null, format = null } = {}) => {
    const groups = new Map();
    const t = new Vec3();
    transforms.forEach((m, i) => {
        m.getTranslation(t);
        const key = cell ? `${Math.floor(t.x / cell)},${Math.floor(t.z / cell)}` : (t.x > 0 ? 1 : 0) + (t.z > 0 ? 2 : 0);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(i);
    });
    const stride = tints ? 20 : 16;
    const batches = [];
    const copy = new BoundingBox();
    for (const list of groups.values()) {
        const data = new Float32Array(list.length * stride);
        // the batch's bounds hold every copy, with a meter to spare for the wind's sway
        const aabb = new BoundingBox();
        list.forEach((index, i) => {
            const m = transforms[index];
            data.set(m.data, i * stride);
            if (tints) data.set(tints[index], i * stride + 16);
            copy.setFromTransformedAabb(mesh.aabb, m);
            if (i === 0) aabb.copy(copy); else aabb.add(copy);
        });
        aabb.halfExtents.add(new Vec3(1, 1, 1));
        const vb = new VertexBuffer(device, format ?? VertexFormat.getDefaultInstancingFormat(device), list.length, { data });
        const batch = (m) => {
            const mi = new MeshInstance(m, material);
            // (instances are not culled unless asked)
            mi.setInstancing(vb, true);
            batchBounds.set(mi, aabb);
            batches.push(mi);
            return mi;
        };
        const near = batch(mesh);
        const far = coarse ? batch(coarse) : null;
        if (far && eachCopy) {
            near.setParameter('coralDetailSide', 1);
            far.setParameter('coralDetailSide', -1);
        }
        if (far || farthest || shadows < Infinity) {
            reachBatches.push({
                min: aabb.getMin().clone(),
                max: aabb.getMax().clone(),
                near,
                far,
                detail: far ? detail : Infinity,
                reach: farthest || Infinity,
                shadows: shadows < Infinity ? shadows : null,
                eachCopy: !!far && eachCopy
            });
            chosenFrom.set(Infinity, Infinity, Infinity);
        }
    }
    return batches;
};

/**
 * Appends one geometry to another.
 *
 * @param {Geo} target - The geometry to append to.
 * @param {Geo} source - The geometry to append.
 */
const appendGeo = (target, source) => {
    const offset = target.count;
    target.positions.push(...source.positions);
    target.normals.push(...source.normals);
    target.uvs.push(...source.uvs);
    target.colors.push(...source.colors);
    for (const i of source.indices) {
        target.indices.push(i + offset);
    }
};

/** How far off the ferns, the grass tufts and the dead wood shrink away into the ground, in meters. */
const FERN_FADE = 120;
const TUFT_FADE = 110;
const BRANCH_FADE = 50;
const ROOT_FADE = 55;
const LOG_FADE = 130;

/**
 * Palms planted by hand where the demo's shots need something close: each a bearing and a distance
 * inland, which way it leans out (degrees of yaw from facing the sea), its size and its shape.
 */
const FEATURE_PALMS = [
    { angle: 3.11, inland: 3.2, yaw: 28, scale: 1.0, shape: 'arching' },
    { angle: 3.07, inland: 7.5, yaw: -14, scale: 0.95, shape: 'upright' },
    { angle: 2.97, inland: 4.4, yaw: 8, scale: 1.0, shape: 'leaning' },
    { angle: 2.78, inland: 4.0, yaw: -22, scale: 1.0, shape: 'reaching' },
    { angle: 2.74, inland: 9.0, yaw: 12, scale: 0.9, shape: 'tall' }
];

/** How many variants of each palm shape to grow. */
const PALM_VARIANTS = { tall: 1, upright: 2, leaning: 2, arching: 2, reaching: 1, short: 1, young: 1 };

/**
 * The share of each palm shape at a distance inland of the beach line: on the open beach front
 * they arch out over the sand toward the light; further back, crowded, they stand straighter.
 *
 * @param {number} inland - Meters inland.
 * @returns {Record<string, number>} Each shape's share.
 */
const palmMix = inland => (inland < 6 ?
    { reaching: 0.12, arching: 0.3, leaning: 0.3, upright: 0.15, tall: 0.08, short: 0.05 } :
    inland < 15 ?
        { reaching: 0.03, arching: 0.15, leaning: 0.3, upright: 0.27, tall: 0.15, short: 0.1 } :
        { arching: 0.05, leaning: 0.2, upright: 0.35, tall: 0.3, short: 0.1 });

/**
 * The island's plants: coconut palms along the beaches, leaning out over the sand toward the sea;
 * a jungle of broadleaf trees climbing the mountain; bushes at the back of the beach and beneath
 * the canopy; and ferns and coarse grass covering the ground between. Each kind comes in a few
 * shapes, grown here from random seeds, and every copy of a shape is drawn in one instanced call
 * per quarter of the island, or for the many small plants, per patch of ground, so the patches
 * out of view are skipped. All of them sway in the trade wind.
 */
export class NoonVegetation extends Script {
    static scriptName = 'noonVegetation';

    /**
     * How many palms to plant.
     *
     * @attribute
     * @range [0, 600]
     */
    palms = 420;

    /**
     * How many young palms, barely more than a rosette of fronds, to plant among them.
     *
     * @attribute
     * @range [0, 600]
     */
    youngPalms = 160;

    /**
     * How many jungle trees to plant.
     *
     * @attribute
     * @range [0, 3000]
     */
    trees = 1800;

    /**
     * How many bushes to plant.
     *
     * @attribute
     * @range [0, 3000]
     */
    bushes = 2200;

    /**
     * How many ferns to plant on the forest floor.
     *
     * @attribute
     * @range [0, 30000]
     */
    ferns = 14000;

    /**
     * How many tufts of grass to plant at the back of the beaches.
     *
     * @attribute
     * @range [0, 30000]
     */
    tufts = 9000;

    /**
     * How many fallen limbs to scatter on the forest floor.
     *
     * @attribute
     * @range [0, 10000]
     */
    branches = 3500;

    /**
     * How many fallen trunks to lay on the forest floor.
     *
     * @attribute
     * @range [0, 2000]
     */
    logs = 450;

    initialize() {
        const island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const rng = random(2024);

        const bark = canvasTexture(device, paintBark(), 'palm-bark');
        const jungleBark = canvasTexture(device, paintJungleBark(), 'jungle-bark');
        const frond = canvasTexture(device, paintFrond(), 'palm-frond', true, false);
        const deadFrond = canvasTexture(device, paintFrond(true), 'palm-dead-frond', true, false);
        const leaves = canvasTexture(device, paintLeaves(), 'jungle-leaves', true, false);

        // every plant is shaded by the canopy over it (the ao map switches that on; see
        // occlusionGLSL), and the small ones shrink away into the ground far off
        const shade = island.canopyMap;
        const trunkMaterial = (height, name = 'palm-trunk', map = bark) => {
            const m = islandMaterial({ name, diffuseMap: map, diffuseVertexColor: true, gloss: 0.2, aoMap: shade }, barkChunks);
            m.setParameter('swayParams', [height, 0.55, 0, 0]);
            m.setParameter('laidOnGround', 0);
            return m;
        };
        const leafMaterial = (name, map, height, sway, flutter, tint, gloss = 0.3, fade = 0) => {
            const m = islandMaterial({
                name,
                aoMap: shade,
                diffuseMap: map,
                diffuse: tint,
                diffuseVertexColor: true,
                opacityMap: map,
                opacityMapChannel: 'a',
                alphaTest: 0.45,
                alphaToCoverage: true,
                cull: CULLFACE_NONE,
                gloss
            }, foliageChunks);
            m.setParameter('swayParams', [height, sway, flutter, fade]);
            m.setParameter('litAsLeaves', 1);
            return m;
        };

        // Where things may grow: never on the jetty's approach, never too steep
        const clearOfJetty = (x, z) => {
            const { along, across } = jettyLocal(x, z);
            return !(along > -14 && along < 20 && Math.abs(across) < 6);
        };
        const normal = [0, 1, 0];
        // what has been planted, in cells of the ground, so a new plant checks only its neighbors
        const CELL = 8;
        const cells = new Map();
        // (each keyed by a number, the world being far fewer than 512 cells across)
        const cellKey = (cx, cz) => cx * 1024 + cz;
        const cellOf = (x, z) => cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
        const spots = {
            push([x, z, r]) {
                const key = cellOf(x, z);
                if (!cells.has(key)) cells.set(key, []);
                cells.get(key).push([x, z, r]);
            }
        };
        const tooClose = (x, z, spacing) => {
            const cx = Math.floor(x / CELL);
            const cz = Math.floor(z / CELL);
            for (let i = -1; i <= 1; i++) {
                for (let j = -1; j <= 1; j++) {
                    const list = cells.get(cellKey(cx + i, cz + j));
                    if (list && list.some(([sx, sz, r]) => Math.hypot(sx - x, sz - z) < Math.max(spacing, r))) return true;
                }
            }
            return false;
        };
        // and where the trunks stand, their buttresses and all, so dead wood lies clear of them
        const trunks = new Map();
        const hitsTrunk = (x, z) => {
            const cx = Math.floor(x / CELL);
            const cz = Math.floor(z / CELL);
            for (let i = -1; i <= 1; i++) {
                for (let j = -1; j <= 1; j++) {
                    const list = trunks.get(cellKey(cx + i, cz + j));
                    if (list && list.some(([tx, tz, r]) => Math.hypot(tx - x, tz - z) < r)) return true;
                }
            }
            return false;
        };
        const meshInstances = [];
        const make = geo => buildMesh(device, geo);

        // Palms, a few variants of each shape: the ones the shots need first; then clumps of
        // one to four along the beaches, leaning out toward the sea and fanning away from each
        // other; then young palms around the clumps and scattered between them
        const palmKinds = [];
        const kindsOf = {};
        for (const [name, shape] of Object.entries(PALM_SHAPES)) {
            kindsOf[name] = [];
            for (let v = 0; v < PALM_VARIANTS[name]; v++) {
                kindsOf[name].push(palmKinds.length);
                palmKinds.push({ name, young: !!shape.young, ...buildPalm(rng, shape) });
            }
        }
        const palmPlacements = palmKinds.map(() => []);
        const kindOf = name => kindsOf[name][Math.floor(rng() * kindsOf[name].length)];
        const pickShape = (mix) => {
            let r = rng();
            for (const [name, share] of Object.entries(mix)) {
                r -= share;
                if (r <= 0) return name;
            }
            return 'upright';
        };
        // the way a palm leans, as a bearing: its trunk's lean (+x in its own frame) turned to it
        const plantPalm = (x, z, bearing, scale, kind) => {
            const h = island.heightAt(x, z);
            const m = new Mat4().setTRS(new Vec3(x, h - 0.15, z), new Quat().setFromEulerAngles(0, -bearing * math.RAD_TO_DEG, 0), new Vec3(scale, scale, scale));
            palmPlacements[kind].push(m);
            spots.push([x, z, palmKinds[kind].young ? 1.0 : 1.6]);
            const out = palmKinds[kind].top[0] * scale;
            const young = palmKinds[kind].young;
            island.palms.push({
                x,
                z,
                crownX: x + Math.cos(bearing) * out,
                crownY: h - 0.15 + palmKinds[kind].top[1] * scale,
                crownZ: z + Math.sin(bearing) * out,
                spread: (young ? 1.6 : 3.8) * scale,
                young
            });
            // the shade at its foot: a slender trunk hides little of the sky, a young palm's
            // rosette of leaf bases a little more
            if (young) addContact(island, x, z, 0.3 * scale, 0.35, 0.4);
            else addContact(island, x, z, 0.4 * scale, 0.6, 0.35);
        };
        // on firm, gentle ground above the tide, its trunk and crown clear of the jetty
        const palmFits = (x, z, bearing, kind, scale) => {
            const h = island.heightAt(x, z);
            island.normalAt(x, z, normal);
            if (h < 0.7 || h > 14 || normal[1] < 0.8) return false;
            const out = Math.hypot(palmKinds[kind].top[0], palmKinds[kind].top[2]) * scale;
            return [0, 0.5, 1].every(f => clearOfJetty(x + Math.cos(bearing) * out * f, z + Math.sin(bearing) * out * f));
        };
        const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
        FEATURE_PALMS.forEach((p) => {
            const [x, z] = onShore(p.angle, p.inland);
            plantPalm(x, z, wrap(p.angle) - p.yaw * math.DEG_TO_RAD, p.scale, kindsOf[p.shape][0]);
        });
        const clumpSizes = [1, 1, 1, 2, 2, 2, 3, 3, 4];
        const clumps = [];
        let attempts = 0;
        let planted = 0;
        while (planted < this.palms && attempts++ < this.palms * 40) {
            const angle = rng() * Math.PI * 2;
            const inland = rng() < 0.8 ? 2 + Math.pow(rng(), 1.5) * 32 : 20 + rng() * 60;
            const [cx, cz] = onShore(angle, inland);
            if (!clearOfJetty(cx, cz) || tooClose(cx, cz, 5.5)) continue;
            const toSea = wrap(angle);
            const size = clumpSizes[Math.floor(rng() * clumpSizes.length)];
            let members = 0;
            for (let k = 0; k < size * 4 && members < size && planted < this.palms; k++) {
                const a = rng() * Math.PI * 2;
                const r = members === 0 ? 0 : 1.6 + rng() * 2.4;
                const x = cx + Math.cos(a) * r;
                const z = cz + Math.sin(a) * r;
                if (members > 0 && tooClose(x, z, 1.6)) continue;
                const kind = kindOf(pickShape(palmMix(inland)));
                // seaward, wandering more further back, and away from the clump's middle
                let bearing = toSea + (rng() - 0.5) * (inland < 15 ? 0.7 : 1.4);
                if (r > 0) bearing += math.clamp(wrap(a - toSea), -0.9, 0.9) * 0.5;
                const scale = 0.88 + rng() * 0.24;
                if (!palmFits(x, z, bearing, kind, scale)) continue;
                plantPalm(x, z, bearing, scale, kind);
                members++;
                planted++;
            }
            if (members) clumps.push({ x: cx, z: cz });
        }
        attempts = 0;
        planted = 0;
        while (planted < this.youngPalms && attempts++ < this.youngPalms * 30) {
            let x;
            let z;
            if (clumps.length && rng() < 0.6) {
                const c = clumps[Math.floor(rng() * clumps.length)];
                const a = rng() * Math.PI * 2;
                const r = 2 + rng() * 4;
                x = c.x + Math.cos(a) * r;
                z = c.z + Math.sin(a) * r;
            } else {
                [x, z] = onShore(rng() * Math.PI * 2, 4 + rng() * 28);
            }
            const h = island.heightAt(x, z);
            island.normalAt(x, z, normal);
            if (h < 0.8 || h > 14 || normal[1] < 0.8 || !clearOfJetty(x, z) || tooClose(x, z, 1.4)) continue;
            plantPalm(x, z, rng() * Math.PI * 2, 0.8 + rng() * 0.5, kindOf('young'));
            planted++;
        }
        palmKinds.forEach((kind, i) => {
            if (!palmPlacements[i].length) return;
            const [trunk, farTrunk] = [[kind.trunk, kind.nuts], [kind.far.trunk, kind.far.nuts]].map((parts) => {
                const geo = new Geo();
                for (const part of parts) appendGeo(geo, part);
                return make(geo);
            });
            const sway = kind.young ? 0.2 : 0.55;
            const placed = palmPlacements[i];
            meshInstances.push(...instanceBatches(device, trunk, trunkMaterial(kind.height), placed, { cell: PALM_CELL, coarse: farTrunk }));
            meshInstances.push(...instanceBatches(device, make(kind.fronds), leafMaterial('palm-fronds', frond, kind.height, sway, 1, new Color(1, 1, 1), 0.3), placed, { cell: PALM_CELL, coarse: make(kind.far.fronds) }));
            if (kind.dead.count) {
                meshInstances.push(...instanceBatches(device, make(kind.dead), leafMaterial('palm-dead-fronds', deadFrond, kind.height, sway * 0.7, 0.5, new Color(1, 1, 1), 0.2), placed, { cell: PALM_CELL, coarse: make(kind.far.dead) }));
            }
        });

        // The jungle: a closed canopy on the mountain's flanks and the plain behind the beach,
        // thinning toward its edge. Most trees are of the canopy; a few emergents tower over it,
        // and young trees fill in beneath
        const treeKinds = [0, 1, 2, 3].map(() => growTree(rng, 1));
        const treePlacements = treeKinds.map(() => []);
        const crowns = [];
        attempts = 0;
        planted = 0;
        while (planted < this.trees && attempts++ < this.trees * 30) {
            const angle = rng() * Math.PI * 2;
            const r = shoreRadius(angle) * Math.sqrt(rng());
            const x = Math.cos(angle) * r;
            const z = Math.sin(angle) * r;
            const inland = shoreRadius(angle) - r;
            const h = island.heightAt(x, z);
            island.normalAt(x, z, normal);
            const edge = math.smoothstep(28, 55, inland);
            // none on the mountain's walls, and fewer and smaller up high, where the wind and
            // the cloud stunt them
            const high = math.smoothstep(70, 135, h);
            if (rng() > edge * (1 - 0.3 * high) || h < 2.2 || h > 95 || normal[1] < 0.45 + 0.12 * high || !clearOfJetty(x, z) || tooClose(x, z, 2.2)) continue;
            const kind = Math.floor(rng() * treeKinds.length);
            const roll = rng();
            const size = (roll < 0.07 ? 15 + rng() * 6 : roll < 0.3 ? 4 + rng() * 3 : 8 + rng() * 6 * (0.6 + 0.4 * edge)) * (1 - 0.35 * high);
            const tall = size * (0.85 + rng() * 0.3);
            const m = new Mat4().setTRS(new Vec3(x, h, z), new Quat().setFromEulerAngles(0, rng() * 360, 0), new Vec3(size, tall, size));
            treePlacements[kind].push(m);
            crowns.push({ x, z, radius: size * treeKinds[kind].spread, top: tall });
            spots.push([x, z, size * 0.26]);
            const key = cellOf(x, z);
            if (!trunks.has(key)) trunks.set(key, []);
            trunks.get(key).push([x, z, 0.6 + size * 0.1]);
            island.trees.push({ x, z, radius: 0.045 * size });
            // and at its foot, among its buttresses
            addContact(island, x, z, size * 0.07, 0.4 + size * 0.04, 0.45);
            planted++;
        }
        // the canopy's crowns shade their own insides, so as a whole they read darker than a leaf
        const leafTints = [new Color(0.92, 0.98, 0.78), new Color(0.72, 0.86, 0.7), new Color(1.02, 0.98, 0.7), new Color(0.64, 0.78, 0.72)];
        // and their surface roots, laid on the ground, sinking into it far off: bark, with the
        // bark's shaders (see barkChunks)
        const rootMaterial = islandMaterial({ name: 'jungle-roots', diffuseMap: jungleBark, diffuseVertexColor: true, gloss: 0.15, aoMap: shade }, barkChunks);
        rootMaterial.setParameter('swayParams', [1, 0, 0, ROOT_FADE]);
        rootMaterial.setParameter('laidOnGround', 1);
        treeKinds.forEach((kind, i) => {
            meshInstances.push(...instanceBatches(device, make(kind.bark), trunkMaterial(1, 'jungle-bark', jungleBark), treePlacements[i], { cell: TREE_CELL, coarse: make(kind.farBark), detail: TREE_DETAIL }));
            meshInstances.push(...instanceBatches(device, make(kind.roots), rootMaterial, treePlacements[i], { cell: TREE_CELL, farthest: ROOT_FADE }));
            meshInstances.push(...instanceBatches(device, make(kind.leaves), leafMaterial('jungle-leaves', leaves, 1, 0.3, 0.6, leafTints[i], 0.2), treePlacements[i], { cell: TREE_CELL, coarse: make(kind.farLeaves), detail: CROWN_DETAIL }));
        });

        // The canopy's shade, for the shaders, and for planting what grows in it
        const coverAt = paintCanopy(island, crowns);

        // Bushes: scrub at the back of the beach, and the understory beneath the canopy
        const bushKinds = [0, 1, 2].map(() => growTree(rng, 1, true));
        const bushPlacements = bushKinds.map(() => []);
        attempts = 0;
        planted = 0;
        while (planted < this.bushes && attempts++ < this.bushes * 40) {
            const angle = rng() * Math.PI * 2;
            const inland = 6 + Math.pow(rng(), 1.3) * 150;
            const [x, z] = onShore(angle, inland);
            const h = island.heightAt(x, z);
            island.normalAt(x, z, normal);
            if (rng() > 0.4 + 0.6 * coverAt(x, z) || h < 1.6 || normal[1] < 0.6 || !clearOfJetty(x, z) || tooClose(x, z, 1.1)) continue;
            const kind = Math.floor(rng() * bushKinds.length);
            const size = 1.2 + rng() * 2;
            const m = new Mat4().setTRS(new Vec3(x, h - 0.1, z), new Quat().setFromEulerAngles(0, rng() * 360, 0), new Vec3(size, size * (0.8 + rng() * 0.4), size));
            bushPlacements[kind].push(m);
            spots.push([x, z, size * 0.35]);
            // a bush shades the ground beneath it, and like a rock, the ground about its skirt;
            // and its dead leaves lie about it, a little beyond its skirt
            crowns.push({ x, z, radius: size * bushKinds[kind].spread * 1.8, top: size, density: 0.7 });
            addContact(island, x, z, size * bushKinds[kind].spread * 0.8, 0.3 + 0.35 * size, 0.5);
            planted++;
        }
        // and the bushes' shade joins the jungle's: on the sand at the back of the beach too
        paintCanopy(island, crowns);
        // and with everything tall planted, the map the water reflects the island from
        paintMirror(island, device);
        // and the scrub is a dusty grey green
        const bushTints = [new Color(0.95, 1, 1.05), new Color(1.05, 1.05, 0.98), new Color(0.8, 0.9, 0.82)];
        bushKinds.forEach((kind, i) => {
            meshInstances.push(...instanceBatches(device, make(kind.leaves), leafMaterial('bush-leaves', leaves, 1, 0.08, 0.8, bushTints[i], 0.2), bushPlacements[i], { cell: 40, coarse: make(kind.farLeaves), detail: CROWN_DETAIL }));
        });

        // The ground cover: ferns on the forest floor, and coarse grass at the back of the beach,
        // so no bare ground shows between the trees. Too small to cast a shadow worth its cost
        const fernKinds = [0, 1, 2].map(() => buildFern(rng));
        const fernPlacements = fernKinds.map(() => []);
        attempts = 0;
        planted = 0;
        while (planted < this.ferns && attempts++ < this.ferns * 20) {
            const angle = rng() * Math.PI * 2;
            const inland = 16 + Math.pow(rng(), 1.2) * 160;
            const [x, z] = onShore(angle, inland);
            const h = island.heightAt(x, z);
            island.normalAt(x, z, normal);
            const cover = coverAt(x, z);
            if (rng() > 0.15 + 0.85 * cover || h < 2.0 || normal[1] < 0.55 || !clearOfJetty(x, z)) continue;
            // the deeper the shade, the bigger the ferns grow
            const size = 0.8 + rng() * 0.7 + cover * 0.6;
            fernPlacements[Math.floor(rng() * fernKinds.length)].push(new Mat4().setTRS(new Vec3(x, h - 0.05, z), new Quat().setFromEulerAngles(0, rng() * 360, 0), new Vec3(size, size, size)));
            planted++;
        }
        fernKinds.forEach((kind, i) => {
            meshInstances.push(...instanceBatches(device, make(kind), leafMaterial('ferns', frond, 0.8, 0.05, 1, new Color(0.7, 0.85, 0.66), 0.3, FERN_FADE), fernPlacements[i], { cell: 30, farthest: FERN_FADE }));
        });

        // Dead wood beneath the canopy: fallen limbs everywhere, and here and there a whole fallen
        // trunk, each lying down the line between its ends as it came to rest, where the ground
        // between them neither rises through it nor falls away beneath it, and clear of the trees;
        // never steeply, for on a steep slope it would have rolled or slid on down. From numbers
        // of its own, so what is planted after it is where it was
        const woodRng = random(1777);
        const lay = (kind, count, fade, name, cell, steepest) => {
            const placements = kind.map(() => []);
            attempts = 0;
            planted = 0;
            while (planted < count && attempts++ < count * 80) {
                const angle = woodRng() * Math.PI * 2;
                const [x, z] = onShore(angle, 14 + Math.pow(woodRng(), 1.2) * 160);
                const h = island.heightAt(x, z);
                island.normalAt(x, z, normal);
                if (woodRng() > math.smoothstep(0.3, 0.8, coverAt(x, z)) || h < 2.2 || h > 90 || normal[1] < 0.72 || !clearOfJetty(x, z)) continue;
                const k = Math.floor(woodRng() * kind.length);
                const size = 0.85 + woodRng() * 0.3;
                const length = kind[k].length * size;
                const radius = kind[k].radius * size;
                const turn = woodRng() * Math.PI * 2;
                const dx = Math.cos(turn) * length / 2;
                const dz = Math.sin(turn) * length / 2;
                const h1 = island.heightAt(x - dx, z - dz);
                const h2 = island.heightAt(x + dx, z + dz);
                // (the ground may bury it a little deeper along its length, or dip a little under it)
                const fits = [0.25, 0.5, 0.75].every((f) => {
                    const rise = island.heightAt(x + dx * (2 * f - 1), z + dz * (2 * f - 1)) - (h1 + (h2 - h1) * f);
                    return rise < radius * 0.8 && rise > -radius * 0.5;
                });
                const pitch = Math.atan2(h2 - h1, length) * math.RAD_TO_DEG;
                if (!fits || Math.abs(pitch) > steepest || [0, 0.25, 0.5, 0.75, 1].some(f => hitsTrunk(x + dx * (2 * f - 1), z + dz * (2 * f - 1)))) continue;
                // along the line between its ends, and rolled to the ground's slope across it, so
                // its forks lie on the ground too
                const along = new Vec3(2 * dx, h2 - h1, 2 * dz).normalize();
                const up = new Vec3(normal[0], normal[1], normal[2]);
                up.sub(along.clone().mulScalar(up.dot(along))).normalize();
                const side = new Vec3().cross(along, up);
                const m = new Mat4();
                m.data.set([along.x * size, along.y * size, along.z * size, 0, up.x * size, up.y * size, up.z * size, 0, side.x * size, side.y * size, side.z * size, 0, x, (h1 + h2) / 2, z, 1]);
                placements[k].push(m);
                // a trunk shades the litter along its foot
                if (radius > 0.1) {
                    for (let f = 0.1; f < 1; f += 0.8 / Math.ceil(length)) addContact(island, x + dx * (2 * f - 1), z + dz * (2 * f - 1), radius * 1.6, 0.35, 0.4);
                }
                planted++;
            }
            const material = islandMaterial({ name, diffuseMap: jungleBark, diffuseVertexColor: true, gloss: 0.15, aoMap: shade }, barkChunks);
            material.setParameter('swayParams', [1, 0, 0, fade]);
            material.setParameter('laidOnGround', 0);
            kind.forEach(({ wood }, i) => {
                if (placements[i].length) meshInstances.push(...instanceBatches(device, make(wood), material, placements[i], { cell, farthest: fade }));
            });
        };
        lay([0, 1, 2].map(() => buildDeadwood(woodRng, true)), this.logs, LOG_FADE, 'fallen-logs', 60, 12);
        lay([0, 1, 2, 3].map(() => buildDeadwood(woodRng)), this.branches, BRANCH_FADE, 'fallen-branches', 30, 25);

        const tuftKinds = [0, 1, 2].map(() => buildTuft(rng));
        const tuftPlacements = tuftKinds.map(() => []);
        attempts = 0;
        planted = 0;
        while (planted < this.tufts && attempts++ < this.tufts * 20) {
            const angle = rng() * Math.PI * 2;
            const inland = 1 + rng() * 55;
            const [x, z] = onShore(angle, inland);
            const h = island.heightAt(x, z);
            island.normalAt(x, z, normal);
            // (grass wants the sun: none in the jungle's deep shade)
            if (rng() > math.smoothstep(1.5, 2.6, h) * (1 - math.smoothstep(0.25, 0.7, coverAt(x, z))) || normal[1] < 0.7 || !clearOfJetty(x, z)) continue;
            const size = 0.8 + rng() * 0.8;
            tuftPlacements[Math.floor(rng() * tuftKinds.length)].push(new Mat4().setTRS(new Vec3(x, h - 0.03, z), new Quat().setFromEulerAngles(0, rng() * 360, 0), new Vec3(size, size * (0.8 + rng() * 0.5), size)));
            planted++;
        }
        // drawn as leaves are, with a plain white texture, opaque all over (so the alpha test
        // passes everywhere): they share the leaves' shaders
        const tuftMaterial = leafMaterial('grass-tufts', whiteTexture(device), 0.6, 0.12, 1, new Color(1, 1, 1), 0.3, TUFT_FADE);
        tuftKinds.forEach((kind, i) => {
            meshInstances.push(...instanceBatches(device, make(kind), tuftMaterial, tuftPlacements[i], { cell: 30, farthest: TUFT_FADE }));
        });

        addBatches(this.entity, meshInstances);
        // the trees, the palms and the bushes cast shadows; the ground cover only takes them
        meshInstances.forEach((mi) => {
            mi.castShadow = !['ferns', 'grass-tufts', 'fallen-branches', 'jungle-roots'].includes(mi.material.name);
        });
        this.app.fire('noon:built', this.entity);
    }
}

// ---------------------------------------------------------------------------------------------
// The strand
// ---------------------------------------------------------------------------------------------

/** How far off each kind of thing on the beach shrinks away, in meters. */
const WRACK_FADE = 90;
const NUT_FADE = 70;
const DRIFTWOOD_FADE = 150;
const FALLEN_FADE = 150;

/**
 * How far inland of the beach line, on a bearing, the beach rises to a height.
 *
 * @param {object} island - The island.
 * @param {number} angle - The bearing, atan2(z, x).
 * @param {number} height - The height, in meters above the sea's datum.
 * @returns {number} Meters inland.
 */
const beachInland = (island, angle, height) => {
    let lo = 0;
    let hi = 30;
    for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        const [x, z] = onShore(angle, mid);
        if (island.heightAt(x, z) < height) lo = mid;
        else hi = mid;
    }
    return (lo + hi) / 2;
};

/**
 * Whether a point on the beach is clear of the jetty's steps.
 *
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @returns {boolean} True if nothing there is in their way.
 */
const clearOfSteps = (x, z) => {
    const { along, across } = jettyLocal(x, z);
    return !(along > -4 && along < 6 && Math.abs(across) < 1.8);
};

const groundNormal = [0, 1, 0];
const worldUp = new Vec3(0, 1, 0);

/**
 * A transform for something lying on the ground, tilted to its slope.
 *
 * @param {object} island - The island.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number} yaw - Its turn about the ground's normal, in degrees.
 * @param {number} size - Its scale.
 * @param {number} [sink] - How far it is sunk into the ground, in meters.
 * @returns {Mat4} The transform.
 */
const lieOnSand = (island, x, z, yaw, size, sink = 0) => {
    island.normalAt(x, z, groundNormal);
    const n = new Vec3(groundNormal[0], groundNormal[1], groundNormal[2]);
    const axis = new Vec3().cross(worldUp, n);
    const tilt = axis.length() > 1e-5 ? new Quat().setFromAxisAngle(axis.normalize(), Math.acos(math.clamp(n.y, -1, 1)) * math.RAD_TO_DEG) : new Quat();
    const q = tilt.mul(new Quat().setFromEulerAngles(0, yaw, 0));
    return new Mat4().setTRS(new Vec3(x, island.heightAt(x, z) - sink, z), q, new Vec3(size, size, size));
};

/**
 * The yaw that lays something's x along the beach at a bearing.
 *
 * @param {number} angle - The bearing, atan2(z, x).
 * @returns {number} The yaw, in degrees.
 */
const alongShore = angle => Math.atan2(-Math.cos(angle), -Math.sin(angle)) * math.RAD_TO_DEG;

/**
 * What the sea and the palms leave on the beach. Along every beach, a little above the wet sand,
 * the wrack line of the last high tide: mats and heaps of sea grass and weed, in clumps with gaps
 * between, thick along some stretches and thin along others, with driftwood and coconuts among
 * them. Higher up, the fainter line a storm's tide left, mostly driftwood and husks. And beneath
 * the palms, their fallen fronds and coconuts. Far off, where none of this is drawn, the terrain
 * draws the wrack as a thin dark line along the beach (see paintWrackLine). Must come after the
 * plants, whose palms it looks beneath.
 */
export class NoonStrand extends Script {
    static scriptName = 'noonStrand';

    initialize() {
        const island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const rng = random(4096);
        const make = geo => buildMesh(device, geo);

        const inlandAt = (angle, height) => beachInland(island, angle, height);
        const clear = clearOfSteps;
        const lie = (x, z, yaw, size, sink = 0) => lieOnSand(island, x, z, yaw, size, sink);

        const mats = [[], [], []];
        // a few shapes of each, as few as pass for many, for each is drawn in its own batches
        const heaps = [[]];
        const strays = [[]];
        const wood = [[], [], []];
        const ages = ['fresh', 'brown', 'gray'];
        const nuts = ages.map(() => [[]]);
        const fronds = [[], []];
        const marks = [];
        const pick = list => list[Math.floor(rng() * list.length)];
        const dropNut = (x, z, age) => {
            pick(nuts[ages.indexOf(age)]).push(lie(x, z, rng() * 360, 0.9 + rng() * 0.25, 0.02));
        };
        const dropWood = (x, z, yaw) => {
            pick(wood).push(lie(x, z, yaw, 0.8 + rng() * 0.5, 0.01));
        };

        // The wrack line, all the way round: in clumps a few meters long with gaps between them,
        // fewer gaps and a wider band where the tide left more
        let angle = rng();
        let since = 0;
        while (angle < Math.PI * 2) {
            const r = shoreRadius(angle);
            const step = 0.4 + rng() * 0.3;
            angle += step / r;
            since += step;
            const cx = Math.cos(angle);
            const sz = Math.sin(angle);
            const heavy = math.smoothstep(-0.3, 0.35, fbm(cx * 5.3 + 11.7, sz * 5.3 - 4.2, 2));
            const clump = fbm(cx * r / 2.5 + 3.3, sz * r / 2.5 - 8.1, 2);
            const gap = clump < 0.35 - 0.75 * heavy;
            const line = inlandAt(angle, 0.47 + 0.07 * fbm(cx * 9 + 2.3, sz * 9 + 7.9, 2));
            const band = 0.25 + 0.55 * heavy;
            const shoreYaw = alongShore(angle);
            // strays blown about, across the gaps and up the beach
            if (rng() < 0.25 + 0.3 * heavy) {
                const [x, z] = onShore(angle, line + (rng() - 0.3) * 4 * band - (gap ? 0 : rng() * 2));
                if (clear(x, z)) pick(strays).push(lie(x, z, shoreYaw + (rng() - 0.5) * 120, 0.8 + rng() * 0.5));
            }
            if (gap) continue;
            const pieces = rng() < 0.8 * heavy ? 2 : 1;
            for (let p = 0; p < pieces; p++) {
                const [x, z] = onShore(angle, line + (rng() - 0.5) * 2 * band);
                if (!clear(x, z)) continue;
                marks.push({ x, z, radius: 0.8, strength: 0.3 + 0.45 * heavy });
                const roll = rng();
                if (roll < 0.72) {
                    pick(mats).push(lie(x, z, shoreYaw + (rng() - 0.5) * 40 + (rng() < 0.5 ? 180 : 0), 0.75 + rng() * 0.4));
                } else if (roll < 0.88) {
                    pick(heaps).push(lie(x, z, rng() * 360, 0.8 + rng() * 0.5, 0.02));
                } else if (roll < 0.94) {
                    dropNut(x, z, rng() < 0.6 ? 'brown' : 'gray');
                } else if (since > 6) {
                    dropWood(x, z, shoreYaw + (rng() - 0.5) * 70);
                    since = 0;
                }
            }
        }

        // and higher up, the fainter line a storm's tide left: mostly driftwood and husks
        angle = rng();
        since = 0;
        while (angle < Math.PI * 2) {
            const step = 1.2 + rng() * 1.4;
            angle += step / shoreRadius(angle);
            since += step;
            const cx = Math.cos(angle);
            const sz = Math.sin(angle);
            const heavy = math.smoothstep(-0.3, 0.35, fbm(cx * 5.3 + 14.7, sz * 5.3 - 4.2, 2));
            if (rng() > 0.1 + 0.5 * heavy) continue;
            const line = 1.05 + 0.12 * fbm(cx * 7 - 3.1, sz * 7 + 1.7, 2);
            const [x, z] = onShore(angle, inlandAt(angle, line) + (rng() - 0.5) * 1.6);
            if (!clear(x, z)) continue;
            const shoreYaw = alongShore(angle);
            marks.push({ x, z, radius: 0.6, strength: 0.15 + 0.2 * heavy });
            const roll = rng();
            if (roll < 0.3 && since > 4) {
                dropWood(x, z, shoreYaw + (rng() - 0.5) * 100);
                since = 0;
            } else if (roll < 0.62) {
                dropNut(x, z, rng() < 0.5 ? 'gray' : 'brown');
            } else {
                pick(mats).push(lie(x, z, shoreYaw + (rng() - 0.5) * 60, 0.5 + rng() * 0.3));
            }
        }

        // Beneath the palms: coconuts, mostly under the crown they fell from, and old fronds
        for (const palm of island.palms) {
            if (palm.young) continue;
            const count = rng() < 0.35 ? 0 : 1 + Math.floor(rng() * 3);
            for (let k = 0; k < count; k++) {
                const a = rng() * Math.PI * 2;
                const d = Math.sqrt(rng()) * 2.4;
                const x = palm.crownX + Math.cos(a) * d;
                const z = palm.crownZ + Math.sin(a) * d;
                if (island.heightAt(x, z) < 0.38 || !clear(x, z)) continue;
                const age = rng();
                dropNut(x, z, age < 0.15 ? 'fresh' : age < 0.75 ? 'brown' : 'gray');
            }
            const fallen = rng() < 0.45 ? 0 : rng() < 0.7 ? 1 : 2;
            for (let k = 0; k < fallen; k++) {
                // lying out from near the trunk, as it slid down it
                const toward = Math.atan2(palm.crownZ - palm.z, palm.crownX - palm.x);
                const a = toward + (rng() - 0.5) * 3;
                const x = palm.x + Math.cos(a) * (0.4 + rng() * 0.8);
                const z = palm.z + Math.sin(a) * (0.4 + rng() * 0.8);
                const mx = x + Math.cos(a) * 1.8;
                const mz = z + Math.sin(a) * 1.8;
                if (island.heightAt(mx, mz) < 0.38 || !clear(mx, mz)) continue;
                pick(fronds).push(lie(x, z, -a * math.RAD_TO_DEG, 0.85 + rng() * 0.25, 0.01));
            }
        }

        // The far line, for the terrain
        paintWrackLine(island, marks);

        // Their meshes and materials
        const shade = island.canopyMap;
        const material = (name, options, chunks, fade) => {
            const m = islandMaterial({ name, aoMap: shade, diffuseVertexColor: true, ...options }, chunks);
            m.setParameter('swayParams', [1, 0, 0, fade]);
            return m;
        };
        // (the wrack and the fallen fronds share the leaves' shaders, lit as the ground is; the
        // coconuts and the fallen stalks, the bark's, with a plain white texture)
        const tangled = (map, name, fade) => {
            const m = material(name, {
                diffuseMap: map,
                opacityMap: map,
                opacityMapChannel: 'a',
                alphaTest: 0.45,
                alphaToCoverage: true,
                cull: CULLFACE_NONE,
                gloss: 0.15
            }, foliageChunks, fade);
            m.setParameter('litAsLeaves', 0);
            return m;
        };
        const wrackMaterial = tangled(canvasTexture(device, paintWrack(), 'wrack', true, false), 'wrack', WRACK_FADE);
        const frondMaterial = tangled(canvasTexture(device, paintFrond(true), 'fallen-frond', true, false), 'fallen-fronds', FALLEN_FADE);
        const woodMaterial = (name, options, fade) => {
            const m = material(name, options, barkChunks, fade);
            m.setParameter('laidOnGround', 0);
            return m;
        };
        const driftMaterial = woodMaterial('driftwood', { diffuseMap: canvasTexture(device, paintDriftwood(), 'driftwood'), gloss: 0.2 }, DRIFTWOOD_FADE);
        const nutMaterial = woodMaterial('coconuts', { diffuseMap: whiteTexture(device), gloss: 0.25 }, NUT_FADE);
        const stalkMaterial = woodMaterial('fallen-stalks', { diffuseMap: whiteTexture(device), gloss: 0.2 }, FALLEN_FADE);

        const meshInstances = [];
        // in patches of the beach, the sparser things in larger ones
        const batches = (geo, mat, list, fade, cell = 60) => {
            if (list.length) meshInstances.push(...instanceBatches(device, make(geo), mat, list, { cell, farthest: fade }));
        };
        mats.forEach(list => batches(buildWrack(rng), wrackMaterial, list, WRACK_FADE, 30));
        heaps.forEach(list => batches(buildWrack(rng, 'heap'), wrackMaterial, list, WRACK_FADE));
        strays.forEach(list => batches(buildWrack(rng, 'strays'), wrackMaterial, list, WRACK_FADE));
        wood.forEach(list => batches(buildDriftwood(rng).wood, driftMaterial, list, DRIFTWOOD_FADE));
        ages.forEach((age, i) => nuts[i].forEach(list => batches(buildCoconut(rng, age), nutMaterial, list, NUT_FADE)));
        fronds.forEach((list) => {
            const { leaves, stalk } = buildFallenFrond(rng);
            batches(leaves, frondMaterial, list, FALLEN_FADE);
            batches(stalk, stalkMaterial, list, FALLEN_FADE);
        });

        addBatches(this.entity, meshInstances);
        // what stands up off the sand throws a shadow; what lies flat on it hardly would
        meshInstances.forEach((mi) => {
            mi.castShadow = ['driftwood', 'coconuts'].includes(mi.material.name);
        });
        this.app.fire('noon:built', this.entity);
    }
}

// ---------------------------------------------------------------------------------------------
// The crabs
// ---------------------------------------------------------------------------------------------

/**
 * The beach's crabs: what each kind looks like, in its two looks, linear (see buildHermitCrab); how
 * they step: how far a stride takes them and how high a foot lifts, in sizes, the share of a stride
 * a foot is down, and the share of a trip they speed up over, and slow down over; how high their
 * middles stand, in sizes, how much higher walking, and how far their shells rock with each step,
 * in degrees; how glossy they are; and how far off they are drawn, and cast shadows.
 */
const CRAB_SPECIES = {
    // land hermit crabs: strawberry-red ones in brown turban shells, and pale ones in banded shells
    hermit: {
        build: buildHermitCrab,
        colors: {
            body: [0.58, 0.045, 0.032], claw: [0.6, 0.05, 0.035], tip: [0.62, 0.12, 0.03], eye: [0.02, 0.02, 0.02],
            feeler: [0.72, 0.16, 0.025], shell: [0.36, 0.22, 0.11], band: [0.2, 0.1, 0.05], lip: [0.84, 0.76, 0.64], mouth: [0.12, 0.05, 0.035]
        },
        alts: {
            body: [0.58, 0.46, 0.3], claw: [0.68, 0.55, 0.38], tip: [0.7, 0.25, 0.05], eye: [0.02, 0.02, 0.02],
            feeler: [0.6, 0.3, 0.1], shell: [0.75, 0.65, 0.49], band: [0.19, 0.08, 0.03], lip: [0.82, 0.74, 0.6], mouth: [0.25, 0.12, 0.06]
        },
        gait: [0.32, 0.1, 0.6, 0.3], body: [0.22, 0, 7], gloss: 0.15, reach: 22, shadows: 10
    }
};

/** How many floats each crab takes in its kind's instance buffer: four vec4s (see crabChunks). */
const CRAB_STRIDE = 16;

/** The sides of the squares of beach the crabs are gathered by, to be drawn while near the eye. */
const CRAB_CELL = 20;

/**
 * Where hermit crabs live on purpose, in view of the demo's wrack shot (see NoonView): 4 to 6 m
 * ahead of its camera, far enough off that they keep walking; a span of bearings, a span of
 * meters inland, and how many crabs. (The swash shot has none: all it sees of the sand, the swash
 * runs up over.)
 */
const CRAB_SPOTS = [
    { angles: [3.636, 3.642], inland: [6, 7], count: 2 }
];

/**
 * How thinly the crabs are spread: the share of the places picked for them that keep one, at
 * random, and the most that may live within a radius, in meters, of another, so that from
 * anywhere on the beach a few are in sight at most, and often none.
 */
const CRAB_CROWD = { share: 0.2, radius: 22, most: 3 };

/**
 * How near the eye comes to a crab, in meters, before it takes fright and pulls back into its
 * shell; how far the eye must go off before it dares come out; and how long after that, in
 * seconds, it is walking again, the last of it spent coming out (see crabPoseGLSL).
 */
const CRAB_FRIGHT = { near: 2.6, far: 3.6, wait: 2.5 };

/** When a crab still frightened, the eye still near, is walking again: not until it has gone. */
const CRAB_FRIGHTENED = 1e9;

/**
 * The shade a crab throws on the sand under it (see CRAB_SHADES), in its sizes: where its middle
 * lies, across to the crab's right and back from its middle, how far it reaches, and how dark it
 * is there, the crab standing on its legs, and drawn into its shell, its shell on the sand; and
 * how high the shell's middle is, which the shade lies off from away from the sun.
 */
const CRAB_SHADE = { standing: [0.06, 0, 0.5, 0.45], inside: [0.124, 0.095, 0.36, 0.6], height: 0.22 };

const _crabBits = new DataView(new ArrayBuffer(4));
const _crabHash = [0, 0, 0, 0];
const _crabGoals = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

/**
 * Four numbers from 0 to 1 for a crab's round, as crabHash in the crabs' shader works them out
 * (see crabPoseGLSL), to the bit: an integer hash (pcg4d).
 *
 * @param {number} k - The round.
 * @param {number} seed - The crab's seed.
 * @param {number} salt - Which set.
 * @returns {number[]} The four numbers, in a shared array.
 */
const crabHash = (k, seed, salt) => {
    _crabBits.setFloat32(0, seed);
    const start = v => (Math.imul(v, 1664525) + 1013904223) >>> 0;
    let x = start(k + 16);
    let y = start(_crabBits.getUint32(0));
    let z = start(salt);
    let w = start(7);
    for (let pass = 0; pass < 2; pass++) {
        x = (x + Math.imul(y, w)) >>> 0;
        y = (y + Math.imul(z, x)) >>> 0;
        z = (z + Math.imul(x, y)) >>> 0;
        w = (w + Math.imul(y, z)) >>> 0;
        if (pass === 0) {
            x = (x ^ (x >>> 16)) >>> 0;
            y = (y ^ (y >>> 16)) >>> 0;
            z = (z ^ (z >>> 16)) >>> 0;
            w = (w ^ (w >>> 16)) >>> 0;
        }
    }
    _crabHash[0] = (x >>> 8) / 16777216;
    _crabHash[1] = (y >>> 8) / 16777216;
    _crabHash[2] = (z >>> 8) / 16777216;
    _crabHash[3] = (w >>> 8) / 16777216;
    return _crabHash;
};

/**
 * Where a crab goes in a round, as crabGoal in the crabs' shader works it out.
 *
 * @param {Float32Array} c - Crabs' numbers.
 * @param {number} o - Where the crab's numbers start in them.
 * @param {number} k - The round.
 * @param {number[]} out - Set to x and z, and 1 if it ends the round in its shell, else 0.
 * @returns {number[]} The out array.
 */
const crabGoal = (c, o, k, out) => {
    const h = crabHash(k, c[o + 13], 0);
    const a = h[2] * 6.2831853;
    const r = c[o + 4] * Math.sqrt(h[1]);
    out[0] = c[o] + Math.cos(a) * r;
    out[1] = c[o + 1] + Math.sin(a) * r;
    out[2] = h[0] <= c[o + 7] ? 1 : 0;
    return out;
};

/**
 * Which way a crab faces on a trip, as crabFacing in the crabs' shader works it out.
 *
 * @param {Float32Array} c - Crabs' numbers.
 * @param {number} o - Where the crab's numbers start in them.
 * @param {number[]} from - Where the trip starts.
 * @param {number[]} to - Where it ends.
 * @returns {number} The turn about y.
 */
const crabFacing = (c, o, from, to) => {
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    return dx * dx + dz * dz < 1e-6 ? c[o + 2] : Math.atan2(-dx, -dz);
};

/**
 * Where a crab is, as the crabs' shader works it out (see crabPoseGLSL), for the crabs near the
 * eye: so they take fright when it comes near, and throw their shade where they are.
 *
 * @param {Float32Array} c - Crabs' numbers.
 * @param {number} o - Where the crab's numbers start in them.
 * @param {number} now - The sea's clock.
 * @param {number} ramp - The share of a trip it speeds up over, and slows down over.
 * @param {{ x: number, z: number, facing: number, inside: number }} out - Set to where it is, x
 * and z, which way it faces, and how far it is in its shell.
 * @returns {object} The out object.
 */
const crabWhere = (c, o, now, ramp, out) => {
    let t = now + c[o + 3];
    let fright = 0;
    if (c[o + 8] >= 0) {
        t -= math.clamp(now - c[o + 8], 0, c[o + 9] - c[o + 8]);
        fright = math.smoothstep(0, 0.25, now - c[o + 8]) * (1 - math.smoothstep(-0.9, -0.1, now - c[o + 9]));
    }
    const period = c[o + 5];
    const k = Math.floor(t / period);
    const tau = t - k * period;
    const [before, from, to] = _crabGoals;
    crabGoal(c, o, k - 2, before);
    crabGoal(c, o, k - 1, from);
    crabGoal(c, o, k, to);
    const h = crabHash(k, c[o + 13], 1);

    const facing1 = crabFacing(c, o, from, to);
    const facing0 = crabFacing(c, o, before, from);
    const wound = facing1 - facing0 + Math.PI;
    const turn = wound - Math.PI * 2 * Math.floor(wound / (Math.PI * 2)) - Math.PI;
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const turning = Math.abs(turn) < 0.02 ? 0 : Math.max(Math.abs(turn) / c[o + 15], 0.12);
    let trip = Math.max(span / c[o + 6], 0.15);
    let start = period * math.lerp(c[o + 10], c[o + 11], h[0]);
    start = math.clamp(start, turning + 0.3, Math.max(period - trip - 0.6, turning + 0.3));
    trip = Math.min(trip, period - start - 0.4);

    let along = 0;
    out.facing = facing0;
    if (tau < start) {
        out.facing += turn * math.smoothstep(0, 1, math.clamp((tau - start + turning) / Math.max(turning, 1e-3), 0, 1));
    } else {
        out.facing = facing1;
        // (as crabAlong)
        const u = math.clamp((tau - start) / trip, 0, 1);
        const top = 1 / (1 - ramp);
        along = u < ramp ? 0.5 * top * u * u / ramp : u > 1 - ramp ? 1 - 0.5 * top * (1 - u) * (1 - u) / ramp : top * (u - 0.5 * ramp);
    }
    out.x = math.lerp(from[0], to[0], along);
    out.z = math.lerp(from[1], to[1], along);
    out.inside = fright;
    if (to[2] > 0.5) {
        const e = tau - (start + trip + 0.8);
        const left = period - (start + trip + 0.8);
        if (left > 3) {
            out.inside = Math.max(fright, math.smoothstep(0, 0.5, e) * (1 - math.smoothstep(left - 2, left - 0.2, e)));
        }
    }
    return out;
};

/**
 * The beach's crabs: land hermit crabs in their shells, a few here and there on the upper beach,
 * about the foot of a palm, in its shade, and along the wrack line, walking slowly head first,
 * stopping often, now and then pulling back into their shells, and taking fright, pulling back
 * into them, when the eye comes near. How they go is worked out on the GPU (see crabChunks): each
 * crab is a few numbers, set once but for its fright. Each kind is one instanced draw of those
 * near the eye, which this script picks, as the fish's does. It works out where those are too,
 * as the GPU does, to frighten them, and to lay the shade of the nearest on the sand under them.
 */
export class NoonCrabs extends Script {
    static scriptName = 'noonCrabs';

    /**
     * The camera: the crabs near it are drawn.
     *
     * @attribute
     * @type {EntityType}
     */
    camera = null;

    initialize() {
        const island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const rng = random(3313);

        // Each kind's crabs, by the square of the beach they live in
        const cells = Object.fromEntries(Object.keys(CRAB_SPECIES).map(name => [name, new Map()]));
        /**
         * Adds a crab.
         *
         * @param {string} kind - Its kind.
         * @param {number[]} numbers - Its numbers (see crabChunks): its home, x and z, which way it
         * faces there, its clock; how far it goes, how long a round takes, how fast it goes, the
         * share of rounds it hides; when it took fright, -1 if it has not, and when it is walking
         * again (see postUpdate), the least and most share of a round it stands; its size, its
         * seed, its look and how fast it turns.
         */
        const addCrab = (kind, numbers) => {
            const [x, z] = numbers;
            const key = `${Math.floor(x / CRAB_CELL)},${Math.floor(z / CRAB_CELL)}`;
            let cell = cells[kind].get(key);
            if (!cell) {
                cell = { list: [], min: [Infinity, Infinity], max: [-Infinity, -Infinity] };
                cells[kind].set(key, cell);
            }
            cell.list.push(numbers);
            const roams = numbers[4] + 0.2;
            cell.min = [Math.min(cell.min[0], x - roams), Math.min(cell.min[1], z - roams)];
            cell.max = [Math.max(cell.max[0], x + roams), Math.max(cell.max[1], z + roams)];
        };

        // Hermit crabs: about the foot of a palm, in its shade, and along the wrack line, wandering
        // slowly; and, bigger, brisker and mostly red, foraging out on the upper beach in loose
        // bands along some stretches of it and none along others, and where the demo looks; the
        // places picked first, then thinned out (see CRAB_CROWD)
        const places = [];
        const addHermit = (x, z, brisk = 0, list = places) => {
            list.push([
                x, z, rng() * Math.PI * 2, rng() * 1000,
                0.25 + rng() * 0.35 + brisk * 0.3, (18 + rng() * 16) * (1 - brisk * 0.5), (0.025 + rng() * 0.025) * (1 + brisk), 0.2 * (1 - brisk * 0.5),
                -1, 0, 0.15 * (1 - brisk * 0.5), 0.5 * (1 - brisk * 0.4),
                brisk ? 0.05 + rng() * 0.025 : 0.03 + rng() * 0.025, rng() * 97, brisk ? rng() * 0.35 : rng(), 0.9
            ]);
        };
        for (const palm of island.palms) {
            if (palm.young || rng() < 0.6) continue;
            const count = 1 + Math.floor(rng() * 2);
            for (let k = 0; k < count; k++) {
                const a = rng() * Math.PI * 2;
                const d = 1 + rng() * 1.5;
                const x = palm.x + Math.cos(a) * d;
                const z = palm.z + Math.sin(a) * d;
                if (island.heightAt(x, z) > 0.45 && clearOfSteps(x, z)) addHermit(x, z);
            }
        }
        let angle = rng();
        while (angle < Math.PI * 2) {
            angle += (5 + rng() * 12) / shoreRadius(angle);
            if (rng() < 0.5) continue;
            const [x, z] = onShore(angle, beachInland(island, angle, 0.5 + rng() * 0.1) + rng() - 0.5);
            if (clearOfSteps(x, z)) addHermit(x, z);
        }
        angle = rng();
        while (angle < Math.PI * 2) {
            angle += (3 + rng() * 5) / shoreRadius(angle);
            const band = math.smoothstep(-0.15, 0.3, fbm(Math.cos(angle) * 4.3 + 7.1, Math.sin(angle) * 4.3 - 3.7, 2));
            if (rng() > band) continue;
            const [cx, cz] = onShore(angle, beachInland(island, angle, 0.6 + rng() * 0.5));
            const count = 2 + Math.floor(rng() * 3);
            for (let k = 0; k < count; k++) {
                const x = cx + (rng() - 0.5) * 1.6;
                const z = cz + (rng() - 0.5) * 1.6;
                if (clearOfSteps(x, z) && island.heightAt(x, z) > 0.5) addHermit(x, z, 1);
            }
        }
        const kept = [];
        for (const spot of CRAB_SPOTS) {
            for (let i = 0; i < spot.count; i++) {
                const along = math.lerp(spot.angles[0], spot.angles[1], (i + rng()) / spot.count);
                const [x, z] = onShore(along, math.lerp(spot.inland[0], spot.inland[1], rng()));
                addHermit(x, z, 1, kept);
            }
        }
        // (those where the demo looks first, then the rest in a random order, so no stretch of
        // the beach is thinned before another)
        for (let i = places.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [places[i], places[j]] = [places[j], places[i]];
        }
        for (const place of places) {
            if (rng() > CRAB_CROWD.share) continue;
            let crowd = 0;
            for (const other of kept) {
                if (Math.hypot(other[0] - place[0], other[1] - place[1]) < CRAB_CROWD.radius) crowd++;
            }
            if (crowd < CRAB_CROWD.most) kept.push(place);
        }
        for (const numbers of kept) {
            addCrab('hermit', numbers);
        }

        // One draw a kind, of whichever of its crabs are near the eye
        const material = islandMaterial({ name: 'crab', diffuseVertexColor: true, vertexColorGamma: false }, crabChunks());
        material.setAttribute('crabHome', SEMANTIC_ATTR11);
        material.setAttribute('crabWays', SEMANTIC_ATTR12);
        material.setAttribute('crabPlace', SEMANTIC_ATTR13);
        material.setAttribute('crabOwn', SEMANTIC_ATTR14);
        material.setAttribute('crabPart', SEMANTIC_ATTR10);
        material.setAttribute('crabAlt', SEMANTIC_ATTR9);
        material.update();
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR11, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR14, components: 4, type: TYPE_FLOAT32 }
        ]);
        this.kinds = [];
        for (const name in CRAB_SPECIES) {
            const info = CRAB_SPECIES[name];
            const groups = [...cells[name].values()].map(({ list, min, max }) => ({
                count: list.length,
                data: new Float32Array(list.flat()),
                x: (min[0] + max[0]) / 2,
                z: (min[1] + max[1]) / 2,
                radius: Math.hypot(max[0] - min[0], max[1] - min[1]) / 2,
                near: false
            }));
            const total = groups.reduce((n, g) => n + g.count, 0);
            if (!total) continue;
            const data = new Float32Array(total * CRAB_STRIDE);
            const vb = new VertexBuffer(device, format, total, { usage: BUFFER_DYNAMIC, data });
            const geo = info.build(info.colors, info.alts);
            const mesh = buildMesh(device, geo, [[SEMANTIC_ATTR10, geo.parts, 4], [SEMANTIC_ATTR9, geo.alts, 4]]);
            const mi = new MeshInstance(mesh, material);
            mi.setInstancing(vb, true);
            mi.instancingCount = 0;
            mi.visible = false;
            const limbs = new Float32Array(32);
            const links = new Float32Array(32);
            geo.limbs.forEach((limb, i) => {
                limbs.set([...limb.hip, limb.yaw], i * 4);
                links.set([limb.thigh, limb.shin, limb.up, limb.down], i * 4);
            });
            mi.setParameter('crabLimbs[0]', limbs);
            mi.setParameter('crabLinks[0]', links);
            mi.setParameter('crabGait', info.gait);
            mi.setParameter('crabBody', [info.body[0], info.body[1], info.body[2] * math.DEG_TO_RAD, 0]);
            mi.setParameter('crabReach', [info.reach, info.shadows, 0, 0]);
            mi.setParameter('crabGloss', info.gloss);
            this.kinds.push({ info, groups, vb, mi, data, aabb: new BoundingBox() });
        }
        this.entity.addComponent('render', { meshInstances: this.kinds.map(k => k.mi), castShadows: true, receiveShadows: true });
        nearDraws.push(...this.kinds.map(k => k.mi));

        // The shade under the crabs nearest the eye, for the ground's shader (see terrainChunks),
        // none of them throwing any to begin with
        this.island = island;
        this.where = { x: 0, z: 0, facing: 0, inside: 0 };
        this.nearest = [];
        this.shades = new Float32Array(CRAB_SHADES.count * 4);
        this.shadesId = device.scope.resolve('crabShade[0]');
        this.shadeCountId = device.scope.resolve('crabShades');
        this._layShades();
        this.app.fire('noon:built', this.entity);
    }

    postUpdate() {
        // (after the camera has moved, so a cut in the demo finds its crabs in the same frame)
        const eye = this.camera.getPosition();
        const now = this.island.state.time;
        const where = this.where;
        const nearest = this.nearest;
        nearest.length = 0;
        for (const kind of this.kinds) {
            // a square is near while any of it is within reach, and stays so until 10 m beyond
            let changed = false;
            for (const g of kind.groups) {
                const d = Math.hypot(g.x - eye.x, g.z - eye.z) - g.radius;
                const near = d < kind.info.reach + (g.near ? 10 : 0);
                if (near !== g.near) {
                    g.near = near;
                    changed = true;
                }
            }

            // Each crab near the eye takes fright as it comes near, and stands still in its shell
            // until a while after it has gone off; then, its clock taking in the time it stood
            // still, goes on as if it never stopped
            for (const g of kind.groups) {
                if (!g.near) continue;
                const c = g.data;
                for (let o = 0; o < c.length; o += CRAB_STRIDE) {
                    crabWhere(c, o, now, kind.info.gait[3], where);
                    const y = this.island.heightAt(where.x, where.z);
                    const d = Math.hypot(where.x - eye.x, y - eye.y, where.z - eye.z);
                    if (c[o + 8] < 0) {
                        if (d < CRAB_FRIGHT.near) {
                            c[o + 8] = now;
                            c[o + 9] = CRAB_FRIGHTENED;
                            changed = true;
                        }
                    } else if (c[o + 9] === CRAB_FRIGHTENED) {
                        if (d > CRAB_FRIGHT.far) {
                            c[o + 9] = now + CRAB_FRIGHT.wait;
                            changed = true;
                        }
                    } else if (now >= c[o + 9]) {
                        c[o + 3] -= c[o + 9] - c[o + 8];
                        c[o + 8] = -1;
                        c[o + 9] = 0;
                        changed = true;
                    } else if (d < CRAB_FRIGHT.near) {
                        // (frightened again before it is out)
                        c[o + 9] = CRAB_FRIGHTENED;
                        changed = true;
                    }
                    if (d < CRAB_SHADES.reach) {
                        nearest.push({ d, x: where.x, z: where.z, facing: where.facing, inside: where.inside, size: c[o + 12] });
                    }
                }
            }
            if (changed) {
                this._pack(kind);
            }
        }
        this._layShades();
    }

    /**
     * Lays the shade of each of the crabs nearest the eye, found by postUpdate, on the sand under
     * it: under its shell and its legs, a little off away from the sun, and when it is in its
     * shell, under the shell alone, darker; fading out as it goes out of reach.
     *
     * @private
     */
    _layShades() {
        const { nearest, shades } = this;
        const sun = this.island.state.sunDirection;
        const off = CRAB_SHADE.height / Math.max(sun[1], 0.2);
        nearest.sort((a, b) => a.d - b.d);
        for (let i = 0; i < CRAB_SHADES.count; i++) {
            const crab = nearest[i];
            if (!crab) {
                shades.set([0, 0, 1, 0], i * 4);
                continue;
            }
            const { size, facing, inside } = crab;
            const [across, back, reach, dark] = CRAB_SHADE.standing.map((v, k) => math.lerp(v, CRAB_SHADE.inside[k], inside));
            const cos = Math.cos(facing);
            const sin = Math.sin(facing);
            shades[i * 4] = crab.x + (across * cos + back * sin - sun[0] * off) * size;
            shades[i * 4 + 1] = crab.z + (back * cos - across * sin - sun[2] * off) * size;
            shades[i * 4 + 2] = reach * size;
            shades[i * 4 + 3] = dark * (1 - math.smoothstep(CRAB_SHADES.reach - 3, CRAB_SHADES.reach, crab.d));
        }
        this.shadesId.setValue(shades);
        this.shadeCountId.setValue(Math.min(nearest.length, CRAB_SHADES.count));
    }

    /**
     * Packs the crabs of a kind that are near the eye into its instance buffer, and bounds them.
     *
     * @param {object} kind - The kind.
     * @private
     */
    _pack(kind) {
        const { data, aabb, mi } = kind;
        let n = 0;
        const min = new Vec3(Infinity, -1, Infinity);
        const max = new Vec3(-Infinity, 6, -Infinity);
        for (const g of kind.groups) {
            if (!g.near) continue;
            data.set(g.data, n * CRAB_STRIDE);
            n += g.count;
            min.x = Math.min(min.x, g.x - g.radius);
            min.z = Math.min(min.z, g.z - g.radius);
            max.x = Math.max(max.x, g.x + g.radius);
            max.z = Math.max(max.z, g.z + g.radius);
        }
        kind.vb.setData(data.buffer);
        mi.instancingCount = n;
        mi.visible = n > 0;
        if (n > 0) {
            aabb.setMinMax(min, max);
            mi.setCustomAabb(aabb);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The jetty and the boat
// ---------------------------------------------------------------------------------------------

/**
 * A material's settings for an occlusion map baked for it (see bakeOcclusionMap), which the
 * island's own occlusion chunk reads through its second texture coordinates (see occlusionGLSL in
 * the shaders).
 *
 * @param {Texture} map - The map.
 * @returns {object} The settings.
 */
const bakedOcclusion = map => ({ aoMap: map, aoMapUv: 1, aoMapChannel: 'r' });

/**
 * An occlusion map for a part of the jetty or the boat with none baked for it: one texel,
 * unshaded. (A texture of its own, not the white one its colors may come from, which a material
 * would sample for both through the one sampler, in a program of its own.)
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @returns {Texture} The map.
 */
const unshadedOcclusion = device => new Texture(device, {
    name: 'unshaded-occlusion',
    width: 1,
    height: 1,
    format: PIXELFORMAT_R8,
    mipmaps: false,
    minFilter: FILTER_NEAREST,
    magFilter: FILTER_NEAREST,
    levels: [new Uint8Array([255])]
});

/**
 * Makes a material for the jetty or the boat. They all share their shaders: each takes its
 * colors from its vertices, times its texture, a plain white one if it has none, with its shade
 * from the occlusion map baked for it, and the sun's shadow from its own small parts (see
 * nearShadowGLSL), and whether it stays dry below sea level is a uniform (see propChunks).
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @param {Texture} occlusion - Its occlusion map (see bakeOcclusionMap).
 * @param {object} options - Material properties to set.
 * @param {boolean} [dry] - Whether it stays dry below sea level, inside the boat's hull.
 * @returns {StandardMaterial} The material.
 */
const propMaterial = (device, occlusion, options, dry = false) => {
    const material = islandMaterial({ diffuseMap: whiteTexture(device), diffuseVertexColor: true, ...bakedOcclusion(occlusion), ...options }, { ...propChunks, lightFunctionShadowPS: nearShadowGLSL(device) });
    material.setParameter('propDry', dry ? 1 : 0);
    return material;
};

/**
 * The jetty: timber piles and a plank deck running from the beach out into the lagoon, with a
 * lantern post or two.
 */
export class NoonJetty extends Script {
    static scriptName = 'noonJetty';

    initialize() {
        const island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const { wood, metal, glass, piles } = buildJetty(island.heightAt);
        // the shade its timbers and fittings throw on each other, and the sand on them, baked
        // once into a map of their own, a texel every 3 cm, or 6 where they face down; the glass
        // takes none, all of it on the one texel of an unshaded map
        const size = unwrap([wood, metal], { density: 32, below: 0.5 });
        glass.uvs1 = new Array(glass.count * 2).fill(0);
        const [woodMesh, metalMesh, glassMesh] = [wood, metal, glass].map(geo => buildMesh(device, geo));
        const occlusion = bakeOcclusionMap(device, {
            name: 'jetty-occlusion',
            size,
            parts: [{ mesh: woodMesh, reach: 0.9 }, { mesh: metalMesh, reach: 0.9 }],
            occluders: [wood, metal],
            rays: 24,
            ground: island
        });
        // the shade where each pile meets the sand
        for (const [x, z, radius] of piles) {
            addContact(island, x, z, radius, 0.45, 0.4);
        }
        const woodMaterial = propMaterial(device, occlusion, { name: 'jetty-wood', diffuseMap: canvasTexture(device, paintWood(), 'jetty-wood'), gloss: 0.32 });
        const metalMaterial = propMaterial(device, occlusion, { name: 'jetty-metal', metalness: 0.7, gloss: 0.55 });
        // (the glass's vertices are white: its color is its own)
        const glassMaterial = propMaterial(device, unshadedOcclusion(device), { name: 'jetty-glass', diffuse: new Color(0.1, 0.08, 0.05), gloss: 0.8 });
        const instance = (mesh, material, shadows = true) => {
            const mi = new MeshInstance(mesh, material);
            mi.castShadow = shadows;
            return mi;
        };
        this.entity.addComponent('render', {
            meshInstances: [instance(woodMesh, woodMaterial), instance(metalMesh, metalMaterial), instance(glassMesh, glassMaterial, false)],
            castShadows: true,
            receiveShadows: true
        });
        this.app.fire('noon:built', this.entity);
    }
}

const _boatPoint = new Vec3();
const _boatInverse = new Mat4();
const _sailWind = new Vec3();
const _sailGravity = new Vec3();
const _sailSphere = new BoundingSphere();

/** How heavy the sails' cloth is, in kilograms a square meter: light Dacron, a small keelboat's. */
const SAIL_WEIGHT = 0.17;

/** How many small steps a second the sails' cloth is simulated in. */
const SAIL_RATE = 480;

/**
 * How readily the sails' cloth gives, its compliance, in meters a newton: along it, not at
 * all; across a fold, softly, so it creases; and along a batten, hardly.
 */
const SAIL_COMPLIANCE = [0, 1.5e-3, 1e-6];

/**
 * The wind's push on the sails, in newtons a square meter, for each meter a second squared of
 * it that meets the cloth square on: half the air's density, times the drag of a flat sheet.
 */
const SAIL_PRESSURE = 0.5 * 1.2 * 1.2;

/** How quickly the sails' cloth loses its motion, besides to the air it moves through: a share a second. */
const SAIL_DAMPING = 0.4;

/**
 * How long the sails take to fill from the shape they are cut to, in seconds: until then they
 * are simulated wherever the camera is, so they are never seen filling.
 */
const SAIL_SETTLE = 3;

/**
 * How far from the boat the camera can be, in meters, for the sails to be simulated once they
 * have filled: beyond it, the cloth's motion is too small to see.
 */
const SAIL_REACH = 150;

/**
 * How hard the trade wind blows at a point, in meters a second, at a time on the island's clock:
 * between 4.9 and 8.5, in the gusts that pass over the island as they sway its palms (see the
 * palms' shader), so the sails fill as they lean.
 *
 * @param {number} time - The island's clock.
 * @param {number} [x] - World x: the mooring's, unless given.
 * @param {number} [z] - World z.
 * @returns {number} The wind's speed.
 */
const tradeWind = (time, x = MOORING.x, z = MOORING.z) => {
    const phase = x * 0.13 + z * 0.07;
    return 4.5 + 4 * (0.55 + 0.3 * Math.sin(time * 0.9 + phase) + 0.15 * Math.sin(time * 2.3 + phase * 2.7));
};

/**
 * The trade wind over the water at a point: from the east-northeast (see WIND), the way it blows
 * wandering a few degrees either side, as hard as tradeWind has it.
 *
 * @param {number} time - The island's clock.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number[]} out - Receives its velocity, world x and z, in meters a second.
 * @returns {number[]} The output.
 */
const trueWind = (time, x, z, out) => {
    const swing = 0.13 * Math.sin(time * 0.53) + 0.08 * Math.sin(time * 1.37 + 1.1);
    const speed = tradeWind(time, x, z);
    const c = Math.cos(swing);
    const s = Math.sin(swing);
    out[0] = (WIND[0] * c + WIND[1] * s) * speed;
    out[1] = (WIND[1] * c - WIND[0] * s) * speed;
    return out;
};

const DEG = Math.PI / 180;

/**
 * The boat as it sails (see Sailing): its mass with two aboard, in kilograms, and how much more it
 * takes to push it ahead and sideways, for the water it carries with it; how hard it is to turn and
 * to heel, in kilogram square meters; how far its metacenter stands above its center of gravity,
 * in meters, which with its weight rights it as it heels; how high its sails' push stands above
 * its keel's; its sails' area, in square meters; and its length on the waterline.
 */
const HULL = {
    mass: 1100,
    surge: 1.05,
    sway: 1.6,
    yaw: 5000,
    roll: 2500,
    metacenter: 1.2,
    heelArm: 4,
    area: [SAILS.main, SAILS.jib].reduce((area, sail) => {
        for (let k = 0; k < 100; k++) area += sail.width((k + 0.5) / 100) * sail.height / 100;
        return area;
    }, 0),
    waterline: BOAT_PLAN.waterline.half * 2
};

/**
 * The sails' lift and drag, as their crew trims them, for the wind meeting them at an angle to
 * their chord, from the mast to the clew: the lift rising to its most at 22 degrees, then falling as
 * the flow over the cloth breaks away, to none square to the wind; and the drag, some from the
 * rig and the hull above the water at any angle, more as the sails lift, and most square to the
 * wind, where they only stop it.
 */
const SAIL_FORCE = { lift: 1.35, best: 22 * DEG, drag: 0.12, induced: 0.12, square: 1.3 };

/**
 * How the crew trims the sails: the angle they keep the wind meeting each at, the mainsail's and
 * the jib's; how near the centerline each comes, and how far out it goes, the boom to the shrouds,
 * in radians; and from how far the boat heels they ease the mainsheet, to keep it on its feet.
 */
const TRIM = { main: 20 * DEG, jib: 25 * DEG, mainIn: 9 * DEG, mainOut: 85 * DEG, jibIn: 12 * DEG, jibOut: 55 * DEG, ease: 18 * DEG };

/**
 * The keel's and the rudder's grip on the water: the keel's against the boat going sideways, in
 * newtons for each meter a second it goes sideways for each it goes ahead, and when it hardly
 * goes ahead, and as the square of how fast it goes sideways; the rudder's turn of the boat, in
 * newton meters for each radian it is put over for each meter a second squared the boat goes
 * ahead, and how far over the helm puts it, in radians; the water's hold on the hull as it turns,
 * as the boat goes ahead, when it hardly moves, and as the square of how fast it turns; how hard the
 * wind on the rig turns the bow away from it; and how hard the rudder, sculled, turns the boat
 * when it is too slow to steer.
 */
const KEEL = { side: 1800, sideStill: 300, sideSquare: 1025, rudder: 1776, helm: 0.5, turn: 6340, turnStill: 3000, turnSquare: 2000, windage: 40, scull: 600 };

/**
 * Where the boat's underwater body reaches deepest, for the bottom it may touch, in its frame (x,
 * z) and how far below the waterline: the keel's tip, at its leading and its trailing edges; the
 * rudder's; and the forefoot.
 */
const KEEL_POINTS = [[0, -0.05, 1.2], [0, 0.57, 1.2], [0, BOAT.length * 0.5 + 0.25, 0.95], [0, -BOAT.length * 0.5 + 1, 0.25]];

/** The boat's plan, as circles along its centerline (z and radius), for what it bumps into. */
const HULL_CIRCLES = [[-2.6, 0.35], [-1.6, 0.8], [-0.2, 1.1], [1.4, 1.1], [2.8, 0.95]];

/** How far from the island's middle the boat may sail before the sea turns it back, in meters. */
const SAIL_RANGE = 540;

/**
 * What the boat may strike as it sails, each noted as it moves on (see Sailing), and how hard it
 * must strike it to be heard (see NoonBoat): its boom, the end of its sheet, in radians a second,
 * faster than the crew lets the sheet out (0.7), since as the sheet is let out the boom follows
 * it, striking its end all the way; its hull, the jetty; and its keel, dragging over the bottom,
 * in meters a second.
 */
const STRIKES = { slam: 0.8, knock: 0.05, scrape: 0.2 };

/**
 * The boat under sail: where it is and its heading, its way through the water and its turn, its
 * heel, and its boom and jib, each swinging where the wind pushes it, held by its sheet, which the
 * crew trims; in small steps of the forces on it. The wind on its sails, lift and drag, drives it
 * and heels it; the water holds it back, the more steeply near its hull's speed, and its keel holds
 * it from going sideways, so the boat goes where it points, but for a little leeway; its rudder
 * turns it, more the faster it goes; and its weight rights it. Head to the wind the sails only
 * flog, and the boat stops, and drifts back, until it falls off one way. It touches the bottom
 * where its keel reaches it, and bumps into the jetty.
 */
class Sailing {
    /** The trade wind where the boat is, world x and z, and the wind its sails meet. */
    wind = [0, 0];

    apparent = [0, 0];

    /**
     * @param {object} island - The island.
     */
    constructor(island) {
        this.island = island;
        this.moor();
    }

    /** Sets the boat at its mooring, still, its sails set as they are moored (see RIG). */
    moor() {
        this.x = MOORING.x;
        this.z = MOORING.z;
        this.heading = MOORING.heading;
        this.vx = 0;
        this.vz = 0;
        this.yawRate = 0;
        this.heel = 0;
        this.heelRate = 0;
        this.boom = RIG.boom.angle * DEG;
        this.boomRate = 0;
        this.mainSheet = this.boom;
        this.jib = RIG.jib.angle * DEG;
        this.jibRate = 0;
        this.jibSheet = this.jib;
        this.rudder = 0;
        // how fast it goes ahead; how much its sails flog, 0 to 1; and as it last moved on (see
        // advance), how hard its boom struck the end of its sheet, in radians a second, and how
        // hard its hull struck the jetty and how fast it went with its keel on the bottom, in
        // meters a second
        this.speed = 0;
        this.luff = 0;
        this.slam = 0;
        this.knock = 0;
        this.scrape = 0;
        this.aground = false;
    }

    /**
     * Moves the boat on, noting afresh what it strikes as it goes (see moor).
     *
     * @param {number} dt - How long to move it on by, in seconds.
     * @param {number} time - The island's clock, at the end of it.
     * @param {number} helm - Where the helm is put, from -1, hard to port, to 1, to starboard.
     */
    advance(dt, time, helm) {
        const steps = Math.min(Math.ceil(dt * 120), 8);
        const h = Math.min(dt, 1 / 15) / steps;
        this.slam = 0;
        this.knock = 0;
        this.scrape = 0;
        for (let i = 1; i <= steps; i++) {
            this.step(h, time - (steps - i) * h, helm);
        }
    }

    /**
     * One small step.
     *
     * @param {number} h - Its length, in seconds.
     * @param {number} time - The island's clock.
     * @param {number} helm - Where the helm is put.
     */
    step(h, time, helm) {
        this.rudder += math.clamp(helm - this.rudder, -3 * h, 3 * h);
        const fx = -Math.sin(this.heading);
        const fz = -Math.cos(this.heading);
        const sx = Math.cos(this.heading);
        const sz = -Math.sin(this.heading);
        const u = this.vx * fx + this.vz * fz;
        const v = this.vx * sx + this.vz * sz;

        // The wind the sails meet: the trade wind, slower at their middle than aloft (see
        // SailCloth's shear), less the boat's own way; the way it comes from, off the bow
        // (positive from starboard), and the angle the boom would lie at, pointing downwind
        trueWind(time, this.x, this.z, this.wind);
        this.apparent[0] = this.wind[0] - this.vx;
        this.apparent[1] = this.wind[1] - this.vz;
        const ax = this.wind[0] * 0.89 - this.vx;
        const az = this.wind[1] * 0.89 - this.vz;
        const af = ax * fx + az * fz;
        const as = ax * sx + az * sz;
        const speed = Math.hypot(af, as) + 1e-6;
        const from = Math.atan2(-as, -af);
        const downwind = Math.atan2(as, -af);
        const q = 0.6125 * speed * speed;

        // The crew trims the sheets to keep the wind meeting the sails at their best, the jib's a
        // little wider, easing the main as the boat heels hard; and each sail swings, pushed to
        // leeward, out as far as its sheet lets it (see swing)
        const ease = Math.max(Math.abs(this.heel) - TRIM.ease, 0) * 1.5;
        const mainTarget = Math.min(math.clamp(Math.abs(from) - TRIM.main, TRIM.mainIn, TRIM.mainOut) + ease, TRIM.mainOut);
        const jibTarget = math.clamp(Math.abs(from) - TRIM.jib, TRIM.jibIn, TRIM.jibOut);
        this.mainSheet += math.clamp(mainTarget - this.mainSheet, -0.45 * h, 0.7 * h);
        this.jibSheet += math.clamp(jibTarget - this.jibSheet, -0.6 * h, 0.9 * h);
        const slam = this.swing(h, q, downwind, 'boom', 'boomRate', this.mainSheet, TRIM.mainOut, 33, 0.6);
        this.swing(h, q, downwind, 'jib', 'jibRate', this.jibSheet, TRIM.jibOut, 60, 2.5);
        this.slam = Math.max(this.slam, slam);

        // The sails' lift and drag, for the angle the wind meets the mainsail's chord at
        const cf = -Math.cos(this.boom);
        const cs = Math.sin(this.boom);
        const alpha = Math.acos(math.clamp((af * cf + as * cs) / speed, -1, 1));
        const { lift, best, drag, induced, square } = SAIL_FORCE;
        let cl;
        let cd;
        if (alpha <= best) {
            cl = lift * Math.sin(alpha / best * Math.PI * 0.5);
            cd = drag + induced * cl * cl;
        } else {
            const past = Math.min((alpha - best) / (Math.PI * 0.5 - best), 1);
            cl = lift * Math.cos(past * Math.PI * 0.5) * (1 - Math.max(alpha - Math.PI * 0.5, 0) / (Math.PI * 0.5));
            cd = drag + induced * cl * cl + (square - drag) * Math.sin(past * Math.PI * 0.5) ** 2;
        }
        this.luff = 1 - math.smoothstep(4 * DEG, 12 * DEG, alpha);
        const side = from < 0 ? -1 : 1;
        const area = HULL.area * Math.cos(this.heel) ** 2 * q / speed;
        const pushAhead = area * (cl * side * -as + cd * af);
        const pushSide = area * (cl * side * af + cd * as);

        // The water's hold on the hull, ahead, rising steeply toward its hull speed, and sideways
        const froude = Math.abs(u) / Math.sqrt(9.81 * HULL.waterline);
        const resist = HULL.mass * 9.81 * (0.004 * (froude / 0.3) ** 2 + 0.035 * (froude / 0.4) ** 8) * Math.sign(u);
        const keel = -(KEEL.side * Math.abs(u) + KEEL.sideStill) * v - KEEL.sideSquare * v * Math.abs(v);
        const du = (pushAhead - resist) / (HULL.mass * HULL.surge);
        const dv = (pushSide + keel) / (HULL.mass * HULL.sway);
        this.vx += (du * fx + dv * sx) * h;
        this.vz += (du * fz + dv * sz) * h;

        // Its turn: the rudder's, for how far over it is, more the faster the boat goes, or
        // sculled when it is too slow to steer; the wind on the rig, turning the bow off it; and
        // the water's hold on the hull
        const rudder = KEEL.helm * this.rudder;
        const slow = 1 - Math.min(Math.abs(u) / 1.5, 1);
        const turn = -KEEL.rudder * rudder * u * Math.abs(u) - KEEL.scull * rudder * slow * slow * (3 - 2 * slow) +
            KEEL.windage * q * Math.sin(from) * Math.cos(from * 0.5) ** 2 -
            (KEEL.turn * Math.abs(u) + KEEL.turnStill) * this.yawRate - KEEL.turnSquare * this.yawRate * Math.abs(this.yawRate);
        this.yawRate += turn / HULL.yaw * h;

        // Its heel, as the sails' push sideways leans it over and its weight rights it
        const heel = pushSide * HULL.heelArm - HULL.mass * 9.81 * HULL.metacenter * Math.sin(this.heel) - 3830 * this.heelRate;
        this.heelRate += heel / HULL.roll * h;
        this.heel += this.heelRate * h;

        this.heading += this.yawRate * h;
        this.x += this.vx * h;
        this.z += this.vz * h;
        this.speed = u;

        this.bump(time, h);
    }

    /**
     * Swings a sail: pushed by the wind toward lying downwind of its pivot, as far as its sheet
     * lets it go, by the way aft, never past the shrouds; when the wind gets behind it, coming over
     * the quarter it is on by 20 degrees, more than the wind wanders, it goes over to the other
     * side.
     *
     * @param {number} h - The step's length.
     * @param {number} q - The wind's pressure on the sails, in pascals.
     * @param {number} downwind - The angle the sail would lie at, pointing downwind.
     * @param {string} angle - The sail's angle, a property of this.
     * @param {string} rate - How fast it swings, a property of this.
     * @param {number} sheet - How far its sheet lets it out.
     * @param {number} out - How far out it can go at all.
     * @param {number} push - How hard the wind swings it, for its weight, in radians a second
     * squared for each pascal.
     * @param {number} damping - How much its swing slows, a share a second.
     * @returns {number} How fast it struck the end of its sheet, in radians a second, if it did.
     */
    swing(h, q, downwind, angle, rate, sheet, out, push, damping) {
        let side = this[angle] < 0 ? -1 : 1;
        if ((downwind < 0 ? -1 : 1) !== side && Math.abs(downwind) < Math.PI - 20 * DEG) {
            side = -side;
        }
        const aim = Math.abs(downwind) <= out ? downwind : side * out;
        const to = (aim < 0 ? -1 : 1) === side || Math.abs(aim) < 20 * DEG ? aim : side * out;
        const delta = to - this[angle];
        const towards = Math.abs(delta) > Math.PI * 0.5 ? Math.sign(delta) : Math.sin(delta);
        this[rate] += (push * q * towards * 0.01 - damping * this[rate] - 0.15 * this[rate] * Math.abs(this[rate])) * h;
        this[angle] += this[rate] * h;
        const limit = Math.min(sheet, out);
        if (Math.abs(this[angle]) > limit) {
            this[angle] = Math.sign(this[angle]) * limit;
            if (this[rate] * this[angle] > 0) {
                const struck = Math.abs(this[rate]);
                this[rate] *= -0.12;
                return struck;
            }
        }
        return 0;
    }

    /**
     * Keeps the boat off the bottom, out of the jetty, and within its range of the island.
     *
     * @param {number} time - The island's clock.
     * @param {number} h - The step's length.
     */
    bump(time, h) {
        const { island } = this;
        const fx = -Math.sin(this.heading);
        const fz = -Math.cos(this.heading);
        const sx = Math.cos(this.heading);
        const sz = -Math.sin(this.heading);
        this.aground = false;

        // where the keel, the rudder or the forefoot reaches the bottom, the boat is pushed back
        // the way the bottom falls away
        for (const [px, pz, depth] of KEEL_POINTS) {
            const wx = this.x + sx * px - fx * pz;
            const wz = this.z + sz * px - fz * pz;
            const into = island.heightAt(wx, wz) - (waveHeight(island, wx, wz, time) - depth);
            if (into <= 0) continue;
            const e = 0.6;
            let nx = island.heightAt(wx - e, wz) - island.heightAt(wx + e, wz);
            let nz = island.heightAt(wx, wz - e) - island.heightAt(wx, wz + e);
            const slope = Math.hypot(nx, nz) / (2 * e);
            if (slope < 1e-3) {
                nx = -this.vx;
                nz = -this.vz;
            }
            const length = Math.hypot(nx, nz);
            if (length < 1e-9) continue;
            this.aground = true;
            this.scrape = Math.max(this.scrape, Math.hypot(this.vx, this.vz));
            this.push(wx - this.x, wz - this.z, nx / length, nz / length, into / Math.max(slope, 0.1), 0.15, 0.15);
        }

        // the jetty's walkway and its head, a little wider than their decks for the piles
        const ja = [JETTY.dirX, JETTY.dirZ];
        const jc = [-JETTY.dirZ, JETTY.dirX];
        for (const [pz, radius] of HULL_CIRCLES) {
            const cx = this.x - fx * pz;
            const cz = this.z - fz * pz;
            const a = (cx - JETTY.x) * ja[0] + (cz - JETTY.z) * ja[1];
            const c = (cx - JETTY.x) * jc[0] + (cz - JETTY.z) * jc[1];
            for (const [a0, a1, half] of [[-9, JETTY.length, JETTY.width * 0.5 + 0.1], [JETTY.length, JETTY.length + JETTY.headDepth, JETTY.headWidth * 0.5 + 0.1]]) {
                const na = a - math.clamp(a, a0, a1);
                const nc = c - math.clamp(c, -half, half);
                let d = Math.hypot(na, nc);
                if (d >= radius) continue;
                let ua;
                let uc;
                if (d > 1e-6) {
                    ua = na / d;
                    uc = nc / d;
                } else {
                    // its middle inside: out the nearest side
                    const sides = [[a - a0, -1, 0], [a1 - a, 1, 0], [c + half, 0, -1], [half - c, 0, 1]].sort((p, q) => p[0] - q[0]);
                    d = -sides[0][0];
                    ua = sides[0][1];
                    uc = sides[0][2];
                }
                const nx = ja[0] * ua + jc[0] * uc;
                const nz = ja[1] * ua + jc[1] * uc;
                this.knock = Math.max(this.knock, this.push(cx - nx * radius - this.x, cz - nz * radius - this.z, nx, nz, radius - d, 0.2, 0));
            }
        }

        // and far out at sea, the swell turns it back
        const r = Math.hypot(this.x, this.z);
        if (r > SAIL_RANGE) {
            const ox = this.x / r;
            const oz = this.z / r;
            const out = Math.max(this.vx * ox + this.vz * oz, 0);
            const back = (r - SAIL_RANGE) * 0.05 + out * 0.5;
            this.vx -= ox * back * h;
            this.vz -= oz * back * h;
        }
    }

    /**
     * Pushes the boat out of something it has run into, at a point, the way out: moved out of it,
     * and if it was still going into it, struck back, the blow turning it about its middle, and
     * held back along it by the friction.
     *
     * @param {number} rx - Where it touches, world x from the boat's middle.
     * @param {number} rz - World z from its middle.
     * @param {number} nx - The way out, world x.
     * @param {number} nz - The way out, world z.
     * @param {number} into - How far in it is.
     * @param {number} bounce - How much of its speed into it comes back.
     * @param {number} friction - How hard it drags along it.
     * @returns {number} How fast it struck it, in meters a second, if it was still going into it,
     * or 0.
     */
    push(rx, rz, nx, nz, into, bounce, friction) {
        const move = Math.min(into, 0.05);
        this.x += nx * move;
        this.z += nz * move;
        const pvx = this.vx + this.yawRate * rz;
        const pvz = this.vz - this.yawRate * rx;
        const vn = pvx * nx + pvz * nz;
        if (vn >= 0) return 0;
        const m = 1 / HULL.mass;
        const arm = rz * nx - rx * nz;
        const j = -(1 + bounce) * vn / (m + arm * arm / HULL.yaw);
        this.vx += j * nx * m;
        this.vz += j * nz * m;
        this.yawRate += j * arm / HULL.yaw;
        const tx = -nz;
        const tz = nx;
        const vt = (this.vx + this.yawRate * rz) * tx + (this.vz - this.yawRate * rx) * tz;
        const tarm = rz * tx - rx * tz;
        const jt = math.clamp(-vt / (m + tarm * tarm / HULL.yaw), -friction * j, friction * j);
        this.vx += jt * tx * m;
        this.vz += jt * tz * m;
        this.yawRate += jt * tarm / HULL.yaw;
        return -vn;
    }
}

/**
 * A sail's cloth (see buildSail), simulated in the boat's frame, in small steps of extended
 * position based dynamics with one pass over its constraints each. Its luff is held, in the
 * mast's track or along the forestay, and its clew, at the boom's end or by its sheet, which move
 * it as the boom swings or the jib is let out (see NoonBoat). Each step, every other point of it
 * falls under its own weight and is pushed by the wind, which presses on each triangle of the
 * cloth square to it, as the square of how fast the air meets it there, so the cloth fills, and is
 * held back by the air it moves through; then the cloth keeps the lengths between its points, each
 * as readily as it gives (see SAIL_COMPLIANCE), and its points are kept out of the spars and the
 * rigging it might reach (see SAIL_OBSTACLES).
 */
class SailCloth {
    /**
     * @param {ReturnType<typeof buildSail>} sail - The cloth, as it is cut.
     * @param {number[][][]} obstacles - What it is kept out of: each a capsule, from one end to the
     * other, and its radius.
     * @param {{ origin: number[], axis: number[], turns: number[] }} swing - What the sail turns
     * about as it is let out, through a point and along a unit axis, and the turns from its cut
     * that it may come to, in radians: whatever the cloth may reach in any of them it is kept out of.
     */
    constructor(sail, obstacles, swing) {
        const { count, flat, shape, triangles, links, rest, kinds, luff, clew, width, height, frame } = sail;
        this.count = count;
        this.clew = clew;
        // its corners, as the water reflects it (see NoonBoat): its tack, its head, its clew, and
        // the middle of its leech
        this.corners = [luff[0], luff[luff.length - 1], clew, luff[Math.round((luff.length - 1) / 2) + 1] - 1];
        this.triangles = triangles;
        this.position = new Float32Array(count * 3);
        this.previous = new Float32Array(count * 3);
        this.velocity = new Float32Array(count * 3);
        this.force = new Float32Array(count * 3);
        this.normal = new Float32Array(count * 3);
        // the wind over each triangle, for a frame; how much harder it blows at its height; and
        // how near the triangle is to the cloth's free edges, its leech and its foot, where the
        // air shed off them tugs at it
        this.wind = new Float32Array(triangles.length);
        this.shear = new Float32Array(triangles.length / 3);
        this.edge = new Float32Array(triangles.length / 3);

        // the cloth as cut, in the boat's frame: from its tack, across from its luff, up it and
        // to leeward
        const { tack, up, across, leeward } = frame;
        const x = this.position;
        for (let i = 0; i < count; i++) {
            const u = shape[i * 3];
            const v = shape[i * 3 + 1];
            const depth = shape[i * 3 + 2];
            for (let k = 0; k < 3; k++) {
                x[i * 3 + k] = tack[k] + across[k] * u + up[k] * v + leeward[k] * depth;
            }
        }

        // each point's share of the cloth's weight, a third of each triangle round it, but for
        // those held; and the wind over each triangle, a little harder the higher it is above the
        // water, as over the sea it is slowed less (as the height's ninth root)
        const mass = new Float32Array(count);
        for (let t = 0; t < triangles.length; t += 3) {
            const a = triangles[t];
            const b = triangles[t + 1];
            const c = triangles[t + 2];
            const area = 0.5 * Math.abs(
                (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) -
                (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1])
            );
            mass[a] += area * SAIL_WEIGHT / 3;
            mass[b] += area * SAIL_WEIGHT / 3;
            mass[c] += area * SAIL_WEIGHT / 3;
            this.shear[t / 3] = Math.pow((x[a * 3 + 1] + x[b * 3 + 1] + x[c * 3 + 1]) / 12, 0.11);
            const fx = (flat[a * 2] + flat[b * 2] + flat[c * 2]) / 3;
            const fy = (flat[a * 2 + 1] + flat[b * 2 + 1] + flat[c * 2 + 1]) / 3;
            const leech = Math.max(1 - (width(fy / height) - fx) / 0.6, 0);
            const foot = sail.foot ? Math.max(1 - fy / 0.5, 0) * 0.6 : 0;
            this.edge[t / 3] = Math.max(leech, foot) ** 2;
        }
        this.inverseMass = Float32Array.from(mass, m => 1 / m);
        for (const i of luff) this.inverseMass[i] = 0;
        this.inverseMass[clew] = 0;
        // the cloth as it is cut, to set it again; and where its clew is held, from the frame's
        // start to its end (see update)
        this.cut = x.slice();
        this.clewFrom = Array.from(x.subarray(clew * 3, clew * 3 + 3));
        this.clewTo = this.clewFrom.slice();

        // the lengths kept, but between points both held: each pair as where its points are in
        // the positions and how readily each moves, its length, and how readily it gives
        const w = this.inverseMass;
        const kept = [];
        for (let l = 0; l < rest.length; l++) {
            if (w[links[l * 2]] + w[links[l * 2 + 1]] > 0) kept.push(l);
        }
        this.links = Uint16Array.from(kept.flatMap(l => [links[l * 2] * 3, links[l * 2 + 1] * 3]));
        this.linkWeights = Float32Array.from(kept.flatMap(l => [w[links[l * 2]], w[links[l * 2 + 1]]]));
        this.rest = Float32Array.from(kept, l => rest[l]);
        this.compliance = Float32Array.from(kept, l => SAIL_COMPLIANCE[kinds[l]]);

        // what the cloth is kept out of, each capsule as where it starts, the way to where it
        // ends, one over that length squared, and its radius, and where it was at the frame's
        // start, as it may move (see moveCapsule); and the points of the cloth that might reach
        // it, those within a meter of it as cut, turned any way the sail is let out
        const turned = swing.turns.map(turn => this.turnedCut(swing, turn));
        this.capsules = obstacles.map(([a, b, radius]) => {
            const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const shape = new Float32Array([...a, ...ab, 1 / (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]), radius]);
            const near = [];
            for (let i = 0; i < count; i++) {
                if (this.inverseMass[i] > 0 && turned.some(points => this.capsuleDistance(shape, i, points) < 1)) near.push(i * 3);
            }
            return { shape, from: shape.slice(0, 6), to: shape.slice(0, 6), near: new Uint16Array(near) };
        });
        this.updateNormals();
    }

    /**
     * The cloth as cut, turned about the axis it swings on.
     *
     * @param {{ origin: number[], axis: number[] }} swing - The axis (see the constructor).
     * @param {number} turn - How far to turn it, in radians.
     * @returns {Float32Array} The points.
     */
    turnedCut({ origin, axis }, turn) {
        const out = new Float32Array(this.position.length);
        const c = Math.cos(turn);
        const s = Math.sin(turn);
        const [kx, ky, kz] = axis;
        for (let i = 0; i < out.length; i += 3) {
            const vx = this.position[i] - origin[0];
            const vy = this.position[i + 1] - origin[1];
            const vz = this.position[i + 2] - origin[2];
            const dot = (kx * vx + ky * vy + kz * vz) * (1 - c);
            out[i] = origin[0] + vx * c + (ky * vz - kz * vy) * s + kx * dot;
            out[i + 1] = origin[1] + vy * c + (kz * vx - kx * vz) * s + ky * dot;
            out[i + 2] = origin[2] + vz * c + (kx * vy - ky * vx) * s + kz * dot;
        }
        return out;
    }

    /** Sets the cloth as it is cut again, still, its clew where it was cut. */
    reset() {
        this.position.set(this.cut);
        this.previous.set(this.cut);
        this.velocity.fill(0);
        for (const { shape, from, to } of this.capsules) {
            from.set(to);
            shape.set(to);
            shape[6] = 1 / (to[3] * to[3] + to[4] * to[4] + to[5] * to[5]);
        }
        const i = this.clew * 3;
        for (let k = 0; k < 3; k++) {
            this.clewFrom[k] = this.clewTo[k] = this.cut[i + k];
        }
        this.updateNormals();
    }

    /**
     * Moves one of the capsules the cloth is kept out of, over the next update, as the boom
     * swings.
     *
     * @param {number} index - The capsule (see SAIL_OBSTACLES).
     * @param {number[]} a - Where it starts now.
     * @param {number[]} b - Where it ends.
     */
    moveCapsule(index, a, b) {
        this.capsules[index].to.set([a[0], a[1], a[2], b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    }

    /**
     * How far a point of the cloth is from a capsule's axis.
     *
     * @param {Float32Array} shape - The capsule (see the constructor).
     * @param {number} i - The point.
     * @param {Float32Array} [x] - The cloth's points, if not where they are now.
     * @returns {number} The distance.
     */
    capsuleDistance(shape, i, x = this.position) {
        const px = x[i * 3] - shape[0];
        const py = x[i * 3 + 1] - shape[1];
        const pz = x[i * 3 + 2] - shape[2];
        const t = Math.min(Math.max((px * shape[3] + py * shape[4] + pz * shape[5]) * shape[6], 0), 1);
        return Math.hypot(px - shape[3] * t, py - shape[4] * t, pz - shape[5] * t);
    }

    /**
     * Moves the cloth on.
     *
     * @param {number} dt - How long to move it on by, in seconds.
     * @param {number} time - The island's clock.
     * @param {Vec3} wind - The wind the sail meets, in the boat's frame: the trade wind, less the
     * boat's own way through the air.
     * @param {Vec3} gravity - Gravity, in the boat's frame.
     * @param {number[]} [clew] - Where its clew is held at the end of it, if it is moved.
     * @returns {boolean} Whether it moved.
     */
    update(dt, time, wind, gravity, clew) {
        if (!(dt > 0)) return false;
        dt = Math.min(dt, 1 / 30);
        this.clewFrom.splice(0, 3, ...this.clewTo);
        if (clew) {
            this.clewTo.splice(0, 3, ...clew);
        }

        // The wind over each triangle: as fast as it blows on the sail, in eddies it carries along
        // with it at its own speed, and near the cloth's free edges, beating with the air shed off
        // them, in waves running up the leech
        const speed = Math.max(wind.length(), 1e-6);
        const wx = wind.x / speed;
        const wy = wind.y / speed;
        const wz = wind.z / speed;
        const { position: x, triangles, shear, edge } = this;
        const air = this.wind;
        for (let t = 0; t < triangles.length; t += 3) {
            const a = triangles[t] * 3;
            const b = triangles[t + 1] * 3;
            const c = triangles[t + 2] * 3;
            const cx = (x[a] + x[b] + x[c]) / 3;
            const cy = (x[a + 1] + x[b + 1] + x[c + 1]) / 3;
            const cz = (x[a + 2] + x[b + 2] + x[c + 2]) / 3;
            const down = cx * wx + cz * wz;
            const across = cz * wx - cx * wz;
            const eddy = 1 +
                0.18 * Math.sin(1.1 * down - 7 * time + 0.8 * across + 0.5 * cy) +
                0.1 * Math.sin(2.3 * down - 14.6 * time + 0.9 * across - 1.3 * cy) +
                0.35 * edge[t / 3] * Math.sin(13.8 * time - 2.6 * cy + 1.7 * across);
            const m = speed * shear[t / 3] * eddy;
            air[t] = wx * m;
            air[t + 1] = wy * m;
            air[t + 2] = wz * m;
        }

        // and in small steps, the clew and the capsules moving through each, from where they were
        // to where they are now
        const steps = Math.min(Math.ceil(dt * SAIL_RATE), 16);
        const c = this.clew * 3;
        for (let s = 0; s < steps; s++) {
            const f = (s + 1) / steps;
            for (let k = 0; k < 3; k++) {
                x[c + k] = this.clewFrom[k] + (this.clewTo[k] - this.clewFrom[k]) * f;
            }
            for (const { shape, from, to } of this.capsules) {
                for (let k = 0; k < 6; k++) {
                    shape[k] = from[k] + (to[k] - from[k]) * f;
                }
                shape[6] = 1 / (shape[3] * shape[3] + shape[4] * shape[4] + shape[5] * shape[5]);
            }
            this.step(dt / steps, gravity);
        }
        for (const { from, to } of this.capsules) {
            from.set(to);
        }
        this.updateNormals();
        return true;
    }

    /**
     * One small step.
     *
     * @param {number} h - Its length, in seconds.
     * @param {Vec3} gravity - Gravity, in the boat's frame.
     */
    step(h, gravity) {
        const { count, position: x, previous, velocity: v, force: f, inverseMass: w, triangles, links, linkWeights, rest, compliance, capsules } = this;
        const air = this.wind;

        // The wind's push on each triangle, square to it, shared among its corners: the area
        // times the square of the air's speed through it, which is the cross product of two of its
        // edges, n, over twice that area, so the push is n times the air's speed along n, squared,
        // over n's length squared, over two
        f.fill(0);
        const k = SAIL_PRESSURE / 6;
        for (let t = 0; t < triangles.length; t += 3) {
            const a = triangles[t] * 3;
            const b = triangles[t + 1] * 3;
            const c = triangles[t + 2] * 3;
            const e1x = x[b] - x[a];
            const e1y = x[b + 1] - x[a + 1];
            const e1z = x[b + 2] - x[a + 2];
            const e2x = x[c] - x[a];
            const e2y = x[c + 1] - x[a + 1];
            const e2z = x[c + 2] - x[a + 2];
            const nx = e1y * e2z - e1z * e2y;
            const ny = e1z * e2x - e1x * e2z;
            const nz = e1x * e2y - e1y * e2x;
            const rx = air[t] - (v[a] + v[b] + v[c]) / 3;
            const ry = air[t + 1] - (v[a + 1] + v[b + 1] + v[c + 1]) / 3;
            const rz = air[t + 2] - (v[a + 2] + v[b + 2] + v[c + 2]) / 3;
            const through = rx * nx + ry * ny + rz * nz;
            const s = k * through * Math.abs(through) / (nx * nx + ny * ny + nz * nz + 1e-12);
            f[a] += s * nx;
            f[a + 1] += s * ny;
            f[a + 2] += s * nz;
            f[b] += s * nx;
            f[b + 1] += s * ny;
            f[b + 2] += s * nz;
            f[c] += s * nx;
            f[c + 1] += s * ny;
            f[c + 2] += s * nz;
        }

        // Each point falls, is pushed, and moves on
        const damping = Math.exp(-SAIL_DAMPING * h);
        for (let i = 0; i < count; i++) {
            const i3 = i * 3;
            previous[i3] = x[i3];
            previous[i3 + 1] = x[i3 + 1];
            previous[i3 + 2] = x[i3 + 2];
            const wi = w[i];
            if (wi === 0) continue;
            v[i3] = (v[i3] + h * (gravity.x + f[i3] * wi)) * damping;
            v[i3 + 1] = (v[i3 + 1] + h * (gravity.y + f[i3 + 1] * wi)) * damping;
            v[i3 + 2] = (v[i3 + 2] + h * (gravity.z + f[i3 + 2] * wi)) * damping;
            x[i3] += h * v[i3];
            x[i3 + 1] += h * v[i3 + 1];
            x[i3 + 2] += h * v[i3 + 2];
        }

        // The lengths kept between its points
        const stiffness = 1 / (h * h);
        for (let l = 0; l < rest.length; l++) {
            const i3 = links[l * 2];
            const j3 = links[l * 2 + 1];
            const wi = linkWeights[l * 2];
            const wj = linkWeights[l * 2 + 1];
            const dx = x[j3] - x[i3];
            const dy = x[j3 + 1] - x[i3 + 1];
            const dz = x[j3 + 2] - x[i3 + 2];
            const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (length < 1e-9) continue;
            const lambda = (rest[l] - length) / ((wi + wj + compliance[l] * stiffness) * length);
            x[i3] -= wi * lambda * dx;
            x[i3 + 1] -= wi * lambda * dy;
            x[i3 + 2] -= wi * lambda * dz;
            x[j3] += wj * lambda * dx;
            x[j3 + 1] += wj * lambda * dy;
            x[j3 + 2] += wj * lambda * dz;
        }

        // Its points kept out of the spars and the shroud
        for (let c = 0; c < capsules.length; c++) {
            const { shape, near } = capsules[c];
            const [ax, ay, az, abx, aby, abz, inverseLength, radius] = shape;
            for (let k = 0; k < near.length; k++) {
                const i3 = near[k];
                const px = x[i3] - ax;
                const py = x[i3 + 1] - ay;
                const pz = x[i3 + 2] - az;
                const t = Math.min(Math.max((px * abx + py * aby + pz * abz) * inverseLength, 0), 1);
                const dx = px - abx * t;
                const dy = py - aby * t;
                const dz = pz - abz * t;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 >= radius * radius || d2 < 1e-12) continue;
                const push = radius / Math.sqrt(d2) - 1;
                x[i3] += dx * push;
                x[i3 + 1] += dy * push;
                x[i3 + 2] += dz * push;
            }
        }

        // The way each point moved, for the next step
        const over = 1 / h;
        for (let i = 0; i < count * 3; i++) {
            v[i] = (x[i] - previous[i]) * over;
        }
    }

    /**
     * Shades the cloth smoothly: each point's normal the sum of those of the triangles round it,
     * each as large as the triangle.
     */
    updateNormals() {
        const { count, position: x, normal: n, triangles } = this;
        n.fill(0);
        for (let t = 0; t < triangles.length; t += 3) {
            const a = triangles[t] * 3;
            const b = triangles[t + 1] * 3;
            const c = triangles[t + 2] * 3;
            const e1x = x[b] - x[a];
            const e1y = x[b + 1] - x[a + 1];
            const e1z = x[b + 2] - x[a + 2];
            const e2x = x[c] - x[a];
            const e2y = x[c + 1] - x[a + 1];
            const e2z = x[c + 2] - x[a + 2];
            const nx = e1y * e2z - e1z * e2y;
            const ny = e1z * e2x - e1x * e2z;
            const nz = e1x * e2y - e1y * e2x;
            n[a] += nx;
            n[a + 1] += ny;
            n[a + 2] += nz;
            n[b] += nx;
            n[b + 1] += ny;
            n[b + 2] += nz;
            n[c] += nx;
            n[c + 1] += ny;
            n[c + 2] += nz;
        }
        for (let i = 0; i < count * 3; i += 3) {
            const scale = 1 / (Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) + 1e-12);
            n[i] *= scale;
            n[i + 1] *= scale;
            n[i + 2] *= scale;
        }
    }
}

/**
 * The boat, a day-sailing keelboat: moored alongside the jetty's head, riding the lagoon's gentle
 * swell, its sails set and filling in the trade wind, which blows from astern; or under way, its
 * helm put over by NoonHelm (see Sailing), its fenders brought aboard, its boom and jib swinging
 * where the wind and their sheets put them, and heeling to the wind. Its mainsail is printed with
 * the PlayCanvas mark and name, and both sails are simulated as cloth (see SailCloth). What it
 * strikes as it sails is heard: each time it moves on, it fires noon:strike on the app for each
 * thing it struck hard enough (see STRIKES), with what and how hard (see NoonAudio).
 */
export class NoonBoat extends Script {
    static scriptName = 'noonBoat';

    /**
     * Where the helm is put while the boat sails: from -1, hard over to turn to port, to 1, to
     * starboard.
     */
    helm = 0;

    /** Whether the boat is under way. */
    _sailing = false;

    /**
     * Its wake (see boatWakeGLSL): its bow's track, newest first, the first point where the bow
     * is now and each of the rest laid BOAT_TRACK_STEP seconds before the one ahead of it, each
     * where it was, how fast the boat went, and how far back along the track it is; how many
     * points there are, and when the last was laid.
     */
    _track = new Float32Array(BOAT_TRACK * 4);

    _tracked = 0;

    _trackLaid = 0;

    _trackParams = [0, BOAT_PLAN.waterline.half * 2, BOAT_PLAN.waterline.beam, 0];

    _wakeRange = [BOAT_WAKE_SLOPE, BOAT_WAKE_FOCUS];

    _wakeArea = [0, 0, BOAT_WAKE_SIZE, BOAT_WAKE_SIZE / WAKE_TEXELS];

    _wakeParams = [0, 0, 1 / BOAT_WAKE_SIZE, 0];

    /** What draws the wake map, made the first time the boat sails, and the part it draws. */
    _wakePass = null;

    _wakeDrawn = new Vec4();

    initialize() {
        this.island = getIsland(this.app);
        const device = this.app.graphicsDevice;
        const { skin, deck, paint, wood, spars, boom, fenders, wire, rope } = buildBoat();
        // the running rigging, rebuilt as the sails swing: as they are moored, to start with
        const running = new Geo();
        buildRunningRigging(running, RIG.boom.angle * DEG, jibClewAt(RIG.jib.angle * DEG));
        // the shade the hull, its deck and cockpit, its fittings, its woodwork and its spars throw
        // on each other, baked once into a map of their own, a texel every 1.6 cm; the boom,
        // which swings, and the fenders, which come aboard, take it but throw none; the wire and
        // the rope take none, all of it on the one texel of an unshaded map
        const baked = [skin, deck, paint, wood, spars, boom, fenders];
        const size = unwrap(baked, { density: 64 });
        for (const geo of [wire, rope, running]) {
            geo.uvs1 = new Array(geo.count * 2).fill(0);
        }
        const meshes = new Map([...baked, wire, rope].map(geo => [geo, buildMesh(device, geo)]));
        const runningMesh = new Mesh(device);
        runningMesh.clear(true, false);
        runningMesh.setPositions(running.positions);
        runningMesh.setNormals(running.normals);
        runningMesh.setUvs(0, running.uvs);
        runningMesh.setUvs(1, running.uvs1);
        runningMesh.setColors(running.colors);
        runningMesh.setIndices(running.indices);
        runningMesh.update();
        this._runningMesh = runningMesh;
        const occlusion = bakeOcclusionMap(device, {
            name: 'boat-occlusion',
            size,
            parts: baked.map(geo => ({ mesh: meshes.get(geo), reach: 1.1 })),
            occluders: [skin, deck, paint, wood, spars],
            rays: 24
        });
        const unshaded = unshadedOcclusion(device);
        const skinMaterial = islandMaterial({ name: 'boat-skin', ...bakedOcclusion(occlusion), gloss: 0.72 }, { ...hullChunks(BOAT), lightFunctionShadowPS: nearShadowGLSL(device) });
        // the deck and the cockpit, gelcoat with its non-skid, and the woodwork stay dry
        const deckMaterial = propMaterial(device, occlusion, { name: 'boat-deck', diffuseMap: canvasTexture(device, paintDeck(), 'boat-deck', true, false), gloss: 0.62 }, true);
        const paintMaterial = propMaterial(device, occlusion, { name: 'boat-paint', gloss: 0.72 });
        const woodMaterial = propMaterial(device, occlusion, { name: 'boat-wood', diffuseMap: canvasTexture(device, paintWood(), 'boat-wood'), gloss: 0.6 }, true);
        // the spars anodized aluminum, their fittings black; the wire stainless steel; the rope
        // braided polyester
        const sparMaterial = propMaterial(device, occlusion, { name: 'boat-spars', metalness: 0.8, gloss: 0.62 });
        const wireMaterial = propMaterial(device, unshaded, { name: 'boat-wire', metalness: 0.9, gloss: 0.75 });
        const ropeMaterial = propMaterial(device, unshaded, { name: 'boat-rope', gloss: 0.3 });
        const make = (mesh, material, shadows = true) => {
            const mi = new MeshInstance(mesh, material);
            mi.castShadow = shadows;
            return mi;
        };
        this._fenders = make(meshes.get(fenders), paintMaterial);

        this.hull = new Entity('hull');
        this.hull.addComponent('render', {
            meshInstances: [
                make(meshes.get(skin), skinMaterial), make(meshes.get(deck), deckMaterial), make(meshes.get(paint), paintMaterial),
                make(meshes.get(wood), woodMaterial), make(meshes.get(spars), sparMaterial),
                // (the wire is too fine to cast a shadow the shadow map could hold)
                make(meshes.get(wire), wireMaterial, false), make(meshes.get(rope), ropeMaterial), make(runningMesh, ropeMaterial),
                this._fenders
            ],
            castShadows: true,
            receiveShadows: true
        });
        this.entity.addChild(this.hull);

        // The boom, swinging about its gooseneck
        this._boomPivot = new Entity('boom-pivot');
        this._boomPivot.setLocalPosition(GOOSENECK[0], GOOSENECK[1], GOOSENECK[2]);
        const boomEntity = new Entity('boom');
        boomEntity.setLocalPosition(-GOOSENECK[0], -GOOSENECK[1], -GOOSENECK[2]);
        boomEntity.addComponent('render', { meshInstances: [make(meshes.get(boom), sparMaterial)], castShadows: true, receiveShadows: true });
        this._boomPivot.addChild(boomEntity);
        this.hull.addChild(this._boomPivot);

        // The sails: each a cloth, simulated, in a mesh rewritten each frame, two sided; the
        // mainsail printed with the PlayCanvas mark and name, the jib plain (see sailChunks). The
        // mainsail swings with the boom about its gooseneck, and the jib about its forestay
        const markMap = canvasTexture(device, paintSailMark(), 'boat-sail-mark', false, false);
        const wordMap = canvasTexture(device, paintSailWord(), 'boat-sail-word', false, false);
        const offCloth = [-4, -4, 1, 1];
        const swings = {
            main: { origin: GOOSENECK, axis: [0, 1, 0], turns: [-85, -60, -30, -10, 0, 10, 30, 60, 85].map(a => (a - RIG.boom.angle) * DEG) },
            jib: { origin: SAIL_FRAMES.jib.tack, axis: SAIL_FRAMES.jib.up, turns: [-55, -35, -12, 0, 12, 35, 55].map(a => (a - RIG.jib.angle) * DEG) }
        };
        this.sails = ['main', 'jib'].map((name) => {
            const cut = SAILS[name];
            const sail = buildSail(cut);
            const cloth = new SailCloth(sail, SAIL_OBSTACLES[name], swings[name]);
            const mesh = new Mesh(device);
            mesh.clear(true, false);
            mesh.setPositions(cloth.position);
            mesh.setNormals(cloth.normal);
            mesh.setUvs(0, sail.uvs);
            mesh.setIndices(sail.triangles);
            mesh.update();
            const material = islandMaterial({
                name: `boat-${name}`,
                diffuseMap: canvasTexture(device, paintSail(cut), `boat-${name}`, true, false),
                gloss: 0.42,
                cull: CULLFACE_NONE,
                twoSidedLighting: true
            }, sailChunks);
            material.setParameter('sailMarkMap', markMap);
            material.setParameter('sailWordMap', wordMap);
            material.setParameter('sailMarkRect', name === 'main' ? sailPrintUv(SAIL_PRINT.mark) : offCloth);
            material.setParameter('sailWordRect', name === 'main' ? sailPrintUv(SAIL_PRINT.word) : offCloth);
            return { cloth, mesh, instance: new MeshInstance(mesh, material) };
        });
        const sailEntity = new Entity('sails');
        sailEntity.addComponent('render', { meshInstances: this.sails.map(sail => sail.instance), castShadows: true, receiveShadows: true });
        this.hull.addChild(sailEntity);

        // the boat as the water's shaders see it (see update)
        const scope = device.scope;
        this._frameUniform = scope.resolve('islandBoatFrame');
        this._sailsUniform = scope.resolve('islandBoatSails[0]');
        this._mooredUniform = scope.resolve('islandBoatMoored');
        this._frame = new Float32Array(16);
        this._corners = new Float32Array(9 * 3);

        this.motion = new Sailing(this.island);
        this.camera = this.app.root.findByName('camera');
        this.moor();
        this.app.fire('noon:built', this.entity);
    }

    /** Whether the boat is under way. */
    get sailing() {
        return this._sailing;
    }

    /** Casts off: the fenders come aboard, and the boat sails, its helm put over by NoonHelm. */
    sail() {
        this._sailing = true;
        this.helm = 0;
        this._fenders.visible = false;
        this._tracked = 0;
    }

    /**
     * Moors the boat at the jetty again, as it was, its sails set as they are moored (see RIG),
     * its fenders out, and its cloth filling afresh.
     */
    moor() {
        this._sailing = false;
        this.helm = 0;
        this.motion.moor();
        this._fenders.visible = true;
        // its wake goes with it
        this._tracked = 0;
        this._wakeParams[3] = 0;
        this.app.graphicsDevice.scope.resolve('islandWakeParams').setValue(this._wakeParams);
        this.sails[0].cloth.moveCapsule(SAIL_BOOM, GOOSENECK, boomPoint(this.motion.boom, RIG.boom.length));
        for (const { cloth } of this.sails) {
            cloth.reset();
        }
        this._rigged = null;
        this.settle = SAIL_SETTLE;
        this.update();
    }

    update(dt = 0) {
        const { island, motion } = this;
        const t = island.state.time;
        if (this._sailing && dt > 0) {
            motion.advance(dt, t, this.helm);
            for (const what in STRIKES) {
                if (motion[what] >= STRIKES[what]) {
                    this.app.fire('noon:strike', what, motion[what]);
                }
            }
        }
        this.entity.setPosition(motion.x, SEA_LEVEL, motion.z);
        this.entity.setEulerAngles(0, motion.heading * math.RAD_TO_DEG, 0);

        // the hull rides the water under it: heave with its middle, pitch bow to stern, roll
        // beam to beam, all slowed a little by its weight; and heels to the wind
        const wtm = this.entity.getWorldTransform();
        const sample = (x, z) => {
            wtm.transformPoint(_boatPoint.set(x, 0, z), _boatPoint);
            return waveHeight(island, _boatPoint.x, _boatPoint.z, t - 0.25);
        };
        const half = BOAT.length * 0.4;
        const bow = sample(0, -half);
        const stern = sample(0, half);
        const port = sample(-BOAT.beam * 0.45, 0);
        const starboard = sample(BOAT.beam * 0.45, 0);
        const middle = (bow + stern + port + starboard) * 0.25;
        this.hull.setLocalPosition(0, middle, 0);
        this.hull.setLocalEulerAngles(
            Math.atan2(bow - stern, half * 2) * math.RAD_TO_DEG * 0.7,
            0,
            Math.atan2(starboard - port, BOAT.beam * 0.9) * math.RAD_TO_DEG * 0.7 - motion.heel * math.RAD_TO_DEG
        );

        // the boom and the jib, swung, the jib's clew drawn in as it crosses the foredeck, and
        // the sheets and the vang led to them
        this._boomPivot.setLocalEulerAngles(0, (motion.boom - RIG.boom.angle * DEG) * math.RAD_TO_DEG, 0);
        const mainClew = mainClewAt(motion.boom);
        const jibClew = jibClewAt(motion.jib, 1 - 0.3 * Math.exp(-((motion.jib / 0.15) ** 2)));
        this.sails[0].cloth.moveCapsule(SAIL_BOOM, GOOSENECK, boomPoint(motion.boom, RIG.boom.length));
        if (!this._rigged || Math.abs(this._rigged[0] - motion.boom) > 1e-4 || Math.abs(this._rigged[1] - motion.jib) > 1e-4) {
            const running = new Geo();
            buildRunningRigging(running, motion.boom, jibClew);
            this._runningMesh.setPositions(running.positions);
            this._runningMesh.setNormals(running.normals);
            this._runningMesh.update();
            this._rigged = [motion.boom, motion.jib];
        }

        // the sails fill in the wind they meet, in the boat's frame; once they have filled, a
        // sail out of the camera's view, or too far from it to tell it moving, is left as it
        // is, to move on again when it is seen
        _boatInverse.copy(this.hull.getWorldTransform()).invert();
        _boatInverse.transformVector(_sailWind.set(motion.apparent[0], 0, motion.apparent[1]), _sailWind);
        _boatInverse.transformVector(_sailGravity.set(0, -9.81, 0), _sailGravity);
        this.settle -= dt;
        const eye = this.camera.getPosition();
        const far = Math.hypot(eye.x - motion.x, eye.y - SEA_LEVEL, eye.z - motion.z) > SAIL_REACH;
        for (let i = 0; i < this.sails.length; i++) {
            const { cloth, mesh, instance } = this.sails[i];
            if (this.settle < 0) {
                const box = instance.aabb;
                _sailSphere.center.copy(box.center);
                _sailSphere.radius = box.halfExtents.length();
                if (far || this.camera.camera.frustum.containsSphere(_sailSphere) === 0) continue;
            }
            if (cloth.update(dt, t, _sailWind, _sailGravity, i === 0 ? mainClew : jibClew)) {
                mesh.setPositions(cloth.position);
                mesh.setNormals(cloth.normal);
                mesh.update();
            }
        }
        this._showToWater();
        if (this._sailing) {
            this._showWake(t);
        }
    }

    /**
     * Lays the bow's track and draws the boat's wake from it into the wake map (see
     * boatWakeGLSL), for the water and the floor to read, the map spread round the part of the
     * track whose wake is not yet gone, as far as it keeps the boat, and only that part drawn;
     * its texels lie still in the world as the boat moves. With no wake left, the shaders read
     * none.
     *
     * @param {number} time - The island's time.
     * @private
     */
    _showWake(time) {
        const { motion } = this;
        const track = this._track;
        const bow = BOAT_PLAN.waterline.half - BOAT_PLAN.waterline.middle;
        const bx = motion.x - Math.sin(motion.heading) * bow;
        const bz = motion.z - Math.cos(motion.heading) * bow;
        // (laid on the beat, unless the beat was lost, as it is while the page is hidden)
        if (this._tracked === 0 || time - this._trackLaid >= BOAT_TRACK_STEP) {
            track.copyWithin(4, 0, (BOAT_TRACK - 1) * 4);
            this._tracked = Math.min(this._tracked + 1, BOAT_TRACK);
            this._trackLaid = this._tracked === 1 || time - this._trackLaid > BOAT_TRACK_STEP * 2 ? time : this._trackLaid + BOAT_TRACK_STEP;
        }
        track[0] = bx;
        track[1] = bz;
        track[2] = Math.max(motion.speed, 0);

        // the box round the wake: each point of the track that still has one, as far round it as
        // its waves have spread since, and its white water
        const box = [bx - 4, bz - 4, bx + 4, bz + 4];
        const since = time - this._trackLaid;
        let any = false;
        let run = 0;
        for (let i = 0; i < this._tracked; i++) {
            const j = i * 4;
            if (i > 0) {
                run += Math.hypot(track[j] - track[j - 4], track[j + 1] - track[j - 3]);
            }
            track[j + 3] = run;
            const age = i === 0 ? 0 : since + (i - 1) * BOAT_TRACK_STEP;
            if (age < BOAT_WAKE_LIFE && track[j + 2] > 0.3) {
                any = true;
                const spread = run * 0.36 + 3;
                box[0] = Math.min(box[0], track[j] - spread);
                box[1] = Math.min(box[1], track[j + 1] - spread);
                box[2] = Math.max(box[2], track[j] + spread);
                box[3] = Math.max(box[3], track[j + 1] + spread);
            }
        }
        const scope = this.app.graphicsDevice.scope;
        const params = this._wakeParams;
        params[3] = any ? 1 : 0;
        if (any) {
            const size = BOAT_WAKE_SIZE;
            const texel = size / WAKE_TEXELS;
            const keep = size * 0.5 - 14;
            const x = math.clamp((box[0] + box[2]) * 0.5, bx - keep, bx + keep);
            const z = math.clamp((box[1] + box[3]) * 0.5, bz - keep, bz + keep);
            params[0] = this._wakeArea[0] = Math.round(x / texel) * texel - size * 0.5;
            params[1] = this._wakeArea[1] = Math.round(z / texel) * texel - size * 0.5;
            const from = (v, at) => math.clamp(Math.floor((v - at) / texel), 0, WAKE_TEXELS - 1);
            const to = (v, at) => math.clamp(Math.ceil((v - at) / texel), 1, WAKE_TEXELS);
            const x0 = from(box[0], params[0]);
            const z0 = from(box[1], params[1]);
            this._wakeDrawn.set(x0, z0, Math.max(to(box[2], params[0]) - x0, 1), Math.max(to(box[3], params[1]) - z0, 1));
            this._trackParams[0] = this._tracked;
            this._trackParams[3] = since;
            scope.resolve('islandTrack[0]').setValue(track);
            scope.resolve('islandTrackParams').setValue(this._trackParams);
            scope.resolve('islandWakeArea').setValue(this._wakeArea);
            scope.resolve('islandWakeRange').setValue(this._wakeRange);
            if (!this._wakePass) {
                const device = this.app.graphicsDevice;
                const target = new RenderTarget({ name: 'island-boat-wake', colorBuffer: this.island.wakeMap, depth: false });
                const pass = new RenderPassShaderQuad(device);
                pass.name = 'IslandBoatWake';
                pass.shader = ShaderUtils.createShader(device, {
                    uniqueName: 'IslandBoatWake',
                    attributes: { aPosition: SEMANTIC_POSITION },
                    vertexChunk: 'quadVS',
                    fragmentGLSL: boatWakeGLSL
                });
                pass.init(target);
                pass.setClearColor(new Color(128 / 255, 128 / 255, 128 / 255, 0));
                pass.viewport = this._wakeDrawn;
                this._wakePass = pass;
                this.on('destroy', () => {
                    pass.destroy();
                    target.destroy();
                });
            }
            this._wakePass.render();
        }
        scope.resolve('islandWakeParams').setValue(params);
    }

    /**
     * Shows the boat to the water's shaders, for its reflection, its shade on the sun's glitter
     * and the sea kept out of its hull (see standingGLSL): the world into its frame, along it to
     * its bow, up and across it to starboard; its sails' corners in that frame, the mainsail's
     * four and the jib's three, as the cloth has them now, and the box round them and the mast;
     * and whether it lies at its mooring, where its hull sends out rings (see ringsGLSL).
     *
     * @private
     */
    _showToWater() {
        const inverse = _boatInverse.data;
        const frame = this._frame;
        for (let c = 0; c < 16; c += 4) {
            frame[c] = -inverse[c + 2];
            frame[c + 1] = inverse[c + 1];
            frame[c + 2] = inverse[c];
            frame[c + 3] = inverse[c + 3];
        }
        const corners = this._corners;
        const lo = [-RIG.mast.z - 0.1, 0, -0.1];
        const hi = [-RIG.mast.z + 0.1, RIG.mast.top, 0.1];
        let k = 0;
        for (let s = 0; s < 2; s++) {
            const { cloth } = this.sails[s];
            const x = cloth.position;
            for (let c = 0; c < (s === 0 ? 4 : 3); c++) {
                const i = cloth.corners[c] * 3;
                const point = [-x[i + 2], x[i + 1], x[i]];
                for (let a = 0; a < 3; a++) {
                    corners[k++] = point[a];
                    lo[a] = Math.min(lo[a], point[a] - 0.1);
                    hi[a] = Math.max(hi[a], point[a] + 0.1);
                }
            }
        }
        corners.set(lo, 21);
        corners.set(hi, 24);
        this._frameUniform.setValue(frame);
        this._sailsUniform.setValue(corners);
        this._mooredUniform.setValue(this._sailing ? 0 : 1);
    }
}

// ---------------------------------------------------------------------------------------------
// The far islands
// ---------------------------------------------------------------------------------------------

/**
 * The high islands out on the horizon, so the sea does not end in an empty line: each on a
 * bearing from the island (degrees, 0 toward +z, 90 toward +x), its distance and size in meters,
 * and how far its long axis turns from square to the view from the island. They lie where the
 * views from the island's shores look out to sea, south-southwest, west-southwest and north, and
 * east and southeast either side of the island, seen from out at sea in the west.
 */
const FAR_ISLANDS = [
    { bearing: -160, distance: 19000, turn: 12, length: 5500, width: 2600, peak: 900, spires: 5, sharp: 2.0, seed: 11 },
    { bearing: -112, distance: 24000, turn: -20, length: 3600, width: 2000, peak: 620, spires: 3, sharp: 1.7, seed: 23 },
    { bearing: 86, distance: 21000, turn: 18, length: 4800, width: 2500, peak: 760, spires: 4, sharp: 1.9, seed: 37 },
    { bearing: 142, distance: 16000, turn: -8, length: 2400, width: 1500, peak: 320, spires: 2, sharp: 1.4, seed: 41 },
    { bearing: 16, distance: 22000, turn: 25, length: 3200, width: 1800, peak: 520, spires: 3, sharp: 1.8, seed: 53 }
];

/**
 * The far islands: forested volcanic islands 15 to 25 km out, built from code (see
 * buildFarIsland), which the haze fades toward the sky's own color, paler at their feet, where
 * it is thickest (see farIslandChunks).
 */
export class NoonFarIslands extends Script {
    static scriptName = 'noonFarIslands';

    initialize() {
        const device = this.app.graphicsDevice;
        const material = islandMaterial({ name: 'far-islands', diffuseVertexColor: true, gloss: 0.15 }, farIslandChunks);
        const meshInstances = FAR_ISLANDS.map((island) => {
            const rng = random(9100 + island.seed);
            const geo = buildFarIsland(rng, island);
            const bearing = island.bearing * math.DEG_TO_RAD;
            const cx = Math.sin(bearing) * island.distance;
            const cz = Math.cos(bearing) * island.distance;
            // the long axis square to the view from the island, then turned
            const axis = bearing + (90 + island.turn) * math.DEG_TO_RAD;
            const ax = Math.sin(axis);
            const az = Math.cos(axis);
            const { positions: p, normals: n } = geo;
            for (let i = 0; i < p.length; i += 3) {
                const x = p[i];
                const z = p[i + 2];
                p[i] = cx + x * ax - z * az;
                p[i + 2] = cz + x * az + z * ax;
                const nx = n[i];
                const nz = n[i + 2];
                n[i] = nx * ax - nz * az;
                n[i + 2] = nx * az + nz * ax;
            }
            return new MeshInstance(buildMesh(device, geo), material);
        });
        this.entity.addComponent('render', { meshInstances, castShadows: false, receiveShadows: false });
        this.app.fire('noon:built', this.entity);
    }
}

// ---------------------------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------------------------

/**
 * The demo: a film of the island in shots, cut one to the next. Each shot is a straight, steady
 * move of the camera from where it starts to where it ends, as its position and the point it
 * looks at, through its own lens, a vertical field of view in degrees. It opens out at sea, cuts
 * in to the breakers on the reef, the lagoon, the jetty and the boat moored at its head, then
 * along the beach and into the palms, up the mountain and back out to sea, wide shots and close
 * ones in turn, so each cut changes the scale.
 *
 * @param {object} island - The island.
 * @returns {{ name: string, seconds: number, fov: number, from: { position: number[], target: number[] }, to: { position: number[], target: number[] } }[]} The shots, in order.
 */
const demoShots = (island) => {
    const ground = (x, z, above) => Math.max(island.heightAt(x, z), SEA_LEVEL) + above;
    const at = (xz, y) => [xz[0], y, xz[1]];
    const out = (angle, r) => [Math.cos(angle) * r, Math.sin(angle) * r];
    const deckEye = JETTY.deck + 1.65;
    const summit = [42, 150, -14];
    // a point in the boat's own frame, its bow to -z, from where it floats
    const onBoat = (x, y, z) => {
        const c = Math.cos(MOORING.heading);
        const s = Math.sin(MOORING.heading);
        return [MOORING.x + x * c + z * s, SEA_LEVEL + y, MOORING.z - x * s + z * c];
    };
    // a point on the beach, a height above the sand
    const onSand = (angle, inland, above) => {
        const [x, z] = onShore(angle, inland);
        return [x, ground(x, z, above), z];
    };
    const swashEye = onShore(2.79, 3.2);
    const swashTarget = onShore(2.95, -3);
    return [
        // low over the sea far out to the west, pushing in on the whole island
        {
            name: 'sea', seconds: 7, fov: 40,
            from: { position: at(out(2.74, 560), 28), target: [-30, 30, 10] },
            to: { position: at(out(2.74, 470), 24), target: [-30, 30, 10] }
        },
        // just off the reef, along the breakers standing on it and the foam they leave
        {
            name: 'breakers', seconds: 6, fov: 26,
            from: { position: at(out(0.25, breakRadius(0.25) + 14), 2), target: at(out(0.33, breakRadius(0.33) - 12), 0.6) },
            to: { position: at(out(0.27, breakRadius(0.27) + 14), 2), target: at(out(0.35, breakRadius(0.35) - 12), 0.6) }
        },
        // a meter above the lagoon, sliding past the coral heads in the clear shallows south of
        // the jetty
        {
            name: 'lagoon', seconds: 6, fov: 50,
            from: { position: at(onJetty(JETTY.length - 30, -5), 1.2), target: at(onJetty(JETTY.length - 24, -16), -2.6) },
            to: { position: at(onJetty(JETTY.length - 22, -5), 1.2), target: at(onJetty(JETTY.length - 16, -16), -2.6) }
        },
        // at the water, alongside the jetty's piles and the rings where the water meets them
        {
            name: 'piles', seconds: 6, fov: 45,
            from: { position: at(onJetty(18, 6), 0.6), target: at(onJetty(24, 0), 1) },
            to: { position: at(onJetty(30, 6), 0.6), target: at(onJetty(36, 0), 1) }
        },
        // close on the boat from off its starboard quarter, rising and swinging round to its
        // mainsail, full of the trade wind, and the mark printed on it, against the sky
        {
            name: 'boat', seconds: 6, fov: 55,
            from: { position: onBoat(3.5, 1.7, 9), target: onBoat(1, 3.6, -0.8) },
            to: { position: onBoat(5.6, 2.2, 7.6), target: onBoat(1, 3.9, -0.8) }
        },
        // the hero: from the jetty's head back along it to the beach, the palms and the peak
        {
            name: 'hero', seconds: 7, fov: 50,
            from: { position: at(onJetty(JETTY.length + 3, -1.6), deckEye), target: [12, 56, -12] },
            to: { position: at(onJetty(JETTY.length - 2, -1.6), deckEye), target: [12, 56, -12] }
        },
        // at the water's edge south of the jetty, the swash running up the sand
        {
            name: 'swash', seconds: 6, fov: 45,
            from: { position: at(swashEye, ground(...swashEye, 1.3)), target: at(swashTarget, 0.2) },
            to: { position: at(swashEye, ground(...swashEye, 1.1)), target: at(swashTarget, 0.2) }
        },
        // low along the beach to the west-northwest, round from the jetty's cove, over the wrack
        // the last tide left, the palms well back from the camera
        {
            name: 'wrack', seconds: 6, fov: 50,
            from: { position: onSand(3.603, 4.6, 0.45), target: onSand(3.648, 7.6, 0.05) },
            to: { position: onSand(3.615, 4.6, 0.45), target: onSand(3.66, 7.6, 0.05) }
        },
        // up into a palm's crown against the sky, its fronds moving in the wind
        {
            name: 'palm', seconds: 6, fov: 55,
            from: { position: onSand(3.12, 6, 1.25), target: at(onShore(3.12, 4), 14) },
            to: { position: onSand(3.125, 6, 1.25), target: at(onShore(3.125, 4), 14) }
        },
        // a long lens from out over the lagoon, craning up the jungle to the mountain's crown
        {
            name: 'mountain', seconds: 7, fov: 22,
            from: { position: at(out(2.9, 330), 18), target: [-10, 50, 0] },
            to: { position: at(out(2.9, 330), 60), target: summit }
        },
        // high and far out to the east, pulling back from the island, its reef and the islands
        // beyond
        {
            name: 'closing', seconds: 7, fov: 45,
            from: { position: at(out(0.4, 380), 120), target: [0, 30, 0] },
            to: { position: at(out(0.4, 500), 160), target: [0, 30, 0] }
        }
    ];
};

/** The ways round the island: filmed in the demo, and explored, on foot and under sail. */
const MODES = ['demo', 'explore'];

/**
 * Where the walker can take the boat out: the middle of the jetty's head, where the boat is moored,
 * and how near it the walker comes, in meters: anywhere on the head, or on the last few meters of
 * the jetty before it.
 */
const BOARDING = { at: onJetty(JETTY.length + JETTY.headDepth * 0.5), reach: 5 };

/**
 * Where the walker is set down when the boat is brought back: at the outer end of the jetty's
 * head, from where, facing the moored boat, it looks past the boat to the beach.
 */
const ASHORE = onJetty(JETTY.length + JETTY.headDepth - 0.7, -0.5);

/**
 * The camera's ways round the island, and the switch between them, its `mode`. In the demo, as
 * the page opens, the camera films the island shot by shot (see demoShots), round and round, until
 * the mode is set to explore: a click on the view, as wakes the page's sound, leaves it filming.
 * The page's `shot` query parameter, a shot's name or number, holds it on that one shot, for a
 * closer look or a recording. The app fires `noon:cut` with the shot at each cut, so what follows
 * the camera by easing can jump with it. Exploring, the walker carries it (see NoonWalk), and from
 * the jetty's head can take the boat out (see `aboard`), when the camera follows the boat instead
 * (see NoonHelm). The app fires `noon:mode` with the mode whenever it changes, and `noon:boat`
 * with how things stand with the boat whenever that changes: the walker 'near' enough to take it
 * out, 'aboard', or 'away'.
 */
export class NoonView extends Script {
    static scriptName = 'noonView';

    /**
     * The walker, with NoonWalk, which takes the camera while exploring on foot.
     *
     * @attribute
     * @type {EntityType}
     */
    walker = null;

    /**
     * The boat, with NoonHelm, which takes the camera while it is out.
     *
     * @attribute
     * @type {EntityType}
     */
    boat = null;

    /** @private */
    _mode = 'demo';

    /** @private */
    _aboard = false;

    /**
     * How things stood with the boat when the app last fired `noon:boat`.
     *
     * @private
     */
    _told = 'away';

    /**
     * Whether the mode is in force: it is only set going once every script has started, the
     * walker's among them.
     *
     * @private
     */
    _started = false;

    /**
     * The demo's shot in progress, by its index.
     *
     * @private
     */
    _shot = 0;

    /**
     * How far into the shot the camera is, in seconds.
     *
     * @private
     */
    _shotTime = 0;

    /**
     * The shot the demo is held on, by its index; -1 while it runs on from shot to shot.
     *
     * @private
     */
    _hold = -1;

    /**
     * How the camera goes round the island: 'demo' or 'explore'.
     *
     * @attribute
     * @type {string}
     */
    set mode(value) {
        if (!MODES.includes(value) || value === this._mode) return;
        const from = this._mode;
        this._mode = value;
        if (this._started) {
            this._switch(from);
        }
    }

    get mode() {
        return this._mode;
    }

    /**
     * Whether the boat is out. Set, the walker steps aboard, the boat casts off, and the camera
     * comes round behind it (see NoonHelm); cleared, the boat is moored again, and the walker set
     * down on the jetty's head, facing it. On the jetty's head, or aboard, the E key sets it or
     * clears it, as the page's buttons do. Exploring starts on foot unless it is set, and leaving
     * it clears it.
     *
     * @attribute
     * @type {boolean}
     */
    set aboard(value) {
        if (!!value === this._aboard) return;
        this._aboard = !!value;
        if (this._started && this._mode === 'explore') {
            this._board();
        }
    }

    get aboard() {
        return this._aboard;
    }

    initialize() {
        this.island = getIsland(this.app);
        this.shots = demoShots(this.island);
        this._target = new Vec3();
        this._point = [];
        // the page's lens, for exploring: the demo changes it shot by shot
        this._fov = this.entity.camera.fov;
        // On the jetty's head, E takes the boat out, and aboard, brings it back. It is heard as the
        // key goes down, as a tap quicker than a frame never shows in the keyboard's state.
        const keydown = (event) => {
            if (event.key === KEY_E && !event.event.repeat && this._mode === 'explore' && this._tell() !== 'away') {
                this.aboard = !this._aboard;
            }
        };
        this.app.keyboard.on('keydown', keydown);
        this.on('destroy', () => this.app.keyboard.off('keydown', keydown));
    }

    postInitialize() {
        this._started = true;
        // a shot held, by its name or its number from 1
        const shot = new URLSearchParams(window.location.search).get('shot');
        if (shot) {
            const index = this.shots.findIndex((s, i) => s.name === shot || String(i + 1) === shot);
            if (index >= 0) {
                this._hold = index;
                this._mode = 'demo';
            }
        }
        this._switch(null);
    }

    /**
     * Leaves one mode for the one now set.
     *
     * @param {string|null} from - The mode left, if any.
     * @private
     */
    _switch(from) {
        const mode = this._mode;
        const walk = this.walker.script.noonWalk;
        const helm = this.boat.script.noonHelm;
        if (from === 'explore') {
            // leaving with the boat out brings it back
            if (this._aboard) {
                this._aboard = false;
                helm.stop();
            } else {
                walk.stop();
            }
        }
        if (mode === 'demo') {
            this._cut(Math.max(this._hold, 0));
            this._film();
        } else {
            this.entity.camera.fov = this._fov;
            if (this._aboard) {
                helm.start();
            } else {
                walk.start();
            }
        }
        this.app.fire('noon:mode', mode);
        this._tell();
    }

    /**
     * Takes the boat out, or brings it back, as `aboard` now has it: the walk stops and the helm
     * casts off, its camera coming round from the walker's eyes to behind the boat; or the helm
     * moors the boat again, and the walk starts on the jetty's head, from where the camera is put,
     * facing the boat.
     *
     * @private
     */
    _board() {
        const walk = this.walker.script.noonWalk;
        const helm = this.boat.script.noonHelm;
        if (this._aboard) {
            walk.stop();
            helm.start();
        } else {
            helm.stop();
            const eyes = JETTY.deck + 1.6;
            this.entity.setPosition(ASHORE[0], eyes, ASHORE[1]);
            this.entity.lookAt(this._target.set(MOORING.x, eyes, MOORING.z));
            walk.start();
        }
        this._tell();
    }

    /**
     * Fires `noon:boat` if how things stand with the boat has changed: 'aboard' while it is out,
     * 'near' while the walker is on the jetty's head, or nearly, where it can take the boat out,
     * and otherwise 'away'.
     *
     * @returns {string} How things stand with the boat.
     * @private
     */
    _tell() {
        let boat = 'away';
        if (this._mode === 'explore') {
            if (this._aboard) {
                boat = 'aboard';
            } else {
                const at = this.walker.getPosition();
                if (Math.hypot(at.x - BOARDING.at[0], at.z - BOARDING.at[1]) < BOARDING.reach) {
                    boat = 'near';
                }
            }
        }
        if (boat !== this._told) {
            this._told = boat;
            this.app.fire('noon:boat', boat);
        }
        return boat;
    }

    /**
     * Cuts to a shot of the demo, from its start.
     *
     * @param {number} index - The shot.
     * @private
     */
    _cut(index) {
        this._shot = index;
        this._shotTime = 0;
        this.app.fire('noon:cut', this.shots[index]);
    }

    /**
     * Puts the camera where the demo's shot in progress has it, as far into the shot as it is.
     *
     * @private
     */
    _film() {
        const { fov, seconds, from, to } = this.shots[this._shot];
        const t = Math.min(this._shotTime / seconds, 1);
        const p = this._point;
        for (let i = 0; i < 3; i++) {
            p[i] = from.position[i] + (to.position[i] - from.position[i]) * t;
        }
        this.entity.setPosition(p[0], p[1], p[2]);
        for (let i = 0; i < 3; i++) {
            p[i] = from.target[i] + (to.target[i] - from.target[i]) * t;
        }
        this.entity.lookAt(this._target.set(p[0], p[1], p[2]));
        this.entity.camera.fov = fov;
    }

    update(dt) {
        if (this._mode === 'demo') {
            this._shotTime += dt;
            if (this._shotTime >= this.shots[this._shot].seconds) {
                this._cut(this._hold >= 0 ? this._hold : (this._shot + 1) % this.shots.length);
            }
            this._film();
        } else {
            this._tell();
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The helm
// ---------------------------------------------------------------------------------------------

/**
 * The camera behind the boat as it sails: how far back from the boat's middle it stands, in
 * meters, and how near and how far the wheel may bring it; how high above the water the point it
 * looks at is; how far down it looks, in degrees, and how far a drag may tilt it, from just above
 * the water to nearly overhead; and how fast it swings round after the boat as it turns, a share a
 * second.
 */
const CHASE = { distance: 14, near: 6, far: 40, above: 2.6, pitch: 12, low: 2, high: 70, follow: 1.2 };

/** How far a mouse drag turns the camera round the boat, in degrees for each CSS pixel. */
const MOUSE_LOOK = 0.25;

/**
 * How far a thumb goes from where it came down to put the helm hard over, in CSS pixels: as far as
 * the joystick's ring reaches (see the page).
 */
const HELM_REACH = 70;

/**
 * How long the camera takes to come round behind the boat as the sail starts, in seconds; from
 * further than this, in meters, it cuts there instead.
 */
const HELM_EASE = { seconds: 1.4, reach: 80 };

/**
 * Sailing the boat (see NoonBoat), which its crew trims: this steers it, and follows it with the
 * camera. A D or the left and right arrow keys put the helm over, to turn to port or to starboard,
 * and it comes back amidships when they are let go; a drag turns the camera round the boat and
 * tilts it, and the wheel brings it nearer or further. On a touch screen, a drag on the left of
 * the view puts the helm over, as far as the thumb goes either way from where it came down (the
 * page draws the joystick, as for the walk), and one on the right looks. NoonView starts and
 * stops it: the boat casts off as it starts, and is moored again as it stops.
 */
export class NoonHelm extends Script {
    static scriptName = 'noonHelm';

    /**
     * The camera, which follows the boat.
     *
     * @attribute
     * @type {EntityType}
     */
    camera = null;

    /** Whether the boat is being sailed. */
    _active = false;

    /** The camera's heading round the boat, following the boat's, and the turn a drag adds to it. */
    _yaw = 0;

    _orbit = 0;

    /** How far down the camera looks, and how far back it stands. */
    _pitch = CHASE.pitch * DEG;

    _distance = CHASE.distance;

    /** How far it has come from where it was as the sail started, 0 to 1, and from where. */
    _ease = 1;

    _fromPosition = new Vec3();

    _fromRotation = new Quat();

    /** The drags on the view, by pointer: where each was last, and for a thumb at the helm, where it came down. */
    _drags = new Map();

    /** Where a thumb puts the helm, while one is down on it. */
    _thumb = null;

    initialize() {
        this.island = getIsland(this.app);
        this.boat = this.entity.script.noonBoat;
        this._target = new Vec3();
        this._rotation = new Quat();
        const canvas = this.app.graphicsDevice.canvas;
        const down = event => this._down(event);
        const move = event => this._move(event);
        const up = event => this._up(event);
        const wheel = event => this._wheel(event);
        canvas.addEventListener('pointerdown', down);
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        canvas.addEventListener('wheel', wheel, { passive: false });
        this.on('destroy', () => {
            canvas.removeEventListener('pointerdown', down);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            canvas.removeEventListener('wheel', wheel);
        });
    }

    /**
     * Casts off, and takes the camera round behind the boat: easing there from where it is, if it
     * is near.
     */
    start() {
        this._active = true;
        this.boat.sail();
        const { motion } = this.boat;
        this._yaw = motion.heading;
        this._orbit = 0;
        this._pitch = CHASE.pitch * DEG;
        this._distance = CHASE.distance;
        this._fromPosition.copy(this.camera.getPosition());
        this._fromRotation.copy(this.camera.getRotation());
        const near = Math.hypot(this._fromPosition.x - motion.x, this._fromPosition.z - motion.z) < HELM_EASE.reach;
        this._ease = near ? 0 : 1;
        this.postUpdate(0);
    }

    /** Lets go of the helm and the camera, and moors the boat again. */
    stop() {
        this._active = false;
        this._drags.clear();
        this._letGo();
        this.boat.moor();
    }

    /**
     * A finger, a pen or the mouse comes down on the view: a thumb on the left of a touch screen
     * takes the helm, if no other has it; anything else looks.
     *
     * @param {PointerEvent} event - The event.
     * @private
     */
    _down(event) {
        if (!this._active) return;
        const helm = event.pointerType !== 'mouse' && !this._thumb && event.clientX < window.innerWidth * 0.5;
        this._drags.set(event.pointerId, { x: event.clientX, y: event.clientY, helm });
        if (helm) {
            this._thumb = { x: event.clientX, y: event.clientY, helm: 0 };
            this.app.fire('joystick:left', event.clientX, event.clientY, event.clientX, event.clientY);
        }
    }

    /**
     * A drag on the view: the thumb at the helm puts it over, as far as it goes from where it came
     * down, and any other turns the camera round the boat and tilts it.
     *
     * @param {PointerEvent} event - The event.
     * @private
     */
    _move(event) {
        const drag = this._drags.get(event.pointerId);
        if (!drag) return;
        if (drag.helm) {
            const reach = math.clamp(event.clientX - this._thumb.x, -HELM_REACH, HELM_REACH);
            this._thumb.helm = reach / HELM_REACH;
            this.app.fire('joystick:left', this._thumb.x, this._thumb.y, this._thumb.x + reach, this._thumb.y);
            return;
        }
        const turn = (event.pointerType === 'mouse' ? MOUSE_LOOK : TOUCH_LOOK) * DEG;
        this._orbit -= (event.clientX - drag.x) * turn;
        this._pitch = math.clamp(this._pitch + (event.clientY - drag.y) * turn, CHASE.low * DEG, CHASE.high * DEG);
        drag.x = event.clientX;
        drag.y = event.clientY;
    }

    /**
     * A drag ends: a thumb lifted from the helm lets it go amidships.
     *
     * @param {PointerEvent} event - The event.
     * @private
     */
    _up(event) {
        const drag = this._drags.get(event.pointerId);
        if (!drag) return;
        this._drags.delete(event.pointerId);
        if (drag.helm) {
            this._letGo();
        }
    }

    /**
     * Lets the thumb's hold of the helm go, and hides the joystick.
     *
     * @private
     */
    _letGo() {
        this._thumb = null;
        this.app.fire('joystick:left', -1, -1, -1, -1);
    }

    /**
     * The wheel brings the camera nearer the boat, or takes it further off.
     *
     * @param {WheelEvent} event - The event.
     * @private
     */
    _wheel(event) {
        if (!this._active) return;
        event.preventDefault();
        const lines = event.deltaMode === 1 ? 40 : 1;
        this._distance = math.clamp(this._distance * Math.exp(event.deltaY * lines * 0.001), CHASE.near, CHASE.far);
    }

    update() {
        if (!this._active) return;
        // the keys put the helm hard over, or a thumb as far as it goes
        const keys = this.app.keyboard;
        const port = keys.isPressed(KEY_A) || keys.isPressed(KEY_LEFT);
        const starboard = keys.isPressed(KEY_D) || keys.isPressed(KEY_RIGHT);
        this.boat.helm = this._thumb ? this._thumb.helm : (starboard ? 1 : 0) - (port ? 1 : 0);
    }

    postUpdate(dt) {
        if (!this._active) return;
        const { motion } = this.boat;
        // the camera's heading swings round after the boat's, the shorter way
        const turn = motion.heading - this._yaw;
        this._yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-CHASE.follow * dt));
        const yaw = this._yaw + this._orbit;
        const out = Math.cos(this._pitch) * this._distance;
        const target = this._target.set(motion.x, SEA_LEVEL + CHASE.above, motion.z);
        const x = target.x + Math.sin(yaw) * out;
        const z = target.z + Math.cos(yaw) * out;
        // above the sea and the land, however it is tilted
        const floor = Math.max(this.island.heightAt(x, z), waveHeight(this.island, x, z, this.island.state.time)) + 0.6;
        const y = Math.max(target.y + Math.sin(this._pitch) * this._distance, floor);
        this.camera.setPosition(x, y, z);
        this.camera.lookAt(target);
        // and as the sail starts, it comes round to there from where it was
        if (this._ease < 1) {
            this._ease = Math.min(this._ease + dt / HELM_EASE.seconds, 1);
            const e = math.smoothstep(0, 1, this._ease);
            const p = this.camera.getPosition();
            this._rotation.slerp(this._fromRotation, this.camera.getRotation(), e);
            this.camera.setPosition(
                this._fromPosition.x + (p.x - this._fromPosition.x) * e,
                this._fromPosition.y + (p.y - this._fromPosition.y) * e,
                this._fromPosition.z + (p.z - this._fromPosition.z) * e
            );
            this.camera.setRotation(this._rotation);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------------------------

/** How deep into the sea the walker may wade, in meters. */
const WADE = 1;

/** How high the walker's eyes are above its middle: 1.6 m above its feet, on its 1.8 m capsule. */
const EYE = 0.7;

/** How far the walker's feet are below its middle. */
const FEET = 0.9;

/**
 * How the sea slows a walker wading: from this deep, in meters, until from this deep it goes at
 * this share of its pace on land.
 */
const WADE_SLOW = { from: 0.1, to: 0.7, pace: 0.4 };

/** How far up a palm's trunk, leaning toward its crown, a walker can bump into it, in meters. */
const TRUNK_REACH = 3.5;

/**
 * How far a drag to look turns the walker's view on a touch screen, in degrees for each point the
 * finger moves, at any frame rate: a drag across a phone held upright turns it about 80 degrees.
 */
const TOUCH_LOOK = 0.2;

/**
 * How much sky the jungle's crowns hide at a point (see paintCanopy), none before they are planted.
 *
 * @param {object} island - The island.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @returns {number} From 0, open sky, to 1.
 */
const canopyCover = (island, x, z) => {
    const cover = island.canopyCover;
    if (!cover) return 0;
    const n = Math.round(Math.sqrt(cover.length));
    const i = Math.floor((x / CANOPY_SIZE + 0.5) * n);
    const j = Math.floor((z / CANOPY_SIZE + 0.5) * n);
    return i < 0 || j < 0 || i >= n || j >= n ? 0 : cover[j * n + i];
};

const _normal = [0, 0, 0];

/**
 * What a walker's foot meets at a point: the jetty's boards, the sea, or the ground, as the
 * ground's shader paints it (see terrainChunks): wet sand at the water's edge, dry sand above it,
 * strewn with leaves beneath the scrub at the back of the beach, then grass, or the jungle's
 * litter of fallen leaves beneath its crowns, and rock where it is too steep for either.
 *
 * @param {object} island - The island.
 * @param {number} x - World x.
 * @param {number} z - World z.
 * @param {number} feet - The height of the walker's feet.
 * @returns {{ kind: string, depth: number, leaves: number, board: number }} The kind of ground:
 * boards, water, wet, sand, grass, litter or rock; for the sea, how deep it is; for sand, how
 * strewn with leaves, from 0 to 1; and for the jetty, which of its boards.
 */
const footing = (island, x, z, feet) => {
    const step = { kind: 'sand', depth: 0, leaves: 0, board: 0 };
    const ground = island.heightAt(x, z);
    const { along, across } = jettyLocal(x, z);
    const half = (along > JETTY.length ? JETTY.headWidth : JETTY.width) * 0.5 + 0.1;
    if (along > -3 && along < JETTY.length + JETTY.headDepth + 0.1 && Math.abs(across) < half && feet > ground + 0.08) {
        step.kind = 'boards';
        // (laid across it, one every 20.5 cm)
        step.board = Math.floor(along / 0.205);
        return step;
    }
    const depth = waveHeight(island, x, z, island.state.time) - ground;
    if (depth > 0.01) {
        step.kind = 'water';
        step.depth = depth;
        return step;
    }
    const cover = canopyCover(island, x, z);
    island.normalAt(x, z, _normal);
    if (ground < 2.4) {
        step.kind = ground < 0.22 ? 'wet' : 'sand';
        step.leaves = math.smoothstep(0.2, 0.65, cover);
    } else if (_normal[1] < 0.52) {
        step.kind = 'rock';
    } else {
        step.kind = cover > 0.4 ? 'litter' : 'grass';
    }
    return step;
};

/**
 * Where the sea is wading deep all round the island: on each of a number of bearings, how far out
 * the sea floor first drops below wading depth, searching out from the beach line.
 *
 * @param {object} island - The island.
 * @param {number} bearings - How many bearings, evenly round.
 * @returns {Float32Array} The distances out from the island's middle.
 */
const wadingRing = (island, bearings = 720) => {
    const ring = new Float32Array(bearings);
    for (let i = 0; i < bearings; i++) {
        const angle = (i / bearings) * Math.PI * 2;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        let r = shoreRadius(angle);
        while (island.heightAt(dx * r, dz * r) > -WADE && r < WORLD_SIZE * 0.5) {
            r += 0.5;
        }
        ring[i] = r;
    }
    return ring;
};

/**
 * How far out the sea is wading deep on any bearing, between the ring's.
 *
 * @param {Float32Array} ring - The wading ring.
 * @param {number} angle - The bearing, atan2(z, x).
 * @returns {number} The distance out from the island's middle.
 */
const ringAt = (ring, angle) => {
    const n = ring.length;
    const f = ((angle / (Math.PI * 2)) * n + n) % n;
    const i = Math.floor(f);
    return ring[i] + (ring[(i + 1) % n] - ring[i]) * (f - i);
};

/**
 * What on the island a walker cannot walk through, as one mesh for a static collider: the ground
 * out to a little past wading depth, split into triangles as the terrain is, a wall all round at
 * wading depth, low enough for the jetty to pass over it, the jetty's deck and head with a ramp
 * up from the sand where its steps are, a rail no one sees along its edges once the sea below is
 * deep, and the trunks of the palms and the jungle's trees, as far up as a walker can reach.
 *
 * @param {import('playcanvas').GraphicsDevice} device - The device.
 * @param {object} island - The island.
 * @param {Float32Array} ring - The wading ring.
 * @returns {Mesh} The mesh.
 */
const buildSolid = (device, island, ring) => {
    const positions = [];
    const indices = [];
    const vertex = (x, y, z) => {
        positions.push(x, y, z);
        return positions.length / 3 - 1;
    };
    const quad = (a, b, c, d) => indices.push(a, b, c, a, c, d);

    // The ground
    const { heights, origin, spacing } = island;
    const n = HEIGHT_SAMPLES;
    const corners = new Int32Array(n * n).fill(-1);
    const corner = (i, j) => {
        const k = j * n + i;
        if (corners[k] < 0) {
            corners[k] = vertex(origin + i * spacing, heights[k], origin + j * spacing);
        }
        return corners[k];
    };
    for (let j = 0; j < n - 1; j++) {
        for (let i = 0; i < n - 1; i++) {
            const x = origin + (i + 0.5) * spacing;
            const z = origin + (j + 0.5) * spacing;
            if (Math.hypot(x, z) < ringAt(ring, Math.atan2(z, x)) + 4) {
                quad(corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1));
            }
        }
    }

    // The wall at wading depth: its top is below the jetty's timbers, and out of a jump's reach
    // from the sea floor beside it
    let last = null;
    for (let i = 0; i <= ring.length; i++) {
        const angle = (i / ring.length) * Math.PI * 2;
        const r = ring[i % ring.length];
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        const next = [vertex(x, -8, z), vertex(x, 1, z)];
        if (last) {
            quad(last[0], next[0], next[1], last[1]);
        }
        last = next;
    }

    // The jetty
    const J = JETTY;
    const at = (along, across, y) => {
        const [x, z] = onJetty(along, across);
        return vertex(x, y, z);
    };
    const box = (a0, a1, c0, c1, y0, y1) => {
        const v = [at(a0, c0, y0), at(a1, c0, y0), at(a1, c1, y0), at(a0, c1, y0), at(a0, c0, y1), at(a1, c0, y1), at(a1, c1, y1), at(a0, c1, y1)];
        quad(v[0], v[1], v[2], v[3]);
        quad(v[4], v[5], v[6], v[7]);
        for (let k = 0; k < 4; k++) {
            quad(v[k], v[(k + 1) % 4], v[(k + 1) % 4 + 4], v[k + 4]);
        }
    };
    const halfWidth = J.width * 0.5;
    const halfHead = J.headWidth * 0.5;
    const end = J.length + J.headDepth;
    box(0, J.length, -halfWidth, halfWidth, J.deck - 0.4, J.deck);
    box(J.length, end, -halfHead, halfHead, J.deck - 0.4, J.deck);
    const sand = island.heightAt(...onJetty(-3.2));
    quad(at(-3.2, -halfWidth, sand - 0.2), at(0, -halfWidth, J.deck), at(0, halfWidth, J.deck), at(-3.2, halfWidth, sand - 0.2));
    let deep = 0;
    while (deep < J.length && island.heightAt(...onJetty(deep)) > -WADE) {
        deep += 0.5;
    }
    deep = Math.max(deep - 2, 0);
    const rail = (a0, c0, a1, c1) => quad(at(a0, c0, J.deck - 0.5), at(a1, c1, J.deck - 0.5), at(a1, c1, J.deck + 3), at(a0, c0, J.deck + 3));
    for (const side of [-1, 1]) {
        rail(deep, side * halfWidth, J.length, side * halfWidth);
        rail(J.length, side * halfWidth, J.length, side * halfHead);
        rail(J.length, side * halfHead, end, side * halfHead);
    }
    rail(end, -halfHead, end, halfHead);

    // The trunks, each a five sided prism from below the ground, capped
    const trunk = (x, z, topX, topZ, radius, height) => {
        const y = island.heightAt(x, z);
        const base = [];
        const top = [];
        for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            const dx = Math.cos(a) * radius;
            const dz = Math.sin(a) * radius;
            base.push(vertex(x + dx, y - 0.5, z + dz));
            top.push(vertex(topX + dx, y + height, topZ + dz));
        }
        for (let k = 0; k < 5; k++) {
            quad(base[k], base[(k + 1) % 5], top[(k + 1) % 5], top[k]);
        }
        indices.push(top[0], top[1], top[2], top[0], top[2], top[3], top[0], top[3], top[4]);
    };
    for (const palm of island.palms) {
        // a young palm's rosette of leaves is walked through
        if (palm.young) continue;
        const rise = palm.crownY - island.heightAt(palm.x, palm.z);
        const f = Math.min(TRUNK_REACH / rise, 1);
        trunk(palm.x, palm.z, palm.x + (palm.crownX - palm.x) * f, palm.z + (palm.crownZ - palm.z) * f, 0.22, rise * f);
    }
    for (const tree of island.trees) {
        trunk(tree.x, tree.z, tree.x, tree.z, tree.radius, 4);
    }

    const mesh = new Mesh(device);
    mesh.setPositions(positions);
    mesh.setIndices(new Uint32Array(indices));
    mesh.update();
    return mesh;
};

/**
 * Walking on the island, with the engine's first person controller (first-person-controller.mjs)
 * on this entity, which needs a capsule collision and a dynamic rigid body: W A S D walk, Shift
 * runs, Space jumps and the mouse looks, once a click has captured it, or while it drags where
 * the browser will not capture it. On a touch screen, a drag on the left of the view pushes the
 * controller's joystick, which walks, and further runs, one on the right looks (see TOUCH_LOOK),
 * and a double tap jumps (the page draws the joystick). NoonView starts and stops the walk. The
 * walker carries the camera at its eyes, and the island it walks on is built the first time, as
 * one static collider (see buildSolid). The controller is made on starting and destroyed on
 * stopping, as it holds the mouse and the keys for as long as it lives.
 *
 * Its steps are heard: each, as it lands, fires noon:step on the app with what the foot meets (see
 * footing), which NoonAudio plays. Out in the sea it wades, slower the deeper it goes, and its
 * legs leave a wake: each step planted, each stride, and the water running past its legs as it
 * stands, sends out rings, which the water and the floor beneath it show (see wakeGLSL).
 */
export class NoonWalk extends Script {
    static scriptName = 'noonWalk';

    /**
     * The camera, which the walker carries.
     *
     * @attribute
     * @type {EntityType}
     */
    camera = null;

    /**
     * The first person controller, while walking.
     *
     * @type {any}
     * @private
     */
    _controller = null;

    /** Where the walker is in its stride: a step lands each time this passes a whole number. */
    _pace = 0;

    /** Whether it was walking, at the last frame. */
    _moving = false;

    /** How long it has been off the ground, and how fast it has fallen, in a jump. */
    _airborne = 0;

    _fall = 0;

    /** The foot that last stepped, and the leg that last pushed through the water: -1 or 1. */
    _foot = 1;

    _leg = 1;

    /** How deep the sea is where it stands. */
    _depth = 0;

    /** How long until its legs next push through the water. */
    _pushIn = 0;

    /** Its wake: its latest pushes through the water (see wakeGLSL), and the next to replace. */
    _wakes = new Float32Array(WAKES * 4);

    _wakeNext = 0;

    _wakeBounds = [0, 0, -1, 0];

    _wakeArea = [0, 0, WAKE_SIZE, WAKE_SIZE / WAKE_TEXELS];

    _wakeParams = [0, 0, 1 / WAKE_SIZE, 0];

    /** What draws the wake map, made the first time there is a wake, and the part it draws. */
    _wakePass = null;

    _wakeDrawn = new Vec4();

    _flow = [0, 0];

    initialize() {
        this.island = getIsland(this.app);
        this.ring = wadingRing(this.island);
        // a mesh collider takes its triangles from a render's meshes
        const render = { meshes: [buildSolid(this.app.graphicsDevice, this.island, this.ring)] };
        const solid = new Entity('island-solid');
        this.app.root.addChild(solid);
        solid.addComponent('collision', { type: 'mesh', render, checkVertexDuplicates: false });
        solid.addComponent('rigidbody', { type: 'static', friction: 0.5, restitution: 0 });

        // The controller hears the mouse and the keys only while the mouse is captured, and some
        // browsers never capture it: embedded ones refuse to, and iOS Safari cannot, having no
        // pointer lock at all. So it waits for the mouse only while it has it: without it the
        // keys still walk and a drag looks, and every click on the view asks for the mouse again
        // (not the press, as a pending capture would stop the drag from following the pointer).
        const canvas = this.app.graphicsDevice.canvas;
        const follow = () => this._followMouse();
        const click = () => {
            if (this._controller && document.pointerLockElement !== canvas) {
                this._capture();
            }
        };
        document.addEventListener('pointerlockchange', follow);
        document.addEventListener('pointerlockerror', follow);
        canvas.addEventListener('click', click);
        this.on('destroy', () => {
            document.removeEventListener('pointerlockchange', follow);
            document.removeEventListener('pointerlockerror', follow);
            canvas.removeEventListener('click', click);
            solid.destroy();
        });
    }

    /**
     * Asks the browser to capture the mouse, if it can. A refusal fires pointerlockerror as well,
     * which _followMouse hears.
     *
     * @private
     */
    _capture() {
        this.app.graphicsDevice.canvas.requestPointerLock?.()?.catch(() => {
            // the walk goes on, looking with a drag
        });
    }

    /**
     * Has the controller wait for the mouse only while the view has it captured.
     *
     * @private
     */
    _followMouse() {
        if (this._controller) {
            const captured = document.pointerLockElement === this.app.graphicsDevice.canvas;
            this._controller._desktopInput._pointerLock = captured;
        }
    }

    /**
     * Where a walker can stand at a point: on the jetty's deck, on the ground inside the wading
     * ring, or nowhere.
     *
     * @param {number} x - World x.
     * @param {number} z - World z.
     * @returns {number|null} The height of what it stands on, or null.
     * @private
     */
    _floor(x, z) {
        const { along, across } = jettyLocal(x, z);
        const half = (along > JETTY.length ? JETTY.headWidth : JETTY.width) * 0.5 - 0.4;
        if (along > 0 && along < JETTY.length + JETTY.headDepth - 0.4 && Math.abs(across) < half) {
            return JETTY.deck;
        }
        if (Math.hypot(x, z) > ringAt(this.ring, Math.atan2(z, x)) - 1) {
            return null;
        }
        return this.island.heightAt(x, z);
    }

    /**
     * Sets the walker down, facing the way the camera faces, and hands it the camera: where the
     * camera is, if that is somewhere to stand and the camera is not far above it, and otherwise
     * on the beach south of the jetty, looking along it.
     */
    start() {
        // the first time, this builds the island to walk on
        this.entity.enabled = true;
        const eye = this.camera.getPosition();
        const ahead = this.camera.forward;
        let x = eye.x;
        let z = eye.z;
        let yaw = Math.atan2(-ahead.x, -ahead.z);
        let floor = this._floor(x, z);
        if (floor === null || eye.y - floor > 30) {
            [x, z] = onShore(2.78, 6);
            floor = this._floor(x, z);
            const [tx, tz] = onJetty(14);
            yaw = Math.atan2(x - tx, z - tz);
        }
        this.entity.rigidbody.teleport(x, floor + 0.95, z);
        this.entity.rigidbody.linearVelocity = Vec3.ZERO;
        // the click that started the walk asks for the mouse, as a click on the view does
        this._capture();
        this._controller = this.entity.script.create('firstPersonController', {
            properties: { camera: this.camera }
        });
        // the controller keeps where it looks as Euler angles, from zero, facing -z
        this._controller._angles.set(0, yaw * math.RAD_TO_DEG, 0);
        this._followMouse();
        // its pace on land, which the sea slows
        this._speed = this._controller.speedGround;
        this._pace = 0.6;
        this._moving = false;
        this._airborne = 0;
        this.postUpdate();
    }

    /**
     * Takes the controller away, freeing the mouse and the keys, and lifts the walker off the
     * island. The camera stays where the walker's eyes were.
     */
    stop() {
        this.entity.script.destroy('firstPersonController');
        this._controller = null;
        if (document.pointerLockElement) {
            document.exitPointerLock();
        }
        // its wake goes with it
        this._wakes.fill(0);
        this._showWake();
        this.entity.enabled = false;
    }

    update(dt) {
        // The controller turns the view by its touch turn speed times the frame's time for each
        // point a finger drags, so the same drag turns it further the slower the frames come, as
        // they do on a phone. Set afresh each frame, the speed holds the turn to TOUCH_LOOK.
        if (this._controller && dt > 0) {
            this._controller.mobileTurnSpeed = TOUCH_LOOK / dt;
            // and the sea slows a walker wading, the deeper the more
            const slow = math.smoothstep(WADE_SLOW.from, WADE_SLOW.to, this._depth);
            this._controller.speedGround = this._speed * (1 - (1 - WADE_SLOW.pace) * slow);
        }
    }

    postUpdate(dt) {
        const p = this.entity.getPosition();
        // one who somehow falls through the world is set down on the beach again
        if (p.y < -12) {
            const [x, z] = onShore(2.78, 6);
            this.entity.rigidbody.teleport(x, this.island.heightAt(x, z) + 0.95, z);
            this.entity.rigidbody.linearVelocity = Vec3.ZERO;
        }
        this.camera.setPosition(p.x, p.y + EYE, p.z);
        if (this._controller && dt > 0) {
            this._stride(dt);
        }
        this._showWake();
    }

    /**
     * The walker's steps, each frame: one lands with each stride, at a pace that quickens with
     * its speed, from about two steps a second walking to three running; one more as it stops,
     * the trailing foot drawn up; and both feet together as it lands from a jump. Wading, its
     * legs push through the water as they go, or the water runs past them as they stand, and
     * each push sends out rings (see _push).
     *
     * @param {number} dt - The frame's time.
     * @private
     */
    _stride(dt) {
        const p = this.entity.getPosition();
        const v = this.entity.rigidbody.linearVelocity;
        const speed = Math.hypot(v.x, v.z);
        const here = footing(this.island, p.x, p.z, p.y - FEET);
        this._depth = here.kind === 'water' ? here.depth : 0;

        if (!this._controller._grounded) {
            this._airborne += dt;
            this._fall = Math.max(this._fall, -v.y);
            return;
        }
        if (this._airborne > 0.3) {
            this._step(p, v, speed, 1 + Math.min(this._fall / 8, 1), true);
            this._pace = 0.3;
        } else if (speed > 0.5) {
            this._pace += (1.5 + 0.3 * speed) * dt;
            if (this._pace >= 1) {
                this._pace -= 1;
                this._step(p, v, speed, 0.55 + 0.45 * math.smoothstep(1, 6.5, speed), false);
            }
            this._moving = true;
        } else if (this._moving) {
            this._step(p, v, speed, 0.4, false);
            this._moving = false;
            this._pace = 0.6;
        }
        this._airborne = 0;
        this._fall = 0;

        // wading, a leg pushes through the water every few tenths of a second, harder the faster
        // the water runs past it, as it goes or as the waves and the swash run past it
        this._pushIn -= dt;
        if (this._depth > 0.03 && this._pushIn <= 0) {
            const flow = waveFlow(this.island, p.x, p.z, this.island.state.time, this._flow);
            const rush = Math.hypot(flow[0] - v.x, flow[1] - v.z);
            this._leg = -this._leg;
            const [x, z] = this._footAt(p, v, speed, 0.1, 0.11 * this._leg);
            this._push(x, z, 0.5 * rush / (rush + 0.25) * math.smoothstep(0.03, 0.3, this._depth));
            this._pushIn = speed > 0.5 ? 0.25 : 0.45;
        }
    }

    /**
     * Where a foot is: a distance ahead of the walker's middle, the way it goes, or the way it
     * looks if it is hardly moving, and a distance to one side.
     *
     * @param {Vec3} p - The walker's middle.
     * @param {Vec3} v - Its velocity.
     * @param {number} speed - How fast it goes over the ground.
     * @param {number} ahead - How far ahead.
     * @param {number} side - How far to the side, either way.
     * @returns {number[]} The world x and z.
     * @private
     */
    _footAt(p, v, speed, ahead, side) {
        let fx = v.x / speed;
        let fz = v.z / speed;
        if (!(speed > 0.3)) {
            const f = this.camera.forward;
            const length = Math.hypot(f.x, f.z) || 1;
            fx = f.x / length;
            fz = f.z / length;
        }
        return [p.x + fx * ahead - fz * side, p.z + fz * ahead + fx * side];
    }

    /**
     * A step: a foot lands, ahead of the walker as it strides, and is heard (the app fires
     * noon:step with its footing, its strength, and whether it is a landing from a jump); in the
     * sea, it sends out rings of its own.
     *
     * @param {Vec3} p - The walker's middle.
     * @param {Vec3} v - Its velocity.
     * @param {number} speed - How fast it goes over the ground.
     * @param {number} strength - How hard the foot lands: 1 for a run.
     * @param {boolean} landing - Whether both feet land, from a jump.
     * @private
     */
    _step(p, v, speed, strength, landing) {
        this._foot = -this._foot;
        const [x, z] = landing ? this._footAt(p, v, speed, 0.05, 0) : this._footAt(p, v, speed, 0.3 * Math.min(speed / 2, 1), 0.11 * this._foot);
        const step = footing(this.island, x, z, p.y - FEET);
        step.strength = strength;
        step.landing = landing;
        step.side = landing ? 0 : this._foot;
        this.app.fire('noon:step', step);
        if (step.kind === 'water') {
            this._push(x, z, strength * math.smoothstep(0.02, 0.2, step.depth));
        }
    }

    /**
     * Adds a push through the water to the walker's wake, in place of the oldest: a train of rings
     * from a point, as strong as given, from now.
     *
     * @param {number} x - World x.
     * @param {number} z - World z.
     * @param {number} strength - How strong its rings are: 1 as a pile's in a brisk flow.
     * @private
     */
    _push(x, z, strength) {
        if (strength < 0.02) return;
        const i = this._wakeNext * 4;
        this._wakes.set([x, z, this.island.state.time, strength], i);
        this._wakeNext = (this._wakeNext + 1) % WAKES;
    }

    /**
     * Draws the walker's wake into the wake map (see wakeMapGLSL) for the water and the floor to
     * read, while there is one: pushes whose rings are gone drop out, and with none left the
     * shaders read none. The map covers what the rings cover as far as it can, as long as it
     * keeps the water around the walker; its texels lie still in the world as it moves, so the
     * rings in it hold still. A circle that all the rings stay inside lets it pass over the rest
     * of itself at once.
     *
     * @private
     */
    _showWake() {
        const p = this.entity.getPosition();
        const wakes = this._wakes;
        const time = this.island.state.time;
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        let reach = -1;
        for (let i = 0; i < WAKES * 4; i += 4) {
            const age = time - wakes[i + 2];
            if (age < 0 || age > WAKE_LIFE) {
                wakes[i + 3] = 0;
            }
            if (wakes[i + 3] > 0) {
                const spread = Math.min(age * WAKE_SPEED, WAKE_REACH) + 0.05;
                reach = Math.max(reach, Math.hypot(wakes[i] - p.x, wakes[i + 1] - p.z) + spread);
                box[0] = Math.min(box[0], wakes[i] - spread);
                box[1] = Math.min(box[1], wakes[i + 1] - spread);
                box[2] = Math.max(box[2], wakes[i] + spread);
                box[3] = Math.max(box[3], wakes[i + 1] + spread);
            }
        }
        const scope = this.app.graphicsDevice.scope;
        const params = this._wakeParams;
        params[3] = reach > 0 ? 1 : 0;
        if (reach > 0) {
            // the map around the rings and the walker, as far as it keeps the walker; and of it,
            // what the rings reach, in texels, to draw
            const texel = WAKE_SIZE / WAKE_TEXELS;
            const keep = WAKE_SIZE * 0.5 - 2.5;
            const x = math.clamp((Math.min(box[0], p.x - 2) + Math.max(box[2], p.x + 2)) * 0.5, p.x - keep, p.x + keep);
            const z = math.clamp((Math.min(box[1], p.z - 2) + Math.max(box[3], p.z + 2)) * 0.5, p.z - keep, p.z + keep);
            params[0] = this._wakeArea[0] = Math.round(x / texel) * texel - WAKE_SIZE * 0.5;
            params[1] = this._wakeArea[1] = Math.round(z / texel) * texel - WAKE_SIZE * 0.5;
            const from = (v, at) => math.clamp(Math.floor((v - at) / texel), 0, WAKE_TEXELS - 1);
            const to = (v, at) => math.clamp(Math.ceil((v - at) / texel), 1, WAKE_TEXELS);
            const x0 = from(box[0], params[0]);
            const z0 = from(box[1], params[1]);
            this._wakeDrawn.set(x0, z0, Math.max(to(box[2], params[0]) - x0, 1), Math.max(to(box[3], params[1]) - z0, 1));
            this._wakeBounds[0] = p.x;
            this._wakeBounds[1] = p.z;
            this._wakeBounds[2] = reach;
            scope.resolve('islandWakes[0]').setValue(wakes);
            scope.resolve('islandWakeBounds').setValue(this._wakeBounds);
            scope.resolve('islandWakeArea').setValue(this._wakeArea);
            scope.resolve('islandWakeRange').setValue(WAKE_RANGE);
            if (!this._wakePass) {
                const device = this.app.graphicsDevice;
                const target = new RenderTarget({ name: 'island-wake', colorBuffer: this.island.wakeMap, depth: false });
                const pass = new RenderPassShaderQuad(device);
                pass.name = 'IslandWake';
                pass.shader = ShaderUtils.createShader(device, {
                    uniqueName: 'IslandWake',
                    attributes: { aPosition: SEMANTIC_POSITION },
                    vertexChunk: 'quadVS',
                    fragmentGLSL: wakeMapGLSL
                });
                pass.init(target);
                pass.setClearColor(new Color(128 / 255, 128 / 255, 128 / 255, 0));
                pass.viewport = this._wakeDrawn;
                this._wakePass = pass;
                this.on('destroy', () => {
                    pass.destroy();
                    target.destroy();
                });
            }
            this._wakePass.render();
        }
        scope.resolve('islandWakeParams').setValue(params);
    }
}

// ---------------------------------------------------------------------------------------------
// The sound
// ---------------------------------------------------------------------------------------------

/**
 * The presses the island's sound may start at. Browsers let sound start only in answer to a
 * gesture, which a mouse button or a key gives as it goes down, but a touch only as it lifts; and
 * iOS Safari takes only a tap, never a drag.
 */
const WAKE_EVENTS = ['pointerdown', 'pointerup', 'keydown'];

/**
 * A number, varied up or down at random by as much as a share of itself.
 *
 * @param {number} value - The number.
 * @param {number} by - The share.
 * @returns {number} The number varied.
 */
const vary = (value, by) => value * (1 + (Math.random() * 2 - 1) * by);

/**
 * The island's footsteps: bare feet on each kind of ground, from takes made with ElevenLabs'
 * sound effects, cut into single steps, cleaned of the hiss and hum behind them, made as loud as
 * each other and packed one after another into one file (see STEP_SOUNDS_URL, and
 * assets/sounds/tropical-asmr-steps.txt for how). For each kind: how loud its steps play, a
 * walking step's against the island's other sounds, and where each of its steps is in the file,
 * its start and its length, in seconds. Sand has steps in the leaves strewn over it too, and the
 * sea steps in a film of water, to the ankles, to the knees and to the waist (see stepKind).
 */
const STEP_SOUNDS = {
    sand: {
        level: 0.72,
        steps: [
            [0.08, 0.7243], [0.8843, 0.525], [1.4893, 0.6707], [2.24, 0.6148],
            [2.9348, 0.717], [3.7318, 0.6458], [4.4576, 0.6168], [5.1543, 0.5538]
        ]
    },
    leaves: {
        level: 0.81,
        steps: [
            [5.7881, 0.75], [6.6181, 0.6543], [7.3523, 0.75], [8.1823, 0.5188],
            [8.7811, 0.6183], [9.4793, 0.538], [10.0973, 0.618], [10.7954, 0.671]
        ]
    },
    wet: {
        level: 0.99,
        steps: [
            [11.5463, 0.75], [12.3763, 0.6569], [13.1133, 0.743], [13.9363, 0.6202],
            [14.6366, 0.6909], [15.4074, 0.1927], [15.6802, 0.583]
        ]
    },
    grass: {
        level: 1.07,
        steps: [
            [16.3432, 0.483], [16.9062, 0.441], [17.4272, 0.3988], [17.906, 0.378],
            [18.364, 0.4325], [18.8765, 0.543], [19.4995, 0.6135], [20.193, 0.45]
        ]
    },
    litter: {
        level: 1.02,
        steps: [
            [20.723, 0.7002], [21.5032, 0.6995], [22.2827, 0.504], [22.8667, 0.544],
            [23.4907, 0.5519], [24.1226, 0.5295], [24.7321, 0.7105], [25.5226, 0.5328]
        ]
    },
    rock: {
        level: 1.01,
        steps: [
            [26.1354, 0.7043], [26.9196, 0.5245], [27.5241, 0.603], [28.2071, 0.5655],
            [28.8527, 0.3168], [29.2494, 0.3112]
        ]
    },
    boards: {
        level: 1.19,
        steps: [
            [29.6406, 0.1542], [29.8748, 0.2965], [30.2513, 0.3193], [30.6506, 0.2907],
            [31.0213, 0.3002], [31.4016, 0.3285], [31.8101, 0.2995], [32.1896, 0.2998]
        ]
    },
    film: {
        level: 1.23,
        steps: [
            [32.5693, 0.403], [33.0523, 0.9], [34.0323, 0.6994], [34.8117, 0.695],
            [35.5867, 0.8649], [36.5316, 0.5583], [37.1699, 0.7155]
        ]
    },
    ankle: {
        level: 1.42,
        steps: [
            [37.9654, 0.7575], [38.8029, 1], [39.8829, 0.473], [40.4359, 0.1793],
            [40.6951, 0.492], [41.2671, 0.622], [41.9691, 0.536], [42.5851, 1]
        ]
    },
    knee: {
        level: 1.46,
        steps: [
            [43.6651, 1.0798], [44.8248, 0.355], [45.2598, 0.6415], [45.9813, 0.409],
            [46.4703, 0.4415], [46.9918, 1.1], [48.1718, 0.4042], [48.6561, 0.3565]
        ]
    },
    waist: {
        level: 1.74,
        steps: [
            [49.0925, 1.1101], [50.2826, 0.433], [50.7956, 0.5185], [51.3941, 0.988],
            [52.4621, 1.012], [53.5541, 1.2]
        ]
    }
};

/**
 * The file of the footsteps' sounds (see STEP_SOUNDS).
 */
const STEP_SOUNDS_URL = 'assets/sounds/tropical-asmr-steps.mp3';

/**
 * How deep the sea is for each of its kinds of footstep (see STEP_SOUNDS), in meters.
 */
const WATER_STEPS = [['film', 0.03], ['ankle', 0.12], ['knee', 0.45], ['waist', 0.9]];

/**
 * The two footsteps of each kind played last (see playStep), which the next of the kind is not.
 */
const lastSteps = new Map();

/**
 * Which kind of footstep a step makes (see STEP_SOUNDS): in the sea, by how deep it is, the kind
 * for that depth or, between two, either, the nearer more often; on sand, a step in the leaves as
 * often as they cover it.
 *
 * @param {object} step - The step (see playStep).
 * @returns {string} The kind.
 */
const stepKind = (step) => {
    if (step.kind === 'water') {
        const last = WATER_STEPS.length - 1;
        const depth = math.clamp(step.depth, WATER_STEPS[0][1], WATER_STEPS[last][1]);
        let i = 0;
        while (i < last - 1 && depth > WATER_STEPS[i + 1][1]) {
            i++;
        }
        const [shallower, from] = WATER_STEPS[i];
        const [deeper, to] = WATER_STEPS[i + 1];
        return Math.random() < Math.log(depth / from) / Math.log(to / from) ? deeper : shallower;
    }
    if (step.kind === 'sand' && Math.random() < step.leaves) {
        return 'leaves';
    }
    return step.kind in STEP_SOUNDS ? step.kind : 'sand';
};

/**
 * Plays a footstep (see NoonWalk, which fires noon:step with one): one of the steps of its kind
 * (see stepKind), never either of the last two of the kind, a little higher or lower and louder
 * or quieter each time, as loud as the foot lands hard, and a little to the side of its foot; on
 * the jetty, each board at its own pitch. Landing from a jump, both feet land, a moment apart,
 * harder and lower.
 *
 * @param {BaseAudioContext} ctx - The context.
 * @param {AudioBuffer} sounds - The footsteps' sounds (see STEP_SOUNDS).
 * @param {AudioNode} out - Where it plays to.
 * @param {number} when - When the foot lands, on the context's clock.
 * @param {{ kind: string, depth: number, leaves: number, board: number, strength: number, landing: boolean, side: number }} step -
 * The step: its footing (see footing), how hard it lands, from 0 to 2 (a walking step about 0.9),
 * whether it is a landing, and which foot, -1 or 1.
 */
const playStep = (ctx, sounds, out, when, step) => {
    const kind = stepKind(step);
    const { level, steps } = STEP_SOUNDS[kind];
    let pitch = step.landing ? 0.92 : 1;
    if (step.kind === 'boards') {
        const hash = Math.sin(step.board * 12.9898 + 1) * 43758.5453;
        pitch *= 0.94 + 0.12 * (hash - Math.floor(hash));
    }
    const gain = level * (Math.min(step.strength, 2) / 0.88) * (step.landing ? 0.8 : 1);
    for (let foot = 0; foot < (step.landing ? 2 : 1); foot++) {
        const last = lastSteps.get(kind) ?? [];
        let i;
        do {
            i = Math.floor(Math.random() * steps.length);
        } while (steps.length > 2 && last.includes(i));
        lastSteps.set(kind, [i, last[0]]);
        const [start, length] = steps[i];
        const source = ctx.createBufferSource();
        source.buffer = sounds;
        source.playbackRate.value = vary(pitch, 0.04);
        const volume = ctx.createGain();
        volume.gain.value = vary(gain, 0.15);
        const pan = ctx.createStereoPanner();
        pan.pan.value = step.landing ? 0.1 * (foot * 2 - 1) : 0.12 * step.side;
        source.connect(volume).connect(pan).connect(out);
        // on to a little after its end, as some browsers decode the file a little late
        source.start(when + foot * (0.006 + 0.014 * Math.random()), start, length + 0.03);
    }
};

/**
 * The boat's sounds, from takes made with ElevenLabs' sound effects, cut, filtered and packed one
 * after another into one file (see SAIL_SOUNDS_URL, and assets/sounds/tropical-asmr-sail.txt for
 * how), each as loud as it goes: four loops, the water lapping at the hull as the boat lies still
 * and rushing past it under way, the wind in the rigging, and the sails flogging; and a few takes of
 * each of four sounds, the boom slamming over to the end of its sheet, the hull knocking on the
 * jetty, the keel dragging over the bottom, and the sheets creaking in their blocks. For each: how
 * loud it plays against the island's other sounds, heard from where the camera follows the boat
 * (see CHASE); for those the boat strikes, how hard a strike is heard in full, a softer one as
 * much softer, but never under three tenths as loud (the softest heard, see STRIKES); and where
 * it is in the file, its start and its length, in seconds. A slam or a knock starts a
 * millisecond before its take strikes, cutting off the take's quiet lead-in, so it is heard as
 * the boat strikes.
 */
const SAIL_SOUNDS = {
    lap: { level: 0.8, loop: [0.33, 10] },
    rush: { level: 0.38, loop: [10.91, 10] },
    rigging: { level: 0.26, loop: [21.49, 10] },
    flog: { level: 1.06, loop: [32.07, 6] },
    slam: { level: 1.26, full: 2.5, shots: [[38.431, 1.509], [40.053, 0.882], [41.06, 0.92]] },
    knock: { level: 2.67, full: 0.8, shots: [[42.102, 0.408], [42.62, 0.415], [43.16, 0.4], [43.677, 0.338]] },
    scrape: { level: 3.2, full: 2, shots: [[44.0949, 2.56], [46.7349, 1.45]] },
    creak: { level: 0.46, shots: [[48.2649, 1.27], [49.6149, 0.85], [50.5449, 1.2]] }
};

/**
 * The file of the boat's sounds (see SAIL_SOUNDS).
 */
const SAIL_SOUNDS_URL = 'assets/sounds/tropical-asmr-sail.mp3';

/**
 * The take of each of the boat's sounds played last (see playShot), which the next is not.
 */
const lastShots = new Map();

/**
 * Plays one of the boat's sounds heard once (see SAIL_SOUNDS): one of its takes, never the one
 * played last, a little higher or lower each time.
 *
 * @param {BaseAudioContext} ctx - The context.
 * @param {AudioBuffer} sounds - The boat's sounds.
 * @param {AudioNode} out - Where it plays to.
 * @param {string} kind - Which sound.
 * @param {number} gain - How loud.
 * @returns {number} How long it plays, in seconds.
 */
const playShot = (ctx, sounds, out, kind, gain) => {
    const { shots } = SAIL_SOUNDS[kind];
    let i;
    do {
        i = Math.floor(Math.random() * shots.length);
    } while (shots.length > 1 && i === lastShots.get(kind));
    lastShots.set(kind, i);
    const [start, length] = shots[i];
    const source = ctx.createBufferSource();
    source.buffer = sounds;
    source.playbackRate.value = vary(1, 0.05);
    const volume = ctx.createGain();
    volume.gain.value = gain;
    source.connect(volume).connect(out);
    // at once, and on to a little after its end, as Safari decodes the file 13 ms late
    source.start(0, start, length + 0.03);
    return length / source.playbackRate.value;
};

/**
 * The island's sound, made with Web Audio: the lagoon lapping on the sand, the far roar of the surf
 * on the reef, the trade wind in the palms rising and falling with its gusts, now and then a bird,
 * a walker's footsteps (see playStep), and the boat's sounds, as it lies at the jetty or sails (see
 * SAIL_SOUNDS). It starts at the first press of a mouse button or a key, or the first tap, as
 * browsers ask (see WAKE_EVENTS), and swells or fades with how near the camera is to the beach. It
 * pauses while the page is hidden, in a tab in the background or a minimized window, and goes on
 * when it is shown again; and while it is `muted`, as the page's sound switch sets it, it fades
 * out and stops, and it fades back in when it is not. On an iPhone it plays with the silent switch
 * on too, as a video does, pausing the sound of other apps as it starts; muted, it stops, and
 * leaves them free to play.
 */
export class NoonAudio extends Script {
    static scriptName = 'noonAudio';

    /**
     * The camera, which hears it.
     *
     * @attribute
     * @type {EntityType}
     */
    camera = null;

    /**
     * The boat, whose sounds it plays (see NoonBoat).
     *
     * @attribute
     * @type {EntityType}
     */
    boat = null;

    /**
     * The overall volume.
     *
     * @attribute
     * @range [0, 1]
     */
    volume = 0.6;

    /** @private */
    _muted = false;

    /**
     * Whether the sound is off.
     *
     * @attribute
     * @type {boolean}
     */
    set muted(value) {
        const was = this._muted;
        this._muted = value;
        if (was && !value) {
            // switched on again, at a press, which may start it
            this._wake();
        }
        this._fade();
    }

    get muted() {
        return this._muted;
    }

    initialize() {
        this.island = getIsland(this.app);
        // a press on one of the page's buttons counts only at its click, heard after the page has
        // acted on it, so that pressing the sound switch to turn the sound off never starts it
        const wake = (event) => {
            if (!event.target.closest?.('button')) {
                this._wake();
            }
        };
        const click = () => this._wake();
        const step = s => this._step(s);
        const strike = (what, speed) => this._strike(what, speed);
        const visibility = () => {
            if (document.hidden) {
                this.context?.suspend();
            } else if (!this._muted) {
                this.context?.resume();
            }
        };
        for (const type of WAKE_EVENTS) {
            window.addEventListener(type, wake, true);
        }
        window.addEventListener('click', click);
        document.addEventListener('visibilitychange', visibility);
        this.app.on('noon:step', step);
        this.app.on('noon:strike', strike);
        this.on('destroy', () => {
            for (const type of WAKE_EVENTS) {
                window.removeEventListener(type, wake, true);
            }
            window.removeEventListener('click', click);
            document.removeEventListener('visibilitychange', visibility);
            this.app.off('noon:step', step);
            this.app.off('noon:strike', strike);
            clearTimeout(this._hush);
            this.context?.close();
        });
    }

    /**
     * Starts the sound at a press, or sets it going again if it has stopped, unless it is muted:
     * tried at every press, as only some let it start (see WAKE_EVENTS).
     *
     * @private
     */
    _wake() {
        if (this._muted || document.hidden) return;
        this._start();
        if (this.context.state !== 'running') {
            this.context.resume();
        }
    }

    /**
     * Fades the sound in to its volume, or out while it is muted: it never cuts in or out.
     *
     * @private
     */
    _fade() {
        if (!this.master) return;
        const ctx = this.context;
        this.master.gain.setTargetAtTime(this._muted ? 0 : this.volume, ctx.currentTime, 0.12);
        clearTimeout(this._hush);
        if (this._muted) {
            // once it has faded out, stop it, so that a muted island lets go of the sound: on an
            // iPhone, other apps may play again
            this._hush = setTimeout(() => ctx.suspend(), 1000);
        }
    }

    _start() {
        if (this.context) return;
        // heard with an iPhone's silent switch on, as a video is (sound from other apps pauses as
        // it starts)
        if (navigator.audioSession) {
            navigator.audioSession.type = 'playback';
        }
        const ctx = new AudioContext();
        this.context = ctx;
        const master = ctx.createGain();
        master.gain.setValueAtTime(0, ctx.currentTime);
        master.connect(ctx.destination);
        this.master = master;
        this._fade();

        // the footsteps and the boat's sounds, which a limiter keeps from clipping as a walker
        // lands from a jump on dry leaves, or the boom slams over (see playStep and playShot)
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 6;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.15;
        limiter.connect(master);
        this.limiter = limiter;
        this._load(ctx, STEP_SOUNDS_URL, 'footsteps').then((sounds) => {
            this._stepSounds = sounds;
        });

        // the boat's, as loud as the camera is near it, and to the side it is on (see _hearBoat)
        const boatPan = ctx.createStereoPanner();
        boatPan.connect(limiter);
        const boatGain = ctx.createGain();
        boatGain.gain.value = 0;
        boatGain.connect(boatPan);
        this._boat = { gain: boatGain, pan: boatPan, sounds: null, loops: {}, until: {}, creak: 0 };
        this._load(ctx, SAIL_SOUNDS_URL, 'boat sounds').then((sounds) => {
            this._boatLoops(sounds);
        });

        // two seconds of brown noise, looped, for the sea and the wind to be made from
        const noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
        const d = noise.getChannelData(0);
        let last = 0;
        for (let i = 0; i < d.length; i++) {
            last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
            d[i] = last * 3.5;
        }
        const loop = (offset) => {
            const s = ctx.createBufferSource();
            s.buffer = noise;
            s.loop = true;
            s.start(0, offset);
            return s;
        };

        // The lagoon on the sand: low, slow swells of hiss, each a few seconds long
        const lap = ctx.createBiquadFilter();
        lap.type = 'lowpass';
        lap.frequency.value = 900;
        const lapGain = ctx.createGain();
        lapGain.gain.value = 0;
        loop(0).connect(lap).connect(lapGain).connect(master);
        this.lap = lapGain;

        // The surf on the reef, far off: a steady low roar
        const surf = ctx.createBiquadFilter();
        surf.type = 'lowpass';
        surf.frequency.value = 320;
        const surfGain = ctx.createGain();
        surfGain.gain.value = 0.25;
        loop(1.3).connect(surf).connect(surfGain).connect(master);
        this.surf = surfGain;

        // The wind in the palms: a band of noise whose pitch and level gust slowly
        const wind = ctx.createBiquadFilter();
        wind.type = 'bandpass';
        wind.frequency.value = 650;
        wind.Q.value = 0.7;
        const windGain = ctx.createGain();
        windGain.gain.value = 0.12;
        const gust = ctx.createOscillator();
        gust.frequency.value = 0.07;
        const gustDepth = ctx.createGain();
        gustDepth.gain.value = 300;
        gust.connect(gustDepth).connect(wind.frequency);
        gust.start();
        loop(2.6).connect(wind).connect(windGain).connect(master);
        this.wind = windGain;

        this._nextBird = ctx.currentTime + 2;
    }

    /**
     * Plays a walker's footstep, while the sound plays.
     *
     * @param {object} step - The step (see playStep).
     * @private
     */
    _step(step) {
        const ctx = this.context;
        if (ctx?.state === 'running' && !this._muted && this._stepSounds) {
            playStep(ctx, this._stepSounds, this.limiter, ctx.currentTime + 0.01, step);
        }
    }

    /**
     * Loads a file of sounds (see STEP_SOUNDS and SAIL_SOUNDS): until they have loaded, they are
     * not heard, and if they do not load, never.
     *
     * @param {AudioContext} ctx - The context they play in.
     * @param {string} url - The file.
     * @param {string} what - What they are, should they not load.
     * @returns {Promise<AudioBuffer|null>} The sounds, or null.
     * @private
     */
    async _load(ctx, url, what) {
        try {
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`${response.status} ${response.statusText}`);
            }
            return await ctx.decodeAudioData(await response.arrayBuffer());
        } catch (error) {
            if (ctx.state !== 'closed') {
                console.warn(`Tropical ASMR's ${what} did not load: ${error.message}`);
            }
            return null;
        }
    }

    /**
     * Sets the boat's looped sounds going, silent until they are heard (see _hearBoat), each from
     * somewhere along its loop.
     *
     * @param {AudioBuffer|null} sounds - The boat's sounds (see SAIL_SOUNDS).
     * @private
     */
    _boatLoops(sounds) {
        const ctx = this.context;
        if (!sounds || ctx.state === 'closed') return;
        const boat = this._boat;
        boat.sounds = sounds;
        for (const kind of ['lap', 'rush', 'rigging', 'flog']) {
            const [start, length] = SAIL_SOUNDS[kind].loop;
            const source = ctx.createBufferSource();
            source.buffer = sounds;
            source.loop = true;
            source.loopStart = start;
            source.loopEnd = start + length;
            const gain = ctx.createGain();
            gain.gain.value = 0;
            source.connect(gain).connect(boat.gain);
            source.start(0, start + Math.random() * length);
            boat.loops[kind] = { source, gain: gain.gain };
        }
    }

    /**
     * Plays the boat's sounds as it lies at the jetty or sails, from its motion (see Sailing): as
     * loud as it is near the camera, as from the helm's camera (see CHASE), and louder nearer, and
     * to the side it is on; the water lapping at its hull as it lies still, rushing past it as it
     * gathers way, higher the faster it goes; the wind in its rigging, as hard as the wind it
     * sails in blows; its sails flogging, faster in a harder wind, as they shake; and now and then,
     * as the wind fills its sails, its sheets creaking.
     *
     * @param {object} boat - The boat (see NoonBoat).
     * @param {Vec3} eye - Where the camera is.
     * @param {number} now - The context's clock.
     * @private
     */
    _hearBoat(boat, eye, now) {
        const sound = this._boat;
        const { motion, sailing } = boat;
        const at = boat.entity.getPosition();
        const dx = at.x - eye.x;
        const dz = at.z - eye.z;
        const distance = Math.max(Math.hypot(dx, at.y - eye.y, dz), 1);
        const right = this.camera.right;
        sound.gain.gain.setTargetAtTime(Math.min(CHASE.distance / distance, 1.4), now, 0.1);
        sound.pan.pan.setTargetAtTime(0.5 * (dx * right.x + dz * right.z) / distance, now, 0.1);
        const speed = sailing ? Math.max(motion.speed, 0) : 0;
        const wind = sailing ? Math.hypot(motion.apparent[0], motion.apparent[1]) : 0;
        const way = math.smoothstep(0.3, 3, speed);
        const { lap, rush, rigging, flog } = sound.loops;
        lap.gain.setTargetAtTime(SAIL_SOUNDS.lap.level * (0.6 + 0.4 * math.smoothstep(0, 0.8, speed)) * (1 - 0.7 * way), now, 0.3);
        rush.gain.setTargetAtTime(SAIL_SOUNDS.rush.level * way, now, 0.3);
        rush.source.playbackRate.setTargetAtTime(0.85 + 0.3 * way, now, 0.3);
        rigging.gain.setTargetAtTime(SAIL_SOUNDS.rigging.level * Math.min((wind / 10) ** 2, 1.2), now, 0.5);
        flog.gain.setTargetAtTime(SAIL_SOUNDS.flog.level * (sailing ? motion.luff : 0) * Math.min((wind / 7) ** 1.5, 1.2), now, 0.15);
        flog.source.playbackRate.setTargetAtTime(0.8 + 0.4 * math.smoothstep(3, 10, wind), now, 0.3);
        if (sailing && now > sound.creak) {
            const load = (1 - motion.luff) * Math.min((wind / 8) ** 2, 1.3);
            if (load > 0.2) {
                playShot(this.context, sound.sounds, sound.gain, 'creak', SAIL_SOUNDS.creak.level * vary(load, 0.3));
            }
            sound.creak = now + 4 + Math.random() * 6;
        }
    }

    /**
     * Plays the sound of the boat striking something as it sails (see NoonBoat, which fires
     * noon:strike with what it struck and how hard), louder the harder it struck: its boom
     * slamming over to the end of its sheet; its hull knocking on the jetty; or its keel dragging
     * over the bottom, one drag at a time.
     *
     * @param {string} what - What it struck (see STRIKES).
     * @param {number} speed - How hard: the boom's swing, in radians a second, or the boat's
     * speed, in meters a second.
     * @private
     */
    _strike(what, speed) {
        const ctx = this.context;
        const sound = this._boat;
        if (ctx?.state !== 'running' || this._muted || !sound?.sounds) return;
        const now = ctx.currentTime;
        if (now < (sound.until[what] ?? 0)) return;
        const { level, full } = SAIL_SOUNDS[what];
        const length = playShot(ctx, sound.sounds, sound.gain, what, level * math.clamp(speed / full, 0.3, 1));
        sound.until[what] = now + (what === 'scrape' ? length * 0.8 : 0.12);
    }

    _chirp(when, base) {
        const ctx = this.context;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(base, when);
        o.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.4), when + 0.09);
        g.gain.setValueAtTime(0, when);
        g.gain.linearRampToValueAtTime(0.035, when + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.14);
        o.connect(g).connect(this.master);
        o.start(when);
        o.stop(when + 0.16);
    }

    update() {
        const ctx = this.context;
        if (!ctx) return;
        const eye = this.camera.getPosition();
        const r = Math.hypot(eye.x, eye.z);
        const toBeach = Math.abs(r - shoreRadius(Math.atan2(eye.z, eye.x)));
        const near = 1 - math.smoothstep(8, 90, toBeach);
        const t = this.island.state.time;
        // each wave of the surge on the sand, along the stretch of beach nearest the eye: a rush
        // as it runs up, loud and then dying away as it stops, and a softer hiss as the backwash
        // drains, the bigger waves louder
        let rush = 0;
        const bearing = Math.atan2(eye.z, eye.x);
        for (let i = -1; i <= 1; i++) {
            const angle = bearing + (i * 12) / Math.max(r, 12);
            const cycles = swashCycles(Math.cos(angle), Math.sin(angle), 0, t);
            const wave = Math.floor(cycles);
            const p = cycles - wave;
            const run = p < SWASH.rise ?
                Math.pow(1 - p / SWASH.rise, 1.5) :
                0.3 * math.smoothstep(SWASH.rise, 1, p) * (1 - math.smoothstep(0.9, 1, p));
            rush += (run * swashReach(wave, angle)) / SWASH.high / 3;
        }
        this.lap.gain.setTargetAtTime(near * (0.12 + 0.5 * rush), ctx.currentTime, 0.2);
        this.wind.gain.setTargetAtTime(0.06 + 0.1 * math.smoothstep(0, 30, eye.y), ctx.currentTime, 0.5);
        const boat = this.boat?.script?.noonBoat;
        if (boat && this._boat.sounds) {
            this._hearBoat(boat, eye, ctx.currentTime);
        }
        if (ctx.currentTime > this._nextBird) {
            const calls = 1 + Math.floor(Math.random() * 4);
            const base = 2200 + Math.random() * 1600;
            for (let i = 0; i < calls; i++) {
                this._chirp(ctx.currentTime + i * 0.15, base);
            }
            this._nextBird = ctx.currentTime + 3 + Math.random() * 7;
        }
    }
}

import type { AppBase, Asset, LightComponent } from 'playcanvas';
import {
    BLUR_BOX,
    BLUR_GAUSSIAN,
    BoundingBox,
    Color,
    Entity,
    LAYERID_WORLD,
    LIGHTFALLOFF_INVERSESQUARED,
    LIGHTFALLOFF_LINEAR,
    LIGHTSHAPE_DISK,
    LIGHTSHAPE_PUNCTUAL,
    LIGHTSHAPE_RECT,
    LIGHTSHAPE_SPHERE,
    SHADOW_PCF1_32F,
    SHADOW_PCF3_32F,
    SHADOW_VSM_16F,
    SHADOWUPDATE_NONE,
    SHADOWUPDATE_REALTIME,
    Texture,
    Vec2,
    Vec3
} from 'playcanvas';
import { describe, expect, it } from 'vitest';

import type { AssetElement } from '../../../src/asset';
import type { LightComponentElement } from '../../../src/components/light-component';
import { bootApp } from '../../helpers/app';
import { useGuard } from '../../helpers/guard';

const scene = (lightAttributes = '') => `<pc-entity name="light"><pc-light ${lightAttributes}></pc-light></pc-entity>`;

/** Reads an engine component property named by a table row. */
const engineValue = (component: LightComponent, property: string) =>
    (component as unknown as Record<string, unknown>)[property];

/**
 * One row per attribute: the attribute, the engine property behind it, a non-default value, what
 * the engine must report for it, and the default that removal must restore. Ordered by
 * `observedAttributes` - the source of truth.
 *
 * Every `restored` value is the engine's own default. The four shadow-tuning ones used to differ,
 * which is what `matches a light the engine built itself` below now holds them to.
 */
const cases: [attribute: string, property: string, value: string, expected: unknown, restored: unknown][] = [
    ['affect-specularity', 'affectSpecularity', 'false', false, true],
    ['cascade-blend', 'cascadeBlend', '0.1', 0.1, 0],
    ['cascade-distribution', 'cascadeDistribution', '0.7', 0.7, 0.5],
    ['cast-shadows', 'castShadows', '', true, false],
    ['color', 'color', '1 0 0', new Color(1, 0, 0), new Color(1, 1, 1)],
    ['cookie-angle', 'cookieAngle', '30', 30, 0],
    // The engine keeps one channel as that channel three times over
    ['cookie-channel', 'cookieChannel', 'r', 'rrr', 'rgb'],
    ['cookie-falloff', 'cookieFalloff', 'false', false, true],
    ['cookie-intensity', 'cookieIntensity', '0.5', 0.5, 1],
    ['cookie-offset', 'cookieOffset', '0.25 0.5', new Vec2(0.25, 0.5), null],
    ['cookie-scale', 'cookieScale', '2 3', new Vec2(2, 3), null],
    ['falloff-mode', 'falloffMode', 'inverse-squared', LIGHTFALLOFF_INVERSESQUARED, LIGHTFALLOFF_LINEAR],
    ['inner-cone-angle', 'innerConeAngle', '20', 20, 40],
    ['intensity', 'intensity', '2', 2, 1],
    ['luminance', 'luminance', '800', 800, 0],
    ['normal-offset-bias', 'normalOffsetBias', '0.1', 0.1, 0],
    ['num-cascades', 'numCascades', '4', 4, 1],
    ['outer-cone-angle', 'outerConeAngle', '30', 30, 45],
    ['penumbra-falloff', 'penumbraFalloff', '5', 5, 1],
    ['penumbra-size', 'penumbraSize', '0.5', 0.5, 1],
    ['range', 'range', '25', 25, 10],
    ['shadow-bias', 'shadowBias', '0.1', 0.1, 0.05],
    ['shadow-blocker-samples', 'shadowBlockerSamples', '8', 8, 16],
    ['shadow-bounds', 'shadowBounds', '0 2 0 5 2 5', new BoundingBox(new Vec3(0, 2, 0), new Vec3(5, 2, 5)), null],
    ['shadow-distance', 'shadowDistance', '60', 60, 40],
    ['shadow-intensity', 'shadowIntensity', '0.6', 0.6, 1],
    ['shadow-resolution', 'shadowResolution', '2048', 2048, 1024],
    ['shadow-samples', 'shadowSamples', '8', 8, 16],
    ['shadow-type', 'shadowType', 'pcf1-32f', SHADOW_PCF1_32F, SHADOW_PCF3_32F],
    // Not this-frame, which the engine switches to none once it has rendered the shadow
    ['shadow-update-mode', 'shadowUpdateMode', 'none', SHADOWUPDATE_NONE, SHADOWUPDATE_REALTIME],
    ['shape', 'shape', 'rect', LIGHTSHAPE_RECT, LIGHTSHAPE_PUNCTUAL],
    ['type', 'type', 'omni', 'omni', 'directional'],
    ['volumetric-scattering', 'volumetricScattering', '0.5', 0.5, 1],
    ['vsm-bias', 'vsmBias', '0.01', 0.01, 0.0025],
    ['vsm-blur-mode', 'vsmBlurMode', 'box', BLUR_BOX, BLUR_GAUSSIAN],
    ['vsm-blur-size', 'vsmBlurSize', '5', 5, 11]
];

/** A lazy texture for a cookie. jsdom never completes image loads, so a test completes it by hand. */
const COOKIE_ASSET = '<pc-asset id="cookie" src="cookie.png" lazy></pc-asset>';

/**
 * Completes a texture asset's load by hand, firing its real `load` event.
 *
 * @param asset - The pending texture asset.
 * @param app - The booted application, for its graphics device.
 * @returns The texture the asset now holds.
 */
const finishTextureLoad = (asset: Asset, app: AppBase) => {
    const texture = new Texture(app.graphicsDevice, { width: 4, height: 4 });
    asset.resource = texture;
    asset.loaded = true;
    asset.fire('load', asset);
    return texture;
};

describe('<pc-light>', () => {
    const { warnings } = useGuard();

    describe('#component', () => {
        it('creates the light component with the engine defaults', async () => {
            const { get } = await bootApp(scene());
            const component = get<LightComponentElement>('pc-light').component!;

            expect(component).toBeDefined();
            expect(component.enabled).toBe(true);

            for (const [attribute, property, , , restored] of cases) {
                expect.soft(engineValue(component, property), attribute).toEqual(restored);
            }
        });

        it('matches a light the engine built itself', async () => {
            const { app, get } = await bootApp(scene());
            const element = get<LightComponentElement>('pc-light').component!;

            // Every property the element writes, compared against a component built from no data
            // at all. Catches a default drifting on either side, including the properties the
            // element does not expose but does not touch either.
            const bare = new Entity('bare', app);
            app.root.addChild(bare);
            const engine = bare.addComponent('light') as LightComponent;

            for (const [attribute, property] of cases) {
                expect
                    .soft(engineValue(element, property), `${attribute} vs a bare engine light`)
                    .toEqual(engineValue(engine, property));
            }
        });
    });

    describe('[enabled]', () => {
        it('keeps the light out of the layers until the element is enabled', async () => {
            const { app, get } = await bootApp(scene('enabled="false"'));
            const element = get<LightComponentElement>('pc-light');
            const world = app.scene.layers.getLayerById(LAYERID_WORLD)!;

            expect(world.hasLight(element.component!.light), 'not lighting while disabled').toBe(false);

            element.removeAttribute('enabled');
            expect(world.hasLight(element.component!.light), 'lighting once enabled').toBe(true);
        });
    });

    describe('[cookie-asset]', () => {
        it('projects the texture of the asset it names once it loads', async () => {
            const { app, get } = await bootApp(`${COOKIE_ASSET}${scene('type="spot" cookie-asset="cookie"')}`);
            const component = get<LightComponentElement>('pc-light').component!;
            const asset = get<AssetElement>('pc-asset').asset!;

            expect(component.cookieAsset, 'the engine is given the asset').toBe(asset.id);
            expect(component.cookie, 'and has no texture until it loads').toBeNull();

            const texture = finishTextureLoad(asset, app);
            expect(component.cookie).toBe(texture);
        });

        it('takes a cookie written after boot, and drops it when the attribute is removed', async () => {
            const { app, get } = await bootApp(`${COOKIE_ASSET}${scene('type="spot"')}`);
            const light = get<LightComponentElement>('pc-light');
            const asset = get<AssetElement>('pc-asset').asset!;

            light.setAttribute('cookie-asset', 'cookie');
            const texture = finishTextureLoad(asset, app);
            expect(light.component!.cookie).toBe(texture);

            light.removeAttribute('cookie-asset');
            expect(light.component!.cookieAsset).toBeNull();
            expect(light.component!.cookie).toBeNull();
        });

        it('gives the engine no cookie for an id that names no asset', async () => {
            const { get } = await bootApp(scene('type="spot" cookie-asset="missing"'));

            expect(get<LightComponentElement>('pc-light').component!.cookieAsset).toBeNull();
        });
    });

    describe('attributes', () => {
        it('applies every declarative attribute through the initial component data', async () => {
            const markup = cases
                .map(([attribute, , value]) => (value === '' ? attribute : `${attribute}="${value}"`))
                .join(' ');
            const { get } = await bootApp(scene(markup));
            const component = get<LightComponentElement>('pc-light').component!;

            for (const [attribute, property, , expected] of cases) {
                expect.soft(engineValue(component, property), attribute).toEqual(expected);
            }
        });

        it('writes attribute changes through to the component', async () => {
            const { get } = await bootApp(scene());
            const light = get<LightComponentElement>('pc-light');

            for (const [attribute, property, value, expected] of cases) {
                light.setAttribute(attribute, value);
                expect.soft(engineValue(light.component!, property), attribute).toEqual(expected);
            }
        });

        it('restores the engine default when an attribute is removed', async () => {
            const { get } = await bootApp(scene());
            const light = get<LightComponentElement>('pc-light');

            for (const [attribute, property, value, , restored] of cases) {
                light.setAttribute(attribute, value);
                light.removeAttribute(attribute);
                expect.soft(engineValue(light.component!, property), attribute).toEqual(restored);
            }
        });

        it('falls back to the default and warns once per invalid value', async () => {
            const { get } = await bootApp(
                scene('type="area" shadow-type="pcf7-32f" shape="cube" intensity="bright" shadow-bias="soft"')
            );
            const component = get<LightComponentElement>('pc-light').component!;

            warnings.expect(
                "Invalid value 'area' for attribute 'type'. Valid values: directional, omni, spot. Using 'directional'."
            );
            warnings.expect(
                "Invalid value 'pcf7-32f' for attribute 'shadow-type'. Valid values: pcf1-16f, pcf1-32f, pcf3-16f, pcf3-32f, pcf5-16f, pcf5-32f, vsm-16f, vsm-32f, pcss-32f. Using 'pcf3-32f'."
            );
            warnings.expect(
                "Invalid value 'cube' for attribute 'shape'. Valid values: punctual, rect, disk, sphere. Using 'punctual'."
            );
            warnings.expect("Invalid value 'bright' for attribute 'intensity'. Expected a finite number. Using '1'.");
            warnings.expect(
                "Invalid value 'soft' for attribute 'shadow-bias'. Expected a finite number. Using '0.05'."
            );

            expect(component.type).toBe('directional');
            expect(component.shadowType).toBe(SHADOW_PCF3_32F);
            expect(component.shape).toBe(LIGHTSHAPE_PUNCTUAL);
            expect(component.intensity).toBe(1);
            expect(component.shadowBias).toBe(0.05);
        });

        it('leaves the shadow fitted to each camera when the shadow bounds are malformed', async () => {
            // A box is its center and its half extents: 6 numbers, so a 3-number value is not one
            const { get } = await bootApp(scene('shadow-bounds="0 2 0"'));

            warnings.expect(
                "Invalid value '0 2 0' for attribute 'shadow-bounds'. Expected 6 space-separated numbers. Using 'null'."
            );
            expect(get<LightComponentElement>('pc-light').component!.shadowBounds).toBeNull();
        });

        it('maps each light shape name to its own engine constant', async () => {
            const { get } = await bootApp(scene());
            const light = get<LightComponentElement>('pc-light');

            const shapes = [
                ['punctual', LIGHTSHAPE_PUNCTUAL],
                ['rect', LIGHTSHAPE_RECT],
                ['disk', LIGHTSHAPE_DISK],
                ['sphere', LIGHTSHAPE_SPHERE]
            ] as const;

            for (const [name, constant] of shapes) {
                light.setAttribute('shape', name);
                expect.soft(light.component!.shape, name).toBe(constant);
            }
        });

        it('maps each PCF shadow type name to its own engine constant', async () => {
            const { get } = await bootApp(scene());
            const light = get<LightComponentElement>('pc-light');

            // The PCF family is not device-gated, so these reach the component unchanged. VSM and
            // PCSS are covered by the downgrade test below.
            const names = ['pcf1-16f', 'pcf1-32f', 'pcf3-16f', 'pcf3-32f', 'pcf5-16f', 'pcf5-32f'] as const;

            const values = names.map((name) => {
                light.setAttribute('shadow-type', name);
                return light.component!.shadowType;
            });

            expect(new Set(values).size, 'each name resolves to its own constant').toBe(names.length);
            expect(values[names.indexOf('pcf3-32f')]).toBe(SHADOW_PCF3_32F);
        });

        it('lets the engine downgrade a shadow type the device cannot render', async () => {
            const { get } = await bootApp(scene());
            const light = get<LightComponentElement>('pc-light');

            // Light#shadowType downgrades by device capability, and the two paths differ: the null
            // device renders half-float but not float, so 32-bit VSM drops one step to 16-bit
            // while PCSS drops all the way to PCF3. The element keeps the request either way -
            // this divergence is the engine's, not the element's, and is pinned so a change to
            // either side shows up here.
            light.setAttribute('shadow-type', 'vsm-32f');
            expect(light.shadowType, 'the element keeps the request').toBe('vsm-32f');
            expect(light.component!.shadowType, '32-bit VSM falls to 16-bit').toBe(SHADOW_VSM_16F);

            light.setAttribute('shadow-type', 'pcss-32f');
            expect(light.component!.shadowType, 'PCSS falls to PCF3').toBe(SHADOW_PCF3_32F);
        });
    });
});

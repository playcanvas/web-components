import type { AppBase, Asset } from 'playcanvas';
import { LAYERID_SKYBOX, Quat, SKYTYPE_BOX, SKYTYPE_DOME, SKYTYPE_INFINITE, Texture } from 'playcanvas';
import { describe, expect, it } from 'vitest';

import type { AssetElement } from '../../src/asset';
import type { SkyElement } from '../../src/sky';
import { bootApp } from '../helpers/app';
import { useGuard } from '../helpers/guard';

/**
 * Two lazy textures for the sky to race between. jsdom never completes image loads, so a lazy
 * texture stays pending until a test completes it by hand.
 */
const SKY_ASSETS = `
    <pc-asset id="sky-a" src="sky-a.png" lazy></pc-asset>
    <pc-asset id="sky-b" src="sky-b.png" lazy></pc-asset>
`;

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

describe('<pc-sky>', () => {
    const { uncaught } = useGuard();

    const settleTask = () => new Promise((resolve) => {
        setTimeout(resolve, 0);
    });

    it('applies the rotation authored in markup when it generates the skybox', async () => {
        const { app, get } = await bootApp(
            `${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a" rotation="0 90 0"></pc-sky></pc-scene>`
        );
        const sky = get<SkyElement>('pc-sky');
        const assetA = get<AssetElement>('pc-asset[id="sky-a"]').asset!;

        // The rotation was parsed before the sky had a scene to write it to. The load parks on
        // app readiness before it subscribes; a macrotask lets it land.
        await settleTask();
        finishTextureLoad(assetA, app);
        expect(app.scene.skybox, 'the skybox was generated').toBeTruthy();
        expect(app.scene.skyboxRotation, 'with the authored rotation').toEqual(new Quat().setFromEulerAngles(0, 90, 0));

        sky.setAttribute('rotation', '0 45 0');
        expect(app.scene.skyboxRotation, 'and a later change applies directly').toEqual(
            new Quat().setFromEulerAngles(0, 45, 0)
        );
        expect(uncaught.seen).toEqual([]);
    });

    it('reads what was written until it generates the skybox, and the scene from then on', async () => {
        const { app, get } = await bootApp(
            `${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a" intensity="2" type="dome"></pc-sky></pc-scene>`
        );
        const sky = get<SkyElement>('pc-sky');
        const assetA = get<AssetElement>('pc-asset[id="sky-a"]').asset!;
        await settleTask();

        // The scene's own sky settings until this element configures them
        expect(app.scene.skyboxIntensity).toBe(1);
        expect(sky.intensity).toBe(2);
        expect(sky.type).toBe('dome');

        finishTextureLoad(assetA, app);
        expect(app.scene.skyboxIntensity).toBe(2);

        app.scene.skyboxIntensity = 3;
        app.scene.sky.type = SKYTYPE_BOX;
        expect(sky.intensity).toBe(3);
        expect(sky.type).toBe('box');

        // Removed, it reads what was written again
        sky.remove();
        expect(sky.intensity).toBe(2);
        expect(sky.type).toBe('dome');
        expect(uncaught.seen).toEqual([]);
    });

    it('generates the skybox only from the newest asset when a superseded load settles later', async () => {
        const { app, get } = await bootApp(`${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a"></pc-sky></pc-scene>`);
        const sky = get<SkyElement>('pc-sky');
        const assetA = get<AssetElement>('pc-asset[id="sky-a"]').asset!;
        const assetB = get<AssetElement>('pc-asset[id="sky-b"]').asset!;

        // The load parks on app readiness before it subscribes; a macrotask lets it land
        await settleTask();
        sky.setAttribute('asset', 'sky-b');
        await settleTask();

        // B settles first, then A - the superseded texture must not regenerate the skybox
        finishTextureLoad(assetB, app);
        const skybox = app.scene.skybox;
        expect(skybox, 'the newest asset generated the skybox').toBeTruthy();

        finishTextureLoad(assetA, app);
        expect(app.scene.skybox, 'the superseded asset did not regenerate it').toBe(skybox);
        expect(uncaught.seen).toEqual([]);
    });

    it('survives an asset whose load already failed, and uses a later reload', async () => {
        const { app, get } = await bootApp(`${SKY_ASSETS}<pc-scene><pc-sky></pc-sky></pc-scene>`);
        const sky = get<SkyElement>('pc-sky');
        const assetA = get<AssetElement>('pc-asset[id="sky-a"]').asset!;

        // The failed shape: the engine marks a failed load `loaded` with no resource
        assetA.loaded = true;

        sky.setAttribute('asset', 'sky-a');
        await settleTask();
        expect(app.scene.skybox ?? null, 'no skybox from an empty resource').toBeNull();

        // Without an error callback the binding waits, so a successful reload still delivers
        finishTextureLoad(assetA, app);
        expect(app.scene.skybox, 'the reload generated the skybox').toBeTruthy();
        expect(uncaught.seen).toEqual([]);
    });

    describe('[enabled]', () => {
        it('lights the scene from a sky it does not render', async () => {
            const { app, get, render } = await bootApp(
                `${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a" enabled="false"></pc-sky></pc-scene>`
            );
            const assetA = get<AssetElement>('pc-asset[id="sky-a"]').asset!;

            await settleTask();
            finishTextureLoad(assetA, app);

            // The engine builds a sky's mesh as it renders
            render();

            expect(app.scene.sky.enabled, 'the sky is disabled').toBe(false);
            expect(app.scene.sky.skyMesh, 'so it builds no mesh').toBeNull();
            expect(app.scene.skybox, 'and the skybox still lights the scene').toBeTruthy();
            // The layer belongs to the scene, and may hold more than the sky
            expect(app.scene.layers.getLayerById(LAYERID_SKYBOX)!.enabled, 'the skybox layer is left on').toBe(true);
        });

        it('hides and shows the sky at runtime, keeping its type', async () => {
            const { app, get, render } = await bootApp(
                `${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a" type="dome"></pc-sky></pc-scene>`
            );
            const sky = get<SkyElement>('pc-sky');

            await settleTask();
            finishTextureLoad(get<AssetElement>('pc-asset[id="sky-a"]').asset!, app);
            render();
            expect(app.scene.sky.skyMesh, 'an enabled sky builds the mesh').not.toBeNull();

            sky.setAttribute('enabled', 'false');
            expect(app.scene.sky.enabled, 'false hides the skybox').toBe(false);
            expect(app.scene.sky.skyMesh, 'and releases its mesh').toBeNull();
            expect(app.scene.sky.type, 'and leaves the projection as it was').toBe(SKYTYPE_DOME);

            sky.removeAttribute('enabled');
            expect(app.scene.sky.enabled, 'removing it shows the skybox again').toBe(true);
            expect(app.scene.sky.type).toBe(SKYTYPE_DOME);

            render();
            expect(app.scene.sky.skyMesh, 'with a mesh').not.toBeNull();
        });

        it('hands the scene back its sky when a hidden one is removed', async () => {
            const { app, get } = await bootApp(
                `${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a" enabled="false"></pc-sky></pc-scene>`
            );
            const sky = get<SkyElement>('pc-sky');

            await settleTask();
            finishTextureLoad(get<AssetElement>('pc-asset[id="sky-a"]').asset!, app);
            expect(app.scene.sky.enabled).toBe(false);

            sky.remove();

            // Hiding the sky was this element's doing, so a skybox assigned by other means shows
            expect(app.scene.skybox, 'the skybox it generated is released').toBeNull();
            expect(app.scene.sky.enabled, 'and the sky is enabled again').toBe(true);
        });
    });

    describe('[type]', () => {
        it('switches between the sky types at runtime', async () => {
            const { app, get } = await bootApp(
                `${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a" type="dome"></pc-sky></pc-scene>`
            );
            const sky = get<SkyElement>('pc-sky');

            await settleTask();
            finishTextureLoad(get<AssetElement>('pc-asset[id="sky-a"]').asset!, app);
            expect(app.scene.sky.type).toBe(SKYTYPE_DOME);

            sky.setAttribute('type', 'box');
            expect(app.scene.sky.type).toBe(SKYTYPE_BOX);

            sky.removeAttribute('type');
            expect(app.scene.sky.type).toBe(SKYTYPE_INFINITE);
        });

        it('takes a new type while hidden, and shows it once enabled', async () => {
            const { app, get, render } = await bootApp(
                `${SKY_ASSETS}<pc-scene><pc-sky asset="sky-a" enabled="false"></pc-sky></pc-scene>`
            );
            const sky = get<SkyElement>('pc-sky');

            await settleTask();
            finishTextureLoad(get<AssetElement>('pc-asset[id="sky-a"]').asset!, app);

            sky.setAttribute('type', 'dome');
            render();
            expect(app.scene.sky.type).toBe(SKYTYPE_DOME);
            expect(app.scene.sky.skyMesh, 'a hidden sky builds no mesh for its new type').toBeNull();

            sky.setAttribute('enabled', 'true');
            render();
            expect(app.scene.sky.skyMesh, 'an enabled one does').not.toBeNull();
        });
    });
});

import { GAMMA_NONE, Quat, TONEMAP_ACES, Vec3 } from 'playcanvas';
import { describe, expect, it } from 'vitest';

import type { AppElement } from '../../src/app';
import { attributeNames } from '../../src/attributes';
import type { CameraComponentElement } from '../../src/components/camera-component';
import type { ElementComponentElement } from '../../src/components/element-component';
import type { LightComponentElement } from '../../src/components/light-component';
import type { SoundSlotElement } from '../../src/components/sound-slot';
import type { EntityElement } from '../../src/entity';
import type { SceneElement } from '../../src/scene';
import { bootApp } from '../helpers/app';
import { useGuard } from '../helpers/guard';
import { COMPONENT_TAGS } from '../helpers/tags';

/**
 * A property reads its engine object's current value while there is one, and the value last
 * written to it while there is not. Each element's own suite covers what it does with a value;
 * this one covers the reading back, across the library.
 */

/**
 * Names the attribute of a property, as `attributes.ts` and the manifest plugin do: a run of
 * capitals is one word, so `enableGGXSpecular` is `enable-ggx-specular`.
 *
 * @param name - The property name.
 * @returns The attribute name.
 */
const camelToKebab = (name: string) =>
    name
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
        .toLowerCase();

/**
 * Finds the property behind an attribute among the element's accessors.
 *
 * @param element - The element.
 * @param attribute - The attribute name.
 * @returns The property name.
 */
const propertyOf = (element: Element, attribute: string) => {
    for (
        let proto = Object.getPrototypeOf(element);
        proto !== HTMLElement.prototype;
        proto = Object.getPrototypeOf(proto)
    ) {
        const name = Object.getOwnPropertyNames(proto).find((candidate) => camelToKebab(candidate) === attribute);
        if (name) {
            return name;
        }
    }
    throw new Error(`<${element.localName}> has no property for its '${attribute}' attribute`);
};

/**
 * Whether two property values are the same value: numbers to within float precision, and math
 * types, arrays, boxes and planes by their components, whichever object holds them.
 *
 * @param a - One value.
 * @param b - The other.
 * @returns Whether they are the same.
 */
const same = (a: any, b: any): boolean => {
    if (typeof a === 'number' && typeof b === 'number') {
        return a === b || Math.abs(a - b) < 1e-4;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((value, i) => same(value, b[i]));
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
        const components = ['x', 'y', 'z', 'w', 'r', 'g', 'b', 'a'].filter((key) => key in a);
        if (components.length > 0) {
            return components.every((key) => same(a[key], b[key]));
        }
        if ('center' in a) {
            return same(a.center, b.center) && same(a.halfExtents, b.halfExtents);
        }
        if ('normal' in a) {
            return same(a.normal, b.normal) && same(a.distance, b.distance);
        }
    }
    return Object.is(a, b);
};

/**
 * An attribute value other than the default, for the attribute kinds whose values can be made up
 * without knowing the attribute: booleans, numbers, colors, rotations and vectors. `null` for the
 * rest, and a null default is taken for a number.
 *
 * @param value - The property's default.
 * @returns The attribute text, or `null`.
 */
const otherThan = (value: any): string | null => {
    if (typeof value === 'boolean') {
        return value ? 'false' : 'true';
    }
    if (typeof value === 'number') {
        return Number.isFinite(value) ? String(value + 0.5) : '7';
    }
    if (value === null) {
        return '3';
    }
    if (typeof value === 'object' && 'r' in value) {
        return '0.2 0.4 0.6';
    }
    if (value instanceof Quat) {
        // Written as Euler angles
        return '10 20 30';
    }
    if (typeof value === 'object' && 'x' in value) {
        return ['x', 'y', 'z', 'w']
            .filter((key) => key in value)
            .map((key) => value[key] + 0.25)
            .join(' ');
    }
    return null;
};

/**
 * The value to use instead of a made-up one, or `null` to leave the attribute at its default:
 * where the made-up value does not parse, or is one the engine adjusts. The property reports an
 * adjustment, as a component test below shows, but this suite wants values that read back as
 * written.
 */
const INSTEAD: Record<string, Record<string, string | null>> = {
    // The engine keeps the opacity of a text in the alpha of its color
    'pc-element': { opacity: null },
    'pc-light': {
        // The engine keeps whole cascades, from 1 to 4
        'num-cascades': '2',
        // A box, which has no default to make one from
        'shadow-bounds': '0 1 0 2 2 2'
    },
    // Cascade names, not the bitmask they make
    'pc-render': { 'shadow-cascade-mask': '0 1' },
    // In screen space the engine sizes the screen to the canvas
    'pc-screen': { 'screen-space': null },
    // The engine clamps a slot's volume to 1
    'pc-sound-slot': { volume: '0.5' },
    // As for a text
    'pc-sprite': { opacity: null }
};

/** Each element with a schema, the attributes it needs to have one, and what to put it inside. */
const CASES: [tag: string, needs: string, wrap: (element: string) => string][] = [
    ...COMPONENT_TAGS.map((tag): [string, string, (element: string) => string] => [
        tag,
        // A text element has the most attributes that apply to it. Sized to fit, it would take the
        // size of its (empty) text rather than its own.
        tag === 'pc-element' ? 'type="text" auto-width="false" auto-height="false"' : '',
        (element) => `<pc-entity name="host">${element}</pc-entity>`
    ]),
    ['pc-entity', '', (element) => element],
    ['pc-model', '', (element) => element],
    ['pc-scene', '', (element) => element],
    ['pc-sound-slot', 'name="slot"', (element) => `<pc-entity><pc-sound>${element}</pc-sound></pc-entity>`],
    [
        'pc-sprite-clip',
        'name="clip"',
        (element) => `<pc-entity><pc-sprite type="animated">${element}</pc-sprite></pc-entity>`
    ]
];

describe('live properties', () => {
    const { warnings } = useGuard();

    describe('every schema property', () => {
        /**
         * Boots one element and lists every schema property whose value differs from what was
         * written to it.
         *
         * @param tag - The element's tag.
         * @param needs - The attributes it needs to have an engine object.
         * @param wrap - Places it where it belongs.
         * @param authored - The attributes under test.
         * @returns A line for each property that reads back something else.
         */
        const differences = async (tag: string, needs: string, wrap: (element: string) => string, authored: string) => {
            const { get } = await bootApp(wrap(`<${tag} ${needs} ${authored}></${tag}>`));
            const element = get<HTMLElement>(tag) as unknown as Record<string, unknown> & HTMLElement;

            // The same element out of the document: what was written to it, with nothing to read
            const written = element.cloneNode(false) as typeof element;

            // An enabled pc-audio-listener becomes the engine's current listener, which reaches for
            // the Web Audio API that jsdom lacks - the engine warns about that once per file. An
            // auto-play slot with no asset has nothing to play, which the engine also warns about.
            warnings.allow('No support for Web Audio API found');
            warnings.allow(/Trying to play SoundSlot slot but it is not loaded/);

            return attributeNames(element.constructor)
                .map((attribute) => propertyOf(element, attribute))
                .filter((property) => !same(element[property], written[property]))
                .map(
                    (property) =>
                        `${property}: reads ${String(element[property])}, was written ${String(written[property])}`
                );
        };

        it.for(CASES)('of %s reads its default back from the engine', async ([tag, needs, wrap]) => {
            expect(await differences(tag, needs, wrap, '')).toEqual([]);
        });

        it.for(CASES)('of %s reads an authored value back from the engine', async ([tag, needs, wrap]) => {
            const detached = document.createElement(tag) as unknown as Record<string, unknown> & HTMLElement;
            const authored = attributeNames(detached.constructor)
                .map((attribute) => {
                    const value =
                        attribute in (INSTEAD[tag] ?? {})
                            ? INSTEAD[tag][attribute]
                            : otherThan(detached[propertyOf(detached, attribute)]);
                    return value === null ? '' : `${attribute}="${value}"`;
                })
                .join(' ');

            expect(await differences(tag, needs, wrap, authored)).toEqual([]);
        });
    });

    describe('<pc-entity>', () => {
        it('reads the transform, state and tags a script gives the entity', async () => {
            const { get } = await bootApp('<pc-entity name="crate" position="1 2 3" tags="a"></pc-entity>');
            const element = get<EntityElement>('pc-entity');
            const entity = element.entity!;

            entity.setLocalPosition(4, 5, 6);
            entity.setLocalEulerAngles(0, 90, 0);
            entity.setLocalScale(2, 2, 2);
            entity.enabled = false;
            entity.name = 'barrel';
            entity.tags.add('b');

            expect(element.position).toEqual(new Vec3(4, 5, 6));
            expect(element.rotation.y).toBeCloseTo(90);
            expect(element.scale).toEqual(new Vec3(2, 2, 2));
            expect(element.enabled).toBe(false);
            expect(element.name).toBe('barrel');
            expect(element.tags).toEqual(['a', 'b']);
            expect(element.getAttribute('position'), 'the attribute keeps what was authored').toBe('1 2 3');
        });

        it('creates its entity with the authored state, not the engine default', async () => {
            // The entity is adopted only once it is seeded: before that, the property would have
            // read the new entity's default rather than the attribute
            const { get } = await bootApp('<pc-entity name="hidden" enabled="false"></pc-entity>');
            const element = get<EntityElement>('pc-entity');

            expect(element.entity!.enabled).toBe(false);
            expect(element.enabled).toBe(false);
        });

        it('reads the value last written once its entity is gone, and creates the next one with it', async () => {
            const { get, appElement } = await bootApp('<pc-entity position="1 2 3"></pc-entity>');
            const element = get<EntityElement>('pc-entity');

            element.entity!.setLocalPosition(9, 9, 9);
            element.remove();

            expect(element.entity).toBeNull();
            expect(element.position, 'what the script did went with the entity').toEqual(new Vec3(1, 2, 3));

            appElement.appendChild(element);
            await element.ready();
            expect(element.entity!.getLocalPosition()).toEqual(new Vec3(1, 2, 3));
        });
    });

    describe('a component element', () => {
        it('reads its enabled state and its values from the component', async () => {
            const { get } = await bootApp('<pc-entity><pc-light intensity="2"></pc-light></pc-entity>');
            const light = get<LightComponentElement>('pc-light');

            light.component!.enabled = false;
            light.component!.intensity = 3;

            expect(light.enabled).toBe(false);
            expect(light.intensity).toBe(3);
        });

        it('reads a value the engine keeps as a constant back by its name', async () => {
            const { get } = await bootApp(
                '<pc-entity><pc-camera tonemap="linear" gamma="srgb"></pc-camera></pc-entity>'
            );
            const camera = get<CameraComponentElement>('pc-camera');

            camera.component!.toneMapping = TONEMAP_ACES;
            camera.component!.gammaCorrection = GAMMA_NONE;

            expect(camera.tonemap).toBe('aces');
            expect(camera.gamma).toBe('linear');
        });

        it('reads a value the engine has none for back as written', async () => {
            // A group element has no text, and the engine reports its text properties as null
            const { get } = await bootApp(
                '<pc-entity><pc-element type="group" text="hi" font-size="12"></pc-element></pc-entity>'
            );
            const element = get<ElementComponentElement>('pc-element');

            expect(element.component!.text).toBeNull();
            expect(element.text).toBe('hi');
            expect(element.fontSize).toBe(12);

            element.type = 'text';
            element.component!.text = 'changed';
            expect(element.text, 'and the engine value once it has one').toBe('changed');
        });

        it('reads a value the engine adjusted', async () => {
            const { get } = await bootApp(
                '<pc-entity><pc-sound><pc-sound-slot name="s" volume="1.5"></pc-sound-slot></pc-sound></pc-entity>'
            );
            const slot = get<SoundSlotElement>('pc-sound-slot');

            expect(slot.volume, 'the engine clamps a slot volume to 1').toBe(1);
            expect(slot.getAttribute('volume')).toBe('1.5');
        });
    });

    describe('<pc-app> and <pc-scene>', () => {
        it('apply their authored values, and read the engine values back', async () => {
            const { app, get } = await bootApp('<pc-scene exposure="2" fog="linear"></pc-scene>', {
                appAttributes: 'time-scale="0.5"'
            });
            const appElement = get<AppElement>('pc-app');
            const scene = get<SceneElement>('pc-scene');

            // Each adopts its engine object before seeding it, so the seeding must not read the
            // properties back
            expect(app.timeScale).toBe(0.5);
            expect(app.scene.exposure).toBe(2);

            app.timeScale = 2;
            app.scene.exposure = 3;
            app.scene.fog.type = 'exp2';

            expect(appElement.timeScale).toBe(2);
            expect(scene.exposure).toBe(3);
            expect(scene.fog).toBe('exp2');
        });
    });
});

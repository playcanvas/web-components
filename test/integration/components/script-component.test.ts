import type { AppBase } from 'playcanvas';
import { Asset, createScript, Script } from 'playcanvas';
import { describe, expect, it } from 'vitest';

import type { ScriptComponentElement } from '../../../src/components/script-component';
import type { ScriptInstanceElement } from '../../../src/components/script-instance';
import type { EntityElement } from '../../../src/entity';
import { bootApp } from '../../helpers/app';
import { useGuard } from '../../helpers/guard';
import { readyWithin } from '../../helpers/ready';

/**
 * The smallest valid glTF with one named node, per name, from a data: URI - no I/O.
 *
 * @param nodeName - The name of the glTF's single node.
 * @returns The data: URI.
 */
const containerSrc = (nodeName: string) => `data:application/json,${encodeURIComponent(JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: nodeName }]
}))}`;

const ASSETS = `
    <pc-asset id="m" type="container" src="${containerSrc('content-root')}"></pc-asset>
    <pc-asset id="m2" type="container" src="${containerSrc('content-root-b')}"></pc-asset>
`;

/**
 * A script with two declared-state channels - an attributes-JSON number and a per-property
 * string - plus an untyped target for reference conversions (a per-property string takes its
 * value verbatim, so `entity:` references arrive through the attributes JSON).
 */
class Probe extends Script {
    static scriptName = 'probe';

    speed = 1;

    label = '';

    target: unknown = null;
}

/**
 * Boots an app with the two containers, registers the probe script, and inserts a pc-model
 * hosting a pc-script/pc-script-instance pair at runtime - scripts must be registered before the script
 * element creates its instance.
 *
 * @returns The booted handle plus the model, scripts, script elements and the instance.
 */
const bootProbe = async () => {
    const handle = await bootApp(ASSETS);
    handle.app.scripts.add(Probe);

    const model = document.createElement('pc-model');
    model.setAttribute('asset', 'm');
    model.innerHTML = `
        <pc-script>
            <pc-script-instance name="probe" attributes='{"speed": 5}' label="hi"></pc-script-instance>
        </pc-script>
    `;
    handle.appElement.appendChild(model);

    const scriptsElement = model.querySelector<ScriptComponentElement>('pc-script')!;
    const scriptElement = model.querySelector<ScriptInstanceElement>('pc-script-instance')!;
    await readyWithin(scriptElement);

    const script = scriptElement.script as Probe;
    return { ...handle, model, scriptsElement, scriptElement, script };
};

/**
 * A `pc-script` inside a `pc-model` attaches to the model's stable host entity, so a model
 * asset change cycles the element's readiness against a component - and script instances - that
 * survived it. The cycle must re-assert each element's declared state on the surviving instance
 * rather than re-create it (the engine rejects a duplicate create by returning null, silently in
 * production builds, which used to skip attribute application entirely).
 */
describe('<pc-script>', () => {
    const { uncaught, warnings } = useGuard();

    it('creates the script with both declared-state channels applied', async () => {
        const { model, script } = await bootProbe();

        expect(script, 'the instance exists').toBeTruthy();
        expect(script.entity, 'on the model host').toBe(model.entity);
        expect(script.speed, 'the attributes JSON applied').toBe(5);
        expect(script.label, 'the per-property attribute applied').toBe('hi');
        expect(script.enabled).toBe(true);
        expect(uncaught.seen).toEqual([]);
    });

    it('keeps the same instance across a model asset change', async () => {
        const { model, scriptElement, script } = await bootProbe();

        model.setAttribute('asset', 'm2');
        await readyWithin(model);

        expect(scriptElement.script, 'the instance survived the swap').toBe(script);
        expect(script.enabled, 'still enabled').toBe(true);
        expect(warnings.seen, 'and nothing warned about a duplicate create').toEqual([]);
    });

    it('re-asserts the declared state on the surviving instance', async () => {
        const { model, script } = await bootProbe();

        // A runtime mutation of a declared property is deliberately snapped back on the cycle:
        // the recreation path (a pc-node rebind) already yields exactly the declared state, so
        // the two cycle outcomes must not diverge.
        script.speed = 99;
        script.label = 'mutated';
        script.enabled = false;

        model.setAttribute('asset', 'm2');
        await readyWithin(model);

        expect(script.speed, 'the attributes JSON re-applied').toBe(5);
        expect(script.label, 'the per-property attribute re-applied').toBe('hi');
        // The declared state, not the instance's, which the property reads back
        expect(script.enabled, 'the declared enabled state re-applied').toBe(true);
    });

    describe('the enabled property of pc-script-instance', () => {
        it('creates a script declared disabled as disabled', async () => {
            const { app, appElement } = await bootApp();
            app.scripts.add(Probe);

            const entity = document.createElement('pc-entity');
            entity.innerHTML = `
                <pc-script>
                    <pc-script-instance name="probe" enabled="false"></pc-script-instance>
                </pc-script>
            `;
            appElement.appendChild(entity);
            const scriptElement = entity.querySelector<ScriptInstanceElement>('pc-script-instance')!;
            await readyWithin(scriptElement);

            expect(scriptElement.script!.enabled).toBe(false);
            expect(scriptElement.enabled).toBe(false);
        });

        it('reads the state of the instance, which a script can change', async () => {
            const { scriptElement, script } = await bootProbe();

            script.enabled = false;
            expect(scriptElement.enabled).toBe(false);

            script.enabled = true;
            expect(scriptElement.enabled).toBe(true);
        });
    });

    it('re-fires ready on pc-script but not on pc-script-instance across the cycle', async () => {
        const { model, scriptsElement, scriptElement } = await bootProbe();

        let scriptsReady = 0;
        let scriptReady = 0;
        scriptsElement.addEventListener('ready', (event) => {
            if (event.target === scriptsElement) scriptsReady += 1;
            if (event.target === scriptElement) scriptReady += 1;
        });

        model.setAttribute('asset', 'm2');
        await readyWithin(model);

        // The pc-script element announces the cycle; the pc-script-instance's instance survived, so its
        // own readiness - "an instance exists for this element" - never lapsed.
        expect(scriptsReady, 'pc-script re-announced').toBe(1);
        expect(scriptReady, 'pc-script-instance did not').toBe(0);
        expect(uncaught.seen).toEqual([]);
    });

    describe('[enabled]', () => {
        /** Counts its lifecycle calls, so a script running under a disabled component would show. */
        class Counter extends Script {
            static scriptName = 'counter';

            initialized = 0;

            updates = 0;

            initialize() {
                this.initialized++;
            }

            update() {
                this.updates++;
            }
        }

        it('runs none of its scripts until the element is enabled', async () => {
            const { app, appElement, step } = await bootApp();
            app.scripts.add(Counter);

            // Inserted at runtime, because the script must be registered before the script
            // element creates its instance
            const host = document.createElement('pc-entity');
            host.innerHTML =
                '<pc-script enabled="false"><pc-script-instance name="counter"></pc-script-instance></pc-script>';
            appElement.appendChild(host);

            const scriptsElement = host.querySelector<ScriptComponentElement>('pc-script')!;
            const scriptElement = host.querySelector<ScriptInstanceElement>('pc-script-instance')!;
            await readyWithin(scriptElement);
            const script = scriptElement.script as Counter;

            step();
            expect(script.initialized, 'not initialized while disabled').toBe(0);
            expect(script.updates, 'nor updated').toBe(0);

            scriptsElement.removeAttribute('enabled');
            step();
            expect(script.initialized, 'initialized once enabled').toBe(1);
            expect(script.updates, 'and updated').toBe(1);
        });
    });

    describe('entity: references', () => {
        /**
         * Boots an app with the probe registered and its target carrying an `entity:` reference
         * through the attributes JSON, plus any extra markup the reference may target. Inserted
         * at runtime like bootProbe, because the probe must be registered before the script
         * element creates its instance.
         *
         * @param reference - The `entity:`-prefixed target value.
         * @param extra - Markup for the reference to target.
         * @returns The booted handle plus the script instance.
         */
        const bootReference = async (reference: string, extra = '') => {
            const handle = await bootApp(extra);
            handle.app.scripts.add(Probe);

            const host = document.createElement('pc-entity');
            host.innerHTML = `<pc-script><pc-script-instance name="probe" attributes='{"target": "${reference}"}'></pc-script-instance></pc-script>`;
            handle.appElement.appendChild(host);

            const scriptElement = host.querySelector<ScriptInstanceElement>('pc-script-instance')!;
            await readyWithin(scriptElement);
            return { ...handle, script: scriptElement.script as Probe };
        };

        it('resolves an entity: reference to the live entity', async () => {
            const { app, script } = await bootReference(
                'entity:#target-id',
                '<pc-entity id="target-id" name="target"></pc-entity>'
            );

            expect(script.target).toBe(app.root.findByName('target'));
        });

        it('suggests the #id form when a bare entity: reference only matches an element id', async () => {
            const { script } = await bootReference(
                'entity:plain-id',
                '<pc-entity id="plain-id" name="Plain"></pc-entity>'
            );

            warnings.expect(
                "Unable to resolve 'entity:plain-id' in script attributes - nothing in the document " +
                    "matches it. A bare reference is a name - write 'entity:#plain-id' to reference " +
                    'the element with that id.'
            );
            expect(script.target).toBe('entity:plain-id');
        });

        it('resolves an entity: reference against the enclosing scope first', async () => {
            // A same-named decoy earlier in the document: the reference must resolve to the
            // host's own child, the rule that lets a cloned template's script attributes point at
            // sibling entities. Bespoke setup, because the host subtree carries the target.
            const handle = await bootApp('<pc-entity name="target"></pc-entity>');
            handle.app.scripts.add(Probe);
            const decoy = handle.get<EntityElement>('pc-entity[name="target"]');

            const host = document.createElement('pc-entity');
            host.innerHTML = `
                <pc-entity name="target"></pc-entity>
                <pc-script>
                    <pc-script-instance name="probe" attributes='{"target": "entity:target"}'></pc-script-instance>
                </pc-script>
            `;
            handle.appElement.appendChild(host);

            const scriptElement = host.querySelector<ScriptInstanceElement>('pc-script-instance')!;
            await readyWithin(scriptElement);
            const script = scriptElement.script as Probe;

            expect(script.target).toBe(host.querySelector<EntityElement>('pc-entity')!.entity);
            expect(script.target).not.toBe(decoy.entity);
        });

        it('warns and keeps the raw value when nothing matches the reference', async () => {
            const { script } = await bootReference('entity:#nope');

            warnings.expect("Unable to resolve 'entity:#nope' in script attributes - nothing in the document matches it");
            expect(script.target).toBe('entity:#nope');
        });

        it('warns with the wrong-target cause when the match cannot back an entity', async () => {
            const { script } = await bootReference('entity:#plain', '<div id="plain"></div>');

            warnings.expect(
                "Unable to resolve 'entity:#plain' in script attributes - <div> matches it but cannot back an entity."
            );
            expect(script.target).toBe('entity:#plain');
        });
    });

    /**
     * A pc-script-instance whose class is registered after the pc-script has tried to create it.
     * The engine would park such a request and create the instance itself when the class arrives -
     * disabled and without the declared state - so the element waits for the class instead.
     */
    describe('a script class registered after its element', () => {
        /** Counts its lifecycle calls, so a second initialization would show. */
        class Late extends Script {
            static scriptName = 'late';

            speed = 1;

            initialized = 0;

            postInitialized = 0;

            initialize() {
                this.initialized++;
            }

            postInitialize() {
                this.postInitialized++;
            }
        }

        const WAITING = "pc-script-instance 'late' is waiting for a script named 'late' to be registered";

        /**
         * Boots an empty app and inserts a pc-script whose instance names a script class that is
         * not registered.
         *
         * @param name - The script name the instance declares.
         * @param setup - Runs on the booted app before the insertion.
         * @returns The booted handle plus the host entity element and the script elements.
         */
        const bootWaiting = async (name = 'late', setup?: (app: AppBase) => void) => {
            const handle = await bootApp();
            setup?.(handle.app);

            const host = document.createElement('pc-entity') as EntityElement;
            host.innerHTML = `<pc-script><pc-script-instance name="${name}" speed="2"></pc-script-instance></pc-script>`;
            handle.appElement.appendChild(host);

            const scriptsElement = host.querySelector<ScriptComponentElement>('pc-script')!;
            const scriptElement = host.querySelector<ScriptInstanceElement>('pc-script-instance')!;
            await readyWithin(scriptsElement);
            return { ...handle, host, scriptsElement, scriptElement };
        };

        /** Lets queued timers run: the registry's deferred creation, and the wait's warning. */
        const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

        it('creates the instance when the class arrives, with the declared state applied', async () => {
            const { app, scriptElement } = await bootWaiting();
            expect(scriptElement.script).toBeNull();

            app.scripts.add(Late);
            await readyWithin(scriptElement);

            const script = scriptElement.script as Late;
            expect(script.enabled).toBe(true);
            expect(script.speed).toBe(2);
            expect(script.initialized).toBe(1);
        });

        it('initializes it once, leaving the registry nothing to create', async () => {
            const { app, host, scriptElement } = await bootWaiting();

            app.scripts.add(Late);
            await readyWithin(scriptElement);
            // The registry creates parked requests on a timer after a class is added
            await tick();

            const script = scriptElement.script as Late;
            expect(script.initialized).toBe(1);
            expect(script.postInitialized).toBe(1);
            expect(host.entity!.script!.scripts).toEqual([script]);
        });

        it('waits out the registering task, so a legacy script declares itself first', async () => {
            const { app, scriptElement } = await bootWaiting('legacy');

            // createScript() registers the type before returning it: its attribute and method
            // are declared after the registry has announced it
            const Legacy = createScript('legacy', app)!;
            Legacy.attributes.add('speed', { type: 'number', default: 1 });
            let initialized = 0;
            Object.assign(Legacy.prototype, {
                initialize() {
                    initialized++;
                }
            });

            await readyWithin(scriptElement);
            expect((scriptElement.script as unknown as { speed: unknown }).speed).toBe(2);
            expect(initialized).toBe(1);
        });

        it('warns once for an element moved while it waits', async () => {
            const { scriptsElement, scriptElement } = await bootWaiting('missing');

            // Out and back in before the first wait's warning is due: that wait is over
            scriptElement.remove();
            scriptsElement.appendChild(scriptElement);
            await tick();

            warnings.expect("pc-script-instance 'missing' is waiting for a script named 'missing' to be registered");
        });

        it('warns while it waits, and still creates the instance when the class arrives', async () => {
            const { app, scriptElement } = await bootWaiting();

            await tick();
            warnings.expect(WAITING);

            app.scripts.add(Late);
            await readyWithin(scriptElement);
            expect((scriptElement.script as Late).speed).toBe(2);
        });

        it('holds the warning while a script asset is still loading', async () => {
            const pending = new Asset('pending', 'script', { url: 'pending.mjs' });
            await bootWaiting('late', (app) => {
                app.assets.add(pending);
                pending.loading = true;
            });

            await tick();
            expect(warnings.seen).toEqual([]);

            pending.loading = false;
            pending.fire('error', 'unreachable', pending);
            await tick();
            warnings.expect(WAITING);
        });

        it('stops waiting when the element is removed, even before the removal is processed', async () => {
            const { app, host, scriptElement } = await bootWaiting();

            scriptElement.remove();
            app.scripts.add(Late);
            await tick();

            expect(scriptElement.script).toBeNull();
            expect(host.entity!.script!.has('late')).toBe(false);
        });

        it('waits for the new name after a rename', async () => {
            const { app, host, scriptElement } = await bootWaiting('early');

            scriptElement.setAttribute('name', 'late');
            app.scripts.add(Late);
            await readyWithin(scriptElement);
            await tick();

            expect(scriptElement.script).toBeInstanceOf(Late);
            expect(host.entity!.script!.has('early')).toBe(false);
        });
    });
});

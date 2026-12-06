import type { EventHandle, ScriptComponent, ScriptComponentSystem, Script } from 'playcanvas';
import { Color, Quat, Vec2, Vec3, Vec4 } from 'playcanvas';

import { useAsset } from '../asset-binding';
import { findEntityElement, getEntity, idHint, unresolvedCause } from '../entity-reference';
import {
    parseBool,
    parseColor,
    parseComponents,
    parseNumber,
    parseQuat,
    parseVec2,
    parseVec3,
    parseVec4
} from '../parse';

import { ComponentElement } from './component';
import { ScriptInstanceElement } from './script-instance';

/**
 * Attributes on `pc-script-instance` that never map to script attributes: the element's own API (derived
 * from its observed attributes) plus reserved and global HTML attribute names.
 */
const RESERVED_ATTRIBUTES = new Set([
    ...ScriptInstanceElement.observedAttributes,
    'accesskey',
    'autocapitalize',
    'autofocus',
    'class',
    'contenteditable',
    'dir',
    'draggable',
    'exportparts',
    'hidden',
    'id',
    'inert',
    'is',
    'itemid',
    'itemprop',
    'itemref',
    'itemscope',
    'itemtype',
    'lang',
    'nonce',
    'part',
    'popover',
    'role',
    'slot',
    'spellcheck',
    'style',
    'tabindex',
    'title',
    'translate'
]);

/**
 * Checks whether a `pc-script-instance` attribute name is reserved (and so never maps to a script
 * attribute). Reserved names are the element's own API, global HTML attribute names, `data-*`
 * and `aria-*` attributes, names starting with `_` (framework-stamped attributes), and real
 * inline event handler names (`onclick` etc. — detected via the platform, so script attributes
 * that merely start with 'on', like `once`, still map).
 * @param name - The attribute name.
 * @returns Whether the attribute name is reserved.
 */
const isReservedAttribute = (name: string): boolean => {
    return (
        RESERVED_ATTRIBUTES.has(name) ||
        name.startsWith('data-') ||
        name.startsWith('aria-') ||
        name.startsWith('_') ||
        (name.startsWith('on') && name in HTMLElement.prototype)
    );
};

/**
 * Script API members that per-property attributes must never overwrite: the engine bindings and
 * the (optional, so possibly undefined) lifecycle methods.
 */
const SCRIPT_API_MEMBERS = new Set([
    'app',
    'entity',
    'destroy',
    'initialize',
    'postInitialize',
    'postUpdate',
    'swap',
    'update'
]);

/**
 * Converts a kebab-case attribute name to the camelCase script attribute name.
 * @param name - The attribute name.
 * @returns The camelCase name.
 */
const kebabToCamel = (name: string): string => {
    return name.replace(/-([a-z])/g, (_, char) => char.toUpperCase());
};

/**
 * Converts a camelCase script attribute name to its kebab-case attribute spelling.
 * @param name - The camelCase name.
 * @returns The kebab-case name.
 */
const camelToKebab = (name: string): string => {
    return name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
};

/**
 * A conversion applied to a script attribute value carrying an explicit type prefix. Receives the
 * text after the prefix, the raw value, and the element the value is declared under — which
 * scopes entity references — and returns the raw value (having warned) when it cannot resolve or
 * parse it — callers rely on that identity to tell failure from success.
 */
type Conversion = (rest: string, raw: string, from: Element) => any;

/**
 * Resolves an `asset:` prefix to the Asset created by the `pc-asset` element with that id.
 * @param rest - The asset id.
 * @param raw - The raw value, returned unchanged when the id does not resolve.
 * @param from - The element the value is declared under, whose application is searched first.
 * @returns The asset, or `raw`.
 */
const assetConversion: Conversion = (rest, raw, from) => {
    const asset = useAsset(rest, from);
    if (asset) {
        return asset;
    }
    console.warn(`Unable to resolve '${raw}' in script attributes - no pc-asset found with id '${rest}'.`);
    return raw;
};

/**
 * Resolves an `entity:` prefix to the Entity backing a `pc-entity`, `pc-model` or `pc-node`
 * element. The reference is a name — resolved against the nearest enclosing entity first, then
 * outward, then the document — or a document-wide `#` selector. The failure warning names which
 * of the three causes ({@link unresolvedCause}) it hit.
 * @param rest - The entity reference.
 * @param raw - The raw value, returned unchanged when the reference does not resolve.
 * @param from - The element the value is declared under, which scopes the reference.
 * @returns The entity, or `raw`.
 */
const entityConversion: Conversion = (rest, raw, from) => {
    const entity = getEntity(rest, from);
    if (entity) {
        return entity;
    }
    const element = findEntityElement(rest, from);
    const hint = element ? '' : idHint(rest, 'entity:');
    console.warn(
        `Unable to resolve '${raw}' in script attributes - ${unresolvedCause(element)}.${hint ? ` ${hint}` : ''}`
    );
    return raw;
};

/**
 * Builds the conversion for a `vec2:`/`vec3:`/`vec4:` prefix.
 * @param length - The number of components the prefix carries.
 * @param Ctor - The vector type to construct.
 * @returns The conversion.
 */
const vectorConversion = (length: 2 | 3 | 4, Ctor: new (components: number[]) => Vec2 | Vec3 | Vec4): Conversion => {
    return (rest, raw) => {
        const components = parseComponents(rest, length);
        if (components) {
            return new Ctor(components);
        }
        console.warn(
            `Invalid script attribute value '${raw}'. Expected ${length} space-separated numbers after 'vec${length}:'.`
        );
        return raw;
    };
};

/**
 * Converts a `color:` prefix to a Color, accepting 3 or 4 components.
 * @param rest - The space-separated components.
 * @param raw - The raw value, returned unchanged when the components do not parse.
 * @returns The color, or `raw`.
 */
const colorConversion: Conversion = (rest, raw) => {
    const components = parseComponents(rest, 4) ?? parseComponents(rest, 3);
    if (components) {
        return new Color(components);
    }
    console.warn(`Invalid script attribute value '${raw}'. Expected 3 or 4 space-separated numbers after 'color:'.`);
    return raw;
};

/**
 * The conversion prefixes recognized in script attribute values, mapped to the conversion each
 * performs. These keys are the single source of truth for the prefix vocabulary: they drive both
 * the conversion in `convertAttributes` and the has-a-prefix test in `setScriptProperty`, so a
 * prefix added here is automatically known to both.
 */
const CONVERSIONS = new Map<string, Conversion>([
    ['asset', assetConversion],
    ['entity', entityConversion],
    ['vec2', vectorConversion(2, Vec2)],
    ['vec3', vectorConversion(3, Vec3)],
    ['vec4', vectorConversion(4, Vec4)],
    ['color', colorConversion]
]);

/**
 * Matches a value against the conversion prefixes. A prefix is the text before the first colon,
 * so a value whose remainder itself contains colons (`asset:a:b`) still resolves, and a value
 * with an unrecognized prefix (`https://...`) or no colon does not match.
 * @param value - The value to inspect.
 * @returns The matching converter and the text after the prefix, or `null` if the value carries
 * no recognized prefix.
 */
const matchConversion = (value: string) => {
    const index = value.indexOf(':');
    if (index <= 0) {
        return null;
    }
    const convert = CONVERSIONS.get(value.slice(0, index));
    return convert ? { convert, rest: value.slice(index + 1) } : null;
};

/**
 * Finds a script property whose name matches `key` case-insensitively (but not exactly). Used
 * to suggest the kebab-case spelling when a camelCase attribute has been lowercased by the HTML
 * parser (e.g. `focusPoint` arriving as 'focuspoint').
 * @param script - The script instance to search.
 * @param key - The lowercased key that failed to match.
 * @returns The matching property name, or `null`.
 */
const findCaseMatch = (script: any, key: string): string | null => {
    const names = new Set(Object.keys(script));
    for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(script))) {
        names.add(name);
    }
    for (const name of names) {
        if (name !== key && name.toLowerCase() === key.toLowerCase()) {
            return name;
        }
    }
    return null;
};

export type ScriptAttributesChangeEvent = {
    detail: { attributes: Record<string, any> };
} & CustomEvent;

export type ScriptEnableChangeEvent = {
    detail: { enabled: boolean };
} & CustomEvent;

export type ScriptNameChangeEvent = {
    detail: { oldName: string; newName: string };
} & CustomEvent;

/**
 * A `pc-script-instance` element's wait for its script class: the registry subscription, and the
 * timers that create the instance once the class has arrived and warn while it has not.
 */
type ScriptWait = {
    name: string;
    handle: EventHandle;
    createTimer?: ReturnType<typeof setTimeout>;
    warnTimer?: ReturnType<typeof setTimeout>;
};

/**
 * The ScriptComponentElement interface provides properties and methods for manipulating
 * {@link https://developer.playcanvas.com/user-manual/web-components/tags/pc-script/ | `<pc-script>`} elements.
 * The ScriptComponentElement interface also inherits the properties and methods of the
 * {@link HTMLElement} interface.
 *
 * Engine component: {@link ScriptComponent} (`script`).
 *
 * @elementSummary The `<pc-script>` element holds the `<pc-script-instance>` children that attach
 * scripts to its entity. Must be a child of a `<pc-entity>`, `<pc-model>` or `<pc-node>`.
 *
 * @category Components
 */
class ScriptComponentElement extends ComponentElement<ScriptComponent> {
    private observer: MutationObserver;

    /**
     * The child `pc-script-instance` elements waiting for their script class to be registered,
     * each with its wait.
     */
    private waiting = new Map<ScriptInstanceElement, ScriptWait>();

    /** @ignore */
    constructor() {
        super('script');

        // Create mutation observer to watch for child script elements
        this.observer = new MutationObserver(this.handleMutations.bind(this));

        // Listen for script attribute, enable and name changes
        this.addEventListener('scriptattributeschange', this.handleScriptAttributesChange.bind(this));
        this.addEventListener('scriptenablechange', this.handleScriptEnableChange.bind(this));
        this.addEventListener('scriptnamechange', this.handleScriptNameChange.bind(this));
    }

    protected initComponent() {
        // Watch the children from the moment the component exists, which is when there is first
        // something for a change to apply to - disconnectedCallback disconnects the observer, and
        // observing again is a no-op. A component built along with an inserted subtree exists,
        // and its scripts have initialized, before this element's connectedCallback has run.
        // Attribute changes on child pc-script-instance elements are watched here too: per-property
        // script attributes are not statically known, so they cannot use observedAttributes.
        this.observer.observe(this, { childList: true, subtree: true, attributes: true });

        this.querySelectorAll<ScriptInstanceElement>(':scope > pc-script-instance').forEach((scriptElement) => {
            // A host readiness cycle re-runs this against a component that can have survived it
            // (a pc-model reloading content on its stable host entity). The engine rejects a
            // duplicate create - returning null, silently in production builds - which would
            // skip attribute application entirely. A surviving instance is re-asserted instead,
            // so both cycle outcomes leave the component reflecting the element's declared state.
            const script = this.scriptFor(scriptElement);
            if (script) {
                this.applyDeclaredState(script, scriptElement);
                return;
            }
            this.createScript(scriptElement);
        });
    }

    /**
     * Recursively converts raw attribute data into proper PlayCanvas types. Supported conversions:
     * - "asset:id" → the Asset created by the `pc-asset` element with that id
     * - "entity:ref" → the Entity backing a `pc-entity`, `pc-model` or `pc-node` element. The
     *   reference is a name, resolved against this element's nearest enclosing entity first,
     *   then outward, then the document — or a document-wide `#` selector (`entity:#id`). A bare
     *   value is always a name, never an id.
     * - "vec2:1 2" → new Vec2(1, 2)
     * - "vec3:1 2 3" → new Vec3(1, 2, 3)
     * - "vec4:1 2 3 4" → new Vec4(1, 2, 3, 4)
     * - "color:1 0.5 0.5 1" → new Color(1, 0.5, 0.5, 1)
     *
     * A prefixed string that fails to resolve or parse logs a warning and is left as the raw
     * string.
     * @param item - The item to convert.
     * @returns The converted item.
     */
    private convertAttributes(item: any): any {
        if (typeof item === 'string') {
            const match = matchConversion(item);
            return match ? match.convert(match.rest, item, this) : item;
        }

        if (Array.isArray(item)) {
            return item.map((element: any) => this.convertAttributes(element));
        }

        if (item && typeof item === 'object') {
            const result: any = {};
            for (const key in item) {
                result[key] = this.convertAttributes(item[key]);
            }
            return result;
        }

        return item;
    }

    /**
     * Recursively merge properties from source into target. When the target value is a Vec2,
     * Vec3, Vec4 or Color and the source value is a plain numeric array, the array is converted
     * to the target's type — so script attributes with math-typed defaults can be written as
     * plain JSON arrays (e.g. `"focusPoint": [0, 1.75, 0]`).
     * @param target - The target object to merge into.
     * @param source - The source object to merge from.
     * @returns The merged object.
     */
    private mergeDeep(target: any, source: any): any {
        for (const key in source) {
            const value = source[key];
            const current = target[key];
            if (this.isMathType(current) && Array.isArray(value)) {
                const converted = this.arrayToMathType(current, value, key);
                if (converted) {
                    target[key] = converted;
                }
                continue;
            }
            // Only recurse into plain objects. Class instances (Vec3, Color, Asset, Entity...)
            // are leaf values assigned whole, so accessor-typed script attributes receive them
            // through their setters instead of having a getter's returned copy mutated.
            if (
                value &&
                typeof value === 'object' &&
                !Array.isArray(value) &&
                Object.getPrototypeOf(value) === Object.prototype
            ) {
                if (!current || typeof current !== 'object') {
                    target[key] = {};
                }
                this.mergeDeep(target[key], value);
            } else {
                target[key] = value;
            }
        }
        return target;
    }

    /**
     * Checks whether a value is one of the math types that plain numeric arrays convert to.
     * @param value - The value to check.
     * @returns Whether the value is a math type.
     */
    private isMathType(value: any): value is Vec2 | Vec3 | Vec4 | Color | Quat {
        return (
            value instanceof Vec2 ||
            value instanceof Vec3 ||
            value instanceof Vec4 ||
            value instanceof Color ||
            value instanceof Quat
        );
    }

    /**
     * Converts a plain numeric array to the math type of `current`. A 3-element array targeting
     * a Quat is interpreted as Euler angles in degrees, mirroring the `parseQuat` attribute
     * grammar. Returns `null` (and logs a warning) when the array's length or contents don't
     * match the type.
     * @param current - The current (typed) value of the property.
     * @param value - The incoming array.
     * @param key - The property name, used in the warning message.
     * @returns The converted value, or `null`.
     */
    private arrayToMathType(
        current: Vec2 | Vec3 | Vec4 | Color | Quat,
        value: any[],
        key: string
    ): Vec2 | Vec3 | Vec4 | Color | Quat | null {
        if (value.every((component) => typeof component === 'number' && Number.isFinite(component))) {
            if (current instanceof Vec2 && value.length === 2) return new Vec2(value);
            if (current instanceof Vec3 && value.length === 3) return new Vec3(value);
            if (current instanceof Vec4 && value.length === 4) return new Vec4(value);
            if (current instanceof Color && (value.length === 3 || value.length === 4)) return new Color(value);
            if (current instanceof Quat && value.length === 3)
                return new Quat().setFromEulerAngles(value[0], value[1], value[2]);
        }
        console.warn(
            `Cannot convert script attribute '${key}' array [${value}] to ${current.constructor.name}. Keeping the current value.`
        );
        return null;
    }

    /**
     * Update script attributes by merging converted values into the script. `enabled` is always
     * excluded (it is configured through the element's `enabled` attribute, not the JSON blob),
     * as are any keys in `exclude` — used to keep per-property attributes authoritative over
     * the blob without writing a property twice.
     * @param script - The script to update.
     * @param attributes - The attributes to merge into the script.
     * @param exclude - Keys to strip from the merge.
     */
    private applyAttributes(script: any, attributes: Record<string, any>, exclude?: Set<string>) {
        const converted = this.convertAttributes(attributes);
        if (converted && typeof converted === 'object') {
            delete converted.enabled;
            if (exclude) {
                for (const key of exclude) {
                    delete converted[key];
                }
            }
        }
        this.mergeDeep(script, converted);
    }

    /**
     * Returns the camelCase keys of the per-property attributes present on a `pc-script-instance`
     * element.
     * @param scriptElement - The `pc-script-instance` element.
     * @returns The camelCase keys.
     */
    private inlineKeys(scriptElement: ScriptInstanceElement): Set<string> {
        const keys = new Set<string>();
        for (const attr of Array.from(scriptElement.attributes)) {
            if (!isReservedAttribute(attr.name)) {
                keys.add(kebabToCamel(attr.name));
            }
        }
        return keys;
    }

    /**
     * Resolves the script instance owned by a `pc-script-instance` element. Returns `null` when the
     * element has no created script, or when its name resolves to a script created by a
     * different element (e.g. a duplicate-named sibling).
     * @param scriptElement - The `pc-script-instance` element.
     * @returns The owned script, or `null`.
     */
    private scriptFor(scriptElement: ScriptInstanceElement): Script | null {
        const name = scriptElement.getAttribute('name');
        if (!name || !this.component) return null;

        const script = this.component.get(name);
        return script && script === scriptElement._script ? script : null;
    }

    private handleScriptAttributesChange(event: ScriptAttributesChangeEvent) {
        const scriptElement = event.target as ScriptInstanceElement;
        const script = this.scriptFor(scriptElement);
        if (script) {
            // Per-property attributes stay authoritative: keys they pin are excluded here
            this.applyAttributes(script, event.detail.attributes, this.inlineKeys(scriptElement));
        }
    }

    private handleScriptEnableChange(event: ScriptEnableChangeEvent) {
        const scriptElement = event.target as ScriptInstanceElement;

        // Apply any queued per-property changes first, so that initialize() (fired by the
        // engine on first effective enable) sees every attribute value set this tick
        this.handleMutations(this.observer.takeRecords());

        const script = this.scriptFor(scriptElement);
        if (script) {
            script.enabled = event.detail.enabled;
        }
    }

    /**
     * Handles a runtime `name` change on a child `pc-script-instance`, swapping the engine script instance
     * to match. Without this the element would keep pointing at the old-name instance: the old
     * script would go on running while every subsequent update (attribute changes, enable
     * changes, destruction on removal) resolved the new name and silently no-opped.
     *
     * The new instance is built by the normal creation path, so both attribute channels are
     * re-applied to it and the declared enabled state is restored.
     * @param event - The name change event.
     */
    private handleScriptNameChange(event: ScriptNameChangeEvent) {
        const scriptElement = event.target as ScriptInstanceElement;

        // Only direct children are managed, matching initComponent's ':scope > pc-script-instance'
        // contract - the event bubbles, so a deeper pc-script-instance must not be created here
        if (scriptElement.parentElement !== this) return;

        // Before the component exists there is nothing to swap: initComponent creates from
        // whatever the name is by then
        if (!this.component) return;

        // Only tear down the old-name script if this element actually owns it - a duplicate-named
        // element whose own create() failed must not take down the live script on rename
        const { oldName } = event.detail;
        if (oldName && scriptElement._script && this.component.get(oldName) === scriptElement._script) {
            this.destroyScript(oldName);
        }
        scriptElement._script = null;

        // An element still waiting for the old name's class waits for the new one's instead
        this.stopWaiting(scriptElement);
        this.createScript(scriptElement);
    }

    /**
     * Creates the script instance for a `pc-script-instance` element. The instance is created disabled,
     * the element's converted attributes are merged over the instance's defaults (which is what
     * allows plain numeric arrays to be typed against those defaults), and only then is the
     * declared enabled state applied — so `initialize()` runs with every attribute in place.
     *
     * A script whose class is not registered yet is waited for, and created by this same path
     * once it is. It must not be handed to the engine meanwhile: for an unknown name the engine
     * parks the request and, when the class arrives, creates the instance itself - disabled, as
     * asked here, without the declared state, and unknown to the element, which then never
     * becomes ready.
     *
     * Before the application has started, the instance is created the way the engine's scene
     * loader creates one: with its declared enabled state, and flagged as preloading, which
     * leaves `initialize()` to `app.start()`. The engine then initializes every script the scene
     * declares, and post-initializes them once all have initialized, with every component in
     * place.
     *
     * In a subtree that is built before it joins a running scene, the entity is not enabled yet,
     * so applying the declared enabled state initializes nothing. The engine does that for every
     * script of the subtree, and then post-initializes them, when the root entity is added.
     * @param scriptElement - The `pc-script-instance` element to create the script instance for.
     * @returns The created script, or `null`.
     */
    private createScript(scriptElement: ScriptInstanceElement): Script | null {
        const name = scriptElement.getAttribute('name');
        if (!name || !this.component) return null;

        const { system } = this.component;
        if (!system.app.scripts.has(name)) {
            this.waitForScript(scriptElement, name);
            return null;
        }

        // The engine's own flag for an application that has not started: cleared by app.start(),
        // just before it initializes the scripts. The component types its system as the base
        // class, which does not declare the flag.
        const { preloading } = system as ScriptComponentSystem;

        const script = preloading
            ? this.component.create(name, { enabled: scriptElement._declaredEnabled, preloading: true })
            : this.component.create(name, { enabled: false });
        if (!script) return null;

        // A preloading create leaves the attributes to be initialized by hand. They are wanted
        // now: a per-property attribute is parsed against the type of the script's default
        if (preloading) {
            this.component.initializeAttributes(script);
        }

        scriptElement._script = script;

        this.applyDeclaredState(script, scriptElement);

        scriptElement._onScriptCreated();

        return script;
    }

    /**
     * Waits for a script class to be registered, then creates the element's instance. Creation
     * waits out the task that registered the class, as the engine's own deferred creation does:
     * `createScript()` registers its type before returning it, so the attributes and methods its
     * caller goes on to declare are not there yet when the registry announces the class.
     * @param scriptElement - The `pc-script-instance` element to create the instance for.
     * @param name - The script name it waits for.
     */
    private waitForScript(scriptElement: ScriptInstanceElement, name: string) {
        this.stopWaiting(scriptElement);

        const wait: ScriptWait = {
            name,
            handle: this.component!.system.app.scripts.once(`add:${name}`, () => {
                wait.createTimer = setTimeout(() => this.createWaited(scriptElement, wait));
            })
        };
        this.waiting.set(scriptElement, wait);

        // Checked after the current task, so a module registering the class right behind this
        // is not taken for a missing one
        wait.warnTimer = setTimeout(() => this.warnIfStillWaiting(scriptElement, wait));
    }

    /**
     * Creates a waiting element's instance now its class is registered, unless the wait has
     * ended meanwhile.
     * @param scriptElement - The waiting element.
     * @param wait - The wait the class arrived for.
     */
    private createWaited(scriptElement: ScriptInstanceElement, wait: ScriptWait) {
        if (this.waiting.get(scriptElement) !== wait) return;
        this.stopWaiting(scriptElement);

        // A removal reaches this element through the mutation observer, a microtask later -
        // one not processed yet ends the wait all the same
        if (scriptElement.parentElement === this && scriptElement.getAttribute('name') === wait.name) {
            this.createScript(scriptElement);
        }
    }

    /**
     * Warns that a `pc-script-instance` is still waiting for its class, once no script asset
     * that could register it is left loading. A wait that has ended, or whose class has arrived
     * and is only waiting to be created, says nothing.
     * @param scriptElement - The waiting element.
     * @param wait - Its wait.
     */
    private warnIfStillWaiting(scriptElement: ScriptInstanceElement, wait: ScriptWait) {
        if (this.waiting.get(scriptElement) !== wait || !this.component) return;

        const { app } = this.component.system;
        const { name } = wait;
        if (app.scripts.has(name)) return;

        const loading = app.assets.filter((asset) => asset.type === 'script' && asset.loading);
        if (loading.length > 0) {
            const settled = loading.map(
                (asset) =>
                    new Promise((resolve) => {
                        asset.once('load', resolve);
                        asset.once('error', resolve);
                    })
            );
            Promise.all(settled).then(() => {
                if (this.waiting.get(scriptElement) === wait) {
                    wait.warnTimer = setTimeout(() => this.warnIfStillWaiting(scriptElement, wait));
                }
            });
            return;
        }

        console.warn(
            `pc-script-instance '${name}' is waiting for a script named '${name}' to be registered - is its pc-asset missing?`
        );
    }

    /**
     * Ends a `pc-script-instance` element's wait for its script class, canceling everything it
     * had pending.
     * @param scriptElement - The element.
     */
    private stopWaiting(scriptElement: ScriptInstanceElement) {
        const wait = this.waiting.get(scriptElement);
        if (!wait) return;

        wait.handle.off();
        clearTimeout(wait.createTimer);
        clearTimeout(wait.warnTimer);
        this.waiting.delete(scriptElement);
    }

    /**
     * Applies a `pc-script-instance` element's declared state to a script instance: the `attributes` JSON
     * first with per-property-shadowed keys stripped, then the per-property attributes — each
     * property is written exactly once and individual attributes win — and finally the declared
     * enabled state, so `initialize()` runs with every attribute in place.
     * @param script - The script instance.
     * @param scriptElement - The `pc-script-instance` element holding the declared state.
     */
    private applyDeclaredState(script: Script, scriptElement: ScriptInstanceElement) {
        this.applyAttributes(script, scriptElement.scriptAttributes, this.inlineKeys(scriptElement));
        this.applyInlineAttributes(script, scriptElement);
        script.enabled = scriptElement._declaredEnabled;
    }

    /**
     * Applies the per-property attributes present on a `pc-script-instance` element — any attribute that
     * is not part of the element's own API or a reserved HTML attribute name. These are applied
     * after the `attributes` JSON, so an individual attribute always takes precedence over the
     * blob.
     * @param script - The script to apply the attributes to.
     * @param scriptElement - The `pc-script-instance` element holding the attributes.
     */
    private applyInlineAttributes(script: any, scriptElement: ScriptInstanceElement) {
        const scriptName = scriptElement.getAttribute('name') ?? '';
        for (const attr of Array.from(scriptElement.attributes)) {
            if (!isReservedAttribute(attr.name)) {
                this.setScriptProperty(script, scriptName, attr.name, attr.value);
            }
        }
    }

    /**
     * Applies a single per-property attribute change to the script of a `pc-script-instance` element.
     * When the attribute has been removed, the value from the `attributes` JSON (if any) takes
     * effect again.
     * @param scriptElement - The `pc-script-instance` element whose attribute changed.
     * @param attributeName - The name of the changed attribute.
     */
    private applyScriptProperty(scriptElement: ScriptInstanceElement, attributeName: string) {
        const script = this.scriptFor(scriptElement);
        if (!script) return;

        const value = scriptElement.getAttribute(attributeName);
        if (value === null) {
            const key = kebabToCamel(attributeName);
            const fallback = scriptElement.scriptAttributes[key];
            if (fallback !== undefined) {
                this.applyAttributes(script, { [key]: fallback });
            }
            return;
        }
        this.setScriptProperty(script, scriptElement.getAttribute('name') ?? '', attributeName, value);
    }

    /**
     * Applies one attribute string to a script property. A string-typed attribute takes the
     * value verbatim (so literals like 'color:red' are never hijacked by prefix conversion).
     * Otherwise, explicit prefixes (`asset:`, `entity:`, `vec2:`, `vec3:`, `vec4:`, `color:`)
     * carry their own type, and unprefixed values are parsed according to the type of the
     * attribute's current value. The Script API itself (methods, `entity`, `app`) is never
     * overwritten, invalid values keep the current value, and exceptions thrown by user
     * getters/setters are contained so one bad attribute cannot abort the rest of a batch.
     * @param script - The script to apply the value to.
     * @param scriptName - The script name, used in warning messages.
     * @param attributeName - The (kebab-case) element attribute name.
     * @param value - The attribute value.
     */
    private setScriptProperty(script: any, scriptName: string, attributeName: string, value: string) {
        const key = kebabToCamel(attributeName);
        try {
            const current = script[key];

            if (typeof current === 'function' || SCRIPT_API_MEMBERS.has(key)) {
                console.warn(
                    `Ignoring attribute '${attributeName}' on pc-script-instance '${scriptName}' - '${key}' is part of the Script API.`
                );
                return;
            }

            if (typeof current === 'string') {
                script[key] = value;
            } else if (matchConversion(value)) {
                const converted = this.convertAttributes(value);
                // A prefix that failed to resolve or parse comes back as the raw string
                // (convertAttributes already warned) - never clobber a typed value with it
                if (converted !== value || current === undefined || current === null) {
                    script[key] = converted;
                }
            } else if (typeof current === 'number') {
                script[key] = parseNumber(value, current, attributeName);
            } else if (typeof current === 'boolean') {
                script[key] = parseBool(value, current);
            } else if (current instanceof Vec2) {
                script[key] = parseVec2(value, current, attributeName);
            } else if (current instanceof Vec3) {
                script[key] = parseVec3(value, current, attributeName);
            } else if (current instanceof Vec4) {
                script[key] = parseVec4(value, current, attributeName);
            } else if (current instanceof Color) {
                script[key] = parseColor(value, current, attributeName);
            } else if (current instanceof Quat) {
                script[key] = parseQuat(value, current, attributeName);
            } else {
                const match = findCaseMatch(script, key);
                if (match) {
                    console.warn(
                        `Script '${scriptName}' has no attribute '${key}' - did you mean '${camelToKebab(match)}'? Attribute names are kebab-case.`
                    );
                    return;
                }
                console.warn(
                    `Script '${scriptName}' has no typed attribute '${key}' - assigning the raw string from '${attributeName}'.`
                );
                script[key] = value;
            }
        } catch (error) {
            console.warn(
                `Error applying attribute '${attributeName}' to script '${scriptName}': ${(error as Error).message}`
            );
        }
    }

    private destroyScript(name: string): void {
        if (!this.component) return;
        this.component.destroy(name);
    }

    private handleMutations(mutations: MutationRecord[]) {
        for (const mutation of mutations) {
            // Handle per-property attribute changes on child pc-script-instance elements
            if (mutation.type === 'attributes') {
                const target = mutation.target;
                if (
                    target instanceof ScriptInstanceElement &&
                    target.parentElement === this &&
                    mutation.attributeName &&
                    !isReservedAttribute(mutation.attributeName)
                ) {
                    this.applyScriptProperty(target, mutation.attributeName);
                }
                continue;
            }

            // Only direct children are managed - the observer watches the subtree for attribute
            // changes, but deeper childList records must not create or destroy scripts
            // (matching initComponent's ':scope > pc-script-instance' contract)
            if (mutation.target !== this) {
                continue;
            }

            // Handle removed nodes first, so that replacing a pc-script-instance with a same-named one
            // destroys the old script before the replacement is created. Only destroy a script
            // this element actually owns - a duplicate-named element whose own create() failed
            // must not take down the live script on removal.
            mutation.removedNodes.forEach((node) => {
                if (node instanceof ScriptInstanceElement) {
                    const scriptName = node.getAttribute('name');
                    if (
                        scriptName &&
                        node._script &&
                        this.component &&
                        this.component.get(scriptName) === node._script
                    ) {
                        this.destroyScript(scriptName);
                    }
                    node._script = null;
                    this.stopWaiting(node);
                }
            });

            // Handle added nodes
            mutation.addedNodes.forEach((node) => {
                if (node instanceof ScriptInstanceElement) {
                    this.createScript(node);
                }
            });
        }
    }

    disconnectedCallback() {
        this.observer.disconnect();
        // The component goes with the connection; a reconnection waits afresh from initComponent
        for (const scriptElement of Array.from(this.waiting.keys())) {
            this.stopWaiting(scriptElement);
        }
        super.disconnectedCallback?.();
    }

    /**
     * Gets the underlying PlayCanvas script component. `null` until the element is
     * ready — see {@link ComponentElement.component}.
     * @returns The script component, or `null`.
     */
    get component(): ScriptComponent | null {
        return super.component;
    }
}

globalThis.customElements?.define('pc-script', ScriptComponentElement);

export { ScriptComponentElement };

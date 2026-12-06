import type { Component } from 'playcanvas';

import type { AppElement } from '../app';
import { AsyncElement } from '../async-element';
import { applyAttribute, attributeNames, engineData } from '../attributes';
import type { EntityBaseElement } from '../entity-base';
import { parseBool } from '../parse';

/**
 * Represents a component in the PlayCanvas engine.
 *
 * @category Base Classes
 */
class ComponentElement<T extends Component = Component> extends AsyncElement {
    private _componentName: string;

    private _enabled = true;

    private _component: T | null = null;

    private _appElement: AppElement | null = null;

    /**
     * The element hosting this component, held so the host's readiness cycles can be observed
     * even after `closestEntity` would no longer resolve (during teardown).
     */
    private _hostElement: EntityBaseElement | null = null;

    /**
     * The listener re-applying this component when the host's readiness cycles. Held for
     * removal on disconnect.
     */
    private _hostReadyListener: EventListener | null = null;

    /**
     * Incremented on every connect and disconnect. connectedCallback captures the value on entry
     * and abandons itself wherever it resumes from an await if the value has moved on — so a
     * callback whose element was removed cannot act on a torn-down tree, and one whose element
     * was removed and re-inserted (which runs a callback of its own) cannot add the component a
     * second time.
     */
    private _connectionGeneration = 0;

    /**
     * Creates a new ComponentElement instance.
     *
     * @param componentName - The name of the component.
     * @ignore
     */
    constructor(componentName: string) {
        super();

        this._componentName = componentName;
    }

    /**
     * Returns the data the component is created with: the value of every attribute in the
     * subclass's schema. Overridden by subclasses that cache their properties themselves, to
     * supply those. The element's `enabled` state is not among them: the base class adds it when
     * it creates the component.
     *
     * @returns The initial component data.
     */
    protected getInitialComponentData(): object {
        return engineData(this);
    }

    /**
     * Creates the component on the host's current entity, removing it first from a previous
     * entity that is still alive (a retargeted `<pc-node>` moves its decorations with it). When
     * the entity already has a component of this type — a glTF node arriving with its authored
     * `render` component, say — warns and leaves `component` null. The element-level warning is
     * load-bearing: the engine's own duplicate-addComponent warning is Debug-stripped from
     * production builds, which would otherwise leave a silent null.
     */
    private _applyComponent() {
        const entity = this._hostElement?.entity ?? null;
        if (this._component && this._component.entity === entity) {
            return;
        }

        // A retarget leaves the previous component on a still-live entity - remove it so the
        // decoration follows the element, or vanishes with a dissolved binding. A destroyed
        // entity took its components with it.
        const previous = this._component;
        if (previous?.entity && previous.entity.c[this._componentName] === previous) {
            previous.entity.removeComponent(this._componentName);
        }
        this._component = null;

        if (!entity) {
            return;
        }

        if (entity.c[this._componentName]) {
            const label = this.id ? ` '${this.id}'` : '';
            console.warn(
                `${this.tagName.toLowerCase()}${label} - '${entity.name}' already has a '${this._componentName}' component - component not added`
            );
            return;
        }

        // The enabled state travels in the creation data: the `enabled` setter only reaches a
        // component that already exists, and creating the component enabled to disable it
        // afterwards would run its onEnable first. It goes last, so the element's state also
        // overrides an `enabled` key in a particle system's config.
        //
        // The name passed by the subclass selects the engine system that creates its T - a
        // pairing the type system cannot express, so it is asserted this once
        this._component = entity.addComponent(this._componentName, {
            ...this.getInitialComponentData(),
            enabled: this._enabled
        }) as T | null;
    }

    /**
     * Adds the component to the entity of the host it has found, and follows the host from then
     * on. Shared by the two ways a component is added: as part of a subtree that is built in one
     * go ({@link _build}), and by this element's own connectedCallback.
     *
     * @param entityElement - The host element, which is ready.
     */
    private _attachToHost(entityElement: EntityBaseElement) {
        const generation = this._connectionGeneration;

        this._hostElement = entityElement;
        this._applyComponent();

        // Re-apply when the host's readiness cycles without this element disconnecting: a
        // `<pc-node>` rebinding after its model reloads or retargets, or a re-created entity.
        // The 'ready' event bubbles, so events from descendants pass through this host - only
        // the host's own cycles count. Readiness is cycled here too, so decorations one level
        // down re-apply the same way.
        this._hostReadyListener = (event: Event) => {
            if (event.target !== this._hostElement) {
                return;
            }
            if (generation !== this._connectionGeneration) {
                return;
            }
            this._hostCycled();
        };
        entityElement.addEventListener('ready', this._hostReadyListener);
    }

    private async _addComponent() {
        const generation = this._connectionGeneration;

        const entityElement = this.closestEntity;
        if (!entityElement) {
            // A component can only exist on an entity, so an element placed outside one is inert.
            // It still becomes ready (with a null `component`), so warn rather than fail silently
            const label = this.id ? ` '${this.id}'` : '';
            console.warn(
                `${this.tagName.toLowerCase()}${label} must be a descendant of pc-entity, pc-model or pc-node - component not added`
            );
            return;
        }

        await entityElement.ready();

        // The element may have been removed, or removed and re-inserted, while the entity became
        // ready — the component belongs to the connection that owns the current generation.
        if (generation !== this._connectionGeneration) {
            return;
        }

        this._attachToHost(entityElement);
    }

    /**
     * Adds the component now, without waiting, when the host already fronts an entity it can be
     * added to. Called for every component element of a subtree as it is built, in tree order:
     * by `<pc-app>` once preload has finished and before it starts the application - which is
     * where the engine loads a scene - and by the root of a subtree inserted into a running
     * application, before its entity joins the scene. Either way every component exists when the
     * scripts initialize. The element is ready from here: its component exists, though its
     * entity may not be in a running scene yet.
     *
     * A host that is not ready is left to connectedCallback, which waits for it: an unbound
     * `<pc-node>`, or a `<pc-model>` whose content arrives later.
     *
     * @internal
     */
    _build() {
        if (!this.isConnected || this._hostElement) {
            return;
        }

        const entityElement = this.closestEntity;
        if (!entityElement?._isReady) {
            return;
        }

        this._appElement = this.closestApp;
        this._attachToHost(entityElement);
        this.initComponent();
        this._onReady();
    }

    /**
     * Re-evaluates this component against the host's current entity: applied to a new entity,
     * moved from a still-live old one, or removed when the host no longer fronts an entity at
     * all. Readiness follows - it cycles with a re-application and stays unresolved while the
     * host is unbound. Called by the host-ready listener, and directly by a `<pc-node>`
     * dissolving its binding: the one transition that fires no ready event to ride.
     *
     * @internal
     */
    _hostCycled() {
        this._resetReady();
        this._applyComponent();
        if (this._hostElement?.entity) {
            this.initComponent();
            this._onReady();
        }
    }

    /**
     * Configures the newly added component. Overridden by subclasses whose setup goes beyond
     * the initial data — child-element handling, asset resolution and the like.
     */
    protected initComponent() {
        // optional hook
    }

    async connectedCallback() {
        // The root of the subtree this element was inserted with has already built it, before
        // the element connected
        if (this._hostElement) {
            return;
        }

        const generation = ++this._connectionGeneration;

        this._appElement = this.closestApp ?? null;
        await this._appElement?.ready();

        // The element may have been removed, or removed and re-inserted, while the application
        // became ready. A re-insertion runs a connectedCallback of its own, so a stale resume
        // must not add the component alongside it.
        if (generation !== this._connectionGeneration) {
            return;
        }

        // The application adds the components declared under it before it starts, so by the time
        // it is ready this one is usually in place, configured and announced
        if (this._hostElement) {
            return;
        }

        await this._addComponent();

        if (generation !== this._connectionGeneration) {
            return;
        }

        this.initComponent();
        this._onReady();
    }

    disconnectedCallback() {
        // Invalidate any connectedCallback still suspended on an await
        this._connectionGeneration++;

        if (this._hostElement && this._hostReadyListener) {
            this._hostElement.removeEventListener('ready', this._hostReadyListener);
        }
        this._hostElement = null;
        this._hostReadyListener = null;

        // Remove the component when the element is disconnected. Skip this when the owning
        // application has already been destroyed — removing a <pc-app> disconnects it before
        // its children, taking the component systems with it. Skip it too when the entity no
        // longer holds the component: removing a <pc-entity> or <pc-model> destroys its entity,
        // and so its components, before its children are disconnected.
        const entity = this._component?.entity;
        if (this._appElement?.app && entity && entity.c[this._componentName] === this._component) {
            entity.removeComponent(this._componentName);
        }
        this._component = null;
        this._appElement = null;
        this._resetReady();
    }

    /**
     * The PlayCanvas component instance. `null` until the element is ready, and also for an
     * element that is not a descendant of an entity-fronting element (`<pc-entity>`,
     * `<pc-model>` or `<pc-node>`) — await {@link whenReady} or the element's `ready()` promise
     * before accessing it.
     * @returns The component instance, or `null`.
     */
    get component(): T | null {
        return this._component;
    }

    /**
     * Sets the enabled state of the component.
     * @param value - The enabled state of the component.
     */
    set enabled(value: boolean) {
        this._enabled = value;
        if (this.component) {
            this.component.enabled = value;
        }
    }

    /**
     * Gets the enabled state of the component: its current state once the component exists, and
     * the value last written before then.
     * @returns The enabled state of the component.
     */
    get enabled() {
        return this.component ? this.component.enabled : this._enabled;
    }

    static get observedAttributes() {
        // `this` is the element class being registered, so a subclass that declares its attributes
        // in a schema needs no override
        return ['enabled', ...attributeNames(this)];
    }

    attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null) {
        if (applyAttribute(this, name, newValue)) {
            return;
        }

        switch (name) {
            case 'enabled':
                this.enabled = parseBool(newValue, true);
                break;
        }
    }
}

export { ComponentElement };

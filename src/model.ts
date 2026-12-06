import type { ContainerResource, Entity } from 'playcanvas';
import { Vec3 } from 'playcanvas';

import { AssetBinding, findAsset } from './asset-binding';
import { applyAttribute, attributeNames } from './attributes';
import { EntityOwnerElement } from './entity-owner';
import { parseTags, parseVec3 } from './parse';

/**
 * One material assignment of a {@link HierarchyNode} with a render component: a mesh instance's
 * position within the component and the runtime name of its current material.
 *
 * @category Types
 */
type HierarchyMaterial = {
    /** The mesh instance's position in the render component's `meshInstances` array. */
    index: number;
    /**
     * The runtime name of the mesh instance's current material, reported as-is: the engine
     * names an unnamed glTF material `Untitled`, and assigns a shared material named
     * `defaultGlbMaterial` to a primitive authored without one — neither is a unique authored
     * identifier. `null` when a script has cleared the assignment.
     */
    name: string | null;
};

/**
 * One node of the tree returned by {@link ModelElement.hierarchy}. A plain-data snapshot —
 * `JSON.stringify` serializes it — whose `toString()` renders the node's subtree as a printable
 * tree.
 *
 * @category Types
 */
type HierarchyNode = {
    /**
     * The node's name as instantiated, which is the name `pc-node` binding resolves: the engine
     * parser synthesizes `node_<index>` names for unnamed nodes and renames identically named
     * siblings apart (`Wheel`, `Wheel1`, ...), so it can differ from the name authored in the
     * source asset.
     */
    name: string;
    /**
     * The node's `/`-separated path below the model root — the path a `pc-node` bound to this
     * node reports. The root's path is its own name.
     */
    path: string;
    /**
     * The node's position among identically named nodes in the model, counted in depth-first
     * order over the whole tree: the match a `pc-node`'s `index` attribute selects when `name`
     * alone is ambiguous.
     */
    index: number;
    /** The types of the components attached to the node (e.g. 'render'), sorted. */
    components: string[];
    /**
     * The material assignments of the node's render component, one entry per mesh instance in
     * component order. Empty for a node without a render component.
     */
    materials: HierarchyMaterial[];
    /** The node's children. */
    children: HierarchyNode[];
    /**
     * Renders the subtree rooted at this node as a printable tree, one line per node: the name,
     * `[index]` after a name that several nodes in the model share, the component types in
     * parentheses, and the material names of a render component in braces.
     */
    toString(): string;
};

/**
 * Formats one line of the printable hierarchy: the node's name, an `[index]` marker when the
 * name is shared by several nodes in the model, the attached component types, and the material
 * names of a render component.
 *
 * @param node - The node to format.
 * @param counts - The number of nodes bearing each name.
 * @returns The formatted line.
 */
const formatNode = (node: HierarchyNode, counts: ReadonlyMap<string, number>): string => {
    const index = (counts.get(node.name) ?? 0) > 1 ? ` [${node.index}]` : '';
    const components = node.components.length > 0 ? ` (${node.components.join(', ')})` : '';
    // Braces rather than brackets: `[N]` already means a match index on this line
    const materials =
        node.materials.length > 0 ? ` {${node.materials.map((slot) => slot.name ?? 'null').join(', ')}}` : '';
    return `${node.name}${index}${components}${materials}`;
};

/**
 * Formats the printable form of a hierarchy subtree.
 *
 * @param root - The subtree root.
 * @param counts - The number of nodes bearing each name.
 * @returns The tree, one line per node.
 */
const formatHierarchy = (root: HierarchyNode, counts: ReadonlyMap<string, number>): string => {
    const lines = [formatNode(root, counts)];
    const walk = (node: HierarchyNode, prefix: string) => {
        node.children.forEach((child, i) => {
            const last = i === node.children.length - 1;
            lines.push(`${prefix}${last ? '└─ ' : '├─ '}${formatNode(child, counts)}`);
            walk(child, `${prefix}${last ? '   ' : '│  '}`);
        });
    };
    walk(root, '');
    return lines.join('\n');
};

/**
 * The ModelElement interface provides properties and methods for manipulating
 * {@link https://developer.playcanvas.com/user-manual/web-components/tags/pc-model/ | `<pc-model>`} elements.
 * The ModelElement interface also inherits the properties and methods of the
 * {@link HTMLElement} interface.
 *
 * The element creates and fronts a stable host entity: `entity` is that host, created when the
 * application builds its hierarchy and kept across `asset` changes, so the element's transform
 * and tags are instance placement that composes with whatever transform the asset authored on
 * its root. The instantiated content is parented beneath the host and exposed as
 * {@link contentEntity}.
 *
 * The element becomes ready once its current asset selection has settled: the container asset
 * has loaded and its content root has been parented beneath the host, the load has failed
 * (`contentEntity` stays `null` — listen for `error`, or check `contentEntity`, to tell the
 * outcomes apart), or no asset is assigned at all. Changing `asset` re-arms readiness and
 * instantiates anew, so a `ready()` obtained after the change resolves against the new content.
 * A `pc-model` outside a `pc-app`, or referencing an unknown asset id, warns and never becomes
 * ready.
 *
 * The pointer events below are dispatched by the containing `<pc-app>` element when the pointer
 * intersects the model's geometry, exactly as for `<pc-entity>` — a hit on a content node that no
 * `pc-node` fronts resolves to this element.
 *
 * @elementSummary The `<pc-model>` element instantiates a 3D model from a container asset
 * (typically a GLB) beneath an entity of its own, so the element's transform and tags place the
 * instance in the scene. Its `<pc-node>` children override what the asset authored. Place it in the
 * `<pc-scene>`, or nest it under a `<pc-entity>`, another `<pc-model>` or a `<pc-node>`.
 *
 * @attribute {boolean} enabled - The enabled state of the model.
 * @attribute {string} name - The name of the model.
 * @attribute {string} position - The position of the model.
 * @attribute {string} rotation - The rotation of the model.
 * @attribute {string} scale - The scale of the model.
 * @attribute {string} tags - The tags of the model, separated by commas, as in `enemy, flying`.
 * Spaces around a tag are trimmed and spaces within one are kept, so `enemy flying` is one tag.
 * @attribute {string} onpointerover - Script to run when the pointer moves onto the model, or onto
 * an entity below it.
 * @attribute {string} onpointerenter - Script to run when the pointer moves onto the model or an
 * entity below it, having been over none of them.
 * @attribute {string} onpointermove - Script to run when the pointer moves over the model.
 * @attribute {string} onpointerdown - Script to run when a pointer button is pressed over the
 * model.
 * @attribute {string} onpointerup - Script to run when a pointer button is released over the model.
 * @attribute {string} onpointercancel - Script to run when the browser cancels a press that began
 * over the model, for example because a touch became a scroll.
 * @attribute {string} onpointerout - Script to run when the pointer moves off the model, or off an
 * entity below it.
 * @attribute {string} onpointerleave - Script to run when the pointer moves off the model and every
 * entity below it.
 * @attribute {string} onclick - Script to run when the model is clicked: a primary pointer button
 * pressed and then released over it.
 * @fires {PointerEvent} pointerover - Fired when the pointer moves onto the model. Bubbles;
 * `relatedTarget` is the element the pointer came from, which is `<pc-app>` when it came from the
 * background.
 * @fires {PointerEvent} pointerenter - Fired when the pointer moves onto the model or an entity
 * below it, having been over none of them. Does not bubble.
 * @fires {PointerEvent} pointermove - Fired when the pointer moves over the model.
 * @fires {PointerEvent} pointerdown - Fired when a pointer button is pressed over the model.
 * @fires {PointerEvent} pointerup - Fired when a pointer button is released over the model.
 * @fires {PointerEvent} pointercancel - Fired on the model a press began over when the browser
 * cancels that press, for example because a touch became a scroll. No click follows.
 * @fires {PointerEvent} pointerout - Fired when the pointer moves off the model. Bubbles;
 * `relatedTarget` is the element the pointer went to, which is `<pc-app>` when it went to the
 * background.
 * @fires {PointerEvent} pointerleave - Fired when the pointer moves off the model and every entity
 * below it. Does not bubble.
 * @fires {PointerEvent} click - Fired when a primary pointer button is pressed and then released
 * over the model. A press and release that picked different elements fires on their nearest common
 * ancestor instead, as in the DOM. `detail` carries the click count, so a double click arrives as a
 * click whose `detail` is 2.
 * @fires {Event} load - Fired each time a container asset finishes instantiating, including
 * re-instantiation after `asset` changes. Does not bubble — listen on this element, or use a
 * capture-phase listener on an ancestor.
 * @fires {ErrorEvent} error - Fired when the container asset fails to load, with the engine's
 * error in `message`. Does not bubble. The element still becomes ready — readiness means the load
 * settled, not that it succeeded.
 *
 * @category Entities
 */
class ModelElement extends EntityOwnerElement {
    private _asset = '';

    private _contentEntity: Entity | null = null;

    /**
     * Incremented on every new load, on disconnect, and when the host entity dies, and captured
     * by a load when it starts. A load that resumes from an await abandons itself if the value
     * has moved on, so a superseded load can neither instantiate a second content root nor
     * parent one under a host a newer cycle has already replaced. The asset subscription itself
     * is guarded by the binding below.
     */
    private _loadGeneration = 0;

    /**
     * The subscription to the current container asset while it is loading. Whatever supersedes
     * the load — a newer load, a disconnect, the host dying — cancels it, so the asset settling
     * later cannot deliver to a load that no longer owns the element.
     */
    private _binding = new AssetBinding(this);

    /**
     * The root entity of the instantiated model content, parented beneath the host entity.
     * `null` until the container asset has loaded and been instantiated, after a failed load,
     * and again once the element has been removed from the document.
     * @returns The content root entity, or `null`.
     */
    get contentEntity(): Entity | null {
        return this._contentEntity;
    }

    /**
     * Returns a snapshot of the instantiated node tree, or `null` while there is none (the
     * container asset has not loaded, or the element has left the document). One call grounds a
     * session — a browser console, a test, an agent — in the vocabulary `pc-node` binding
     * resolves against: the instantiated names ({@link HierarchyNode.name}), paths, match
     * indices, attached component types and the material assignments of render components
     * ({@link HierarchyNode.materials}). `String(...)` of the result, or of any node in it,
     * is the printable form.
     *
     * The snapshot is plain data, computed afresh each call: it does not follow later changes
     * to the hierarchy, and mutating it changes nothing. It covers the instantiated content
     * only — the host entity the element fronts is not part of the asset's node tree.
     *
     * @returns The root of the instantiated node tree, or `null`.
     */
    hierarchy(): HierarchyNode | null {
        const root = this._contentEntity;
        if (!root) {
            return null;
        }

        // Ordinals are assigned in the traversal resolution searches — pre-order depth-first
        // from the model root, the root itself included — so each node's index is exactly what
        // a pc-node's index attribute selects. Once the walk completes, the map holds the total
        // count per name, which is what the printable form reads to annotate only shared names.
        const ordinals = new Map<string, number>();

        const describe = (entity: Entity, pathBelowRoot: string): HierarchyNode => {
            const index = ordinals.get(entity.name) ?? 0;
            ordinals.set(entity.name, index + 1);

            const node: HierarchyNode = {
                name: entity.name,
                // The root has no path below itself; its own name stands in, as it does for
                // the path a pc-node bound to the root reports.
                path: pathBelowRoot || entity.name,
                index,
                // A plain GraphNode grafted into the hierarchy has no component storage
                components: Object.keys(entity.c ?? {}).sort(),
                materials: (entity.render?.meshInstances ?? []).map((meshInstance, slot) => ({
                    index: slot,
                    name: meshInstance.material?.name ?? null
                })),
                children: entity.children.map((child) =>
                    describe(child as Entity, pathBelowRoot ? `${pathBelowRoot}/${child.name}` : child.name)
                )
            };

            // Non-enumerable, keeping the snapshot plain data under JSON.stringify, spreads and
            // key enumeration. Deferred to call time, by which the ordinal map holds its totals.
            Object.defineProperty(node, 'toString', {
                enumerable: false,
                value: () => formatHierarchy(node, ordinals)
            });

            return node;
        };

        return describe(root, '');
    }

    connectedCallback() {
        this._connected = true;

        // A model outside an application is inert and never becomes ready, so awaiting it hangs.
        // Warn rather than fail silently, naming the parent it requires, as every other misplaced
        // element does.
        const closestApp = this.closestApp;
        if (!closestApp) {
            const label = this._asset ? ` '${this._asset}'` : '';
            console.warn(`pc-model${label} must be a descendant of pc-app - model not created`);
            return;
        }

        // If the application has built its hierarchy, build the host and what is declared under
        // it now; during a boot, the application's own sweep does it. Either way, _onBuilt starts
        // the content load once the host is built.
        if (closestApp._hierarchyReady) {
            this._buildSubtree(closestApp);
        }
    }

    disconnectedCallback() {
        this._connected = false;

        // Destroying the host destroys the instantiated content with it, and the destroy hook
        // resets the element. The generation guard comes first so a load suspended on an await
        // cannot resume against the torn-down element.
        this._loadGeneration++;
        this._binding.cancel();
        this._entity?.destroy();
    }

    /**
     * Starts (or restarts) the content load once the host has been built. Readiness is not
     * announced here — it tracks the content settling, not the host being built.
     */
    protected override _onBuilt() {
        this._loadContent();
    }

    /**
     * Extends the owner reset for the content: the engine's destroy cascade has already taken
     * the content root down with the host subtree, so only the reference and the in-flight load
     * are dropped here. The next build re-creates the host and re-instantiates the content.
     *
     * @param entity - The host entity that was destroyed.
     */
    protected override _onEntityDestroy(entity: Entity) {
        this._loadGeneration++;
        this._binding.cancel();
        this._contentEntity = null;
        super._onEntityDestroy(entity);
    }

    /**
     * Resolves readiness and dispatches the `load` event. Called once the instantiated content
     * has been parented beneath the host. The host is in the scene graph by then, unless it
     * belongs to an inserted subtree that is still being built - which joins the scene before
     * the insertion returns, so a ready model's content has its world transforms from then.
     */
    private _announceLoad() {
        this._onReady();
        this.dispatchEvent(new Event('load'));
    }

    private _instantiate(container: ContainerResource) {
        const content = container.instantiateRenderEntity();
        this._contentEntity = content;
        this._entity!.addChild(content);
        this._announceLoad();
    }

    private _destroyContent() {
        this._contentEntity?.destroy();
        this._contentEntity = null;
    }

    private async _loadContent() {
        // The old content goes down synchronously, so a reader that checks after an asset change
        // never sees the outgoing hierarchy. The host survives - components and child entities
        // attached to it carry over to the new content.
        this._destroyContent();

        // Supersede any load already in flight - only the newest load may instantiate
        const generation = ++this._loadGeneration;
        this._binding.cancel();

        // Re-arm readiness so a waiter obtained after an asset change resolves against the new
        // content. A no-op on first connection, where readiness is still pending.
        this._resetReady();

        const appElement = this.closestApp;
        if (!appElement) {
            // Outside pc-app; connectedCallback already warned. Reached through the asset setter.
            return;
        }

        await appElement.ready();

        // The element may have been removed, or another load started, while we waited. Among the
        // loads that supersede this one is the application's own, which settles a model whose
        // container was preloaded before it starts - see _loadPreloaded
        if (generation !== this._loadGeneration) {
            return;
        }

        this._settleContent();
    }

    /**
     * Settles the content now, without waiting for the application, when nothing is left to wait
     * for: the container asset has loaded, or no asset is assigned. Called for every model in a
     * subtree as it is built - by `<pc-app>` once preload has finished and before it starts the
     * application, and by the root of a subtree inserted into a running application before it
     * joins the scene - so the content of a model whose container has loaded, and with it every
     * `<pc-node>` that binds into it and what is declared on them, exists when the scripts
     * initialize. It supersedes the load that {@link _onBuilt} started, which is still waiting
     * for the application.
     *
     * A model whose container has not loaded by then is left to that load, which binds the asset
     * once the application has started: an asset marked `lazy`, one added to the document late,
     * or one that failed to load, whose failure that load reports.
     *
     * @internal
     */
    _loadPreloaded() {
        if (!this._entity || !this._built) {
            return;
        }

        if (this._asset !== '' && !findAsset(this._asset, this)?.loaded) {
            return;
        }

        this._loadGeneration++;
        this._settleContent();
    }

    /**
     * Settles the current asset selection against a host that is ready for content: readiness
     * with no content when no asset is assigned, and otherwise a binding that instantiates the
     * container when it has loaded - at once, if it already has - or reports its failure.
     */
    private _settleContent() {
        // The host may not be parented yet - a model under a pc-node that has not bound, reached
        // through the asset setter. Nothing settles here: _onBuilt re-runs this load once the
        // host builds.
        if (!this._entity || !this._built) {
            return;
        }

        if (this._asset === '') {
            // No asset assigned is a settled selection: the element is a usable host (components
            // attach, waiters resolve) with no content. Assigning an asset later re-arms.
            this._onReady();
            return;
        }

        // Every path that moves _loadGeneration also rebinds or cancels the binding, so a
        // delivery below is always current - no generation re-check needed in the callbacks.
        const asset = this._binding.bind(this._asset, {
            load: ({ resource }) => this._instantiate(resource as ContainerResource),
            error: (err) => {
                // A failed load settles readiness with a null contentEntity, mirroring pc-asset:
                // readiness means the load settled, not that it succeeded.
                this.dispatchEvent(
                    new ErrorEvent('error', {
                        message: err instanceof Error ? err.message : String(err)
                    })
                );
                this._onReady();
            }
        });
        if (!asset) {
            // A non-empty id that resolves to nothing is a dead end - say so rather than staying
            // silently pending.
            console.warn(`pc-model could not find asset '${this._asset}' - model not created`);
        }
    }

    /**
     * Sets the id of the `pc-asset` to use for the model.
     * @param value - The asset ID.
     */
    set asset(value: string) {
        this._asset = value;
        if (this.isConnected) {
            this._loadContent();
        }
    }

    /**
     * Gets the id of the `pc-asset` to use for the model.
     * @returns The asset ID.
     */
    get asset(): string {
        return this._asset;
    }

    static get observedAttributes() {
        return [...attributeNames(this), 'asset', 'position', 'rotation', 'scale', 'tags'];
    }

    attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null) {
        applyAttribute(this, name, newValue);

        switch (name) {
            case 'asset':
                this.asset = newValue ?? '';
                break;
            case 'position':
                this.position = parseVec3(newValue, Vec3.ZERO, name);
                break;
            case 'rotation':
                this.rotation = parseVec3(newValue, Vec3.ZERO, name);
                break;
            case 'scale':
                this.scale = parseVec3(newValue, Vec3.ONE, name);
                break;
            case 'tags':
                this.tags = parseTags(newValue);
                break;
        }
    }
}

globalThis.customElements?.define('pc-model', ModelElement);

export { ModelElement };
export type { HierarchyMaterial, HierarchyNode };

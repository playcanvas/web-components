import type { AnimComponent, Asset, ContainerResource, Entity } from 'playcanvas';
import {
    ANIM_CONTROL_STATES,
    AnimTrack,
    OFFSCREENUPDATE_FULL,
    OFFSCREENUPDATE_NONE,
    OFFSCREENUPDATE_STATE
} from 'playcanvas';

import { AssetElement } from '../asset';
import { attr, defineAttributes } from '../attributes';
import type { EntityBaseElement } from '../entity-base';
import { ModelElement } from '../model';
import { parseNumber } from '../parse';

import type { AnimClipElement } from './anim-clip';
import { ComponentElement } from './component';

/**
 * A container resource with the `animations` sub-assets the engine documents but does not type:
 * one `Asset` of type `animation` per glTF animation, each holding an `AnimTrack` resource.
 */
type ContainerWithAnimations = ContainerResource & { animations: Asset[] };

/**
 * How the `<pc-anim>` element's animation updates while it is not visible.
 *
 * @category Types
 */
export type OffscreenUpdate = 'full' | 'state' | 'none';

const offscreenUpdates = new Map<OffscreenUpdate, string>([
    ['full', OFFSCREENUPDATE_FULL],
    ['state', OFFSCREENUPDATE_STATE],
    ['none', OFFSCREENUPDATE_NONE]
]);

/**
 * A playback snapshot captured before a clip-set rebuild and restored afterwards, so a rebuild
 * whose active clip survives it is seamless. Both playing flags are captured: the component's
 * gates the system tick, the layer controller's gates the layer, and they legitimately diverge —
 * {@link AnimComponentElement.pause} clears only the component's.
 */
type PlaybackState = {
    state: string;
    time: number;
    playing: boolean;
    layerPlaying: boolean;
};

/**
 * The AnimComponentElement interface provides properties and methods for manipulating
 * {@link https://developer.playcanvas.com/user-manual/web-components/tags/pc-anim/ | `<pc-anim>`} elements.
 * The AnimComponentElement interface also inherits the properties and methods of the
 * {@link HTMLElement} interface.
 *
 * The element drives animation clips over the host entity's hierarchy. Clips come from
 * `<pc-anim-clip>` children — or, when the element is a direct child of a `<pc-model>` and
 * declares no clips, every animation of that model's container asset is assigned, named by track
 * name, in container order. A '.' in a track name becomes '_' in its clip name, since the engine
 * reserves '.' for blend tree paths (a Mixamo track `Armature|mixamo.com|Layer0` is the clip
 * `Armature|mixamo_com|Layer0`). The first clip plays automatically (opt out with `activate="false"`);
 * switch clips declaratively through the `clip` attribute, or imperatively through {@link play}
 * and {@link transition}. Tracks bind to scene nodes by name, so any hierarchy whose node names
 * match a clip's curves can be animated — a model's skeleton is simply the common case.
 *
 * The engine reports no clip completion: a non-looping clip holds its last pose silently. Poll
 * the underlying {@link AnimComponent} (via {@link component}) for playback state beyond what
 * this element exposes.
 *
 * Engine component: {@link AnimComponent} (`anim`).
 *
 * @elementSummary The `<pc-anim>` element plays animation clips over its entity's hierarchy, taken
 * from `<pc-anim-clip>` children or from the enclosing `<pc-model>`'s own animations. The first
 * clip plays automatically, and the `clip` attribute switches between them. Must be a child of a
 * `<pc-entity>`, `<pc-model>` or `<pc-node>`.
 *
 * @category Components
 */
class AnimComponentElement extends ComponentElement<AnimComponent> {
    /**
     * Whether playback starts automatically once a clip is assigned. Defaults to `true`. Applies
     * when clips are assigned — it does not stop a clip that is already playing.
     */
    declare activate: boolean;

    /**
     * How often the animation poses the hierarchy it animates, in frames: 1 every frame, 2 every
     * other frame, and so on, while clips, transitions and events still advance every frame.
     * Raising it lowers the cost of characters that are small or far away on screen, where the
     * lower rate is hard to see. A whole number from 1. Defaults to 1.
     */
    declare evaluationInterval: number;

    /**
     * How the animation updates while it is not visible: `full` updates it as usual, `state`
     * advances clips, transitions and events without posing the hierarchy, and `none` pauses it
     * until it is visible again. It is visible while one of the skinned or morphed meshes it
     * animates rendered in the previous frame, from any camera and including shadows, so a
     * hierarchy without one never is and needs `full`. One that comes into view shows its last
     * pose for a frame. Defaults to `full`.
     */
    declare offscreenUpdate: OffscreenUpdate;

    /**
     * The playback speed multiplier applied across all clips. 0 freezes playback, and a negative
     * value plays the clips backwards. Defaults to 1.
     */
    declare speed: number;

    /**
     * The clip elements whose states are currently assigned, by clip name. The single writer of
     * a state: a later clip child re-using an adopted name is rejected as a duplicate.
     */
    private _assignedClips = new Map<string, AnimClipElement>();

    /**
     * Whether the current clip set was auto-assigned from the enclosing model rather than
     * declared by clip children.
     */
    private _autoAssigned = false;

    /**
     * The name of the active clip.
     */
    private _clip = '';

    /**
     * The binding root this element last assigned through {@link _applyRootBone}, distinguishing
     * its own writes from a `rootBone` assigned through the engine API — which is left alone.
     */
    private _managedRootBone: Entity | null = null;

    /**
     * The element the model-readiness listener is attached to, held so disconnection can detach
     * it after `closestEntity` no longer resolves.
     */
    private _modelListenerTarget: EntityBaseElement | null = null;

    /**
     * Incremented whenever the clip source changes, and captured by an auto-assign pass on
     * entry — a pass resuming from an await abandons itself if the value has moved on, so a
     * superseded pass cannot assign clips alongside declared children or a newer pass.
     */
    private _sourceGeneration = 0;

    /**
     * The cross-fade duration of declarative clip switches, in seconds.
     */
    private _transitionTime = 0;

    /**
     * The unknown clip name already warned about, so a repeated selection of the same missing
     * name complains once.
     */
    private _warnedClip: string | null = null;

    /**
     * Rebinds when a model that is not this component's host announces readiness — a sibling or
     * deeper model whose content changed under the assigned clips. The engine resolves each
     * curve once, at the first tick after assignment, and never retries — and its mesh-instance
     * broadcast fires before an instantiated hierarchy is parented, so a model that loads after
     * the clips were assigned would otherwise stay silently unbound. The host model's own cycles
     * are excluded: those re-enter through {@link initComponent}, which refreshes the whole clip
     * set against the new container.
     */
    private _onModelReady = (event: Event) => {
        if (!(event.target instanceof ModelElement) || !this.component) {
            return;
        }
        // The host model's own readiness cycle already re-initialized this component through
        // ComponentElement's host-ready listener, which is attached first and so has run by now.
        // Acting here too would resolve every track twice and capture the playhead-restore
        // snapshot mid-rebuild.
        if (event.target === this._modelListenerTarget) {
            return;
        }
        // A model cycle can replace the skeleton source's host entity (a rebuild under a
        // retargeting pc-node), so the binding root is re-asserted before the rebind.
        this._applyRootBone();
        this.component.rebind();
    };

    /**
     * The model whose host entity scopes this component's curve binding: the parent `pc-model`,
     * or the sole `pc-model` among the parent's direct children (the arrangement where clips
     * live in a library asset beside the skeleton). `null` when there is no such model, or more
     * than one — an ambiguous skeleton is left to the engine's name-based resolution.
     */
    private _skeletonSource(): ModelElement | null {
        const parent = this.parentElement;
        if (parent instanceof ModelElement) {
            return parent;
        }
        const models = parent ? parent.querySelectorAll(':scope > pc-model') : null;
        return models?.length === 1 && models[0] instanceof ModelElement ? models[0] : null;
    }

    /**
     * Keeps the component's binding root pointing at the skeleton source's host entity. The host
     * wraps the instantiated content, so left at its default — the component's own entity — the
     * engine binder mis-resolves curves that target the asset's root node: its fallback treats
     * the graph as the asset root once the root is no longer a direct child.
     *
     * Authoritative in both directions for values this element assigned: a source appearing pins
     * its host, and a source dissolving (the model gone, or a second model making the skeleton
     * ambiguous) clears the pin rather than leaving it on a stale host. A root assigned through
     * the engine API is never overwritten — the user's choice outranks the managed default.
     * Writes are skipped while unchanged, because the engine setter itself triggers a rebind.
     */
    private _applyRootBone() {
        const component = this.component;
        if (!component) {
            return;
        }

        // A non-null root this element did not assign came through the engine API. A fresh
        // component starts at null, which is always reclaimable.
        if (component.rootBone !== null && component.rootBone !== this._managedRootBone) {
            return;
        }

        const host = this._skeletonSource()?.entity ?? null;
        if (component.rootBone !== host) {
            // The engine setter accepts null - restoring the component's own entity as the
            // binding graph - but its declared type does not
            component.rootBone = host as Entity;
        }
        this._managedRootBone = host;
    }

    /** @ignore */
    constructor() {
        super('anim');
    }

    protected initComponent() {
        if (!this.component) {
            return;
        }

        // A host readiness cycle can re-run this. An identical re-add is deduped by the DOM;
        // the explicit swap handles the listener target changing across connections.
        const host = this.closestEntity;
        if (host && host !== this._modelListenerTarget) {
            this._modelListenerTarget?.removeEventListener('ready', this._onModelReady);
            host.addEventListener('ready', this._onModelReady);
            this._modelListenerTarget = host;
        }

        this._applyRootBone();

        if (this.component.baseLayer) {
            // The component survived the host's readiness cycle (a pc-model reloading content on
            // its stable host entity). A loaded graph cannot be reassigned in place, so drop it
            // and reassign from the current source, restoring the active clip and playhead.
            this._refreshClips();
        } else {
            this._applyClips();
        }
    }

    disconnectedCallback() {
        this._modelListenerTarget?.removeEventListener('ready', this._onModelReady);
        this._modelListenerTarget = null;

        // Invalidate any auto-assign still awaiting its model, and drop the adoption
        // bookkeeping so a reconnection starts clean
        this._sourceGeneration++;
        this._assignedClips.clear();
        this._autoAssigned = false;
        this._managedRootBone = null;

        super.disconnectedCallback();
    }

    /**
     * The clip children in DOM order. Read afresh each pass — the DOM is the single source of
     * truth for the declared clip set.
     */
    private _clipElements(): AnimClipElement[] {
        return Array.from(this.querySelectorAll<AnimClipElement>(':scope > pc-anim-clip'));
    }

    /**
     * Assigns a clip's state. Until the clip's real track resolves, the engine's own placeholder
     * track stands in — it keeps the layer playable, so `activate` can start playback and the
     * declared `clip` selection can apply before any asset has loaded.
     */
    private _assignClip(clip: AnimClipElement) {
        this.component?.assignAnimation(clip.name, clip._track ?? AnimTrack.EMPTY, undefined, clip.speed, clip.loop);
    }

    /**
     * Validates a clip child and, when valid, assigns its state and starts its track resolution.
     *
     * @param clip - The clip element.
     * @returns Whether the clip was adopted.
     */
    private _adoptClip(clip: AnimClipElement): boolean {
        const name = clip.name;
        if (!name) {
            clip._markInvalid('pc-anim-clip must have a name - clip not assigned');
            return false;
        }
        if (name.indexOf('.') !== -1) {
            clip._markInvalid(
                `pc-anim-clip '${name}' - '.' in a clip name is reserved for blend tree paths - clip not assigned`
            );
            return false;
        }
        if (this._assignedClips.has(name)) {
            clip._markInvalid(`pc-anim-clip '${name}' - an earlier clip already uses this name - clip not assigned`);
            return false;
        }
        this._assignedClips.set(name, clip);
        this._assignClip(clip);
        clip._resolveTrack(this);
        return true;
    }

    /**
     * Assigns the current clip set: the declared clip children when there are any, otherwise the
     * enclosing model's clips. Runs against a fresh component after a host cycle, so the
     * adoption bookkeeping rebuilds from scratch.
     */
    private _applyClips(restore?: PlaybackState) {
        if (!this.component) {
            return;
        }

        this._sourceGeneration++;
        this._assignedClips.clear();
        this._autoAssigned = false;

        const clips = this._clipElements();
        if (clips.length === 0) {
            this._kickAutoAssign(restore);
            return;
        }

        for (const clip of clips) {
            this._adoptClip(clip);
        }
        this._applySelection(restore);
    }

    /**
     * Assigns every clip of the enclosing model's container, named by track name, in container
     * order. A '.' in a track name, reserved by the engine for blend tree paths, becomes '_' in
     * the clip name; a track whose clip name is already taken is skipped with a warning.
     */
    private async _kickAutoAssign(restore?: PlaybackState) {
        const generation = this._sourceGeneration;

        const model = this.parentElement;
        if (!(model instanceof ModelElement)) {
            // Not inside a model: an empty component, driven through the JS API
            return;
        }

        await model.ready();

        // The source may have changed while the model loaded - a declared clip child appearing
        // flips the element over to declared mode, and wins
        const component = this.component;
        if (generation !== this._sourceGeneration || !component || this._clipElements().length > 0) {
            return;
        }

        const container = AssetElement.get(model.asset, model)?.resource as ContainerWithAnimations | undefined;
        if (!container) {
            // The load failed; the model already reported it
            return;
        }

        const label = this.id ? ` '${this.id}'` : '';
        if (container.animations.length === 0) {
            console.warn(`pc-anim${label} - model '${model.asset}' has no animations`);
            return;
        }

        const seen = new Set<string>();
        for (const animationAsset of container.animations) {
            const track = animationAsset.resource;
            if (!(track instanceof AnimTrack)) {
                continue;
            }
            // The engine reads '.' in a state name as a blend tree path, so a dotted track name
            // (Mixamo exports 'Armature|mixamo.com|Layer0') is hosted with '_' in its place
            const name = track.name.replaceAll('.', '_');
            if (seen.has(name)) {
                console.warn(`pc-anim${label} - duplicate clip name '${name}' - track '${track.name}' skipped`);
                continue;
            }
            seen.add(name);
            component.assignAnimation(name, track);
        }

        this._autoAssigned = seen.size > 0;
        this._applySelection(restore);
    }

    /**
     * Applies the active-clip selection: the declared `clip` when it names an assigned state,
     * else a captured pre-rebuild state when it survived, else the engine's default (the first
     * assigned clip). A restore also reinstates the playhead and both playing flags exactly as
     * captured — the reassignment that preceded it set both to the `activate` outcome, which is
     * not necessarily the state the rebuild interrupted.
     */
    private _applySelection(restore?: PlaybackState) {
        const component = this.component;
        const layer = component ? component.baseLayer : null;
        if (!component || !layer) {
            return;
        }

        if (this._clip && !layer.states.includes(this._clip)) {
            this._warnUnknownClip(this._clip);
        }

        let target: string | null = null;
        if (this._clip && layer.states.includes(this._clip)) {
            target = this._clip;
        } else if (restore && layer.states.includes(restore.state)) {
            target = restore.state;
        }

        if (target && layer.activeState !== target) {
            layer.play(target);
        }

        if (restore) {
            if (target === restore.state) {
                layer.activeStateCurrentTime = restore.time;
            }
            layer.playing = restore.layerPlaying;
            component.playing = restore.playing;
        }
    }

    private _warnUnknownClip(name: string) {
        if (this._warnedClip === name) {
            return;
        }
        this._warnedClip = name;
        const label = this.id ? ` '${this.id}'` : '';
        console.warn(`pc-anim${label} has no clip named '${name}' - selection unchanged`);
    }

    /**
     * Rebuilds the clip set from the DOM, restoring the active clip and playhead when they
     * survive the rebuild. The engine cannot remove a state from a loaded graph (unassigning
     * only empties the state's tracks), so removals, renames and source changes drop the whole
     * graph and reassign.
     *
     * @internal
     */
    _refreshClips() {
        const component = this.component;
        if (!component) {
            return;
        }
        // A clip-set change is also a chance for the skeleton source to have changed shape (a
        // clip child appearing or leaving can accompany a model coming or going) - re-derive the
        // binding root before the reassignment binds against it.
        this._applyRootBone();
        const layer = component.baseLayer;
        const restore = layer
            ? {
                  state: layer.activeState,
                  time: layer.activeStateCurrentTime,
                  playing: component.playing,
                  layerPlaying: layer.playing
              }
            : undefined;
        component.removeStateGraph();
        this._applyClips(restore);
    }

    /**
     * Adopts a clip child announced by its connectedCallback. The initComponent sweep adopts
     * children already present, so this is a no-op for those; it serves clips appended later,
     * and flips an auto-assigned element over to its declared children — declared clips win.
     *
     * @param clip - The clip element.
     * @internal
     */
    _registerClip(clip: AnimClipElement) {
        if (!this.component) {
            return;
        }
        if (this._autoAssigned) {
            this._refreshClips();
            return;
        }
        if (this._assignedClips.get(clip.name) === clip) {
            return;
        }
        // A clip child appearing supersedes an auto-assign still awaiting its model
        this._sourceGeneration++;
        if (this._adoptClip(clip)) {
            this._applySelection();
        }
    }

    /**
     * Whether a clip element holds its state in the current clip set.
     *
     * @param clip - The clip element.
     * @returns Whether the clip is assigned.
     * @internal
     */
    _holdsClip(clip: AnimClipElement): boolean {
        return this._assignedClips.get(clip.name) === clip;
    }

    /**
     * Releases a disconnected clip child. Rebuilds the set — a state cannot be removed from a
     * live graph — and the removal of the last child inside a `<pc-model>` flips the element
     * back to auto-assigning the model's clips.
     *
     * @param clip - The clip element.
     * @internal
     */
    _unregisterClip(clip: AnimClipElement) {
        if (!this.component) {
            // The whole subtree is coming down (parents disconnect first) - nothing to rebuild
            return;
        }
        if (this._assignedClips.get(clip.name) !== clip) {
            // The clip never held a state (invalid or duplicate name)
            return;
        }
        this._refreshClips();
    }

    /**
     * Swaps a clip's resolved track in for the placeholder (or for its previous track after an
     * asset change). A swap of the active clip restarts it: the engine preserves the playhead
     * through a track replacement, which would land mid-way into unrelated animation.
     *
     * @param clip - The clip element.
     * @returns Whether the clip still owns its state — the resolution may have been superseded
     * by a rebuild that dropped it.
     * @internal
     */
    _onClipResolved(clip: AnimClipElement): boolean {
        const component = this.component;
        if (!component || this._assignedClips.get(clip.name) !== clip) {
            return false;
        }
        this._assignClip(clip);
        const layer = component.baseLayer;
        if (layer && layer.activeState === clip.name) {
            layer.play(clip.name);
        }
        return true;
    }

    /**
     * Applies a clip's changed speed or loop. The engine bakes both into the playback state it
     * creates on state entry, so a live change re-enters the state and restores the playhead.
     *
     * @param clip - The clip element.
     * @internal
     */
    _onClipParamsChanged(clip: AnimClipElement) {
        const component = this.component;
        if (!component || this._assignedClips.get(clip.name) !== clip) {
            return;
        }
        this._assignClip(clip);
        const layer = component.baseLayer;
        if (layer && layer.activeState === clip.name) {
            const time = layer.activeStateCurrentTime;
            layer.play(clip.name);
            layer.activeStateCurrentTime = time;
        }
    }

    /**
     * Resumes playback, optionally switching to a named clip first (a hard cut). A name that
     * matches no clip leaves the selection unchanged.
     *
     * @param name - The name of the clip to play. Resumes the current clip when omitted.
     */
    play(name?: string) {
        const component = this.component;
        const layer = component ? component.baseLayer : null;
        if (!component || !layer) {
            return;
        }
        // layer.play sets the layer controller's playing flag; the component's is the system
        // gate. Setting both is what makes this a resume regardless of how playback stopped.
        if (name !== undefined) {
            if (!layer.states.includes(name)) {
                return;
            }
            layer.play(name);
        } else {
            layer.play();
        }
        component.playing = true;
    }

    /**
     * Pauses playback, preserving the playhead — {@link play} resumes from where it stopped.
     */
    pause() {
        if (!this.component) {
            return;
        }
        // Only the component flag - the single gate the system tick reads - is cleared. The
        // layer controller's flag is left as-is so a pause is exactly reversible, whether
        // resumed through play() (which sets both) or through the component API directly.
        this.component.playing = false;
    }

    /**
     * Cross-fades to a named clip and ensures playback is running. A name that matches no clip
     * leaves the selection unchanged.
     *
     * @param name - The name of the clip to fade to.
     * @param time - The fade duration in seconds. Defaults to the `transition-time` attribute.
     */
    transition(name: string, time?: number) {
        const component = this.component;
        const layer = component ? component.baseLayer : null;
        if (!component || !layer || !layer.states.includes(name)) {
            return;
        }
        layer.transition(name, Math.max(0, time ?? this._transitionTime));
        layer.playing = true;
        component.playing = true;
    }

    /**
     * Gets the underlying PlayCanvas anim component. `null` until the element is
     * ready — see {@link ComponentElement.component}.
     * @returns The anim component, or `null`.
     */
    get component(): AnimComponent | null {
        return super.component;
    }

    /**
     * Gets the names of the assigned clips.
     * @returns The clip names, in assignment order.
     */
    get clips(): string[] {
        const layer = this.component ? this.component.baseLayer : null;
        return layer ? layer.states.filter((state) => !ANIM_CONTROL_STATES.includes(state)) : [];
    }

    /**
     * Sets the name of the active clip. Changing it switches playback, cross-fading over
     * `transition-time` seconds (a hard cut at 0). An empty value leaves the current clip
     * playing; a name that matches no clip warns and leaves the selection unchanged.
     * @param value - The name of the active clip.
     */
    set clip(value: string) {
        this._clip = value;
        const component = this.component;
        const layer = component ? component.baseLayer : null;
        if (!component || !layer || !value) {
            return;
        }
        if (!layer.states.includes(value)) {
            this._warnUnknownClip(value);
            return;
        }
        if (layer.activeState === value) {
            return;
        }
        if (this._transitionTime > 0) {
            this.transition(value);
        } else {
            this.play(value);
        }
    }

    /**
     * Gets the name of the active clip.
     * @returns The name of the active clip.
     */
    get clip() {
        return this._clip;
    }

    /**
     * Sets the cross-fade duration of clip switches made through the `clip` attribute, in
     * seconds. Defaults to 0 (a hard cut).
     * @param value - The cross-fade duration in seconds.
     */
    set transitionTime(value: number) {
        this._transitionTime = value;
    }

    /**
     * Gets the cross-fade duration of clip switches made through the `clip` attribute.
     * @returns The cross-fade duration in seconds.
     */
    get transitionTime() {
        return this._transitionTime;
    }

    static get observedAttributes() {
        return [...super.observedAttributes, 'clip', 'transition-time'];
    }

    attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null) {
        super.attributeChangedCallback(name, _oldValue, newValue);

        switch (name) {
            case 'clip':
                this.clip = newValue ?? '';
                break;
            case 'transition-time':
                this.transitionTime = parseNumber(newValue, 0, name);
                break;
        }
    }
}

defineAttributes(AnimComponentElement, 'component', {
    activate: attr.bool(true),
    evaluationInterval: attr.number(1),
    offscreenUpdate: attr.oneOf(offscreenUpdates, 'full'),
    speed: attr.number(1)
});

globalThis.customElements?.define('pc-anim', AnimComponentElement);

export { AnimComponentElement };
export type { ContainerWithAnimations };

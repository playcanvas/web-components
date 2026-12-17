import { basisInitialize, dracoInitialize, WasmModule } from 'playcanvas';

import { AsyncElement } from './async-element';

/**
 * Returns an error handler that puts a WebAssembly module's global back as it is now, for the
 * configuration of a load that is about to start. A glue script can publish its module there
 * before the binary has loaded - Ammo's does - and the engine takes any defined Ammo for a loaded
 * one, so after a failed load the app would otherwise throw creating its physics. The engine calls
 * only the handler of the configuration its load started with, so the global goes back as it was
 * before that load, whichever elements asked for the module while it was loading.
 *
 * @param name - The name of the module.
 * @returns The error handler.
 */
const restoreGlobalOnError = (name: string): ((error: string) => void) => {
    const globals = window as unknown as Record<string, unknown>;
    const previous = globals[name];
    return () => {
        globals[name] = previous;
    };
};

/**
 * The WasmElement interface provides properties and methods for manipulating
 * {@link https://developer.playcanvas.com/user-manual/web-components/tags/pc-wasm/ | `<pc-wasm>`}
 * elements. The WasmElement interface also inherits the properties and methods of the
 * {@link AsyncElement} interface.
 *
 * The attributes are read once, when the module starts loading - on the element's first
 * connection, or earlier if a containing `<pc-app>` boots first and collects it - so changing
 * them later has no effect. WebAssembly modules configure engine-global state that never unloads,
 * so readiness is not re-armed by removing the element, and a re-inserted element does not load
 * again.
 *
 * `Basis` and `DracoDecoderModule` are loaded by the engine's own workers, in the background. The
 * element is ready as soon as it has configured them, so a containing `<pc-app>` boots without
 * waiting for the download. A Draco decoder that fails to load fails the models that need it, and
 * their `<pc-asset>` fires `error` instead of this element.
 *
 * Any other module, such as `Ammo`, loads on the main thread, and the element becomes ready once
 * the module has loaded, or has failed to load. A module that fails to load fires `error` on every
 * `<pc-wasm>` waiting for it and logs the failure, and a containing `<pc-app>` boots without it. A
 * `<pc-wasm>` added after the failure loads the module again, from its own URLs.
 *
 * A `<pc-wasm>` without a `name` warns and never becomes ready; a containing `<pc-app>` still
 * boots.
 *
 * @elementSummary The `<pc-wasm>` element loads a WebAssembly module the engine needs before the
 * application starts — `Ammo` for physics, `Basis` or `DracoDecoderModule` for compressed assets.
 * Must be a direct child of `<pc-app>`.
 *
 * @attribute {string} name - The name of the WebAssembly module to configure, e.g. `Basis` or
 * `Ammo`.
 * @attribute {string} glue - The URL of the module's glue script.
 * @attribute {string} wasm - The URL of the module's WebAssembly binary.
 * @attribute {string} fallback - The URL of the module's asm.js fallback script, used when
 * WebAssembly is unavailable. Not used by `DracoDecoderModule`, whose workers need WebAssembly.
 *
 * @fires {ErrorEvent} error - Fired when a module that loads on the main thread fails to load,
 * with the engine's error in `message`. Does not bubble. The element still becomes ready —
 * readiness means the load settled, not that it succeeded.
 *
 * @category Resources
 */
class WasmElement extends AsyncElement {
    private _loadPromise: Promise<void> | null = null;

    connectedCallback() {
        this._getLoadPromise();
    }

    private async _loadModule(): Promise<void> {
        const name = this.getAttribute('name');
        if (!name) {
            console.warn("pc-wasm requires a 'name' attribute - no module was configured");
            return;
        }

        const config = {
            glueUrl: this.getAttribute('glue') ?? undefined,
            wasmUrl: this.getAttribute('wasm') ?? undefined,
            fallbackUrl: this.getAttribute('fallback') ?? undefined
        };

        // Basis and Draco run on the engine's workers, which load the module themselves: these
        // calls start that load and report nothing back, so the element is ready straight away
        if (name === 'Basis') {
            basisInitialize(config);
        } else if (name === 'DracoDecoderModule') {
            dracoInitialize({ jsUrl: config.glueUrl, wasmUrl: config.wasmUrl });
        } else {
            const error = await new Promise<string | null>((resolve) => {
                WasmModule.setConfig(name, { ...config, errorHandler: restoreGlobalOnError(name) });
                WasmModule.getInstance(name, () => resolve(null), resolve);
            });

            // Logged here because the engine no longer logs a failure once it has an error handler
            if (error !== null) {
                console.error(`pc-wasm failed to load module '${name}' - ${error}`);
                this.dispatchEvent(new ErrorEvent('error', { message: error }));
            }
        }

        // A failed module settles readiness too, mirroring pc-asset: readiness means the load
        // settled, not that it succeeded
        this._onReady();
    }

    /**
     * Returns the promise that settles when the element is ready, starting the load if it has not
     * already started - a containing `<pc-app>` boots in document order, so it may collect this
     * element before the element's own connectedCallback has run. The promise settles once the
     * module has loaded or failed to load, or straight away for a module that loads on the
     * engine's workers. A missing `name` resolves the promise without configuring anything, so
     * neither a misconfigured module nor a failed one ever blocks the app.
     *
     * @returns The load promise.
     * @internal
     */
    _getLoadPromise(): Promise<void> {
        if (!this._loadPromise) {
            this._loadPromise = this._loadModule();
        }
        return this._loadPromise;
    }
}

globalThis.customElements?.define('pc-wasm', WasmElement);

export { WasmElement };

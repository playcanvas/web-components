import { examples, renamed } from './example-list.mjs';

/**
 * The example a URL's hash names, following renames (see `renamed` in example-list.mjs).
 * @param {string} hash - The hash, without its '#'.
 * @returns {{ name: string, path: string, category: string } | undefined} The example, or
 * undefined if the hash names none.
 */
export function exampleAt(hash) {
    const path = renamed.get(hash) ?? hash;
    return examples.find((ex) => ex.path === path);
}

/**
 * Owns the URL and history: hash updates on navigation, and back/forward (popstate) validation.
 * All UI syncing is delegated to the callback, which is the single active-state codepath.
 * @param {(path: string) => void} onNavigate - Called with a valid example path to activate.
 * @returns {{ updateURL: (path: string, replace?: boolean) => void }} The URL updater.
 */
export function setupNavigation(onNavigate) {
    function updateURL(path, replace = false) {
        if (replace) {
            history.replaceState(null, '', `#${path}`);
        } else {
            history.pushState(null, '', `#${path}`);
        }
    }

    window.addEventListener('popstate', () => {
        const hash = window.location.hash.slice(1);
        const example = exampleAt(hash);
        if (example) {
            // (a link from before a rename takes the example's new filename)
            if (example.path !== hash) {
                updateURL(example.path, true);
            }
            onNavigate(example.path);
        }
    });

    return { updateURL };
}

/// <reference types="vite/client" />

import { describe, expect, it, test } from 'vitest';

import { examples, renamed } from '../../examples/js/example-list.mjs';

/**
 * Every page under examples/, inlined by Vite as text. A glob rather than fs reads because the repo
 * carries no @types/node - and adding it would hand src/ the Node globals too, where a stray
 * `process` in browser code should stay an error.
 *
 * The key set is every page that exists on disk, which is what makes the unlisted-page check below
 * possible at all.
 */
const pages: Record<string, string> = import.meta.glob('../../examples/*.html', {
    query: '?raw',
    import: 'default',
    eager: true
});

/** The one page under examples/ that is not an example: it is the shell that renders the rest. */
const NOT_AN_EXAMPLE = ['index.html'];

const titleOf = (page: string): string | undefined =>
    pages[`../../examples/${page}`]?.match(/<title>([^<]*)<\/title>/)?.[1];

/** A display name reduced to its filename form: 'Spinning Cube (DOM API)' -> spinning-cube-dom-api */
const slugOf = (name: string): string =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

describe('example-list.mjs', () => {
    it('lists every example page, so none is unreachable from the sidebar', () => {
        const onDisk = Object.keys(pages)
            .map((key) => key.slice(key.lastIndexOf('/') + 1))
            .filter((page) => !NOT_AN_EXAMPLE.includes(page))
            .sort();
        const listed = examples.map((example) => example.path).sort();

        expect(listed).toEqual(onDisk);
    });

    it('lists each page once', () => {
        const paths = examples.map((example) => example.path);
        expect(paths).toEqual([...new Set(paths)]);
    });

    it('gives each example a distinct name, since the name is all the sidebar shows', () => {
        const names = examples.map((example) => example.name);
        expect(names).toEqual([...new Set(names)]);
    });

    /**
     * The browser groups by category into a Map keyed on the category string, so a category listed
     * in two separate blocks silently merges into one sidebar section - and the within-category
     * "simplest first" order the catalog documents stops describing what a reader sees.
     */
    it('keeps each category in one contiguous block', () => {
        const blocks = examples
            .map((example) => example.category)
            .filter((category, index, all) => category !== all[index - 1]);

        expect(blocks).toEqual([...new Set(blocks)]);
    });

    describe('<title>', () => {
        test.for(examples)('$name', ({ name, path: page }) => {
            expect(titleOf(page)).toBe(`PlayCanvas Web Components - ${name}`);
        });
    });

    /**
     * Deriving the filename rather than choosing one is what stops a third name per example drifting
     * in again - the state this suite was written to clean up. It does tie the public URL to the
     * display name: see the note in example-list.mjs before renaming an example.
     */
    describe('filename', () => {
        test.for(examples)('$name', ({ name, path: page }) => {
            expect(page).toBe(`${slugOf(name)}.html`);
        });
    });

    /**
     * An old filename stays in `renamed` for good, for the links made before the rename. It has to
     * lead to a listed example, and must not be listed itself, or the links to the example listed
     * under it would be sent on to the renamed one.
     */
    describe('renamed', () => {
        const listed = examples.map((example) => example.path);

        it('leads each old filename to a listed example', () => {
            expect([...renamed.values()].filter((page) => !listed.includes(page))).toEqual([]);
        });

        it('lists no old filename as an example', () => {
            expect([...renamed.keys()].filter((page) => listed.includes(page))).toEqual([]);
        });
    });
});

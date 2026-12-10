import { describe, expect, it } from 'vitest';

import { examples, renamed } from '../../examples/js/example-list.mjs';
import { exampleAt } from '../../examples/js/navigation.mjs';

describe('navigation.mjs', () => {
    describe('exampleAt', () => {
        it('finds each example by its filename', () => {
            for (const example of examples) {
                expect(exampleAt(example.path)).toBe(example);
            }
        });

        it('finds a renamed example by its old filename', () => {
            for (const [old, page] of renamed) {
                expect(exampleAt(old)?.path).toBe(page);
            }
        });

        it('finds nothing for a hash that names no example', () => {
            expect(exampleAt('')).toBeUndefined();
            expect(exampleAt('no-such-example.html')).toBeUndefined();
            // (nor for a name on Object's prototype, which a plain object would answer to)
            expect(exampleAt('constructor')).toBeUndefined();
        });
    });
});

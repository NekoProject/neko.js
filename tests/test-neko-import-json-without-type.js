import assert from 'neko:assert';

import data from './fixtures/data.json';
import empty from './fixtures/data.json' with {};
import text from './fixtures/data.json' with { type: 'text' };

// Without a type attribute, a name that ends in .json is JSON. An explicit type wins.

assert.eq(data.widget.debug, 'on', 'static import');
assert.eq(empty.widget.debug, 'on', 'static import with an empty attribute list');
assert.eq(typeof text, 'string', 'static import with another type');

const specifier = './fixtures/data.json';

for (const [ name, options ] of [
    [ 'no options', undefined ],
    [ 'empty options', {} ],
    [ 'an empty attribute list', { with: {} } ],
]) {
    const { default: value } = await import(specifier, options);

    assert.eq(value.widget.debug, 'on', `dynamic import with ${name}`);
}

const { default: bytes } = await import(specifier, { with: { type: 'bytes' } });

assert.ok(bytes instanceof Uint8Array, 'dynamic import with another type');

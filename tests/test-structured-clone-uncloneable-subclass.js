import assert from 'neko:assert';

import { assertUncloneable } from './helpers/uncloneable.js';

class Page extends Response {
    title = 'title';
}

const changed = new Headers();

Object.setPrototypeOf(changed, null);

assertUncloneable(new Page('text'), 'Page');
assert.throws(() => structuredClone(changed), DOMException, 'the prototype does not matter');

// As in Node.js, this has nothing of a Response.
assert.eq(structuredClone(Object.create(Response.prototype)), {});

// The getter of a subclass runs, but the error stays a DataCloneError.
const throwing = new Headers();

Object.defineProperty(throwing, 'constructor', {
    get() {
        throw new RangeError('from the getter');
    }
});

assert.throws(() => structuredClone(throwing), { name: 'DataCloneError' });

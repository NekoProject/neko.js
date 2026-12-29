import assert from 'neko:assert';

import { assertUncloneable } from './helpers/uncloneable.js';

assertUncloneable(new MessageEvent('message', { data: 1 }), 'MessageEvent');
assertUncloneable(new CloseEvent('close', { code: 1000 }), 'CloseEvent');
assertUncloneable(new ErrorEvent('error', { message: 'text' }), 'ErrorEvent');
assertUncloneable(new ProgressEvent('progress', { loaded: 1 }), 'ProgressEvent');
assertUncloneable(new PromiseRejectionEvent('unhandledrejection', Promise.resolve(), 1), 'PromiseRejectionEvent');

// As in Node.js, these become plain objects.
for (const event of [ new Event('a'), new CustomEvent('a', { detail: 1 }) ]) {
    assert.is(Object.getPrototypeOf(structuredClone(event)), Object.prototype);
}

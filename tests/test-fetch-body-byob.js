import assert from 'neko:assert';
import { readByob } from './helpers/read-byob.js';

// The body of a Request or Response can be read into a buffer of the caller, as the
// standard says: it is a byte stream, but for one that the caller made otherwise.

const url = 'http://127.0.0.1/';
const bodies = {
    'a string': () => 'hello',
    'bytes': () => new TextEncoder().encode('hello'),
    'a Blob': () => new Blob([ 'hello' ]),
};

for (const [ name, body ] of Object.entries(bodies)) {
    for (const [ type, object ] of [
        [ 'Response', new Response(body()) ],
        [ 'Request', new Request(url, { method: 'POST', body: body() }) ],
    ]) {
        const reader = object.clone().body.getReader({ mode: 'byob' });
        const { value } = await reader.read(new Uint8Array(3));

        assert.eq(new TextDecoder().decode(value), 'hel', `${type} from ${name}: a clone`);
        assert.eq(await object.text(), 'hello', `${type} from ${name}: text()`);
    }
}

assert.eq(await readByob(new Response('hello').body, 2), 'hello', 'to the end');
assert.eq(await readByob(new Response('').body, 2), '', 'an empty body');
assert.eq(await readByob((await fetch('data:,hello')).body, 2), 'hello', 'a data: URL');

const response = new Response('hello');

await response.body.getReader({ mode: 'byob' }).read(new Uint8Array(2));
assert.eq(response.bodyUsed, true, 'used');

assert.throws(() => new Response(new ReadableStream()).body.getReader({ mode: 'byob' }), TypeError, 'a stream of the caller');

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// A handler that returns a Response whose body something else is reading gets its client a 500.

const { signal, done } = deadline(5000);
const inUse = new Response(new ReadableStream());

inUse.body.getReader();

await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => inUse });
const response = await fetch(`http://127.0.0.1:${server.port}/`, { signal });

assert.eq(response.status, 500);
assert.eq(await response.text(), 'Internal Server Error');
done();

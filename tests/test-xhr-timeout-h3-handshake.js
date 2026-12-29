// An XMLHttpRequest that times out while its HTTP/3 connection is being made says nothing
// about HTTP/3: the next request still goes over it, not over TCP.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(15000);
const h3 = await serveH3ThroughRelay((_, { httpVersion }) => new Response(httpVersion));

h3.relay.holdToServer = true;

const event = await new Promise(resolve => {
    const xhr = new XMLHttpRequest();

    xhr.open('GET', h3.base);
    xhr.timeout = 200;
    xhr.onloadend = xhr.ontimeout = xhr.onerror = e => resolve(e.type);
    xhr.send();
});

assert.eq(event, 'timeout');
assert.eq(h3.relay.ports.length, 1, 'HTTP/3 was tried');
h3.relay.holdToServer = false;
// Time for the request to go over TCP, if it does.
await new Promise(r => setTimeout(r, 300));

assert.eq(await (await h3.fetch('/', { signal })).text(), '3', 'the next request');
assert.eq(h3.relay.overTcp, 0, 'requests over TCP');

done();
await h3.close();

import assert from 'neko:assert';
import { concat, gzip } from './helpers/gzip.js';

// XMLHttpRequest gets all members of a gzip body, too.

const body = concat(await gzip('first,'), await gzip('second'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(body, { headers: { 'content-encoding': 'gzip' } }),
});
const xhr = new XMLHttpRequest();

try {
    await new Promise(resolve => {
        xhr.onloadend = resolve;
        xhr.open('GET', `http://127.0.0.1:${server.port}/`);
        xhr.send();
    });

    assert.eq(xhr.responseText, 'first,second');
} finally {
    await server.close();
}

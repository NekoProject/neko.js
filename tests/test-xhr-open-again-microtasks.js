// open() runs no microtasks before it returns, even if it ends a request. Another task
// waiting there could open the object as well, and send() would then belong to its request.
import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

let slowRequest;
const slowAnswer = Promise.withResolvers();
let requests = [];

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        const path = new URL(req.url).pathname;

        requests.push(`${path} ${req.headers.get('X-For')} ${await req.text()}`);

        if (path === '/slow') {
            slowRequest.resolve();
            await slowAnswer.promise;
        }

        return new Response(path);
    },
});

const { signal, done } = deadline(10000);
const failed = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

const xhr = new XMLHttpRequest();
let events = [];

for (const type of [ 'load', 'error', 'timeout', 'abort', 'loadend' ]) {
    xhr.addEventListener(type, () => events.push(type));
}

function post(name) {
    xhr.open('POST', `http://127.0.0.1:${server.port}/${name}`);
    xhr.setRequestHeader('X-For', name);
    xhr.send(`for ${name}`);
}

async function postLater(name) {
    await null;
    post(name);
}

// The requests before the last may reach the server or not, but only as they were sent.
async function checkLast(name, what) {
    await Promise.race([ new Promise(resolve => {
        xhr.onloadend = resolve;
    }), failed ]);

    // Whatever else was sent would be here by the time that this is answered.
    await (await fetch(`http://127.0.0.1:${server.port}/`, { signal })).text();

    const sent = requests.filter(r => !r.startsWith('/ '));

    for (const r of sent) {
        const [ path, header ] = r.split(' ');

        assert.eq(r, `${path} ${path.slice(1)} for ${path.slice(1)}`, `${what}: a request got the parts of another`);
        assert.eq(header, path.slice(1), `${what}: X-For`);
    }

    assert.eq(sent.filter(r => r.startsWith(`/${name} `)).length, 1, `${what}: sent once`);
    assert.eq(events, [ 'load', 'loadend' ], `${what}: events`);
    assert.eq(xhr.responseText, `/${name}`, `${what}: responseText`);

    requests = [];
    events = [];
}

async function test(what) {
    slowRequest = Promise.withResolvers();

    // No request is waiting.
    postLater('one');
    postLater('two');
    postLater('three');
    await checkLast('three', `three at once${what}`);

    // While one is waiting for its response.
    post('slow');
    await Promise.race([ slowRequest.promise, failed ]);
    postLater('alice');
    postLater('bob');
    await checkLast('bob', `two during a request${what}`);

    let ran = false;

    post('given-up');
    queueMicrotask(() => {
        ran = true;
    });
    xhr.open('GET', `http://127.0.0.1:${server.port}/`);
    assert.eq(ran, false, `open() returned before the microtask ran${what}`);
}

try {
    await test('');
    // open() dispatches an event then.
    xhr.onreadystatechange = () => {};
    await test(', with a readystatechange listener');
} finally {
    done();
    slowAnswer.resolve();
    await server.close();
}

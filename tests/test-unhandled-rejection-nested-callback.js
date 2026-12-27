// A native can call back into JS before it returns, here when abort() ends the
// request. A promise that is rejected at that point is not unhandled yet: the code
// that called the native still runs, and handles it.
import assert from 'tjs:assert';

let events = 0;

const onRejection = e => {
    events++;
    e.preventDefault();
};

addEventListener('unhandledrejection', onRejection);

const received = Promise.withResolvers();
const server = tjs.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => {
        received.resolve();

        return new Promise(() => {});
    },
});
const ac = new AbortController();
const response = fetch(`http://127.0.0.1:${server.port}/`, { signal: ac.signal }).then(() => 'ok', e => e.name);

await received.promise;

const rejected = Promise.reject(new Error('handled after abort'));

ac.abort();
rejected.catch(() => {});

const result = await response;

await new Promise(resolve => setTimeout(resolve, 20));

// Or it would also prevent the failure of an assertion below.
removeEventListener('unhandledrejection', onRejection);

assert.eq(result, 'AbortError');
assert.eq(events, 0, 'no event fires');

await server.close();

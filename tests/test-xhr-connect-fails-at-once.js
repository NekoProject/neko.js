// A connection that fails at once is an error event, after send() returned. It
// was an exception from send().
import assert from 'neko:assert';

const xhr = new XMLHttpRequest();
const events = [];

xhr.open('GET', 'http://255.255.255.255/');
xhr.timeout = 5000;
xhr.send();

await new Promise(resolve => {
    xhr.onerror = () => events.push('error');
    xhr.ontimeout = () => events.push('timeout');

    xhr.onloadend = () => {
        events.push('loadend');
        resolve();
    };
});

assert.eq(events.join(' '), 'error loadend', 'events');
assert.eq(xhr.readyState, XMLHttpRequest.DONE, 'readyState');

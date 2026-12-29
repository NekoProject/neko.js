// A proxy is asked for an IPv6 address in brackets, as it can't tell where the port starts without them.

import assert from 'neko:assert';

import { createRefusingProxy } from './helpers/refusing-proxy.js';

const proxy = await createRefusingProxy();
const code = `
    await fetch('http://[::1]:8001/').catch(() => {});
    await fetch('https://[2001:db8::1]/').catch(() => {});
    await new Promise(resolve => {
        const xhr = new XMLHttpRequest();
        xhr.onloadend = resolve;
        xhr.open('GET', 'http://[::1]:8002/');
        xhr.send();
    });
    await new Promise(resolve => {
        new WebSocket('ws://[::1]:8003/').onclose = resolve;
    });
    await import('http://[::1]:8004/').catch(() => {});
    console.log('done');
`;

assert.eq(await proxy.eval(code, ''), 'done');

const targets = [ '[::1]:8001', '[2001:db8::1]:443', '[::1]:8002', '[::1]:8003', '[::1]:8004' ];
const asked = proxy.heads().map(head => head.split('\r\n').slice(0, 2));

assert.deepEqual(asked, targets.map(target => [ `CONNECT ${target} HTTP/1.1`, `Host: ${target}` ]));

proxy.close();

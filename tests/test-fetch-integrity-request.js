import assert from 'neko:assert';

// A Request keeps its integrity option, also in its clones and in Requests made from it.

const url = 'data:text/plain,abc';
const wrong = 'sha256-wrong';
const right = `sha256-${new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc'))).toBase64()}`;

assert.eq(new Request(url).integrity, '');
assert.eq(new Request(url, { integrity: undefined }).integrity, '');
assert.eq(new Request(url, { integrity: null }).integrity, 'null');
assert.eq(new Request(url, { integrity: 5 }).integrity, '5');
assert.throws(() => new Request(url, { integrity: Symbol() }), TypeError);

const request = new Request(url, { integrity: wrong });

assert.eq(request.integrity, wrong);
assert.eq(request.clone().integrity, wrong, 'clone()');
assert.eq(new Request(request).integrity, wrong, 'made from it');
assert.eq(new Request(request, { method: 'POST' }).integrity, wrong, 'made from it, with other options');
assert.eq(new Request(request, { integrity: right }).integrity, right, 'replaced');
assert.eq(new Request(request, { integrity: '' }).integrity, '', 'removed');

assert.ok(await fetch(request).catch(e => e) instanceof TypeError);
assert.ok(await fetch(request.clone()).catch(e => e) instanceof TypeError);
assert.ok(await fetch(new Request(url, { integrity: right }), { integrity: wrong }).catch(e => e) instanceof TypeError);
assert.eq(await (await fetch(request, { integrity: right })).text(), 'abc');
assert.eq(await (await fetch(request, { integrity: '' })).text(), 'abc');

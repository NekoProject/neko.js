import assert from 'neko:assert';

const defaultType = 'text/plain;charset=US-ASCII';

// The marker is case-insensitive and may have spaces around it.
const markers = [
    [ ';BASE64', defaultType ],
    [ ';Base64', defaultType ],
    [ 'image/png;BASE64', 'image/png' ],
    [ 'image/png; base64', 'image/png' ],
    [ 'image/png ;  base64 ', 'image/png' ],
];

for (const [ meta, type ] of markers) {
    const response = await fetch(`data:${meta},QUI=`);

    assert.eq(response.headers.get('content-type'), type, `"${meta}": type`);
    assert.eq(await response.text(), 'AB', `"${meta}": data`);
}

// It has to come last, after a semicolon.
for (const meta of [ 'base64', 'image/png;base64;x=y', 'image/png;base64x' ]) {
    assert.eq(await (await fetch(`data:${meta},QUI=`)).text(), 'QUI=', `"${meta}": not a marker`);
}

// Percent-encoded characters, whitespace and missing padding.
const valid = [
    [ 'QQ%3D%3D', [ 65 ] ],
    [ '%51%51%3d%3d', [ 65 ] ],
    [ '%2B%2F%2b%2f', [ 0xfb, 0xff, 0xbf ] ],
    [ 'Q%20Q%0D%0A=%09=', [ 65 ] ],
    [ 'QQ', [ 65 ] ],
    [ '', [] ],
];

for (const [ data, expected ] of valid) {
    const response = await fetch(`data:;base64,${data}`);

    assert.deepEqual([ ...await response.bytes() ], expected, `"${data}"`);
}

// Anything else is a network error.
for (const data of [ 'Q', 'QQ=', 'QQ===', '=', '!!!!', '-_-_', '%FF', '%EF%BB%BFQQ==' ]) {
    const error = await fetch(`data:;base64,${data}`).catch(e => e);

    assert.ok(error instanceof TypeError, `"${data}": ${error}`);
}

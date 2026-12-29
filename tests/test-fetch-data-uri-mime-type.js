import assert from 'neko:assert';

// The Content-Type of a data: URL is its MIME type, parsed and serialized again.

const cases = [
    // The type, the subtype and the names of parameters are lowercase, values are not.
    [ 'TEXT/HTML;Charset=UTF-8', 'text/html;charset=UTF-8' ],
    [ 'Application/WASM;base64', 'application/wasm' ],
    // Spaces around a parameter are dropped, those inside of one are not.
    [ 'text/plain; charset=utf-8', 'text/plain;charset=utf-8' ],
    [ 'text/plain ;  charset=utf-8 ;base64', 'text/plain;charset=utf-8' ],
    [ 'text/plain;x= a', 'text/plain;x=" a"' ],
    [ 'text/plain;x =a', 'text/plain' ],
    // A parameter needs a name and a value, and only the first of a name counts.
    [ 'image/svg+xml;utf8', 'image/svg+xml' ],
    [ 'text/plain;=a;x=;y=z;', 'text/plain;y=z' ],
    [ 'text/plain;x= ;y=z', 'text/plain;y=z' ],
    [ 'text/plain;x=a;X=b;x=c', 'text/plain;x=a' ],
    [ 'text/plain;base64;charset=utf-8', 'text/plain;charset=utf-8' ],
    // Quotes are only kept where a value needs them.
    [ 'text/plain;x=a b', 'text/plain;x="a b"' ],
    [ 'text/plain;x="a"', 'text/plain;x=a' ],
    [ 'text/plain;x="a"b;y=z', 'text/plain;x=a;y=z' ],
    [ 'text/plain;x=a"b', 'text/plain;x="a\\"b"' ],
    [ 'text/plain;x="a;b";x=c', 'text/plain;x="a;b"' ],
    [ 'text/plain;x="a\\"b\\\\"', 'text/plain;x="a\\"b\\\\"' ],
    [ 'text/plain;x="\\a"', 'text/plain;x=a' ],
    [ 'text/plain;x=""', 'text/plain;x=""' ],
    // Without a closing quote, everything up to the comma is the value.
    [ 'text/plain;x="a;y=z', 'text/plain;x="a;y=z"' ],
    [ 'text/plain;x="a\\', 'text/plain;x="a\\\\"' ],
];

for (const [ type, expected ] of cases) {
    const response = await fetch(`data:${type},QUI=`);

    assert.eq(response.headers.get('content-type'), expected, type);
}

import assert from 'neko:assert';

// The type of blob() is the Content-Type, parsed and serialized again.
// https://fetch.spec.whatwg.org/#concept-body-mime-type

const cases = [
    [ 'text/plain', 'text/plain' ],
    // A Blob has its whole type in lowercase, also the values of parameters.
    [ 'TEXT/Plain; Charset=UTF-8', 'text/plain;charset=utf-8' ],
    [ ' text/plain ;  charset=utf-8 ; x=a', 'text/plain;charset=utf-8;x=a' ],
    // A parameter needs a name and a value, and only the first of a name counts.
    [ 'image/svg+xml;utf8', 'image/svg+xml' ],
    [ 'text/plain;x= ;y=z;', 'text/plain;y=z' ],
    [ 'text/plain;x=a;X=b', 'text/plain;x=a' ],
    // Quotes are only kept where a value needs them.
    [ 'text/plain;x="a"', 'text/plain;x=a' ],
    [ 'text/plain;x=a b', 'text/plain;x="a b"' ],
    [ 'text/plain;x="a;b"', 'text/plain;x="a;b"' ],
    // Without a valid type, it is empty.
    [ 'bogus', '' ],
    [ 'bogus;charset=utf-8', '' ],
    [ '*/*', '' ],
    [ 'text/é', '' ],
    [ null, '' ],
];

const bodies = {
    Response: headers => new Response(new Uint8Array(1), { headers }),
    Request: headers => new Request('http://localhost/', { method: 'POST', body: new Uint8Array(1), headers }),
};

for (const [ name, create ] of Object.entries(bodies)) {
    for (const [ type, expected ] of cases) {
        const blob = await create(type === null ? {} : { 'Content-Type': type }).blob();

        assert.eq(blob.type, expected, `${name}: ${type}`);
        assert.eq(blob.size, 1, `${name}: size with ${type}`);
    }
}

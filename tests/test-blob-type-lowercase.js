import assert from 'neko:assert';

// The type of a Blob is in lowercase, wherever it comes from.

const blob = new Blob([ 'x' ], { type: 'TEXT/PLAIN' });

assert.eq(blob.type, 'text/plain', 'Blob');
assert.eq(blob.slice(0, 1, 'Image/PNG').type, 'image/png', 'slice');
assert.eq(new File([], 'A.TXT', { type: 'TEXT/HTML' }).type, 'text/html', 'File');

// Not only the part before the parameters, even though their values can be case-sensitive.
assert.eq(new Blob([], { type: 'Text/Plain; Charset=UTF-8; X="AbC"' }).type,
    'text/plain; charset=utf-8; x="abc"', 'parameters');
assert.eq(new Blob([], { type: 'Hello World' }).type, 'hello world', 'not a MIME type');

// The lowercase of U+212A is an ASCII k, but it is not ASCII itself.
assert.eq(new Blob([], { type: 'TEXT/\u212A' }).type, '', 'not ASCII');

const response = new Response('x', { headers: { 'Content-Type': 'Text/HTML;Charset=UTF-8' } });

assert.eq((await response.blob()).type, 'text/html;charset=utf-8', 'Response.blob()');
assert.eq(new Response(blob).headers.get('content-type'), 'text/plain', 'Content-Type of a Blob body');

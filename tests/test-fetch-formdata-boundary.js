import assert from 'neko:assert';

// Nobody can guess the boundary of a multipart body: neither from the boundaries of
// earlier ones, which Math.random() would allow, nor because the program replaced a method
// of crypto.

Math.random = () => 0.5;
crypto.randomUUID = () => 'fixed';
crypto.getRandomValues = array => array.fill(1);

const seen = new Set();

for (let i = 0; i < 100; i++) {
    const form = new FormData();

    form.append('a', 'b');

    const request = new Request('http://example.invalid/', { method: 'POST', body: form });
    const [ , boundary ] = request.headers.get('content-type').split('; boundary=');

    // https://www.rfc-editor.org/rfc/rfc2046#section-5.1.1
    assert.ok(/^[\w-]{40,70}$/.test(boundary), `a valid boundary: ${boundary}`);
    assert.eq(await request.text(),
        `--${boundary}\r\nContent-Disposition: form-data; name="a"\r\n\r\nb\r\n--${boundary}--`, 'the body');

    seen.add(boundary);
}

assert.eq(seen.size, 100, 'different boundaries');

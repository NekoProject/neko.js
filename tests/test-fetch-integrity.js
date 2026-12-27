import assert from 'neko:assert';

// The integrity option of fetch(). The results are those of Node.js.

const content = 'console.log("plugin");\n';

async function hash(algorithm, text) {
    const digest = await crypto.subtle.digest(algorithm.replace('sha', 'SHA-'), new TextEncoder().encode(text));

    return `${algorithm}-${new Uint8Array(digest).toBase64()}`;
}

const [ right256, right384, right512 ] = await Promise.all([ 'sha256', 'sha384', 'sha512' ].map(a => hash(a, content)));
const [ wrong256, wrong384, wrong512 ] = await Promise.all([ 'sha256', 'sha384', 'sha512' ].map(a => hash(a, 'x')));

const matching = {
    'nothing': '',
    'only spaces': ' \t ',
    'sha256': right256,
    'sha384': right384,
    'sha512': right512,
    'one of several, first': `${right384} ${wrong384}`,
    'one of several, last': `${wrong384} ${right384}`,
    'only the strongest algorithm counts': `${wrong256} ${right512} ${wrong384}`,
    'all kinds of white space': `\n\t${wrong384}\r\n\f${right384}\n`,
    'uppercase algorithm': right256.replace('sha', 'SHA'),
    'options': `${right256}?ct=text/javascript?a`,
    'without padding': right256.replace(/=+$/, ''),
    'more padding': `${right384}==`,
    'unknown algorithm': 'sha1-abc md5-abc sha3-256-abc',
    'known and unknown algorithm': `sha1-abc ${right256}`,
    'no algorithm': `${right256.slice(7)} garbage - "${wrong256}"`,
    'not a string': 5,
};
const others = {
    'sha256': wrong256,
    'sha384': wrong384,
    'sha512': wrong512,
    'none of several': `${wrong256} ${wrong384} ${wrong512}`,
    'only a weaker algorithm matches': `${right256} ${wrong512} ${right384}`,
    'separated by a comma': `${wrong384},${right384}`,
    'separated by a no-break space': `${wrong384}\u00a0${right384}`,
    'uppercase algorithm': wrong256.replace('sha', 'SHA'),
    'lowercase hash': `sha256-${right256.slice(7).toLowerCase()}`,
    'options': `${wrong256}?ct=text/javascript`,
    'known and unknown algorithm': `sha1-abc ${wrong256}`,
    'no hash': 'sha256',
    'an empty hash': 'sha256-',
    'a longer hash': `${right256}a`,
    'a shorter hash': right256.slice(0, -5),
    'too much padding': `${right384}===`,
    'a hexadecimal hash': `sha256-${'ab'.repeat(32)}`,
};

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async request => new Response(await request.text() || content),
});
const url = `http://127.0.0.1:${server.port}/`;

try {
    for (const [ name, integrity ] of Object.entries(matching)) {
        const response = await fetch(url, { integrity });

        assert.eq(await response.text(), content, `matches: ${name}`);
    }

    for (const [ name, integrity ] of Object.entries(others)) {
        assert.ok(await fetch(url, { integrity }).catch(e => e) instanceof TypeError, `does not match: ${name}`);
    }

    const error = await fetch(url, { integrity: wrong384 }).catch(e => e);

    assert.ok(error.message.includes(right384), `the error tells the hash: ${error.message}`);

    // base64url, which has other characters for + and /
    const body = '0';
    const base64 = await hash('sha256', body);

    assert.ok(base64.includes('+') && base64.includes('/'), base64);

    const integrity = `sha256-${base64.slice(7).replaceAll('+', '-').replaceAll('/', '_')}`;

    assert.eq(await (await fetch(url, { method: 'POST', body, integrity })).text(), body, 'base64url');
    assert.ok(await fetch(url, { method: 'POST', body: 'x', integrity }).catch(e => e) instanceof TypeError, 'base64url');
} finally {
    await server.close();
}

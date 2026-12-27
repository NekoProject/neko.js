import assert from 'neko:assert';

// TextDecoder reads a SharedArrayBuffer and views on one like any other bytes.

const text = 'aé你😀';
const encoded = new TextEncoder().encode(text);
const buffer = new SharedArrayBuffer(encoded.length + 2);

new Uint8Array(buffer).fill(0x2d);
new Uint8Array(buffer).set(encoded, 1);

const inputs = {
    'SharedArrayBuffer': [ buffer, `-${text}-` ],
    'Uint8Array': [ new Uint8Array(buffer, 1, encoded.length), text ],
    'Uint16Array': [ new Uint16Array(buffer, 0, 1), '-a' ],
    'DataView': [ new DataView(buffer, 1, encoded.length), text ],
    'an empty SharedArrayBuffer': [ new SharedArrayBuffer(0), '' ],
    'an empty view': [ new Uint8Array(buffer, 1, 0), '' ],
};

for (const [ name, [ input, expected ] ] of Object.entries(inputs)) {
    assert.eq(new TextDecoder().decode(input), expected, name);
    assert.eq(new TextDecoder('utf-8', { fatal: true }).decode(input), expected, `${name}: fatal`);
}

// Every character but the first is split between two chunks.
{
    const decoder = new TextDecoder();
    let decoded = '';

    for (let i = 0; i < encoded.length; i++) {
        decoded += decoder.decode(new Uint8Array(buffer, 1 + i, 1), { stream: true });
    }

    assert.eq(decoded + decoder.decode(), text, 'stream: true');
}

{
    const { readable, writable } = new TextDecoderStream();
    const writer = writable.getWriter();

    writer.write(new Uint8Array(buffer, 1, 5));
    writer.write(new DataView(buffer, 6, encoded.length - 5));
    writer.close();

    let decoded = '';

    for await (const chunk of readable) {
        decoded += chunk;
    }

    assert.eq(decoded, text, 'TextDecoderStream');
}

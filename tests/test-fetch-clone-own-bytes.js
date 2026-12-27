import assert from 'neko:assert';

// A Response or Request and its clone do not share the bytes of the body: whoever
// reads one may change or transfer what they got.

const url = 'http://127.0.0.1/';
const enc = new TextEncoder();
const bodies = {
    string: () => 'old',
    bytes: () => enc.encode('old'),
    blob: () => new Blob([ 'old' ]),
    stream: () => new ReadableStream({
        start(controller) {
            controller.enqueue(enc.encode('ol'));
            controller.enqueue(enc.encode('d'));
            controller.close();
        },
    }),
};
const make = {
    Response: body => new Response(body),
    Request: body => new Request(url, { method: 'POST', body, duplex: 'half' }),
};
const changes = {
    write: chunk => chunk.fill(65),
    transfer: chunk => chunk.buffer.transfer(),
};

for (const [ type, create ] of Object.entries(make)) {
    for (const [ kind, body ] of Object.entries(bodies)) {
        for (const [ name, change ] of Object.entries(changes)) {
            for (const first of [ 'original', 'clone' ]) {
                const original = create(body());
                const clone = original.clone();
                const [ read, other ] = first === 'original' ? [ original, clone ] : [ clone, original ];

                for await (const chunk of read.body) {
                    change(chunk);
                }

                assert.eq(await other.text(), 'old', `${type}, ${kind}: ${name} in the ${first}`);
            }
        }
    }
}

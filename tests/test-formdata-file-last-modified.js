import assert from 'neko:assert';

// A File added to a FormData under another file name keeps its lastModified.

for (const op of [ 'append', 'set' ]) {
    const add = (...args) => {
        const form = new FormData();

        form[op]('k', ...args);

        return form.get('k');
    };

    for (const lastModified of [ 123, 0, -5 ]) {
        const file = new File([ 'a' ], 'x', { type: 'text/plain', lastModified });
        const renamed = add(file, 'y');

        assert.eq(renamed.name, 'y', `${op}: name`);
        assert.eq(renamed.type, 'text/plain', `${op}: type`);
        assert.eq(await renamed.text(), 'a', `${op}: content`);
        assert.eq(renamed.lastModified, lastModified, `${op}: lastModified ${lastModified}`);
        assert.eq(file.name, 'x', `${op}: the original keeps its name`);
        assert.eq(add(file).lastModified, lastModified, `${op}: lastModified ${lastModified} without a file name`);
    }

    // Only a File has one: the File made from a Blob gets the current time, as in Node.
    const before = Date.now();
    const { lastModified } = add(Object.assign(new Blob([ 'a' ]), { lastModified: 123 }), 'y');

    assert.ok(lastModified >= before && lastModified <= Date.now(), `${op}: lastModified of a Blob`);
}

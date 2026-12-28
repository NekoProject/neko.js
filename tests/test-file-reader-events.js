import assert from 'neko:assert';

// The events of a FileReader: their order, and how much they say was read.

const types = [ 'loadstart', 'progress', 'abort', 'error', 'load', 'loadend' ];

function readEvents(blob) {
    return new Promise(resolve => {
        const reader = new FileReader();
        const events = [];

        for (const type of types) {
            reader.addEventListener(type, event => {
                assert.ok(event instanceof ProgressEvent, `${type} is a ProgressEvent`);
                assert.eq(event.target, reader, `${type}: target`);
                assert.eq(event.lengthComputable, true, `${type}: lengthComputable`);
                events.push([ type, event.loaded, event.total, reader.readyState ]);
            });
        }

        reader.addEventListener('loadend', () => resolve(events));
        reader.readAsArrayBuffer(blob);
        assert.eq(events, [], 'no event before the method returns');
    });
}

const { LOADING, DONE } = FileReader;

assert.eq(await readEvents(new Blob([])), [
    [ 'loadstart', 0, 0, LOADING ],
    [ 'load', 0, 0, DONE ],
    [ 'loadend', 0, 0, DONE ],
], 'empty');

assert.eq(await readEvents(new Blob([ 'abc' ])), [
    [ 'loadstart', 0, 3, LOADING ],
    [ 'progress', 3, 3, LOADING ],
    [ 'load', 3, 3, DONE ],
    [ 'loadend', 3, 3, DONE ],
], 'one chunk');

const size = 200_000;
const events = await readEvents(new Blob([ new Uint8Array(size) ]));
const progress = events.slice(1, -2);

assert.eq(events[0], [ 'loadstart', 0, size, LOADING ], 'large: first');
assert.eq(events.slice(-2), [ [ 'load', size, size, DONE ], [ 'loadend', size, size, DONE ] ], 'large: last');
assert.ok(progress.every(([ type, , total ]) => type === 'progress' && total === size), 'large: progress in between');
assert.ok(progress.every(([ , loaded ], i) => loaded > (progress[i - 1]?.[1] ?? 0)), 'large: loaded grows');
assert.eq(progress.at(-1)[1], size, 'large: progress reaches the end');

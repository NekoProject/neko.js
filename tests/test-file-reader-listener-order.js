import assert from 'neko:assert';

// Every listener of an event is called before the next event of a FileReader, also of a
// read that a listener started.

const reader = new FileReader();
const log = [];
const { promise, resolve } = Promise.withResolvers();
let reads = 1;

for (const type of [ 'loadstart', 'progress', 'load', 'loadend' ]) {
    reader.addEventListener(type, () => {
        log.push(`${type} 1`);

        if (type === 'load' && reads === 1) {
            reads++;
            reader.readAsText(new Blob([ 'b' ]));
        }
    });

    reader.addEventListener(type, () => log.push(`${type} 2`));
}

reader.addEventListener('loadend', resolve);
reader.readAsText(new Blob([ 'a' ]));
await promise;

assert.eq(log, [
    'loadstart 1', 'loadstart 2',
    'progress 1', 'progress 2',
    'load 1', 'load 2',
    // No loadend, as the reader is loading again.
    'loadstart 1', 'loadstart 2',
    'progress 1', 'progress 2',
    'load 1', 'load 2',
    'loadend 1', 'loadend 2',
]);
assert.eq(reader.result, 'b', 'result of the second read');

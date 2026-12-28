import assert from 'neko:assert';

// As in Node.js, the copy is a plain Blob or File, without what a program added to it.

class MyBlob extends Blob {
    own = 1;
}

class MyFile extends File {
    own = 1;
    get size() {
        return 100;
    }
}

const blob = structuredClone(new MyBlob([ 'abc' ]));

assert.is(Object.getPrototypeOf(blob), Blob.prototype);
assert.eq(Reflect.ownKeys(blob), []);
assert.eq(await blob.text(), 'abc');

const file = structuredClone(new MyFile([ 'abc' ], 'a'));

assert.is(Object.getPrototypeOf(file), File.prototype);
assert.eq(Reflect.ownKeys(file), []);
assert.eq(file.size, 3);
assert.eq(file.name, 'a');

const extended = Object.assign(new Blob([ 'abc' ]), { own: 1 });

Object.defineProperty(extended, 'type', { enumerable: true, get: () => assert.fail('getter called') });
assert.eq(Reflect.ownKeys(structuredClone(extended)), []);

// Not a Blob, only its prototype.
const fake = structuredClone(Object.create(Blob.prototype, { a: { value: 1, enumerable: true } }));

assert.is(Object.getPrototypeOf(fake), Object.prototype);
assert.eq(fake, { a: 1 });

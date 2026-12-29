import assert from 'neko:assert';

// A Blob contains the bytes of another one, whatever a subclass says about them.

class MyBlob extends Blob {
    get size() {
        return 100;
    }
    stream() {
        return new Blob([ 'other' ]).stream();
    }
    slice() {
        return new Blob([ 'other' ]);
    }
}

// The second one has too many parts to be copied to the Blob around it.
for (const inner of [ new MyBlob([ 'abc' ]), new MyBlob([ 'abc', ...Array(100).fill('d') ]) ]) {
    const blob = new Blob([ '<', inner, '>' ]);

    assert.eq(await blob.slice(1, 4).text(), 'abc', 'slice() of the Blob around it');
    assert.eq((await blob.text()).slice(0, 4), '<abc', 'text() of the Blob around it');
    assert.eq((await blob.bytes()).length, blob.size, 'size of the Blob around it');
    assert.eq(await blob.slice(-1).text(), '>', 'the end of the Blob around it');
}

const slice = Blob.prototype.slice.call(new MyBlob([ 'abc' ]));

assert.eq(slice.size, 3, 'size of a slice of the subclass itself');
assert.eq(await slice.text(), 'abc', 'text() of a slice of the subclass itself');

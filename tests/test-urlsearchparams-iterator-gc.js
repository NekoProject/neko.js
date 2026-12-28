import assert from 'neko:assert';

// An iterator keeps the parameters that it reads from, also when nothing else does.

const iterator = new URL('https://example.org/?a=1&b=2').searchParams.entries();

neko.engine.gc.run();
assert.deepEqual([ ...iterator ], [ [ 'a', '1' ], [ 'b', '2' ] ]);

// The two keep each other alive here, but not beyond the garbage collector.

function makeCycle() {
    const params = new URLSearchParams('a=1');

    params.iterator = params.keys();

    return new WeakRef(params);
}

const ref = makeCycle();

neko.engine.gc.run();
assert.eq(ref.deref(), undefined);

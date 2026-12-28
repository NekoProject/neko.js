import assert from 'neko:assert';

// Disabling and enabling the garbage collector again keeps its threshold, whether or not the program
// reads it in between.

// Every allocation runs the garbage collector then, which changes the threshold each time.
if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const { gc } = neko.engine;
const threshold = 1e9;

for (const read of [ false, true ]) {
    gc.threshold = threshold;
    gc.enabled = false;

    if (read) {
        assert.eq(gc.threshold, threshold, 'the threshold while disabled');
    }

    gc.enabled = false;
    gc.enabled = true;
    assert.eq(gc.threshold, threshold, `the threshold after enabling, read while disabled: ${read}`);
}

gc.enabled = false;
gc.threshold = 2 * threshold;
assert.eq(gc.threshold, 2 * threshold, 'a threshold set while disabled');
gc.enabled = true;
assert.eq(gc.threshold, 2 * threshold, 'a threshold set while disabled, after enabling');

// -1 turns automatic garbage collection off, like in QuickJS.
gc.threshold = -1;
assert.eq(gc.threshold, -1);
gc.enabled = false;
gc.enabled = true;
assert.eq(gc.threshold, -1, 'no limit, after enabling');

// The next allocations run the garbage collector, and the engine then picks a new threshold.
gc.threshold = 1;

const objects = Array.from({ length: 1000 }, (_, i) => ({ i }));

assert.eq(objects.length, 1000);
gc.enabled = false;
gc.enabled = true;
assert.ok(gc.threshold > 1, 'the threshold that the engine picked, after enabling');

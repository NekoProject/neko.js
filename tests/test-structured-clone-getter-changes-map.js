import assert from 'neko:assert';

// A getter clears the Map or Set that is being copied and fills it again. The copy has the records from
// before.

function getterThat(change) {
    return Object.defineProperty([ 0 ], 0, {
        enumerable: true,
        get() {
            change();

            return 'read';
        }
    });
}

const map = new Map([ [ 'a', getterThat(() => {
    map.clear();

    for (let i = 0; i < 50; i++) {
        map.set(`new${i}`, { i });
    }
}) ], [ { key: 1 }, { v: 2 } ], [ 'c', 3 ] ]);
const [ mapCopy, afterMap ] = structuredClone([ map, 'after' ]);

assert.eq([ ...mapCopy ], [ [ 'a', [ 'read' ] ], [ { key: 1 }, { v: 2 } ], [ 'c', 3 ] ], 'records of the Map');
assert.eq(afterMap, 'after', 'the value after the Map');
assert.eq(map.size, 50, 'the getter changed the Map');

const set = new Set([ getterThat(() => {
    set.clear();

    for (let i = 0; i < 50; i++) {
        set.add({ i });
    }
}), { v: 2 }, 3 ]);
const [ setCopy, afterSet ] = structuredClone([ set, 'after' ]);

assert.eq([ ...setCopy ], [ [ 'read' ], { v: 2 }, 3 ], 'values of the Set');
assert.eq(afterSet, 'after', 'the value after the Set');
assert.eq(set.size, 50, 'the getter changed the Set');

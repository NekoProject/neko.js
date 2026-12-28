import assert from 'neko:assert';

// Values that are nested too deeply throw a RangeError, as in Node.js. Reading them needs more stack
// than writing them, so there are depths where only reading fails.

if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const TOO_DEEP = 50000;
const kinds = {
    object: value => ({ value }),
    array: value => [ value ],
    Map: value => new Map([ [ 1, value ] ]),
};
const { port1, port2 } = new MessageChannel();

// postMessage() only writes the value, because nothing reads the messages of port2.
function canWrite(value) {
    try {
        port1.postMessage(value);

        return true;
    } catch {
        return false;
    }
}

try {
    for (const [ kind, wrap ] of Object.entries(kinds)) {
        const nested = [ 1 ];

        for (let depth = 1; depth <= TOO_DEEP; depth++) {
            nested.push(wrap(nested[depth - 1]));
        }

        assert.throws(() => structuredClone(nested[TOO_DEEP]), { name: 'RangeError' }, `${kind}, ${TOO_DEEP} levels`);

        let deepest = 1;
        let tooDeep = TOO_DEEP;

        while (tooDeep - deepest > 100) {
            const depth = (deepest + tooDeep) >> 1;

            if (canWrite(nested[depth])) {
                deepest = depth;
            } else {
                tooDeep = depth;
            }
        }

        for (const share of [ 1, 0.95, 0.9, 0.7, 0.5, 0.3 ]) {
            const depth = Math.floor(deepest * share);

            try {
                structuredClone(nested[depth]);
            } catch (error) {
                assert.eq(error.name, 'RangeError', `${kind}, ${depth} levels, up to ${deepest} can be written`);
            }
        }

        structuredClone(nested[100]);
    }
} finally {
    port1.close();
    port2.close();
}

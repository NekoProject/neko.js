import assert from 'neko:assert';

const symbols = [ Symbol('local'), Symbol(), Symbol.for('registered'), Symbol.iterator ];
const places = {
    'the value itself': symbol => symbol,
    'array': symbol => [ symbol ],
    'array with holes': symbol => [ , symbol ],
    'property of an array': symbol => Object.assign([ 1 ], { symbol }),
    'nested object': symbol => ({ a: { symbol } }),
    'getter': symbol => ({
        get a() {
            return symbol;
        }
    }),
    'key of a Map': symbol => new Map([ [ symbol, 1 ] ]),
    'value of a Map': symbol => new Map([ [ 1, symbol ] ]),
    'Set': symbol => new Set([ symbol ]),
    'cause of an error': symbol => new Error('oops', { cause: symbol }),
    'Symbol object': symbol => Object(symbol),
};

for (const [ place, make ] of Object.entries(places)) {
    for (const symbol of symbols) {
        const buffer = new ArrayBuffer(8);
        const isDataCloneError = e => e instanceof DOMException && e.name === 'DataCloneError';

        assert.throws(() => structuredClone(make(symbol)), isDataCloneError, `${place}: ${String(symbol)}`);
        assert.throws(
            () => structuredClone(make(symbol), { transfer: [ buffer ] }),
            isDataCloneError,
            `${place}, with a transfer list: ${String(symbol)}`
        );
        assert.eq(buffer.detached, false, `${place}: the buffer is not transferred`);
    }
}

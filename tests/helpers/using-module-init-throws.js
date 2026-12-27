using a = {
    [Symbol.dispose]() {
        try {
            read();
        } catch (e) {
            globalThis.log.push(`dispose a: ${e.name}`);
        }
    }
};
using b = (() => { throw new Error('no resource'); })();

function read() {
    return [ a, b ];
}

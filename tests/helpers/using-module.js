export const log = [];

function resource(name) {
    return { name, [Symbol.dispose]() { log.push(`dispose ${name}`); } };
}

using a = resource('a');
using b = resource('b'), nothing = null;
await using c = resource('c');

log.push(`body ${names()}`);

function names() {
    return [ c, b, a ].map(r => r.name).join(' ');
}

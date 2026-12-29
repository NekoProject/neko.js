import assert from 'neko:assert';
import path from 'neko:path';

import { withRepl } from './helpers/terminal.js';

// A command can throw what can't be converted to a string, or not even inspected. The session goes on.
await withRepl(async (repl, home) => {
    const commands = [
        [ 'throw Object.create(null)', 'Throw: {}' ],
        [ 'await Promise.reject(Object.create(null))', 'Throw: {}' ],
        [ 'throw { a: 1, toString() { throw 2; } }', 'Throw: { a: 1' ],
        [ 'throw new Proxy({}, { get() { throw 1; }, getPrototypeOf() { throw 1; } })', 'Throw: (' ],
        [ 'throw Object.defineProperty(new Error(), "stack", { get() { throw 1; } })', 'Throw: (' ],
        // These can be converted to a string.
        [ 'throw "a " + "string"', 'Throw: a string' ],
        [ 'throw Symbol("a " + "symbol")', 'Throw: Symbol(a symbol)' ],
        [ 'throw new TypeError("an " + "error")', 'TypeError: an error\n    at ' ],
    ];

    for (const [ command, shown ] of commands) {
        await repl.type(`${command}\r`);
        await repl.waitFor(`\n${shown}`);
        await repl.waitFor('\n> ');
    }

    for (const [ thrown, shown ] of [ [ 'Object.create(null)', '{}' ], [ 'Symbol("s")', 'Symbol(s)' ] ]) {
        await neko.writeFile(path.join(home, 'throws.js'), new TextEncoder().encode(`throw ${thrown};`));
        await repl.type(`.load ${path.join(home, 'throws.js')}\r`);
        await repl.waitFor(`\n${shown}\n> `);
    }

    await repl.type('.quit\r');
    assert.eq(await repl.wait(), 0);
});

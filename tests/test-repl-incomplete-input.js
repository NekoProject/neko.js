import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';


// Each has the lines to type and what the REPL prints after the last one.
const complete = [
    [ [ 'const π = 4; π / 2' ], '2' ],
    [ [ 'const 𝒜 = 6; 𝒜 / 2' ], '3' ],
    [ [ '/[]/.test("a")' ], 'false' ],
    [ [ '/[[]]/v.test("a")' ], 'false' ],
    [ [ '/[/]/.test("/")' ], 'true' ],
];

const continued = [
    [ [ '1 +', '2' ], '3' ],
    [ [ 'if (1)', '2' ], '2' ],
    [ [ 'π / // comment', '4' ], '1' ],
    [ [ 'a = [ 1,', '2 ].length' ], '2' ],
    [ [ '/* comment', '*/ 7' ], '7' ],
    [ [ '`a ${1 +', '1} b`' ], "'a 2 b'" ],
    [ [ '`a', '', 'b`' ], "'a\\n\\nb'" ],
    [ [ '"abc\\', 'def"' ], "'abcdef'" ],
];

const wrong = [
    [ [ 'foo(]' ], 'SyntaxError: ' ],
    [ [ '1 }' ], 'SyntaxError: ' ],
    [ [ '"abc' ], 'SyntaxError: ' ],
    [ [ '/abc' ], 'SyntaxError: ' ],
    [ [ '"abc\\', 'def' ], 'SyntaxError: ' ],
    // Not an error of the parser that reads the input.
    [ [ 'eval("{")' ], 'SyntaxError: ' ],
];

async function enter(repl, [ lines, output ]) {
    for (const line of lines.slice(0, -1)) {
        await repl.type(`${line}\r`);
        await repl.waitFor(`${line}\n`);
        await repl.waitFor('  ... ');
    }

    await repl.type(`${lines.at(-1)}\r`);
    await repl.waitFor(`${lines.at(-1)}\n${output}`);
    await repl.waitFor('\n> ');
}

await withRepl(async repl => {
    for (const input of [ ...complete, ...continued, ...wrong ]) {
        await enter(repl, input);
    }

    // The program may change what the stack of an error looks like.
    await enter(repl, [ [ 'Error.prepareStackTrace = () => 1; Error.stackTraceLimit = 0' ], '0' ]);
    await enter(repl, [ [ '2 +', '3' ], '5' ]);
    await enter(repl, [ [ 'Error.stackTraceLimit' ], '0' ]);
    await enter(repl, [ [ 'typeof Error.prepareStackTrace' ], "'function'" ]);

    await repl.type('\x04');
    assert.eq(await repl.wait(), 0);
});

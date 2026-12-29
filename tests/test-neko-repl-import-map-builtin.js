// An import map for a builtin module applies to what is typed into the REPL, not to what the REPL itself imports.

import assert from 'neko:assert';
import path from 'neko:path';

import { canUseTerminal, TerminalProcess } from './helpers/terminal.js';
import { withFiles } from './helpers/with-files.js';


if (canUseTerminal && !neko.env.TJS_GC_STRESS) {
    await withFiles({
        'mapped.js': 'export default \'mapped\';',
        'preload.js': 'neko.setImportMap({ imports: { \'tjs:path\': \'./mapped.js\' } }, import.meta.dirname);',
    }, async dir => {
        const repl = new TerminalProcess([ '--preload', path.join(dir, 'preload.js') ], { env: { NEKO_HOME: dir } });

        await repl.waitFor('\n> ');
        await repl.type('(await import("tjs:path")).default\r');
        await repl.waitFor('\n\'mapped\'\n> ');
        await repl.type('.quit\r');
        assert.eq(await repl.wait(), 0);
    });
}

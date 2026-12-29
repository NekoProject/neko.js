// A terminal in raw mode is usable again when SIGINT or SIGTERM ends neko, like in Node.js.
import assert from 'neko:assert';

import { TerminalProcess, canUseTerminal } from './helpers/terminal.js';


async function check(signal) {
    const child = `
        neko.stdin.setRawMode(true);
        neko.kill(neko.pid, '${signal}');
        setTimeout(() => {}, 5000);
    `;
    const proc = new TerminalProcess([ 'eval', `
        const { term_signal } = await neko.spawn([ neko.exePath, 'eval', ${JSON.stringify(child)} ]).wait();

        console.log(term_signal);
        await neko.spawn([ 'stty', '-a' ]).wait();
    ` ]);

    assert.eq(await proc.wait(), 0);

    const [ endedBy, ...settings ] = proc.output.split(/[\s;]+/);

    assert.eq(endedBy, signal);
    assert.ok(settings.includes('echo') && settings.includes('icanon'), `${signal} left ${proc.output}`);
}

if (canUseTerminal) {
    await Promise.all([ check('SIGINT'), check('SIGTERM') ]);
}

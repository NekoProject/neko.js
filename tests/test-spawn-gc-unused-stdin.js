// Nothing refers to the stdin of the child here. The child saw its end as soon as the GC ran, although
// the program had not closed it (NJS-550).
import assert from 'neko:assert';

const code = `
    const ended = neko.stdin.getReader().read().then(() => 'ended');
    const open = new Promise(resolve => setTimeout(resolve, 300, 'open'));

    console.log(await Promise.race([ ended, open ]));
    neko.exit();
`;
const output = neko.spawn([ neko.exePath, 'eval', code ], { stdin: 'pipe', stdout: 'pipe' }).stdout.text();
const collect = setInterval(() => neko.engine.gc.run(), 5);

assert.eq((await output).trim(), 'open');
clearInterval(collect);

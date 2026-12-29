// The report of an uncaught error was lost if the pipe behind neko.stderr was full.
import assert from 'neko:assert';


const size = 1_000_000;
const proc = neko.spawn([ neko.exePath, 'eval', `
    neko.stderr.isTerminal;
    console.error('x'.repeat(${size}));
    throw new Error('thrown at the end');
` ], { stderr: 'pipe' });

// Until the pipe is full.
await new Promise(resolve => setTimeout(resolve, 200));

const output = await proc.stderr.text();

assert.eq(output.indexOf('\n'), size, 'everything before the error arrives');
assert.ok(output.slice(size).includes('Error: thrown at the end'), 'the error arrives');
assert.eq((await proc.wait()).exit_status, 1);

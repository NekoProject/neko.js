// What console.log() prints while neko.stdout is still writing a chunk comes after that chunk, like in
// Node, and not in the middle of it.
import assert from 'neko:assert';


const size = 1_000_000;

async function check(stream, log) {
    const proc = neko.spawn([ neko.exePath, 'eval', `
        const writer = neko.${stream}.getWriter();
        const written = writer.write(new TextEncoder().encode('x'.repeat(${size})));

        // By then, the program that reads the pipe has made room in it.
        setTimeout(() => console.${log}('one'), 50);
        const last = new Promise(resolve => setTimeout(() => resolve(console.${log}('two')), 250));

        await Promise.all([ written, last ]);
        console.${log}('three');
    ` ], { [stream]: 'pipe' });
    const reader = proc[stream].getReader();
    const decoder = new TextDecoder();
    let output = '';

    // Read slowly at first, so that the chunk is still being written when the timers fire.
    for (let reads = 0; ; reads++) {
        const { value, done } = await reader.read();

        if (done) {
            break;
        }

        output += decoder.decode(value, { stream: true });

        if (reads < 4) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }

    assert.eq(output.slice(0, size).search(/[^x]/), -1, 'nothing is in the middle of the chunk');
    assert.eq(output.slice(size), 'one\ntwo\nthree\n');
    assert.eq((await proc.wait()).exit_status, 0);
}

// On Windows, a write to a pipe has finished when write() returns.
if (navigator.userAgentData.platform !== 'Windows') {
    await Promise.all([ check('stdout', 'log'), check('stderr', 'error') ]);
}

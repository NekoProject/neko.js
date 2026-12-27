// Nothing follows the end of a request on its stream. If the response came while others were
// read, an empty DATA frame did, for which a server ends the connection with every request on it.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';

const AT_ONCE = 3;
const ROUNDS = neko.env.TJS_GC_STRESS ? 2 : 100; // it took 25 at most

const { signal, done } = deadline(30000);

// In a process of its own, or it would only answer when the client has nothing else to do.
const server = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'h2-large-answers.js') ], {
    stdout: 'pipe',
});
const { value } = await server.stdout.getReader().read();
const url = new TextDecoder().decode(value).trim();

try {
    for (let i = 0; i < ROUNDS; i++) {
        const answers = await Promise.all(Array.from({ length: AT_ONCE },
            async () => (await fetch(url, { allowInsecure: true, signal })).text()));

        for (const answer of answers) {
            assert.eq(answer.split(' ')[1], '0', `DATA frames after the end of a request, round ${i}`);
        }
    }
} finally {
    server.kill();
}

done();

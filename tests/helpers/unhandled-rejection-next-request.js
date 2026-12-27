import path from 'tjs:path';

const file = path.join(import.meta.dirname, 'unhandled-rejection-next-request.js');
const requests = {
    stat: () => tjs.stat(file),
    readFile: () => tjs.readFile(file),
    lookup: () => tjs.lookup('localhost'),
    digest: () => crypto.subtle.digest('SHA-256', new Uint8Array(1)),
};
const request = requests[tjs.args[3]];
let first = true;

async function run() {
    await request();

    if (first) {
        first = false;

        throw new Error('first-request-throws');
    }

    tjs.exit(0);
}

run();
run();
run();

const t = performance.now();

// Long enough for all of them to complete before the loop looks.
while (performance.now() - t < 100) {
    // Busy wait.
}

/* global tjs */

import pathModule from 'tjs:internal/path';

import { buildSkipFilter } from './skip.js';

const verbose = Boolean(tjs.env.VERBOSE_TESTS);
const TIMEOUT = Number(fromEnv('TEST_TIMEOUT')?.value) || 30 * 1000;
// How long a test that ran into the timeout has to deliver the output that was still on its way.
const LAST_OUTPUT_TIMEOUT = 200;

const colors = {
    none:    '\x1b[0m',
    black:   '\x1b[30m',
    red:     '\x1b[31m',
    green:   '\x1b[32m',
    yellow:  '\x1b[33m',
    blue:    '\x1b[34m',
    magenta: '\x1b[35m',
    cyan:    '\x1b[36m',
    white:   '\x1b[37m',
    gray:    '\x1b[30;1m',
    grey:    '\x1b[30;1m',
    bright_red:     '\x1b[31;1m',
    bright_green:   '\x1b[32;1m',
    bright_yellow:  '\x1b[33;1m',
    bright_blue:    '\x1b[34;1m',
    bright_magenta: '\x1b[35;1m',
    bright_cyan:    '\x1b[36;1m',
    bright_white:   '\x1b[37;1m',
};


// CI systems pass an empty value for a variable that isn't defined, so it counts as not set.
function fromEnv(name) {
    const key = [ `NEKO_${name}`, `TJS_${name}` ].find(key => tjs.env[key]);

    return key && { key, value: tjs.env[key] };
}

function getConcurrency() {
    const setting = fromEnv('TEST_CONCURRENCY');

    if (!setting) {
        return navigator.hardwareConcurrency;
    }

    const concurrency = Number(setting.value);

    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw `${setting.key} must be a positive integer, not "${setting.value}"`;
    }

    return concurrency;
}

function sleep(ms) {
    const { promise, resolve } = Promise.withResolvers();
    const timer = setTimeout(resolve, ms);

    return { promise, cancel: () => clearTimeout(timer) };
}

class Output {
    #reader;
    #text = '';

    constructor(stream) {
        this.#reader = stream.getReader();
        this.finished = this.#read();
    }

    get text() {
        return this.#text;
    }

    async #read() {
        const decoder = new TextDecoder();

        try {
            while (true) {
                const { done, value } = await this.#reader.read();

                if (done) {
                    break;
                }

                this.#text += decoder.decode(value, { stream: true });
            }
        } catch (_) {
            // The result only depends on how the process ended.
        }

        this.#text += decoder.decode();
    }

    async cancel() {
        try {
            await this.#reader.cancel();
        } catch (_) {
            // Reading has failed before, and that closed the stream.
        }
    }
}

class Test {
    constructor(fileName) {
        this._fileName = fileName;
    }

    async run() {
        const proc = tjs.spawn([ tjs.exePath, 'run', this._fileName ], { stdout: 'pipe', stderr: 'pipe' });
        const outputs = [ new Output(proc.stdout), new Output(proc.stderr) ];
        const outputEnd = Promise.all(outputs.map(output => output.finished));
        let status = null;
        const exit = proc.wait().then(result => {
            status = result;
        });

        // A process that the test started can hold the pipes open after the test itself has ended.
        const timeLimit = sleep(TIMEOUT);
        const timeout = await Promise.race([
            Promise.all([ exit, outputEnd ]).then(() => false),
            timeLimit.promise.then(() => true)
        ]);

        timeLimit.cancel();

        const leftProcesses = timeout && status !== null;

        if (timeout) {
            if (status === null) {
                proc.kill('SIGKILL');
                await exit;
            }

            const lastOutput = sleep(LAST_OUTPUT_TIMEOUT);

            await Promise.race([ outputEnd, lastOutput.promise ]);
            lastOutput.cancel();
            await Promise.all(outputs.map(output => output.cancel()));
            await outputEnd;
        }

        return {
            name: pathModule.basename(this._fileName),
            failed: timeout || status.exit_status !== 0 || status.term_signal !== null,
            status,
            stdout: outputs[0].text,
            stderr: outputs[1].text,
            timeout,
            leftProcesses
        };
    }
}

function printResult(result) {
    // eslint-disable-next-line no-nested-ternary
    const status = result.timeout ? colors.yellow+'TIMEOUT' : (result.failed ? colors.red+'FAIL' : colors.green+'OK');

    console.log(`${result.name.padEnd(40, ' ')} ${status+colors.none}`);

    if (result.failed || verbose) {
        console.log('status:');
        console.log(result.status);

        if (result.leftProcesses) {
            console.log('The test has ended, but a process that it started still holds its output open.');
        }

        if (result.stdout) {
            console.log('stdout:');
            console.log(result.stdout);
        }

        if (result.stderr) {
            console.log('stderr:');
            console.log(result.stderr);
        }
    }
}

export async function runTests(d) {
    const testConcurrency = getConcurrency();
    const dir = await tjs.realPath(d || tjs.cwd);
    const shouldSkip = await buildSkipFilter(dir);
    const dirIter = await tjs.readDir(dir);
    const tests = [];

    for await (const item of dirIter) {
        const { name } = item;

        if (!name.startsWith('test-') || !name.endsWith('.js')) {
            continue;
        }

        if (shouldSkip(name)) {
            console.log(`${name.padEnd(40, ' ')} ${colors.grey}SKIP${colors.none}`);
            continue;
        }

        tests.push(new Test(pathModule.join(dir, name)));
    }

    let failed = false;
    const running = new Set();

    while (true) {
        if (tests.length === 0 && running.size === 0) {
            break;
        }

        const n = testConcurrency - running.size;
        const willRun = tests.splice(0, n);

        for (const test of willRun) {
            const p = test.run().then(r => {
                running.delete(p);

                return r;
            });

            running.add(p);
        }

        const result = await Promise.race(running);

        printResult(result);

        if (result.failed) {
            failed = true;
        }
    }

    // Not the number of failures: only the low 8 bits of an exit code arrive, so 256 would be 0.
    tjs.exit(failed ? 1 : 0);
}

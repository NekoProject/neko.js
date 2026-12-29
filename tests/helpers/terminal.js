import path from 'neko:path';


async function hasPython() {
    if (navigator.userAgentData.platform === 'Windows') {
        return false;
    }

    try {
        return (await neko.spawn([ 'python3', '--version' ], { stdout: 'ignore' }).wait()).exit_status === 0;
    } catch {
        return false;
    }
}

/**
 * Whether TerminalProcess works here. Python opens the terminal, and can't do that on Windows.
 */
export const canUseTerminal = await hasPython();

if (!canUseTerminal) {
    console.log('Skipping what needs a terminal, which needs python3 and does not work on Windows');
}

/**
 * Runs neko on a terminal of its own, which has 80 columns at first.
 */
export class TerminalProcess {
    #proc;
    #writer;
    #output = '';
    #position = 0;
    #ended = false;
    #changed = Promise.withResolvers();
    #reading;
    #timedOut = false;
    #timer;

    /**
     * A slow terminal reads the output so late that a short program has ended by then.
     */
    constructor(args, { env, slow = false } = {}) {
        const script = path.join(import.meta.dirname, 'terminal.py');

        this.#proc = neko.spawn([ 'python3', script, ...(slow ? [ '--slow' ] : []), neko.exePath, ...args ], {
            env: { ...neko.env, TERM: 'xterm', NO_COLOR: '1', ...env },
            stdin: 'pipe',
            stdout: 'pipe',
        });
        this.#writer = this.#proc.stdin.getWriter();
        this.#reading = this.#readOutput();

        // Shorter than the limit of the test runner, which would not show the output.
        this.#timer = setTimeout(() => {
            this.#timedOut = true;
            this.#proc.kill('SIGKILL');
            this.#change();
        }, neko.env.TJS_GC_STRESS ? 100_000 : 20_000);
    }

    #change() {
        this.#changed.resolve();
        this.#changed = Promise.withResolvers();
    }

    async #readOutput() {
        const decoder = new TextDecoder();

        for await (const chunk of this.#proc.stdout) {
            this.#output += decoder.decode(chunk, { stream: true });
            this.#change();
        }

        this.#ended = true;
        this.#change();
    }

    /**
     * What was on the terminal so far, without the sequences that move the cursor or erase.
     */
    get output() {
        // eslint-disable-next-line no-control-regex
        return this.#output.replace(/\x1b\[[\d;?]*[A-Za-z]| \x08/g, '').replaceAll('\r\n', '\n');
    }

    /**
     * Waits until text appears after what the previous call waited for.
     */
    async waitFor(text) {
        let index;

        while ((index = this.output.indexOf(text, this.#position)) === -1) {
            if (this.#ended || this.#timedOut) {
                throw new Error(`${JSON.stringify(text)} did not appear in ${JSON.stringify(this.output)}`);
            }

            await this.#changed.promise;
        }

        this.#position = index + text.length;
    }

    async type(keys) {
        await this.#writer.write(new TextEncoder().encode(keys));
    }

    async resize(columns) {
        await this.type(`\x1b[8;24;${columns}t`);
    }

    /**
     * Closes the terminal, like closing the window of a terminal emulator.
     */
    async hangUp() {
        await this.#writer.close();
    }

    /**
     * Waits until the process ends by itself, and returns its exit code.
     */
    async wait() {
        const [ { exit_status } ] = await Promise.all([ this.#proc.wait(), this.#reading ]);

        clearTimeout(this.#timer);

        if (this.#timedOut) {
            throw new Error(`still running after ${JSON.stringify(this.output)}`);
        }

        return exit_status;
    }
}

/**
 * Starts a REPL with a home directory of its own and passes it to callback once it has a prompt.
 * Not under GC stress, where each command takes seconds.
 */
export async function withRepl(callback, { prepareHome } = {}) {
    if (!canUseTerminal || neko.env.TJS_GC_STRESS) {
        return;
    }

    const home = await neko.makeTempDir('test-repl-XXXXXX');

    try {
        await prepareHome?.(home);

        const repl = new TerminalProcess([], { env: { NEKO_HOME: home } });

        await repl.waitFor('\n> ');
        await callback(repl, home);
    } finally {
        await neko.remove(home);
    }
}

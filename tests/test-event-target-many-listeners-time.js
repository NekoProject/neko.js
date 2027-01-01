import assert from 'neko:assert';

if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

// The time for thousands of listeners grows with their number, not with its square.
const FEW = 500;
const MANY = 8 * FEW;
const LIMIT = 30;

const functions = count => Array.from({ length: count }, () => () => {});

// Each prepares a target and returns what is measured.
const cases = {
    'adding': count => {
        const target = new EventTarget();
        const listeners = functions(count);

        return () => listeners.forEach(listener => target.addEventListener('x', listener));
    },
    'adding after onabort was set': count => {
        const { signal } = new AbortController();
        const listeners = functions(count);

        return () => listeners.forEach((listener, i) => {
            signal.addEventListener('abort', listener);

            // When there are as many as are searched one by one.
            if (i === 31) {
                signal.onabort = () => {};
            }
        });
    },
    'removing from the end': count => {
        const target = new EventTarget();
        const listeners = functions(count);

        listeners.forEach(listener => target.addEventListener('x', listener));

        return () => listeners.toReversed().forEach(listener => target.removeEventListener('x', listener));
    },
    'removing with a signal': count => {
        const target = new EventTarget();
        const controller = new AbortController();

        functions(count).forEach(listener => target.addEventListener('x', listener));
        functions(count).forEach(listener => target.addEventListener('x', listener, { signal: controller.signal }));

        return () => {
            controller.abort();
            // Without this, the target would be gone before.
            target.dispatchEvent(new Event('x'));
        };
    },
};

function measure(prepare, count) {
    const run = prepare(count);
    const start = performance.now();

    run();

    return performance.now() - start;
}

for (const [ name, prepare ] of Object.entries(cases)) {
    let few = Infinity;
    let many = Infinity;

    for (let round = 0; round < 10; round++) {
        few = Math.min(few, measure(prepare, FEW));
    }

    // Other programs can interrupt any round, but hardly all of them.
    for (let round = 0; round < 10 && many >= LIMIT * few; round++) {
        many = Math.min(many, measure(prepare, MANY));
    }

    // 8 to 12 times as much is usual. With a search through the list it was over 50.
    assert.ok(many < LIMIT * few, `${name}: ${few} ms for ${FEW} listeners, ${many} ms for ${MANY}`);
}

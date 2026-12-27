// The time that synchronous code takes does not count towards a timer that is set after it,
// nor towards the next run of an interval that had to wait for that code. It does count
// towards the next run of an interval whose own callback takes it.
import assert from 'neko:assert';

const BUSY = 150;
const DELAY = 100;

function block(ms = BUSY) {
    const end = performance.now() + ms;

    while (performance.now() < end) { /* block */ }
}

// The loop's clock has whole milliseconds.
const least = DELAY - 1;

for (const set of [ setTimeout, (f, ms) => {
    const id = setInterval(() => {
        clearInterval(id);
        f();
    }, ms);
} ]) {
    const { promise, resolve } = Promise.withResolvers();

    setTimeout(() => {
        block();
        const start = performance.now();

        set(() => resolve(performance.now() - start), DELAY);
    }, 1);

    const waited = await promise;

    assert.ok(waited >= least, `waited ${waited} ms`);
}

{
    const { promise, resolve } = Promise.withResolvers();
    const runs = [];

    // Due in the same loop iteration as the first run of the interval, and before it.
    setTimeout(() => block(), DELAY);
    const id = setInterval(() => {
        if (runs.push(performance.now()) === 2) {
            clearInterval(id);
            resolve();
        }
    }, DELAY);

    await promise;
    assert.ok(runs[1] - runs[0] >= least, `the interval ran again after ${runs[1] - runs[0]} ms`);
}

{
    const { promise, resolve } = Promise.withResolvers();

    setTimeout(() => {
        block();
        const start = performance.now();

        AbortSignal.timeout(DELAY).onabort = () => resolve(performance.now() - start);
        // Keeps the program running, which AbortSignal.timeout() does not.
        setTimeout(() => {}, 1000);
    }, 1);

    const waited = await promise;

    assert.ok(waited >= least, `AbortSignal.timeout() waited ${waited} ms`);
}

{
    const { promise, resolve } = Promise.withResolvers();
    let end;

    const id = setInterval(() => {
        if (end !== undefined) {
            clearInterval(id);
            resolve(performance.now() - end);

            return;
        }

        block(400);
        end = performance.now();
    }, 300);

    const late = await promise;

    assert.ok(late < 150, `an interval that is due again by then ran ${late} ms after the block`);
}

import assert from 'neko:assert';

if (navigator.userAgentData.platform === 'Windows') {
    // A process cannot send itself a signal there that its listeners receive.
    neko.exit(0);
}

const SIGNAL = 'SIGUSR1';
// Ends the test when a signal calls listeners again and again.
const TOO_MANY = 10;
let calls = [];

function record(name) {
    calls.push(name);
    assert.ok(calls.length < TOO_MANY, `one signal called ${calls}`);
}

// Sends the signal, and returns the names of the listeners it called.
async function send() {
    calls = [];
    neko.kill(neko.pid, SIGNAL);

    // A timer never runs between two listeners of a signal, so one call means that all were made.
    while (calls.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 1));
    }

    return calls;
}

const add = listener => neko.addSignalListener(SIGNAL, listener);
const remove = listener => neko.removeSignalListener(SIGNAL, listener);

const fixed = () => record('fixed');
const other = () => record('other');

// A listener that removes itself and adds itself again is called once for each signal.
const again = () => {
    record('again');
    remove(again);
    add(again);
};

add(fixed);
add(again);
assert.eq(await send(), [ 'fixed', 'again' ]);
assert.eq(await send(), [ 'fixed', 'again' ]);

// Also when it is the only one, so that removing it stops listening for the signal.
remove(fixed);
assert.eq(await send(), [ 'again' ]);
assert.eq(await send(), [ 'again' ]);
remove(again);

// A listener that another one adds is called from the next signal on.
const adder = () => {
    record('adder');
    add(other);
};

add(adder);
assert.eq(await send(), [ 'adder' ]);
assert.eq(await send(), [ 'adder', 'other' ]);
remove(adder);
remove(other);

// One that another one removes is not called any more, not even for the current signal.
const remover = () => {
    record('remover');
    remove(other);
};

add(remover);
add(other);
assert.eq(await send(), [ 'remover' ]);
remove(remover);

// Unless it was added again before its turn. It is still called only once.
const replacer = () => {
    record('replacer');
    remove(other);
    add(other);
};

add(replacer);
add(other);
assert.eq(await send(), [ 'replacer', 'other' ]);
assert.eq(await send(), [ 'replacer', 'other' ]);

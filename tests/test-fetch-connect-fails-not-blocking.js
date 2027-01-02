import assert from 'neko:assert';

// Asking Windows why a connection failed can take until the next tick of the system clock, up to 16 ms, and the event
// loop would stand still for that long with each of them. That does not happen every time, and a machine that is busy
// with something else can delay any round, so the median of the rounds counts.
const kConnections = 100;
const kRounds = 7;
const kLimit = 300;

if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const times = [];

for (let round = 0; round < kRounds; round++) {
    const start = performance.now();
    // The system refuses a TCP connection to the broadcast address at once.
    const errors = Promise.all(Array.from({ length: kConnections }, () => fetch('http://255.255.255.255/').catch(e => e)));

    await new Promise(resolve => setTimeout(resolve, 0));
    times.push(performance.now() - start);
    assert.ok((await errors).every(e => e instanceof TypeError), 'every request fails');
}

const median = times.sort((a, b) => a - b)[kRounds >> 1];

assert.ok(median < kLimit, `${kConnections} connections that fail took ${Math.round(median)} ms`);

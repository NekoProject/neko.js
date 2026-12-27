import assert from 'neko:assert';

// AbortSignal.any() reads its argument once, during the call.
function* generate(signal) {
    yield signal;
}

const makers = {
    array: signal => [ signal ],
    set: signal => new Set([ signal ]),
    'iterator of a map': signal => new Map([ [ 'key', signal ] ]).values(),
    generator: signal => generate(signal),
};

for (const [ name, make ] of Object.entries(makers)) {
    const controller = new AbortController();
    const signal = AbortSignal.any(make(controller.signal));
    let events = 0;

    signal.addEventListener('abort', () => events++);
    assert.eq(signal.aborted, false, `${name}: not aborted yet`);
    controller.abort('stop');
    assert.eq([ signal.aborted, signal.reason, events ], [ true, 'stop', 1 ], `${name}: aborted`);
    assert.eq(AbortSignal.any(make(controller.signal)).reason, 'stop', `${name}: aborted before`);
}

// Changing the array afterwards has no effect.
{
    const kept = new AbortController();
    const added = new AbortController();
    const signals = [ kept.signal ];
    const signal = AbortSignal.any(signals);

    signals[0] = added.signal;
    added.abort('added');
    assert.eq(signal.aborted, false, 'a signal put into the array later does not count');
    kept.abort('kept');
    assert.eq(signal.reason, 'kept', 'a signal taken out of the array still does');
}

// Anything else than signals is refused, also behind a signal that has been aborted.
const notSignals = [
    undefined, null, {}, 1, 'text', [ null ], [ {} ], [ { aborted: true } ], [ new EventTarget() ],
    [ AbortSignal.abort(), {} ],
];

for (const value of notSignals) {
    assert.throws(() => AbortSignal.any(value), TypeError);
}

assert.eq(AbortSignal.any([]).aborted, false, 'no signals at all are fine');

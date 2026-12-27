import assert from 'neko:assert';

// A listener which an earlier one removes is not called any more, not even if the
// earlier one removes itself first.
for (const removeItself of [ false, true ]) {
    const target = new EventTarget();
    const log = [];
    const second = () => log.push('second');
    const first = () => {
        log.push('first');

        if (removeItself) {
            target.removeEventListener('x', first);
        }

        target.removeEventListener('x', second);
    };

    target.addEventListener('x', first);
    target.addEventListener('x', second);
    target.addEventListener('x', () => log.push('third'));
    target.dispatchEvent(new Event('x'));
    assert.eq(log, [ 'first', 'third' ], `removeItself: ${removeItself}`);
}

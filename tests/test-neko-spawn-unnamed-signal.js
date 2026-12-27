// A child can be terminated by a signal that has no name, such as a real-time signal.

import assert from 'neko:assert';

if (navigator.userAgentData.platform === 'Linux') {
    const status = await neko.spawn([ 'sh', '-c', 'kill -40 $$' ]).wait();

    assert.eq(status.term_signal, 'SIG40');
}

// Over HTTP/3, a request that has timed out can wait a while for the server to acknowledge it
// before it is closed. A redirect that comes in this time is not followed any more, which would
// make the request time out again.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';

// XMLHttpRequest has no allowInsecure, so run it in a child that trusts the fixture CA.
const ca = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const helper = path.join(import.meta.dirname, 'helpers', 'xhr-h3-timeout-redirect.js');
const proc = neko.spawn([ neko.exePath, '--tls-ca', ca, 'run', helper ], { stdout: 'pipe', stderr: 'pipe' });
const { signal, done } = deadline(10000);

signal.onabort = () => proc.kill('SIGKILL');

const [ stdout, stderr ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

done();

assert.eq(stderr, '', 'no errors');
assert.eq(stdout, 'timeout\n', 'events');

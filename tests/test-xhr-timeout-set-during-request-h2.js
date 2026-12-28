// Over HTTP/2, a timeout that is set while the request is under way ends that request, and
// leaves the others on the connection alone.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';

// XMLHttpRequest has no allowInsecure, so run it in a child that trusts the fixture CA.
const ca = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const helper = path.join(import.meta.dirname, 'helpers', 'xhr-h2-timeout.js');
const proc = neko.spawn([ neko.exePath, '--tls-ca', ca, 'run', helper ], { stdout: 'pipe', stderr: 'pipe' });
const { signal, done } = deadline(10000);

signal.onabort = () => proc.kill('SIGKILL');

const [ stdout, stderr ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

done();

assert.eq(stderr, '', 'no errors');
assert.eq(stdout, 'timeout\ntimeout\nload version 2\n', 'how the requests ended');

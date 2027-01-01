// An XMLHttpRequest over HTTP/3 that has timed out is cancelled at once, also if the server has not
// acknowledged it yet. An answer that came before that used to end the connection, and the other
// requests on it failed 3 s later.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';

// XMLHttpRequest has no allowInsecure, so run it in a child that trusts the fixture CA.
const ca = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const helper = path.join(import.meta.dirname, 'helpers', 'xhr-h3-timeout-others.js');
const proc = neko.spawn([ neko.exePath, '--tls-ca', ca, 'run', helper ], { stdout: 'pipe', stderr: 'pipe' });
const { signal, done } = deadline(15000);

signal.onabort = () => proc.kill('SIGKILL');

const [ stdout, stderr ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

done();

assert.eq(stderr, '', 'no errors');
assert.eq(stdout.trim().split('\n'), [
    'server: GET /first, GET /waiting, GET /endless, GET /late, POST /late, GET /next',
    'endless answer cancelled: yes',
    'GET /first: load /first',
    'GET /waiting: load /waiting',
    'GET /endless: timeout',
    'GET /late: timeout',
    'POST /late: timeout',
    'GET /next: load /next',
    'connections: 1',
], 'requests and events');

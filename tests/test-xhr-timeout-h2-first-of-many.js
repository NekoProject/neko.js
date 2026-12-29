// Requests made at the same time wait for the connection of the first one, as they can share
// it if the server speaks HTTP/2. If that one times out before the connection is up, the
// others share another, and do not each make their own.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';

// XMLHttpRequest has no allowInsecure, so run it in a child that trusts the fixture CA.
const ca = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const helper = path.join(import.meta.dirname, 'helpers', 'xhr-h2-timeout-in-handshake.js');
const proc = neko.spawn([ neko.exePath, '--tls-ca', ca, 'run', helper ], { stdout: 'pipe', stderr: 'pipe' });
const { signal, done } = deadline(15000);

signal.onabort = () => proc.kill('SIGKILL');

const [ stdout, stderr ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

done();

assert.eq(stderr, '', 'no errors');
assert.eq(stdout, 'timeout\nok /0,ok /1,ok /2,ok /3,ok /4\n2 connections\n', 'how the requests ended');

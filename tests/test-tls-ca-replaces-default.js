import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// The certificates are signed by ca.pem, which is the default CA here. The helper's `ca` is another
// one, so whatever its type, falling back to the default shows as an accepted connection.
const { stdout, stderr } = await runProgram([
    neko.exePath,
    '--tls-ca', path.join(import.meta.dirname, 'fixtures', 'ca.pem'),
    'run', path.join(import.meta.dirname, 'helpers', 'tls-ca-replaces-default.js'),
]);

assert.ok(stdout, stderr);

const { 'not set': notSet, ...set } = JSON.parse(stdout);

assert.eq(notSet, [ 'accepted', 'accepted' ], 'the default CA applies without `ca`');

for (const [ name, [ client, server ] ] of Object.entries(set)) {
    assert.eq(client, 'rejected', `TLSSocket, ${name}`);
    assert.eq(server, 'rejected', `TLSServerSocket, ${name}`);
}

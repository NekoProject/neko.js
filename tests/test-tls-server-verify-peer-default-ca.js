import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// Without `ca`, client certificates are verified against the CAs that fetch trusts. The client's
// certificate is signed by ca.pem.
const helper = path.join(import.meta.dirname, 'helpers', 'tls-server-default-ca.js');
const caPath = path.join(import.meta.dirname, 'fixtures', 'ca.pem');

for (const [ args, expected ] of [ [ [ '--tls-ca', caPath ], 'accepted' ], [ [], 'rejected' ] ]) {
    const { stdout, stderr } = await runProgram([ neko.exePath, ...args, 'run', helper ]);

    assert.eq(stdout, expected, `${JSON.stringify(args)}: ${stderr}`);
}

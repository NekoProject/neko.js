import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


const { status, stderr } = await runProgram(
    [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'tls-ca-worker-echo.js') ],
    { env: { NODE_EXTRA_CA_CERTS: path.join(import.meta.dirname, 'fixtures', 'ca.pem') } }
);

assert.eq(status.exit_status, 0, `a Worker trusts NODE_EXTRA_CA_CERTS: ${stderr}`);

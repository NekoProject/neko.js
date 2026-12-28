import path from 'neko:path';

import { runProgram } from './run-program.js';


// Where scripts/ci-system-ca.sh left the certificates of the CAs it installed in the system.
const dir = neko.env.NEKO_TEST_SYSTEM_CA_DIR;

if (!dir) {
    console.log('Skipping what needs CAs installed in the system, see scripts/ci-system-ca.sh');
}

/**
 * What is printed when a server's certificate is refused because of its issuer.
 */
export const UNTRUSTED = 'The certificate is not correctly signed by the trusted CA';

/**
 * Path of the CA with that name.
 */
export function caPath(name) {
    return path.join(dir, `${name}-ca.pem`);
}

/**
 * Starts a server with a certificate issued by the CA with that name and passes it to callback.
 * Does nothing where these CAs are not installed.
 */
export async function withServer(name, callback, options) {
    if (!dir) {
        return;
    }

    const [ cert, key ] = await Promise.all([ `${name}-cert.pem`, 'server-key.pem' ].map(
        async file => new TextDecoder().decode(await neko.readFile(path.join(dir, file)))
    ));
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key },
        fetch: () => new Response('hello'),
        ...options,
    });

    try {
        await callback(server);
    } finally {
        await server.close();
    }
}

/**
 * Fetches from the server in a process of its own, since each reads the system's CAs only once.
 */
export function fetchText(server, env, helper = 'fetch-text.js') {
    return runProgram([ neko.exePath, 'run', path.join(import.meta.dirname, helper) ], {
        env: { FETCH_URL: `https://127.0.0.1:${server.port}/`, ...env },
    });
}

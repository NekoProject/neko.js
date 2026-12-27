import ca from '../fixtures/ca.pem' with { type: 'text' };
import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };


/**
 * Connects a TLSSocket to a new TLSServerSocket and returns 'accepted' if the server hands out the
 * connection, 'rejected' if the connection ends without that. The client's `opened` can't tell: in
 * TLS 1.3 it resolves before the server has checked the client's certificate.
 */
export async function tryConnect(serverOptions, clientOptions) {
    const server = new TLSServerSocket('127.0.0.1', { cert, key, ...serverOptions });
    const { readable, localPort } = await server.opened;
    const accepted = readable.getReader().read();

    const client = new TLSSocket('127.0.0.1', localPort, { ca, ...clientOptions });
    const ended = client.opened.then(({ readable }) => readable.getReader().read()).catch(() => {});

    await Promise.race([ accepted, ended ]);
    client.close();
    server.close();

    const { value: conn } = await accepted;

    conn?.close();

    return conn ? 'accepted' : 'rejected';
}

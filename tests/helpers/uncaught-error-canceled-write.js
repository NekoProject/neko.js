// The write is far above what a pipe buffers and its peer isn't reading, so it is
// still pending when the error stops the program.
import path from 'tjs:path';

const name = `tjs-uncaught-canceled-write-${tjs.pid}`;
const address = navigator.userAgentData.platform === 'Windows'
    ? `\\\\?\\pipe\\${name}`
    : path.join(tjs.tmpDir, `${name}.sock`);
const server = new PipeServerSocket(address);
const { readable, localAddress } = await server.opened;
const client = new PipeSocket(localAddress);
const { writable } = await client.opened;
const { value: conn } = await readable.getReader().read();

await conn.opened;

const settled = () => {
    console.log('write settled');
    tjs.exit(0);
};

writable.getWriter().write(new Uint8Array(8 << 20)).then(settled, settled);

setTimeout(() => {
    throw new Error('uncaught-with-write');
}, 10);

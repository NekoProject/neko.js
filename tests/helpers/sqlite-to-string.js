// Prints by how many MiB the RSS grew over 10000 calls of a statement's toString().
import { Database } from 'neko:sqlite';

async function rssKiB() {
    neko.engine.gc.run();

    const status = new TextDecoder().decode(await neko.readFile('/proc/self/status'));

    return parseInt(status.match(/^VmRSS:\s+(\d+)\s+kB/m)[1], 10);
}

const db = new Database();
const stmt = db.prepare(`SELECT 1 /* ${'a'.repeat(4096)} */`);

function toString(times) {
    for (let i = 0; i < times; i++) {
        stmt.toString();
    }
}

toString(1000);

const before = await rssKiB();

toString(10000);

console.log((await rssKiB() - before) / 1024);

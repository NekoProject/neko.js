// Prints by how many MiB the RSS grew over 20000 failures to open a database.
import path from 'neko:path';
import { Database } from 'neko:sqlite';

const missing = path.join(import.meta.dirname, 'nope.sqlite');

async function rssKiB() {
    const status = new TextDecoder().decode(await neko.readFile('/proc/self/status'));

    return parseInt(status.match(/^VmRSS:\s+(\d+)\s+kB/m)[1], 10);
}

function failToOpen(times) {
    for (let i = 0; i < times; i++) {
        let db;

        try {
            db = new Database(missing, { create: false });
        } catch {
            continue;
        }

        db.close();
        throw new Error('the database should not open');
    }
}

failToOpen(1000);

const before = await rssKiB();

failToOpen(20000);

console.log((await rssKiB() - before) / 1024);

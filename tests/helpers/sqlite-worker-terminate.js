// Terminates a Worker while it is in a SQLite call.
//
// Usage: sqlite-worker-terminate.js <call> <database file>, with one of the calls below
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';

const [ call, file ] = neko.args.slice(-2);
const locked = call.startsWith('locked-');
const reading = call.startsWith('read-');
// How often the JS of 'callback' has gone on, and whether any JS has run after the call.
const ran = new Int32Array(new SharedArrayBuffer(8));

const source = `
    import { Database } from 'neko:sqlite';

    // A negative limit is none.
    const numbers = limit => 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c LIMIT ' + limit + ')';
    const endless = numbers(-1) + ' SELECT max(x) FROM c';

    // What each returns is called while the main thread waits to terminate this Worker.
    const calls = {
        'exec': db => () => db.exec(endless),
        'run': db => {
            const stmt = db.prepare(endless);

            // Not even for the error that ends the Worker.
            Error.prepareStackTrace = () => console.log('prepareStackTrace');

            return () => stmt.run();
        },
        'all': db => {
            const stmt = db.prepare(endless);

            return () => stmt.all();
        },
        'repeated': db => {
            const stmt = db.prepare(numbers(200000) + ' SELECT max(x) FROM c');

            return () => {
                for (;;) {
                    stmt.all();
                }
            };
        },
        'insert': db => () => db.exec('INSERT INTO t ' + numbers(-1) + ' SELECT x FROM c'),
        'wal': db => {
            // Leaves something in the file that SQLite has to copy to the database before it removes the file.
            db.exec('INSERT INTO t VALUES (1); DELETE FROM t');

            return () => db.exec(endless);
        },
        'transaction': db => db.transaction(() => {
            db.exec('INSERT INTO t VALUES (1)');
            db.exec(endless);
        }),
        // An error while all() reads a row calls this function, which is JS like any other.
        'callback': (db, ran) => {
            const stmt = db.prepare('SELECT 9223372036854775807');

            Error.prepareStackTrace = () => {
                db.close();
                postMessage('running');

                // The power takes much longer than terminate() waits for SQLite, and nothing can stop it. QuickJS
                // notices terminate() only after the next statement, as that calls nothing.
                for (;;) {
                    3n ** 400000n;
                    ran[0]++;
                }
            };

            return () => stmt.all();
        },
        'locked-exec': db => () => db.exec('BEGIN IMMEDIATE'),
        'locked-statements': db => () => db.exec('BEGIN IMMEDIATE;' + endless),
        // These read the schema first, which waits for the lock, too.
        'locked-insert': db => () => db.exec('INSERT INTO t VALUES (1)'),
        'locked-endless': db => () => db.exec('INSERT INTO t ' + numbers(-1) + ' SELECT x FROM c'),
        'locked-prepare': db => () => db.prepare('SELECT * FROM t'),
        'locked-check': db => () => db.exec('PRAGMA integrity_check'),
        // This one has the schema, so it waits when it runs, and then writes without looking for an interrupt.
        'locked-pragma': db => {
            db.prepare('SELECT * FROM t').all();

            return () => db.exec('PRAGMA user_version = 1');
        },
        // SQLite prepares the statement again, as the schema has changed when it gets the lock.
        'locked-schema': db => {
            const stmt = db.prepare('INSERT INTO t ' + numbers(-1) + ' SELECT x FROM c');

            return () => stmt.run();
        },
        'locked-run': db => {
            const stmt = db.prepare('BEGIN IMMEDIATE');

            return () => stmt.run();
        },
        'locked-all': db => {
            const stmt = db.prepare('SELECT * FROM t');

            return () => stmt.all();
        },
        // These can write, but have to wait for the end of a read before they commit.
        'read-insert': db => () => db.exec('INSERT INTO t VALUES (1)'),
        'read-returning': db => {
            // Too large for a number, so all() fails at the first row.
            const stmt = db.prepare('INSERT INTO t VALUES (1) RETURNING 9223372036854775807');

            return () => stmt.all();
        },
        // The same, but the Worker is terminated before it starts to wait. The main thread is still reading then, so
        // neither could go on. This JS stops at once: if it took long, terminate() might not wait any more.
        'read-callback': db => {
            const stmt = db.prepare('INSERT INTO t VALUES (1) RETURNING 9223372036854775807');

            Error.prepareStackTrace = () => {
                postMessage('running');

                for (;;) {}
            };

            return () => stmt.all();
        },
    };

    let db, ran, start;

    onmessage = ({ data }) => {
        if (data !== 'start') {
            ran = data.ran;
            db = new Database(data.file);
            db.exec('PRAGMA busy_timeout = 1000000');
            start = calls[data.call](db, ran);
            postMessage('ready');

            return;
        }

        // QuickJS would notice terminate() when this calls console.log(), so that alone shows too little.
        try {
            start();
            ran[1] = 1;
            console.log('after the call');
        } catch (e) {
            ran[1] = 1;
            console.log('caught', e);
        } finally {
            console.log('finally');
        }
    };
`;

async function exists(name) {
    try {
        await neko.stat(name);

        return true;
    } catch {
        return false;
    }
}

let db = new Database(file);

db.exec('CREATE TABLE t (x)');

if (call === 'locked-check') {
    // Checking these rows takes much longer than this test may run.
    db.exec(`
        CREATE TABLE slow (x CHECK (instr(zeroblob(1000000), x'01') = 0));
        PRAGMA ignore_check_constraints = ON;
        WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c LIMIT 20000) INSERT INTO slow SELECT x FROM c;
    `);
}

if (call === 'wal') {
    db.exec('PRAGMA journal_mode = WAL');
    db.close();
}

const w = new Worker(URL.createObjectURL(new Blob([ source ])));

w.onerror = e => assert.fail(`error event: ${e.message}`);
await new Promise(resolve => {
    w.onmessage = resolve;
    w.postMessage({ call, file, ran });
});

if (locked) {
    db.exec('BEGIN EXCLUSIVE');
} else if (reading) {
    db.exec('BEGIN; SELECT * FROM t');
}

w.postMessage('start');
await new Promise(resolve => {
    if (call.endsWith('callback')) {
        w.onmessage = resolve;
    } else {
        setTimeout(resolve, 100);
    }
});
w.terminate();

const before = ran[0];

if (call === 'locked-schema') {
    db.exec('CREATE TABLE other (x)');
}

if (locked || reading) {
    // The Worker gets the lock now. JS that runs then would print something.
    db.exec('COMMIT');
    // SQLite sleeps for up to 100 ms before it tries again.
    await new Promise(resolve => setTimeout(resolve, 200));
}

if (call === 'wal') {
    // SQLite removes this file when it closes the last connection.
    while (await exists(`${file}-wal`)) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }

    db = new Database(file);
}

// On a busy machine, the Worker may still be undoing its changes.
db.exec('PRAGMA busy_timeout = 10000');
db.exec('INSERT INTO t VALUES (0)');
assert.deepEqual(db.prepare('SELECT x FROM t').all().map(({ x }) => x), [ 0 ], 'nothing of the Worker is left');
assert.eq(db.prepare('PRAGMA user_version').all()[0].user_version, 0, 'nor of its PRAGMA');

if (call === 'callback') {
    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.eq(ran[0], before, 'no JS runs once terminate() has returned');
}

assert.eq(ran[1], 0, 'no JS runs after the call');

console.log('terminated');

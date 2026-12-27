// A failed run reports its error once: the statement works again right after it.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


function errnoOf(fn) {
    try {
        fn();
    } catch (e) {
        return e.errno;
    }
}

const SQLITE_CONSTRAINT = 19;

for (const method of [ 'run', 'all' ]) {
    const db = new Database();

    db.exec('CREATE TABLE test (x UNIQUE)');

    const ins = db.prepare('INSERT INTO test VALUES (?)');
    const errors = [ 1, 1, 2, 2, 3 ].map(x => errnoOf(() => ins[method](x)));

    assert.deepEqual(errors, [ undefined, SQLITE_CONSTRAINT, undefined, SQLITE_CONSTRAINT, undefined ], method);
    assert.deepEqual(db.prepare('SELECT x FROM test ORDER BY x').all().map(row => row.x), [ 1, 2, 3 ], method);

    assert.eq(errnoOf(() => ins[method](1)), SQLITE_CONSTRAINT, method);
    ins.finalize();
    db.close();
}

// A getter of the parameters can finalize the statement that is being run.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


const finalizers = {
    finalize: (db, stmt) => stmt.finalize(),
    close: db => db.close(),
};

for (const [ name, finalize ] of Object.entries(finalizers)) {
    for (const method of [ 'run', 'all' ]) {
        const named = new Database();
        const namedStmt = named.prepare('SELECT $a, $b');
        const params = {
            get $a() {
                finalize(named, namedStmt);

                return 'a'.repeat(100);
            },
            $b: 'b'.repeat(100),
        };

        assert.throws(() => namedStmt[method](params), Error, `${name}, ${method}, named`);

        const positional = new Database();
        const positionalStmt = positional.prepare('SELECT ?, ?');
        const values = [ 'a', 'b' ];

        Object.defineProperty(values, 0, {
            get() {
                finalize(positional, positionalStmt);

                return 'a'.repeat(100);
            }
        });

        assert.throws(() => positionalStmt[method](values), Error, `${name}, ${method}, positional`);
    }
}

const db = new Database();
const file = {
    toString() {
        db.close();

        return 'nope';
    }
};

assert.throws(() => db.loadExtension(file), Error);

// A statement keeps working when only the Database object is garbage collected.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


function prepare() {
    const db = new Database();

    db.exec('CREATE TABLE test (x)');

    return [ db.prepare('INSERT INTO test VALUES (?)'), db.prepare('SELECT x FROM test') ];
}

const [ insert, select ] = prepare();

neko.engine.gc.run();
insert.run(1);
insert.finalize();
assert.eq(select.all()[0].x, 1);

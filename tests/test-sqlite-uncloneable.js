import { Database } from 'neko:sqlite';

import { assertUncloneable } from './helpers/uncloneable.js';

const db = new Database(':memory:');
const statement = db.prepare('SELECT 1');

assertUncloneable(db, 'Database');
assertUncloneable(statement, 'Statement');

statement.finalize();
db.close();

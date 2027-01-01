// Once the file that an import cycle was missing is there, the cycle can be imported. Each of its files
// runs once.

import assert from 'neko:assert';
import path from 'neko:path';

import { withFiles } from './helpers/with-files.js';


await withFiles({
    'a.js': 'import { b } from "./b.js"; import "./late.js"; ran.push("a"); export const a = {}; export { b };',
    'b.js': 'import * as ns from "./a.js"; ran.push("b"); export const b = {}; export const a = () => ns.a;',
}, async dir => {
    const load = name => import(path.join(dir, name));

    globalThis.ran = [];

    for (const name of [ 'a.js', 'b.js' ]) {
        const error = await load(name).then(() => undefined, e => e);

        assert.ok(error instanceof ReferenceError, `${name}: ${error}`);
    }

    assert.deepEqual(globalThis.ran, [], 'nothing runs before everything is loaded');

    await neko.writeFile(path.join(dir, 'late.js'), 'ran.push("late");');

    const b = await load('b.js');
    const a = await load('a.js');

    assert.deepEqual(globalThis.ran, [ 'late', 'a', 'b' ]);
    assert.ok(a.b === b.b, 'a.js imports the b.js that import() returns');
    assert.ok(b.a() === a.a, 'b.js imports the a.js that import() returns');
});

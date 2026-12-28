import assert from 'neko:assert';
import path, { basename, join, parse, posix, sep, win32 } from 'neko:path';
import * as ns from 'neko:path';


assert.eq(basename('/a/b.js', '.js'), 'b');
assert.eq(join('a', 'b'), `a${sep}b`);
assert.eq(parse('/a/b.js').name, 'b');
assert.eq(posix.join('a', 'b'), 'a/b');
assert.eq(win32.join('a', 'b'), 'a\\b');

const { default: defaultExport, ...named } = ns;

assert.is(defaultExport, path);
assert.eq(Object.keys(named).sort(), Object.keys(path).sort());

for (const [ name, value ] of Object.entries(named)) {
    assert.is(value, path[name], `${name} is the same as path.${name}`);
}

import assert from 'neko:assert';
import path from 'neko:path';

// A `var` in a nested block belongs to the module, where a lexical variable already has the name.
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'nekoXXXXXX'));
let count = 0;

async function load(source) {
    const file = path.join(dir, `${count++}.js`);

    await neko.writeFile(file, source);

    return import(file);
}

try {
    for (const source of [
        'let x; { var x; }',
        'const x = 1; { { var x; } }',
        'class x {} { var x; }',
        'using x = null; { var x; }',
        'using x = null; for (var x of []);',
        'let x; try {} catch (e) { var x; }',
        '{ var x; } let x;',
    ]) {
        const error = await load(source).then(() => null, e => e);

        assert.ok(error instanceof SyntaxError, source);
    }

    for (const source of [
        'let x; { let x; }',
        'using x = null; function f() { var x; { var x; } }',
        '{ using x = null; } var x;',
        'var x; { var x; }',
    ]) {
        await load(source);
    }
} finally {
    await neko.remove(dir);
}

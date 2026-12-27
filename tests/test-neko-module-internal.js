import assert from 'neko:assert';


for (const name of [ 'core', 'worker', 'home', 'path' ]) {
    const specifier = `neko:internal/${name}`;
    let caught;

    try {
        await import(specifier);
    } catch (e) {
        caught = e;
    }

    assert.ok(caught instanceof ReferenceError, `${specifier} rejects with a ReferenceError`);
    assert.ok(caught.message.includes(specifier), `the error names ${specifier}`);
}

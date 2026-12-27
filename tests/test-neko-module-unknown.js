import assert from 'neko:assert';


let caught;

try {
    await import('neko:doesnotexist');
} catch (e) {
    caught = e;
}

assert.ok(caught instanceof ReferenceError, 'rejects with a ReferenceError');
assert.eq(caught.message, 'could not load \'neko:doesnotexist\'', 'the error names the specifier as written');

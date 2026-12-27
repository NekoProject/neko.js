import assert from 'neko:assert';


const modules = [
    'assert',
    'ffi',
    'getopts',
    'hashing',
    'ipaddr',
    'path',
    'posix-socket',
    'readline',
    'sqlite',
    'utils',
    'uuid',
    'wasi',
];

for (const name of modules) {
    const [ viaNeko, viaTjs ] = await Promise.allSettled([
        import(`neko:${name}`),
        import(`tjs:${name}`),
    ]);

    // Both fail when the module is compiled out (e.g. BUILD_WITH_FFI=OFF).
    assert.eq(viaNeko.status, viaTjs.status, `neko:${name} and tjs:${name} are equally available`);
    assert.ok(viaNeko.value === viaTjs.value, `neko:${name} and tjs:${name} are one instance`);
}

const { default: tjsAssert } = await import('tjs:assert');

assert.ok(tjsAssert === assert, 'a static import and a dynamic import share the instance');

// The name of compiled code can be a URL. Its relative imports resolve like
// new URL(), and find what was compiled under the name that this gives.

import assert from 'neko:assert';

const encoder = new TextEncoder();
const compile = (code, name) => neko.engine.compile(encoder.encode(code), name);

const cases = [
    [ 'app:///a.js', './b1.js', 'app:///b1.js' ],
    [ 'app:///a.js', './missing/../b2.js', 'app:///b2.js' ],
    [ 'app:///a.js', '../b3.js', 'app:///b3.js' ],
    [ 'app://host/sub/a.js', '../b1.js', 'app://host/b1.js' ],
    [ 'app://host/sub/a.js', '../../b2.js', 'app://host/b2.js' ],
    [ 'app://host/a.js', './lib/b3.js', 'app://host/lib/b3.js' ],
    [ 'app://host//sub//a.js', './b4.js', 'app://host//sub//b4.js' ],
    [ 'app://host/a.js?x=/y/z', './b5.js?x=//y/../z', 'app://host/b5.js?x=//y/../z' ],
    [ 'file:///virtual/a.js', './b.js', 'file:///virtual/b.js' ],
    [ 'webpack://ns/./src/a.js', './b.js', 'webpack://ns/./src/b.js' ],
    [ 'webpack://ns/./src/a.js', 'webpack://ns/./src/c.js', 'webpack://ns/./src/c.js' ],
];

for (const [ importer, specifier, name ] of cases) {
    const url = new URL(specifier, importer).href;

    // Not loaded from anywhere, so it is only found if both names are the same.
    compile('globalThis.imported = import.meta.url;', name);
    await neko.engine.evalBytecode(compile(`import '${specifier}'; globalThis.importer = import.meta.url;`, importer));

    assert.eq(new URL(name).href, url, `${name} is ${specifier} in ${importer}`);
    assert.eq(globalThis.importer, new URL(importer).href, `import.meta.url of ${importer}`);

    let caught;

    try {
        compile(`import '${specifier.replace('.js', '-missing.js')}';`, importer);
    } catch (e) {
        caught = e;
    }

    assert.eq(caught?.message, `could not load '${url.replace('.js', '-missing.js')}'`, `${specifier} in ${importer}`);
}

// A name without a directory. Here 'main.js' is not the host.
compile('', 'flat://b.js');
compile('import \'./b.js\'', 'flat://main.js');

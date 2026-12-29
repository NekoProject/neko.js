// The module before the null byte is another one than the program asked for. As in Node.js, the
// import fails.
import assert from 'neko:assert';

import { withFiles } from './helpers/with-files.js';

const isNulError = e => e instanceof TypeError && e.message.includes('null byte');

await withFiles({
    'x.js': 'export default 1;',
    'static.js': String.raw`import x from './x.js\0.png'; export default x;`,
    'reexport.js': String.raw`export { default } from './x.js\0.png';`,
}, async dir => {
    const specifiers = {
        'path': `${dir}/x.js\0.png`,
        'file URL': `file://${dir}/x.js\0.png`,
        'builtin module': 'neko:path\0.png',
        'package name': 'package\0.png',
        'null byte after a character outside ASCII': `${dir}/é\0`,
        'static import': `${dir}/static.js`,
        'export from': `${dir}/reexport.js`,
    };

    for (const [ name, specifier ] of Object.entries(specifiers)) {
        const error = await import(specifier).then(() => null, e => e);

        assert.ok(isNulError(error), `${name}: ${error}`);
    }

    assert.eq((await import(`${dir}/x.js`)).default, 1, 'the module itself');
});

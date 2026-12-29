// An import map that a --preload module installs does not apply to the path given to neko serve.

import assert from 'neko:assert';
import path from 'neko:path';

import { withFiles } from './helpers/with-files.js';


await withFiles({
    'served.js': 'console.log(\'served file ran\'); export default { fetch() {} };',
    'mapped.js': 'console.log(\'mapped file ran\'); export default { fetch() {} };',
    'preload.js': `
        import path from 'neko:path';

        const dir = import.meta.dirname;

        neko.setImportMap({ imports: { '/': './root/', [path.resolve('served.js')]: './mapped.js' } }, dir);
    `,
}, async dir => {
    const proc = neko.spawn([ neko.exePath, '--preload', 'preload.js', 'serve', '--port', '0', 'served.js' ], {
        cwd: dir,
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const stderr = proc.stderr.text();
    const decoder = new TextDecoder();
    let output = '';

    for await (const chunk of proc.stdout) {
        output += decoder.decode(chunk, { stream: true });

        if (/^Listening on .*\n/m.test(output)) {
            proc.kill();
        }
    }

    await proc.wait();

    assert.ok(output.startsWith('served file ran\nListening on'), output + await stderr);
});

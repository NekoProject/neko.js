import assert from 'neko:assert';
import path from 'neko:path';

// The program and its Worker get their import.meta in other ways than a module that is imported.
const tmpDir = await neko.realPath(await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-import-meta-url-XXXXXX')));
const dir = path.join(tmpDir, 'a#b%20c');
const file = path.join(dir, '100%.js');

try {
    await neko.makeDir(dir);
    await neko.writeFile(path.join(dir, 'data#1.txt'), 'data');
    await neko.writeFile(path.join(dir, 'worker.js'), 'postMessage(import.meta.url);');
    await neko.writeFile(file, `
        const worker = new Worker(new URL('./worker.js', import.meta.url));
        const workerUrl = await new Promise((resolve, reject) => {
            worker.onmessage = event => resolve(event.data);
            worker.onerror = event => reject(event.error);
        });
        worker.terminate();

        const response = await fetch(new URL('./data%231.txt', import.meta.url));

        console.log(JSON.stringify({ ...import.meta, workerUrl, data: await response.text() }));
    `);

    let url;

    // The second round runs the program from its own URL.
    for (const entry of [ file, undefined ]) {
        const proc = neko.spawn([ neko.exePath, 'run', entry ?? url ], { stdout: 'pipe', stderr: 'pipe' });
        const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

        assert.eq(status.exit_status, 0, `the program runs, stderr: ${stderr}`);

        const result = JSON.parse(stdout);

        url = result.url;
        assert.ok(url.endsWith('/a%23b%2520c/100%25.js'), `the path is escaped: ${url}`);
        assert.eq(result.workerUrl, new URL('./worker.js', url).href, 'the path of the Worker is escaped too');
        assert.eq(result.data, 'data', 'fetch() finds a file next to the program');
        assert.eq(result.path, file, 'import.meta.path is a native path');
        assert.eq(result.dirname, dir, 'import.meta.dirname is a native path');
        assert.eq(result.basename, '100%.js', 'import.meta.basename is a file name');
    }
} finally {
    await neko.remove(tmpDir, { recursive: true });
}

// A file has the same import.meta whether or not it was imported as something else before its code.

import assert from 'neko:assert';
import path from 'neko:path';

import { withFiles } from './helpers/with-files.js';

const code = `
    export const meta = import.meta;
    export const metaInFunction = () => import.meta;
    export class C {
        static async *meta() {
            yield await (async () => import.meta)();
        }
    }
`;

await withFiles({ 'text.js': code, 'bytes.js': code }, async dir => {
    for (const type of [ 'text', 'bytes' ]) {
        const file = path.join(dir, `${type}.js`);

        await import(file, { with: { type } });

        const { meta, metaInFunction, C } = await import(file);

        assert.ok(meta.url?.startsWith('file://') && meta.url.endsWith(`/${type}.js`), `url, ${type}`);
        assert.eq(meta.path, await neko.realPath(file), `path, ${type}`);
        assert.eq(meta.main, false, `main, ${type}`);
        assert.ok(metaInFunction() === meta, `a function has the same object, ${type}`);
        assert.ok((await C.meta().next()).value === meta, `a nested function has the same object, ${type}`);
    }
});

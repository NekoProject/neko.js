// An import that has worked gives the same module again, whatever happens to the link. One that
// has failed looks at the link again.

import assert from 'neko:assert';
import path from 'neko:path';

import { symlink, withTree } from './helpers/symlink-tree.js';

await withTree({
    'one.js': 'export const name = "one";',
    'two.js': 'export const name = "two";',
    'broken.js': 'export const name = ;',
    'link.js': { link: 'one.js' },
    'retried.js': { link: 'broken.js' },
}, async dir => {
    const link = path.join(dir, 'link.js');
    const one = await import(link);

    await neko.remove(link);
    assert.ok(await import(link) === one, 'the link is gone');

    await symlink(path.join(dir, 'two.js'), link);
    assert.ok(await import(link) === one, 'the link has another target');
    assert.eq((await import(path.join(dir, 'two.js'))).name, 'two', 'the target is a module of its own');

    const retried = path.join(dir, 'retried.js');

    assert.eq(await import(retried).catch(e => e.name), 'SyntaxError', 'the target is not a module');
    await neko.remove(retried);
    await symlink(path.join(dir, 'two.js'), retried);
    assert.eq((await import(retried)).name, 'two', 'the import is tried again');
});

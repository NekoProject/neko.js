// Start removing a directory that is large enough to still be there when the parent terminates us.
import path from 'neko:path';

self.onmessage = async e => {
    await neko.makeDir(e.data);
    await Promise.all(Array.from({ length: 1000 }, (_, i) => neko.writeFile(path.join(e.data, `${i}`), '')));

    neko.remove(e.data);
    self.postMessage('started');
};

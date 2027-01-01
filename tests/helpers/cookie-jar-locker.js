// Worker for cookie-jar-rewrite.js: takes and releases the lock file it is sent
// the path of, until it gets another message. Says so once it had the lock, and
// again when it has released it for good.

async function take(lockPath) {
    try {
        await (await neko.open(lockPath, 'wx')).close();

        return true;
    } catch {
        // lws has it.
        return false;
    }
}

async function release(lockPath) {
    try {
        await neko.remove(lockPath);

        return true;
    } catch {
        // Windows does not remove a file that lws is just looking at.
        return false;
    }
}

self.onmessage = async ({ data: lockPath }) => {
    let stop = false;

    self.onmessage = () => {
        stop = true;
    };

    for (let told = false; !stop; told = true) {
        while (!await take(lockPath));

        if (!told) {
            self.postMessage('locked');
        }

        while (!await release(lockPath));
    }

    self.postMessage('released');
};

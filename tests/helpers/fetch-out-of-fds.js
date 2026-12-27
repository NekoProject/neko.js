// Opens files until no descriptor is left, then prints what fetch() of the URL
// given as the argument is rejected with, and what it gets once they are closed.
// With "warm" as another argument, a first fetch() comes before the files.
const [ url, warm ] = neko.args.slice(-2);
const files = [];

const get = async () => {
    try {
        return await (await fetch(url, { headers: { connection: 'close' } })).text();
    } catch (e) {
        return String(e);
    }
};

if (warm === 'warm') {
    await get();
}

try {
    for (;;) {
        files.push(await neko.open(neko.exePath, 'r'));
    }
} catch (e) {
    if (e.code !== 'EMFILE') {
        throw e;
    }
}

const without = await get();

await Promise.all(files.map(f => f.close()));

console.log(`${without}\n${await get()}`);

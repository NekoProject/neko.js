// fetch-many.js URL N: sends N requests at once and prints how many were answered.
const [ url, n ] = neko.args.slice(-2);
const results = await Promise.allSettled(Array.from({ length: Number(n) }, async () => (await fetch(url)).text()));
const failed = results.filter(r => r.status === 'rejected');

console.log(results.length - failed.length);

if (failed.length > 0) {
    console.error(String(failed[0].reason));
}

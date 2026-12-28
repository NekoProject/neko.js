export {};

const host = '127.0.0.1';

const first: neko.Addr = await neko.lookup(host);
console.log(first.ip, first.family);
const undef: neko.Addr = await neko.lookup(host, undefined);
const empty: neko.Addr = await neko.lookup(host, {});
const family: neko.Addr = await neko.lookup(host, { family: 4 });
const one: neko.Addr = await neko.lookup(host, { family: 4, all: false });

const all: neko.Addr[] = await neko.lookup(host, { all: true });
for (const a of all) console.log(a.ip);
const allFamily: neko.Addr[] = await neko.lookup(host, { family: 4, all: true });

declare const flag: boolean;
declare const options: neko.LookupOptions;
declare const maybe: neko.LookupOptions | undefined;
const either = await neko.lookup(host, { all: flag });
if (Array.isArray(either)) {
    const many: neko.Addr[] = either;
} else {
    const single: neko.Addr = either;
}
const alias: neko.Addr | neko.Addr[] = await tjs.lookup(host, options);
const optional: neko.Addr | neko.Addr[] = await neko.lookup(host, maybe);

// @ts-expect-error
either.ip;
// @ts-expect-error
for (const a of either);
// @ts-expect-error
(await neko.lookup(host, options)).ip;
// @ts-expect-error
(await neko.lookup(host, { all: true })).ip;
// @ts-expect-error
for (const a of await neko.lookup(host));
// @ts-expect-error
neko.lookup(host, { all: 1 });
// @ts-expect-error
neko.lookup(host, { famly: 4 });
// @ts-expect-error
neko.lookup();

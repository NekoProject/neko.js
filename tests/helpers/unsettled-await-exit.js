setTimeout(() => neko.exit(Number(neko.args.at(-1))), 1);

await new Promise(() => {});

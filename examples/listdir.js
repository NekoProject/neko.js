// Streaming readdir using async iteration.
//

const dirIter = await neko.readDir(neko.args[3]);
for await (const item of dirIter) {
    console.log(item.name);
}

// lookup example.
//

const res = await neko.lookup(neko.args[3], { all: true });
console.log(JSON.stringify(res, undefined, 2));

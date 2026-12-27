// Prints what fetch() of the URL given as the argument is rejected with.
fetch(neko.args.at(-1)).then(r => console.log(r.status), e => console.log(String(e)));

// Makes three requests at once for the URL given as the argument, and prints what each is
// rejected with.
for (let i = 0; i < 3; i++) {
    fetch(neko.args.at(-1)).then(r => console.log(r.status), e => console.log(String(e)));
}
